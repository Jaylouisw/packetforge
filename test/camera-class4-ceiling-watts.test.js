'use strict';
// Round three of the 25.5 W sweep, and the first pass over the camera shelf.
// Rounds one and two (test/ap-class4-ceiling-watts.test.js,
// test/ap-pd-draw-round-two.test.js) took the access points; this one reads the
// two cameras whose inlets still carried the 802.3at class-4 reservation:
//
//   AXIS Q1798-LE datasheet (en-US-378444), Power
//     Power over Ethernet (PoE) IEEE 802.3at Type 2 Class 4
//     Typical 13.3 W, max 24.0 W
//     20-28 V DC, typical 12.9 W, max 23.2 W
//
//   UniFi AI Pro tech specs (techspecs.ui.com), Max. Power Consumption
//     Device: 11W   Device with Enhancer: 22W
//     Supported Voltage Range 37-57V DC / Power Method PoE
//
// Axis was over-billed 1.5 W per camera and the AI Pro 14.5 W. The two that stay
// at 25.5 do so because their vendors print only the class:
//
//   2N IP Style    "PoE+ IEEE 802.3at (Class 4-25.5 W)" - no wattage; the
//                  install manual's 21.6 W is the injector's feed rating for
//                  the unit plus modules, not the intercom's own burn.
//   Cisco 8865     data sheet "IEEE Power over Ethernet class 4 is supported",
//                  and the 8800 admin guide sends the reader back to it.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(v, m) {
  return catalog.filter(function (s) { return s.vendor === v && s.model === m; })[0];
}

const CASES = [
  { vendor: 'axis', model: 'Q1798-LE', watts: 24, speed: '1G', eth: 1,
    host: 'axis.com', printed: 'max 24.0 W' },
  { vendor: 'ubiquiti', model: 'UVC-AI-Pro', watts: 11, speed: '1G', eth: 1,
    host: 'ui.com', printed: 'Device: 11W' }
];

console.log('Two cameras, drawn at the ceiling their own vendor prints:');
CASES.forEach(function (c) {
  const s = spec(c.vendor, c.model);
  ok(!!s, c.vendor + ' ' + c.model + ' is in the catalogue');
  if (!s) return;
  ok(s.category === 'camera', 'it is a camera (' + s.category + ')');
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; });
  ok(eth.length === c.eth, c.eth + ' copper socket (' + eth.length + ')');
  ok(eth[0] && eth[0].poeIn === c.watts,
    c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(eth[0] && eth[0].poeIn) + ')');
  ok(eth[0] && eth[0].speed === c.speed, 'the inlet is the ' + c.speed + ' port');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'nothing in the box sources PoE');
  ok(String(s.sourceUrl).indexOf(c.host) !== -1, 'sourceUrl stays on the vendor site');
  ok(String(s.notes).indexOf(c.printed) !== -1, 'notes quote the printed row');
  ok(String(s.notes).indexOf('class-4') !== -1, 'notes say where the old 25.5 W came from');
  ok(String(s.notes).indexOf('25.5') !== -1, 'notes keep the 25.5 W history');
});

console.log('');
console.log('The two that keep the reservation say so, in the spec file:');
[
  { vendor: '2n', model: 'IP Style', marker: '21.6' },
  { vendor: 'cisco', model: '8865', marker: 'no wattage' }
].forEach(function (c) {
  const s = spec(c.vendor, c.model);
  ok(!!s, c.vendor + ' ' + c.model + ' is in the catalogue');
  if (!s) return;
  const inlets = s.interfaces.filter(function (i) { return typeof i.poeIn === 'number'; });
  ok(inlets.length === 1 && inlets[0].poeIn === 25.5,
    c.model + ' keeps the documented 25.5 W ceiling (' + (inlets[0] && inlets[0].poeIn) + ')');
  ok(String(s.notes).indexOf(c.marker) !== -1, 'notes carry the reason');
});

console.log('');
console.log('The engine derives the printed draw on the hardware port:');
CASES.forEach(function (c) {
  const s = spec(c.vendor, c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = dev.interfaces.get('eth0').hardware;
  ok(hw && hw.poeIn === c.watts,
    c.model + ': eth0 draws ' + c.watts + ' W (' + (hw && hw.poeIn) + ')');
});

function rack(sw, list, overrides) {
  const t = new Topology();
  const pse = t.addDevice(sw, 'SW1');
  const ports = sw.interfaces.filter(function (i) { return i.poeOut; });
  for (let n = 0; n < list.length; n++) {
    const base = spec(list[n][0], list[n][1]);
    if (!base) return null;
    const copy = JSON.parse(JSON.stringify(base));
    copy.interfaces.forEach(function (it) {
      if (typeof it.poeIn === 'number') it.poeIn = overrides ? overrides[n] : it.poeIn;
    });
    const cam = t.addDevice(copy, 'CAM' + (n + 1));
    let inlet = null;
    cam.interfaces.forEach(function (port, name) {
      if (typeof port.poeIn === 'number') inlet = inlet || name;
    });
    t.connect(cam.id, inlet, pse.id, ports[n].name, { force: true });
  }
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'SW1'; })[0];
}
function up(b) { return b ? b.ports.filter(function (p) { return p.powered; }).length : -1; }

console.log('');
console.log('Q1798-LE got cheaper: five on the 120 W USW-Pro-8-PoE, where four fitted');
const SW120 = spec('ubiquiti', 'USW-Pro-8-PoE');
ok(!!SW120, 'the USW-Pro-8-PoE is in the catalogue');
const fiveAxis = [['axis', 'Q1798-LE'], ['axis', 'Q1798-LE'], ['axis', 'Q1798-LE'],
  ['axis', 'Q1798-LE'], ['axis', 'Q1798-LE']];
const nowAxis = rack(SW120, fiveAxis);
ok(nowAxis && nowAxis.budget === 120, 'the budget is 120 W (' + (nowAxis && nowAxis.budget) + ')');
ok(up(nowAxis) === 5, 'all five cameras come up (' + up(nowAxis) + '/5)');
ok(nowAxis && Math.abs(nowAxis.used - 120) < 0.001, 'billing 120 W (' + (nowAxis && nowAxis.used) + ')');
const oldAxis = rack(SW120, fiveAxis, [25.5, 25.5, 25.5, 25.5, 25.5]);
ok(up(oldAxis) === 4, 'at the old 25.5 W the fifth was refused (' + up(oldAxis) + '/5)');

console.log('');
console.log('AI Pro got much cheaper: eight on the 110 W M4250-9G1F-PoE+, where four fitted');
const SW110 = spec('netgear', 'M4250-9G1F-PoE+');
ok(!!SW110, 'the M4250-9G1F-PoE+ is in the catalogue');
const eightAi = [];
for (let i = 0; i < 8; i++) eightAi.push(['ubiquiti', 'UVC-AI-Pro']);
const nowAi = rack(SW110, eightAi);
ok(nowAi && nowAi.budget === 110, 'the budget is 110 W (' + (nowAi && nowAi.budget) + ')');
ok(up(nowAi) === 8, 'all eight AI Pros come up (' + up(nowAi) + '/8)');
ok(nowAi && Math.abs(nowAi.used - 88) < 0.001, 'billing 88 W (' + (nowAi && nowAi.used) + ')');
const oldAi = rack(SW110, eightAi, [25.5, 25.5, 25.5, 25.5, 25.5, 25.5, 25.5, 25.5]);
ok(up(oldAi) === 4, 'at the old 25.5 W only four fitted (' + up(oldAi) + '/8)');
console.log('');
console.log('Mixed shelf: four Q1798-LE plus two AI Pros fit one 120 W switch again');
const mixed = [['axis', 'Q1798-LE'], ['axis', 'Q1798-LE'], ['axis', 'Q1798-LE'],
  ['axis', 'Q1798-LE'], ['ubiquiti', 'UVC-AI-Pro'], ['ubiquiti', 'UVC-AI-Pro']];
const mx = rack(SW120, mixed);
ok(up(mx) === 6, 'six cameras come up (' + up(mx) + '/6)');
ok(mx && Math.abs(mx.used - 118) < 0.001, 'billing 118 W (' + (mx && mx.used) + ')');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
