'use strict';
// Six airMAX ac 5 GHz CPE/radio sheets, one inherited number and one silence.
//
// poeIn: 12.95 is the 802.3af Class 3 PD allotment - what a PSE must reserve for a
// Class 3 negotiator - and computePoe() bills interface.poeIn straight against the PSE
// budget. Five airMAX ac sheets carried it on boxes that do no 802.3af negotiation at
// all: they take 24 V on the spare pairs (4, 5+ / 7, 8-), which is why Ubiquiti prints a
// "Max. Power Consumption" row well below 12.95 W and a 22-27 V input window. The sixth,
// the NanoStation 5AC Loco, spelled no poeIn and inherited the same guess from
// derivePortHardware().
//
// What Ubiquiti prints, read 2026-12-07 (all HTTP 200):
//
//   LBE-5AC-Gen2   7 W   1 GbE, 24V 0.3A adapter in bundle, 24V +-10%
//   LBE-5AC-XR     7 W   1 GbE, 24V 0.5A adapter in bundle, 22-27V
//   NBE-5AC-Gen2   8.5 W 2 GbE - one inlet plus a 24V passive passthrough out, 20-27V
//   PBE-5AC-400    8 W   1 GbE, 24V 0.5A adapter in bundle
//   RP-5AC-Gen2    9.5 W 1 GbE, 24V 1A adapter in bundle, 18-26V
//   Loco5AC        7 W   1 GbE, 24V 0.3A supply (not included), 22-27V
//
// Every one is passive-poe only: no 802.3af/802.3at claim and no poe-pd, because a 24 V
// spare-pair input is not a standard PD.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }

const CEILING = 12.95;
const CASES = [
  { model: 'LBE-5AC-Gen2', watts: 7, ports: 1, pse: 0, row: 'Max. Power Consumption - "7W"',
    host: 'dl.ui.com/datasheets/LiteBeam/LiteBeam_AC_Gen2_DS.pdf' },
  { model: 'LBE-5AC-XR', watts: 7, ports: 1, pse: 0, row: 'Max. Power Consumption - "7W"',
    host: 'store.ui.com/us/en/products/lbe-5ac-xr' },
  { model: 'NBE-5AC-Gen2', watts: 8.5, ports: 2, pse: 1, row: 'Max. Power Consumption - "8.5W"',
    host: 'techspecs.ui.com/uisp/wireless/nanobeam-5ac' },
  { model: 'PBE-5AC-400', watts: 8, ports: 1, pse: 0, row: 'Max. Power Consumption - "8W"',
    host: 'dl.ui.com/qsg/PBE-5AC-400/PBE-5AC-400_EN.html' },
  { model: 'RP-5AC-Gen2', watts: 9.5, ports: 1, pse: 0, row: 'Max. Power Consumption - "9.5W"',
    host: 'techspecs.ui.com/uisp/wireless/rocket-5ac-prism' },
  { model: 'Loco5AC', watts: 7, ports: 1, pse: 0, row: 'Max. Power Consumption - "7W"',
    host: 'techspecs.ui.com/uisp/wireless/loco5ac' }
];

console.log('All six airMAX ac sheets are in the catalogue with the sockets the vendor counts:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  ok(!!s, c.model + ' is present');
  if (!s) return;
  ok(s.category === 'ptp', 'it is a CPE/radio (' + s.category + ')');
  const copper = s.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === c.ports, c.ports + ' RJ45 jack(s) (' + copper.length + ')');
  ok(copper.filter(function (i) { return i.poeIn; }).length === 1, 'exactly one inlet');
  ok(copper.filter(function (i) { return i.poeOut; }).length === c.pse,
    c.pse + ' passthrough jack(s) (' + copper.filter(function (i) { return i.poeOut; }).length + ')');
});

console.log('');
console.log('Every inlet states the printed max draw, not the 802.3af class allotment:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const eth = s.interfaces.filter(function (i) { return i.name === 'eth0'; })[0] || {};
  ok(eth.poeIn === c.watts, c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(eth.poeIn !== CEILING, 'and not the 12.95 W Class 3 figure');
  ok(s.capabilities.indexOf('passive-poe') !== -1, 'passive-poe is declared');
  ['802.3af', '802.3at', 'poe-pd'].forEach(function (t) {
    ok(s.capabilities.indexOf(t) === -1, 'no ' + t + ' claim on a 24 V spare-pair input');
  });
  ok(String(s.notes).indexOf(c.row) !== -1, 'the notes quote ' + c.row);
  ok(String(s.sourceUrl).indexOf(c.host.split('/')[0]) !== -1 ||
     String(s.notes).indexOf(c.host) !== -1,
    'the page it was read from is recorded (' + c.host + ')');
  ok(!(s.poe && typeof s.poe.budgetW === 'number'),
    'and no device-level PSE budget: a CPE is not a source');
});

console.log('');
console.log('The engine derives the printed draw, and no copper port still holds the guess:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  const drawing = hw.filter(function (h) { return h.poeIn; });
  ok(drawing.length === 1 && drawing[0].poeIn === c.watts,
    c.model + ': one drawing copper port at ' + c.watts + ' W (' +
      drawing.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === CEILING; }).length === 0,
    'no port carries the inherited 12.95 W figure any more');
  ok(hw.filter(function (h) { return h.poeOut; }).every(function (h) { return h.poeIn === false; }),
    'a passthrough jack is a PSE only, never a PD');
});

console.log('');
console.log('The NanoBeam Gen2 second jack is the 24 V passive passthrough the guide names:');
const NBE = spec('NBE-5AC-Gen2');
if (NBE) {
  const out = NBE.interfaces.filter(function (i) { return i.name === 'eth1'; })[0] || {};
  ok(out.poeOut === true, 'eth1 sources power');
  ok(out.poeOutClass === 'passive', 'as a passive class, not 802.3at (' + out.poeOutClass + ')');
  ok(out.poeIn === false, 'and cannot itself be fed (poeIn false, not a guess)');
  ok(typeof out.poeOut === 'boolean', 'with no wattage printed, since Ubiquiti prints none');
  ok(String(NBE.notes).indexOf('PoE Passthrough') !== -1, 'the notes quote the passthrough row');
  ok(NBE.poe && NBE.poe.passthrough === true, 'and the file declares it a passthrough, not a source');
  ok(NBE.poe && NBE.poe.budgetW === undefined, 'so no budgetW is invented for upstream power');
}

function labWith(pseSpec, pds) {
  const t = new Topology();
  const pse = t.addDevice(pseSpec, 'PSE1');
  const outlets = [...pse.interfaces.values()].filter(function (i) { return i.hardware.poeOut; })
    .map(function (i) { return i.name; });
  ok(outlets.length >= pds.length, 'the source has ' + outlets.length + ' PSE ports for ' + pds.length + ' PEs');
  pds.forEach(function (s, idx) {
    const pd = t.addDevice(s, 'PD' + idx);
    t.connect(pd.id, 'eth0', pse.id, outlets[idx]);
  });
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'PSE1'; })[0];
}
function nOf(name, n) { return new Array(n).fill(name); }
function powered(row) { return row ? row.ports.filter(function (p) { return p.powered; }).length : -1; }
function atCeiling(models) {
  return models.map(function (m, i) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-CEILING' + i;
    s.interfaces.filter(function (x) { return x.name === 'eth0'; })[0].poeIn = CEILING;
    return s;
  });
}

const ES10XP = spec('ES-10XP');
ok(!!ES10XP, 'ES-10XP is in the catalogue');
ok(ES10XP && ES10XP.poe && ES10XP.poe.budgetW === 52, 'and budgets 52 W');

console.log('');
console.log('Five LiteBeams fit an EdgeSwitch XP 10 on 35 W; at 12.95 W apiece they did not:');
if (ES10XP) {
  const now = labWith(ES10XP, nOf('LBE-5AC-Gen2', 5).map(spec));
  ok(now && powered(now) === 5, 'all five are powered (' + powered(now) + '/5)');
  ok(now && Math.abs(now.used - 35) < 0.001, 'for 35.0 W (' + (now && now.used) + ')');
  const before = labWith(ES10XP, atCeiling(nOf('LBE-5AC-Gen2', 5)));
  ok(before && powered(before) === 4, 'at the old 12.95 W only four were (' + powered(before) + '/5)');
  const denied = before && before.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && /budget exhausted/.test(String(denied.reason)),
    'and the fifth was refused on budget, not on silence (' + (denied && denied.reason) + ')');
}

console.log('');
console.log('A 24 W passive injector feeds the NanoBeam on its printed 8.5 W:');
const INJ = spec('POE-24-24W');
if (INJ) {
  const t = new Topology();
  const inj = t.addDevice(INJ, 'PSE1');
  const pd = t.addDevice(spec('NBE-5AC-Gen2'), 'PD0');
  t.connect(pd.id, 'eth0', inj.id, 'poe');
  const sim = new Simulator(t);
  sim.computePoe();
  const row = sim.poe.filter(function (p) { return p.dev === 'PSE1'; })[0];
  ok(!!row && row.ports.length === 1 && row.ports[0].powered === true,
    'the one outlet powers it');
  ok(!!row && Math.abs(row.used - 8.5) < 0.001,
    'billing 8.5 W of the 24 W budget, not 12.95 (' + (row && row.used) + ')');
  ok(!!row && Math.abs(row.budget - row.used - 15.5) < 0.001,
    'and leaving 15.5 W (' + (row && (row.budget - row.used)) + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
