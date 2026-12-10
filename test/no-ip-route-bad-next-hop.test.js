'use strict';
// `no ip route` kept whatever word stood in the next-hop slot and went looking for it in the table.
//
//   r1(config)# ip route 10.9.0.0 255.255.0.0 10.0.0.1
//   Route added: 10.9.0.0/16 via 10.0.0.1
//   r1(config)# no ip route 10.9.0.0 255.255.0.0 flurbish
//   % Route not found                  <- the route is still installed, and the table was never the question
//   r1(config)# no ip route 10.9.0.0 255.255.0.0 9999
//   % Route not found                  <- same, from the distance slot
//
// `% Route not found` is the table's sentence for a route that is not there, and it sends the operator to
// `show ip route` instead of to the word they mistyped. The positive form has refused the first line since the
// port/gateway split (`% 10.9.0.0/16: "flurbish" is neither a next-hop address nor an interface on ...`, see
// test/ip-route-fully-specified.test.js), and the removal form repeats the words that made the route, so it
// answers in the same sentence - read before the table filter, because a box parses the whole line before it runs
// any of it (#2298, the case docs/plans/no-object-surplus-word.md left out on purpose).
//
// The distance is 1-255 in either slot: "distance (Optional) Administrative distance. The range is 1 to 255. The
// default administrative distance for a static route is 1" (Cisco IOS IP Routing: Protocol-Independent Command
// Reference, `ip route`, https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/iproute_pi/command/iri-cr-book/iri-cr-a1.html),
// and the positive form has refused a number outside it since #1495. The erase side took the number and filtered
// the table with it, so a route that was plainly in the table was reported missing.
const path = require('path');
const { Device } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const ROUTER = catalog.filter(function (s) { return /2811/.test(s.model); })[0];

function build() {
  const dev = new Device('r1', ROUTER);
  const cli = new CliSession(dev, null, null);
  const run = function (line) { return (cli.run(line).output || []).map(String).join('\n'); };
  run('enable');
  run('configure terminal');
  return { dev: dev, cli: cli, run: run };
}
function rows(s) {
  return (s.dev.config.routes || []).map(function (r) {
    return r.dest + '/' + r.mask + ' ' + (r.gw || '') + ' ' + (r.iface || '') +
      (r.distance === undefined ? '' : ' ' + r.distance);
  }).sort();
}

// The add form's refusal, as the positive branch words it: the prefix as the table spells it, the word quoted
// back, and the device it was typed on.
const NEITHER = ' is neither a next-hop address nor an interface on ';
function refusesNeither(out, prefix, word) {
  return out.indexOf('% ' + prefix + ': "' + word + '"' + NEITHER) === 0;
}
function refusesDistance(out, prefix, word) {
  return out === '% ' + prefix + ': administrative distance ' + word + ' must be 1-255 (the default is 1)';
}

section('1. A word in the next-hop slot is refused in the add form\'s sentence, and the route stays');
{
  const s = build();
  s.run('ip route 10.9.0.0 255.255.0.0 10.0.0.1');
  const before = rows(s);
  const out = s.run('no ip route 10.9.0.0 255.255.0.0 flurbish');
  ok(refusesNeither(out, '10.9.0.0/16', 'flurbish'), 'the refusal is the positive form\'s, at the caret word', out);
  ok(out.indexOf('Route not found') === -1, 'it no longer claims the route is missing', out);
  ok(JSON.stringify(rows(s)) === JSON.stringify(before), 'the route is still in the table', rows(s).join(' | '));
  const typed = s.run('ip route 10.9.0.0 255.255.0.0 flurbish');
  ok(refusesNeither(typed, '10.9.0.0/16', 'flurbish'),
    'and the add form still words the same line the same way', typed);
}

section('2. The same in a prefix-length mask, and for a network carrying host bits');
{
  const s = build();
  s.run('ip route 10.9.5.0 255.255.0.0 10.0.0.1');
  const hostBits = s.run('no ip route 10.9.5.0 255.255.0.0 flurbish');
  ok(refusesNeither(hostBits, '10.9.0.0/16', 'flurbish'),
    'the refusal names the prefix as the table spells it, host bits cleared', hostBits);
  const length = s.run('no ip route 10.9.5.0 16 flurbish');
  ok(refusesNeither(length, '10.9.0.0/16', 'flurbish'),
    'a mask typed as a prefix length names the same prefix', length);
  ok(s.dev.config.routes.length === 1, 'the row is untouched', JSON.stringify(s.dev.config.routes));
}

section('3. A distance outside 1-255 is refused in whichever slot it stands');
{
  const s = build();
  s.run('ip route 10.9.0.0 255.255.0.0 10.0.0.1');
  const fifth = s.run('no ip route 10.9.0.0 255.255.0.0 9999');
  ok(refusesDistance(fifth, '10.9.0.0/16', '9999'),
    'a bare number in the next-hop slot is a distance, and 9999 is refused', fifth);
  ok(fifth.indexOf('Route not found') === -1, 'not reported as a missing route', fifth);
  const high = s.run('no ip route 10.9.0.0 255.255.0.0 10.0.0.1 256');
  ok(refusesDistance(high, '10.9.0.0/16', '256'), 'one past the top is refused after the next hop', high);
  const zero = s.run('no ip route 10.9.0.0 255.255.0.0 10.0.0.1 0');
  ok(refusesDistance(zero, '10.9.0.0/16', '0'), 'and zero is below the bottom', zero);
  ok(s.dev.config.routes.length === 1, 'no route was removed by any of the three', JSON.stringify(s.dev.config.routes));
}

section('4. What the line is for still works: every legal removal is unchanged');
{
  const s = build();
  s.run('ip route 10.9.0.0 255.255.0.0 10.0.0.254 200');
  s.run('ip route 10.9.0.0 255.255.0.0 10.0.0.253');
  s.run('ip route 10.8.0.0 255.255.0.0 Fa0/0 10.0.0.9 200');
  const out = s.run('no ip route 10.9.0.0 255.255.0.0 10.0.0.254 200');
  ok(out === 'Route removed', 'the floating static is removed by its own words, distance included', out);
  ok(s.dev.config.routes.length === 2, 'the distance-1 route to the same prefix survives', JSON.stringify(s.dev.config.routes));
  const pair = s.run('no ip route 10.8.0.0 255.255.0.0 Fa0/0 10.0.0.9 200');
  ok(pair === 'Route removed', 'and a fully specified route still goes by port, next hop and distance', pair);
  const all = s.run('no ip route 10.9.0.0 255.255.0.0');
  ok(all === 'Route removed', 'a prefix and mask alone still removes that prefix\'s routes', all);
  ok(s.dev.config.routes.length === 0, 'nothing left behind', JSON.stringify(s.dev.config.routes));
  const gone = s.run('no ip route 10.9.0.0 255.255.0.0');
  ok(gone === '% Route not found',
    'and a prefix with no route is still reported missing, because that is what the table says', gone);
}

section('5. A bare number in the next-hop slot is still a distance, not a broken port name');
{
  const s = build();
  s.run('ip route 10.9.0.0 255.255.0.0 10.0.0.254 240');
  const out = s.run('no ip route 10.9.0.0 255.255.0.0 240');
  ok(out === 'Route removed', 'the distance alone finds the route, as it did before', out);
  ok(s.dev.config.routes.length === 0, 'and removes exactly it', JSON.stringify(s.dev.config.routes));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
