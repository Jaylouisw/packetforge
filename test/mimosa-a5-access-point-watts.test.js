'use strict';
// The last two Mimosa inlets still carrying the 802.3at Type 2 Class 4 allotment
// (25.5 W) were the A5 pair - the two the shelf run of 2026-12-07 deliberately
// left alone because they are 802.3at boxes rather than passive-PoE ones. They
// are 802.3at, but they are not 25.5 W: Mimosa prints 25 W on both sheets, and
// the half watt the port over-reserved is exactly the half watt that decides
// whether the sixth sector fits a 150 W Netonix.
//
// What the vendor prints, read 2026-12-07 from mimosa.co (HTTP 200, application/pdf,
// text layer):
//
//   A5c   DS-2023-12
//     Max Power Consumption    25 W
//     System Power Method      802.3at compliant
//     PoE Power Supply         Passive POE compliant, 48-56 V
//     MIMO                     4x4:4 MIMO OFDM up to 256-QAM
//     Frequency Range          5150-6400 MHz
//     Client Capacity          64 clients (WiFi Interop); 44 (SRS)
//
//   A5    DS-2023-12
//     Max Power Consumption    25 W
//     System Power Method      802.3 at compliant
//     PoE Power Supply         802.3at and Passive POE compliant, 48-56 V
//     MIMO                     4x4:4 MIMO OFDM up to 256-QAM
//     Client Capacity          100 clients (WiFi Interop); 44 (SRS)
//
// Both descriptions also carried the sibling's numbers (the A5c claimed 100
// clients and 4.9 GHz, the A5-360 claimed 2x2:2), so the same read repaired them.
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

const A5C_DS = 'https://mimosa.co/sites/default/files/2024-07/Mimosa-Radisys-A5c-Datasheet_DS-2023-12.pdf';
const A5_DS = 'https://mimosa.co/sites/default/files/2024-07/Mimosa-Radisys-A5-Datasheet_DS-2023-12.pdf';

const CASES = [
  { model: 'A5c', watts: 25, ds: A5C_DS, clients: '64 clients',
    ports: '1x 1G RJ45, 802.3at, 4x N female' },
  { model: 'a5-360-14', watts: 25, ds: A5_DS, clients: '100 clients',
    ports: '1x 1G RJ45, 802.3at/passive, integrated 14 dBi omni' }
];

console.log('Two 802.3at sectors draw 25 W, not the 25.5 W class-4 allotment:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  ok(!!s, c.model + ' is in the catalogue');
  if (!s) return;
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; })[0] || {};
  ok(eth.poeIn === c.watts, c.model + ' poeIn is ' + c.watts + ' (' + JSON.stringify(eth.poeIn) + ')');
  ok(eth.poeIn !== 25.5, c.model + ' does not carry the 25.5 W allotment');
  ok(typeof eth.poeIn === 'number', c.model + ' poeIn is a number, not true');
  ok(s.interfaces.filter(function (i) { return i.type === 'ethernet'; }).length === 1,
    c.model + ' has exactly one copper socket');
  ok(s.capabilities.indexOf('poe-pd') !== -1, c.model + ' declares poe-pd');
  ok(s.capabilities.indexOf('802.3at') !== -1, c.model + ' declares 802.3at');
  ok(s.sourceUrl === c.ds, c.model + ' cites the vendor sheet as sourceUrl', s.sourceUrl);
  ok(String(s.notes).indexOf(c.ds) !== -1, c.model + ' notes cite that URL');
  ok(String(s.notes).indexOf('Max Power Consumption: 25 W') !== -1,
    c.model + ' notes quote the printed power row');
  ok(String(s.notes).indexOf('25.5') !== -1, c.model + ' notes name the allotment it replaced');
  ok(String(s.description).indexOf('25 W') !== -1,
    c.model + ' description names the draw (' + s.description.slice(-56) + ')');
  ok(String(s.notes).indexOf('4x4:4') !== -1, c.model + ' notes record the 4x4:4 radio');
  ok(String(s.notes).indexOf(c.clients) !== -1, c.model + ' notes record the ' + c.clients + ' capacity');

  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === 1 && hw[0].poeIn === c.watts,
    'the engine derives ' + c.watts + ' W on the one copper port (' +
    hw.map(function (h) { return h.poeIn; }).join(',') + ')');
});

console.log('');
console.log('The A5c description no longer borrows the sibling numbers:');
const a5c = spec('A5c');
ok(!!a5c && String(a5c.description).indexOf('100 clients') === -1,
  'it no longer claims 100 clients, which is the A5 figure');
ok(!!a5c && String(a5c.description).indexOf('4.9') === -1,
  'it no longer claims the A5 low band edge');
ok(!!a5c && String(a5c.description).indexOf('64 clients') !== -1, 'it names its own 64 clients');
const a5 = spec('a5-360-14');
ok(!!a5 && String(a5.description).indexOf('2x2') === -1, 'the A5-360 no longer claims 2x2:2');
ok(!!a5 && String(a5.description).indexOf('4x4:4') !== -1, 'it names its 4x4:4 radio');

function labWith(pseSpec, pds) {
  const t = new Topology();
  const pse = t.addDevice(pseSpec, 'PSE1');
  const outlets = [...pse.interfaces.values()].filter(function (i) { return i.hardware.poeOut; })
    .map(function (i) { return i.name; });
  pds.forEach(function (s, idx) {
    const c = t.addDevice(s, 'PD' + idx);
    t.connect(c.id, 'eth0', pse.id, outlets[idx]);
  });
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'PSE1'; })[0];
}
function atAllotment(model, n) {
  return new Array(n).fill(model).map(function (m, i) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-ALLOT' + i;
    s.interfaces[0].poeIn = 25.5;
    return s;
  });
}
function powered(row) { return row ? row.ports.filter(function (p) { return p.powered; }).length : -1; }
function deny(row) { return row ? row.ports.filter(function (p) { return !p.powered; })[0] : null; }

const NETONIX = spec('WS-8-150-AC');
ok(!!NETONIX, 'WS-8-150-AC is in the catalogue');

['A5c', 'a5-360-14'].forEach(function (model) {
  console.log('');
  console.log('Six ' + model + ' fit a 150 W Netonix at the printed 25 W; at 25.5 W the sixth is refused:');
  if (!NETONIX) return;
  const now = labWith(NETONIX, new Array(6).fill(model).map(spec));
  ok(now && now.budget === 150, 'the switch budgets 150 W (' + (now && now.budget) + ')');
  ok(now && Math.abs(now.used - 150) < 0.001, 'six printed draws spend it exactly (' + (now && now.used) + ')');
  ok(now && powered(now) === 6, 'all six are powered (' + powered(now) + '/6)');

  const before = labWith(NETONIX, atAllotment(model, 6));
  ok(before && powered(before) === 5, 'at the 25.5 W allotment only five fit (' + powered(before) + '/6)');
  ok(before && Math.abs(before.used - 127.5) < 0.001, 'the five spend 127.5 W (' + (before && before.used) + ')');
  ok(!!deny(before) && Math.abs(deny(before).remaining - 22.5) < 0.001,
    'the sixth leaves 22.5 W unspent (' + (deny(before) && deny(before).remaining) + ')');
  ok(!!deny(before) && /budget exhausted/.test(String(deny(before).reason)),
    'and is refused on budget, half a watt per port short');
});

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
