'use strict';
// The AI shelf: twelve UniFi cameras, twelve printed draws, and until now twelve silent sockets.
//
// Every one of these sheets already printed its wattage in the `description` and every one left
// `poeIn` off its single copper socket. `derivePortHardware()` fills that silence from
// `isPoePd()`, which answers yes for anything filed as `camera`, so the engine billed each of
// them 12.95 W - the 802.3af Class 3 allotment. A class is not a model: the shelf asks for
// 279.51 W and the guess booked 153.45 W, with the PTZ 38.05 W light and the AI 360 4.31 W heavy
// on the same switch.
//
// Ubiquiti tech specs (techspecs.ui.com, read 2026-12-08), "Hardware" block of each page:
//   UVC-AI-360            Max. Power Consumption   8.64W  Power Method PoE    37—57V DC
//   UVC-AI-Dome           Max. Power Consumption   10W    Power Method PoE    42.5–57V DC
//   UVC-AI-DSLR           Max. Power Consumption   17.77W (With lens working)  PoE+  37—57V DC
//   UVC-AI-LPR            Max. Power Consumption   25.5W  Power Method PoE+   42.5–57V DC
//   UVC-AI-MS-2           Max. Power Consumption   25W    Power Method PoE+   42.5–57V DC
//   UVC-AI-MS-4           Max. Power Consumption   34.6W  Power Method PoE++  42.5–57V DC
//   UVC-AI-Pro            Max. Power Consumption   11W (22W with Enhancer)  PoE  37-57V DC
//   UVC-AI-PTZ            Max. Power Consumption   51W    Power Method PoE++  42.5–57V DC
//   UVC-AI-PTZ-Precision  Max. Power Consumption   51W    Power Method PoE++  42.5–57V DC
//   UVC-AI-Theta          Max. Power Consumption   12.5W  Power Method PoE    37—57V DC
//   UVC-AI-Theta-Pro      Max. Power Consumption   12.5W  Power Method PoE    37—57V DC
//   UVC-AI-Turret         Max. Power Consumption   20W    Power Method PoE+   42.5–57V DC
//
// The AI Pro already carried its 11 W and the 25.5 W sweep that produced it
// (test/camera-class4-ceiling-watts.test.js); what it did not carry was the capability pair its
// own prose and notes claimed, so the box that says "A PoE+ 802.3at device" had neither
// `poe-pd` nor `802.3at` on its sheet. Both are here now.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function sheetOf(model) {
  return catalog.filter(function (s) { return s.model === model; })[0];
}
function hwOf(s) {
  return [...new Topology().addDevice(s).interfaces.values()]
    .map(function (i) { return i.hardware; }).filter(Boolean);
}
function billOn(pseModel, psePort, pdModel) {
  const pse = sheetOf(pseModel), pd = sheetOf(pdModel);
  if (!pse || !pd) return null;
  const t = new Topology();
  t.addDevice(pse, 'sw1');
  t.addDevice(pd, 'cam');
  t.connect('cam', 'eth0', 'sw1', psePort);
  const sim = new Simulator(t);
  sim.computePoe();
  return { entry: sim.poe[0], port: sim.poe[0] && sim.poe[0].ports[0] };
}

// model, printed wattage, the method token its page prints, the sheet slug
const SHELF = [
  ['UVC-AI-360', 8.64, '802.3af', 'uvc-ai-360'],
  ['UVC-AI-Dome', 10, '802.3af', 'uvc-ai-dome'],
  ['UVC-AI-DSLR', 17.77, '802.3at', 'uvc-ai-dslr'],
  ['UVC-AI-LPR', 25.5, '802.3at', 'uvc-ai-lpr'],
  ['UVC-AI-MS-2', 25, '802.3at', 'uvc-ai-ms-2'],
  ['UVC-AI-MS-4', 34.6, '802.3bt', 'uvc-ai-ms-4'],
  ['UVC-AI-Pro', 11, '802.3at', 'uvc-ai-pro'],
  ['UVC-AI-PTZ', 51, '802.3bt', 'uvc-ai-ptz'],
  ['UVC-AI-PTZ-Precision', 51, '802.3bt', 'uvc-ai-ptz-precision'],
  ['UVC-AI-Theta', 12.5, '802.3af', 'uvc-ai-theta'],
  ['UVC-AI-Theta-Pro', 12.5, '802.3af', 'uvc-ai-theta-pro'],
  ['UVC-AI-Turret', 20, '802.3at', 'uvc-ai-turret']
];

console.log('The twelve sheets of the AI shelf are in the catalogue');
SHELF.forEach(function (row) {
  const s = sheetOf(row[0]);
  ok(!!s, row[0] + ' loads');
  if (!s) return;
  ok(s.vendor === 'ubiquiti' && s.category === 'camera', row[0] + ': ubiquiti / camera');
  const eth = (s.interfaces || []).filter(function (i) { return i.type === 'ethernet'; });
  ok(eth.length === 1, row[0] + ': one copper socket (' + eth.length + ')');
  ok(eth[0] && eth[0].speed === '1G', row[0] + ': the inlet reads GbE (' + (eth[0] && eth[0].speed) + ')');
  ok((s.interfaces || []).filter(function (i) { return i.poeOut; }).length === 0,
    row[0] + ': nothing in the box sources power');
});

console.log('');
console.log('Every inlet states the draw its own page prints, and none states a class');
SHELF.forEach(function (row) {
  const s = sheetOf(row[0]);
  if (!s) return;
  const eth = (s.interfaces || []).filter(function (i) { return i.type === 'ethernet'; })[0];
  ok(eth.poeIn === row[1], row[0] + ' draws its printed ' + row[1] + ' W (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', row[0] + ': a wattage, not a boolean');
  ok(eth.poeIn !== 12.95, row[0] + ': not the 12.95 W af Class 3 allotment');
});

console.log('');
console.log('What the engine derives - no socket left for isPoePd() to fill');
const familyTotal = SHELF.reduce(function (acc, row) {
  const s = sheetOf(row[0]);
  if (!s) return acc;
  const hw = hwOf(s);
  const drawing = hw.filter(function (h) { return typeof h.poeIn === 'number'; });
  ok(drawing.length === 1, row[0] + ': exactly one drawing port (' + drawing.length + ')');
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
 ': nothing fell back to the 12.95 W guess');
  return acc + drawing.reduce(function (a, h) { return a + h.poeIn; }, 0);
}, 0);
ok(Math.abs(familyTotal - 279.51) < 1e-9,
  'the shelf asks for 279.51 W, not twelve class-3 guesses (153.45) (' + familyTotal + ')');

console.log('');
console.log('Billed by a PoE+ port: 32 W at the port, the printed draw behind it');
SHELF.forEach(function (row) {
  const r = billOn('USW-Pro-24-PoE', 'Port 1', row[0]);
  ok(!!r && !!r.port, row[0] + ': the at reference port is in the catalogue');
  if (!r || !r.port) return;
  if (row[1] <= 32) {
    ok(r.port.draw === row[1], row[0] + ': the port bills ' + row[1] + ' W (' + r.port.draw + ')');
  } else {
    ok(r.port.draw === 32, row[0] + ': capped at the port 32 W (' + r.port.draw + ')');
    ok(r.port.requested === row[1], row[0] + ': while the inlet still asks for ' + row[1] + ' (' + r.port.requested + ')');
  }
  ok(r.port.powered === true, row[0] + ': the port reports powered');
  ok(r.entry.used === r.port.draw, row[0] + ': the 400 W budget is charged the draw (' + r.entry.used + ')');
});

console.log('');
console.log('Billed by a PoE++ port: the two PTZs and the Multi Sensor 4 need one');
[['UVC-AI-PTZ', 51], ['UVC-AI-PTZ-Precision', 51], ['UVC-AI-MS-4', 34.6]].forEach(function (row) {
  const r = billOn('USW-Pro-24-PoE', 'Port 17', row[0]);
  if (!r || !r.port) { ok(false, row[0] + ': the bt reference port is in the catalogue'); return; }
  ok(r.port.draw === row[1], row[0] + ': draws its printed ' + row[1] + ' W on a bt port (' + r.port.draw + ')');
  ok(!r.port.requested, row[0] + ': nothing was capped, so nothing is recorded as capped');
});

console.log('');
console.log('Billed by an 802.3af port: the small ones fit, the Turret is capped at 15.4');
[['UVC-AI-360', 8.64], ['UVC-AI-Dome', 10], ['UVC-AI-Theta', 12.5], ['UVC-AI-Theta-Pro', 12.5]].forEach(function (row) {
  const r = billOn('UDR', 'eth0', row[0]);
  if (!r || !r.port) { ok(false, row[0] + ': the af reference port is in the catalogue'); return; }
  ok(r.port.draw === row[1], row[0] + ': fits the 15.4 W af port at ' + row[1] + ' W (' + r.port.draw + ')');
  ok(r.port.powered === true, row[0] + ': and powers up');
});
const turboAf = billOn('UDR', 'eth0', 'UVC-AI-Turret');
ok(!!turboAf && !!turboAf.port, 'the Turret on the same 15.4 W af port');
if (turboAf && turboAf.port) {
  ok(turboAf.port.draw === 15.4, 'the Turret is held to the port 15.4 W (' + turboAf.port.draw + ')');
  ok(turboAf.port.requested === 20, 'and still asks for its printed 20 (' + turboAf.port.requested + ')');
}

console.log('');
console.log('Six PTZ Precisions round the back of a 400 W PoE++ switch');
(function () {
  const sw = sheetOf('USW-Pro-24-PoE'), ptz = sheetOf('UVC-AI-PTZ-Precision');
  if (!sw || !ptz) { ok(false, 'the bt switch and the PTZ Precision are in the catalogue'); return; }
  const t = new Topology();
  t.addDevice(sw, 'sw1');
  for (let i = 0; i < 6; i++) {
    t.addDevice(ptz, 'cam' + i);
    t.connect('cam' + i, 'eth0', 'sw1', 'Port ' + (17 + i));
  }
  const sim = new Simulator(t);
  sim.computePoe();
  const entry = sim.poe[0];
  ok(entry && entry.ports.length === 6, 'six ports carry a powered device');
  ok(entry && entry.ports.every(function (p) { return p.draw === 51 && p.powered; }),
    'each bills 51 W, not the 12.95 W the silent sockets used to book');
  ok(entry && entry.used === 306, 'the budget reads 306 W of 400 used (' + (entry && entry.used) + ')');
  ok(entry && entry.used !== 77.7, 'and not the 77.7 W six class-3 guesses would have reported');
})();

console.log('');
console.log('The evidence stays attached to the twelve sheets');
SHELF.forEach(function (row) {
  const s = sheetOf(row[0]);
  if (!s) return;
  ok(String(s.sourceUrl) === 'https://techspecs.ui.com/unifi/physical-security/' + row[3],
    row[0] + ': sourceUrl is the Ubiquiti tech specs page');
  const printed = String(row[1]) + 'W';
  ok(String(s.notes).indexOf('Max. Power Consumption') !== -1,
    row[0] + ': the notes quote the consumption row');
  ok(String(s.notes).indexOf(printed) !== -1,
    row[0] + ': and the ' + printed + ' it prints');
  ok(String(s.notes).indexOf('12.95') !== -1, row[0] + ': and record the allotment that stood in for it');
  ok((s.capabilities || []).indexOf('poe-pd') !== -1, row[0] + ': the sheet declares poe-pd');
  ok((s.capabilities || []).indexOf(row[2]) !== -1, row[0] + ': and ' + row[2] + ', the method its page prints');
});

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
