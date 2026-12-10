'use strict';

// The two object doors #2262 left out of its sweep: `no ip route` and `no ip nat pool` read the words they
// needed and dropped the rest, erasing the object with a receipt shaped exactly like the right line's.
// Measured on `main` at `964aff88`, a 2811:
//
//   r1(config)#ip route 10.9.0.0 255.255.0.0 10.1.1.9
//   r1(config)#no ip route 10.9.0.0 255.255.0.0 10.1.1.9 flurbish
//   Route removed                                   <- the word was never read, and the route is gone
//
//   r1(config)#ip nat pool P1 1.1.1.1 1.1.1.2 netmask 255.255.255.0
//   r1(config)#no ip nat pool P1 flurbish
//   NAT pool "P1" removed                           <- same shape, same silence
//
// A box parses the whole line before it runs any of it, so the surplus word is a syntax error and nothing
// moves (research/vlan-name-space.md). The `no` grammars take exactly the slots the positive forms take:
// `no ip route prefix mask {ip-address | interface-type interface-number [ip-address]} [distance]`
// (Cisco IOS IP Routing: Protocol-Independent Command Reference, `ip route`,
// https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/iproute_pi/command/iri-cr-book/iri-cr-a1.html) and
// `no ip nat pool name`, whose tail is the name and nothing else (Cisco IOS XE NAT commands,
// https://www.cisco.com/c/en/us/td/docs/routers/sdwan/command/iosxe/qualified-cli-command-reference-guide/m-NAT-commands.html).
//
// The two doors answer differently because the two tails are different shapes. A pool's tail is a name, so a
// further word is a surplus and gets `_noSurplusLine()`'s sentence - how much the line takes, the word that
// was not used, and what still holds - the one sentence every erase door speaks for that fault (#2262). A
// route's tail is a grammar - one interface, one next hop, one distance, in either order - so it cannot be
// called a count; both doors read it with one function (`_readRouteTail`), and the erase side refuses a word
// in the positive form's own words: `no interface called "flurbish"`, `a route takes one next hop, and
// 10.1.1.9 is already it`, `administrative distance 9999 must be 1-255 (the default is 1)`.
//
// That second point is what makes the erase-side distance slot honest: `no ip route 10.7.0.0 255.255.0.0
// 192.168.1.9 9999` used to answer `% Route not found` for a distance no route can hold; it is now the set
// form's range refusal.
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

// The pool door's sentence: how much the line takes, the word that was not read, and what still holds.
function refusesSurplus(out, word, unchanged) {
  assert.match(out, /takes .* and nothing after it/, 'the sentence says how much the line takes: ' + out);
  assert.ok(out.indexOf('"' + word + '"') !== -1, 'and quotes the word that was not used: ' + out);
  assert.ok(out.indexOf('was not used') !== -1, 'and says it was not used: ' + out);
  assert.ok(out.indexOf(unchanged) !== -1, 'and what still holds: ' + out);
}

test('no ip nat pool <name> with a word after it refuses, and the pool survives', function () {
  const L = lab('2811');
  L.run('ip nat pool P1 1.1.1.1 1.1.1.2 netmask 255.255.255.0');
  const out = L.run('no ip nat pool P1 flurbish');
  refusesSurplus(out, 'flurbish', 'pool P1 was not removed');
  assert.doesNotMatch(out, /NAT pool "P1" removed/, 'the success receipt is not printed: ' + out);
  assert.ok(L.dev.config.nat.pools.P1, 'P1 is still held');
  assert.match(L.run('show running-config'), /^ip nat pool P1 1\.1\.1\.1 1\.1\.1\.2 netmask 255\.255\.255\.0$/m,
    'and still a line of the running-config');
});

test('the surplus word is read before the lookup, so a pool that does not exist is answered the same way', function () {
  const L = lab('2811');
  const missing = L.run('no ip nat pool NOPE flurbish');
  refusesSurplus(missing, 'flurbish', 'pool NOPE was not removed');
  assert.doesNotMatch(missing, /No NAT pool called/, 'no lookup failure is printed as the answer: ' + missing);
  assert.ok(!L.dev.config.nat || !(L.dev.config.nat.pools || {}).NOPE, 'and nothing is created for it');
});

test('no ip nat pool with no name at all is still the incomplete sentence', function () {
  const L = lab('2811');
  L.run('ip nat pool P1 1.1.1.1 1.1.1.2 netmask 255.255.255.0');
  assert.match(L.run('no ip nat pool'), /Incomplete command: no ip nat pool <name>/, 'the #2279 refusal still holds');
  assert.ok(L.dev.config.nat.pools.P1, 'and P1 is untouched');
});

test('no ip nat pool <name> with nothing after it still removes the pool', function () {
  const L = lab('2811');
  L.run('ip nat pool P1 1.1.1.1 1.1.1.2 netmask 255.255.255.0');
  assert.strictEqual(L.run('no ip nat pool P1'), 'NAT pool "P1" removed');
  assert.deepStrictEqual(Object.keys(L.dev.config.nat.pools), [], 'the pool is gone');
});

test('no ip route with a word after the next hop refuses, and the route survives', function () {
  const L = lab('2811');
  L.run('ip route 10.9.0.0 255.255.0.0 10.1.1.9');
  const out = L.run('no ip route 10.9.0.0 255.255.0.0 10.1.1.9 flurbish');
  assert.strictEqual(out, '% 10.9.0.0/16: no interface called "flurbish"',
    'the sentence names the slot the word cannot fill');
  assert.strictEqual(L.dev.config.routes.length, 1, 'the route is still in the table');
  assert.match(L.run('show ip route'), /^S\s+10\.9\.0\.0\/16 \[1\/0\] via 10\.1\.1\.9/m,
    'and still printed by `show ip route`: ' + L.run('show ip route'));
});

test('a word in the gateway slot is a refusal about the word, not a gateway nothing matches', function () {
  const L = lab('2811');
  L.run('ip route 10.9.0.0 255.255.0.0 10.1.1.9');
  const out = L.run('no ip route 10.9.0.0 255.255.0.0 flurbish');
  assert.strictEqual(out, '% 10.9.0.0/16: no interface called "flurbish"',
    'the fifth slot names what it could have been, and the word is not it');
  assert.doesNotMatch(out, /Route not found/, 'the table is never asked about a line it cannot read: ' + out);
  assert.strictEqual(L.dev.config.routes.length, 1, 'the route is untouched');
});

test('a second next hop is refused: the vendor grammar has room for one', function () {
  const L = lab('2811');
  L.run('ip route 10.9.0.0 255.255.0.0 10.1.1.9');
  const out = L.run('no ip route 10.9.0.0 255.255.0.0 10.1.1.9 10.1.1.10');
  assert.strictEqual(out, '% 10.9.0.0/16: a route takes one next hop, and 10.1.1.9 is already it',
    'the second address fills no slot');
  assert.strictEqual(L.dev.config.routes.length, 1, 'and the route with the first next hop is still there');
});

test('a distance no route can hold is refused in the range sentence, not answered as a missing route', function () {
  const L = lab('2811');
  L.run('ip route 10.9.0.0 255.255.0.0 10.1.1.9 200');
  const out = L.run('no ip route 10.9.0.0 255.255.0.0 10.1.1.9 9999');
  assert.strictEqual(out, '% 10.9.0.0/16: administrative distance 9999 must be 1-255 (the default is 1)',
    'the range is the set form\'s');
  assert.doesNotMatch(out, /Route not found/, 'and the table is not asked for a row that could never exist: ' + out);
  assert.strictEqual(L.dev.config.routes.length, 1, 'the floating route is untouched');
});

test('the words the route grammar does take still remove the route they name', function () {
  const L = lab('2811');
  L.run('ip route 10.9.0.0 255.255.0.0 10.1.1.9');
  assert.strictEqual(L.run('no ip route 10.9.0.0 255.255.0.0 10.1.1.9'), 'Route removed', 'the address form');
  assert.strictEqual(L.dev.config.routes.length, 0, 'and the table is empty');

  L.run('ip route 10.9.0.0 255.255.0.0 10.1.1.9 200');
  assert.match(L.run('no ip route 10.9.0.0 255.255.0.0 10.1.1.9 200 flurbish'), /no interface called "flurbish"/,
    'a surplus word after the distance is the same refusal');
  assert.strictEqual(L.dev.config.routes.length, 1, 'and does not take the floating route either');
  assert.strictEqual(L.run('no ip route 10.9.0.0 255.255.0.0 10.1.1.9 200'), 'Route removed', 'the distance form');
});

test('the interface form of the line is read the same way and still removes the route', function () {
  const L = lab('2811');
  L.run('ip route 10.10.0.0 255.255.0.0 Fa0/0');
  const out = L.run('no ip route 10.10.0.0 255.255.0.0 Fa0/0 flurbish');
  assert.strictEqual(out, '% 10.10.0.0/16: no interface called "flurbish"',
    'the port is read, and the word after it has no slot');
  assert.strictEqual(L.dev.config.routes.length, 1, 'the directly connected route survives the refusal');
  assert.strictEqual(L.run('no ip route 10.10.0.0 255.255.0.0 Fa0/0'), 'Route removed', 'and the right line still acts');
});

test('a prefix with no mask is still answered from the table, not as a syntax error', function () {
  const L = lab('2811');
  L.run('ip route 10.9.0.0 255.255.0.0 10.1.1.9');
  assert.strictEqual(L.run('no ip route 10.9.0.0'), '% Route not found',
    'a short line the table can judge keeps its old answer');
  assert.strictEqual(L.dev.config.routes.length, 1, 'and nothing is removed');
});

test('both positive forms still accept the same tails', function () {
  const L = lab('2811');
  assert.match(L.run('ip route 10.11.0.0 255.255.0.0 Fa0/0 10.1.1.9'), /^Route added: 10\.11\.0\.0\/16 via 10\.1\.1\.9 Fa0\/0/,
    'the fully specified order still parses');
  assert.match(L.run('ip route 10.12.0.0 255.255.0.0 10.1.1.9 200'), /^Route added: 10\.12\.0\.0\/16 via 10\.1\.1\.9 \(distance 200\)/,
    'and the distance slot');
  assert.match(L.run('ip route 10.13.0.0 255.255.0.0 10.1.1.9 10.1.1.10'), /a route takes one next hop/,
    'a second next hop is refused on the set side too');
});

test('the help key keeps its own refusal, which names the form and not the erase', function () {
  const L = lab('2811');
  for (const line of ['no ip route 10.9.0.0 255.255.0.0 ?', 'no ip nat pool ?']) {
    const out = L.run(line);
    assert.match(out, /is the help key, not a value/, 'a help key is still the help key: ' + line + ' -> ' + out);
    assert.doesNotMatch(out, /and nothing after it/, 'and is not answered as a surplus word: ' + out);
  }
  assert.strictEqual(L.dev.config.routes.length, 0, 'nothing was removed by either');
});
