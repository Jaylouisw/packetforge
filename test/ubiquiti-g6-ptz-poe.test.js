'use strict';
// The G6 PTZ asked a PSE for 12.95 W, a figure Ubiquiti never printed.
//
// derivePortHardware() fills a silent poeIn from isPoePd(), which matches this box on capability
// poe-pd and on category camera, and that fallback is the 802.3af class-0 default. Ubiquiti's tech
// specs page prints a much larger draw for the PTZ:
//
//   https://techspecs.ui.com/unifi/cameras-nvrs/uvc-g6-ptz (read 2026-12-07)
//     "Max. Power Consumption 24.5W"
//     "Supported Voltage Range 42.5-57V DC"
//     "Power Method PoE+"
//     "10/100 MbE RJ45 port"
//
// 24.5 W is above the 802.3af ceiling (15.4 W at the PSE, 12.95 W at the PD) and inside 802.3at's
// 25.5 W, so the old figure did two wrong things at once: it under-billed the camera by 11.55 W,
// and it made the PTZ look feedable from an af socket - a lab cabling it to one would see the port
// grant 15.4 W and the camera still brown out under pan/tilt and IR load. The uplink speed the
// sheet already carried (100M) is right and stays: the vendor calls it a 10/100 MbE port.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }

const PTZ = spec('UVC-G6-PTZ');
const WAS = 12.95;

console.log('The G6 PTZ is in the catalogue with one copper socket');
ok(!!PTZ, 'UVC-G6-PTZ is present');
const copper = PTZ ? PTZ.interfaces.filter(function (i) { return i.connector === 'rj45'; }) : [];
const eth0 = copper[0];
ok(copper.length === 1, 'one RJ45 socket (' + copper.length + ')');
ok(!!eth0 && eth0.speed === '100M', 'rated 100M, as the vendor prints (' + (eth0 && eth0.speed) + ')');

console.log('\nThe socket draws the watts Ubiquiti prints, not the 802.3af default');
ok(!!eth0 && eth0.poeIn === 24.5, 'eth0 declares poeIn: 24.5 W (' + (eth0 && eth0.poeIn) + ')');
ok(!!eth0 && eth0.poeIn !== WAS, 'it is not the 12.95 W guess anymore');
ok(!!eth0 && eth0.poeOut === undefined, 'and it sources nothing');
['poe-pd', '802.3at'].forEach(function (c) {
  ok(PTZ && PTZ.capabilities.indexOf(c) !== -1, 'capability ' + c + ' is declared');
});

console.log('\nThe engine derives the printed draw for that port');
if (PTZ) {
  const t = new Topology();
  const dev = t.addDevice(PTZ);
  const p = dev.interfaces.get('eth0');
  ok(p && p.hardware.poeIn === 24.5, 'derived poeIn is 24.5 W (' + (p && p.hardware.poeIn) + ')');
  ok(p && p.hardware.poeOut === null, 'and the engine does not invent a PSE on it (' + (p && p.hardware.poeOut) + ')');
  ok(p && p.hardware.poeIn > WAS, 'the old figure under-billed it by ' + (24.5 - WAS) + ' W');
}

console.log('\nAn 802.3af outlet cannot meet it; a PoE+ outlet can');
const UDW = spec('UDW');
const afPort = UDW && UDW.interfaces.filter(function (i) { return i.poeOut === 15.4; })[0];
ok(!!afPort, 'a 15.4 W 802.3af outlet exists in the catalogue to compare against');
ok(!!afPort && afPort.poeOut < 24.5,
  'its 15.4 W is short of the printed 24.5 W (' + (afPort && afPort.poeOut) + ' W)');

if (PTZ && afPort) {
  const t = new Topology();
  const src = t.addDevice(UDW);
  const cam = t.addDevice(PTZ);
  const link = t.connect(cam.id, 'eth0', src.id, afPort.name);
  ok(!!link, 'the two still cable - af and at share the copper medium');
  const sim = new Simulator(t);
  sim.computePoe();
  const row = sim.poe.filter(function (r) { return r.dev === src.id; })[0];
  const pd = row && row.ports.filter(function (x) { return x.pd === cam.id; })[0];
  // An 802.3af socket cannot source 24.5 W, so the port books its own 15.4 W and powers the camera anyway -
  // the Cisco rule for a Class 4 device on a Type 1 port ("The initial allocation for Class 0, Class 3, and
  // Class 4 powered devices is 15.4 W"), with the ask kept beside it. research/poe-port-class-ceiling.md.
  ok(!!pd && pd.draw === 15.4, 'and the port is billed its own 15.4 W ceiling (' + (pd && pd.draw) + ')');
  ok(!!pd && pd.requested === 24.5, 'with the 24.5 W ask recorded beside it (' + (pd && pd.requested) + ')');
  ok(!!pd && pd.powered === true, 'and the camera is still powered, not refused');
}

const PRO = spec('USW-Pro-24-PoE');
ok(!!PRO, 'USW-Pro-24-PoE (32 W PoE+ outlets) is in the catalogue');
if (PTZ && PRO) {
  const t = new Topology();
  const src = t.addDevice(PRO);
  const cam = t.addDevice(PTZ);
  const outlet = [...src.interfaces.values()].filter(function (p) { return p.hardware.poeOut >= 24.5; })[0];
  ok(!!outlet, 'a PoE+ outlet of at least 24.5 W exists on it');
  if (outlet) {
    t.connect(cam.id, 'eth0', src.id, outlet.name);
    const sim = new Simulator(t);
    sim.computePoe();
    const row = sim.poe.filter(function (r) { return r.dev === src.id; })[0];
    const pd = row && row.ports.filter(function (x) { return x.pd === cam.id; })[0];
    ok(!!pd && pd.powered, 'the PTZ is powered from the PoE+ switch');
    ok(!!pd && pd.draw === 24.5, 'drawing its printed 24.5 W (' + (pd && pd.draw) + ')');
    ok(!!row && row.used === 24.5, 'and one outlet of the budget is spent (' + (row && row.used) + ' W)');
  }
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
