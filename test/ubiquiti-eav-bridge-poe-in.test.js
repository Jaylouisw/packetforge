'use strict';
// The EAV-Bridge drew 12.95 W on a port its own sheet called PoE+.
//
// `poeIn` is the watts a port draws (docs/DEVICE_SCHEMA.md: "watts this port draws, as a number"),
// and `computePoe()` bills the upstream PSE exactly that. `devices/ubiquiti/eav-bridge.json` asked
// for 12.95 W, the ceiling of a single 802.3af Class 3 PD - while the same sheet's notes record
// "max power consumption **14 W**" and its capability list says 802.3at. 12.95 is the number a
// device is allowed to draw on PoE, not the number this one does; the inlet under-asked by
// 1.05 W, and every upstream budget plan inherited the shortfall.
//
// Read on https://techspecs.ui.com/unifi/integrations/eav-bridge, 2026-12-07:
//   Power Method            PoE+
//   Max. Power Consumption  14W
// One inlet, no DC jack, no PoE output - so the whole box's draw is that port's draw.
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

const DRAW = 14;          // vendor: Max. Power Consumption 14W
const AF_CEILING = 12.95; // 802.3af Class 3 PD budget - what the sheet used to ask for
const bridge = spec('EAV-Bridge');

console.log('The EAV-Bridge sheet states what the box draws');
ok(!!bridge, 'EAV-Bridge is in the catalogue');
if (bridge) {
  const inlet = (bridge.interfaces || []).filter(function (i) { return i.name === 'eth0'; })[0];
  ok(!!inlet, 'eth0 is the PoE inlet');
  ok(!!inlet && inlet.poeIn === DRAW,
    'it draws the printed ' + DRAW + ' W (' + (inlet && inlet.poeIn) + ')');
  ok(!!inlet && inlet.poeIn !== AF_CEILING,
    'not 12.95, the 802.3af ceiling it used to sit on');
  ok((bridge.capabilities || []).indexOf('poe-pd') !== -1, 'it is still a powered device');
  ok((bridge.capabilities || []).indexOf('802.3at') !== -1,
    'and its power method is still PoE+ (802.3at)');
  const drawing = (bridge.interfaces || []).filter(function (i) {
    return typeof i.poeIn === 'number' && i.poeIn > 0;
  });
  ok(drawing.length === 1 && drawing[0].name === 'eth0',
    'one socket draws power (' + drawing.map(function (i) { return i.name + '=' + i.poeIn; }).join(',') + ')');
  const total = drawing.reduce(function (n, i) { return n + i.poeIn; }, 0);
  ok(Math.abs(total - DRAW) < 1e-9, 'the whole box asks ' + DRAW + ' W (' + total + ')');
  ok(/14\s*W/i.test(bridge.notes || ''), 'the sheet notes still name the 14 W figure they were read from');
}

console.log('\nAn upstream PoE+ switch is charged the 14 W the bridge draws');
const uplink = spec('USW-Lite-16-PoE');
ok(!!uplink, 'USW-Lite-16-PoE is in the catalogue');
if (uplink && bridge) {
  const t = new Topology();
  const pse = t.addDevice(uplink);
  const pd = t.addDevice(bridge);
  const psePort = [...pse.interfaces.values()].filter(function (p) { return p.hardware.poeOut; })[0];
  ok(!!psePort, 'the switch has a port that sources power');
  t.connect(pse.id, psePort.name, pd.id, 'eth0');
  const sim = new Simulator(t);
  sim.computePoe();
  const row = sim.poe.filter(function (p) { return p.dev === pse.id; })[0];
  const charge = row && row.ports.filter(function (p) { return p.pd === pd.id; })[0];
  ok(!!charge, 'the port carrying the bridge is in the PSE report');
  ok(!!charge && charge.draw === DRAW,
    'it is billed ' + DRAW + ' W (' + (charge && charge.draw) + ')');
  ok(!!charge && charge.powered, 'and the port comes up powered, not denied');
  ok(Math.abs((row ? row.used : 0) - DRAW) < 1e-9,
    'the budget used equals the one load (' + (row && row.used) + ')');
}

console.log("\nA 13.5 W budget cannot fund a box that draws 14");
if (uplink && bridge) {
  // The old figure was cheap to fund: a class-3-sized budget powered the bridge, one the real
  // hardware would brown out on. `force` because the port itself is a 30 W PoE+ port - what is
  // under test here is the allocation arithmetic, not the cabling verdict.
  const t = new Topology();
  const pse = t.addDevice(uplink);
  const pd = t.addDevice(bridge);
  pse.poeBudget = 13.5;
  const psePort = [...pse.interfaces.values()].filter(function (p) { return p.hardware.poeOut; })[0];
  t.connect(pse.id, psePort.name, pd.id, 'eth0', { force: true });
  const sim = new Simulator(t);
  sim.computePoe();
  const row = sim.poe.filter(function (p) { return p.dev === pse.id; })[0];
  const charge = row && row.ports.filter(function (p) { return p.pd === pd.id; })[0];
  ok(!!charge && charge.powered === false, 'the port is refused');
  ok(!!charge && /14 W requested/.test(charge.reason || ''),
    'and the reason names the 14 W request (' + (charge && charge.reason) + ')');
  ok(!!pd && pd.poeUnpowered === true, 'the bridge is marked unpowered');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
