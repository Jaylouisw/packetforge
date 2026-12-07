'use strict';
// The last ten RouterBOARD sheets that spelled `poeIn: true` - a boolean where the schema asks for a
// wattage. The engine bills a truthy `poeIn` as one watt (`Math.round(true * 1000)`), so ten boards
// that draw 107.3 W between them asked their PSEs for 10 W. Measured before this change, with an
// Aruba 370 W PSE on eth1: 1 W on every one of them.
//
// Every figure below was read 2026-12-07 from the sheet's own `sourceUrl`; the two boards whose
// product page prints no consumption row (RB411UAHR, RB711-5Hn) take theirs from the brochure that
// page links, and the row is quoted in `notes` either way.
//
// Two of the ten print a split - "Max power consumption 15 W" beside "without attachments 6 W" - and
// the inlet records the second, the rule the cAP ax sheet already follows: a miniPCIe or USB accessory
// the sheet does not model is not a draw the upstream PSE should pay for. The Cube Pro is the one
// standards PD of the ten, and its "802.3af/at" row is now stated in full.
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
  { file: 'l11ug-5haxd', model: 'L11UG-5HaxD', watts: 6, copper: 1, volt: '18-28 V',
    rows: ['"PoE in Passive PoE"', '"Max power consumption 15 W"', '"Max power consumption without attachments 6 W"',
      '"Number of DC inputs 2 (DC jack, PoE-IN)"'], pd: 'passive' },
  { file: 'l23ugsr-5haxd2haxd', model: 'L23UGSR-5HaxD2HaxD', watts: 12, copper: 1, volt: '18-28 V',
    rows: ['"PoE in Passive PoE"', '"Max power consumption 25 W"', '"Max power consumption without attachments 12 W"',
      '"SFP ports 1"'], pd: 'passive' },
  { file: 'rb411ar', model: 'RB411AR', watts: 14, copper: 1, volt: '10-28 V',
    rows: ['"PoE in Passive PoE"', '"Max power consumption 14 W"', '"Number of DC inputs 2 (DC jack, PoE-IN)"'],
    pd: 'passive' },
  { file: 'rb411uahr', model: 'RB411UAHR', watts: 5, copper: 1, volt: '10..28V DC',
    rows: ['"Power over Ethernet: 10..28V DC (except power over datalines)"',
      '"Power consumption Up to 5W with wireless at full activity"'], pd: 'passive' },
  { file: 'rb711-5hn', model: 'RB711-5Hn', watts: 4.5, copper: 1, volt: '10..28V DC',
    rows: ['"Power over Ethernet: 10..28V DC (except power over datalines). No power jack"',
      '"Power consumption Up to 4.5W at 18V full load (0.245A)"'], pd: 'passive' },
  { file: 'rb953gs-5hnt-rp', model: 'RB953GS-5HnT-RP', watts: 25, copper: 3, volt: '11-30 V',
    rows: ['"PoE in Passive PoE"', '"Max power consumption 25 W"', '"10/100/1000 Ethernet ports 3"',
      '"Number of DC inputs 2 (DC jack, PoE-IN)"'], pd: 'passive', falsePorts: ['eth2', 'eth3'] },
  { file: 'rbqrtg-2shpnd', model: 'RBQRTG-2SHPnD', watts: 11, copper: 1, volt: '13-30V',
    rows: ['"Power options PoE: 13-30V DC on Ether1 (Non 802.3af)"', '"Max consumption 11W at 24V"'], pd: 'passive' },
  { file: 'rbsextantg-5hpnd', model: 'RBSEXTANTG-5HPnD', watts: 13.8, copper: 1, volt: '10-28 V',
    rows: ['"PoE in Passive PoE"', '"Max power consumption 13.8 W"', '"Number of DC inputs 1 (PoE-IN)"'], pd: 'passive' },
  { file: 'rbsxtsq5nd', model: 'RBSXTsq5nD', watts: 6, copper: 1, volt: '10 V - 30 V',
    rows: ['"PoE in Yes"', '"Supported input voltage 10 V - 30 V, passive PoE"', '"Max Power consumption 6 W"'], pd: 'passive' },
  { file: 'wireless-wire-cube-pro', model: 'Wireless Wire Cube Pro', watts: 10, copper: 1, volt: '18-48 V',
    rows: ['"PoE in 802.3af/at"', '"Max power consumption 10 W"', '"Number of DC inputs 1"'], pd: 'ieee' }
];
const BEFORE = 10;              // ten sockets at the boolean's one watt apiece
const AFTER = 107.3;            // the sum of the ten printed ceilings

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

let sumTenths = 0;

ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.model + ': eth1 states ' + row.watts + ' W');
  const s = spec(row.model);
  ok(!!s, row.model + ' is in the catalogue (' + row.file + '.json)');
  if (!s) { return; }

  const copper = copperKeys(s);
  ok(copper.length === row.copper, row.copper + ' copper socket(s) (' + copper.length + ')');
  const inlet = copper.filter(function (i) { return i.poeIn !== undefined && i.poeIn !== false; });
  ok(inlet.length === 1, 'exactly one of them takes power (' + inlet.length + ')');
  ok(inlet.length === 1 && inlet[0].name === 'eth1', 'it is eth1');
  ok(inlet.length === 1 && inlet[0].poeIn === row.watts,
    'it states the printed figure, ' + row.watts + ' W (' + JSON.stringify(inlet[0] && inlet[0].poeIn) + ')');
  ok(inlet.length === 1 && typeof inlet[0].poeIn === 'number', 'as a number - a boolean is not a wattage');
  ok(copper.filter(function (i) { return i.poeOut; }).length === 0,
    'and no copper socket on this board sources power: the page prints no PoE-out row');

  row.rows.forEach(function (r) {
    ok(String(s.notes).indexOf(r) !== -1, 'notes quote ' + r);
  });
  ok(String(s.notes).indexOf('2026-12-07') !== -1, 'and date the reading');
  ok(String(s.notes).indexOf(row.volt) !== -1, 'and carry the inlet voltage, ' + row.volt);

  if (row.pd === 'passive') {
    ok(s.capabilities.indexOf('passive-poe') !== -1,
      'passive-poe: the inlet is fed from the spare pairs, not by an 802.3af PSE');
    ok(s.capabilities.indexOf('802.3af') === -1, 'and the sheet claims no 802.3af negotiation');
  } else {
    ok(s.capabilities.indexOf('802.3af') !== -1, '802.3af: the vendor row prints a standards inlet');
    ok(s.capabilities.indexOf('802.3at') !== -1, '802.3at: and "802.3af/at" is stated in full');
    ok(s.capabilities.indexOf('poe-pd') !== -1, 'poe-pd: the socket is a powered device');
  }

  const dev = new Topology().addDevice(s);
  const hw = copperHardware(dev);
  const live = hw.filter(function (h) { return h.poeIn; });
  ok(live.length === 1 && live[0].poeIn === row.watts,
    'the engine derives one drawing copper port at ' + row.watts + ' W (' +
      hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  if (row.falsePorts) {
    row.falsePorts.forEach(function (name) {
      const one = s.interfaces.filter(function (i) { return i.name === name; })[0];
      ok(!!one && one.poeIn === false, name + ' states poeIn: false - the board has one inlet, not ' + row.copper);
    });
  }
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    'no port carries a guessed 12.95 W 802.3af figure');
  ok(hw.filter(function (h) { return h.poeIn === 1; }).length === 0,
    'and none is billed one watt for a boolean');

  sumTenths += Math.round(row.watts * 10);
});

console.log('');
console.log('The ten sheets together:');
ok(sumTenths === Math.round(AFTER * 10),
  AFTER + ' W of stated draw, not the ' + BEFORE + ' W the booleans asked for (' + (sumTenths / 10) + ' W)');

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
  });
}

console.log('');
console.log('The census: no sheet in the catalogue spells the boolean any more');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
ok(booleanInlets.length === 0,
  'zero sockets spell poeIn: true, down from 70 when the sweep began (' + booleanInlets.length + ')',
  booleanInlets.slice(0, 5).join(', '));

// `false` is not the same statement, and stays: it says "this socket is explicitly not a powered
// device". This change only removed the `true` that meant "powered, wattage unknown" - a shape the
// schema never allowed and the allocator read as one watt.
const explicitFalse = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) { if (i.poeIn === false) explicitFalse.push(1); });
});
ok(explicitFalse.length > 0, 'the explicit `poeIn: false` spelling is untouched (' + explicitFalse.length + ' sockets)');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
