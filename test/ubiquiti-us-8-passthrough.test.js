'use strict';
// The US-8 asked a PSE for 12.95 W on all eight sockets.
//
// derivePortHardware() fills a silent poeIn from isPoePd(), and isPoePd() matches /unifi/ against
// the label "UniFi 8 (Gen1)" - so a switch that is itself PoE-powered was billed 103.6 W of PD
// demand, and its one outlet was a cold socket no camera could negotiate with. Ubiquiti's own
// datasheet names both ends of the box:
//
//   https://dl.ui.com/datasheets/unifi/UniFi_Switch_8_DS.pdf (read 2026-12-07)
//     "The US-8 can be powered by 802.3af/at PoE, 48V passive PoE, or the included power adapter*.
//      48V passive PoE passthrough is supported on port 8."
//     "Port 8 can deliver up to 12W of power when powered by 802.3at PoE+, 48V passive PoE, or the
//      included power adapter*. (If the power source is 802.3af PoE, then the PoE output budget will
//      be less than 12W.)"
//     "PoE In Interface (Port 1)  PoE Mode 1: 802.3af/at (Pins +1, 2; -3, 6)  PoE Mode 2: 48V"
//     "PoE Out Interface (Port 8) PoE Mode 1: 48V ... PoE Mode 2: Passive 48V ... DC Input Mode:
//      DC Passthrough"
//     "Max. Power Consumption 12W (Excluding PoE Output)"
//   and the Quick Start Guide, https://dl.ui.com/qsg/US-8/US-8_EN.html
//     "PoE In (Port 1) - Supports 802.3af/at or 48V Passive PoE to power the switch and can provide
//      48V (2-pair) PoE passthrough to port 8."
//     "PoE Out (Port 8) - 48V (2-pair) PoE output is Off by default. Enabling PoE output ... requires
//      24W input power via PoE In or DC input."
//
// One inlet, one outlet, six cold sockets - and the outlet's watts are the upstream supply's, so the
// file carries poe.passthrough: true and no budgetW, like the In-Wall APs and UDB-Pro.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ✓ ' + msg); }
  else { failed++; console.error('  ✗ ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model, vendor) {
  return catalog.filter(function (s) { return s.model === model && (!vendor || s.vendor === vendor); })[0];
}

const S = spec('US-8', 'ubiquiti');
const WAS = 103.6;   // eight sockets x 12.95 W, the 802.3af default the guess used

console.log('The UniFi 8 is in the catalogue with eight copper sockets');
ok(!!S, 'US-8 is present');
const copper = S ? S.interfaces.filter(function (i) { return (i.connector || 'rj45') === 'rj45'; }) : [];
const byName = {};
copper.forEach(function (i) { byName[i.name] = i; });
ok(copper.length === 8, 'eight RJ45 sockets (' + copper.length + ')');

console.log('');
console.log('Port 1 is the inlet and draws what the box prints');
ok(byName.eth0 && byName.eth0.poeIn === 12,
  'eth0 (Port 1) declares poeIn: 12 W (' + (byName.eth0 && byName.eth0.poeIn) + ')');
ok(byName.eth0 && byName.eth0.poeOut === undefined, 'and it does not source power');

console.log('');
console.log('Ports 2-7 are data only');
ok(['eth1', 'eth2', 'eth3', 'eth4', 'eth5', 'eth6'].every(function (n) {
  return byName[n] && byName[n].poeIn === false;
}), 'eth1-eth6 spell poeIn: false, not a silence the inference refills');
ok(['eth1', 'eth2', 'eth3', 'eth4', 'eth5', 'eth6'].every(function (n) {
  return byName[n] && byName[n].poeOut === undefined;
}), 'and none of them sources power');

console.log('');
console.log('Port 8 is the passthrough outlet, not a second inlet');
ok(byName.eth7 && byName.eth7.poeIn === false, 'eth7 says poeIn: false');
ok(byName.eth7 && byName.eth7.poeOut === 12,
  'eth7 declares the printed 12 W outlet (' + (byName.eth7 && byName.eth7.poeOut) + ')');
ok(byName.eth7 && byName.eth7.poeOutClass === 'passive',
  'classed passive: 48 V 2-pair, not an 802.3af PSE (' + (byName.eth7 && byName.eth7.poeOutClass) + ')');

console.log('');
console.log('The capability claims match both ends');
['poe-pd', 'poe-pse', '802.3af', '802.3at', 'passive-poe'].forEach(function (c) {
  ok(!!S && (S.capabilities || []).indexOf(c) !== -1, c + ' is declared');
});
ok(!!S && S.capabilities.indexOf('802.3bt') === -1, 'but not 802.3bt - the datasheet stops at PoE+');

console.log('');
console.log('No PSE budget: the outlet passes on what arrived upstream');
ok(!!S && !!S.poe && S.poe.passthrough === true, 'poe.passthrough is set');
ok(!!S && !!S.poe && S.poe.budgetW === undefined, 'and no budgetW is claimed');
ok(!!S && !!S.poe && /UniFi_Switch_8_DS\.pdf/.test(String(S.poe.sourceUrl)),
  'the passthrough note cites the datasheet it came from');

console.log('');
console.log('The engine sees one powered device, not eight');
const dev = S ? new Topology().addDevice(S) : null;
const ports = dev ? [...dev.interfaces.values()] : [];
const drawing = ports.filter(function (p) {
  return typeof p.hardware.poeIn === 'number' && p.hardware.poeIn > 0;
});
ok(drawing.length === 1 && drawing[0].name === 'eth0',
  'exactly one port draws power (' + drawing.map(function (p) { return p.name; }).join(',') + ')');
const total = ports.reduce(function (n, p) {
  return n + (typeof p.hardware.poeIn === 'number' ? p.hardware.poeIn : 0);
}, 0);
ok(total === 12, 'the box asks for 12 W, not ' + WAS + ' (' + total + ')');
const sourcing = ports.filter(function (p) { return p.hardware.poeOut; });
ok(sourcing.length === 1 && sourcing[0].name === 'eth7',
  'one PSE port, at eth7 (' + sourcing.map(function (p) { return p.name; }).join(',') + ')');
ok(!!dev && !dev.poeBudget, 'and the device carries no PSE budget of its own (' + (dev && dev.poeBudget) + ')');
ok(ports.every(function (p) {
  return p.hardware.poeIn !== null && p.hardware.poeIn !== undefined;
}), 'every socket states its answer, so no port is left to the guess');

console.log('');
console.log('An 802.3at switch upstream bills the inlet its printed draw');
const uplink = spec('USW-Lite-16-PoE', 'ubiquiti');
ok(!!uplink, 'USW-Lite-16-PoE is in the catalogue as the upstream PSE');
if (uplink && S) {
  const t = new Topology();
  const pse = t.addDevice(uplink, 'sw1');
  const sw = t.addDevice(S, 'sw2');
  const psePort = [...pse.interfaces.values()].filter(function (p) { return p.hardware.poeOut; })[0];
  t.connect(pse.id, psePort.name, sw.id, 'eth0');
  const sim = new Simulator(t);
  sim.computePoe();
  const row = sim.poe.filter(function (p) { return p.dev === pse.id; })[0];
  const pd = row && row.ports.filter(function (p) { return p.pd === sw.id; })[0];
  ok(!!pd && pd.draw === 12, 'charging eth0 12 W (' + (pd && pd.draw) + ')');
  ok(!!pd && pd.powered, 'and the switch is powered');
  const outlet = [...sw.interfaces.values()].filter(function (p) { return p.name === 'eth7'; })[0];
  ok(!!outlet && outlet.hardware.poeOut === 12,
    'while its own outlet is hardware, not a second draw (' + (outlet && outlet.hardware.poeOut) + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
