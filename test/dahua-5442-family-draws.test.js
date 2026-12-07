"use strict";
// Two Dahua 5442-series cameras that carried poeIn: 12.95 - the 802.3af Type 1 / Class 0
// allotment, i.e. the power a PSE must hold back for a PD - as if it were the camera draw.
// computePoe() in engine/simulator.js bills interface.poeIn straight against the switch budget,
// so every port each camera took was over-reserved.
//
// What Dahua prints, read 2026-12-07 from the model own datasheet (Rev 001.001 (c) 2019, HTTP 200):
//
//   IPC-HDW5442TM-AS  Power Supply  DC12V(+-30%), PoE(802.3af)(Class 0)
//                     Consumption   DC12V:2.1W 6.2W(IR on) / PoE:2.6W 7.2W(IR on)
//                     Ethernet      RJ-45 (10/100Base-T)
//
//   IPC-HDBW5442E-ZE  Power Supply  DC 12V (+-30%), AC 24V (+-30%), PoE (802.3af) (Class 0)
//                     Consumption   <12.4W on the 2019-10 revision, which the earlier 2019-05
//                                   revision splits: DC12V 4.9/12.4, AC24V 5.1/11.9, PoE 5.2/11.6
//                     Ethernet      RJ-45 (10/100Base-T)
//
// Neither 12.95 W was a Dahua number: for the eyeball it was 5.75 W of phantom demand per port,
// for the dome 1.35 W. The basic rows (2.6 and 5.2 W) are idle with IR off and are not ceilings.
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
const EYEBALL = 'IPC-HDW5442TM-AS';
const DOME = 'IPC-HDBW5442E-ZE';
const EYEBALL_DS = 'https://www.dahuasecurity.com/asset/upload/uploads/soft/20190506/DH-IPC-HDW5442TM-AS.pdf';
const DOME_DS = 'https://www.dahuasecurity.com/asset/upload/uploads/soft/20191107/DH-IPC-HDBW5442E-ZE_Datasheet_20191015.pdf';
const DOME_DS_SPLIT = 'https://www.dahuasecurity.com/asset/upload/uploads/soft/20190506/DH-IPC-HDBW5442E-ZE.pdf';

const models = [
  { model: EYEBALL, watts: 7.2, basic: 2.6,
    row: "Power Consumption 'DC12V:2.1W 6.2W(IR on)' / 'PoE:2.6W 7.2W(IR on)'",
    ds: EYEBALL_DS },
  { model: DOME, watts: 11.6, basic: 5.2,
    row: "'DC12V:4.9W 12.4W(IR on)', 'AC24V: 5.1W 11.9W(IR on)', 'PoE:5.2W 11.6W(IR on)'",
    ds: DOME_DS }
];

models.forEach(function (m) {
  console.log('');
  console.log(m.model + ' is catalogued with the port and the draw Dahua prints:');
  const cam = spec(m.model);
  ok(!!cam, m.model + ' is present');
  if (!cam) return;
  ok(cam.category === 'camera', 'it is a camera (' + cam.category + ')');
  const copper = cam.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
  ok(copper[0] && copper[0].speed === '100M',
    'at 100M, the printed RJ-45 (10/100Base-T) port (' + (copper[0] || {}).speed + ')');
  ok(cam.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and no socket sources power: the datasheet prints no PoE-out row');
  ok(cam.capabilities.indexOf('poe-pd') !== -1, 'poe-pd is declared (' + cam.capabilities.join(',') + ')');
  ok(cam.capabilities.indexOf('802.3af') !== -1, 'and 802.3af, the standard its power row names');

  console.log('');
  console.log('  the inlet states the printed PoE maximum, not the class allotment:');
  const eth = cam.interfaces.filter(function (i) { return i.type === 'ethernet'; })[0] || {};
  ok(eth.poeIn === m.watts, 'poeIn is ' + m.watts + ' (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(eth.poeIn !== CEILING, 'and not the 12.95 W Type 1 allotment');
  ok(eth.poeIn > m.basic, 'above the basic row, idle with IR off (' + eth.poeIn + ' vs ' + m.basic + ')');
  ok(String(cam.notes).indexOf(m.row) !== -1, 'the notes quote the printed consumption rows');
  ok(String(cam.notes).indexOf(m.ds) !== -1, 'the notes cite the datasheet URL');
  ok(String(cam.description).indexOf(String(m.watts) + ' W') !== -1,
    'the description names the draw (' + cam.description.slice(-60) + ')');
  ok(String(cam.description).indexOf('12.95') === -1, 'and states no class ceiling');

  console.log('');
  console.log('  the engine derives the printed draw on the port:');
  const dev = new Topology().addDevice(cam);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === 1 && hw[0].poeIn === m.watts,
    'one drawing copper port at ' + m.watts + ' W (' + hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === CEILING; }).length === 0,
    'and no port carries the inherited 12.95 W figure any more');
  if (m.model === DOME) {
    ok(String(cam.notes).indexOf(DOME_DS_SPLIT) !== -1,
      'the notes cite the earlier revision that splits the consumption by rail');
  }
});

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
function atCeiling(model, n) {
  return new Array(n).fill(model).map(function (m, i) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-CEILING' + i;
    s.interfaces[0].poeIn = CEILING;
    return s;
  });
}
function powered(row) { return row ? row.ports.filter(function (p) { return p.powered; }).length : -1; }

console.log('');
console.log('Five eyeballs fit a 42 W switch; at the old ceiling three are powered and the fourth is refused:');
const USW16 = spec('USW-16-POE');
const eyeball = spec(EYEBALL);
ok(!!USW16, 'USW-16-POE is in the catalogue');
if (USW16 && eyeball) {
  const now = labWith(USW16, new Array(5).fill(EYEBALL).map(spec));
  ok(now && now.budget === 42, 'the switch budgets 42 W (' + (now && now.budget) + ')');
  ok(now && Math.abs(now.used - 36) < 0.001, 'the five printed draws total 36 W (' + (now && now.used) + ')');
  ok(now && powered(now) === 5, 'all five are powered (' + powered(now) + '/5)');

  const before = labWith(USW16, atCeiling(EYEBALL, 5));
  ok(before && powered(before) === 3, 'at the old ceiling only three fit (' + powered(before) + '/5)');
  ok(before && Math.abs(before.used - 38.85) < 0.001,
    'the three spend 38.85 W (' + (before && before.used) + ')');
  const denied = before && before.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && /budget exhausted/.test(String(denied.reason)),
    'the fourth is refused on budget (' + (denied && denied.reason) + ')');
}

console.log('');
console.log('Four domes fit a 48 W switch; at the old ceiling the fourth is refused with 9.15 W left:');
const USW8 = spec('US-8-60W');
const dome = spec(DOME);
ok(!!USW8, 'US-8-60W is in the catalogue');
if (USW8 && dome) {
  const now = labWith(USW8, new Array(4).fill(DOME).map(spec));
  ok(now && now.budget === 48, 'the switch budgets 48 W (' + (now && now.budget) + ')');
  ok(now && now.ports.length === 4, 'four domes are wired (' + (now && now.ports.length) + ')');
  ok(now && Math.abs(now.used - 46.4) < 0.001, 'the four printed draws total 46.4 W (' + (now && now.used) + ')');
  ok(now && powered(now) === 4, 'all four are powered (' + powered(now) + '/4)');

  const before = labWith(USW8, atCeiling(DOME, 4));
  ok(before && powered(before) === 3, 'at the old ceiling only three fit (' + powered(before) + '/4)');
  const denied = before && before.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && Math.abs(denied.remaining - 9.15) < 0.001,
    'the fourth leaves 9.15 W unspent (' + (denied && denied.remaining) + ')');
  ok(!!denied && /budget exhausted/.test(String(denied.reason)),
    'and is refused on budget (' + (denied && denied.reason) + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
