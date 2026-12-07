'use strict';
// Seven RouterBOARD 921/922 sheets - the mANTBox pair and the five NetMetal enclosures - each name one
// copper socket, and every one spelled poeIn: true. A boolean is not a wattage: the allocator reads a
// truthy poeIn as a literal 1 W, so the family asked a PSE for 7 W where its own product tables print
// 123 W. Measured before this change, with an Aruba 370 W PSE on eth1: seven sockets, 7 W of demand,
// none of it printed.
//
// The vendor material was read 2026-12-07. Each sheet's own mikrotik.com product table prints the
// power block ("Number of DC inputs 1 (PoE-IN)", "Max power consumption 17 W", "PoE in Passive PoE",
// "PoE in input Voltage 8-30 V") and the ethernet row ("10/100/1000 Ethernet ports 1"), so the inlet is
// known to be the only copper socket: eth1 on all seven. NetMetal 5SHP triple prints two ceilings -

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
ROWS.push({ file: 'RB921GS-5HPacD-15S', model: 'RB921GS-5HPacD-15S', label: 'mANTBox 15s', watts: 13, voltRow: '"PoE in input Voltage 12-28 V"', powerRow: '"Max power consumption 13 W"', url: 'https://mikrotik.com/product/RB921GS-5HPacD-15S' });
ROWS.push({ file: 'rb921gs-5hpacd-19s', model: 'RB921GS-5HPacD-19S', label: 'mANTBox 19s', watts: 13, voltRow: '"PoE in input Voltage 12-28 V"', powerRow: '"Max power consumption 13 W"', url: 'https://mikrotik.com/product/RB921GS-5HPacD-19S' });
ROWS.push({ file: 'rb921uags-5shpacd-nm', model: 'RB921UAGS-5SHPacD-NM', label: 'NetMetal 5SHP', watts: 17, voltRow: '"PoE in input Voltage 8-30 V"', powerRow: '"Max power consumption 17 W"', url: 'https://mikrotik.com/product/RB921UAGS-5SHPacD-NM' });
ROWS.push({ file: 'rb921uags-5shpact-nm', model: 'RB921UAGS-5SHPacT-NM', label: 'NetMetal 5SHP triple', watts: 21, voltRow: '"PoE in input Voltage 8-30 V"', powerRow: '"Max power consumption without attachments 21W"', url: 'https://mikrotik.com/product/RB921UAGS-5SHPacT-NM' });
ROWS.push({ file: 'rb922uags-5hpacd-nm', model: 'RB922UAGS-5HPacD-NM', label: 'NetMetal 5', watts: 19, voltRow: '"PoE in input Voltage 8-30 V"', powerRow: '"Max power consumption 19 W"', url: 'https://mikrotik.com/product/RB922UAGS-5HPacD-NM' });
ROWS.push({ file: 'rb922uags-5hpacd', model: 'RB922UAGS-5HPacD', label: 'RB922UAGS-5HPacD', watts: 17, voltRow: '"PoE in input Voltage 8-30 V"', powerRow: '"Max power consumption 17 W"', url: 'https://mikrotik.com/product/RB922UAGS-5HPacD' });
ROWS.push({ file: 'rb922uags-5hpact-nm', model: 'RB922UAGS-5HPacT-NM', label: 'NetMetal 5 triple', watts: 23, voltRow: '"PoE in input Voltage 8-30 V"', powerRow: '"Max power consumption 23 W"', url: 'https://mikrotik.com/product/RB922UAGS-5HPacT-NM' });
const BEFORE = 7;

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
  ok(String(s.notes).indexOf('"PoE in Passive PoE"') !== -1, 'and the method row');
  ok(String(s.notes).indexOf(row.voltRow) !== -1, 'and the voltage row: ' + row.voltRow);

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
console.log('The seven sheets together: ' + BEFORE + ' W of demand became ' + after + ' W of stated draw');
ok(afterTenths === 1230, 'the vendor rows add up to 123 W (' + after + ')');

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
console.log('The rest of the catalogue: no 921/922 sheet spells a boolean, and the census only shrinks');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
const familyLeft = booleanInlets.filter(function (n) { return /^mikrotik\/(RB921|RB922)/i.test(n); });
ok(familyLeft.length === 0, 'not one 921/922 sheet spells poeIn: true', familyLeft.join(','));
// A ratchet, not a rule: 22 sockets still spell the boolean (21 MikroTik - the QRT, DynaDish, LDF,
// Disc, Sextant and SXTsq sheets plus the RB411/RB711/RB912 boards, the RB953, the mAP pair, the Wire
// Cube Pro, the L11UG/L23UGSR pair and the two ATLGM LTE models - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 22,
  'at most 22 sockets still spell poeIn: true, down from 70 (' + booleanInlets.length + ')',
  booleanInlets.length > 22 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
