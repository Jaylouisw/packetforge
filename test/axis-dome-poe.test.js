'use strict';
// Four Axis fixed domes, one inherited mistake: poeIn: 12.95.
//
// 12.95 W is the 802.3af Class 3 PD allotment - the power a PSE must hold back for a Class 3
// device - and computePoe() in engine/simulator.js bills interface.poeIn straight against the
// switch budget. Every one of these sheets carried the allotment as if it were the camera draw,
// over-reserving 2.25 W to 8.75 W per camera: enough to refuse a port on a small 802.3af switch
// that the hardware would happily power.
//
// What Axis prints, read 2026-12-07 from each model own datasheet PDF (all HTTP 200):
//
//   M3086-V   datasheet-axis-m3086-v-dome-camera-en-US-555390.pdf   3,685,253 B
//             Power: PoE IEEE 802.3af/802.3at Type 1 Class 2 - Typical 3.6 W, max 4.2 W
//   P3245-LV  datasheet-axis-p3245-lv-network-camera-en-US-463432.pdf  1,284,811 B
//             Power: PoE IEEE 802.3af/802.3at Type 1 Class 3 - Typical 6.4 W, max 10.7 W
//   P3265-LVE datasheet-axis-p3265-lve-dome-camera-en-US-506683.pdf    5,610,450 B
//             Power: PoE IEEE 802.3af/802.3at Type 1 Class 3 - Typical 4.8 W, max 10.7 W
//   P3275-LVE datasheet-axis-p3275-lve-dome-camera-en-US-555341.pdf    1,257,831 B
//             Power: PoE IEEE 802.3af/802.3at Type 1 Class 3 - Max 10 W, typical (heater off, IR
//             off) 3.4 W
//
// The M3086-V is the sharp one: it is a Class 2 device, whose af allotment is 6.49 W, so 12.95 W
// was not even its own class - it was the Class 3 ceiling borrowed from the bigger domes next to
// it in the catalogue.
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
  { model: 'M3086-V', watts: 4.2, cls: 'Type 1 Class 2', typical: 3.6,
    row: 'Typical 3.6 W, max 4.2 W', url: 'datasheet-axis-m3086-v-dome-camera-en-US-555390.pdf' },
  { model: 'P3245-LV', watts: 10.7, cls: 'Type 1 Class 3', typical: 6.4,
    row: 'Typical 6.4 W, max 10.7 W', url: 'datasheet-axis-p3245%E2%80%93lv-network-camera-en-US-463432.pdf' },
  { model: 'P3265-LVE', watts: 10.7, cls: 'Type 1 Class 3', typical: 4.8,
    row: 'Typical 4.8 W, max 10.7 W', url: 'datasheet-axis-p3265-lve-dome-camera-en-US-506683.pdf' },
  { model: 'P3275-LVE', watts: 10, cls: 'Type 1 Class 3', typical: 3.4,
    row: 'Max 10 W, typical (heater off, IR off) 3.4 W',
    url: 'datasheet-axis-p3275-lve-dome-camera-en-US-555341.pdf' }
];

console.log('All four domes are in the catalogue, one printed 10/100 socket each:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  ok(!!s, c.model + ' is present');
  if (!s) return;
  ok(s.category === 'camera', 'it is a camera (' + s.category + ')');
  const copper = s.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
  ok(copper[0] && copper[0].speed === '100M',
    'at 100M, the printed 10/100 port (' + (copper[0] || {}).speed + ')');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and no socket sources power: none of these datasheets prints a PoE-out row');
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
  ok(eth.poeIn > c.typical, 'above the printed typical ' + c.typical + ' W, which is not a ceiling (' +
    eth.poeIn + ')');
  ok(s.capabilities.indexOf('poe-pd') !== -1, 'poe-pd is declared (' + s.capabilities.join(',') + ')');
  ok(String(s.notes).indexOf(c.row) !== -1, 'the notes quote the printed "' + c.row + '" row');
  ok(String(s.notes).indexOf(c.cls) !== -1, 'and the printed PoE class "' + c.cls + '"');
  ok(String(s.sourceUrl).indexOf(c.url) !== -1, 'sourceUrl is the datasheet it was read from (' + s.sourceUrl + ')');
});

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


function labWith(pseSpec, cams) {
  const t = new Topology();
  const pse = t.addDevice(pseSpec, 'PSE1');
  const outlets = [...pse.interfaces.values()].filter(function (i) { return i.hardware.poeOut; })
    .map(function (i) { return i.name; });
  cams.forEach(function (s, idx) {
    const cam = t.addDevice(s, 'C' + idx);
    t.connect(cam.id, 'eth0', pse.id, outlets[idx]);
  });
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'PSE1'; })[0];
}
function atCeiling(models) {
  return models.map(function (m, i) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-CEILING' + i;
    s.interfaces[0].poeIn = CEILING;
    return s;
  });
}
function powered(row) { return row ? row.ports.filter(function (p) { return p.powered; }).length : -1; }

console.log('');
console.log('Four mixed domes fit a 42 W eight-port switch; at the old ceiling one is refused:');
const USW16 = spec('USW-16-POE');
ok(!!USW16, 'USW-16-POE is in the catalogue');
if (USW16) {
  const MIX = ['M3086-V', 'P3245-LV', 'P3265-LVE', 'P3275-LVE'];
  const now = labWith(USW16, MIX.map(spec));
  ok(now && now.budget === 42, 'the switch budgets 42 W (' + (now && now.budget) + ')');
  ok(now && Math.abs(now.used - 35.6) < 0.001,
    'the four printed draws total 35.6 W (' + (now && now.used) + ')');
  ok(now && powered(now) === 4, 'all four are powered (' + powered(now) + '/4)');

  const before = labWith(USW16, atCeiling(MIX));
  ok(before && before.ports.length === 4, 'the same four sockets are wired at the ceiling');
  ok(before && powered(before) === 3, 'and only three are powered (' + powered(before) + '/4)');
  const denied = before && before.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && /budget exhausted/.test(String(denied.reason)),
    'the fourth is refused on budget (' + (denied && denied.reason) + ')');
}

console.log('');
console.log('Eight P3265-LVE on a 95 W switch: 85.6 W of printed draw, 103.6 W of ceiling:');
const USW24 = spec('USW-24-POE');
ok(!!USW24, 'USW-24-POE is in the catalogue');
if (USW24) {
  const EIGHT = new Array(8).fill('P3265-LVE').map(spec);
  const now = labWith(USW24, EIGHT);
  ok(now && now.budget === 95, 'the switch budgets 95 W (' + (now && now.budget) + ')');
  ok(now && now.ports.length === 8, 'eight cameras are wired (' + (now && now.ports.length) + ')');
  ok(now && powered(now) === 8, 'all eight are powered (' + powered(now) + '/8)');
  ok(now && Math.abs(now.used - 85.6) < 0.001, 'for 85.6 W (' + (now && now.used) + ')');

  const before = labWith(USW24, atCeiling(new Array(8).fill('P3265-LVE')));
  ok(before && powered(before) === 7, 'at the old ceiling only seven fit (' + powered(before) + '/8)');
  ok(before && Math.abs(before.used - 90.65) < 0.001, 'the seven spend 90.65 W (' + (before && before.used) + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
