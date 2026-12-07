'use strict';
// The U6 In-Wall is one PoE inlet and four data-out sockets on its own built-in switch, and its
// draw is the 13.5 W Ubiquiti prints - not the 802.3at class ceiling the sheet had recorded and
// not the 12.95 W class-0 default the engine fills when a socket says nothing.
//
// Ubiquiti's datasheet (read 2026-12-07):
//   https://dl.ui.com/ds/u6-iw_ds.pdf
//     "Networking interface  (1) GbE RJ45 port (Data in)  (4) GbE RJ45 ports (Data out)"
//     "Ethernet  (1) PoE in  (1) PoE out"
//     "Power method  PoE  PoE+ (Required for PoE output)"
//     "Max. power consumption  13.5W (Excluding PoE output)"
//     "Max. PoE wattage per port by PSE  15.4W*  (*Requires a PoE+ switch)"
//     "Voltage range PoE mode  44-57V DC"
// and the tech specs table (https://techspecs.ui.com/unifi/wifi/u6-iw, read 2026-12-07) prints the
// same census with "Max. Power Consumption 13W (Excluding PoE output)" and
// "Built-In Switch (4) GbE ports with (1) PoE output".
//
// Before this pass eth0 carried 25.5 W - the 802.3at PSE ceiling, which no cable can deliver to a
// 13.5 W board as a draw - and eth1-eth4, the four data-out sockets, were silent. `poe-pd` is a
// fact about the box, so derivePortHardware() filled each of the four at the 12.95 W class-0
// default: 51.8 W of demand for an AP that draws 13.5 W on one cable.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  PASS ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }
function copper(sp) {
  return sp.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
}

const IW = spec('U6-IW');
const PRINTED = 13.5;
const CLASS0 = 12.95;
const AT_CEILING = 25.5;

console.log('The U6 In-Wall has one data-in socket and four data-out sockets');
ok(!!IW, 'U6-IW is in the catalogue');
const sockets = IW ? copper(IW) : [];
ok(sockets.length === 5, 'five RJ45 sockets - one in + four out (' + sockets.length + ')');
const inlet = sockets.filter(function (i) { return i.name === 'eth0'; })[0];
const outs = sockets.filter(function (i) { return i.name !== 'eth0'; });
ok(!!inlet, 'eth0 is the data-in socket');
ok(outs.length === 4, 'and four sockets are data-out (' + outs.length + ')');

console.log('\nThe one inlet draws the printed 13.5 W');
ok(!!inlet && inlet.poeIn === PRINTED, 'eth0 declares poeIn: ' + PRINTED + ' W (' + (inlet && inlet.poeIn) + ')');
ok(!!inlet && inlet.poeIn !== AT_CEILING, 'it is not the 25.5 W 802.3at class ceiling anymore');
ok(!!inlet && inlet.poeIn !== CLASS0, 'and not the 12.95 W class-0 default the engine would have filled');
ok(!!inlet && inlet.poeOut === undefined, 'the inlet sources nothing');
ok(PRINTED - CLASS0 > 0, 'the printed draw sits ' + (PRINTED - CLASS0).toFixed(2) + ' W above 802.3af\'s 12.95 W PD ceiling');

console.log('\nEvery data-out socket is cold, not a second inlet');
outs.forEach(function (p) {
  ok(p.poeIn === false, p.name + ' says poeIn: false (' + p.poeIn + ')');
});
const guessed = outs.filter(function (p) { return p.poeIn === undefined; }).length;
ok(guessed === 0, 'no data-out socket is left for the engine to guess (' + guessed + ')');
ok(outs.length * CLASS0 === 51.8, 'the old guess asked ' + (outs.length * CLASS0).toFixed(2) + ' W of four LAN sockets');

console.log('\nThe engine derives the printed draw and no PSE');
if (IW) {
  const t = new Topology();
  const dev = t.addDevice(IW);
  const p0 = dev.interfaces.get('eth0');
  ok(p0 && p0.hardware.poeIn === PRINTED, 'derived poeIn is ' + PRINTED + ' W (' + (p0 && p0.hardware.poeIn) + ')');
  ok(p0 && p0.hardware.poeOut === null, 'and the engine invents no outlet on it (' + (p0 && p0.hardware.poeOut) + ')');
  ['eth1', 'eth2', 'eth3', 'eth4'].forEach(function (name) {
    const q = dev.interfaces.get(name);
    ok(q && !q.hardware.poeIn, name + ' derives no inlet (' + (q && q.hardware.poeIn) + ')');
  });
}

console.log('\nA cable into a data-out socket bills nothing; a cable into eth0 bills 13.5 W');
const PRO = spec('USW-Pro-24-PoE');
const AF = spec('US-8-60W');
ok(!!PRO && !!AF, 'both a PoE+ switch and an 802.3af switch are in the catalogue');

if (IW && PRO) {
  const t = new Topology();
  const src = t.addDevice(PRO);
  const ap = t.addDevice(IW);
  ok(!!t.connect(ap.id, 'eth1', src.id, 'Port 1'), 'LAN 1 cables to a PoE+ port');
  const sim = new Simulator(t);
  sim.computePoe();
  const row = sim.poe.filter(function (r) { return r.dev === src.id; })[0];
  ok(!!row && row.used === 0, 'and the port bills 0 W for a cold socket (' + (row && row.used) + ')');
}

if (IW && AF) {
  const t = new Topology();
  const src = t.addDevice(AF);
  const ap = t.addDevice(IW);
  ok(!!t.connect(ap.id, 'eth0', src.id, 'eth0'), 'the inlet cables to an 802.3af port');
  const sim = new Simulator(t);
  sim.computePoe();
  const row = sim.poe.filter(function (r) { return r.dev === src.id; })[0];
  const pd = row && row.ports.filter(function (x) { return x.pd === ap.id; })[0];
  ok(!!pd && pd.draw === PRINTED, 'and the af port is billed the printed 13.5 W (' + (pd && pd.draw) + ')');
  ok(!!pd && pd.draw > CLASS0, 'which is ' + (PRINTED - CLASS0).toFixed(2) + ' W more than the 12.95 W class-0 figure');
}

console.log('\nThe class claims match the vendor\'s power method');
['poe-pd', '802.3af', '802.3at'].forEach(function (c) {
  ok(IW && IW.capabilities.indexOf(c) !== -1, 'capability ' + c + ' is declared');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
