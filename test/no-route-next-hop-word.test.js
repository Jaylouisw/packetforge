'use strict';

// `no ip route` reads its next-hop slot the way the add form does: a word there names an interface, or it
// names nothing. Until this file the removal branch kept any word it could not resolve as the *gateway* to
// look for, so a typo went into the table lookup and came back as the sentence for a route that is not in the
// table - the operator is told the row is missing when the word is what was wrong. Measured on a 2811
// (`main` at 87eff68e):
//
//   r1(config)#ip route 10.9.0.0 255.255.0.0 10.0.0.1
//   r1(config)#no ip route 10.9.0.0 255.255.0.0 flurbish
//   % Route not found
//   r1(config)#no ip route 10.9.0.0 255.255.0.0 9999
//   % Route not found                     <- not a distance either: a distance is 1-255
//
// The add form has refused the same word with a sentence that names it since the port/gateway split:
//
//   r1(config)#ip route 10.9.0.0 255.255.0.0 flurbish
//   % 10.9.0.0/16: "flurbish" is neither a next-hop address nor an interface on Cisco 2811 ...
//
// and the removal form repeats the add line: `no ip route prefix mask { ip-address | interface-type
// interface-number [ip-address] } [distance]` (Cisco IOS IP Routing: Protocol-Independent Command Reference,
// https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/iproute_pi/command/iri-cr-book/iri-cr-a1.html), the
// `[distance]` being 1-255. The 2960-X routing guide says the same in one line - "Use the no ip route prefix
// mask {address | interface} global configuration command to remove a static route"
// (https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_2_e/routing/configuration_guide/b_rt_1522e_2960x_cg.pdf).
//
// A box parses the whole line before it executes any of it, so the word is refused at the caret and the row
// stays ("% Invalid input detected at '^' marker.", Cisco IOS XE Fundamentals, Using the Cisco IOS
// Command-Line Interface,
// https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/fundamentals/configuration/xe-16-11/fundamentals-xe-16-11-book/cf-cli-basics.html).
// What is pinned here is that the refusal is the parser's, that it is the add form's exact sentence, that the
// route survives it, and that a next hop that really is not in the table still says so.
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

test('a word in the next-hop slot is refused in the very sentence the add form prints, and the route stays', function () {
  const L = lab('2811');
  L.run('ip route 10.9.0.0 255.255.0.0 10.0.0.1');
  const addSaid = L.run('ip route 10.9.5.0 255.255.0.0 flurbish');
  const said = L.run('no ip route 10.9.0.0 255.255.0.0 flurbish');
  assert.match(said, /^% 10\.9\.0\.0\/16: "flurbish" is neither a next-hop address nor an interface on /,
    'the refusal names the prefix and the word it could not place: ' + said);
  assert.strictEqual(said, addSaid.replace('10.9.5.0/16', '10.9.0.0/16'),
    'and it is the sentence the add form prints for the same word - one grammar, one refusal');
  assert.ok(said.indexOf('Route not found') === -1,
    'the table is not blamed for a word the parser could not read: ' + said);
  assert.strictEqual(L.dev.config.routes.length, 1, 'the route named before the word is still in the table');
  assert.strictEqual(L.dev.config.routes[0].gw, '10.0.0.1', 'with its next hop unchanged');
  const table = L.run('show ip route');
  assert.match(table, /10\.9\.0\.0\/16/, 'and it is still a row of show ip route: ' + table);
  assert.match(L.run('show running-config'), /^ip route 10\.9\.0\.0 255\.255\.0\.0 10\.0\.0\.1$/m,
    'and still a line of the running-config');
});

test('the refusal comes before the lookup, so a prefix that is absent is answered the same way', function () {
  const L = lab('2811');
  const said = L.run('no ip route 10.44.0.0 255.255.0.0 flurbish');
  assert.match(said, /10\.44\.0\.0\/16: "flurbish" is neither a next-hop address nor an interface/,
    'a word is refused whether or not the prefix is in the table: ' + said);
});

test('a number in the next-hop slot that is not a distance is refused, and nothing is removed', function () {
  const L = lab('2811');
  L.run('ip route 10.9.0.0 255.255.0.0 10.0.0.1');
  for (const n of ['9999', '300', '0']) {
    const said = L.run('no ip route 10.9.0.0 255.255.0.0 ' + n);
    assert.ok(said.indexOf('administrative distance ' + n + ' must be 1-255 (the default is 1)') !== -1,
      'a bare number is the distance, and the distance holds 1-255, so ' + n + ' is refused: ' + said);
    assert.strictEqual(L.dev.config.routes.length, 1, 'and the route is still in the table');
  }
});

test('an out-of-range distance after a next hop is refused, and the route stays', function () {
  const L = lab('2811');
  L.run('ip route 10.7.0.0 255.255.0.0 10.0.0.9 200');
  const saidNextHop = L.run('no ip route 10.7.0.0 255.255.0.0 10.0.0.9 9999');
  const saidPort = L.run('no ip route 10.7.0.0 255.255.0.0 Fa0/0 9999');
  for (const said of [saidNextHop, saidPort]) {
    assert.match(said, /administrative distance 9999 must be 1-255 \(the default is 1\)/,
      'the distance slot holds 1-255 wherever it sits on the line: ' + said);
  }
  assert.strictEqual(L.dev.config.routes.length, 1, 'and the floating static is still in the table');
  assert.strictEqual(L.dev.config.routes[0].distance, 200, 'still at distance 200');
});

test('the lines that name a real next hop or distance still remove the route', function () {
  const L = lab('2811');
  L.run('ip route 10.9.0.0 255.255.0.0 10.0.0.1');
  assert.strictEqual(L.run('no ip route 10.9.0.0 255.255.0.0 10.0.0.1'), 'Route removed',
    'the exact line that made the route still takes it away');
  assert.strictEqual(L.dev.config.routes.length, 0, 'and the table is empty again');

  L.run('ip route 10.7.0.0 255.255.0.0 10.0.0.9 200');
  assert.strictEqual(L.run('no ip route 10.7.0.0 255.255.0.0 10.0.0.9 200'), 'Route removed',
    'and a floating static goes by its distance');
  assert.strictEqual(L.dev.config.routes.length, 0, 'leaving nothing behind');
});

test('a next hop that is a real address but not in the table still says Route not found', function () {
  const L = lab('2811');
  L.run('ip route 10.9.0.0 255.255.0.0 10.0.0.1');
  const said = L.run('no ip route 10.9.0.0 255.255.0.0 10.0.0.77');
  assert.strictEqual(said, '% Route not found',
    'the table lookup sentence is kept for a line the grammar could read: ' + said);
  assert.strictEqual(L.dev.config.routes.length, 1, 'and the other route is untouched');
});
