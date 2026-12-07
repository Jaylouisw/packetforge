'use strict';
// Two Yealink desk phones, one inherited guess: poeIn: 12.95.
//
// 12.95 W is the 802.3af Class 3 PD allotment - the power a PSE must hold back for a Class 3
// device - and computePoe() in engine/simulator.js bills interface.poeIn straight against the
// switch budget. Both sheets carried the allotment as if it were the phone's consumption, and one
// of them contradicted itself in prose while doing it: t54w.json's notes already read "PoE draw
// 2.2-5.5 W, so the class-3 reservation is what the PSE must budget", with the inlet still at
// 12.95 W.
//
// What Yealink prints, read 2026-12-07 (HTTP 200 both):
//
//   SIP-T46U  Interface: "Power over Ethernet (IEEE 802.3af), class 3"
//             Other Physical Features: "Power consumption (PSU): 1.2-3.0W"
//                                      "Power consumption (PoE): 1.6-3.8 W"
//             https://support.yealink.com/docs/sip-t46u/yealink-sip-t46u-datasheet/16aa3e79e97649ccb8c7b0ff0f0c0a53
//             (the French edition prints the same pair, "Consommation electrique (PoE) : 1,6-3,8W")
//   SIP-T54W  Interface: "Power over Ethernet (IEEE 802.3af), class 3"
//             Other Physical Features: "Power consumption (PSU): 1.7W-4.3W"
//                                      "Power consumption (PoE): 2.2W-5.5W"
//             https://www.yealink.com/website-service/attachment/product/documents/20240627/202406270807105591aaf.pdf
//
// Both print a class AND a consumption band. The class is what the phone is detected as; the band
// is what it draws, and that is the figure a budget can be built on.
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
  { model: 'T46U', watts: 3.8, bandLow: 1.6,
    row: 'Power consumption (PoE): 1.6-3.8 W',
    cls: 'Power over Ethernet (IEEE 802.3af), class 3',
    url: 'support.yealink.com/docs/sip-t46u/yealink-sip-t46u-datasheet' },
  { model: 'T54W', watts: 5.5, bandLow: 2.2,
    row: 'Power consumption (PoE): 2.2W-5.5W',
    cls: 'Power over Ethernet (IEEE 802.3af), class 3',
    url: '202406270807105591aaf.pdf' }
];

console.log('');
console.log('Both phones are catalogued as a two-socket desk phone that draws on one of them:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  ok(!!s, c.model + ' is present');
  if (!s) return;
  ok(s.category === 'phone', 'it is a phone (' + s.category + ')');
  const copper = s.interfaces.filter(function (i) { return i.type === 'ethernet'; });
  ok(copper.length === 2, 'two copper sockets - LAN in, PC passthrough (' + copper.length + ')');
  ok(copper.filter(function (i) { return i.name === 'wan' || i.name === 'pc'; }).length === 2,
    'named wan and pc (' + copper.map(function (i) { return i.name; }).join(',') + ')');
  const drawing = s.interfaces.filter(function (i) { return typeof i.poeIn === 'number' && i.poeIn > 0; });
  ok(drawing.length === 1, 'exactly one socket draws power (' + drawing.length + ')');
  ok(drawing[0] && drawing[0].name === 'wan',
    'and it is the LAN socket (' + (drawing[0] || {}).name + ')');
  const pc = s.interfaces.filter(function (i) { return i.name === 'pc'; })[0] || {};
  ok(!(typeof pc.poeIn === 'number' && pc.poeIn > 0),
    'the passthrough socket draws nothing (' + JSON.stringify(pc.poeIn) + ')');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and neither socket sources power');
});

console.log('');
console.log('Each inlet states the printed PoE band, not the class allotment:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const eth = s.interfaces.filter(function (i) { return i.name === 'wan'; })[0] || {};
  ok(eth.poeIn === c.watts, 'poeIn is ' + c.watts + ' (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(eth.poeIn !== CEILING, 'and not the 12.95 W Class 3 allotment');
  ok(eth.poeIn > c.bandLow, 'above the bottom of the printed band (' + eth.poeIn + ' > ' + c.bandLow + ')');
  ok(String(s.notes).indexOf(c.row) !== -1, 'the notes quote the printed PoE row');
  ok(String(s.notes).indexOf(c.cls) !== -1, 'and the class line it was read beside');
  ok(String(s.notes).indexOf(c.url) !== -1, 'and the URL it came from');
  ok(String(s.description).indexOf(String(c.watts)) !== -1,
    'the description names ' + c.watts + ' W (' + s.description.slice(-60) + ')');
  ok(String(s.description).indexOf('12.95') === -1, 'and states no class ceiling');
});

console.log('');
console.log('The engine derives the printed draw on the LAN port and nothing on the passthrough:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === 2, c.model + ': two copper ports (' + hw.length + ')');
  ok(hw.filter(function (h) { return h.poeIn === c.watts; }).length === 1,
    'one of them draws ' + c.watts + ' W (' + hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === CEILING; }).length === 0,
    'and no port carries the inherited 12.95 W figure any more');
});

function labWith(pseSpec, phones) {
  const t = new Topology();
  const pse = t.addDevice(pseSpec, 'PSE1');
  const outlets = [...pse.interfaces.values()].filter(function (i) { return i.hardware.poeOut; })
    .map(function (i) { return i.name; });
  phones.forEach(function (s, idx) {
    const p = t.addDevice(s, 'P' + idx);
    t.connect(p.id, 'wan', pse.id, outlets[idx]);
  });
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'PSE1'; })[0];
}
function atCeiling(model, n) {
  return new Array(n).fill(model).map(function (m, i) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-CEILING' + i;
    s.interfaces[0].poeIn = CEILING;
    return s;
  });
}
function powered(row) { return row ? row.ports.filter(function (p) { return p.powered; }).length : -1; }

const USW16 = spec('USW-16-POE');
console.log('');
console.log('A 42 W eight-port switch powers all eight T46U, where the ceiling stopped at three:');
ok(!!USW16, 'USW-16-POE is in the catalogue');
if (USW16 && spec('T46U')) {
  const now = labWith(USW16, new Array(8).fill('T46U').map(spec));
  ok(now && now.budget === 42, 'the switch budgets 42 W (' + (now && now.budget) + ')');
  ok(now && Math.abs(now.used - 30.4) < 0.001, 'eight printed draws spend 30.4 W (' + (now && now.used) + ')');
  ok(now && powered(now) === 8, 'all eight are powered (' + powered(now) + '/8)');

  const before = labWith(USW16, atCeiling('T46U', 8));
  ok(before && powered(before) === 3, 'at the old ceiling only three fit (' + powered(before) + '/8)');
  ok(before && Math.abs(before.used - 38.85) < 0.001,
    'the three spend 38.85 W (' + (before && before.used) + ')');
  const denied = before && before.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && /budget exhausted/.test(String(denied.reason)),
    'the fourth is refused on budget (' + (denied && denied.reason) + ')');
}

console.log('');
console.log('and seven T54W fit where the ceiling again stopped at three:');
if (USW16 && spec('T54W')) {
  const now = labWith(USW16, new Array(8).fill('T54W').map(spec));
  ok(now && Math.abs(now.used - 38.5) < 0.001, 'seven printed draws spend 38.5 W (' + (now && now.used) + ')');
  ok(now && powered(now) === 7, 'seven of the eight are powered (' + powered(now) + '/8)');
  const refused = now && now.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!refused && /budget exhausted/.test(String(refused.reason)),
    'the eighth is refused on budget (' + (refused && refused.reason) + ')');

  const before = labWith(USW16, atCeiling('T54W', 8));
  ok(before && powered(before) === 3, 'at the old ceiling only three fit (' + powered(before) + '/8)');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
