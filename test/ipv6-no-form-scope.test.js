'use strict';
// ipv6-no-form-scope.test.js -- `no ipv6 ...` removes the object the line names, and only that one.
//
// The IPv6 no-forms all fell into one branch: `head === 'no' && tokens[1] === 'ipv6'` cleared the default
// gateway and every static route whatever followed. So a line that names one route took the other route and
// the gateway with it, `no ipv6 frobnicate` did the same, and a bare `no ipv6` on an empty box answered
// "IPv6 routes cleared" - a receipt for a clear that cleared nothing (#1785).
//
// The grammar puts the next hop in brackets in the no form and no metric at all, so the prefix alone is a
// complete removal line:
//
//   no ipv6 route ipv6-prefix/prefix-length [{next-ipv6-address [outgoing-interface-id]} | interface-id]
//
// (Cisco CBS 250/350 CLI, "IPv6 Commands", `ipv6 route`). What the bracket means is put in words for the
// IPv4 sibling: "Use the no ip route command without the ip-address parameter to remove all static routes to
// the given subnet. Use the no ip route command with the ip-address parameter to remove only one static
// route to the given subnet via the given next hop." (Catalyst 1200 CLI, `ip route`). The IPv4 door here has
// always read it that way; these cases hold the IPv6 door to the same reading, and hold every other word
// after `no ipv6` to changing nothing.
const path = require('path');
const { Device } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function eq(actual, expected, msg) {
  ok(actual === expected, msg + ' (expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual) + ')');
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const ROUTER = catalog.filter(function (s) { return /ASR 1001-X/.test(s.model); })[0];

function build() {
  const dev = new Device('R1', ROUTER);
  const cli = new CliSession(dev, null, null);
  const run = function (line) { return (cli.run(line).output || []).map(String).join('\n'); };
  run('enable');
  run('configure terminal');
  return { dev: dev, cli: cli, run: run };
}
function rows(s) {
  return (s.dev.config.routes6 || []).map(function (r) { return r.dest + '/' + r.prefix + ' via ' + r.nextHop; });
}
function configLines(s) {
  return (s.cli.run('show running-config').output || []).map(String)
    .filter(function (l) { return /^\s*ipv6 (route|gateway) /.test(l); });
}

const s = build();
s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
s.run('ipv6 route 2001:db8:2::/64 2001:db8::2');
s.run('ipv6 gateway 2001:db8::fe');
eq(rows(s).length, 2, 'two static routes and a gateway are configured');
eq(s.dev.config.gateway6, '2001:db8::fe', 'the gateway is held');

console.log('\n`no ipv6 route <prefix>/<len> <next-hop>` removes that one row:');
let out = s.run('no ipv6 route 2001:db8:1::/64 2001:db8::1');
ok(/^IPv6 route removed/.test(out), 'the receipt says one route went', out);
eq(rows(s).join(' | '), '2001:db8:2::/64 via 2001:db8::2', 'the named route is the only one removed');
eq(s.dev.config.gateway6, '2001:db8::fe', 'the default gateway survives a route removal');

out = s.run('no ipv6 route 2001:db8:1::/64 2001:db8::1');
ok(/% Route not found/.test(out), 'removing it a second time says no such route', out);
eq(rows(s).join(' | '), '2001:db8:2::/64 via 2001:db8::2', 'and removes nothing');
eq(s.dev.config.gateway6, '2001:db8::fe', 'and still leaves the gateway');

console.log('\n`no ipv6 route <prefix>/<len>` removes that prefix and no other:');
s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
s.run('ipv6 route 2001:db8:1::/64 2001:db8::5');
eq(rows(s).filter(function (r) { return /2001:db8:1::/.test(r); }).length, 2,
  'the prefix now has two next hops (two real config lines - the model has no ECMP)');
out = s.run('no ipv6 route 2001:db8:1::/64');
ok(/^IPv6 routes removed \(2\)/.test(out), 'the receipt counts the two rows that went', out);
eq(rows(s).join(' | '), '2001:db8:2::/64 via 2001:db8::2', 'the other prefix is untouched');
eq(s.dev.config.gateway6, '2001:db8::fe', 'and the gateway is untouched');
eq(configLines(s).map(function (l) { return l.trim(); }).sort().join(' | '),
  'ipv6 gateway 2001:db8::fe | ipv6 route 2001:db8:2::/64 2001:db8::2',
  'the running-config keeps exactly the surviving lines');

console.log('\nA next hop that names no row removes nothing:');
s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
out = s.run('no ipv6 route 2001:db8:1::/64 2001:db8::9');
ok(/% Route not found/.test(out), 'an unmatched next hop is refused', out);
eq(rows(s).filter(function (r) { return /2001:db8:1::/.test(r); }).length, 1,
  'the row with the other next hop is still there');

console.log('\nA malformed line is refused in the positive form\'s words and changes nothing:');
const beforeBad = rows(s).join(' | ');
out = s.run('no ipv6 route 2001:db8:1::/129 2001:db8::1');
eq(out, '% Invalid IPv6 prefix "2001:db8:1::/129"', 'a bad length gets the prefix refusal');
out = s.run('no ipv6 route 2001:db8:1::/64 not-an-address');
eq(out, '% Invalid IPv6 next hop "not-an-address"', 'a bad next hop gets the next-hop refusal');
out = s.run('no ipv6 route');
ok(/^% Incomplete command: no ipv6 route /.test(out), 'a bare `no ipv6 route` is incomplete', out);
out = s.run('no ipv6 route 2001:db8:1::/64 2001:db8::1 200');
ok(/was not used, and no route was removed/.test(out), 'a third word is refused rather than ignored', out);
eq(rows(s).join(' | '), beforeBad, 'none of the four lines changed a row');

console.log('\n`no ipv6 gateway` clears the gateway and leaves the routes:');
const routesBefore = rows(s).join(' | ');
out = s.run('no ipv6 gateway');
ok(/^IPv6 default gateway cleared/.test(out), 'the gateway is cleared', out);
eq(s.dev.config.gateway6, null, 'and no gateway is held');
eq(rows(s).join(' | '), routesBefore, 'every static route is still there');
out = s.run('no ipv6 gateway');
ok(/No IPv6 default gateway is configured, nothing changed/.test(out),
  'a second clear is a no-change receipt, not a second removal', out);

console.log('\nA word after `no ipv6` that names nothing here removes nothing:');
const snapshot = rows(s).join(' | ');
out = s.run('no ipv6 frobnicate');
ok(/^% `no ipv6 frobnicate` is not a form this console has/.test(out), 'the word is quoted back', out);
eq(rows(s).join(' | '), snapshot, 'the routes survive it');
out = s.run('no ipv6 address');
ok(/^% `no ipv6 address` is not a form this console has/.test(out),
  'and `no ipv6 address` at global config is refused there too', out);
eq(rows(s).join(' | '), snapshot, 'with the routes still intact');

console.log('\nThe bare `no ipv6` still clears both, and says what it cleared:');
s.run('ipv6 gateway 2001:db8::fe');
out = s.run('no ipv6');
ok(/^IPv6 routes cleared \(2 static routes\) and the default gateway removed$/.test(out),
  'the receipt counts routes and names the gateway', out);
eq(rows(s).length, 0, 'no route is left');
eq(s.dev.config.gateway6, null, 'and no gateway');
eq(configLines(s).length, 0, 'the running-config has no IPv6 route or gateway line left');

console.log('\nAn empty box gets a no-change receipt, not a clear it did not do:');
out = s.run('no ipv6');
ok(/No IPv6 static route is configured and no IPv6 default gateway is set, nothing changed/.test(out),
  'the bare clear on an empty box reports that nothing changed', out);
eq(rows(s).length, 0, 'and nothing is there');
eq(s.dev.config.gateway6, null, 'and no gateway appeared');

console.log('\nThe bare clear still names only what went when one object is empty:');
const g = build();
g.run('ipv6 gateway 2001:db8::fe');
out = g.run('no ipv6');
ok(/^IPv6 default gateway cleared \(there were no static routes\)$/.test(out),
  'a gateway-only clear does not claim routes were cleared', out);
const r = build();
r.run('ipv6 route 2001:db8:7::/64 2001:db8::7');
out = r.run('no ipv6');
ok(/^IPv6 routes cleared \(1 static route\)$/.test(out),
  'a routes-only clear does not claim a gateway was removed', out);

console.log('\nA host route is stored as /128, and the no line normalises to the same row:');
const h = build();
h.run('ipv6 route 2001:db8:9::1 2001:db8::1');
eq(rows(h).join(' | '), '2001:db8:9::1/128 via 2001:db8::1', 'the positive form stores the host route');
out = h.run('no ipv6 route 2001:db8:9::1 2001:db8::1');
ok(/^IPv6 route removed/.test(out), 'and the no line with no length removes it', out);
eq(rows(h).length, 0, 'leaving nothing behind');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
