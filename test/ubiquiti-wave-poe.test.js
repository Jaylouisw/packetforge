'use strict';
// The six UISP Wave 60 GHz radios all shipped with a silent PoE inlet, and two of them were
// missing a port the vendor prints.
//
// engine/media.js derivePortHardware() fills a silent poeIn from the poe-pd capability at 12.95 W,
// the 802.3af Class 3 allotment. On these boxes that is a guess borrowed from a standard they do
// not speak: every one is fed by passive PoE on four pairs or on the spare pair at 44-54 V
// (22-27 V low range) from the 48 V adapter Ubiquiti includes, and none negotiates. The guess was
// also 2.7-11 W under the vendor's printed maximum:
//
//   Wave AP         24 W   also prints a 10G SFP+ port the sheet did not model
//   Wave AP Gen2    24 W   same missing SFP+ port
//   Wave AP Micro   24 W   its own description already said "24 W max" while eth0 said nothing
//   Wave Long-Range 20 W
//   Wave Nano       20 W
//   Wave Pico       10 W
//
// Vendor material, all read 2026-12-08 (HTTP 200):
//   https://techspecs.ui.com/uisp/60ghz-wireless/wave-ap
//     "Networking Interface (1) 2.5GbE RJ45 port (100/1000/2500) (1) 10G SFP+ port (1/10)";
//     "Max. Power Consumption 24W"; "Power Method Passive PoE 4-pairs (1, 2+; 3, 6-) (4, 5+; 7, 8-)
//     Passive PoE 2-pairs (4, 5+; 7, 8-), for 44-54V DC only"; "Supported Voltage Range 44-54V DC
//     22-27V DC"; "Power Supply 48V DC, 0.65A 2.5GbE PoE adapter (Included)"
//   https://techspecs.ui.com/uisp/60ghz-wireless/wave-ap-gen2
//     "Networking Interface (1) 2.5 GbE RJ45 port (1) 10G SFP+ port"; "Max. Power Consumption 24W"
//   https://techspecs.ui.com/uisp/60ghz-wireless/wave-a-p-micro
//     "Networking Interface (1) 1/2.5 GbE RJ45 port"; "Max. Power Consumption 24W"
//   https://techspecs.ui.com/uisp/60ghz-wireless/wave-lr
//     "Networking Interface (1) GbE RJ45 port"; "Max. Power Consumption 20W"
//   https://techspecs.ui.com/uisp/60ghz-wireless/wave-nano
//     "Networking Interface (1) GbE RJ45 port"; "Max. Power Consumption 20W"
//   https://techspecs.ui.com/uisp/60ghz-wireless/wave-pico
//     "Networking Interface (1) GbE RJ45 port"; "Max. Power Consumption 10W";
//     "Power Supply 48V DC, 0.5A gigabit PoE adapter (Included)"
//
// One known gap is pinned rather than claimed away: the allocator has no passive-versus-802.3af
// rule, so an 802.3af port is still shown powering these inlets at its own 15.4 W ceiling.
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

const BT_SW = 'M4250-10G2XF-PoE++ (GSM4212UX)';
const AF_SW = 'GS110TP';

const ROWS = [
  { file: 'wave-ap.json', model: 'Wave-AP', watts: 24, cages: 1, printed: '24W' },
  { file: 'wave-ap-gen2.json', model: 'Wave-AP-Gen2', watts: 24, cages: 1, printed: '24W' },
  { file: 'wave-ap-micro.json', model: 'Wave-AP-Micro', watts: 24, cages: 0, printed: '24W' },
  { file: 'wave-lr.json', model: 'Wave-LR', watts: 20, cages: 0, printed: '20W' },
  { file: 'wave-nano.json', model: 'Wave-Nano', watts: 20, cages: 0, printed: '20W' },
  { file: 'wave-pico.json', model: 'Wave-Pico', watts: 10, cages: 0, printed: '10W' }
];

ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.model + ': one passive inlet at ' + row.watts + ' W, ' + row.cages + ' cage(s)');

  const sp = spec(row.model);
  ok(!!sp, row.model + ' is in the catalogue (' + row.file + ')');
  if (!sp) { return; }

  const copper = sp.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 1, 'exactly one copper socket (' + copper.length + ')');
  const inlet = copper[0];
  ok(!!inlet && inlet.poeIn === row.watts,
    'it declares poeIn ' + row.watts + ' (' + (inlet && inlet.poeIn) + ')');
  ok(!!inlet && typeof inlet.poeIn === 'number',
    'as a number, not true - the allocator bills the figure, and true is 1 W');

  const cages = sp.interfaces.filter(function (i) {
    return ['sfp', 'sfp+', 'sfp28', 'qsfp28'].indexOf(i.connector) !== -1;
  });
  ok(cages.length === row.cages,
    'the fibre side matches the vendor row: ' + row.cages + ' cage(s) (' + cages.length + ')');
  ok(cages.every(function (i) { return i.poeIn === undefined && i.poeOut === undefined; }),
    'and no cage carries a PoE field - no watts travel down a strand of glass');
  if (row.cages) {
    ok(cages[0].speed === '10G', 'the cage is 10G (' + cages[0].speed + ')');
  }

  ok(sp.capabilities.indexOf('poe-pd') !== -1, 'the box claims poe-pd');
  ok(sp.capabilities.indexOf('passive-poe') !== -1, 'and passive-poe - the method the page prints');
  ok(sp.capabilities.indexOf('802.3af') === -1 && sp.capabilities.indexOf('802.3at') === -1,
    'and no 802.3 class, because Ubiquiti names none for these inlets');

  ok(/^https:\/\/techspecs\.ui\.com\/uisp\//.test(String(sp.sourceUrl)),
    'the row names its tech-spec page (' + sp.sourceUrl + ')');
  ok(String(sp.notes).indexOf('Max. Power Consumption ' + row.printed) !== -1,
    'the notes quote the printed "Max. Power Consumption ' + row.printed + '" row');
  ok(String(sp.notes).indexOf(String(row.watts) + ' W') !== -1,
    'and the ' + row.watts + ' W they declare');
  ok(String(sp.notes).indexOf(sp.sourceUrl) !== -1,
    'the URL the figure was read off is in the notes, not only in sourceUrl');

  const dev = new Topology().addDevice(sp, 'pd');
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; });
  const power = hw.filter(function (h) { return h && ['rj45', 'combo'].indexOf(h.cage) !== -1; });
  ok(power.length === 1 && power[0].poeIn === row.watts,
    'the engine derives one drawing socket at ' + row.watts + ' W (' +
      (power[0] && power[0].poeIn) + ')');
  ok(power.every(function (h) { return h.poeIn !== 12.95; }),
    'and nothing on the box is left at the 12.95 W Class 3 guess any more');
  ok(hw.filter(function (h) { return h && ['sfp', 'sfp+'].indexOf(h.cage) !== -1; })
      .every(function (h) { return h.poeIn === null && h.poeOut === null; }),
    'the cages derive no PoE either');

  // On a 90 W PoE++ port the inlet is billed its own figure.
  {
    const t = new Topology();
    const sw = t.addDevice(spec(BT_SW), 'sw');
    const far = t.addDevice(sp, 'pd');
    t.connect(far.id, inlet.name, sw.id, 'port1');
    const sim = new Simulator(t);
    sim.computePoe();
    const entry = (sim.poe || []).filter(function (e) { return e.dev === 'sw'; })[0];
    const powered = entry ? entry.ports.filter(function (p) { return p.iface === 'port1'; })[0] : null;
    ok(!!powered && powered.powered === true, 'cabled to a 90 W port, it powers');
    ok(!!powered && powered.draw === row.watts,
      'the allocation is the ' + row.watts + ' W it asked for (' + (powered && powered.draw) + ')');
    ok(!!entry && entry.used === row.watts,
      'the PSE reports ' + row.watts + ' W used (' + (entry && entry.used) + ')');
  }

  // Known gap, pinned: an 802.3af-only port still feeds a passive inlet, at the port's 15.4 W.
  {
    const t = new Topology();
    const sw = t.addDevice(spec(AF_SW), 'sw');
    const far = t.addDevice(sp, 'pd');
    t.connect(far.id, inlet.name, sw.id, 'port1');
    const sim = new Simulator(t);
    sim.computePoe();
    const entry = (sim.poe || []).filter(function (e) { return e.dev === 'sw'; })[0];
    const powered = entry ? entry.ports.filter(function (p) { return p.iface === 'port1'; })[0] : null;
    const afPort = [...sw.interfaces.values()].filter(function (i) { return i.name === 'port1'; })[0];
    ok(!!afPort && afPort.poeOut === 15.4, 'the PSE port really is the 15.4 W 802.3af ceiling');
    ok(!!powered && powered.powered === true,
      'the passive inlet is still shown powered - the allocator has no passive rule');
    ok(!!powered && powered.draw === Math.min(row.watts, 15.4),
      'and is billed at min(ask, 15.4) = ' + Math.min(row.watts, 15.4) + ' (' + (powered && powered.draw) + ')');
    if (row.watts > 15.4) {
      ok(!!powered && powered.requested === row.watts,
        'and the ' + row.watts + ' W ask is kept beside the capped allocation (' +
          (powered && powered.requested) + ')');
    }
  }
});

console.log('');
console.log('== The family prints two figures, so the catalogue must too');
{
  const ap = spec('Wave-AP');
  const pico = spec('Wave-Pico');
  ok(ap.interfaces[0].poeIn !== pico.interfaces[0].poeIn,
    'the 24 W AP and the 10 W Pico do not share a family-wide number');
  const cages = ap.interfaces.filter(function (i) { return i.connector === 'sfp+'; });
  ok(cages.length === 1 && cages[0].name === 'sfp1', 'the Wave AP SFP+ is named sfp1 (' +
    (cages[0] && cages[0].name) + ')');
  ok(Array.isArray(ap.interfaces[0].speedCaps) &&
      ap.interfaces[0].speedCaps.indexOf('100M') !== -1,
    'the Wave AP 2.5G socket keeps the 100M rung its row parenthesizes');
  const gen2 = spec('Wave-AP-Gen2');
  ok(Array.isArray(gen2.interfaces[0].speedCaps) &&
      gen2.interfaces[0].speedCaps.indexOf('100M') === -1,
    'while the Gen2 sheet, whose row prints no rate table, does not invent one');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
