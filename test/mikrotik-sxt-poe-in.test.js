'use strict';
// Twelve SXT sheets, one copper socket each, and eleven of them spelled `poeIn: true`.
//
// DEVICE_SCHEMA.md (`:208`) says the field is "watts this port draws, as a **number** - 12.95 and
// 25.5 are different devices, so `true` is wrong". A boolean is not a wattage anywhere in the
// engine: `numOrNull()` (`engine/validation.js:363`) answers 0, and the allocation loop
// (`engine/simulator.js:3036`) takes the port's `true` as the draw, so a PSE was billed one watt
// per inlet. The twelfth sheet, SXT 5 ac, spelled nothing at all and took the 12.95 W 802.3af
// guess - a standard the SXT ac line does negotiate, but 0.95 W above its own printed ceiling.
//
// Measured on 2026-12-06 before this change: 11 W from the eleven booleans plus 12.95 W from the
// silent socket = 23.95 W of demand. The vendors' own rows add to 121 W.
//
// Vendor material, mikrotik.com specification tables read 2026-12-06 (each sheet's sourceUrl):
//   SXT Lite5      RBSXT5nDr2         1 (PoE-IN)  Passive      8-32 V    7 W
//   SXT 5          RBSXT5HPnDr2       1 (PoE-IN)  Passive      5-30 V   11 W
//   SXT Lite5 ac   RBSXT5HacD2n       1 (PoE-IN)  Passive      8-30 V    8 W
//   SXT 2          RBSXTG-2HnD        1 (PoE-IN)  Passive      8-30 V   11 W
//   SXT G-5HnD     RBSXTG-5HnD        1 (PoE-IN)  Passive      n/s       7 W (without attachments)
//   SXT HG5        RBSXTG-5HPnD-HGr2  1 (PoE-IN)  Passive      6-30 V   11 W
//   SXT SA5        RBSXTG-5HPnD-SAr2  1 (PoE-IN)  Passive      6-30 V   11 W
//   SXT 5 ac       RBSXTG-5HPacD      1 (PoE-IN)  802.3af/at  15-60 V   12 W
//   SXT HG5 ac     RBSXTG-5HPacD-HG   1 (PoE-IN)  802.3af/at  12-57 V   12 W
//   SXT SA5 ac     RBSXTG-5HPacD-SA   1 (PoE-IN)  802.3af/at  12-57 V   12 W
//   SXT 6          RBSXTG-6HPnD       1 (PoE-IN)  Passive      7-30 V   14 W
//   SXT LTE        RBSXTLTE3-7        1 (PoE-IN)  Passive     11-57 V    5 W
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
  { file: 'rbsxt5ndr2', model: 'RBSXT5nDr2', label: 'SXT Lite5', watts: 7, speed: '100M', method: 'Passive PoE', volt: '8-32 V' },
  { file: 'rbsxt5hpndr2', model: 'RBSXT5HPnDr2', label: 'SXT 5', watts: 11, speed: '100M', method: 'Passive PoE', volt: '5-30 V' },
  { file: 'rbsxt5hacd2n', model: 'RBSXT5HacD2n', label: 'SXT Lite5 ac', watts: 8, speed: '100M', method: 'Passive PoE', volt: '8-30 V' },
  { file: 'rbsxtg-2hnd', model: 'RBSXTG-2HnD', label: 'SXT 2', watts: 11, speed: '1G', method: 'Passive PoE', volt: '8-30 V' },
  { file: 'rbsxtg-5hnd', model: 'RBSXTG-5HnD', label: 'SXT G-5HnD', watts: 7, speed: '1G', method: 'Passive PoE', volt: null },
  { file: 'rbsxtg-5hpnd-hgr2', model: 'RBSXTG-5HPnD-HGr2', label: 'SXT HG5', watts: 11, speed: '1G', method: 'Passive PoE', volt: '6-30 V' },
  { file: 'rbsxtg-5hpnd-sar2', model: 'RBSXTG-5HPnD-SAr2', label: 'SXT SA5', watts: 11, speed: '1G', method: 'Passive PoE', volt: '6-30 V' },
  { file: 'rbsxtg-5hpacd', model: 'RBSXTG-5HPacD', label: 'SXT 5 ac', watts: 12, speed: '1G', method: '802.3af/at', volt: '15-60 V' },
  { file: 'rbsxtg-5hpacd-hg', model: 'RBSXTG-5HPacD-HG', label: 'SXT HG5 ac', watts: 12, speed: '1G', method: '802.3af/at', volt: '12-57 V' },
  { file: 'rbsxtg-5hpacd-sa', model: 'RBSXTG-5HPacD-SA', label: 'SXT SA5 ac', watts: 12, speed: '1G', method: '802.3af/at', volt: '12-57 V' },
  { file: 'rbsxtg-6hpnd', model: 'RBSXTG-6HPnD', label: 'SXT 6', watts: 14, speed: '1G', method: 'Passive PoE', volt: '7-30 V' },
  { file: 'rbsxtlte3-7', model: 'RBSXTLTE3-7', label: 'SXT LTE', watts: 5, speed: '100M', method: 'Passive PoE', volt: '11-57 V' }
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
const BEFORE = 23.95;   // eleven boolean inlets at 1 W, plus SXT 5 ac's inferred 12.95 W, measured 2026-12-06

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

  if (row.method === 'Passive PoE') {
    ok(s.capabilities.indexOf('passive-poe') !== -1,
      'the sheet keeps the passive-poe token its table prints (PoE in Passive PoE)');
    ok(s.capabilities.indexOf('802.3af') === -1 && s.capabilities.indexOf('802.3at') === -1,
      'and claims no 802.3 class: a passive input does not negotiate one');
    ok(s.capabilities.indexOf('poe-pd') === -1,
      'it does not claim poe-pd either, so isPoePd() has nothing to fill from');
  } else {
    ok(s.capabilities.indexOf('802.3af') !== -1 && s.capabilities.indexOf('802.3at') !== -1,
      'the ac sheet keeps both 802.3 classes its table names (PoE in 802.3af/at)');
    ok(s.capabilities.indexOf('poe-pd') !== -1, 'and poe-pd, so the socket is a powered device');
  }

  ok(!!s.sourceUrl && /^https:\/\/mikrotik\.com\/product\//.test(s.sourceUrl),
    'the row names its mikrotik.com source URL (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf('"Max power consumption ' + row.watts + ' W"') !== -1
    || String(s.notes).indexOf('"Max power consumption without attachments ' + row.watts + 'W"') !== -1,
    'notes quote the row they declare: Max power consumption ' + row.watts + ' W');
  ok(String(s.notes).indexOf('"PoE in ' + row.method + '"') !== -1,
    'and the method row: PoE in ' + row.method);
  if (row.volt) {
    ok(String(s.notes).indexOf('"PoE in input Voltage ' + row.volt + '"') !== -1,
      'and the voltage row: PoE in input Voltage ' + row.volt);
  }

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
console.log('The twelve sheets together: ' + BEFORE + ' W of demand became ' + after + ' W of stated draw');
ok(Math.abs(after - 121) < 1e-9, 'the vendors own rows add up to 121 W (' + after + ')');
ok(Math.abs(BEFORE - 23.95) < 1e-9, 'and the sheets asked for 23.95 W before, eleven of them a watt apiece');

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
console.log('The rest of the catalogue: no SXT sheet spells a boolean, and no new one appears');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
const familyLeft = booleanInlets.filter(function (n) { return /RBSXT/.test(n) && !/SXTsq/.test(n); });
ok(familyLeft.length === 0, 'not one SXT sheet spells poeIn: true', familyLeft.join(','));
// A ratchet, not a rule: 22 sockets still spell the boolean (21 MikroTik - the QRT, DynaDish, LDF,
// Disc, Sextant and SXTsq sheets plus the RB411/RB711/RB912 boards, the RB953, the mAP pair, the Wire
// Cube Pro, the L11UG/L23UGSR pair and the two ATLGM LTE models - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 22,
  'at most 22 sockets still spell poeIn: true, down from 70 (' + booleanInlets.length + ')',
  booleanInlets.length > 22 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
