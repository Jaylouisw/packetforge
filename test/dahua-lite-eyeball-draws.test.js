'use strict';
// One Dahua Lite eyeball carrying poeIn: 12.95 - the 802.3af Class 3 PD allotment, i.e. the
// power a PSE must hold back for a Class 3 device - as if it were the camera own draw.
// computePoe() in engine/simulator.js bills interface.poeIn straight against the switch budget,
// so every port this camera takes was over-reserved by 6.35 W.
//
// What Dahua prints, read 2026-12-07 from the model own datasheet (Rev 001.001, HTTP 200):
//
//   Power    Basic power consumption: 2.1W (12V DC), 2.5W (POE)
//            Max power consumption (H.265, Max resolution, Max stream, WDR, IR full intensity,
//            IVS): 5.7W (12V DC), 6.6W (POE)
//   Network  RJ-45 (10/100 Base-T)
//
// The product page prints the same ceiling as "< 6.6W". The 2.5 W basic row is idle-with-IR-off
// and the max row already includes IR at full intensity, WDR and IVS, so 6.6 W is the figure a
// switch has to fund. The 12.95 W the sheet carried was not a Dahua number at all.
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

const MODEL = 'IPC-HDW2431T-AS-S2';
const WATTS = 6.6;
const CEILING = 12.95;
const BASIC = 2.5;
const ROW = 'Max power consumption (H.265, Max resolution, Max stream, WDR, IR full intensity, IVS): 5.7W (12V DC), 6.6W (POE)';
const DATASHEET = 'https://www.dahuasecurity.com/asset/upload/uploads/soft/20220329/DH-IPC-HDW2431T-AS-S2_Datasheet_20220329.pdf';

console.log('');
console.log('The camera is catalogued with the port and the draw Dahua prints:');
const cam = spec(MODEL);
ok(!!cam, MODEL + ' is present');
if (cam) {
  ok(cam.category === 'camera', 'it is a camera (' + cam.category + ')');
  const copper = cam.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
  ok(copper[0] && copper[0].speed === '100M',
    'at 100M, the printed RJ-45 (10/100 Base-T) port (' + (copper[0] || {}).speed + ')');
  ok(cam.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and no socket sources power: the datasheet prints no PoE-out row');
  ok(cam.capabilities.indexOf('poe-pd') !== -1, 'poe-pd is declared (' + cam.capabilities.join(',') + ')');
}

console.log('');
console.log('The inlet states the printed 6.6 W PoE maximum, not the class allotment:');
if (cam) {
  const eth = cam.interfaces.filter(function (i) { return i.type === 'ethernet'; })[0] || {};
  ok(eth.poeIn === WATTS, 'poeIn is 6.6 (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(eth.poeIn !== CEILING, 'and not the 12.95 W Class 3 allotment');
  ok(eth.poeIn > BASIC, 'above the 2.5 W basic row, which is idle with IR off and not a ceiling (' +
    eth.poeIn + ')');
  ok(String(cam.notes).indexOf(ROW) !== -1, 'the notes quote the printed max-power row');
  ok(String(cam.notes).indexOf('Basic power consumption: 2.1W (12V DC), 2.5W (POE)') !== -1,
    'and the basic row it was read beside');
  ok(String(cam.notes).indexOf(DATASHEET) !== -1, 'the notes cite the datasheet URL');
  ok(String(cam.description).indexOf('6.6 W max over PoE') !== -1,
    'the description names the draw (' + cam.description.slice(-40) + ')');
  ok(String(cam.description).indexOf('12.95') === -1, 'and states no class ceiling');
}

console.log('');
console.log('The engine derives the printed draw on the port:');
if (cam) {
  const dev = new Topology().addDevice(cam);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === 1 && hw[0].poeIn === WATTS,
    'one drawing copper port at 6.6 W (' + hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === CEILING; }).length === 0,
    'and no port carries the inherited 12.95 W figure any more');
}

function labWith(pseSpec, cams) {
  const t = new Topology();
  const pse = t.addDevice(pseSpec, 'PSE1');
  const outlets = [...pse.interfaces.values()].filter(function (i) { return i.hardware.poeOut; })
    .map(function (i) { return i.name; });
  cams.forEach(function (s, idx) {
    const c = t.addDevice(s, 'C' + idx);
    t.connect(c.id, 'eth0', pse.id, outlets[idx]);
  });
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'PSE1'; })[0];
}
function atCeiling(n) {
  return new Array(n).fill(MODEL).map(function (m, i) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-CEILING' + i;
    s.interfaces[0].poeIn = CEILING;
    return s;
  });
}
function powered(row) { return row ? row.ports.filter(function (p) { return p.powered; }).length : -1; }

console.log('');
console.log('Six cameras fit a 42 W eight-port switch; at the old ceiling three are refused:');
const USW16 = spec('USW-16-POE');
ok(!!USW16, 'USW-16-POE is in the catalogue');
if (USW16 && cam) {
  const now = labWith(USW16, new Array(6).fill(MODEL).map(spec));
  ok(now && now.budget === 42, 'the switch budgets 42 W (' + (now && now.budget) + ')');
  ok(now && now.ports.length === 6, 'six cameras are wired (' + (now && now.ports.length) + ')');
  ok(now && Math.abs(now.used - 39.6) < 0.001, 'the six printed draws total 39.6 W (' + (now && now.used) + ')');
  ok(now && powered(now) === 6, 'all six are powered (' + powered(now) + '/6)');

  const before = labWith(USW16, atCeiling(6));
  ok(before && powered(before) === 3, 'at the old ceiling only three fit (' + powered(before) + '/6)');
  ok(before && Math.abs(before.used - 38.85) < 0.001,
    'the three spend 38.85 W (' + (before && before.used) + ')');
  const denied = before && before.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && /budget exhausted/.test(String(denied.reason)),
    'the fourth is refused on budget (' + (denied && denied.reason) + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
