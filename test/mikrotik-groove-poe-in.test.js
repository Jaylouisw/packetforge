'use strict';
// Four Groove sheets, one copper inlet apiece, and every one spelled poeIn: true - a boolean where the
// schema asks for a wattage. The engine reads a truthy poeIn as one watt, so the family asked a PSE for
// 4 W where its own pages print 22 W. Measured before this change, with an Aruba 370 W PSE on eth1:
// Groove 52 1 | GrooveA 52 1 | Groove 52 ac 1 | GrooveA 52 ac 1 = 4 W of demand, none of it printed.
//
// The vendor material was read 2026-12-07 from each sheet's own sourceUrl. All four rows say
// "Number of DC inputs 1 (PoE-IN)", "PoE in Passive PoE" and one Ethernet port, so the inlet is eth1
// on every sheet; the two 802.11n boards print 6 W at 9-30 V, the two 802.11ac boards 5 W at 10-30 V.
// The Groove-series manual (https://manual.mikrotik.com/hardware/groove-series/) prints a wider
// "8-30 V Passive PoE" in its quickstart for the three SKUs it lists; the product table row is the one
// recorded, and the draw is the same on either page.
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
ROWS.push({ file: 'rbgroove52hpn', model: 'RBGroove52HPn', label: 'Groove 52', watts: 6, volt: '9-30 V', url: 'https://mikrotik.com/product/RBGroove52HPnr2' });
ROWS.push({ file: 'rbgroovea-52hpn', model: 'RBGrooveA-52HPn', label: 'GrooveA 52', watts: 6, volt: '9-30 V', url: 'https://mikrotik.com/product/RBGrooveA-52HPnr2' });
ROWS.push({ file: 'rbgrooveg-52hpacn', model: 'RBGrooveG-52HPacn', label: 'Groove 52 ac', watts: 5, volt: '10-30 V', url: 'https://mikrotik.com/product/RBGrooveG-52HPacn' });
ROWS.push({ file: 'rbgroovega-52hpacn', model: 'RBGrooveGA-52HPacn', label: 'GrooveA 52 ac', watts: 5, volt: '10-30 V', url: 'https://mikrotik.com/product/RBGrooveGA-52HPacn' });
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

let after = 0;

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
  ok(s.sourceUrl === row.url, 'the sheet cites its own product page (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf('"Max power consumption ' + row.watts + ' W"') !== -1,
    'notes quote the power row they declare');
  ok(String(s.notes).indexOf('"PoE in Passive PoE"') !== -1, 'and the method row');
  ok(String(s.notes).indexOf('"PoE in input Voltage ' + row.volt + '"') !== -1,
    'and the voltage row: ' + row.volt);

  const dev = new Topology().addDevice(s);
  const hw = copperHardware(dev);
  const live = hw.filter(function (h) { return h.poeIn; });
  ok(live.length === 1 && live[0].poeIn === row.watts,
    'the engine derives one drawing copper port at ' + row.watts + ' W (' +
      hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    'no port carries the inferred 12.95 W 802.3af figure any more');

  after += row.watts;
});

console.log('');
console.log('The four sheets together: ' + BEFORE + ' W of demand became ' + after + ' W of stated draw');
ok(after === 22, 'the vendor rows add up to 22 W (' + after + ')');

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
console.log('The rest of the catalogue: no Groove sheet spells a boolean, and the census only shrinks');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
const familyLeft = booleanInlets.filter(function (n) { return /^mikrotik\/RBGroove/i.test(n); });
ok(familyLeft.length === 0, 'not one Groove sheet spells poeIn: true', familyLeft.join(','));
// A ratchet, not a rule: 22 sockets still spell the boolean (21 MikroTik - the QRT, DynaDish, LDF,
// Disc, Sextant and SXTsq sheets plus the RB411/RB711/RB912 boards, the RB953, the mAP pair, the Wire
// Cube Pro, the L11UG/L23UGSR pair and the two ATLGM LTE models - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 22,
  'at most 22 sockets still spell poeIn: true, down from 70 (' + booleanInlets.length + ')',
  booleanInlets.length > 22 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
