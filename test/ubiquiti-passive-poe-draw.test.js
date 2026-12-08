'use strict';
// Three Ubiquiti sheets asked a PSE for their adapter's voltage.
//
// `poeIn` is the watts a port draws (docs/DEVICE_SCHEMA.md: "watts this port draws, as a number"),
// and `Simulator.computePoe()` bills the upstream PSE exactly that number. Three passive-PoE sheets
// instead carried the supply voltage in the slot:
//
//   R2AC          poeIn 24 -> the page's "24V 0.5A gigabit adapter"; max power consumption is 9.5 W
//   Wave-MLO5     poeIn 54 -> the page's "54V 0.56A 10 GbE PoE adapter"; max power consumption is 20 W
//   UFiber Loco   poeIn 24 -> "micro-USB 5V 1A or 24V passive PoE"; max power consumption is 3.5 W
//
// All three rows read on https://techspecs.ui.com (r2ac-prism, wave-mlo5, uisp/fiber/ufiber-loco),
// 2026-12-07. So a 9.5 W radio was billed 24 W, a 20 W radio 54 W and a 3.5 W ONT 24 W - the box
// paying for a supply voltage it never draws. 24 V and 54 V are what the injectors feed; they are
// not watts, and no passive Ubiquiti PD in this catalogue pulls them as a load.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }

const MODELS = [
  { model: 'R2AC', inlet: 'eth0', draw: 9.5, volts: 24 },
  { model: 'Wave-MLO5', inlet: 'eth0', draw: 20, volts: 54 },
  { model: 'UFiber-Loco', inlet: 'lan1', draw: 3.5, volts: 24 }
];

console.log('Each passive-PoE sheet states its printed draw, not the adapter voltage');
MODELS.forEach(function (m) {
  console.log('\n' + m.model);
  const s = spec(m.model);
  ok(!!s, m.model + ' is in the catalogue');
  if (!s) return;

  const inlet = (s.interfaces || []).filter(function (i) { return i.name === m.inlet; })[0];
  ok(!!inlet, m.inlet + ' is the socket a cable feeds');
  ok(!!inlet && inlet.poeIn === m.draw,
    'it draws the printed ' + m.draw + ' W (' + (inlet && inlet.poeIn) + ')');
  ok(!!inlet && inlet.poeIn !== m.volts,
    'and not ' + m.volts + ', the adapter\u2019s voltage');

  const drawing = (s.interfaces || []).filter(function (i) {
    return typeof i.poeIn === 'number' && i.poeIn > 0;
  });
  ok(drawing.length === 1 && drawing[0].name === m.inlet,
    'one socket draws power (' + drawing.map(function (i) { return i.name + '=' + i.poeIn; }).join(',') + ')');
  const total = drawing.reduce(function (n, i) { return n + i.poeIn; }, 0);
  ok(Math.abs(total - m.draw) < 1e-9,
    'the whole box asks ' + m.draw + ' W, where it used to ask ' + m.volts + ' (' + total + ')');
  ok((s.capabilities || []).indexOf('passive-poe') !== -1, 'the passive-poe capability is still declared');
  ok((s.capabilities || []).indexOf('poe-pse') === -1, 'and it sources no power');
});

console.log('\nAn 802.3at switch upstream bills each inlet its printed draw');
const uplink = spec('USW-Lite-16-PoE');
MODELS.forEach(function (m) {
  const s = spec(m.model);
  if (!s || !uplink) { ok(false, 'USW-Lite-16-PoE and ' + m.model + ' are both in the catalogue'); return; }
  const t = new Topology();
  const pse = t.addDevice(uplink);
  const pd = t.addDevice(s);
  const psePort = [...pse.interfaces.values()].filter(function (p) { return p.hardware.poeOut; })[0];
  t.connect(pse.id, psePort.name, pd.id, m.inlet);
  const sim = new Simulator(t);
  sim.computePoe();
  const row = sim.poe.filter(function (p) { return p.dev === pse.id; })[0];
  const charge = row && row.ports.filter(function (p) { return p.pd === pd.id; })[0];
  ok(!!charge && charge.draw === m.draw,
    m.model + ': the switch is charged ' + m.draw + ' W (' + (charge && charge.draw) + ')');
  ok(!!charge && charge.powered, 'and the port is powered');
});

console.log('\nNo Ubiquiti PD is billed a passive injector voltage');
// The list is a heuristic: 24, 27, 48 and 54 are the voltages Ubiquiti's passive injectors feed,
// and each of the three defects above was one of them typed into the watts slot. It is not a claim
// that no Ubiquiti radio draws 24 W - the UISP Wave AP, AP Gen2 and AP Micro print "Max. Power
// Consumption 24W" on their own tech-spec pages (read 2026-12-08), and 24 W is a figure a 48 V
// passive inlet really does pull. So the value is excused when the same sheet quotes the printed
// row in watts: a voltage typo does not come with the vendor's wattage sentence beside it, and a
// sheet that quotes a 24W row for a 24 W inlet is stating the figure, not the supply.
const VOLTS = [24, 27, 48, 54];
const offenders = [];
const excused = [];
catalog.filter(function (s) { return s.vendor === 'ubiquiti'; }).forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (VOLTS.indexOf(i.poeIn) === -1) return;
    const row = 'Max. Power Consumption ' + i.poeIn + 'W';
    const where = s.model + ' ' + i.name + '=' + i.poeIn;
    if (String(s.notes || '').indexOf(row) !== -1) excused.push(where);
    else offenders.push(where);
  });
});
ok(offenders.length === 0,
  'no socket states 24, 27, 48 or 54 W as a draw (' + offenders.join(',') + ')',
  offenders.join(','));
ok(excused.length === 3 && excused.every(function (e) { return e.indexOf('Wave-AP') === 0; }),
  'the exemption is spent only on the three Wave AP sheets printing 24W (' + excused.join(',') + ')',
  excused.join(','));

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
