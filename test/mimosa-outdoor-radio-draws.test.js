'use strict';
// The Mimosa shelf carried a PoE class allotment in every inlet that was not the A5c/A5-360 pair:
//
//   c5x / c5x-ip67   poeIn: 25.5   -> printed 12.9 W max  (802.3at Type 2 allotment)
//   c6x              poeIn: 25.5   -> printed 20 W max    (802.3at Type 2 allotment)
//   a5x              poeIn: 51     -> printed 12.9 W max  (802.3bt Type 4 allotment)
//   a6               poeIn: 25.5   -> printed 40 W max    (802.3at Type 2 allotment, UNDER-counted)
//
// computePoe() in engine/simulator.js bills interface.poeIn straight against the switch budget, so four
// radios over-reserved 5.5-38.1 W per port and the A6 under-reserved by 14.5 W. All five are passive-PoE
// boxes: none of them negotiates an 802.3 class, so the allotment named a standard the radio cannot speak.
//
// What the vendors print, read 2026-12-07 from mimosa.co (HTTP 200, application/pdf):
//
//   C5x / C5x IP67  DS-2024-01, 952,381 B
//     Max Power Consumption   9.2 W average; 12.9 W max
//     System Power Method     Passive POE (24-56 VDC)
//     Gigabit Ethernet        10/100/1000-Base-T
//     Max Throughput          PTP/PTMP: 700 Mbps IP (866 PHY)
//
//   C6x             DS-2026-04, 486,839 B
//     Max Power Consumption   20 W
//     System Power Method     Passive PoE
//     PoE Power Supply        Compliant, 24 V (PoE injector not included) / 502-00030 24V 30W
//     Gigabit Ethernet        10/100/1000-BASE-T
//
//   A5x             DS-2023-12, 771,061 B
//     Max Power Consumption   9-12.9 W
//     System Power Method     Passive PoE (24-56 VDC)
//     Max Throughput          Up to 700 Mbps (IP)
//
//   A6              DS-2026-04, 445,243 B
//     Max Power Consumption   40 W
//     Power method            PoE port, or via the separate DC port
//     PoE Power Supply        Passive, 48-56vdc @ 1200mA
//     Network Interface       (1) GbE copper PoE, (2) 10 GbE SFP+ (optical)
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

const C5X_DS = 'https://mimosa.co/sites/default/files/2025-02/Mimosa-Radisys-C5x-DS-2024-01-IP67.pdf';
const C6X_DS = 'https://mimosa.co/sites/default/files/2026-07/Mimosa-Radisys-DS-2026-07-C6x.pdf';
const A5X_DS = 'https://mimosa.co/sites/default/files/2024-07/Mimosa-Radisys-A5x-Datasheet_DS-2023-12.pdf';
const A6_DS = 'https://mimosa.co/sites/default/files/2026-07/Mimosa-Radisys-DS-2026-07-A6.pdf';

const models = [
  { model: 'c5x', watts: 12.9, allotment: 25.5, ds: C5X_DS,
    row: 'Max Power Consumption: 9.2 W average; 12.9 W max',
    ports: '1x 1G RJ45, passive 24-56 V, 700 Mbps IP' },
  { model: 'c5x-ip67', watts: 12.9, allotment: 25.5, ds: C5X_DS,
    row: 'Max Power Consumption: 9.2 W average; 12.9 W max',
    ports: 'same sheet as the base C5x, IP67 enclosure' },
  { model: 'c6x', watts: 20, allotment: 25.5, ds: C6X_DS,
    row: 'Max Power Consumption: 20 W',
    ports: '1x 1G RJ45, passive 24 V, 2.0 Gbps PtP' },
  { model: 'a5x', watts: 12.9, allotment: 51, ds: A5X_DS,
    row: 'Max Power Consumption: 9-12.9 W',
    ports: '1x 1G RJ45, passive 24-56 V, 2x2 700 Mbps IP' },
  { model: 'a6', watts: 40, allotment: 25.5, ds: A6_DS,
    row: 'Max Power Consumption: 40 W',
    ports: '1x 1G RJ45 PoE + 2x 10G SFP+, 8x8' }
];

models.forEach(function (m) {
  console.log('');
  console.log(m.model + ' (' + m.ports + ') states the printed draw, not the class allotment:');
  const s = spec(m.model);
  ok(!!s, m.model + ' is present');
  if (!s) return;
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; })[0] || {};
  ok(s.interfaces.filter(function (i) { return i.type === 'ethernet'; }).length >= 1,
    'it has a copper socket');
  ok(eth.poeIn === m.watts, 'poeIn is ' + m.watts + ' (' + JSON.stringify(eth.poeIn) + ')');
  ok(eth.poeIn !== m.allotment, 'and not the ' + m.allotment + ' W class allotment');
  ok(typeof eth.poeIn === 'number', 'as a number, not true');
  ok(s.capabilities.indexOf('poe-pd') !== -1, 'poe-pd is declared (' + s.capabilities.join(',') + ')');
  ok(s.sourceUrl === m.ds, 'sourceUrl is the vendor sheet', s.sourceUrl);
  ok(String(s.notes).indexOf(m.ds) !== -1, 'the notes cite that datasheet URL');
  ok(String(s.notes).indexOf(m.row) !== -1, 'the notes quote the printed power row', m.row);
  ok(String(s.notes).indexOf(String(m.allotment)) !== -1,
    'and name the ' + m.allotment + ' W allotment it replaced');
  ok(String(s.description).indexOf(String(m.watts) + ' W') !== -1,
    'the description names the draw (' + s.description.slice(-64) + ')');

  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === 1 && hw[0].poeIn === m.watts,
    'the engine derives ' + m.watts + ' W on the one copper port (' +
    hw.map(function (h) { return h.poeIn; }).join(',') + ')');
});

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
function atAllotment(model, old, n) {
  return new Array(n).fill(model).map(function (m, i) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-ALLOT' + i;
    s.interfaces[0].poeIn = old;
    return s;
  });
}
function powered(row) { return row ? row.ports.filter(function (p) { return p.powered; }).length : -1; }
function deny(row) { return row ? row.ports.filter(function (p) { return !p.powered; })[0] : null; }

console.log('');
console.log('Eight A5x sectors fit a 150 W Netonix; at 51 W the old figure funded two:');
const NETONIX = spec('WS-8-150-AC');
ok(!!NETONIX, 'WS-8-150-AC is in the catalogue');
if (NETONIX) {
  const now = labWith(NETONIX, new Array(8).fill('a5x').map(spec));
  ok(now && now.budget === 150, 'the switch budgets 150 W (' + (now && now.budget) + ')');
  ok(now && Math.abs(now.used - 103.2) < 0.001, 'eight printed draws total 103.2 W (' + (now && now.used) + ')');
  ok(now && powered(now) === 8, 'all eight are powered (' + powered(now) + '/8)');

  const before = labWith(NETONIX, atAllotment('a5x', 51, 8));
  ok(before && powered(before) === 2, 'at 51 W only two fit (' + powered(before) + '/8)');
  ok(before && Math.abs(before.used - 102) < 0.001, 'the two spend 102 W (' + (before && before.used) + ')');
  ok(!!deny(before) && Math.abs(deny(before).remaining - 48) < 0.001,
    'the third leaves 48 W unspent (' + (deny(before) && deny(before).remaining) + ')');
  ok(!!deny(before) && /budget exhausted/.test(String(deny(before).reason)), 'and is refused on budget');
}

console.log('');
console.log('Seven C5x subscribers fit a 95 W USW-24-POE; at the 25.5 W allotment only three:');
const USW24 = spec('USW-24-POE');
ok(!!USW24, 'USW-24-POE is in the catalogue');
if (USW24) {
  const now = labWith(USW24, new Array(7).fill('c5x').map(spec));
  ok(now && now.budget === 95, 'the switch budgets 95 W (' + (now && now.budget) + ')');
  ok(now && Math.abs(now.used - 90.3) < 0.001, 'seven printed draws total 90.3 W (' + (now && now.used) + ')');
  ok(now && powered(now) === 7, 'all seven are powered (' + powered(now) + '/7)');

  const before = labWith(USW24, atAllotment('c5x', 25.5, 7));
  ok(before && powered(before) === 3, 'at 25.5 W only three fit (' + powered(before) + '/7)');
  ok(!!deny(before) && Math.abs(deny(before).remaining - 18.5) < 0.001,
    'the fourth leaves 18.5 W unspent (' + (deny(before) && deny(before).remaining) + ')');
}

console.log('');
console.log('Six C6x backhauls fit a 130 W US-8-150W; at 25.5 W the sixth is refused with 2.5 W left:');
const USW8 = spec('US-8-150W');
ok(!!USW8, 'US-8-150W is in the catalogue');
if (USW8) {
  const now = labWith(USW8, new Array(6).fill('c6x').map(spec));
  ok(now && now.budget === 130, 'the switch budgets 130 W (' + (now && now.budget) + ')');
  ok(now && Math.abs(now.used - 120) < 0.001, 'six printed draws total 120 W (' + (now && now.used) + ')');
  ok(now && powered(now) === 6, 'all six are powered (' + powered(now) + '/6)');

  const before = labWith(USW8, atAllotment('c6x', 25.5, 6));
  ok(before && powered(before) === 5, 'at 25.5 W only five fit (' + powered(before) + '/6)');
  ok(!!deny(before) && Math.abs(deny(before).remaining - 2.5) < 0.001,
    'the sixth leaves 2.5 W unspent (' + (deny(before) && deny(before).remaining) + ')');
}

console.log('');
console.log('The A6 was under-counted: a 120 W switch feeds three 40 W A6, not four 25.5 W ones:');
const PRO8 = spec('USW-Pro-8-PoE');
ok(!!PRO8, 'USW-Pro-8-PoE is in the catalogue');
if (PRO8) {
  const now = labWith(PRO8, new Array(4).fill('a6').map(spec));
  ok(now && now.budget === 120, 'the switch budgets 120 W (' + (now && now.budget) + ')');
  ok(now && Math.abs(now.used - 120) < 0.001, 'three printed draws spend the budget exactly (' + (now && now.used) + ')');
  ok(now && powered(now) === 3, 'three are powered (' + powered(now) + '/4)');
  ok(!!deny(now) && Math.abs(deny(now).remaining - 0) < 0.001,
    'the fourth is refused with nothing left (' + (deny(now) && deny(now).remaining) + ')');

  const before = labWith(PRO8, atAllotment('a6', 25.5, 4));
  ok(before && powered(before) === 4, 'at 25.5 W all four looked powered (' + powered(before) + '/4)');
  ok(before && Math.abs(before.used - 102) < 0.001, 'spending 102 W of the 120 (' + (before && before.used) + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
