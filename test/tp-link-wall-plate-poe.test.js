'use strict';
// Five TP-Link Omada wall-plate APs, one inherited number: poeIn: 12.95.
//
// 12.95 W is the 802.3af Class 3 PD allotment - what a PSE must reserve for a Class 3
// device - and computePoe() bills interface.poeIn straight against the switch budget. All
// five sheets carried it as if it were the AP draw, on boxes that print 2.8 to 11.5 W.
//
// What TP-Link prints, read 2026-12-07 (all HTTP 200):
//
//   EAP115-Wall   2.8 W   802.3af only, 2 x 10/100 ports, no passthrough
//   EAP225-Wall   9 W     802.3af/at in, one 13 W passthrough (25.5 W with PoE out)
//   EAP230-Wall   7 W     802.3af/at in, 2 x gigabit, no passthrough
//   EAP235-Wall   9.8 W   802.3af/at in, one 13 W passthrough (24.4 W with PoE out)
//   EAP615-Wall   11.5 W  802.3af/at in, one 12 W passthrough (US; EU prints 10 W)
//
// The three with a passthrough state the printed ceiling WITHOUT attachments - the
// convention docs/DEVICE_SCHEMA.md sets, because the PD on the passthrough is billed to the
// AP own budget and would otherwise be paid twice by the upstream PSE.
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
  { model: 'EAP115-Wall', watts: 2.8, speed: '100M', ports: 2, passthrough: 0,
    row: 'Max. Power Consumption 2.8 W', supply: 'PoE(IEEE 802.3af)', std: ['802.3af'],
    noStd: ['802.3at'], host: 'omadanetworks.com/uk/business-networking/omada-wifi-wall-plate/eap115-wall/' },
  { model: 'EAP225-Wall', watts: 9, speed: '100M', ports: 4, passthrough: 1,
    row: 'Max. Power Consumption - "9 watts /25.5 watts (PoE Out Included)"', supply: '802.3af/802.3at PoE',
    std: ['802.3af', '802.3at'], noStd: [], host: 'tp-link.com/us/business-networking/omada-sdn-access-point/eap225-wall/v2/' },
  { model: 'EAP230-Wall', watts: 7, speed: '1G', ports: 2, passthrough: 0,
    row: 'Max. Power Consumption - "7 W"', supply: 'Power Supply - "802.3af/802.3at PoE"',
    std: ['802.3af', '802.3at'], noStd: [], host: 'tp-link.com/us/business-networking/omada-sdn-access-point/eap230-wall/v1/' },
  { model: 'EAP235-Wall', watts: 9.8, speed: '1G', ports: 4, passthrough: 1,
    row: '9.8W (PoE Out Not Included)', supply: '802.3af/at PoE',
    std: ['802.3af', '802.3at'], noStd: [], host: 'tp-link.com/us/business-networking/omada-wifi-wall-plate/eap235-wall/v1.20/' },
  { model: 'EAP615-Wall', watts: 11.5, speed: '1G', ports: 4, passthrough: 1,
    row: 'US: 11.5W (802.3at PoE, PoE Out off)', supply: '802.3af/at PoE',
    std: ['802.3af', '802.3at'], noStd: [], host: 'tp-link.com/us/business-networking/omada-sdn-access-point/eap615-wall/v1/' }
];

console.log('All five wall plates are in the catalogue, with their printed copper sockets:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  ok(!!s, c.model + ' is present');
  if (!s) return;
  ok(s.category === 'wireless', 'it is an AP (' + s.category + ')');
  const copper = s.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === c.ports, c.ports + ' RJ45 jack(s) (' + copper.length + ')');
  ok(copper.filter(function (i) { return i.poeOut; }).length === c.passthrough,
    c.passthrough + ' passthrough jack(s)');
  ok(copper.filter(function (i) { return i.poeIn; }).length === 1, 'exactly one inlet');
  ok(copper[0].speed === c.speed, 'uplink at ' + c.speed + ' (' + copper[0].speed + ')');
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
  c.std.forEach(function (t) {
    ok(s.capabilities.indexOf(t) !== -1, 'the standard it prints, ' + t);
  });
  c.noStd.forEach(function (t) {
    ok(s.capabilities.indexOf(t) === -1, 'and no ' + t + ' claim: no such supply row is printed');
  });
  ok((s.capabilities.indexOf('poe-pse') !== -1) === (c.passthrough > 0),
    'poe-pse follows the passthrough jack (' + c.passthrough + ')');
  ok(String(s.notes).indexOf(c.row) !== -1, 'the notes quote the printed "' + c.row + '" row');
  ok(String(s.notes).indexOf(c.supply) !== -1, 'and the supply row "' + c.supply + '"');
  ok(String(s.sourceUrl).indexOf(c.host) !== -1, 'sourceUrl is the page it was read from (' + s.sourceUrl + ')');
});

console.log('');
console.log('The engine derives each printed draw on the derived port:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45' && h.poeIn; });
  ok(hw.length === 1 && hw[0].poeIn === c.watts,
    c.model + ': one drawing copper port at ' + c.watts + ' W (' +
      hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  const all = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(all.filter(function (h) { return h.poeIn === CEILING; }).length === 0,
    'no port carries the inherited 12.95 W figure any more');
  ok(all.filter(function (h) { return !h.poeOut && h.poeIn !== c.watts && h.poeIn !== false; }).length === 0,
    'and every other jack is a plain data socket: poeIn false, not a guessed wattage');
  ok(all.filter(function (h) { return h.poeOut; }).every(function (h) { return h.poeIn === false; }),
    'the passthrough jack is a PSE only, never a PD');
});

console.log('');
console.log('The passthrough jacks keep their vendor ceilings - the inlet change must not touch them:');
const OUT = { 'EAP225-Wall': 13, 'EAP235-Wall': 13, 'EAP615-Wall': 12 };
Object.keys(OUT).forEach(function (m) {
  const s = spec(m);
  if (!s) return;
  const pse = s.interfaces.filter(function (i) { return i.poeOut; })[0] || {};
  ok(pse.poeOut === OUT[m], m + ' sources ' + OUT[m] + ' W (' + pse.poeOut + ')');
  ok(s.poe && s.poe.budgetW === OUT[m], 'and its own budget is ' + OUT[m] + ' W');
  ok(s.capabilities.indexOf('802.3at') !== -1, 'which needs 802.3at in to exist');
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
function nOf(name, n) { return new Array(n).fill(name); }
function powered(row) { return row ? row.ports.filter(function (p) { return p.powered; }).length : -1; }
function atCeiling(models) {
  return models.map(function (m, i) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-CEILING' + i;
    s.interfaces.filter(function (x) { return x.name === 'eth0'; })[0].poeIn = CEILING;
    return s;
  });
}

const USW16 = spec('USW-16-POE');
ok(!!USW16, 'USW-16-POE is in the catalogue');
ok(USW16 && USW16.poe && USW16.poe.budgetW === 42, 'and budgets 42 W');

console.log('');
console.log('Eight EAP115-Wall at 2.8 W fit a 42 W switch on 22.4 W; at 12.95 W only three did:');
if (USW16) {
  const now = labWith(USW16, nOf('EAP115-Wall', 8).map(spec));
  ok(now && powered(now) === 8, 'all eight are powered (' + powered(now) + '/8)');
  ok(now && Math.abs(now.used - 22.4) < 0.001, 'for 22.4 W (' + (now && now.used) + ')');
  const before = labWith(USW16, atCeiling(nOf('EAP115-Wall', 8)));
  ok(before && powered(before) === 3, 'at the old 12.95 W only three were powered (' + powered(before) + '/8)');
  ok(before && Math.abs(before.used - 38.85) < 0.001, 'and the three spent 38.85 W (' + (before && before.used) + ')');
}

console.log('');
console.log('Six EAP230-Wall at 7 W exactly fill the same 42 W budget; the seventh is refused:');
if (USW16) {
  const now = labWith(USW16, nOf('EAP230-Wall', 8).map(spec));
  ok(now && powered(now) === 6, 'six are powered (' + powered(now) + '/8)');
  ok(now && Math.abs(now.used - 42) < 0.001, 'for 42.0 W (' + (now && now.used) + ')');
  const denied = now && now.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && /budget exhausted/.test(String(denied.reason)),
    'the seventh is refused on budget, not on silence (' + (denied && denied.reason) + ')');
  ok(!!denied && denied.draw === 7, 'at its real 7 W draw (' + (denied && denied.draw) + ')');
}

console.log('');
console.log('Four EAP225-Wall at 9 W and four EAP235-Wall at 9.8 W fit; the fifth does not:');
if (USW16) {
  [['EAP225-Wall', 9], ['EAP235-Wall', 9.8]].forEach(function (pair) {
    const c = labWith(USW16, nOf(pair[0], 5).map(spec));
    ok(c && powered(c) === 4, pair[0] + ': four are powered (' + powered(c) + '/5)');
    ok(c && Math.abs(c.used - pair[1] * 4) < 0.001, 'for ' + (pair[1] * 4) + ' W (' + (c && c.used) + ')');
    const before = labWith(USW16, atCeiling(nOf(pair[0], 5)));
    ok(before && powered(before) === 3, 'at the old 12.95 W three were (' + powered(before) + '/5)');
  });
}

console.log('');
console.log('Three EAP615-Wall at 11.5 W fit, a fourth is refused:');
if (USW16) {
  const c = labWith(USW16, nOf('EAP615-Wall', 4).map(spec));
  ok(c && powered(c) === 3, 'three are powered (' + powered(c) + '/4)');
  ok(c && Math.abs(c.used - 34.5) < 0.001, 'for 34.5 W (' + (c && c.used) + ')');
  const denied = c && c.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && denied.draw === 11.5, 'the fourth asks its printed 11.5 W (' + (denied && denied.draw) + ')');
}

console.log('');
console.log('The mixed rack the ratchet is for: two EAP615-Wall and two EAP225-Wall fit 41 W');
if (USW16) {
  const mix = ['EAP615-Wall', 'EAP615-Wall', 'EAP225-Wall', 'EAP225-Wall'];
  const now = labWith(USW16, mix.map(spec));
  ok(now && powered(now) === 4, 'all four are powered (' + powered(now) + '/4)');
  ok(now && Math.abs(now.used - 41) < 0.001, 'for 41.0 W (' + (now && now.used) + ')');
  const before = labWith(USW16, atCeiling(mix));
  ok(before && powered(before) === 3, 'at 12.95 W apiece only three were (' + powered(before) + '/4)');
}

console.log('');
console.log('An AP still pays its own passthrough out of its 13 W budget:');
const W225 = spec('EAP225-Wall');
if (W225) {
  const t = new Topology();
  const ap = t.addDevice(W225, 'AP');
  const pd = t.addDevice(spec('EAP230-Wall'), 'PD');
  t.connect(ap.id, 'eth3', pd.id, 'eth0');
  const sim = new Simulator(t);
  sim.computePoe();
  const row = sim.poe.filter(function (p) { return p.dev === 'AP'; })[0];
  ok(!!row && row.budget === 13, 'the AP budgets 13 W (' + (row && row.budget) + ')');
  ok(!!row && row.ports.length === 1 && row.ports[0].powered === true,
    'and powers the 7 W plate on its passthrough jack');
  ok(!!row && Math.abs(row.used - 7) < 0.001, 'for 7 W, not 9 + 7 (' + (row && row.used) + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
