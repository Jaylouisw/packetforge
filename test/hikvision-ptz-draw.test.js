'use strict';
// The Hikvision DS-2DE4A425IW-DE PTZ and the 802.3at Class 4 allotment it carried.
//
// `devices/hikvision/ds-2de4a425iw-de.json` spelled `poeIn: 25.5` - the wattage a Class 4 PSE
// reserves - while the same file's `description` ("draws up to 18 W") and `notes` ("25.5 W at the
// PSE, 18 W actual") already stated the vendor's figure. That is the self-contradicting sheet the
// Hanwha XNV-6081Z and the Yealink T54W were: the draw written down in prose, the allotment left in
// the field the allocator bills, and nothing to stop the two drifting further apart.
//
// What the vendor prints, on both revisions of the datasheet:
//
//   (S6) sheet, General / Power   Power  12 VDC, Max. 18 W; PoE (802.3at)
//                                 Ethernet Interface  1 RJ45 10M/100M self-adaptive Ethernet port
//
//   (B) sheet, General / Power    Power  12 VDC, 3.33 A & PoE (802.3 at), 42.5 to 57 VDC, 0.6 A, class4
//                                 Max.:18 W, including max. 5W for IR
//
// So 18 W is the box with the illuminator at full, and 0.6 A is the class-4 current limit the
// standard sets at 42.5 V (0.6 A x 42.5 V = 25.5 W), not a consumption figure. The inlet now states
// the draw. The class has not gone away: 18 W is still above the 15.4 W an 802.3af PSE reserves, so
// the camera needs an at port - but a port it sits on is billed 18 W, not the whole allotment.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(vendor, model) {
  const s = catalog.filter(function (x) { return x.vendor === vendor && x.model === model; })[0];
  if (!s) throw new Error('missing spec ' + vendor + ' ' + model);
  return s;
}

const PTZ = spec('hikvision', 'DS-2DE4A425IW-DE');
const PSE = spec('hikvision', 'ds-3e0510p-e');   // 8 x 1G PoE+, 110 W budget
const DRAW = 18;
const ALLOTMENT = 25.5;

console.log('');
console.log('The sheet is one socket on one 100M port, and it draws the printed 18 W:');
ok(PTZ.category === 'camera', 'it is a camera (' + PTZ.category + ')');
{
  const eth = PTZ.interfaces.filter(function (i) { return i.type === 'ethernet'; });
  ok(eth.length === 1, 'one copper socket (' + eth.length + ')');
  ok(eth[0] && eth[0].name === 'eth0', 'named eth0 (' + (eth[0] && eth[0].name) + ')');
  ok(eth[0] && eth[0].speed === '100M',
    '100M, the printed "1 RJ45 10M/100M self-adaptive Ethernet port" (' + (eth[0] && eth[0].speed) + ')');
  ok(eth[0] && eth[0].poeIn === DRAW, 'poeIn is ' + DRAW + ' W (' + JSON.stringify(eth[0] && eth[0].poeIn) + ')');
  ok(eth[0] && typeof eth[0].poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(eth[0] && eth[0].poeIn !== ALLOTMENT, 'and no longer the ' + ALLOTMENT + ' W class-4 allotment');
  ok(eth[0] && eth[0].poeIn !== 12.95, 'nor the 12.95 W Class 3 allotment, which it never was');
  ok(PTZ.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and it sources nothing: a PTZ camera is a PD, not a PSE');
}

console.log('');
console.log('The prose and the field now agree, which is the thing that was broken:');
ok(String(PTZ.description).indexOf(DRAW + ' W') !== -1,
  'the description states ' + DRAW + ' W (' + PTZ.description + ')');
ok(String(PTZ.description).indexOf('802.3at') !== -1, 'and still says the camera demands 802.3at');
ok(String(PTZ.notes).indexOf('Max. 18 W; PoE (802.3at)') !== -1,
  'the notes quote the (S6) row "Max. 18 W; PoE (802.3at)"');
ok(String(PTZ.notes).indexOf('including max. 5W for IR') !== -1,
  'and the (B) revision\'s "including max. 5W for IR", which is why 18 W is the whole box');
ok(String(PTZ.notes).indexOf('0.6 A') !== -1,
  'and the 0.6 A class-4 current row, so the next reader can see where 25.5 came from');
ok(String(PTZ.notes).indexOf(String(ALLOTMENT)) !== -1,
  'the notes name the ' + ALLOTMENT + ' W the inlet used to carry, so it is not restored as a correction');
ok(String(PTZ.notes).indexOf('DS-2DE4A425IW-DE_S6.pdf') !== -1 &&
  String(PTZ.notes).indexOf('DS-2DE4A425IW-DE-B.pdf') !== -1,
  'both datasheet revisions are cited by URL');
ok(String(PTZ.sourceUrl).indexOf('https://') === 0,
  'sourceUrl is still the product page (' + PTZ.sourceUrl + ')');
{
  const inProse = /(\d+(?:\.\d+)?)\s*W/.exec(String(PTZ.description));
  ok(!!inProse && Number(inProse[1]) === PTZ.interfaces[0].poeIn,
    'the first wattage the description prints is the inlet\'s (' + (inProse && inProse[1]) + ' W)');
}

console.log('');
console.log('The engine derives that figure onto the port:');
{
  const dev = new Topology().addDevice(PTZ);
  const ports = [...dev.interfaces.values()];
  ok(ports.length === 1, 'one port on the built device (' + ports.length + ')');
  const hw = ports[0] && ports[0].hardware;
  ok(hw && hw.poeIn === DRAW, 'its hardware draws ' + DRAW + ' W (' + (hw && hw.poeIn) + ')');
  ok(hw && hw.poeIn !== ALLOTMENT, 'not the inferred class allotment');
}

console.log('');
console.log('The class still bites: 18 W does not fit an 802.3af port');
ok(DRAW > 15.4, DRAW + ' W is above the 15.4 W an 802.3af PSE reserves at the port');
ok(DRAW < ALLOTMENT, 'and below the 25.5 W a Class 4 port reserves, so the at requirement is real but not the bill');

console.log('');
console.log('Eight PTZs on the Hikvision 8-port 110 W PoE switch: six are funded, two are refused');
function rig(camSpec, label) {
  const t = new Topology();
  const pse = t.addDevice(PSE, 'SW1');
  const cams = [];
  for (let i = 1; i <= 8; i++) {
    const cam = t.addDevice(camSpec, label + i);
    cam.name = label + i;
    t.connect(cam.id, 'eth0', pse.id, 'poe' + i);
    cams.push(cam);
  }
  const sim = new Simulator(t);
  const entry = sim.computePoe().filter(function (p) { return p.dev === 'SW1'; })[0];
  return { t: t, pse: pse, sim: sim, entry: entry, cams: cams };
}
{
  const now = rig(PTZ, 'CAM');
  ok(!!now.entry, 'the switch is allocated (' + !!now.entry + ')');
  ok(now.entry && now.entry.budget === 110, 'it budgets 110 W (' + (now.entry && now.entry.budget) + ')');
  ok(now.entry && now.entry.ports.length === 8, 'all eight ports are in the answer (' +
    (now.entry && now.entry.ports.length) + ')');
  const powered = now.entry.ports.filter(function (p) { return p.powered; });
  const denied = now.entry.ports.filter(function (p) { return !p.powered; });
  ok(powered.length === 6, 'six cameras are powered (' + powered.length + '/8)');
  ok(denied.length === 2, 'and two are not (' + denied.length + ')');
  ok(now.entry.used === 108, 'the switch spends 108 W, six times 18 (' + now.entry.used + ')');
  ok(denied[0] && denied[0].reason === 'PSE budget exhausted: 18 W requested, 2 W left',
    'the first refusal states the draw and what was left (' + (denied[0] && denied[0].reason) + ')');
  ok(denied.every(function (p) { return p.draw === DRAW; }),
    'every port is billed 18 W, powered or refused (' +
      [...new Set(now.entry.ports.map(function (p) { return p.draw; }))].join(',') + ')');
  ok(now.cams.filter(function (c) { return c.poeUnpowered; }).length === 2,
    'the two refused cameras are flagged unpowered (' +
      now.cams.filter(function (c) { return c.poeUnpowered; }).length + ')');

  const old = JSON.parse(JSON.stringify(PTZ));
  old.model = 'DS-2DE4A425IW-DE-CEILING';
  old.interfaces[0].poeIn = ALLOTMENT;
  const before = rig(old, 'OLD');
  const oldPowered = before.entry.ports.filter(function (p) { return p.powered; });
  ok(oldPowered.length === 4, 'billed at the old ' + ALLOTMENT + ' W only four fit (' + oldPowered.length + '/8)');
  ok(before.entry.used === 102, 'and the switch spends 102 W, leaving 8 W unspent on a 110 W budget (' +
    before.entry.used + ')');
  ok(before.entry.ports.filter(function (p) { return !p.powered; })[0].reason ===
    'PSE budget exhausted: 25.5 W requested, 8 W left',
    'the old refusal, for comparison');
  ok(powered.length - oldPowered.length === 2,
    'the printed draw funds two more cameras on the same switch (' + powered.length + ' vs ' + oldPowered.length + ')');
}

console.log('');
console.log('`show power inline` reports the printed draw, port by port:');
{
  const env = rig(PTZ, 'CAM');
  const out = new CliSession(env.pse, env.t, env.sim).run('show power inline').output;
  ok(out[0] === 'Available:110.0(w) Used:108.0(w) Remaining:2.0(w)',
    'the summary line adds up on the printed values (' + out[0] + ')');
  ok(out.some(function (l) { return /^poe1\s+auto\s+on\s+18\.0\s+CAM1$/.test(l); }),
    'a powered port shows 18.0 W and the camera that draws it', JSON.stringify(out.slice(3, 5)));
  ok(out.filter(function (l) { return /\s+18\.0\s+CAM/.test(l); }).length === 6,
    'six rows carry 18.0');
  ok(out.some(function (l) { return /poe7: PSE budget exhausted: 18 W requested, 2 W left/.test(l); }),
    'and the refusal sentence is the timeline\'s, not a second rendering',
    JSON.stringify(out.slice(-3)));
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
