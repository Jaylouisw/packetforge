'use strict';
// Twenty-one wAP sheets, one copper inlet apiece, and most of them never said what it draws.
//
// Nine spelled `poeIn: true` (wAP, wAP BE, both wAP ac, wAP ac BE, wAP R, wAP 4G kit, wAP LTE kit,
// wAP LTE kit US); twelve spelled nothing at all and let the engine guess 12.95 W on every copper
// socket from the `poe-pd` capability. On the six two-port boards the *second* socket was silent too
// and inherited the same guess on a LAN port with no PoE-out row in the vendor table. Measured
// 2026-12-06 before this change, with an Aruba 370 W PSE on eth1:
//
//   wAP 1 | wAP BE 1 | wAP ac 1 | wAP ac BE 12.95 | old wAP ac 1 | old wAP ac BE 1 |
//   wAP 60G AP 12.95 | wAP 60Gx3 AP 12.95 | Wireless Wire 12.95 | wAP R ac 12.95 |
//   wAP ac 4G 12.95 | wAP ac LTE 12.95 | wAP ac LTE6 12.95 | wAP R 1 | wAP 4G 1 |
//   LR2 12.95 | LR8G 12.95 | LR9 12.95 | LR9G 12.95 | wAP LTE 1 | wAP LTE US 1
//   = 164.4 W of demand, 18 of the 27 copper sockets carrying a figure no vendor printed.
//
// The vendor material was read 2026-12-06 from each sheet's own `sourceUrl`, plus the manuals under
// manual.mikrotik.com that cover the same product codes. The inlet states the printed board ceiling;
// where a "without attachments" row exists (the miniPCIe modem on the R-series, the empty slot on the
// bare wAP R ac) the SKU's own figure is used: the kits ship the card and this catalogue models it as
// `lte1`, the bare board does not and takes the without-attachments row.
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
const AF = '"PoE in 802.3af/at"';
const PASSIVE = '"PoE in Passive PoE"';
const ROWS = [];
ROWS.push({ file: 'rbwap2nd', model: 'RBwAP2nD', label: 'wAP', ports: 1, watts: 4, volt: '11-57 V', max: '"Max power consumption 4 W"', method: AF, url: 'https://mikrotik.com/product/RBwAP2nD' });
ROWS.push({ file: 'rbwap2nd-be', model: 'RBwAP2nD-BE', label: 'wAP BE', ports: 1, watts: 4, volt: '11-57 V', max: '"Max power consumption 4 W"', method: AF, url: 'https://mikrotik.com/product/RBwAP2nD-BE' });
ROWS.push({ file: 'rbwapg-5hacd2hnd', model: 'RBwAPG-5HacD2HnD', label: 'wAP ac', ports: 2, watts: 10, volt: '18-57 V', max: '"Max power consumption 10 W"', method: AF, url: 'https://mikrotik.com/product/wap_ac' });
ROWS.push({ file: 'rbwapg-5hacd2hnd-be', model: 'RBwAPG-5HacD2HnD-BE', label: 'wAP ac BE', ports: 2, watts: 10, volt: '18-57 V', max: '"Max power consumption 10 W"', method: AF, url: 'https://mikrotik.com/product/wap_ac_be' });
ROWS.push({ file: 'rbwapg-5hact2hnd', model: 'RBwAPG-5HacT2HnD', label: 'old wAP ac', ports: 1, watts: 12, volt: '11-57 V', max: '"Max power consumption 12 W"', method: AF, url: 'https://mikrotik.com/product/RBwAPG-5HacT2HnD' });
ROWS.push({ file: 'rbwapg-5hact2hnd-be', model: 'RBwAPG-5HacT2HnD-BE', label: 'old wAP ac BE', ports: 1, watts: 12, volt: '11-57 V', max: '"Max power consumption 12 W"', method: AF, url: 'https://mikrotik.com/product/RBwAPG-5HacT2HnD-BE' });
ROWS.push({ file: 'rbwapg-60ad-a', model: 'RBwAPG-60ad-A', label: 'wAP 60G AP', ports: 1, watts: 5, volt: '11-57 V', max: '"Max power consumption 5 W"', method: AF, url: 'https://mikrotik.com/product/wap_60g_ap' });
ROWS.push({ file: 'rbwapg-60ad-sa', model: 'RBwAPG-60ad-SA', label: 'wAP 60Gx3 AP', ports: 1, watts: 11, volt: '20-57 V', max: '"Max power consumption 11 W"', method: AF, url: 'https://mikrotik.com/product/wap_60gx3_ap' });
ROWS.push({ file: 'RBwAPG-60ad', model: 'RBwAPG-60ad', label: 'Wireless Wire', ports: 1, watts: 5, volt: '12-57 V', max: '"Max power consumption 5 W"', method: AF, url: 'https://mikrotik.com/product/wireless_wire' });
ROWS.push({ file: 'rbwapgr-5hacd2hnd', model: 'RBwAPGR-5HacD2HnD', label: 'wAP R ac', ports: 2, watts: 10, volt: '18-57 V', max: '"Max power consumption without attachments 10 W"', method: AF, url: 'https://mikrotik.com/product/wap_r_ac' });
ROWS.push({ file: 'rbwapgr-5hacd2hnd-r11e-4g', model: 'RBwAPGR-5HacD2HnD&R11e-4G', label: 'wAP ac 4G kit', ports: 2, watts: 14, volt: '18-57 V', max: '"Max power consumption 14 W"', method: AF, url: 'https://mikrotik.com/product/wap_ac_4g_kit' });
ROWS.push({ file: 'rbwapgr-5hacd2hnd-r11e-lte', model: 'RBwAPGR-5HacD2HnD&R11e-LTE', label: 'wAP ac LTE kit', ports: 2, watts: 14, volt: '18-57 V', max: '"Max power consumption 14 W"', method: AF, url: 'https://mikrotik.com/product/wap_ac_lte_kit' });
ROWS.push({ file: 'rbwapgr-5hacd2hnd-r11e-lte6', model: 'RBwAPGR-5HacD2HnD&R11e-LTE6', label: 'wAP ac LTE6 kit', ports: 2, watts: 16, volt: '18-57 V', max: '"Max power consumption 16 W"', method: AF, url: 'https://mikrotik.com/product/wap_ac_lte6_kit' });
ROWS.push({ file: 'rbwapr-2nd', model: 'RBwAPR-2nD', label: 'wAP R', ports: 1, watts: 6, volt: '9-30 V', max: '"Max power consumption 6 W"', method: PASSIVE, url: 'https://mikrotik.com/product/RBwAPR-2nD' });
ROWS.push({ file: 'rbwapr-2nd-r11e-4g', model: 'RBwAPR-2nD&R11e-4G', label: 'wAP 4G kit', ports: 1, watts: 8, volt: '9-30 V', max: '"Max power consumption 8 W"', method: PASSIVE, url: 'https://mikrotik.com/product/wap_4g_kit' });
ROWS.push({ file: 'rbwapr-2nd-r11e-lr2', model: 'RBwAPR-2nD&R11e-LR2', label: 'wAP LR2 kit', ports: 1, watts: 8, volt: '9-30 V', max: '"Max power consumption 8 W"', method: PASSIVE, url: 'https://mikrotik.com/product/wap_lr2' });
ROWS.push({ file: 'rbwapr-2nd-r11e-lr8g', model: 'RBwAPR-2nD&R11e-LR8G', label: 'wAP LR8G kit', ports: 1, watts: 7, volt: '9-30 V', max: '"The power consumption under maximum load can reach 7 W"', method: PASSIVE, url: 'https://mikrotik.com/product/wap_lr8g_kit' });
ROWS.push({ file: 'rbwapr-2nd-r11e-lr9', model: 'RBwAPR-2nD&R11e-LR9', label: 'wAP LR9 kit', ports: 1, watts: 7, volt: '9-30 V', max: '"Max power consumption 7 W"', method: PASSIVE, url: 'https://mikrotik.com/product/wap_lr9_kit' });
ROWS.push({ file: 'rbwapr-2nd-r11e-lr9g', model: 'RBwAPR-2nD&R11e-LR9G', label: 'wAP LR9G kit', ports: 1, watts: 7, volt: '9-28 V', max: '"Max power consumption 7 W"', method: PASSIVE, url: 'https://mikrotik.com/product/wap_lr9g_kit' });
ROWS.push({ file: 'rbwapr-2nd-r11e-lte', model: 'RBwAPR-2nD&R11e-LTE', label: 'wAP LTE kit', ports: 1, watts: 8, volt: '9-30 V', max: '"Max power consumption 8 W"', method: PASSIVE, url: 'https://mikrotik.com/product/wap_lte_kit' });
ROWS.push({ file: 'rbwapr-2nd-r11e-lte-us', model: 'RBwAPR-2nD&R11e-LTE-US', label: 'wAP LTE kit US', ports: 1, watts: 8, volt: '9-30 V', max: '"Max power consumption 8 W"', method: PASSIVE, url: 'https://mikrotik.com/product/wap_lte_kit_us' });
const BEFORE = 164.4;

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
  ok(copper.length === row.ports, row.ports + ' copper socket(s) (' + copper.length + ')');
  const inlet = copper.filter(function (i) { return i.poeIn !== undefined && i.poeIn !== false; });
  ok(inlet.length === 1, 'exactly one of them takes power (' + inlet.length + ')');
  ok(inlet.length === 1 && inlet[0].name === 'eth1', 'and it is eth1');
  ok(inlet.length === 1 && inlet[0].poeIn === row.watts,
    'it draws the printed ceiling, ' + row.watts + ' W (' + JSON.stringify(inlet[0] && inlet[0].poeIn) + ')');
  ok(inlet.length === 1 && typeof inlet[0].poeIn === 'number',
    'as a number, not true - a boolean is not a wattage');

  if (row.ports === 2) {
    const second = copper.filter(function (i) { return i.name === 'eth2'; })[0];
    ok(!!second && second.poeIn === false,
      'eth2 is a LAN socket with no PoE row and says poeIn: false (' + JSON.stringify(second && second.poeIn) + ')');
  }

  ok(s.capabilities.indexOf('poe-pd') !== -1, 'poe-pd: the socket is a powered device');
  ok(s.sourceUrl === row.url, 'the sheet cites its own product page (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf(row.max) !== -1, 'notes quote the row they declare: ' + row.max);
  ok(String(s.notes).indexOf(row.method) !== -1, 'and the method row: ' + row.method);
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
console.log('The twenty-one sheets together: ' + BEFORE + ' W of demand became ' + after + ' W of stated draw');
ok(Math.abs(after - 186) < 1e-9, 'the vendor rows add up to 186 W (' + after + ')');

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
console.log('The rest of the catalogue: no wAP sheet spells a boolean, and the census only shrinks');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
const familyLeft = booleanInlets.filter(function (n) { return /mikrotik\/RBwAP/i.test(n); });
ok(familyLeft.length === 0, 'not one wAP sheet spells poeIn: true', familyLeft.join(','));
// A ratchet, not a rule: 22 sockets still spell the boolean (21 MikroTik - the QRT, DynaDish, LDF,
// Disc, Sextant and SXTsq sheets plus the RB411/RB711/RB912 boards, the RB953, the mAP pair, the Wire
// Cube Pro, the L11UG/L23UGSR pair and the two ATLGM LTE models - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 22,
  'at most 22 sockets still spell poeIn: true, down from 70 (' + booleanInlets.length + ')',
  booleanInlets.length > 22 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
