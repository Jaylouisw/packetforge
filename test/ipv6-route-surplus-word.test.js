'use strict';
// `ipv6 route` and its `no` form read two words and threw the rest away.
//
//   R1(config)#ipv6 route 2001:db8:1::/64 2001:db8::1 250
//   IPv6 route 2001:db8:1::/64 via 2001:db8::1     <- the 250 is nowhere, the row has no distance
//   R1(config)#no ipv6 route 2001:db8:2::/64 2001:db8::2 frobnicate
//   IPv6 route 2001:db8:2::/64 via 2001:db8::2 removed   <- removed on a line no grammar accepts
//
// `250` is the vendor's `[administrative distance]` slot in
//   ipv6 route ipv6-prefix/prefix-length {ipv6-address | interface-id [ipv6-address]} [administrative distance]
// (Catalyst 2960 configuration guide, "Configuring Static Routes for IPv6"). The IPv6 route model here has no
// distance field - `show ip route` prices every IPv6 row the same - so the slot cannot be honoured, and the
// honest answer is the one `switchport mode` gives a second word: refuse, quote it, change nothing (#1796).
// Reading the distance and installing a floating static nobody asked for would be a second lie, so the word is
// refused until distances exist.
//
// The positive form's checks keep their order - prefix, next hop, surplus - so a bad prefix is still described
// as a bad prefix and not as a stray word.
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
function rows(s) {
  return (s.dev.config.routes6 || []).map(function (r) { return r.dest + '/' + r.prefix + ' ' + r.nextHop; }).sort();
}
function v6lines(s) {
  return (s.cli.run('show running-config').output || []).map(String)
    .filter(function (l) { return /^\s*ipv6 route /.test(l); });
}

section('1. A word after the next hop is refused, quoted, and adds nothing');
{
  const s = build();
  const out = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1 250');
  ok(/^\s*%/m.test(out), 'the line is refused', out);
  ok(/takes a next hop and nothing after it/.test(out), 'the refusal names the shape it read', out);
  ok(/"250" was not used/.test(out), 'and quotes the word back', out);
  ok(/no route was added/.test(out), 'and says nothing was added', out);
  ok(rows(s).length === 0, 'the routing table gained no row', rows(s).join(' | '));
  ok(v6lines(s).length === 0, 'show running-config prints no route', v6lines(s).join(' | '));
  ok(/administrative distance/.test(out), 'a numeric word is explained as the distance slot this model lacks', out);
}

section('2. Every kind of surplus word is refused, not only numbers');
{
  const s = build();
  const two = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1 frobnicate');
  ok(/"frobnicate" was not used/.test(two) && rows(s).length === 0,
    'an ordinary word is quoted back too', two);
  const many = s.run('ipv6 route 2001:db8:2::/64 2001:db8::2 250 tag 5');
  ok(/"250 tag 5" was not used/.test(many), 'the whole remainder is quoted, not just its first word', many);
  ok(rows(s).length === 0, 'still nothing added', rows(s).join(' | '));
}

section('3. The valid forms are untouched');
{
  const s = build();
  const plain = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
  ok(/^IPv6 route 2001:db8:1::\/64 via 2001:db8::1$/.test(plain), 'a two-word route is still added', plain);
  ok(rows(s).join(' | ') === '2001:db8:1::/64 2001:db8::1', 'and stored', rows(s).join(' | '));
  const again = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
  ok(/is already configured: nothing was added/.test(again), 'typing it again is still idempotent', again);
  // A refused surplus word must not be reported as "already configured", which would claim the word was used.
  const surplus = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1 250');
  ok(/"250" was not used/.test(surplus) && !/already configured/.test(surplus),
    'a reused route plus a stray word is refused, not called a duplicate', surplus);
  ok(rows(s).length === 1, 'and the existing row is unchanged', rows(s).join(' | '));
}

section('4. The no form refuses the stray word and removes nothing');
{
  const s = build();
  s.run('ipv6 route 2001:db8:2::/64 2001:db8::2');
  const out = s.run('no ipv6 route 2001:db8:2::/64 2001:db8::2 frobnicate');
  ok(/^\s*%/m.test(out), 'the undo is refused', out);
  ok(/"frobnicate" was not used/.test(out), 'the word is quoted back', out);
  ok(/nothing was removed/.test(out), 'and the receipt says nothing went', out);
  ok(rows(s).join(' | ') === '2001:db8:2::/64 2001:db8::2', 'the route is still there', rows(s).join(' | '));
  // The named undo without the stray word still works, on the route the refused line named.
  const good = s.run('no ipv6 route 2001:db8:2::/64 2001:db8::2');
  ok(/^IPv6 route 2001:db8:2::\/64 via 2001:db8::2 removed$/.test(good), 'the clean line still removes it', good);
  ok(rows(s).length === 0, 'and the table is empty again', rows(s).join(' | '));
}

section('5. A prefix-only no form with a stray word removes nothing either');
{
  const s = build();
  s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
  s.run('ipv6 route 2001:db8:1::/64 2001:db8::9');
  // `frobnicate` sits in the next-hop slot here, so the existing next-hop check answers; the point is that
  // the prefix is not cleared wholesale on the strength of a line the box would not take.
  const out = s.run('no ipv6 route 2001:db8:1::/64 frobnicate');
  ok(/^\s*%/m.test(out), 'a word in the next-hop slot is refused', out);
  ok(rows(s).length === 2, 'both rows for the prefix survive', rows(s).join(' | '));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
