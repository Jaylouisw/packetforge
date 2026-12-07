'use strict';
// The three LHG sheets whose page printed a wattage the sheet never carried.
//
// Each of these boards is category "ptp", and isPoePd() in engine/media.js answers yes for every
// PTP radio, so a socket with no poeIn was filled with the 802.3af class-0 ceiling and the box was
// billed 12.95 W:
//
//   devices/mikrotik/rblhg-2nd.json          eth1 silent -> 12.95 W  (page prints 5 W)
//   devices/mikrotik/rblhg-2nd-xl.json       eth1 silent -> 12.95 W  (page prints 5 W)
//   devices/mikrotik/rblhgg-5hpacd-xl.json   eth1 silent -> 12.95 W  (page prints 8 W)
//
// What the vendor prints, read 2026-12-07 from each sheet's own product page:
//
//   RBLHG-2nD      "Max power consumption 5 W"  "PoE in Passive PoE"  "PoE in input Voltage 10-30 V"
//   RBLHG-2nD-XL   "Max power consumption 5 W"  "PoE in Passive PoE"  "PoE in input Voltage 10-30 V"
//   RBLHGG-5acD-XL "Max power consumption 8 W"  "PoE in Passive PoE"  "PoE in input Voltage 10-30 V"
//
// All three print "Number of DC inputs 1 (PoE-IN)" and no PoE-out row, so no sheet gets a poeOut.
// None prints an 802.3af/at row: a 10-30 V passive inlet negotiates no class, which is why the
// sheets carry poe-pd + passive-poe and no 802.3af/802.3at token.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function sheetOf(model) {
  return catalog.filter(function (s) { return s.vendor === 'mikrotik' && s.model === model; })[0];
}

// code is the product code the vendor table's first row carries; speed is the printed port rate.
const ROWS = [
  { model: 'RBLHG-2nD', label: 'LHG 2', code: 'RBLHG-2nD', watts: 5, volt: '10-30 V', speed: '100M',
    url: 'https://mikrotik.com/product/lhg_2', radio: '300M' },
  { model: 'RBLHG-2nD-XL', label: 'LHG XL 2', code: 'RBLHG-2nD-XL', watts: 5, volt: '10-30 V', speed: '100M',
    url: 'https://mikrotik.com/product/lhg_xl_2', radio: '300M' },
  { model: 'RBLHGG-5HPacD-XL', label: 'LHG XL 5 ac', code: 'RBLHGG-5acD-XL', watts: 8, volt: '10-30 V', speed: '1G',
    url: 'https://mikrotik.com/product/lhg_xl_5_ac', radio: '867M' }
];

for (const row of ROWS) {
  const sheet = sheetOf(row.model);
  console.log('');
  console.log(row.label + ' (' + row.code + '):');
  ok(!!sheet, row.model + ' is in the catalogue');
  if (!sheet) { continue; }
  ok(sheet.category === 'ptp', 'category is ptp (' + sheet.category + ')');
  ok(sheet.label === row.label, 'the label is the marketing name (' + sheet.label + ')');
  ok(sheet.sourceUrl === row.url, 'sourceUrl is the page that prints the rows (' + sheet.sourceUrl + ')');

  const copper = sheet.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
  const inlet = copper[0] || {};
  ok(inlet.name === 'eth1', 'named eth1 (' + inlet.name + ')');
  ok(inlet.speed === row.speed, 'a ' + row.speed + ' port (' + inlet.speed + ')');
  ok(inlet.poeIn === row.watts, 'it draws the printed ' + row.watts + ' W (' + JSON.stringify(inlet.poeIn) + ')');
  ok(typeof inlet.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(inlet.poeOut === undefined, 'and sources nothing: the vendor prints no PoE-out row');

  ok(sheet.capabilities.indexOf('poe-pd') !== -1, 'poe-pd: "Number of DC inputs 1 (PoE-IN)"');
  ok(sheet.capabilities.indexOf('passive-poe') !== -1, 'passive-poe: "PoE in Passive PoE"');
  ok(sheet.capabilities.indexOf('802.3af') === -1,
    'no 802.3af token: a passive ' + row.volt + ' inlet negotiates no class (' + sheet.capabilities.join(',') + ')');
  ok(sheet.capabilities.indexOf('802.3at') === -1, 'and no 802.3at token');

  const notes = String(sheet.notes);
  [ '"Product code ' + row.code + '"',
    '"Number of DC inputs 1 (PoE-IN)"',
    '"Max power consumption ' + row.watts + ' W"',
    '"PoE in Passive PoE"',
    '"PoE in input Voltage ' + row.volt + '"' ].forEach(function (q) {
    ok(notes.indexOf(q) !== -1, 'notes quote ' + q);
  });

  const radio = sheet.interfaces.filter(function (i) { return i.type === 'wireless'; })[0];
  ok(!!radio && radio.speed === row.radio, 'the radio keeps its printed rate (' + (radio && radio.speed) + ')');

  console.log('');
  console.log('The engine derives one drawing port at ' + row.watts + ' W:');
  const dev = new Topology().addDevice(sheet);
  const drawn = [...dev.interfaces.values()].filter(function (i) { return i.hardware && i.hardware.poeIn; });
  ok(drawn.length === 1, 'exactly one drawing port on the board (' + drawn.map(function (i) { return i.name; }).join(',') + ')');
  ok(drawn.length === 1 && drawn[0].name === 'eth1', 'it is the copper inlet, not the radio');
  ok(drawn.length === 1 && drawn[0].hardware.poeIn === row.watts,
    'drawn at ' + row.watts + ' W (' + drawn.map(function (i) { return i.hardware.poeIn; }).join(',') + ')');
  ok(drawn.filter(function (i) { return i.hardware.poeIn === 12.95; }).length === 0,
    'no port carries the inferred 12.95 W 802.3af figure any more');
}

console.log('');
console.log('A PSE is billed the three printed draws, not three class-0 guesses:');
const pseSpec = catalog.filter(function (d) {
  return d.vendor === 'aruba' && d.model === 'CX 6000 24G CL4 PoE 4SFP 370W';
})[0];
ok(!!pseSpec, 'the Aruba CX 6000 370 W PSE is in the catalogue');
if (pseSpec) {
  const t = new Topology();
  t.addDevice(pseSpec, 'sw1');
  const ports = [...t.devices.get('sw1').interfaces.values()]
    .filter(function (i) { return i.hardware.poeOut > 0; });
  ok(ports.length >= 3, 'the PSE has at least three sourcing ports (' + ports.length + ')');
  let n = 0;
  for (const row of ROWS) {
    const sheet = sheetOf(row.model);
    if (!sheet) { continue; }
    t.addDevice(sheet, 'r' + n);
    t.connect('r' + n, 'eth1', 'sw1', ports[n].name);
    n++;
  }
  ok(n === 3, 'three radios on three cables (' + n + ')');
  const sim = new Simulator(t);
  sim.computePoe();
  const sw = sim.poe.filter(function (p) { return p.dev === 'sw1'; })[0];
  const draws = sw ? sw.ports.filter(function (p) { return p.powered; }).map(function (p) { return p.draw; }) : [];
  ok(!!sw && sw.used === 18, 'the PSE spends 18 W - 5 + 5 + 8 (' + (sw && sw.used) + ' W)');
  ok(draws.slice().sort(function (a, b) { return a - b; }).join(',') === '5,5,8',
    'and each port is billed its own draw (' + draws.join(',') + ')');
  ok(Math.round(3 * 12.95 * 1000) / 1000 === 38.85, 'the old figure billed 38.85 W for the same three cables');
}

console.log('');
console.log('The boards that share this inlet keep their own printed figure:');
[ ['RBLHGG-5acD', 8], ['RBLHG-5nD', 6], ['RBLHG-5HPnD', 7], ['RBLHG-5HPnD-XL', 7] ].forEach(function (pair) {
  const s = sheetOf(pair[0]);
  ok(!!s, pair[0] + ' is in the catalogue');
  if (!s) { return; }
  const c = s.interfaces.filter(function (i) { return i.type === 'ethernet' && i.poeIn; });
  ok(c.length === 1 && c[0].poeIn === pair[1], pair[0] + ' still draws ' + pair[1] + ' W (' +
    c.map(function (i) { return i.poeIn; }).join(',') + ')');
});

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
