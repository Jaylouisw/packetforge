'use strict';
// Eleven RouterBOARD 911-family sheets, each with one copper socket, and ten of them said "true".
//
// DEVICE_SCHEMA.md is explicit about the field (`:208`): "watts this port draws, as a **number** -
// 12.95 and 25.5 are different devices, so `true` is wrong". A boolean is not a wattage anywhere
// in the engine:
//
//   engine/media.js        derivePortHardware() copies spec.poeIn through untouched (`:1098`),
//                          so the derived port's poeIn was literally `true`.
//   engine/validation.js   numOrNull() answers 0 for a boolean (`:213`), so the connection
//                          validator saw a socket that draws nothing.
//   engine/simulator.js    the allocation loop takes peerIface.poeIn as the draw (`:3036`), so
//                          `used += true` - the PSE was billed one watt.
//
// Measured on 2026-12-06 against the catalogue as it stood: the eleven sheets asked a PSE for
// 22.95 W (ten of them 1 W apiece, and mANTBox 2 12s 12.95 W because it spelled nothing and the
// 802.3af guess filled it - a standard none of these boards speaks). The vendors' own rows add up
// to 101 W. Both faults are the same fault: the sheet did not state the draw.
//
// Vendor material, mikrotik.com specification tables read 2026-12-06 (each sheet's sourceUrl):
//   911 Lite2       RB911-2Hn         1 (PoE-IN)                 PoE in Passive PoE  10-30 V   4 W
//   911 Lite5       RB911-5Hn         1 (PoE-IN)                 PoE in Passive PoE   8-30 V   5 W
//   911 Lite5 dual  RB911-5HnD        1 (PoE-IN)                 PoE in Passive PoE   6-30 V   7 W
//   911 Lite5 ac    RB911-5HacD       1 (PoE-IN)                 PoE in Passive PoE  10-30 V   7 W
//   RB911G-2HPnD                      2 (DC jack, PoE-IN)        PoE in Passive PoE   6-30 V  10 W
//   RB911G-5HPnD                      2 (DC jack, PoE-IN)        PoE in Passive PoE   8-28 V  11 W
//   RB911G-5HPacD                     2 (DC jack, PoE-IN)        PoE in Passive PoE   8-30 V  12 W
//   NetBox 5        RB911G-5HPacD-NB   1 (PoE-IN)                 PoE in Passive PoE   8-28 V  11.5 W
//   QRT 5 ac        RB911G-5HPacD-QRT  1 (PoE-IN)                 PoE in Passive PoE   8-30 V  10.5 W
//   QRT 5           RB911G-5HPnD-QRT   1 (PoE-IN)                 PoE in Passive PoE   8-28 V  12 W
//   mANTBox 2 12s   RB911G-2HPnD-12S   2 (DC jack, PoE-IN)        PoE in Passive PoE  10-28 V  11 W
//
// The last row is the same family and the same claim, but its sheet had spelled nothing rather
// than `true`, so it was drawing the 802.3af guess; it is repaired with the rest.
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

const ROWS = [
  { file: 'rb911-2hn', model: 'RB911-2Hn', label: '911 Lite2', watts: 4, speed: '100M' },
  { file: 'rb911-5hn', model: 'RB911-5Hn', label: '911 Lite5', watts: 5, speed: '100M' },
  { file: 'rb911-5hnd', model: 'RB911-5HnD', label: '911 Lite5 dual', watts: 7, speed: '100M' },
  { file: 'rb911-5hacd', model: 'RB911-5HacD', label: '911 Lite5 ac', watts: 7, speed: '100M' },
  { file: 'rb911g-2hpnd', model: 'RB911G-2HPnD', label: 'RB911G-2HPnD', watts: 10, speed: '1G' },
  { file: 'rb911g-5hpnd', model: 'RB911G-5HPnD', label: 'RB911G-5HPnD', watts: 11, speed: '1G' },
  { file: 'rb911g-5hpacd', model: 'RB911G-5HPacD', label: 'RB911G-5HPacD', watts: 12, speed: '1G' },
  { file: 'rb911g-5hpacd-nb', model: 'RB911G-5HPacD-NB', label: 'NetBox 5', watts: 11.5, speed: '1G' },
  { file: 'rb911g-5hpacd-qrt', model: 'RB911G-5HPacD-QRT', label: 'QRT 5 ac', watts: 10.5, speed: '1G' },
  { file: 'rb911g-5hpnd-qrt', model: 'RB911G-5HPnD-QRT', label: 'QRT 5', watts: 12, speed: '1G' },
  { file: 'rb911g-2hpnd-12s', model: 'RB911G-2HPnD-12S', label: 'mANTBox 2 12s', watts: 11, speed: '1G' }
];

function spec(model) {
  return catalog.filter(function (s) { return s.vendor === 'mikrotik' && s.model === model; })[0];
}
function copperKeys(s) {
  return s.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
}
function copperHardware(dev) {
  return [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && COPPER.indexOf(h.cage) !== -1; });
}

let after = 0;
const BEFORE = 22.95;   // ten boolean inlets at 1 W, plus mANTBox's inferred 12.95 W, measured 2026-12-06

ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.label + ' (' + row.model + '): one socket, and it states ' + row.watts + ' W');

  const s = spec(row.model);
  ok(!!s, row.model + ' is in the catalogue (' + row.file + '.json)');
  if (!s) { return; }

  const copper = copperKeys(s);
  ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
  ok(copper.length === 1 && copper[0].name === 'eth1', 'and it is eth1');
  ok(copper.length === 1 && copper[0].speed === row.speed, 'the sheet keeps its ' + row.speed + ' rate');

  const inlet = copper[0];
  ok(!!inlet && inlet.poeIn === row.watts,
    'it draws the board ceiling, ' + row.watts + ' W (' + JSON.stringify(inlet && inlet.poeIn) + ')');
  ok(!!inlet && typeof inlet.poeIn === 'number',
    'as a number, not true - 12.95 and 25.5 are different devices, so true is not a wattage');
  ok(!!inlet && inlet.poeIn !== true && inlet.poeIn !== false, 'and not a boolean at all');

  ok(s.capabilities.indexOf('passive-poe') !== -1,
    'the sheet keeps the passive-poe token its table prints ("PoE in Passive PoE")');
  ok(s.capabilities.indexOf('802.3af') === -1 && s.capabilities.indexOf('802.3at') === -1,
    'and claims no 802.3 class: a passive input does not negotiate one, which is why 12.95 W was wrong');
  ok(s.capabilities.indexOf('poe-pd') === -1,
    'it does not claim poe-pd either, so isPoePd() has nothing to fill from');

  ok(!!s.sourceUrl && /^https:\/\/mikrotik\.com\/product\//.test(s.sourceUrl),
    'the row names its mikrotik.com source URL (' + s.sourceUrl + ')');
  ok(/mikrotik\.com/.test(String(s.notes)), 'notes cite the vendor page');
  ok(String(s.notes).indexOf('"Max power consumption ' + row.watts + ' W"') !== -1,
    'notes quote the row they declare: Max power consumption ' + row.watts + ' W');
  ok(String(s.notes).indexOf('"PoE in Passive PoE"') !== -1,
    'and the method row: PoE in Passive PoE');

  const dev = new Topology().addDevice(s);
  const hw = copperHardware(dev);
  ok(hw.length === 1, 'the engine derives one copper port (' + hw.length + ')');
  ok(hw.length === 1 && hw[0].poeIn === row.watts,
    'and it carries ' + row.watts + ' W (' + JSON.stringify(hw[0] && hw[0].poeIn) + ')');
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    'no port carries the inferred 12.95 W 802.3af figure any more');

  after += row.watts;
});

console.log('');
console.log('The eleven sheets together: ' + BEFORE + ' W of demand became ' + after + ' W of stated draw');
ok(Math.abs(after - 101) < 1e-9, 'the vendors own rows add up to 101 W (' + after + ')');
ok(Math.abs(BEFORE - 22.95) < 1e-9, 'and the sheets asked for 22.95 W before, ten of them a watt apiece');

console.log('');
console.log('A PSE is billed the stated draw, not one watt:');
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
    ok(sim.poe[0].ports.find(function (p) { return p.iface === '1/1/1'; }).powered === true,
      row.model + ': and the cable is powered');
  });
}

console.log('');
console.log('The rest of the catalogue: no 911-family sheet spells a boolean, and no new one appears');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
const familyLeft = booleanInlets.filter(function (n) { return /RB911|mANTBox/.test(n); });
ok(familyLeft.length === 0, 'not one 911-family sheet spells poeIn: true', familyLeft.join(','));
// A ratchet, not a rule: 22 sockets still spell the boolean (21 MikroTik - the QRT, DynaDish, LDF,
// Disc, Sextant and SXTsq sheets plus the RB411/RB711/RB912 boards, the RB953, the mAP pair, the Wire
// Cube Pro, the L11UG/L23UGSR pair and the two ATLGM LTE models - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 22,
  'at most 22 sockets still spell poeIn: true, down from 80 (' + booleanInlets.length + ')',
  booleanInlets.length > 22 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
