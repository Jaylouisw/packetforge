'use strict';
// The mAP and the mAP lite - two indoor 2.4 GHz APs, one copper inlet apiece (the mAP's second socket
// sources power rather than taking it), and both spelled `poeIn: true` - a boolean where the schema
// asks for a wattage. The engine bills a truthy `poeIn` as one watt, so the pair asked a PSE for 2 W
// where their own pages print 8.5 W. Measured before this change, with an Aruba 370 W PSE on eth1:
// mAP 1 W, mAP lite 1 W.
//
// The vendor material was read 2026-12-07 from each sheet's own `sourceUrl`:
// mikrotik.com/product/RBmAP2nD (Product code RBmAP2nD) and mikrotik.com/product/RBmAPL-2nD
// (Product code RBmAPL-2nD). Both print "PoE in 802.3af/at", which their sheets already claimed; the
// wattage was the only thing missing. The mAP's own PoE-out row names `Ether2`, so the inlet is the
// remaining copper port; the mAP lite has one copper port at all. Neither table prints a "without
// attachments" row, so the figures are board ceilings, and the mAP's 0.5 A PoE-out budget is spent on
// the far end, not inside the inlet's figure.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const COPPER = ['rj45', 'combo'];
const ROWS = [];
ROWS.push({
  file: 'rbmap2nd', model: 'RBmAP2nD', label: 'mAP', watts: 5, volt: '12-57 V', copper: 2,
  dcRow: '"Number of DC inputs 3 (DC jack, PoE-IN, MicroUSB)"', ethRow: '"10/100 Ethernet ports 2"',
  psePort: 'eth2', url: 'https://mikrotik.com/product/RBmAP2nD'
});
ROWS.push({
  file: 'rbmapl-2nd', model: 'RBmAPL-2nD', label: 'mAP lite', watts: 3.5, volt: '10-60 V', copper: 1,
  dcRow: '"Number of DC inputs 2 (PoE-IN, MicroUSB)"', ethRow: '"10/100 Ethernet ports 1"',
  psePort: null, url: 'https://mikrotik.com/product/RBmAPL-2nD'
});
const BEFORE = 2;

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

  ok(s.label === row.label, 'the label is the one on the product page (' + s.label + ')');
  const copper = copperKeys(s);
  ok(copper.length === row.copper, row.copper + ' copper socket(s) (' + copper.length + ')');
  const inlet = copper.filter(function (i) { return i.poeIn !== undefined && i.poeIn !== false; });
  ok(inlet.length === 1, 'and exactly one of them takes power (' + inlet.length + ')');
  ok(inlet.length === 1 && inlet[0].name === 'eth1', 'it is eth1');
  ok(inlet.length === 1 && inlet[0].poeIn === row.watts,
    'it draws the printed ceiling, ' + row.watts + ' W (' + JSON.stringify(inlet[0] && inlet[0].poeIn) + ')');
  ok(inlet.length === 1 && typeof inlet[0].poeIn === 'number', 'as a number, not true - a boolean is not a wattage');

  if (row.psePort) {
    const src = s.interfaces.filter(function (i) { return i.name === row.psePort; })[0];
    ok(!!src && src.poeOut === true,
      'the other copper socket, ' + row.psePort + ', is the PoE-out port the table names');
    ok(!!src && src.poeIn === undefined,
      'and it is not also a powered device (' + JSON.stringify(src && src.poeIn) + ')');
    ok(s.capabilities.indexOf('poe-pse') !== -1, 'poe-pse: the sheet sources power on that socket');
  }

  ok(s.capabilities.indexOf('poe-pd') !== -1, 'poe-pd: the socket is a powered device');
  ok(s.capabilities.indexOf('802.3af') !== -1, '802.3af: the inlet negotiates');
  ok(s.capabilities.indexOf('802.3at') !== -1, '802.3at: and takes 2-pair class 4');

  ok(s.sourceUrl === row.url, 'the sheet cites its own product page (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf('"Max power consumption ' + row.watts + ' W"') !== -1,
    'notes quote the power row they declare: "Max power consumption ' + row.watts + ' W"');
  ok(String(s.notes).indexOf(row.dcRow) !== -1,
    'and the DC input row, which tells 3 ways in from 1: ' + row.dcRow);
  ok(String(s.notes).indexOf('"PoE in 802.3af/at"') !== -1, 'and the method row');
  ok(String(s.notes).indexOf('"PoE in input Voltage ' + row.volt + '"') !== -1,
    'and the voltage row: ' + row.volt);
  ok(String(s.notes).indexOf(row.ethRow) !== -1, 'and the ethernet row that counts the sockets: ' + row.ethRow);

  const dev = new Topology().addDevice(s);
  const hw = copperHardware(dev);
  const live = hw.filter(function (h) { return h.poeIn; });
  ok(live.length === 1 && live[0].poeIn === row.watts,
    'the engine derives one drawing copper port at ' + row.watts + ' W (' +
      hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    'no port carries a guessed 12.95 W 802.3af figure');
  ok(hw.filter(function (h) { return h.poeIn === 1; }).length === 0,
    'and none is billed one watt for a boolean');

  afterTenths += Math.round(row.watts * 10);
});

console.log('');
const after = afterTenths / 10;
console.log('The two sheets together: ' + BEFORE + ' W of demand became ' + after + ' W of stated draw');
ok(afterTenths === 85, 'the vendor rows add up to 8.5 W (' + after + ')');

console.log('');
console.log('A PSE is billed the stated draw, not one watt and not a guess:');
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
console.log('The family is clean, and the boolean census only shrinks:');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
const familyLeft = booleanInlets.filter(function (n) { return /^mikrotik\/RBmAP/i.test(n); });
ok(familyLeft.length === 0, 'not one mAP sheet spells poeIn: true', familyLeft.join(','));
// A ratchet, not a rule: 11 sockets still spell the boolean (10 MikroTik - the QRT, Sextant and
// SXTsq sheets plus the RB411/RB711 boards, the RB953, the Wire Cube Pro and the L11UG/L23UGSR
// pair - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 11,
  'at most 11 sockets still spell poeIn: true, down from 70 (' + booleanInlets.length + ')',
  booleanInlets.length > 11 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
