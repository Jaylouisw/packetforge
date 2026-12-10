'use strict';

// A `no` line is the only undo a technician has, so the words on it have to mean something. Every erase
// branch in this console reads the operand it needs and, until this file, dropped whatever followed: the
// object named before the extra word was erased, and the receipt looked exactly like the one the right line
// prints. Measured on `main` at 2c61881d, a generic L2 switch and a 2811:
//
//   sw1(config)#vlan 30 lab
//   VLAN 30 created (name: lab)
//   sw1(config)#no vlan 30 flurbish
//   VLAN 30 removed                       <- the word was never read, and the VLAN is gone
//
//   r1(config)#access-list 101 permit ip any any      (and `ip access-group 101 in` on Fa0/0)
//   r1(config)#no access-list 101 flurbish
//   Access list 101 removed               <- the list bound to a port went with it
//
//   r1(config)#hostname sw9
//   r1(config)#no hostname flurbish
//   Hostname cleared (device is now Cisco 2811 ...)
//
//   r1(config)#ip dhcp pool LAN / network 10.1.0.0 255.255.0.0 / exit
//   r1(config)#no ip dhcp pool LAN flurbish
//   DHCP pool LAN removed
//
//   r1(config)#dns zone example.com
//   r1(config)#no dns zone example.com flurbish
//   DNS zone example.com removed
//
//   r1(config)#scion 1-ff00:0:110
//   r1(config)#no scion flurbish
//   SCION membership removed
//
// A box refuses the line at the caret and changes nothing: IOS parses the whole line before it executes any
// of it, which is why `Name VLAN 10` in a VLAN sub-mode prints "% Invalid input detected at '^' marker."
// under the second word (research/vlan-name-space.md). These are the same words this console already prints
// for the `no` forms that do read their whole argument - `no ip default-gateway 10.0.0.254 flurbish` answers
// "takes one address and nothing after it: the word \"flurbish\" was not used, and the default gateway is
// still 10.0.0.254" - and the set forms of `vlan` and `ip dhcp pool` refuse a surplus word too (`ip dhcp
// pool P1 flurbish`, #2032; `vlan 30 20`, #2260). The erase forms were the half that still acted.
//
// `no access-list` with no operand at all is the same hole from the other side: it answered "Access list
// undefined removed" - a JavaScript value printed as an object's name, for a list that does not exist, with
// a receipt for work it did not do.
//
// Two branches were left behind by that fix (#2285). `no ip route` kept the one next hop and the one distance it
// could use and skipped the rest, so `no ip route 10.0.0.0 255.0.0.0 192.168.1.1 flurbish` removed the route; and
// `no ip nat pool P1 flurbish` removed the pool a rule can still draw from. Both forms take a fixed number of slots
// (`docs/CLI.md`, the config-mode table and the NAT list), so the words past them are the same parse error.
//
// What is pinned here is the refusal sentence, the object surviving it, and the correct line still working.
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

// The sentence every one of these refuses in: how much the line takes, the words on it that were not read,
// and the fact that the object is still there. `word` is the surplus token as typed.
function refusesSurplus(out, word, unchanged) {
  // Two shapes, both already spoken by this console: a command with an operand says how many words it takes
  // and that nothing follows them; one that takes no operand says so (`no hostname`, `no scion`).
  assert.match(out, /takes .* and nothing after it|takes no argument/,
    'the sentence says how much the line takes: ' + out);
  assert.ok(out.indexOf('"' + word + '"') !== -1, 'and quotes the word that was not used: ' + out);
  assert.ok(out.indexOf('was not used') !== -1, 'and says it was not used: ' + out);
  assert.ok(out.indexOf(unchanged) !== -1, 'and what still holds: ' + out);
}

test('no vlan <id> with a word after it refuses, and the VLAN survives with its name', function () {
  const L = lab('generic-switch');
  L.run('vlan 30 lab');
  const out = L.run('no vlan 30 flurbish');
  refusesSurplus(out, 'flurbish', 'VLAN 30 was not removed');
  assert.ok(L.dev.config.vlans[30], 'VLAN 30 is still in the database');
  assert.strictEqual(L.dev.config.vlans[30].name, 'lab', 'and still called lab');
  const table = L.run('show vlan brief');
  assert.match(table, /^30\s+lab\s+active/m, 'and is still a row of `show vlan brief`: ' + table);
  assert.match(L.run('show running-config'), /^vlan 30 lab$/m, 'and still a line of the running-config');
  // The surplus word is read before the lookup, the way a parser reads a whole line before running it.
  assert.match(L.run('no vlan 77 flurbish'), /takes .* and nothing after it/,
    'a VLAN that does not exist is answered with the same parser reading');
});

test('no vlan <id> with nothing after it still removes the VLAN', function () {
  const L = lab('generic-switch');
  L.run('vlan 30 lab');
  assert.strictEqual(L.run('no vlan 30'), 'VLAN 30 removed');
  assert.ok(!L.dev.config.vlans[30], 'the VLAN is gone');
});

test('no access-list <n> with a word after it refuses, and the list keeps its entries and its binding', function () {
  const L = lab('2811');
  L.run('access-list 101 permit ip any any');
  L.run('access-list 101 deny tcp any any eq 23');
  L.run('interface Fa0/0');
  L.run('ip access-group 101 in');
  L.run('exit');
  const out = L.run('no access-list 101 flurbish');
  refusesSurplus(out, 'flurbish', 'access list 101 was not removed');
  // The sentence is read before the lookup, so it must not assert the list exists: a number nobody ever
  // wrote gets the same refusal, and asking for one does not create it.
  const missing = L.run('no access-list 199 flurbish');
  assert.match(missing, /access list 199 was not removed/,
    'a list that was never written is answered by the same sentence about the line: ' + missing);
  assert.doesNotMatch(L.run('show access-lists'), /access list 199/, 'and nothing is invented for it');
  const table = L.run('show access-lists');
  assert.match(table, /Extended IP access list 101/, 'the list is still printed: ' + table);
  assert.match(table, /permit ip any any/, 'with its permit entry: ' + table);
  assert.match(table, /deny tcp any any eq telnet/, 'and its second, spelled the way the table spells it: ' + table);
  const applied = L.run('show running-config');
  assert.match(applied, /^ ip access-group 101 in$/m, 'and Fa0/0 still has it applied: ' + applied);
});

test('no access-list <n> with nothing after it still removes the list and its binding', function () {
  const L = lab('2811');
  L.run('access-list 101 permit ip any any');
  L.run('interface Fa0/0');
  L.run('ip access-group 101 in');
  L.run('exit');
  assert.strictEqual(L.run('no access-list 101'), 'Access list 101 removed');
  assert.match(L.run('show access-lists'), /No access lists configured/);
  assert.doesNotMatch(L.run('show running-config'), /access-group 101/, 'the binding went with it');
});

test('no access-list with no operand at all is incomplete, not an erase of "undefined"', function () {
  const L = lab('2811');
  L.run('access-list 101 permit ip any any');
  const out = L.run('no access-list');
  assert.doesNotMatch(out, /undefined/, 'nothing prints a JavaScript value as an object name: ' + out);
  assert.match(out, /Incomplete command: no access-list <number>/, 'it asks for the operand: ' + out);
  assert.match(L.run('show access-lists'), /Extended IP access list 101/, 'and the list is untouched');
});

test('no hostname with a word after it refuses, and the hostname survives', function () {
  const L = lab('2811');
  L.run('hostname sw9');
  const out = L.run('no hostname flurbish');
  refusesSurplus(out, 'flurbish', 'the hostname is still "sw9"');
  assert.strictEqual(L.dev.config.hostname, 'sw9', 'the config still holds sw9');
  assert.match(L.run('show running-config'), /^hostname sw9$/m, 'and prints it');
});

test('no hostname with nothing after it still clears the name', function () {
  const L = lab('2811');
  L.run('hostname sw9');
  assert.match(L.run('no hostname'), /Hostname cleared/);
  assert.strictEqual(L.dev.config.hostname, null);
});

test('no ip dhcp pool <name> with a word after it refuses, and the pool survives', function () {
  const L = lab('2811');
  L.run('ip dhcp pool LAN');
  L.run('network 10.1.0.0 255.255.0.0');
  L.run('exit');
  const out = L.run('no ip dhcp pool LAN flurbish');
  refusesSurplus(out, 'flurbish', 'pool LAN was not removed');
  assert.match(L.run('show running-config'), /^ip dhcp pool LAN$/m, 'the pool is still configured');
  const pools = L.dev.config.dhcpPools || [];
  assert.ok(pools.some(function (p) { return p.name === 'LAN'; }), 'and still in the pool list');
});

test('no ip dhcp pool <name> with nothing after it still removes the pool', function () {
  const L = lab('2811');
  L.run('ip dhcp pool LAN');
  L.run('network 10.1.0.0 255.255.0.0');
  L.run('exit');
  assert.strictEqual(L.run('no ip dhcp pool LAN'), 'DHCP pool LAN removed');
  assert.doesNotMatch(L.run('show running-config'), /^ip dhcp pool LAN$/m);
});

test('no dns zone <name> with a word after it refuses, and the zone survives', function () {
  const L = lab('2811');
  L.run('dns zone example.com');
  const out = L.run('no dns zone example.com flurbish');
  refusesSurplus(out, 'flurbish', 'zone example.com was not removed');
  const zones = L.dev.config.dnsZones || [];
  assert.ok(zones.some(function (z) { return z.name === 'example.com'; }), 'the zone is still held');
  assert.match(L.run('show running-config'), /^dns zone example\.com$/m, 'and still printed');
});

test('no dns zone <name> with nothing after it still removes the zone', function () {
  const L = lab('2811');
  L.run('dns zone example.com');
  assert.match(L.run('no dns zone example.com'), /DNS zone example\.com removed/);
  assert.doesNotMatch(L.run('show running-config'), /^dns zone example\.com$/m);
});

test('no scion with a word after it refuses, and the membership survives', function () {
  const L = lab('2811');
  L.run('scion 1-ff00:0:110');
  const out = L.run('no scion flurbish');
  refusesSurplus(out, 'flurbish', 'membership is unchanged');
  assert.strictEqual(L.dev.config.scionAs, '1-ff00:0:110', 'the AS is still the device here');
  assert.match(L.run('show running-config'), /^scion 1-ff00:0:110$/m);
});

test('the help key keeps its own refusal, which names the form and not the erase', function () {
  const L = lab('generic-switch');
  L.run('vlan 30 lab');
  for (const line of ['no vlan 30 ?', 'no hostname ?', 'no access-list 101 ?']) {
    const out = L.run(line);
    assert.match(out, /is the help key, not a value/, 'a help key is still the help key: ' + line + ' -> ' + out);
    assert.doesNotMatch(out, /and nothing after it/, 'and is not answered as a surplus word: ' + out);
  }
  assert.ok(L.dev.config.vlans[30], 'nothing was removed by any of the three');
});

// #2262 read six branches and missed two. `no ip route` walked the words after the mask, kept the one next hop and
// the one distance it could use, and skipped everything else - then filtered the table, so
// `no ip route 10.0.0.0 255.0.0.0 192.168.1.1 flurbish` removed the route and said `Route removed`. `no ip nat pool`
// read the name and dropped the rest, so `no ip nat pool P1 flurbish` removed a pool a rule can still draw from.
// `docs/CLI.md` spells both forms with no trailing slot, and the NAT pool is five words that end with the mask.
test('no ip route with a word after the next hop refuses, and the route survives', function () {
  const L = lab('2811');
  L.run('ip route 10.0.0.0 255.0.0.0 192.168.1.1');
  const out = L.run('no ip route 10.0.0.0 255.0.0.0 192.168.1.1 flurbish');
  refusesSurplus(out, 'flurbish', 'no route was removed');
  const held = L.dev.config.routes.filter(function (r) { return r.dest === '10.0.0.0' && r.mask === '255.0.0.0'; });
  assert.strictEqual(held.length, 1, 'the route is still in the table');
  assert.strictEqual(held[0].gw, '192.168.1.1', 'with its next hop');
  assert.match(L.run('show running-config'), /^ip route 10\.0\.0\.0 255\.0\.0\.0 192\.168\.1\.1$/m,
    'and is still a line of the running-config');
  assert.match(L.run('show ip route static'), /10\.0\.0\.0\/8/, 'and a row of the static table');
  // The word is read before the table is filtered, so a prefix nobody configured is answered about the line.
  assert.match(L.run('no ip route 10.44.0.0 255.255.0.0 192.168.1.1 flurbish'),
    /takes .* and nothing after it/, 'a prefix with no route behind it gets the same parser reading');
  assert.strictEqual(L.run('no ip route 10.0.0.0 255.0.0.0 192.168.1.1'), 'Route removed',
    'and the correct line still removes it');
});

test('no ip route refuses a surplus word in the fully specified order and with a distance', function () {
  const L = lab('2811');
  L.run('ip route 10.9.0.0 255.255.0.0 Fa0/0 10.0.0.254 200');
  const out = L.run('no ip route 10.9.0.0 255.255.0.0 Fa0/0 10.0.0.254 200 flurbish');
  refusesSurplus(out, 'flurbish', 'no route was removed');
  const held = L.dev.config.routes.filter(function (r) { return r.dest === '10.9.0.0'; });
  assert.strictEqual(held.length, 1, 'the fully specified route is still in the table');
  assert.strictEqual(held[0].iface, 'Fa0/0', 'with its port, in the spelling that was typed');
  assert.strictEqual(Number(held[0].distance), 200, 'and its distance');
  assert.match(L.run('show running-config'), /^ip route 10\.9\.0\.0 255\.255\.0\.0 10\.0\.0\.254 Fa0\/0 200$/m,
    'and is still printed in the order the parser takes back');
  // Two next hops on one line is the same fault: the second has no slot, so nothing moves.
  assert.match(L.run('no ip route 10.9.0.0 255.255.0.0 10.0.0.254 10.0.0.253'),
    /takes .* and nothing after it/, 'a second next hop is surplus too');
  assert.strictEqual(L.run('no ip route 10.9.0.0 255.255.0.0 Fa0/0 10.0.0.254 200'), 'Route removed',
    'and the correct line still removes it');
});

test('no ip nat pool <name> with a word after it refuses, and the pool survives', function () {
  const L = lab('2811');
  L.run('ip nat pool P1 10.0.0.1 10.0.0.10 netmask 255.255.255.0');
  const out = L.run('no ip nat pool P1 flurbish');
  refusesSurplus(out, 'flurbish', 'pool P1 was not removed');
  assert.match(L.run('show running-config'), /^ip nat pool P1 10\.0\.0\.1 10\.0\.0\.10 netmask 255\.255\.255\.0$/m,
    'the pool is still configured');
  // Read before the lookup: a pool nobody created is an answer about the line, not a list of the pools that exist.
  const missing = L.run('no ip nat pool P9 flurbish');
  assert.match(missing, /pool P9 was not removed/, 'a pool that does not exist gets the same sentence: ' + missing);
  assert.doesNotMatch(missing, /configured:/, 'and is not answered as a failed lookup');
  assert.strictEqual(L.run('no ip nat pool P1'), 'NAT pool "P1" removed', 'and the correct line still removes it');
});
