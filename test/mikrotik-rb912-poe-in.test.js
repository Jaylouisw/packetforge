'use strict';
// Four RouterBOARD 912 sheets - the bare RB912UAG boards and the two BaseBox enclosures - each name one
// copper socket, and every one spelled poeIn: true. A boolean is not a wattage: the allocator reads a
// truthy poeIn as a literal 1 W, so the family asked a PSE for 4 W where its own product tables print
// 47.5 W. Measured before this change, with an Aruba 370 W PSE on eth1: four sockets, 4 W of demand,
// none of it printed.
//
// The vendor material was read 2026-12-07. Each sheet's own mikrotik.com product table prints the
// power block ("Number of DC inputs 2 (DC jack, PoE-IN)" on the bare boards, "1 (PoE-IN)" on the two
// enclosures; "Max power consumption 13.5 W" / "10 W"; "PoE in Passive PoE"; "PoE in input Voltage
// 8-30 V") and the ethernet row ("10/100/1000 Ethernet ports 1"), so the inlet is known to be the only
// copper socket: eth1 on all four. The bare boards list a DC jack beside the PoE-IN socket; that is a
// second way in, not a second socket, so nothing on eth1 changes. The BaseBox 2 page carries the
// "Discontinued" badge, which the sheet's description now says.

const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK ' + msg); }
  else { failed++; console.error('  XX ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const COPPER = ['rj45', 'combo'];
const ROWS = [];
ROWS.push({ file: 'rb912uag-2hpnd', model: 'RB912UAG-2HPnD', label: 'RB912UAG-2HPnD', watts: 13.5,
  dcRow: '"Number of DC inputs 2 (DC jack, PoE-IN)"', jackRow: '"DC jack input Voltage 8-30 V"',
  powerRow: '"Max power consumption 13.5 W"', url: 'https://mikrotik.com/product/RB912UAG-2HPnD' });
ROWS.push({ file: 'rb912uag-5hpnd', model: 'RB912UAG-5HPnD', label: 'RB912UAG-5HPnD', watts: 12,
  dcRow: '"Number of DC inputs 2 (DC jack, PoE-IN)"', jackRow: '"DC jack input Voltage 8-30 V"',
  powerRow: '"Max power consumption 12 W"', url: 'https://mikrotik.com/product/RB912UAG-5HPnD' });
ROWS.push({ file: 'rb912uag-2hpnd-out', model: 'RB912UAG-2HPnD-OUT', label: 'BaseBox 2', watts: 10,
  dcRow: '"Number of DC inputs 1 (PoE-IN)"', jackRow: null,
  powerRow: '"Max power consumption 10 W"', url: 'https://mikrotik.com/product/RB912UAG-2HPnD-OUT' });
ROWS.push({ file: 'rb912uag-5hpnd-out', model: 'RB912UAG-5HPnD-OUT', label: 'BaseBox 5', watts: 12,
  dcRow: '"Number of DC inputs 1 (PoE-IN)"', jackRow: null,
  powerRow: '"Max power consumption 12 W"', url: 'https://mikrotik.com/product/RB912UAG-5HPnD-OUT' });
const BEFORE = 4;

function spec(model) {
  return catalog.filter(function (s) { return s.vendor === 'mikrotik' && s.model === model; })[0];
}
function copperKeys(s) {
  return s.interfaces.filter(function (i) { return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45'; });
}
function copperHardware(dev) {
  return [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && COPPER.indexOf(h.cage) !== -1; });
}

let afterTenths = 0;

ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.label + ' (' + row.model + '): eth1 states ' + row.watts + ' W');

  const s = spec(row.model);
  ok(!!s, row.model + ' is in the catalogue (' + row.file + '.json)');
  if (!s) { return; }

  const copper = copperKeys(s);
  ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
  const inlet = copper.filter(function (i) { return i.poeIn !== undefined && i.poeIn !== false; });
  ok(inlet.length === 1, 'and it takes power (' + inlet.length + ')');
  ok(inlet.length === 1 && inlet[0].name === 'eth1', 'it is eth1');
  ok(inlet.length === 1 && inlet[0].poeIn === row.watts,
    'it draws the printed ceiling, ' + row.watts + ' W (' + JSON.stringify(inlet[0] && inlet[0].poeIn) + ')');
  ok(inlet.length === 1 && typeof inlet[0].poeIn === 'number', 'as a number, not true - a boolean is not a wattage');

  ok(s.capabilities.indexOf('poe-pd') !== -1, 'poe-pd: the socket is a powered device');
  ok(s.capabilities.indexOf('passive-poe') !== -1, 'passive-poe: the inlet is not an 802.3af negotiation');
  ok(s.sourceUrl === row.url, 'the sheet cites its own product page (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf(row.powerRow) !== -1, 'notes quote the power row they declare: ' + row.powerRow);
  ok(String(s.notes).indexOf(row.dcRow) !== -1, 'and the DC input row: ' + row.dcRow);
  if (row.jackRow) {
    ok(String(s.notes).indexOf(row.jackRow) !== -1, 'and the DC jack row: ' + row.jackRow);
  } else {
    ok(String(s.notes).indexOf('DC jack input Voltage') === -1,
      'no DC jack row: this enclosure has one way in, the PoE socket');
  }
  ok(String(s.notes).indexOf('"PoE in Passive PoE"') !== -1, 'and the method row');
  ok(String(s.notes).indexOf('"PoE in input Voltage 8-30 V"') !== -1, 'and the voltage row');

  const dev = new Topology().addDevice(s);
  const hw = copperHardware(dev);
  const live = hw.filter(function (h) { return h.poeIn; });
  ok(live.length === 1 && live[0].poeIn === row.watts,
    'the engine derives one drawing copper port at ' + row.watts + ' W (' +
      hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    'no port carries the inferred 12.95 W 802.3af figure any more');

  afterTenths += Math.round(row.watts * 10);
});

console.log('');
const after = afterTenths / 10;
console.log('The four sheets together: ' + BEFORE + ' W of demand became ' + after + ' W of stated draw');
ok(afterTenths === 475, 'the vendor rows add up to 47.5 W (' + after + ')');

console.log('');
console.log('A PSE is billed the stated draw, not one watt and not the guess:');
const pseSpec = catalog.find(function (s) { return s.vendor === 'aruba' && s.model === 'CX 6000 24G CL4 PoE 4SFP 370W'; });
ok(!!pseSpec, 'the Aruba 370 W reference PSE is in the catalogue');
if (pseSpec) {
  ROWS.forEach(function (row) {
    const s = spec(row.model);
    if (!s) { return; }
    const t = new Topology();
    t.addDevice(pseSpec, 'sw1');
    t.addDevice(s, 'r1');
    t.connect('r1', 'eth1', 'sw1', '1/1/1');
    const sim = new Simulator(t);
    sim.computePoe();
    ok(sim.poe[0].used === row.watts,
      row.model + ': the PSE spends ' + row.watts + ' W on the cable (' + sim.poe[0].used + ' W)');
  });
}

console.log('');
console.log('The one discontinued member says so, and only that one:');
const bb2 = spec('RB912UAG-2HPnD-OUT');
ok(bb2 && /Discontinued\./.test(bb2.description), 'BaseBox 2 carries the page badge in its description');
ok(spec('RB912UAG-5HPnD-OUT') && !/Discontinued/i.test(spec('RB912UAG-5HPnD-OUT').description),
  'BaseBox 5 does not');

console.log('');
console.log('The rest of the catalogue: no 912 sheet spells a boolean, and the census only shrinks');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
const familyLeft = booleanInlets.filter(function (n) { return /^mikrotik\/RB912/i.test(n); });
ok(familyLeft.length === 0, 'not one 912 sheet spells poeIn: true', familyLeft.join(','));
// A ratchet, not a rule: 18 sockets still spell the boolean (17 MikroTik - the QRT, DynaDish, LDF,
// Disc, Sextant and SXTsq sheets plus the RB411/RB711 boards, the RB953, the mAP pair, the Wire Cube
// Pro, the L11UG/L23UGSR pair and the two ATLGM LTE models - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 18,
  'at most 18 sockets still spell poeIn: true, down from 70 (' + booleanInlets.length + ')',
  booleanInlets.length > 18 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
