'use strict';
// Eight LHG sheets, one copper inlet apiece, and every one spelled `poeIn: true` - a boolean where the
// schema asks for a wattage. The engine reads a truthy `poeIn` as one watt, so the family asked a PSE for
// 8 W where its own pages print 49 W. Measured before this change, with an Aruba 370 W PSE on eth1:
// LHG 5 1 | LHG HP5 1 | LHG XL HP5 1 | LHG R 1 | LHG 4G kit 1 | LHG LTE kit 1 | LHG LTE6 kit 1 |
// LHG LTE kit US 1 = 8 W of demand, none of it a figure the vendor printed.
//
// The vendor material was read 2026-12-06 from each sheet's own `sourceUrl`, plus
// manual.mikrotik.com/hardware/lhg-series/, which prints the LHG 5 and LHG HP5 ceilings under the same
// product codes. The dish boards (LHG 5, HP5, XL HP5) are passive-PoE only and say so; the R-series and
// its three LTE kits take 802.3af/at, and a kit's printed 5-6 W is the whole kit as shipped - the modem
// modelled here as `lte1` draws inside that figure, not on top of it.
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
ROWS.push({ file: 'rblhg-5nd', model: 'RBLHG-5nD', label: 'LHG 5', watts: 6, volt: '11-30 V', max: '"Max power consumption 6 W"', method: PASSIVE, url: 'https://mikrotik.com/product/RBLHG-5nD' });
ROWS.push({ file: 'rblhg-5hpnd', model: 'RBLHG-5HPnD', label: 'LHG HP5', watts: 7, volt: '10-28 V', max: '"Max power consumption 7 W"', method: PASSIVE, url: 'https://mikrotik.com/product/RBLHG-5HPnD' });
ROWS.push({ file: 'rblhg-5hpnd-xl', model: 'RBLHG-5HPnD-XL', label: 'LHG XL HP5', watts: 7, volt: '10-28 V', max: '"Max power consumption 7 W"', method: PASSIVE, url: 'https://mikrotik.com/product/RBLHG-5HPnD-XL' });
ROWS.push({ file: 'rblhgr', model: 'RBLHGR', label: 'LHG R', watts: 6, volt: '12-57 V', max: '"Max power consumption 6 W"', method: AF, url: 'https://mikrotik.com/product/rblhgr' });
ROWS.push({ file: 'rblhgr-r11e-4g', model: 'RBLHGR&R11e-4G', label: 'LHG 4G kit', watts: 5, volt: '12-57 V', max: '"Max power consumption 5 W"', method: AF, url: 'https://mikrotik.com/product/lhg_4g_kit' });
ROWS.push({ file: 'rblhgr-r11e-lte', model: 'RBLHGR&R11e-LTE', label: 'LHG LTE kit', watts: 6, volt: '12-57 V', max: '"Max power consumption 6 W"', method: AF, url: 'https://mikrotik.com/product/lhg_lte_kit' });
ROWS.push({ file: 'rblhgr-r11e-lte6', model: 'RBLHGR&R11e-LTE6', label: 'LHG LTE6 kit', watts: 6, volt: '12-57 V', max: '"Max power consumption 6 W"', method: AF, url: 'https://mikrotik.com/product/lhg_lte6_kit' });
ROWS.push({ file: 'rblhgr-r11e-lte-us', model: 'RBLHGR&R11e-LTE-US', label: 'LHG LTE kit US', watts: 6, volt: '12-57 V', max: '"Max power consumption 6 W"', method: AF, url: 'https://mikrotik.com/product/lhg_lte_kit_us' });
const BEFORE = 8;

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
console.log('The eight sheets together: ' + BEFORE + ' W of demand became ' + after + ' W of stated draw');
ok(after === 49, 'the vendor rows add up to 49 W (' + after + ')');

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
console.log('The rest of the catalogue: no LHG sheet spells a boolean, and the census only shrinks');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
const familyLeft = booleanInlets.filter(function (n) { return /^mikrotik\/(RBLHG|RBLHGR)/i.test(n); });
ok(familyLeft.length === 0, 'not one LHG sheet spells poeIn: true', familyLeft.join(','));
// A ratchet, not a rule: 22 sockets still spell the boolean (21 MikroTik - the QRT, DynaDish, LDF,
// Disc, Sextant and SXTsq sheets plus the RB411/RB711/RB912 boards, the RB953, the mAP pair, the Wire
// Cube Pro, the L11UG/L23UGSR pair and the two ATLGM LTE models - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 22,
  'at most 22 sockets still spell poeIn: true, down from 70 (' + booleanInlets.length + ')',
  booleanInlets.length > 22 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
