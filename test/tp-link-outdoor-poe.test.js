'use strict';
// Three TP-Link Omada outdoor APs, one inherited number: poeIn: 12.95.
//
// 12.95 W is the 802.3af Class 3 PD allotment - the power a PSE must reserve for a Class 3
// device - and computePoe() in engine/simulator.js bills interface.poeIn straight against the
// switch budget. All three sheets carried it as if it were the AP draw.
//
// What TP-Link prints, read 2026-12-07 (all HTTP 200):
//
//   EAP110-Outdoor  3.1 W   24 V passive PoE only, pairs 4,5(+)/7,8(-) - not an 802.3af PD
//   EAP225-Outdoor  10.5 W  802.3af PoE and 24 V passive PoE
//   EAP610-Outdoor  14.7 W  802.3at PoE or 48 V/0.5 A passive PoE (US SKU; EU prints 12.5 W)
//
// The EAP110 is the sharp one: 12.95 W was not a conservative guess, it was the wrong standard -
// the box has no 802.3af signature at all, so the figure described a power source it cannot use.
// The EAP610 is the mirror image: 14.7 W is *above* the af allotment it carried, so the catalogue
// was under-provisioning an 802.3at device by 1.75 W.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }

const CEILING = 12.95;
const CASES = [
  { model: 'EAP110-Outdoor', watts: 3.1, speed: '100M', feed: '24V Passive PoE (+4,5pins; -7,8pins',
    row: 'Max. Power Consumption 3.1 W', std: null,
    host: 'omadanetworks.com/us/business-networking/omada-wifi-outdoor/eap110-outdoor/' },
  { model: 'EAP225-Outdoor', watts: 10.5, speed: '1G', feed: '802.3af PoE and 24 Passive PoE',
    row: 'Max. Power Consumption 10.5 W', std: '802.3af',
    host: 'tp-link.com/us/business-networking/omada-sdn-access-point/eap225-outdoor/v1/' },
  { model: 'EAP610-Outdoor', watts: 14.7, speed: '1G', feed: '802.3at PoE',
    row: 'Max. Power Consumption 14.7 W', std: '802.3at',
    host: 'tp-link.com/us/business-networking/omada-sdn-access-point/eap610-outdoor/v1.20/' }
];

console.log('All three outdoor APs are in the catalogue, one printed copper socket each:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  ok(!!s, c.model + ' is present');
  if (!s) return;
  ok(s.category === 'wireless', 'it is an AP (' + s.category + ')');
  const copper = s.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
  ok(copper[0] && copper[0].speed === c.speed, 'at ' + c.speed + ' (' + (copper[0] || {}).speed + ')');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and no socket sources power: no EAP outdoor model prints a PoE-out row');
});

console.log('');
console.log('Every inlet states the printed max draw, not the 802.3af class allotment:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; })[0] || {};
  ok(eth.poeIn === c.watts, c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(eth.poeIn !== CEILING, 'and not the 12.95 W Class 3 figure');
  ok(s.capabilities.indexOf('poe-pd') !== -1, 'poe-pd is declared (' + s.capabilities.join(',') + ')');
  ok(s.capabilities.indexOf('passive-poe') !== -1,
    'passive-poe is declared: all three take a passive feed (' + s.capabilities.join(',') + ')');
  if (c.std) {
    ok(s.capabilities.indexOf(c.std) !== -1, 'and the 802.3 standard it prints, ' + c.std);
  }
  ok(String(s.notes).indexOf(c.row) !== -1, 'the notes quote the printed "' + c.row + '" row');
  ok(String(s.notes).indexOf(c.feed) !== -1, 'and the supply row "' + c.feed + '"');
  ok(String(s.sourceUrl).indexOf(c.host) !== -1, 'sourceUrl is the page it was read from (' + s.sourceUrl + ')');
});

console.log('');
console.log('The EAP110 carries no 802.3 claim at all - 12.95 W described a standard it lacks:');
const P110 = spec('EAP110-Outdoor');
if (P110) {
  ok(P110.capabilities.indexOf('802.3af') === -1, 'no 802.3af capability');
  ok(P110.capabilities.indexOf('802.3at') === -1, 'no 802.3at capability');
  ok(P110.capabilities.indexOf('passive-poe') !== -1, 'passive-poe instead');
  ok(/24V Passive PoE/.test(String(P110.notes)), 'and the notes print the 24 V pair map');
}

console.log('');
console.log('The engine derives each printed draw on the derived port:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === 1 && hw[0].poeIn === c.watts,
    c.model + ': one drawing copper port at ' + c.watts + ' W (' +
      hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === CEILING; }).length === 0,
    'no port carries the inherited 12.95 W figure any more');
});

function labWith(pseSpec, aps) {
  const t = new Topology();
  const pse = t.addDevice(pseSpec, 'PSE1');
  const outlets = [...pse.interfaces.values()].filter(function (i) { return i.hardware.poeOut; })
    .map(function (i) { return i.name; });
  ok(outlets.length >= aps.length, 'the switch has ' + outlets.length + ' PSE ports for ' + aps.length + ' APs');
  aps.forEach(function (s, idx) {
    const ap = t.addDevice(s, 'AP' + idx);
    t.connect(ap.id, 'eth0', pse.id, outlets[idx]);
  });
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'PSE1'; })[0];
}
function atCeiling(models) {
  return models.map(function (m, i) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-CEILING' + i;
    s.interfaces.filter(function (x) { return x.name === 'eth0'; })[0].poeIn = CEILING;
    return s;
  });
}
function powered(row) { return row ? row.ports.filter(function (p) { return p.powered; }).length : -1; }
function three(name) { return new Array(3).fill(name); }
function eight(name) { return new Array(8).fill(name); }

const USW16 = spec('USW-16-POE');
ok(!!USW16, 'USW-16-POE is in the catalogue');
ok(USW16 && USW16.poe && USW16.poe.budgetW === 42, 'and budgets 42 W (' + (USW16 && USW16.poe && USW16.poe.budgetW) + ')');

console.log('');
console.log('Three EAP610-Outdoor at 14.7 W do NOT fit a 42 W switch; at the old 12.95 W they did:');
if (USW16) {
  const now = labWith(USW16, three('EAP610-Outdoor').map(spec));
  ok(now && powered(now) === 2, 'two are powered (' + powered(now) + '/3)');
  ok(now && Math.abs(now.used - 29.4) < 0.001, 'for 29.4 W (' + (now && now.used) + ')');
  const denied = now && now.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && /budget exhausted/.test(String(denied.reason)),
    'the third is refused on budget, not on silence (' + (denied && denied.reason) + ')');
  ok(!!denied && denied.draw === 14.7, 'at its real 14.7 W draw (' + (denied && denied.draw) + ')');

  const before = labWith(USW16, atCeiling(three('EAP610-Outdoor')));
  ok(before && powered(before) === 3, 'at 12.95 W all three were "powered" (' + powered(before) + '/3)');
  ok(before && Math.abs(before.used - 38.85) < 0.001, 'for 38.85 W (' + (before && before.used) + ')');
  ok(before && 44.1 > 42, 'but the hardware asks 44.1 W - the old figure hid a brownout (44.1 vs 42)');
}

console.log('');
console.log('Four EAP225-Outdoor at 10.5 W exactly fill the same 42 W budget:');
if (USW16) {
  const now = labWith(USW16, new Array(4).fill('EAP225-Outdoor').map(spec));
  ok(now && powered(now) === 4, 'all four are powered (' + powered(now) + '/4)');
  ok(now && Math.abs(now.used - 42) < 0.001, 'for 42.0 W (' + (now && now.used) + ')');

  const five = labWith(USW16, new Array(5).fill('EAP225-Outdoor').map(spec));
  ok(five && powered(five) === 4, 'a fifth does not fit (' + powered(five) + '/5)');
}

console.log('');
console.log('Eight EAP110-Outdoor at 3.1 W of passive PoE fit where three 12.95 W guesses did not:');
if (USW16) {
  const now = labWith(USW16, eight('EAP110-Outdoor').map(spec));
  ok(now && now.ports.length === 8, 'eight APs are wired (' + (now && now.ports.length) + ')');
  ok(now && powered(now) === 8, 'all eight are powered (' + powered(now) + '/8)');
  ok(now && Math.abs(now.used - 24.8) < 0.001, 'for 24.8 W (' + (now && now.used) + ')');

  const before = labWith(USW16, atCeiling(eight('EAP110-Outdoor')));
  ok(before && powered(before) === 3, 'at the old 12.95 W only three were powered (' + powered(before) + '/8)');
  ok(before && Math.abs(before.used - 38.85) < 0.001, 'the three spent 38.85 W (' + (before && before.used) + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
