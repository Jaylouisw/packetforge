'use strict';
// The LHG 5 family's one inlet - the 802.11ac board and the two Wi-Fi 6 boards that replaced it.
//
// Three sheets, one copper socket apiece, and not one of them stated what the box draws:
//
//   devices/mikrotik/RBLHGG-5acD.json   spelled `poeIn: 12.95`, the 802.3af class-0 ceiling, on a
//                                       passive 10-30 V inlet that negotiates no class at all
//   devices/mikrotik/lhg-5axd.json      spelled no `poeIn` - a silent socket
//   devices/mikrotik/lhg-5axd-xl.json   spelled no `poeIn` - a silent socket
//
// A silent socket is not a free one here: `derivePortHardware()` guesses a drawing port for a PoE
// powered device, and `isPoePd()` answers yes for every `category: "ptp"` board, so the guess billed
// 12.95 W for all three. Measured before this change, with an Aruba CX 6000 370 W PSE on eth1:
//
//   LHG 5 ac 12.95 W | LHG 5 ax 12.95 W | LHG XL 5 ax 12.95 W = 38.85 W for 18 W of radios.
//
// What the vendor prints, read 2026-12-07 from each sheet's own product page:
//
//   RBLHGG-5acD  "Max power consumption 8 W"  "PoE in Passive PoE"  "PoE in input Voltage 10-30 V"
//   LHG-5axD     "Max power consumption 5 W"  "PoE in Passive PoE"  "PoE in input Voltage 12-28 V"
//   LHG-5axD-XL  "Max power consumption 5 W"  "PoE in Passive PoE"  "PoE in input Voltage 12-28 V"
//
// All three print "Number of DC inputs 1 (PoE-IN)" and "10/100/1000 Ethernet ports 1", and none prints
// a PoE-out row: the board feeds nobody, so no sheet gets a `poeOut`.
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

// The printed rows, per sheet. `code` is the product code the vendor table's first row carries.
const ROWS = [
  { model: 'RBLHGG-5acD', label: 'LHG 5 ac', code: 'RBLHGG-5acD', watts: 8, volt: '10-30 V',
    url: 'https://mikrotik.com/product/lhg_5_ac', radio: '867M' },
  { model: 'LHG-5axD', label: 'LHG 5 ax', code: 'LHG-5axD', watts: 5, volt: '12-28 V',
    url: 'https://mikrotik.com/product/lhg_5_ax', radio: '1.2G' },
  { model: 'LHG-5axD-XL', label: 'LHG XL 5 ax', code: 'LHG-5axD-XL', watts: 5, volt: '12-28 V',
    url: 'https://mikrotik.com/product/lhg_5_ax_xl', radio: '1.2G' }
];

for (const row of ROWS) {
  const sheet = sheetOf(row.model);
  console.log('');
  console.log(row.label + ' (' + row.code + '):');
  ok(!!sheet, row.model + ' is in the catalogue');
  if (!sheet) { continue; }
  ok(sheet.category === 'ptp', 'category is ptp (' + sheet.category + ')');
  ok(sheet.label === row.label, 'the label is the marketing name, without the vendor prefix (' + sheet.label + ')');
  ok(sheet.sourceUrl === row.url, 'sourceUrl is the page that prints the rows (' + sheet.sourceUrl + ')');

  const copper = sheet.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
  const inlet = copper[0] || {};
  ok(inlet.name === 'eth1', 'named eth1, the spelling of every MikroTik sheet (' + inlet.name + ')');
  ok(inlet.speed === '1G', 'a 10/100/1000 port (' + inlet.speed + ')');
  ok(inlet.poeIn === row.watts, 'it draws the printed ' + row.watts + ' W (' + JSON.stringify(inlet.poeIn) + ')');
  ok(typeof inlet.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(inlet.poeOut === undefined, 'and sources nothing: the vendor prints no PoE-out row');

  ok(sheet.capabilities.indexOf('poe-pd') !== -1, 'poe-pd: the vendor row "Number of DC inputs 1 (PoE-IN)"');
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
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && (h.cage === 'rj45' || h.cage === 'combo'); });
  ok(hw.length === 1, 'one RJ45 cage on the board (' + hw.length + ')');
  ok(hw.length === 1 && hw[0].poeIn === row.watts,
    'drawn at ' + row.watts + ' W (' + hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    'no port carries the inferred 12.95 W 802.3af figure any more');
}

console.log('');
console.log('A PSE is billed the three printed draws, not three class-0 guesses:');
const pseSpec = catalog.filter(function (d) { return d.vendor === 'aruba' && d.model === 'CX 6000 24G CL4 PoE 4SFP 370W'; })[0];
ok(!!pseSpec, 'the Aruba CX 6000 370 W PSE is in the catalogue');
if (pseSpec) {
  const t = new Topology();
  t.addDevice(pseSpec, 'sw1');
  const ports = [...t.devices.get('sw1').interfaces.values()].filter(function (i) { return i.hardware.poeOut > 0; });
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
  ok(!!sw && sw.used === 18, 'the PSE spends 18 W - 8 + 5 + 5 (' + (sw && sw.used) + ' W)');
  ok(draws.slice().sort(function (a, b) { return a - b; }).join(',') === '5,5,8',
    'and each port is billed its own draw (' + draws.join(',') + ')');
  ok(Math.round(3 * 12.95 * 1000) / 1000 === 38.85, 'the old figure billed 38.85 W for the same three cables');
}

console.log('');
console.log('The rest of the LHG line still states what its own page prints:');
[ ['RBLHG-5nD', 6], ['RBLHG-5HPnD', 7], ['RBLHG-5HPnD-XL', 7] ].forEach(function (pair) {
  const s = sheetOf(pair[0]);
  ok(!!s, pair[0] + ' is in the catalogue');
  if (!s) { return; }
  const c = s.interfaces.filter(function (i) { return i.type === 'ethernet' && i.poeIn; });
  ok(c.length === 1 && c[0].poeIn === pair[1], pair[0] + ' draws ' + pair[1] + ' W (' +
    c.map(function (i) { return i.poeIn; }).join(',') + ')');
});

console.log('');
console.log('No sheet in this family bills the class-0 default:');
const family = catalog.filter(function (s) {
  return s.vendor === 'mikrotik' && /^(?:RBLHGG-5acD|LHG-5axD(?:-XL)?)$/i.test(s.model);
});
ok(family.length === 3, 'three sheets spell this family (' + family.map(function (s) { return s.model; }).join(',') + ')');
const guessers = family.filter(function (s) {
  return s.interfaces.some(function (i) { return i.poeIn === 12.95; });
});
ok(guessers.length === 0, 'none of them spells 12.95 W',
  guessers.map(function (s) { return s.model; }).join(','));
const silent = family.filter(function (s) {
  return s.capabilities.indexOf('poe-pd') !== -1 &&
    !s.interfaces.some(function (i) { return typeof i.poeIn === 'number' && i.poeIn > 0; });
});
ok(silent.length === 0, 'and none is a silent socket: a PD capability with no wattage beside it',
  silent.map(function (s) { return s.model; }).join(','));

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
