'use strict';
// The two ATL outdoor CPEs, one copper inlet apiece, and both spelled `poeIn: true` - a boolean where the
// schema asks for a wattage. The engine bills a truthy `poeIn` as one watt, so the pair asked a PSE for 2 W
// where their own pages print 18 W. Measured before this change, with an Aruba 370 W PSE on eth1:
// ATL LTE18 kit 1 W, ATL 5G R16 1 W.
//
// The vendor material was read 2026-12-07 from each sheet's own `sourceUrl`: mikrotik.com/product/atl18
// (Product code ATLGM&EG18-EA) and mikrotik.com/product/atl_5g_r16 (Product code ATLGM&RG520F-EU). Both
// powering blocks print "Number of DC inputs 1 (PoE-IN)" - no DC jack beside it - so the single copper
// socket is the only way power enters and no first-port convention is needed. Both negotiate 802.3af/at,
// which their sheets already claimed; the wattage was the only thing missing. The figures are the whole
// kit's ceiling - the LTE/5G modem modelled as `lte1` draws inside it, not on top of it.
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
  file: 'atlgm-eg18-ea', model: 'ATLGM&EG18-EA', label: 'ATL LTE18 kit', watts: 8, volt: '12-57 V',
  max: '"Max power consumption 8 W"', eth: '"10/100/1000 Ethernet ports 1"',
  url: 'https://mikrotik.com/product/atl18'
});
ROWS.push({
  file: 'atlgm-rg520f-eu', model: 'ATLGM&RG520F-EU', label: 'ATL 5G R16', watts: 10, volt: '12-56 V',
  max: '"Max power consumption 10 W"',
  eth: '"Number of 1G Ethernet ports with Reverse PoE (PoE-in) 1"',
  url: 'https://mikrotik.com/product/atl_5g_r16'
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
  ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
  const inlet = copper.filter(function (i) { return i.poeIn !== undefined && i.poeIn !== false; });
  ok(inlet.length === 1, 'and it takes power (' + inlet.length + ')');
  ok(inlet.length === 1 && inlet[0].name === 'eth1', 'it is eth1');
  ok(inlet.length === 1 && inlet[0].poeIn === row.watts,
    'it draws the printed ceiling, ' + row.watts + ' W (' + JSON.stringify(inlet[0] && inlet[0].poeIn) + ')');
  ok(inlet.length === 1 && typeof inlet[0].poeIn === 'number', 'as a number, not true - a boolean is not a wattage');

  ok(s.capabilities.indexOf('poe-pd') !== -1, 'poe-pd: the socket is a powered device');
  ok(s.capabilities.indexOf('802.3af') !== -1, '802.3af: the inlet negotiates');
  ok(s.capabilities.indexOf('802.3at') !== -1, '802.3at: and takes 2-pair class 4');
  ok(s.capabilities.indexOf('passive-poe') === -1, 'it does not also claim passive PoE the table never prints');

  ok(s.sourceUrl === row.url, 'the sheet cites its own product page (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf(row.max) !== -1, 'notes quote the power row they declare: ' + row.max);
  ok(String(s.notes).indexOf('"Number of DC inputs 1 (PoE-IN)"') !== -1,
    'and the DC input row, which counts one inlet and no jack');
  ok(String(s.notes).indexOf('"PoE in 802.3af/at"') !== -1, 'and the method row');
  ok(String(s.notes).indexOf('"PoE in input Voltage ' + row.volt + '"') !== -1,
    'and the voltage row: ' + row.volt);
  ok(String(s.notes).indexOf(row.eth) !== -1, 'and the ethernet row that proves one socket: ' + row.eth);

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
ok(afterTenths === 180, 'the vendor rows add up to 18 W (' + after + ')');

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
const familyLeft = booleanInlets.filter(function (n) { return /^mikrotik\/ATLGM/i.test(n); });
ok(familyLeft.length === 0, 'not one ATL sheet spells poeIn: true', familyLeft.join(','));
// A ratchet, not a rule: 13 sockets still spell the boolean (12 MikroTik - the QRT, Sextant and
// SXTsq sheets plus the RB411/RB711 boards, the RB953, the mAP pair, the Wire Cube Pro and the
// L11UG/L23UGSR pair - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 13,
  'at most 13 sockets still spell poeIn: true, down from 70 (' + booleanInlets.length + ')',
  booleanInlets.length > 13 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
