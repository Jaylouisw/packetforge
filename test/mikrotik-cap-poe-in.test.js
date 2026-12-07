'use strict';
// Six cAP sheets, one copper inlet apiece, and the inlet was never a wattage.
//
// Five of them spelled `poeIn: true` (cAP, cAP lite, cAP ac, cAP XL ac, cAP LTE12 ax) and the sixth,
// `devices/mikrotik/capgi-5haxd2haxd.json` (cAP ax), spelled nothing at all - so eth1 took the
// 12.95 W 802.3af guess from the `poe-pd` capability. On the four two-port boards the *second*
// socket was silent too and inherited the same 12.95 W guess, on ports the vendor calls the PoE-out
// side. Measured 2026-12-06 before this change, with an Aruba 370 W PSE on eth1:
//
//   cAP 1 W | cAP lite 1 W | cAP ac 13.95 W | cAP XL ac 13.95 W | cAP ax 12.95 W | LTE12 13.95 W
//   = 56.8 W of demand, 12.95 of it on each of four sockets that source power rather than take it.
//
// DEVICE_SCHEMA.md (`:208`) says `poeIn` is "watts this port draws, as a **number** - 12.95 and 25.5
// are different devices, so `true` is wrong". `numOrNull()` (`engine/validation.js:363`) answers 0
// for a boolean, and the allocation loop (`engine/simulator.js:3036`) bills the port's `true` as the
// draw, so those four inlets cost a PSE one watt each.
//
// Vendor material read 2026-12-06, each row quoted from the sheet's own `sourceUrl`:
//   cAP         RBcAP2nD                 1 (PoE-IN)           802.3af/at  11-57 V   4 W
//   cAP lite    RBcAPL-2nD               2 (PoE-IN, uUSB)     802.3af/at  10-60 V   4 W
//   cAP ac      RBcAPGi-5acD2nD          1 (PoE-IN)           802.3af/at  17-57 V  12 W (24 W attached)
//   cAP XL ac   RBcAPGi-5acD2nD-XL       1 (PoE-IN)           802.3af/at  18-57 V  11 W (24 W attached)
//   cAP ax      cAPGi-5HaxD2HaxD         2 (DC jack, PoE-IN)  802.3af/at  18-57 V  11 W (36 W attached)
//   cAP LTE12   cAPGi-5HaxD2HaxD&EG12-EA 2 (DC jack, PoE-IN)  802.3af/at  18-57 V  13 W (34 W attached)
//
// The inlet states the board ceiling *without attachments*. The with-attachments row is the board
// plus a PD on eth2, and that PD is billed to this box's own PoE budget; copying the larger row onto
// the inlet would charge the upstream PSE for the passthrough twice.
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
  { file: 'rbcap2nd', model: 'RBcAP2nD', label: 'cAP', ports: 1, watts: 4,
    volt: '11-57 V', max: 'Max power consumption 4 W', url: 'https://mikrotik.com/product/RBcAP2nD' },
  { file: 'rbcapl-2nd', model: 'RBcAPL-2nD', label: 'cAP lite', ports: 1, watts: 4,
    volt: '10-60 V', max: 'Max power consumption 4 W', url: 'https://mikrotik.com/product/RBcAPL-2nD-307' },
  { file: 'rbcapgi-5acd2nd', model: 'RBcAPGi-5acD2nD', label: 'cAP ac', ports: 2, watts: 12,
    volt: '17-57 V', max: 'Max power consumption without attachments 12 W', url: 'https://mikrotik.com/product/cap_ac' },
  { file: 'rbcapgi-5acd2nd-xl', model: 'RBcAPGi-5acD2nD-XL', label: 'cAP XL ac', ports: 2, watts: 11,
    volt: '18-57 V', max: 'Max power consumption without attachments 11 W', url: 'https://mikrotik.com/product/cap_xl_ac' },
  { file: 'capgi-5haxd2haxd', model: 'cAPGi-5HaxD2HaxD', label: 'cAP ax', ports: 2, watts: 11,
    volt: '18-57 V', max: 'Max power consumption without attachments 11 W', url: 'https://mikrotik.com/product/cap_ax' },
  { file: 'capgi-5haxd2haxd-eg12-ea', model: 'cAPGi-5HaxD2HaxD&EG12-EA', label: 'cAP LTE12 ax', ports: 2, watts: 13,
    volt: '18-57 V', max: 'Max power consumption without attachments 13 W', url: 'https://mikrotik.com/product/cap_lte12_ax' }
];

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

const BEFORE = 56.8;   // four booleans at 1 W, the silent cAP ax inlet at 12.95, four guessed eth2 sockets at 12.95
let after = 0;

ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.label + ' (' + row.model + '): eth1 is the inlet, and it states ' + row.watts + ' W');

  const s = spec(row.model);
  ok(!!s, row.model + ' is in the catalogue (' + row.file + '.json)');
  if (!s) { return; }

  const copper = copperKeys(s);
  ok(copper.length === row.ports, row.ports + ' copper sockets (' + copper.length + ')');
  const inlet = copper.filter(function (i) { return i.poeIn !== undefined && i.poeIn !== false; });
  ok(inlet.length === 1, 'exactly one of them takes power (' + inlet.length + ')');
  ok(inlet.length === 1 && inlet[0].name === 'eth1', 'and it is eth1');
  ok(inlet.length === 1 && inlet[0].poeIn === row.watts,
    'it draws the board ceiling, ' + row.watts + ' W (' + JSON.stringify(inlet[0] && inlet[0].poeIn) + ')');
  ok(inlet.length === 1 && typeof inlet[0].poeIn === 'number',
    'as a number, not true - 12.95 and 25.5 are different devices, so true is not a wattage');

  if (row.ports === 2) {
    const second = copper.filter(function (i) { return i.name === 'eth2'; })[0];
    ok(!!second && second.poeIn === false,
      'eth2 is the passive PoE-out port and says poeIn: false (' + JSON.stringify(second && second.poeIn) + ')');
  }

  ok(s.capabilities.indexOf('802.3af') !== -1 && s.capabilities.indexOf('802.3at') !== -1,
    'the sheet keeps both 802.3 classes its table names (PoE in 802.3af/at)');
  ok(s.capabilities.indexOf('poe-pd') !== -1, 'and poe-pd, so the socket is a powered device');

  ok(s.sourceUrl === row.url, 'the sheet cites its own product page (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf('"' + row.max + '"') !== -1,
    'notes quote the row they declare: ' + row.max);
  ok(String(s.notes).indexOf('"PoE in 802.3af/at"') !== -1, 'and the method row: PoE in 802.3af/at');
  ok(String(s.notes).indexOf('"PoE in input Voltage ' + row.volt + '"') !== -1,
    'and the voltage row: PoE in input Voltage ' + row.volt);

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
console.log('The six sheets together: ' + BEFORE + ' W of demand became ' + after + ' W of stated draw');
ok(Math.abs(after - 55) < 1e-9, 'the vendor rows add up to 55 W (' + after + ')');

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
console.log('The rest of the catalogue: no cAP sheet spells a boolean, and the census only shrinks');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
const familyLeft = booleanInlets.filter(function (n) { return /cAP/i.test(n); });
ok(familyLeft.length === 0, 'not one cAP sheet spells poeIn: true', familyLeft.join(','));
// A ratchet, not a rule: 18 sockets still spell the boolean (17 MikroTik - the QRT, DynaDish, LDF,
// Disc, Sextant and SXTsq sheets plus the RB411/RB711 boards, the RB953, the mAP pair, the Wire Cube
// Pro, the L11UG/L23UGSR pair and the two ATLGM LTE models - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 18,
  'at most 18 sockets still spell poeIn: true, down from 70 (' + booleanInlets.length + ')',
  booleanInlets.length > 18 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
