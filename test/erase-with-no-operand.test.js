'use strict';

// A `no` line has two ends, and this console used to misread both. The surplus word after the object was the
// first half (#2262, test/no-surplus-word-erase.test.js). This file is the other half: a line that names
// nothing, and a line whose object is not a name at all.
//
// `no interface` and `no ip nat pool` passed the empty string to their lookup and printed the lookup's failure
// as the answer. Measured on `main` at 30934e7d, a generic L2 switch and a 2811:
//
//   sw1(config)#no interface
//   % Interface not found:                       <- a sentence ending in a space, naming a port whose name is nothing
//
//   r1(config)#ip nat pool P1 1.1.1.1 1.1.1.2 netmask 255.255.255.0
//   r1(config)#no ip nat pool
//   % No NAT pool called "" (configured: P1)    <- quotes where a name goes, then the pools the box does hold,
//                                                  which reads as though one of them had been named
//
// The name is a required argument in both vendor grammars, and it sits outside the brackets - `no interface
// type number.subinterface-number` (Cisco IOS Interface and Hardware Component Command Reference,
// https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/interface/command/ir-cr-book/ir-i1.html) and `no ip nat
// pool name` (Cisco IOS XE NAT commands, m-NAT-commands.html). IOS defines the sentence for exactly this
// shape of line - "You did not enter all of the keywords or values required by this command" - and its own
// chapter prints it for a line that stops early (`clock set 13:32:00`) rather than for a wrong word (Using the
// Cisco IOS Command-Line Interface 17.x,
// https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/syst-mgmt/b-system-management/m_cf-cli-basics.html).
// So the line is refused before anything is looked up, with the sentence this console already speaks for
// `no access-list`, `no vlan` and `no ip dhcp pool`.
//
// `no ospf` was the same pair of faults from the other side. It read no word, so `no ospf flurbish` and
// `no ospf 5` both answered `OSPF disabled` and took the process off the box; and it never looked at the
// process it was erasing, so `no ospf` on a router that never ran OSPF printed that receipt for work that did
// not happen (`config.ospf` was null before and after). The surplus word now gets the no-argument sentence the
// other argument-less erases speak (`no hostname`, `no scion`), and a box with nothing to remove says so, the
// shape `no neighbor` uses on a router that runs no BGP.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Topology, Simulator, CliSession } = require('../engine');
const { loadCatalog } = require('../devices/registry');

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) {
  const s = catalog.find(function (x) { return x.model === model; });
  if (!s) throw new Error('missing device ' + model);
  return s;
}

function lab(model) {
  const t = new Topology();
  const dev = t.addDevice(spec(model), 'd1');
  const sim = new Simulator(t);
  const cli = new CliSession(dev, t, sim);
  const run = function (cmd) {
    const r = cli.run(cmd);
    return (r.output || []).map(String).join('\n');
  };
  run('enable');
  run('configure terminal');
  return { t: t, dev: dev, sim: sim, cli: cli, run: run };
}

test('no interface with no name is incomplete, not a lookup of the empty string', function () {
  const L = lab('generic-switch');
  const out = L.run('no interface');
  assert.match(out, /Incomplete command: no interface <name>/, 'it asks for the operand: ' + out);
  assert.match(out, /nothing was removed/, 'and says nothing moved: ' + out);
  assert.doesNotMatch(out, /Interface not found/, 'the lookup is never reached: ' + out);
  assert.doesNotMatch(out, /:\s*$/, 'the sentence does not end in a space after a colon: ' + JSON.stringify(out));
  assert.match(L.run('show running-config'), /^interface FastEthernet0\/1$/m, 'every port is still there');
  assert.strictEqual(out, '% Incomplete command: no interface <name> (nothing was removed)',
    'the whole answer, in one sentence');
  const before = L.dev.interfaces.size;
  // The early return must not shadow the two branches that sit next to it.
  assert.match(L.run('no interface Fa0/2'), /physical interface and cannot be removed/,
    'a named physical port is still refused as physical, not as incomplete');
  assert.match(L.run('no interface range Fa0/3 - 4'), /is not modelled/,
    'and `no interface range` is still answered by the range refusal');
  assert.strictEqual(L.dev.interfaces.size, before, 'no port was added or removed by any of the three');
});

test('the abbreviation no int is answered the same way as the spelled-out line', function () {
  const L = lab('2811');
  const full = L.run('no interface');
  const abbr = L.run('no int');
  assert.strictEqual(abbr, full, 'the short form gets the same sentence');
  assert.match(abbr, /Incomplete command: no interface <name>/, 'and it is the interface sentence: ' + abbr);
});

test('no ip nat pool with no name is incomplete, and the pools are still configured', function () {
  const L = lab('2811');
  L.run('ip nat pool P1 1.1.1.1 1.1.1.2 netmask 255.255.255.0');
  const out = L.run('no ip nat pool');
  assert.match(out, /Incomplete command: no ip nat pool <name>/, 'it asks for the name: ' + out);
  assert.match(out, /nothing was removed/, 'and says nothing moved: ' + out);
  assert.doesNotMatch(out, /No NAT pool called/, 'no lookup is printed as the answer: ' + out);
  assert.doesNotMatch(out, /""/, 'no pair of quotes stands where a name goes: ' + out);
  assert.ok(L.dev.config.nat && L.dev.config.nat.pools && L.dev.config.nat.pools.P1, 'P1 is still held');
  assert.match(L.run('show running-config'), /^ip nat pool P1 1\.1\.1\.1 1\.1\.1\.2 netmask 255\.255\.255\.0$/m,
    'and still a line of the running-config');
});

test('the lines that do name something still work', function () {
  const L = lab('2811');
  L.run('interface Fa0/0.10');
  L.run('encapsulation dot1Q 10');
  L.run('exit');
  assert.strictEqual(L.run('no interface Fa0/0.10'), 'Subinterface Fa0/0.10 removed', 'a subinterface is removed by name');
  L.run('ip nat pool P1 1.1.1.1 1.1.1.2 netmask 255.255.255.0');
  assert.strictEqual(L.run('no ip nat pool P1'), 'NAT pool "P1" removed', 'a pool is removed by name');
  L.run('ospf router-id 1.1.1.1');
  assert.strictEqual(L.run('no ospf'), 'OSPF disabled', 'and the process is removed by the bare line');
});

test('no ospf with a word after it refuses, and the process keeps running', function () {
  const L = lab('2811');
  assert.strictEqual(L.run('ospf router-id 1.1.1.1'), 'OSPF enabled, router-id 1.1.1.1 area 0');
  const out = L.run('no ospf flurbish');
  assert.match(out, /`no ospf` takes no argument/, 'it says the line takes none: ' + out);
  assert.ok(out.indexOf('"flurbish"') !== -1, 'and quotes the word that was not used: ' + out);
  assert.match(out, /process is unchanged/, 'and says the process still holds: ' + out);
  assert.ok(L.dev.config.ospf, 'config.ospf is still set');
  assert.strictEqual(L.dev.config.ospf.routerId, '1.1.1.1', 'with its router-id');
  assert.match(L.run('show ip ospf'), /Routing Process with ID 1\.1\.1\.1/, 'and the process still answers show ip ospf');
});

test('a process id after no ospf is a surplus word, not a selector', function () {
  const L = lab('2811');
  L.run('ospf router-id 1.1.1.1');
  const out = L.run('no ospf 5');
  assert.match(out, /takes no argument/, 'a word is refused whether or not it looks like a number: ' + out);
  assert.ok(out.indexOf('"5"') !== -1, 'and the number is quoted back: ' + out);
  assert.ok(L.dev.config.ospf, 'the process was not taken off the box');
  // Read before the erase, so a box that never ran OSPF answers the same way rather than inventing a receipt.
  const fresh = lab('2811');
  assert.match(fresh.run('no ospf 5'), /takes no argument/, 'the sentence does not depend on a process existing');
  assert.ok(!fresh.dev.config.ospf, 'and nothing is created by asking');
});

test('no ospf on a box that runs none says so instead of printing a receipt', function () {
  const L = lab('2811');
  assert.strictEqual(L.dev.config.ospf, null, 'the 2811 starts with no process');
  const out = L.run('no ospf');
  assert.match(out, /OSPF is not enabled/, 'the answer is that there is nothing to remove: ' + out);
  assert.match(out, /no process to remove/, 'in those words: ' + out);
  assert.doesNotMatch(out, /OSPF disabled/, 'and not the receipt for a removal that did not happen: ' + out);
  assert.strictEqual(L.dev.config.ospf, null, 'config.ospf is still null');
  // The first `no ospf` on a configured box is the only one that is a receipt.
  L.run('ospf router-id 1.1.1.1');
  assert.strictEqual(L.run('no ospf'), 'OSPF disabled');
  assert.match(L.run('no ospf'), /OSPF is not enabled/, 'the second one is answered as the empty box it now is');
  assert.doesNotMatch(L.run('show ip ospf'), /Routing Process/, 'and show ip ospf agrees');
});
