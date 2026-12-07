'use strict';
// Two mAP sheets, one copper inlet apiece, and both still spelled `poeIn: true` - a boolean where the
// schema asks for a wattage. The allocator reads a truthy poeIn as one watt, so the pair asked a PSE
// for 2 W where their own spec tables print 5 W and 3.5 W. Measured before this change, with an
// Aruba 370 W PSE on eth1: mAP 1 W + mAP lite 1 W = 2 W of demand.
//
// The vendor material was read 2026-12-07 from each sheet's own sourceUrl. Both tables state
// "PoE in 802.3af/at" and a PoE-in voltage ("12-57 V" on the mAP, "10-60 V" on the mAP lite), and
// both print the draw as a ceiling: "Max power consumption 5 W" and "Max power consumption 3.5 W".
// Neither table names the inlet port. The mAP lite has exactly one Ethernet port, so `eth1` is the
// only socket it can be; the mAP has two, and the sheet names the second one as a *source* - the
// PoE-out row reads "PoE-out ports Ether2" - which leaves eth1 as the inlet, the same first-port
// convention the rest of the MikroTik family follows.
const path = require('path');
const { Topology, Simulator, CliSession } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK ' + msg); }
  else { failed++; console.error('  XX ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const COPPER = ['rj45', 'combo'];
const ROWS = [];
ROWS.push({ file: 'rbmap2nd', model: 'RBmAP2nD', label: 'mAP', watts: 5, sockets: 2, volt: '12-57 V', url: 'https://mikrotik.com/product/RBmAP2nD' });
ROWS.push({ file: 'rbmapl-2nd', model: 'RBmAPL-2nD', label: 'mAP lite', watts: 3.5, sockets: 1, volt: '10-60 V', url: 'https://mikrotik.com/product/RBmAPL-2nD' });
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

let after = 0;

ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.label + ' (' + row.model + '): eth1 states ' + row.watts + ' W');

  const s = spec(row.model);
  ok(!!s, row.model + ' is in the catalogue (' + row.file + '.json)');
  if (!s) { return; }

  const copper = copperKeys(s);
  ok(copper.length === row.sockets,
    row.sockets + ' copper socket(s), as the sheet prints (' + copper.length + ')');
  const inlet = copper.filter(function (i) { return i.poeIn !== undefined && i.poeIn !== false; });
  ok(inlet.length === 1, 'and it takes power (' + inlet.length + ')');
  ok(inlet.length === 1 && inlet[0].name === 'eth1', 'it is eth1');
  ok(inlet.length === 1 && inlet[0].poeIn === row.watts,
    'it draws the printed ceiling, ' + row.watts + ' W (' + JSON.stringify(inlet[0] && inlet[0].poeIn) + ')');
  ok(inlet.length === 1 && typeof inlet[0].poeIn === 'number', 'as a number, not true - a boolean is not a wattage');

  ok(s.capabilities.indexOf('poe-pd') !== -1, 'poe-pd: the socket is a powered device');
  ok(s.capabilities.indexOf('802.3af') !== -1 && s.capabilities.indexOf('802.3at') !== -1,
    'the inlet declares both 802.3af and 802.3at, as the "PoE in 802.3af/at" row does');
  ok(s.sourceUrl === row.url, 'the sheet cites its own product page (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf('"Max power consumption ' + row.watts + ' W"') !== -1,
    'notes quote the power row they declare');
  ok(String(s.notes).indexOf('"PoE in 802.3af/at"') !== -1, 'and the method row');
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

// The mAP is also a PSE on its second port. That row was right before this change and must stay:
// the sheet names that port, and the current limit is the sheet's own 0.5 A.
const map = spec('RBmAP2nD');
if (map) {
  console.log('');
  console.log('== mAP eth2 is still the PoE-out port the sheet names');
  const out = map.interfaces.filter(function (i) { return i.name === 'eth2'; })[0];
  ok(!!out && out.poeOut === true, 'eth2 is a PSE port');
  ok(!!out && out.poeOutClass === 'passive', 'passive PoE, as the PoE-out row says');
  ok(!!out && out.poeIn === undefined, 'and it is not the inlet: a port cannot be both here');
  ok(map.capabilities.indexOf('poe-pse') !== -1, 'the box keeps poe-pse');
  ok(map.poe && map.poe.budgetUnknown === true,
    'its own output budget stays unknown: the sheet prints a current limit, not a wattage');
  const lite = spec('RBmAPL-2nD');
  ok(!!lite && lite.capabilities.indexOf('poe-pse') === -1, 'the mAP lite has no PoE-out and no poe-pse');
}

console.log('');
console.log('The two sheets together: ' + BEFORE + ' W of demand became ' + after + ' W of stated draw');
ok(after === 8.5, 'the vendor rows add up to 8.5 W (' + after + ')');

console.log('');
console.log('A PSE is billed the stated draw, not one watt and not the guess:');
const pseSpec = catalog.find(function (s) { return s.vendor === 'aruba' && s.model === 'CX 6000 24G CL4 PoE 4SFP 370W'; });
ok(!!pseSpec, 'the Aruba 370 W reference PSE is in the catalogue');
if (pseSpec) {
  const t = new Topology();
  t.addDevice(pseSpec, 'sw1');
  t.addDevice(spec('RBmAP2nD'), 'a1');
  t.addDevice(spec('RBmAPL-2nD'), 'a2');
  t.connect('a1', 'eth1', 'sw1', '1/1/1');
  t.connect('a2', 'eth1', 'sw1', '1/1/2');
  const sim = new Simulator(t);
  sim.computePoe();
  ok(sim.poe[0].used === 8.5,
    'both on one 370 W PSE spend 8.5 W, not the old 2 W (' + sim.poe[0].used + ' W)');
  const cli = new CliSession(t.getDevice('sw1'), t, sim);
  const table = cli.run('show power inline').output.join('\n');
  ok(table.indexOf('Used:8.5(w)') !== -1, 'show power inline prints the total at one decimal', table);
  ok(table.indexOf('5.0') !== -1 && table.indexOf('3.5') !== -1, 'and each port line its own draw');
}

console.log('');
console.log('The rest of the catalogue: no mAP sheet spells a boolean, and the census only shrinks');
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
