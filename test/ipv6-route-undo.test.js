'use strict';
// `no ipv6 route <prefix>/<len> <next-hop>` names one route; this console removed every IPv6 route.
//
// The IPv6 no-form had exactly one branch, the bare family clear, and every line that began with those
// two words fell into it. So a route's own undo was the family wipe:
//
//   R1(config)#ipv6 route 2001:db8:1::/64 2001:db8::1
//   R1(config)#ipv6 route 2001:db8:2::/64 2001:db8::2
//   R1(config)#ipv6 gateway 2001:db8::fe
//   R1(config)#no ipv6 route 2001:db8:1::/64 2001:db8::1
//   IPv6 routes cleared            <- and the second route, and the gateway, are gone with it
//
// `no ipv6 gateway` wiped the routes the same way, and a bare `no ipv6` on a box with no IPv6
// configuration at all answered `IPv6 routes cleared` - a receipt for a clear that cleared nothing.
// The IPv4 sibling never had the defect: `no ip route <prefix> <mask> <gateway>` filters the rows that
// match the words that made the route (docs/plans/static-route-statement.md, "What is missing" 2).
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
const ROUTER = catalog.filter(function (s) { return /ASR 1001-X/.test(s.model); })[0];

function build() {
  const dev = new Device('r1', ROUTER);
  const cli = new CliSession(dev, null, null);
  const run = function (line) { return (cli.run(line).output || []).map(String).join('\n'); };
  run('enable');
  run('configure terminal');
  return { dev: dev, cli: cli, run: run };
}
// Three routes on three prefixes, plus a default gateway: the state a named undo must leave alone.
function loaded() {
  const s = build();
  s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
  s.run('ipv6 route 2001:db8:2::/64 2001:db8::2');
  s.run('ipv6 route 2001:db8:3::/64 2001:db8::3');
  s.run('ipv6 gateway 2001:db8::fe');
  return s;
}
function rows(s) {
  return (s.dev.config.routes6 || []).map(function (r) { return r.dest + '/' + r.prefix + ' ' + r.nextHop; }).sort();
}
function v6lines(s) {
  return (s.cli.run('show running-config').output || []).map(String)
    .filter(function (l) { return /^\s*ipv6 (route|gateway) /.test(l); });
}

section('1. A route named by prefix and next hop is the only one removed');
{
  const s = loaded();
  const gw = s.dev.config.gateway6;
  const out = s.run('no ipv6 route 2001:db8:2::/64 2001:db8::2');
  ok(!/^\s*%/m.test(out), 'the named undo is accepted, not refused', out);
  ok(rows(s).join(' | ') === '2001:db8:1::/64 2001:db8::1 | 2001:db8:3::/64 2001:db8::3',
    'exactly the named route is gone and the other two stay', rows(s).join(' | '));
  ok(s.dev.config.gateway6 === gw && gw === '2001:db8::fe',
    'the default gateway is untouched, which the family wipe took with it', String(s.dev.config.gateway6));
  ok(v6lines(s).length === 3, 'show running-config still prints two routes and the gateway',
    v6lines(s).join(' | '));
}

section('2. Output names what it removed, and says so when there is nothing to remove');
{
  const s = loaded();
  const first = s.run('no ipv6 route 2001:db8:1::/64 2001:db8::1');
  ok(/^IPv6 route 2001:db8:1::\/64 via 2001:db8::1 removed$/m.test(first),
    'the receipt names the route it removed, not the family', first);
  const again = s.run('no ipv6 route 2001:db8:1::/64 2001:db8::1');
  ok(/^% IPv6 route 2001:db8:1::\/64 via 2001:db8::1 is not configured$/m.test(again),
    'a second removal names the route it could not find', again);
  ok(rows(s).length === 2, 'and changes nothing', rows(s).join(' | '));
  // The same prefix from another next hop is a different route (the model has no ECMP).
  const other = s.run('no ipv6 route 2001:db8:1::/64 2001:db8::9');
  ok(/not configured/.test(other) && rows(s).length === 2,
    'a next hop that is not the route next hop does not match it', other);
}

section('3. A prefix on its own removes that prefix, and only that prefix');
{
  const s = loaded();
  s.run('ipv6 route 2001:db8:1::/64 2001:db8::9');
  ok(rows(s).length === 4, 'a second next hop for one prefix is a second row', rows(s).join(' | '));
  const out = s.run('no ipv6 route 2001:db8:1::/64');
  ok(!/^\s*%/m.test(out), 'the bare-prefix form is accepted', out);
  ok(rows(s).join(' | ') === '2001:db8:2::/64 2001:db8::2 | 2001:db8:3::/64 2001:db8::3',
    'both rows for that prefix are removed and no other prefix is', rows(s).join(' | '));
}

section('4. `no ipv6 gateway` clears the gateway and leaves the routes');
{
  const s = loaded();
  const out = s.run('no ipv6 gateway');
  ok(!/^\s*%/m.test(out), 'the gateway undo is accepted', out);
  ok(s.dev.config.gateway6 == null, 'the gateway is gone', String(s.dev.config.gateway6));
  ok(rows(s).length === 3, 'all three routes survive', rows(s).join(' | '));
  const again = s.run('no ipv6 gateway');
  ok(/nothing changed/.test(again), 'a gateway that was not set says nothing changed', again);
  ok(!/^IPv6 default gateway cleared$/.test(again), 'and claims no clear', again);
}

section('5. A malformed line is refused by the positive form own sentence and removes nothing');
{
  const s = loaded();
  const badPrefix = s.run('no ipv6 route 2001:db8:zz::/64 2001:db8::1');
  ok(/^% Invalid IPv6 prefix "2001:db8:zz::\/64"$/.test(badPrefix),
    'a bad prefix is named, with the positive form words', badPrefix);
  const badHop = s.run('no ipv6 route 2001:db8:1::/64 2001:db8::zz');
  ok(/^% Invalid IPv6 next hop "2001:db8::zz"$/.test(badHop),
    'a bad next hop is named, with the positive form words', badHop);
  const incomplete = s.run('no ipv6 route');
  ok(/^% Incomplete command: no ipv6 route <prefix>\/<len>/.test(incomplete),
    'a line that stops before the prefix is an incomplete command', incomplete);
  ok(rows(s).length === 3 && s.dev.config.gateway6 === '2001:db8::fe',
    'none of the three touched the configuration', rows(s).join(' | '));
}

section('6. The bare `no ipv6` still clears the family, and says what actually went');
{
  const s = loaded();
  const out = s.run('no ipv6');
  ok(/^IPv6 routes and default gateway cleared$/.test(out),
    'routes and gateway together are what the receipt says went', out);
  ok(rows(s).length === 0 && s.dev.config.gateway6 == null, 'both are gone');
  const again = s.run('no ipv6');
  ok(/nothing changed/.test(again), 'the second bare clear says nothing changed', again);
  ok(!/^\s*%/m.test(again), 'and is not an error', again);
}
{
  const s = build();
  s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
  const out = s.run('no ipv6');
  ok(/^IPv6 routes cleared$/.test(out), 'routes without a gateway keep the sentence they had', out);
}
{
  const s = build();
  s.run('ipv6 gateway 2001:db8::fe');
  const out = s.run('no ipv6');
  ok(/^IPv6 default gateway cleared$/.test(out),
    'a gateway without routes says the gateway went, not that routes did', out);
}

section('7. A word the family does not know is an unrecognized command, not a wipe');
{
  const s = loaded();
  const out = s.run('no ipv6 frobnicate');
  ok(/^% Unrecognized config command: no ipv6 frobnicate$/.test(out),
    'the unknown word is named back and the family is not touched', out);
  ok(rows(s).length === 3 && s.dev.config.gateway6 === '2001:db8::fe',
    'all three routes and the gateway are still there', rows(s).join(' | '));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
