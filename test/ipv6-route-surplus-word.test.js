'use strict';
// `ipv6 route` read the first two words and dropped the rest, and so did its undo (#1796).
//
//   R1(config)#ipv6 route 2001:db8:1::/64 2001:db8::1 250
//   IPv6 route 2001:db8:1::/64 via 2001:db8::1        <- the 250 is gone; a floating static is now distance 1
//   R1(config)#no ipv6 route 2001:db8:2::/64 2001:db8::2 frobnicate
//   IPv6 route 2001:db8:2::/64 via 2001:db8::2 removed <- no box takes this line
//
// The vendor's form does have that third slot in brackets -
//   ipv6 route ipv6-prefix/prefix-length {ipv6-address | interface-id [ipv6-address]} [administrative distance]
// with distance 1-254 and default 1, and the undo repeats the brackets (Catalyst 2960 configuration guide,
// "Configuring Static Routes for IPv6"). `config.routes6` has no distance field, so the slot cannot be
// honoured; reading it and throwing it away is the one answer that lies. The word is refused instead, in the
// console's surplus-word shape (`switchport mode`), quoting it back and saying nothing changed.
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
const SHAPE = ' takes one next hop and nothing after it: the word "';

section('1. A distance after the next hop is refused, and no route is stored at the default');
{
  const s = build();
  const out = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1 250');
  ok(out.indexOf('% ipv6 route 2001:db8:1::/64 2001:db8::1' + SHAPE + '250" was not used, and nothing was added') === 0,
    'the refusal quotes the route and the word, and says nothing was added', out);
  ok(out.split('\n').length === 1, 'it is one line, not a refusal plus a receipt', out);
  ok(/\[administrative distance\] slot/.test(out),
    'it names the slot the number would have filled, so the operator knows why it is not honoured', out);
  ok(!/Invalid input/.test(out), 'it is this console surplus-word sentence, not a parse error', out);
  ok((s.dev.config.routes6 || []).length === 0, 'no route was created', rows(s).join(' | '));
  ok(v6lines(s).length === 0, 'show running-config prints no ipv6 route line', v6lines(s).join(' | '));
}
{
  // The guide's own example is an interface plus distance 130; the distance is still a distance.
  const s = build();
  const low = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1 1');
  const high = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1 130');
  ok(/130 is the vendor's \[administrative distance\] slot/.test(high),
    'the range end the guide prints as an example (130) is refused the same way', high);
  ok(/nothing was added/.test(low) && (s.dev.config.routes6 || []).length === 0,
    'a distance equal to the default (1) is not silently accepted as if typed without it', low);
}

section('2. A word that is not a distance is refused and quoted back whole');
{
  const s = build();
  const out = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1 frobnicate');
  ok(out.indexOf('% ipv6 route 2001:db8:1::/64 2001:db8::1' + SHAPE + 'frobnicate" was not used, and nothing was added') === 0,
    'the surplus word is named in the sentence', out);
  ok(!/administrative distance/.test(out),
    'and a word that is not a number is not called a distance', out);
  const tail = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1 250 frobnicate');
  ok(/the word "250 frobnicate" was not used/.test(tail),
    'every word after the next hop is quoted, not just the first', tail);
  ok(/250 is the vendor's \[administrative distance\] slot/.test(tail),
    'a tail that starts at a distance still explains the distance', tail);
  ok((s.dev.config.routes6 || []).length === 0, 'none of the three lines added anything', rows(s).join(' | '));
}

section('3. A refusal does not touch a route that already exists');
{
  const s = build();
  s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
  const out = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1 250');
  ok(/nothing was added/.test(out), 'the same route plus a distance is refused', out);
  ok(rows(s).join(' | ') === '2001:db8:1::/64 2001:db8::1',
    'the one row is still the one row: no duplicate, no rewrite', rows(s).join(' | '));
  ok(v6lines(s).length === 1, 'and the printed config is unchanged', v6lines(s).join(' | '));
  const again = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
  ok(/is already configured: nothing was added/.test(again),
    'the idempotence sentence still wins when no surplus word is typed', again);
}

section('4. The undo refuses the same words, and removes nothing');
{
  const s = loaded();
  const out = s.run('no ipv6 route 2001:db8:2::/64 2001:db8::2 frobnicate');
  ok(out.indexOf('% no ipv6 route 2001:db8:2::/64 2001:db8::2' + SHAPE + 'frobnicate" was not used, and nothing was removed') === 0,
    'the undo quotes the word and says nothing was removed', out);
  ok(rows(s).length === 3 && rows(s).join(' | ').indexOf('2001:db8:2::/64 2001:db8::2') !== -1,
    'the route the line named is still configured', rows(s).join(' | '));
  const dist = s.run('no ipv6 route 2001:db8:2::/64 2001:db8::2 250');
  ok(/250 is the vendor's \[administrative distance\] slot/.test(dist) && /nothing was removed/.test(dist),
    'a distance on the undo is refused the same way, and the row stays', dist);
  ok(!/removed$/m.test(dist), 'it prints no removal receipt', dist);
  ok(s.dev.config.gateway6 === '2001:db8::fe', 'the default gateway is untouched', String(s.dev.config.gateway6));
}
{
  const s = loaded();
  // The next-hop slot is checked before the surplus-word rule, so a word there is a bad next hop, as before.
  const hop = s.run('no ipv6 route 2001:db8:2::/64 frobnicate');
  ok(/^% Invalid IPv6 next hop "frobnicate"$/.test(hop),
    'a word in the next-hop slot is still a next-hop error, not a surplus word', hop);
  ok(rows(s).length === 3, 'and still removes nothing', rows(s).join(' | '));
}

section('5. The forms that were accepted before are accepted the same way');
{
  const s = build();
  const add = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
  ok(/^IPv6 route 2001:db8:1::\/64 via 2001:db8::1$/.test(add),
    'two words add a route, with the receipt it had', add);
  const undo = s.run('no ipv6 route 2001:db8:1::/64 2001:db8::1');
  ok(/^IPv6 route 2001:db8:1::\/64 via 2001:db8::1 removed$/.test(undo),
    'the two-word undo removes that route, with the receipt it had', undo);
}
{
  const s = loaded();
  s.run('ipv6 route 2001:db8:1::/64 2001:db8::9');
  const out = s.run('no ipv6 route 2001:db8:1::/64');
  ok(out.indexOf('takes one next hop and nothing after it') === -1,
    'the bare-prefix undo is not a surplus-word line and is not refused by this rule', out);
  ok(rows(s).join(' | ') === '2001:db8:2::/64 2001:db8::2 | 2001:db8:3::/64 2001:db8::3',
    'it still removes every row for exactly that prefix', rows(s).join(' | '));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
