'use strict';
// poe-port-class-ceiling.test.js -- a 15.4 W socket cannot hand out 21 W.
//
// A PSE port's `poeOut` is the ceiling its own class sets: 15.4 W on 802.3af, 30 W on 802.3at, 60/90 W on
// 802.3bt. `Simulator.computePoe()` billed the powered device's inlet figure and never looked at that ceiling,
// so a 21 W 802.3at access point on an 802.3af socket - a UniFi U7 Pro on a UDM-SE Port 3, both at their
// vendor's printed maxima - was booked 21 W of a port that can only source 15.4 W. The budget arithmetic was
// therefore optimistic by 5.6 W per such port, and `show power inline` printed a Power cell the hardware cannot
// produce.
//
// What a real 802.3af PSE does with a Class 4 (802.3at) device is not refuse it. Cisco states the allocation
// the PSE books for exactly this case:
//
//   "The initial allocation for Class 0, Class 3, and Class 4 powered devices is 15.4 W. When a device starts
//    up and uses CDP or LLDP to send a request for more than 15.4 W, it can be allocated up to the maximum of
//    30 W."
//   -- Interface and Hardware Components Configuration Guide, Cisco IOS XE 17.18.x (Catalyst 9300),
//      https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-18/configuration_guide/int_hw/b_1718_int_and_hw_9300_cg/configuring_poe.html
//
//   "Power budget allocation for a class-4 device is 30W if 2-event classification is enabled on the port,
//    else it is 15.4W."
//   -- Troubleshoot Power over Ethernet on Catalyst 9000 Switches,
//      https://www.cisco.com/c/en/us/support/docs/switches/catalyst-9200-series-switches/215636-troubleshooting-power-over-ethernet-poe.html
//
// So the port powers the device and books its own class maximum; the device is under-provisioned, which is the
// device's problem to survive (LLDP/CDP negotiation, reduced features) and not a refusal by the PSE. This model
// keeps its printed-draw policy inside that ceiling. research/poe-port-class-ceiling.md has the full argument.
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

const PSE = spec('ubiquiti', 'UDM-SE');     // 2 x PoE+ (30 W), 6 x PoE (15.4 W), 180 W budget
const AP = spec('ubiquiti', 'U7-Pro');      // 802.3at, 21 W inlet

console.log('');
console.log('The two sockets, as their own vendor states them:');
{
  const t = new Topology();
  const pse = t.addDevice(PSE, 'GW1');
  const p1 = pse.interfaces.get('Port 1');
  const p3 = pse.interfaces.get('Port 3');
  ok(p1 && p1.poeOut === 30, 'Port 1 is a 30 W PoE+ socket (' + (p1 && p1.poeOut) + ')');
  ok(p3 && p3.poeOut === 15.4, 'Port 3 is a 15.4 W 802.3af socket (' + (p3 && p3.poeOut) + ')');
  ok(pse.poeBudget === 180, 'and the box budgets 180 W (' + pse.poeBudget + ')');
  const ap = t.addDevice(AP, 'AP1');
  const eth = ap.interfaces.get('eth0');
  ok(eth && eth.poeIn === 21, 'the access point draws 21 W (' + (eth && eth.poeIn) + ')');
  ok(eth && eth.poeIn > p3.poeOut, 'which is more than the 802.3af socket can source');
}

function rig(portName) {
  const t = new Topology();
  const pse = t.addDevice(PSE, 'GW1');
  const ap = t.addDevice(AP, 'AP1');
  t.connect(ap.id, 'eth0', pse.id, portName);
  const sim = new Simulator(t);
  const entry = sim.computePoe().filter(function (p) { return p.dev === 'GW1'; })[0];
  return { t: t, pse: pse, ap: ap, sim: sim, entry: entry };
}

console.log('');
console.log('On the 802.3af socket the port is powered and books its own 15.4 W, not 21 W:');
{
  const env = rig('Port 3');
  const port = env.entry && env.entry.ports[0];
  ok(!!port, 'the port is in the allocation table (' + !!port + ')');
  ok(port && port.powered === true, 'and it powers the device: an af PSE does not refuse a Class 4 PD');
  ok(port && port.draw === 15.4, 'booking the socket at its 15.4 W ceiling (' + (port && port.draw) + ')');
  ok(port && port.requested === 21, 'with the 21 W it asked for kept beside it (' + (port && port.requested) + ')');
  ok(env.entry.used === 15.4, 'the box spends 15.4 W of the 180 W budget (' + env.entry.used + ')');
  ok(env.ap.poeUnpowered === false, 'the device is not flagged unpowered');
}

console.log('');
console.log('On the 802.3at socket the same device is billed its printed 21 W:');
{
  const env = rig('Port 1');
  const port = env.entry && env.entry.ports[0];
  ok(port && port.draw === 21, 'the 30 W socket bills 21 W (' + (port && port.draw) + ')');
  ok(port && port.requested === undefined, 'and nothing was capped (' + (port && port.requested) + ')');
  ok(env.entry.used === 21, 'the box spends 21 W (' + env.entry.used + ')');
}

console.log('');
console.log('`show power inline` prints the allocation the socket can actually meet:');
{
  const env = rig('Port 3');
  const out = new CliSession(env.pse, env.t, env.sim).run('show power inline Port 3').output;
  ok(out.some(function (l) { return /^Port 3\s+auto\s+on\s+15\.4\s+UniFi U7 Pro-AP1$/.test(l); }),
    'one row, 15.4 W in the Power cell, the device named', JSON.stringify(out));
  const all = new CliSession(env.pse, env.t, env.sim).run('show power inline').output;
  ok(all[0] === 'Available:180.0(w) Used:15.4(w) Remaining:164.6(w)',
    'the summary line is the capped allocation, and it adds up (' + all[0] + ')');
}

console.log('');
console.log('A socket that declares no wattage has no ceiling to enforce:');
{
  // `poeOut: true` is a statement about hardware ("this socket sources power"), not a wattage. The catalogue
  // must not turn that silence into a 15.4 W cap: a boolean port keeps the printed-draw bill.
  const fixture = {
    vendor: 'test', model: 'FIXTURE-BOOL-PSE', label: 'boolean PSE', category: 'switch',
    capabilities: ['l2-forward', 'poe-pse'],
    poeBudget: 60,
    interfaces: [{ name: 'eth1', type: 'ethernet', connector: 'rj45', speed: '1G', poeOut: true }]
  };
  const pd = {
    vendor: 'test', model: 'FIXTURE-PD-21', label: 'PD', category: 'ap',
    capabilities: ['host'],
    interfaces: [{ name: 'eth0', type: 'ethernet', connector: 'rj45', speed: '1G', poeIn: 21 }]
  };
  const t = new Topology();
  const pse = t.addDevice(fixture, 'SW1');
  const dev = t.addDevice(pd, 'AP1');
  t.connect(dev.id, 'eth0', pse.id, 'eth1');
  const sim = new Simulator(t);
  const entry = sim.computePoe().filter(function (p) { return p.dev === 'SW1'; })[0];
  const port = entry && entry.ports[0];
  ok(port && port.draw === 21, 'a boolean PSE port bills the 21 W draw (' + (port && port.draw) + ')');
  ok(port && port.requested === undefined, 'and records no cap');
}

console.log('');
console.log('An engine-inferred 15.4 W is a default, not a ceiling:');
{
  // The Aruba CX 6000 is a 370 W Class 4 PoE switch whose spec states the budget but no per-port wattage, so
  // `derivePortHardware()` fills 15.4 W and marks it undeclared. Enforcing that guess would turn a Class 4
  // switch into an 802.3af one; a guess is not a hardware limit, so the ceiling does not apply.
  const aruba = spec('aruba', 'CX 6000 24G CL4 PoE 4SFP 370W');
  const t = new Topology();
  const pse = t.addDevice(aruba, 'SW1');
  const ap = t.addDevice(AP, 'AP1');
  const first = [...pse.interfaces.values()].filter(function (i) { return i.poeOut; })[0];
  ok(first && first.poeOut === 15.4, 'the inferred PSE port states 15.4 W (' + (first && first.poeOut) + ')');
  ok(first && first.hardware.poeOutDeclared === false, 'and says it was not declared (' +
    (first && first.hardware.poeOutDeclared) + ')');
  t.connect(ap.id, 'eth0', pse.id, first.name);
  const sim = new Simulator(t);
  const entry = sim.computePoe().filter(function (p) { return p.dev === 'SW1'; })[0];
  ok(entry && entry.used === 21, 'the 21 W AP is billed its printed draw on it (' + (entry && entry.used) + ')');
  ok(entry && entry.ports[0] && entry.ports[0].requested === undefined, 'and nothing was capped');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
