'use strict';
// Three outdoor integrated-antenna CPEs - the QRT 2, the SEXTANT G and the SXTsq Lite5 - each with one
// copper socket and no 802.3af claim, and all three spelling `poeIn: true`, a boolean where the schema
// asks for a wattage. The engine bills a truthy `poeIn` as one watt, so the trio asked a PSE for 3 W
// where their own vendor material prints 30.8 W. Measured before this change, with an Aruba 370 W PSE
// on eth1: 1 W apiece.
//
// The vendor material was read 2026-12-07: the QRT 2's brochure (QRT2_180209.pdf, linked from its
// sheet's `sourceUrl` mikrotik.com/product/RBQRTG-2SHPnDr2) prints "Power options PoE: 13-30V DC on
// Ether1 (Non 802.3af)" and "Max consumption 11W at 24V"; the SEXTANT G's product page prints
// "Number of DC inputs 1 (PoE-IN)", "Max power consumption 13.8 W", "PoE in Passive PoE" and
// "PoE in input Voltage 10-28 V"; the SXTsq Lite5's brochure (SXTsq_Lite5_170950.pdf) prints "PoE in
// Yes", "Supported input voltage 10 V - 30 V, passive PoE" and "Max Power consumption 6 W". None of
// the three claims 802.3af/at - the QRT says so in as many words - so all three keep `passive-poe`
// alone and gain neither `poe-pd` nor an 802.3 class. Each has exactly one copper socket, and the QRT
// power row names it, so no first-port convention is doing the work here. None prints a "without
// attachments" row: the figures are board ceilings.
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
  {
    file: 'rbqrtg-2shpnd', model: 'RBQRTG-2SHPnD', label: 'QRT 2', watts: 11, copper: 1,
    wattsRow: '"Max consumption 11W at 24V"',
    methodRow: '"Power options PoE: 13-30V DC on Ether1 (Non 802.3af)"',
    ethRow: '"Ethernet One Gigabit port with Auto-MDI/X"',
    url: 'https://mikrotik.com/product/RBQRTG-2SHPnDr2'
  },
  {
    file: 'rbsextantg-5hpnd', model: 'RBSEXTANTG-5HPnD', label: 'SEXTANT G', watts: 13.8, copper: 1,
    wattsRow: '"Max power consumption 13.8 W"',
    methodRow: '"PoE in Passive PoE"',
    dcRow: '"Number of DC inputs 1 (PoE-IN)"', ethRow: '"10/100/1000 Ethernet ports 1"',
    url: 'https://mikrotik.com/product/RBSEXTANTG-5HPnD'
  },
  {
    file: 'rbsxtsq5nd', model: 'RBSXTsq5nD', label: 'SXTsq Lite5', watts: 6, copper: 1,
    wattsRow: '"Max Power consumption 6 W"',
    methodRow: '"Supported input voltage 10 V - 30 V, passive PoE"',
    ethRow: '"10/100 Ethernet ports 1"',
    url: 'https://mikrotik.com/product/RBSXTsq5nD'
  }
];
const BEFORE = 3;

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
  ok(inlet.length === 1 && typeof inlet[0].poeIn === 'number',
    'as a number, not true - a boolean is not a wattage');

  ok(s.capabilities.indexOf('passive-poe') !== -1, 'passive-poe: the inlet takes a 24 V injector');
  ok(s.capabilities.indexOf('poe-pd') === -1, 'and no poe-pd: the vendor claims no 802.3 negotiation');
  ok(s.capabilities.indexOf('802.3af') === -1, 'no 802.3af either');
  ok(s.capabilities.indexOf('802.3at') === -1, 'nor 802.3at');
  ok(s.capabilities.indexOf('poe-pse') === -1, 'and it sources nothing, so no poe-pse');

  ok(s.sourceUrl === row.url, 'the sheet cites its own product page (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf(row.wattsRow) !== -1,
    'notes quote the power row they declare: ' + row.wattsRow);
  ok(String(s.notes).indexOf(row.methodRow) !== -1,
    'and the method/voltage row: ' + row.methodRow);
  if (row.dcRow) {
    ok(String(s.notes).indexOf(row.dcRow) !== -1, 'and the DC input row: ' + row.dcRow);
  }
  ok(String(s.notes).indexOf(row.ethRow) !== -1,
    'and the ethernet row that counts the sockets: ' + row.ethRow);
  ok(String(s.notes).indexOf('802.3af') !== -1, 'and the sentence that refuses an 802.3 class');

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
console.log('The three sheets together: ' + BEFORE + ' W of demand became ' + after + ' W of stated draw');
ok(afterTenths === 308, 'the vendor rows add up to 30.8 W (' + after + ')');

console.log('');
console.log('A PSE is billed the stated draw, not one watt and not a guess:');
const pseSpec = catalog.find(function (s) {
  return s.vendor === 'aruba' && s.model === 'CX 6000 24G CL4 PoE 4SFP 370W';
});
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
console.log('The catalogue: no CPE sheet spells a boolean, and the census only shrinks');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
ROWS.forEach(function (row) {
  const left = booleanInlets.filter(function (n) { return n.indexOf('mikrotik/' + row.model + ' ') === 0; });
  ok(left.length === 0, row.model + ' spells a wattage, not poeIn: true', left.join(','));
});
// A ratchet, not a rule: 8 sockets still spell the boolean (7 MikroTik - the RB411AR/RB411UAHR/RB711
// boards, the RB953, the Wire Cube Pro and the L11UG/L23UGSR pair - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 8,
  'at most 8 sockets still spell poeIn: true, down from 70 (' + booleanInlets.length + ')',
  booleanInlets.length > 8 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
