'use strict';
// IOS documents `ping ip <host> repeat <n>` and `ping ipv6 <v6addr> repeat <n>`; this console refused both (#1759).
//
//   r1> ping ip 10.0.0.1 repeat 2
//   % Unrecognized "10.0.0.1" (ping <address|name> [<count 1-50>] [at <ms>])
//   r1> ping 10.0.0.1 repeat 2
//   % Unrecognized "repeat" (ping <address|name> [<count 1-50>] [at <ms>])
//
// The protocol keyword and the `repeat` spelling are in Cisco's own reference for both families
// (`ping ip {host-name | ip-address} ... [repeat [repeat-count]]`, default 5; `ping ipv6 ipv6-address ...
// repeat repeat-count` in user EXEC or privileged EXEC), and a documented spelling the parser refuses is worse
// than a missing one (#1501) - the `?` index is what a technician trusts first. Research note:
// research/ping-repeat-and-protocol-keywords.md.
//
// One rule survives every spelling: the count is a whole number from 1 to 50 (#1379). The vendor's ceiling is
// 2147483647, which is a loop bound here, so it stays clamped and the divergence is documented rather than
// copied. The positional count and `at <ms>` are unchanged, because operators and scripts already type them.
const fs = require('fs');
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

const V4_HOST = '10.0.0.2';
const V6_ROUTER = '2001:db8:1::1';

function lab() {
  const t = new Topology();
  t.addDevice(SWITCH, 'sw'); t.addDevice(PC, 'h1'); t.addDevice(PC, 'h2'); t.addDevice(ROUTER, 'r1');
  t.connect('h1', 'eth0', 'sw', 'Fa0/1');
  t.connect('h2', 'eth0', 'sw', 'Fa0/2');
  t.connect('r1', 'Gi0/0', 'sw', 'Fa0/3');
  const sim = new Simulator(t);
  const S = {};
  const cli = function (id) { return (S[id] = S[id] || new CliSession(t.getDevice(id), t, sim)); };
  const cfg = function (id, lines) {
    cli(id).run('configure terminal');
    lines.forEach(function (l) { return cli(id).run(l); });
    cli(id).run('end');
  };
  cfg('h1', ['interface eth0', 'ip address 10.0.0.1 255.255.255.0', 'ipv6 address 2001:db8:1::10/64']);
  cfg('h2', ['interface eth0', 'ip address ' + V4_HOST + ' 255.255.255.0']);
  cfg('r1', ['interface Gi0/0', 'ipv6 address ' + V6_ROUTER + '/64']);
  return {
    t: t, sim: sim, cli: cli,
    run: function (cmd) { return cli('h1').run(cmd).output; },
    joined: function (cmd) { return cli('h1').run(cmd).output.join('\n'); }
  };
}
// A refusal is a `%` line and, for a ping, means nothing was sent.
function refused(text) { return /^% /.test(text.split('\n')[0] || ''); }

console.log('');
console.log('`ping ip <address>` is the IPv4 spelling IOS documents:');
{
  const L = lab();
  const text = L.joined('ping ip ' + V4_HOST + ' repeat 2');
  ok(!refused(text), 'the keyword form is accepted', text.split('\n')[0]);
  ok(/^Sending 2, 100-byte ICMP Echos to 10\.0\.0\.2, timeout is 2 seconds:$/m.test(text),
    'and the count after `repeat` is what is sent', text.split('\n').slice(0, 3).join(' | '));
  ok(!/Echos to ip/.test(text), 'the keyword is not mistaken for the target', text);
  ok(/^!!$/m.test(text), 'two echoes, two marks', text.split('\n').filter(function (l) { return /^[!.]+$/.test(l); })[0]);
  ok(/Success rate is 100 percent \(2\/2\)/.test(text), 'and the rate is out of two', text);

  // No count at all: five, the same default as the legacy spelling.
  const bare = L.joined('ping ip ' + V4_HOST);
  ok(/^Sending 5, 100-byte ICMP Echos to 10\.0\.0\.2, timeout is 2 seconds:$/m.test(bare),
    'a keyword ping with no count sends the vendor default of five', bare.split('\n')[1]);
  ok(/Success rate is 100 percent \(5\/5\)/.test(bare), 'and says so in the rate', bare);

  // The positional count was already the console's own spelling, and the keyword must not take it away.
  const positional = L.joined('ping ip ' + V4_HOST + ' 3');
  ok(/^Sending 3, 100-byte ICMP Echos to 10\.0\.0\.2/m.test(positional),
    'the positional count still works after the keyword', positional.split('\n')[1]);
  ok(/Success rate is 100 percent \(3\/3\)/.test(positional), 'and it is the count that is sent', positional);
}

console.log('');
console.log('`repeat <n>` works without the keyword too, in the grammar the parser already accepts:');
{
  const L = lab();
  const text = L.joined('ping ' + V4_HOST + ' repeat 4');
  ok(!refused(text), '`repeat` is accepted where the positional count is', text.split('\n')[0]);
  ok(/^Sending 4, 100-byte ICMP Echos to 10\.0\.0\.2/m.test(text), 'and four is sent', text.split('\n')[1]);
  const at = L.joined('ping ' + V4_HOST + ' repeat 2 at 40000');
  ok(/^Sending 2, 100-byte ICMP Echos to 10\.0\.0\.2, timeout is 2 seconds:  \(at t=40000 ms\)$/m.test(at),
    '`repeat` and `at` coexist, and the instant is unchanged', at.split('\n').slice(0, 2).join(' | '));
  ok(/Success rate is 100 percent \(2\/2\)/.test(at), 'and the answer is out of two', at);
}

console.log('');
console.log('`ping ipv6 <address>` reaches the ICMPv6 path the same way:');
{
  const L = lab();
  const text = L.joined('ping ipv6 ' + V6_ROUTER + ' repeat 2');
  ok(!refused(text), 'the ipv6 keyword form is accepted', text.split('\n')[0]);
  ok(/^Sending 2, 100-byte ICMP Echos to 2001:db8:1::1, timeout is 2 seconds:$/m.test(text),
    'and the count after `repeat` is what is sent', text.split('\n').slice(0, 3).join(' | '));
  ok(/Success rate is 100 percent \(2\/2\)/.test(text), 'over ICMPv6, as the legacy literal does', text);
  const bare = L.joined('ping ipv6 ' + V6_ROUTER);
  ok(/^Sending 5, 100-byte ICMP Echos to 2001:db8:1::1/m.test(bare), 'the default is the same five', bare.split('\n')[1]);
}

console.log('');
console.log('Every count spelling goes through the one 1-50 rule:');
{
  const L = lab();
  for (const bad of ['0', '51', '999999', '2147483647']) {
    const text = L.joined('ping ' + V4_HOST + ' repeat ' + bad);
    ok(/^% Count must be a whole number from 1 to 50 \(asked for \d+\)$/m.test(text),
      'repeat ' + bad + ' is refused with the rule and the number', text.split('\n')[0]);
    ok(!/Sending/.test(text), 'and nothing is sent for repeat ' + bad, text);
  }
  // The vendor's ceiling is a loop bound here, so `repeat 1000000` - the ipspace example - is not sent in full
  // and does not pretend to be: the refusal names the range this console enforces.
  const typed = L.joined('ping ip ' + V4_HOST + ' repeat 1000000');
  ok(/asked for 1000000/.test(typed) && /1 to 50/.test(typed),
    'a million echoes is refused against the 1-50 rule, not silently clamped to fifty', typed.split('\n')[0]);

  const missing = L.joined('ping ' + V4_HOST + ' repeat');
  ok(/^% Incomplete command: .*repeat.*1 to 50/.test(missing),
    'a bare `repeat` says what it is missing', missing.split('\n')[0]);
  const word = L.joined('ping ' + V4_HOST + ' repeat abc');
  ok(/Unrecognized "abc"/.test(word), 'a word where the count goes is refused', word.split('\n')[0]);
  ok(/repeat <count 1-50>/.test(word), 'and the usage that comes back names `repeat`', word.split('\n')[0]);
  const twice = L.joined('ping ' + V4_HOST + ' 3 repeat 2');
  ok(/^% Count given twice/m.test(twice), 'two counts in one command is refused, not silently overridden',
    twice.split('\n')[0]);
  ok(!/Sending/.test(twice), 'and nothing is sent', twice);
}

console.log('');
console.log('The keyword names a family, so a mismatch is refused by name:');
{
  const L = lab();
  const v6underIp = L.joined('ping ip ' + V6_ROUTER);
  ok(/^% Invalid ping target: 2001:db8:1::1/.test(v6underIp) && /ping ip takes an IPv4 address or a name/.test(v6underIp),
    '`ping ip <v6 address>` names what `ip` accepts', v6underIp.split('\n')[0]);
  const v4underV6 = L.joined('ping ipv6 ' + V4_HOST);
  ok(/^% Invalid ping target: 10\.0\.0\.2/.test(v4underV6) && /ping ipv6 takes an IPv6 address/.test(v4underV6),
    '`ping ipv6 <v4 address>` names what `ipv6` accepts', v4underV6.split('\n')[0]);
  const noTarget = L.joined('ping ip');
  ok(/^% Incomplete command: .*ping ip .*address/.test(noTarget),
    'a keyword with no target is incomplete, not a ping to a host called `ip`', noTarget.split('\n')[0]);
  ok(!/Sending/.test(v6underIp + v4underV6 + noTarget), 'and none of the three sends anything');
}

console.log('');
console.log('The index and the reference print the grammar the parser now takes:');
{
  const L = lab();
  const help = L.joined('?');
  const pingLines = help.split('\n').filter(function (l) { return /^\s+ping /.test(l); }).join('\n');
  ok(/ping <address\|name>/.test(help), 'the index still names the address|name form', pingLines);
  ok(/repeat/.test(pingLines), 'and it now mentions `repeat`', pingLines);
  ok(/ip\|ipv6/.test(pingLines), 'and the `ip`/`ipv6` keyword', pingLines);

  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'CLI.md'), 'utf8');
  ok(doc.indexOf('ping [ip|ipv6] <address|name>') !== -1,
    'the CLI reference documents the keyword and `repeat`', '');
  ok(/repeat/.test(doc) && /1 to 50/.test(doc), 'and keeps the one count rule beside it', '');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
