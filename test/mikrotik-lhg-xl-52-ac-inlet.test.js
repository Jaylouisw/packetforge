'use strict';
// The LHG XL 52 ac: an 802.3af/at inlet that draws 16 W, billed as a 12.95 W class-0 guess.
//
// RBLHGG-5HPacD2HPnD-XL is category "ptp", and isPoePd() in engine/media.js answers yes for every
// PTP radio, so its one copper socket - which named no poeIn - was filled with the 802.3af class-0
// ceiling. The board was billed 12.95 W (measured 2026-12-07 on a 370 W Aruba CX 6000) while its
// own product page prints 16 W for the bare board.
//
// What the page prints, read 2026-12-07 from https://mikrotik.com/product/lhg_xl_52_ac:
//
//   "Product code RBLHGG-5HPacD2HPnD-XL"   "Number of DC inputs 1 (PoE-IN)"
//   "Max power consumption 18 W"            "Max power consumption without attachments 16 W"
//   "PoE in 802.3af/at"                     "PoE in input Voltage 12-57 V"
//   "10/100/1000 Ethernet ports 1"          "SFP ports 1"
//   "it is 802.3af/at compliant - you can power it with the smart switches"
//
// The 18 W row is "with attachments" and the box has no port to attach anything to (one copper
// socket, one SFP cage, no PoE-out, no USB), so the base-board 16 W is the whole board. Both the
// af and the at token stay: the page prints "802.3af/at", and 16 W merely tells the truth that
// only an 802.3at port (class 4, 25.5 W at the PD) can fund it at that ceiling - an 802.3af port
// may give a PD 12.95 W, which is less than this board's printed draw.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const MODEL = 'RBLHGG-5HPacD2HPnD-XL';
const WATTS = 16;
const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const sheet = catalog.filter(function (s) { return s.vendor === 'mikrotik' && s.model === MODEL; })[0];

console.log('LHG XL 52 ac (' + MODEL + '):');
ok(!!sheet, MODEL + ' is in the catalogue');
ok(!!sheet && sheet.category === 'ptp', 'category is ptp (' + (sheet && sheet.category) + ')');
ok(!!sheet && sheet.label === 'LHG XL 52 ac', 'the label is the marketing name (' + (sheet && sheet.label) + ')');
ok(!!sheet && sheet.sourceUrl === 'https://mikrotik.com/product/lhg_xl_52_ac',
  'sourceUrl is the page that prints the rows (' + (sheet && sheet.sourceUrl) + ')');

const ifaces = (sheet && sheet.interfaces) || [];
const copper = ifaces.filter(function (i) { return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45'; });
const cages = ifaces.filter(function (i) { return i.connector === 'sfp' || i.connector === 'sfp+'; });
ok(copper.length === 1, 'one copper socket ("10/100/1000 Ethernet ports 1"; got ' + copper.length + ')');
ok(cages.length === 1, 'and the one SFP cage ("SFP ports 1"; got ' + cages.length + ')');

const inlet = copper[0] || {};
ok(inlet.name === 'eth1', 'the copper socket is eth1 (' + inlet.name + ')');
ok(inlet.speed === '1G', 'at the printed gigabit rate (' + inlet.speed + ')');
ok(inlet.poeIn === WATTS, 'it states the printed ' + WATTS + ' W (' + JSON.stringify(inlet.poeIn) + ')');
ok(typeof inlet.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
ok(inlet.poeOut === undefined, 'and sources nothing: the vendor prints no PoE-out row');
ok(inlet.poeIn !== 18, 'not the 18 W row, which is "with attachments" and nothing can be attached');
ok(inlet.poeIn > 12.95, 'the printed draw is above the 12.95 W an 802.3af PD may take (' + inlet.poeIn + ' W)');
ok(inlet.poeIn <= 25.5, 'and inside the 802.3at class-4 PD allotment (' + inlet.poeIn + ' W <= 25.5 W)');

const caps = (sheet && sheet.capabilities) || [];
ok(caps.indexOf('poe-pd') !== -1, 'poe-pd: "Number of DC inputs 1 (PoE-IN)"');
ok(caps.indexOf('802.3af') !== -1, '802.3af stays: the page prints "PoE in 802.3af/at"');
ok(caps.indexOf('802.3at') !== -1, 'and 802.3at, the one that can actually fund 16 W');
ok(caps.indexOf('passive-poe') === -1,
  'no passive-poe token: a 12-57 V inlet is a negotiating PD, not the 10-30 V passive family');

const notes = String(sheet && sheet.notes);
[ '"Product code RBLHGG-5HPacD2HPnD-XL"',
  '"Number of DC inputs 1 (PoE-IN)"',
  '"Max power consumption 18 W"',
  '"Max power consumption without attachments 16 W"',
  '"PoE in 802.3af/at"',
  '"PoE in input Voltage 12-57 V"',
  '"10/100/1000 Ethernet ports 1"',
  '"SFP ports 1"' ].forEach(function (q) {
  ok(notes.indexOf(q) !== -1, 'notes quote ' + q);
});

const radios = ifaces.filter(function (i) { return i.type === 'wireless'; });
ok(radios.length === 2, 'two radios, one per printed band row (' + radios.length + ')');
ok(radios.some(function (r) { return r.speed === '300M'; }), 'the 2.4 GHz radio keeps its 300 Mbit/s row');
ok(radios.some(function (r) { return r.speed === '867M'; }), 'the 5 GHz radio keeps its 867 Mbit/s row');

console.log('');
console.log('The engine derives one drawing port at ' + WATTS + ' W:');
const dev = new Topology().addDevice(sheet);
const drawn = [...dev.interfaces.values()].filter(function (i) { return i.hardware && i.hardware.poeIn; });
ok(drawn.length === 1, 'exactly one drawing port (' + drawn.map(function (i) { return i.name; }).join(',') + ')');
ok(drawn.length === 1 && drawn[0].name === 'eth1', 'it is the copper inlet');
ok(drawn.length === 1 && drawn[0].hardware.poeIn === WATTS,
  'drawn at ' + WATTS + ' W (' + drawn.map(function (i) { return i.hardware.poeIn; }).join(',') + ')');
ok(drawn.filter(function (i) { return i.hardware.poeIn === 12.95; }).length === 0,
  'nothing carries the inferred 12.95 W 802.3af figure any more');
const sfp = dev.interfaces.get('SFP1');
ok(!!sfp && !sfp.hardware.poeIn, 'the SFP cage sinks no power - light carries none');

console.log('');
console.log('A 370 W PSE is billed the printed 16 W, not the class-0 guess:');
const pseSpec = catalog.filter(function (d) {
  return d.vendor === 'aruba' && d.model === 'CX 6000 24G CL4 PoE 4SFP 370W';
})[0];
ok(!!pseSpec, 'the Aruba CX 6000 370 W PSE is in the catalogue');
if (pseSpec) {
  const t = new Topology();
  t.addDevice(pseSpec, 'sw1');
  const port = [...t.devices.get('sw1').interfaces.values()]
    .filter(function (i) { return i.hardware.poeOut > 0; })[0];
  ok(!!port, 'it has a sourcing port (' + (port && port.name) + ')');
  t.addDevice(sheet, 'r1');
  const link = port ? t.connect('r1', 'eth1', 'sw1', port.name) : null;
  ok(!!link, 'the radio cables to it');
  const sim = new Simulator(t);
  sim.computePoe();
  const sw = sim.poe.filter(function (p) { return p.dev === 'sw1'; })[0];
  const powered = sw ? sw.ports.filter(function (p) { return p.powered; }) : [];
  ok(!!sw && sw.used === WATTS, 'the PSE spends ' + WATTS + ' W (' + (sw && sw.used) + ' W)');
  ok(powered.length === 1 && powered[0].draw === WATTS,
    'and the port is billed its own draw (' + powered.map(function (p) { return p.draw; }).join(',') + ')');
  ok(Math.round((WATTS - 12.95) * 1000) === 3050,
    'the guess under-billed by 3.05 W on this board, the one case in the family where it was low');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
