'use strict';
// The two 60 GHz LHG CPEs: one product-code letter apart, two different PoE standards.
//
// RBLHG-60ad (LHG Lite60) and RBLHGG-60ad (LHG 60G) are both category "ptp", and isPoePd() in
// engine/media.js answers yes for every PTP radio - so both of their silent inlets were filled
// with the 802.3af class-0 ceiling of 12.95 W. Their own vendor material prints 4 W and 5 W, and
// the two inlets are not the same inlet: the Lite60 is passive PoE at 12-30 V (no 802.3 row at
// all), while the LHG 60G prints "PoE in 802.3af/at" over a 12-57 V range.
//
// What the pages print, read 2026-12-07:
//
//   https://mikrotik.com/product/lhg_lite60
//     "Product code RBLHG-60ad"   "Number of DC inputs 1 (PoE-IN)"
//     "Max power consumption 4 W"  "PoE in Passive PoE"   "PoE in input Voltage 12-30 V"
//     "10/100 Ethernet ports 1"
//
//   https://mikrotik.com/product/lhg_60g
//     "Product code RBLHGG-60ad"  "Number of DC inputs 1 (PoE-IN)"
//     "Max power consumption 5 W"  "PoE in 802.3af/at"    "PoE in input Voltage 12-57 V"
//     "10/100/1000 Ethernet ports 1"
//
//   https://cdn.mikrotik.com/web-assets/product_files/LHG_G-60ad_200544.pdf (the vendor brochure)
//     "PoE in 802.3af/at"  "Supported input voltage 12 V - 57 V (802.3af/at and passive PoE)"
//     "Max power consumption 5 W"  "10/100/1000 Ethernet ports 1"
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

const lite = sheetOf('RBLHG-60ad');
const sixty = sheetOf('RBLHGG-60ad');

console.log('LHG Lite60 (RBLHG-60ad):');
ok(!!lite, 'the sheet is in the catalogue');
ok(!!lite && lite.category === 'ptp', 'category is ptp, which is why the guess ran (' + (lite && lite.category) + ')');
ok(!!lite && lite.sourceUrl === 'https://mikrotik.com/product/lhg_lite60',
  'sourceUrl is the page that prints the rows (' + (lite && lite.sourceUrl) + ')');
const liteIf = (lite && lite.interfaces) || [];
const liteCopper = liteIf.filter(function (i) { return i.type === 'ethernet'; });
ok(liteCopper.length === 1, 'one copper socket ("10/100 Ethernet ports 1"; got ' + liteCopper.length + ')');
ok(liteCopper[0] && liteCopper[0].name === 'eth1', 'it is eth1 (' + (liteCopper[0] && liteCopper[0].name) + ')');
ok(liteCopper[0] && liteCopper[0].speed === '100M', 'at the printed 100M rate (' + (liteCopper[0] && liteCopper[0].speed) + ')');
ok(liteCopper[0] && liteCopper[0].poeIn === 4, 'and it states the printed 4 W (' + JSON.stringify(liteCopper[0] && liteCopper[0].poeIn) + ')');
ok(liteCopper[0] && typeof liteCopper[0].poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
ok(liteCopper[0] && liteCopper[0].poeOut === undefined, 'it sources nothing: the page prints no PoE-out row');
const liteCaps = (lite && lite.capabilities) || [];
ok(liteCaps.indexOf('poe-pd') !== -1, 'poe-pd: "Number of DC inputs 1 (PoE-IN)"');
ok(liteCaps.indexOf('passive-poe') !== -1, 'passive-poe: "PoE in Passive PoE" at 12-30 V');
ok(liteCaps.indexOf('802.3af') === -1, 'no 802.3af token - 48 V is outside a 12-30 V inlet');
ok(liteCaps.indexOf('802.3at') === -1, 'and no 802.3at either');
const liteNotes = String(lite && lite.notes);
[ '"Product code RBLHG-60ad"',
  '"Number of DC inputs 1 (PoE-IN)"',
  '"Max power consumption 4 W"',
  '"PoE in Passive PoE"',
  '"PoE in input Voltage 12-30 V"',
  '"10/100 Ethernet ports 1"' ].forEach(function (q) {
  ok(liteNotes.indexOf(q) !== -1, 'notes quote ' + q);
});

console.log('');
console.log('LHG 60G (RBLHGG-60ad):');
ok(!!sixty, 'the sheet is in the catalogue');
ok(!!sixty && sixty.category === 'ptp', 'category is ptp too (' + (sixty && sixty.category) + ')');
ok(!!sixty && sixty.sourceUrl === 'https://mikrotik.com/product/lhg_60g',
  'it now names the page that prints the rows (' + (sixty && sixty.sourceUrl) + ')');
const sixtyIf = (sixty && sixty.interfaces) || [];
const sixtyCopper = sixtyIf.filter(function (i) { return i.type === 'ethernet'; });
ok(sixtyCopper.length === 1, 'one copper socket ("10/100/1000 Ethernet ports 1"; got ' + sixtyCopper.length + ')');
ok(sixtyCopper[0] && sixtyCopper[0].name === 'eth1', 'it is eth1 (' + (sixtyCopper[0] && sixtyCopper[0].name) + ')');
ok(sixtyCopper[0] && sixtyCopper[0].speed === '1G', 'at the printed gigabit rate (' + (sixtyCopper[0] && sixtyCopper[0].speed) + ')');
ok(sixtyCopper[0] && sixtyCopper[0].poeIn === 5, 'and it states the printed 5 W (' + JSON.stringify(sixtyCopper[0] && sixtyCopper[0].poeIn) + ')');
ok(sixtyCopper[0] && sixtyCopper[0].poeOut === undefined, 'it sources nothing either');
const sixtyCaps = (sixty && sixty.capabilities) || [];
ok(sixtyCaps.indexOf('poe-pd') !== -1, 'poe-pd: "Number of DC inputs 1 (PoE-IN)"');
ok(sixtyCaps.indexOf('802.3af') !== -1, '802.3af: the page prints "PoE in 802.3af/at"');
ok(sixtyCaps.indexOf('802.3at') !== -1, 'and 802.3at, the same row');
ok(sixtyCaps.indexOf('passive-poe') === -1,
  'no passive-poe token: a 12-57 V af/at inlet is the negotiating class this family already uses');
const sixtyNotes = String(sixty && sixty.notes);
[ '"Product code RBLHGG-60ad"',
  '"Max power consumption 5 W"',
  '"PoE in 802.3af/at"',
  '"PoE in input Voltage 12-57 V"',
  '"10/100/1000 Ethernet ports 1"',
  '"Supported input voltage 12 V - 57 V (802.3af/at and passive PoE)"' ].forEach(function (q) {
  ok(sixtyNotes.indexOf(q) !== -1, 'notes quote ' + q);
});
ok(sixtyNotes.indexOf('LHG_G-60ad_200544.pdf') !== -1, 'and name the brochure the second row came from');

console.log('');
console.log('The engine derives one drawing port per board, at the printed wattage:');
[lite, sixty].forEach(function (spec) {
  if (!spec) return;
  const dev = new Topology().addDevice(spec);
  const drawn = [...dev.interfaces.values()].filter(function (i) { return i.hardware && i.hardware.poeIn; });
  ok(drawn.length === 1, spec.model + ': exactly one drawing port (' + drawn.map(function (i) { return i.name; }).join(',') + ')');
  ok(drawn.length === 1 && drawn[0].name === 'eth1', spec.model + ': it is the copper inlet');
  ok(drawn.filter(function (i) { return i.hardware.poeIn === 12.95; }).length === 0,
    spec.model + ': nothing carries the inferred 12.95 W figure any more');
  const radio = [...dev.interfaces.values()].filter(function (i) { return i.type === 'wireless'; })[0];
  ok(!!radio && !radio.hardware.poeIn, spec.model + ': the radio sinks no power');
});

console.log('');
console.log('A 370 W PSE is billed 9 W for the pair, not the 25.9 W class-0 guess:');
const pseSpec = catalog.filter(function (d) {
  return d.vendor === 'aruba' && d.model === 'CX 6000 24G CL4 PoE 4SFP 370W';
})[0];
ok(!!pseSpec, 'the Aruba CX 6000 370 W PSE is in the catalogue');
if (pseSpec && lite && sixty) {
  const t = new Topology();
  t.addDevice(pseSpec, 'sw1');
  const ports = [...t.devices.get('sw1').interfaces.values()]
    .filter(function (i) { return i.hardware.poeOut > 0; })
    .sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
  ok(ports.length >= 2, 'it has at least two sourcing ports (' + ports.length + ')');
  t.addDevice(lite, 'lite');
  t.addDevice(sixty, 'big');
  const l1 = ports[0] ? t.connect('lite', 'eth1', 'sw1', ports[0].name) : null;
  const l2 = ports[1] ? t.connect('big', 'eth1', 'sw1', ports[1].name) : null;
  ok(!!l1 && !!l2, 'both radios cable to it');
  const sim = new Simulator(t);
  sim.computePoe();
  const sw = sim.poe.filter(function (p) { return p.dev === 'sw1'; })[0];
  ok(!!sw && sw.used === 9, 'the PSE spends 9 W (' + (sw && sw.used) + ' W)');
  const powered = sw ? sw.ports.filter(function (p) { return p.powered; }) : [];
  ok(powered.length === 2, 'two ports power up (' + powered.length + ')');
  ok(powered.some(function (p) { return p.draw === 4; }), 'the Lite60 is billed its own 4 W');
  ok(powered.some(function (p) { return p.draw === 5; }), 'and the LHG 60G its own 5 W');
  ok(Math.round((2 * 12.95 - 9) * 1000) === 16900,
    'the guess over-billed the pair by 16.9 W (25.9 W asked, 9 W drawn)');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
