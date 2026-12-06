'use strict';
// `ping ip <host>`, `ping ipv6 <host>` and `repeat <count>` are the spellings Cisco documents, and the console
// refused both halves of the grammar (#1759):
//
//   r1> ping ip 10.0.0.1 repeat 2
//   % Unrecognized "10.0.0.1" (ping <address|name> [<count 1-50>] [at <ms>])
//
// The reference for `ping ip` gives `ping ip {host-name | ip-address} [data ... | df-bit | repeat [repeat-count] |
// size ...]` with `repeat` defaulting to 5 and a repeat-count range of 1 to 2147483647; the IPv6 reference gives
// `ping ipv6 ipv6-address [data ... | repeat repeat-count | size ...]` in user or privileged EXEC mode; and the one
// worked example of the combined spelling everybody quotes is `ping ip 10.0.0.1 repeat 1000000`. The console now
// accepts the keyword and the `repeat` clause, keeps its own positional count and `at <ms>`, sends every spelling
// through the single 1-50 rule (#1379), and refuses a target from the family that was not asked for rather than
// quietly echoing it over the other one. research/ping-repeat-and-protocol-keywords.md holds the sources and the
// two divergences that remain.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const ROOT = path.join(__dirname, '..');
const catalog = loadCatalog(path.join(ROOT, 'devices')).filter(function (s) { return !s.error; });
const ROUTER = catalog.find(function (s) { return s.model === 'generic-router'; });
const SWITCH = catalog.find(function (s) { return s.model === 'generic-switch'; });
const PC = catalog.find(function (s) { return s.model === 'generic-pc'; });

const V4_ROUTER = '10.0.0.1';
const V4_HOST = '10.0.0.10';
const V6_ROUTER = '2001:db8:1::1';
const V6_HOST = '2001:db8:1::10';

function lab() {
  const t = new Topology();
  t.addDevice(SWITCH, 'sw'); t.addDevice(ROUTER, 'r1'); t.addDevice(PC, 'p');
  t.connect('r1', 'Gi0/0', 'sw', 'Fa0/1');
  t.connect('p', 'eth0', 'sw', 'Fa0/3');
  const sim = new Simulator(t);
  const S = {};
  const cli = function (id) { return (S[id] = S[id] || new CliSession(t.getDevice(id), t, sim)); };
  const cfg = function (id, lines) {
    cli(id).run('configure terminal');
    lines.forEach(function (l) { return cli(id).run(l); });
    cli(id).run('end');
  };
  cfg('r1', ['interface Gi0/0', 'ip address ' + V4_ROUTER + ' 255.255.255.0', 'ipv6 address ' + V6_ROUTER + '/64']);
  cfg('p', ['interface eth0', 'ip address ' + V4_HOST + ' 255.255.255.0', 'ipv6 address ' + V6_HOST + '/64']);
  cfg('p', ['ip default-gateway ' + V4_ROUTER, 'ipv6 gateway ' + V6_ROUTER]);
  return {
    t: t, sim: sim, cli: cli,
    run: function (c) { return cli('p').run(c).output; },
    text: function (c) { return cli('p').run(c).output.join('\n'); }
  };
}

console.log('');
console.log('The protocol keyword is the same command:');
{
  const L = lab();
  const bare = L.text('ping ' + V4_ROUTER);
  const withIp = L.text('ping ip ' + V4_ROUTER);
  ok(withIp === bare, '`ping ip <address>` prints exactly what `ping <address>` prints', withIp);
  ok(/Sending 5, 100-byte ICMP Echos to 10\.0\.0\.1/.test(withIp), 'and that is five echoes to the address', withIp);
  ok(/Success rate is 100 percent \(5\/5\)/.test(withIp), 'all five answered', withIp);
  ok(!/^%/m.test(withIp), 'with no refusal line at all', withIp);

  const upper = L.text('ping IP ' + V4_ROUTER);
  ok(upper === bare, 'the keyword is matched the way every other CLI keyword is: case-insensitively', upper);

  const noTarget = L.text('ping ip');
  ok(/^% Invalid ping target: \(none\)$/.test(noTarget), '`ping ip` with no target names the missing target', noTarget);

  const named = L.text('ping ip r1.lab');
  ok(/Translating "r1\.lab"/.test(named), 'a name under the keyword still goes to the resolver', named);
}

console.log('');
console.log('`repeat` is the vendor spelling for the count:');
{
  const L = lab();
  const two = L.text('ping ' + V4_ROUTER + ' repeat 2');
  ok(/Sending 2, 100-byte ICMP Echos to 10\.0\.0\.1/.test(two), '`repeat 2` sends two echoes', two);
  ok(/Success rate is 100 percent \(2\/2\)/.test(two), 'and the rate counts two', two);
  ok(!/Unrecognized/.test(two), 'without a refusal', two);

  const withKeyword = L.text('ping ip ' + V4_ROUTER + ' repeat 3');
  ok(/Sending 3,/.test(withKeyword), 'the keyword and the clause work together', withKeyword);

  const positional = L.text('ping ' + V4_ROUTER + ' 2');
  ok(/Sending 2,/.test(positional), 'the old positional count is unchanged', positional);

  const lastWins = L.text('ping ip ' + V4_ROUTER + ' 2 repeat 4');
  ok(/Sending 4,/.test(lastWins), 'of two count clauses, the last one typed is the one sent', lastWins);
  const lastWinsBack = L.text('ping ip ' + V4_ROUTER + ' repeat 4 2');
  ok(/Sending 2,/.test(lastWinsBack), 'and the same whichever order they come in', lastWinsBack);

  const bareRepeat = L.text('ping ' + V4_ROUTER + ' repeat');
  ok(/Sending 5,/.test(bareRepeat), 'a bare `repeat` asks for the vendor default, five', bareRepeat);
}

console.log('');
console.log('Every spelling goes through the one 1-50 rule:');
{
  const L = lab();
  const refused = [
    ['repeat 0', 'ping ' + V4_ROUTER + ' repeat 0'],
    ['repeat 51', 'ping ' + V4_ROUTER + ' repeat 51'],
    ['repeat 999999', 'ping ip ' + V4_ROUTER + ' repeat 999999']
  ];
  for (const pair of refused) {
    const out = L.text(pair[1]);
    ok(/^% Count must be a whole number from 1 to 50 \(asked for /.test(out),
      '`' + pair[0] + '` is refused by the 1-50 rule', out);
    ok(!/Sending/.test(out), 'and nothing was sent', out);
  }

  const frac = L.text('ping ' + V4_ROUTER + ' repeat 1.5');
  ok(/% Unrecognized "1\.5"/.test(frac) && /repeat <count 1-50>/.test(frac),
    'a fractional count is not a whole number, so it is the stray token', frac);

  const fifty = L.text('ping ' + V4_ROUTER + ' repeat 50');
  ok(/Sending 50,/.test(fifty) && /\(50\/50\)/.test(fifty), '50 is accepted, at the top of the rule', fifty);
}

console.log('');
console.log('The refusal names the grammar the console answers to:');
{
  const L = lab();
  const bad = L.text('ping ip ' + V4_ROUTER + ' repeat abc');
  ok(/% Unrecognized "abc"/.test(bad), 'a word where the count belongs is the stray token', bad);
  ok(/\(ping \[ip\|ipv6\] <address\|name> \[<count 1-50> \| repeat <count 1-50>\] \[at <ms>\]\)/.test(bad),
    'and the refusal prints the grammar, not the old one', bad);

  const size = L.text('ping ' + V4_ROUTER + ' size 100');
  ok(/% Unrecognized "size"/.test(size), 'an option this console does not model is still named', size);
  ok(/repeat <count 1-50>/.test(size), 'with the grammar that says what it does take', size);

  const help = (L.cli('p').run('help').output || []).join('\n');
  ok(/ping \[ip\|ipv6\] <address\|name> \[<count 1-50> \| repeat <count 1-50>\] \[at <ms>\]/.test(help),
    'and the help index advertises the same grammar', help.split('\n').filter(function (l) { return /ping /.test(l); }).join(' | '));
}

console.log('');
console.log('The keyword chooses the family, and the other one is refused:');
{
  const L = lab();
  const before = L.sim.events.length;
  const v6 = L.text('ping ipv6 ' + V6_ROUTER);
  ok(/Sending 5, 100-byte ICMP Echos to 2001:db8:1::1/.test(v6), 'an IPv6 literal is echoed over ICMPv6', v6);
  ok(/Success rate is 100 percent \(5\/5\)/.test(v6), 'all five replied', v6);
  ok(!/Translating|Could not resolve/.test(v6), 'and no resolver was asked about an address', v6);
  const events = L.sim.events.slice(before);
  ok(events.some(function (e) { return e.type === 'icmp6-echo'; }), 'ICMPv6 echo requests crossed the wire',
    JSON.stringify(events.map(function (e) { return e.type; }).slice(0, 10)));
  ok(!events.some(function (e) { return e.type === 'dns'; }), 'while nothing consulted DNS', '');

  const one = L.text('ping ipv6 ' + V6_ROUTER + ' repeat 1');
  ok(/Sending 1, 100-byte ICMP Echos to 2001:db8:1::1/.test(one) && /\(1\/1\)/.test(one),
    '`repeat` works on the IPv6 path too', one);

  const v4Under6 = L.text('ping ipv6 ' + V4_ROUTER);
  ok(/^% Invalid IPv6 address: 10\.0\.0\.1 \(not an IPv6 address\)$/.test(v4Under6),
    'a dotted quad under `ipv6` is refused, not echoed over IPv4', v4Under6);

  const v6Under4 = L.text('ping ip ' + V6_ROUTER);
  ok(/^% Invalid ping target: 2001:db8:1::1 \(not an IPv4 address, and not a name that could resolve\)$/.test(v6Under4),
    'an IPv6 literal under `ip` is refused, not echoed over ICMPv6', v6Under4);

  const name = L.text('ping ipv6 r1.lab');
  ok(/^% Invalid ping target: r1\.lab \(ping ipv6 needs an IPv6 address; this lab's DNS answers A records only\)$/.test(name),
    'a name under `ipv6` is refused, naming the resolver limit instead of pretending to resolve it', name);

  const none = L.text('ping ipv6');
  ok(/^% Invalid ping target: \(none\)$/.test(none), 'and `ping ipv6` with no target names the missing target', none);
}

console.log('');
console.log('The instant clause is unchanged, and is still a property of the question:');
{
  const L = lab();
  const at = L.text('ping ip ' + V4_ROUTER + ' repeat 2 at 5000');
  ok(/Sending 2, 100-byte ICMP Echos to 10\.0\.0\.1, timeout is 2 seconds:  \(at t=5000 ms\)/.test(at),
    '`at <ms>` still rides on the header, with the count the operator asked for', at);
  ok(/^!{2}$|^\.{2}$/m.test(at), 'and two echoes were attempted at that instant', at);

  const after = L.text('ping ' + V4_ROUTER);
  ok(!/at t=/.test(after), 'the next ping is asked at the session instant, not at 5000 ms', after);

  const late = L.text('ping ip ' + V4_ROUTER + ' repeat 2 at later');
  ok(/^% Invalid instant: later$/.test(late), 'a non-numeric instant is still refused', late);
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
