'use strict';
// `ip default-gateway` holds ONE address, and this console read exactly one token of the line and dropped the
// rest:
//
//   SW1(config)#ip default-gateway 10.0.0.1 10.0.0.2
//   Default gateway: 10.0.0.1                     <- the second address went nowhere, and nothing said so
//   SW1(config)#ip default-gateway
//   Default gateway: (none)                       <- a line missing its one argument *cleared* the gateway
//   SW1(config)#no ip default-gateway frobnicate
//   Default gateway cleared                       <- a typo destroyed the setting it was meant to name
//
// The vendor's syntax block has one slot and no second one:
//
//   ip default-gateway ip-address
//   no ip default-gateway ip-address
//
// (Cisco IOS IP Addressing Services Command Reference, `ip default-gateway`,
// https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr/command/ipaddr-cr-book/ipaddr-i1.html; the same two
// lines in the IOS 12.x command reference,
// https://www.cisco.com/E-Learning/bulk/public/tac/cim/cib/using_cisco_ios_software/cmdrefs/ip_default-gateway.htm).
// So a word past the address is surplus and a line with no address is incomplete - and neither may touch the
// setting. The sentences are this console's own (it prints no caret lines: research/parse-error-caret.md), in
// the surplus-word shape `ipv6 route` uses. The `no` over an unset gateway answers the way its IPv6 sibling
// already did (`No IPv6 default gateway is set, nothing changed`).
//
// research/ip-default-gateway-arguments.md carries the sources and the half that is inference, not capture: a
// `no` that names an address the box does not hold clears nothing, which is the rule `no ip address` keeps and
// what a mismatched removal on a real box would need a transcript to settle.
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
const SWITCH = catalog.filter(function (s) { return /C2960X-24TS/.test(s.model); })[0];

function build() {
  const dev = new Device('sw1', SWITCH);
  const cli = new CliSession(dev, null, null);
  const run = function (line) { return (cli.run(line).output || []).map(String).join('\n'); };
  run('enable');
  run('configure terminal');
  return { dev: dev, cli: cli, run: run };
}
function cfg(s) {
  return (s.cli.run('show running-config').output || []).map(String)
    .filter(function (l) { return /^\s*ip default-gateway /.test(l); }).join('|');
}

section('1. A word after the address is refused, and nothing is stored');
{
  const s = build();
  const out = s.run('ip default-gateway 10.0.0.1 frobnicate');
  ok(/^% ip default-gateway 10\.0\.0\.1 frobnicate takes one address and nothing after it/.test(out),
    'the refusal is the surplus-word sentence, over the line as typed', out);
  ok(/the word "frobnicate" was not used/.test(out), 'it quotes the word it did not use', out);
  ok(/the default gateway is still unset/.test(out), 'and says the setting did not move', out);
  ok(!/a second address is not a backup/.test(out),
    'no parenthetical: the surplus word is not an address, so the multi-gateway family is not what happened', out);
  ok(s.dev.config.defaultGateway === undefined || s.dev.config.defaultGateway === null,
    'the gateway itself is still unset', String(s.dev.config.defaultGateway));
  ok(cfg(s) === '', 'and running-config carries no gateway line', cfg(s));
}

section('2. A second address is refused by name, and the box keeps one gateway');
{
  const s = build();
  const out = s.run('ip default-gateway 10.0.0.1 10.0.0.2');
  ok(/takes one address and nothing after it/.test(out), 'the second address is surplus, not a backup', out);
  ok(/the word "10\.0\.0\.2" was not used/.test(out), 'the second address is quoted back', out);
  ok(/a box keeps one default gateway, so a second address is not a backup/.test(out),
    'and the sentence says why, for an operator arriving from the family that keeps several', out);
  ok(!/^Default gateway: /m.test(out), 'the line printed no receipt: it stored nothing', out);
  ok(cfg(s) === '', 'running-config is untouched', cfg(s));
}

section('3. A line with no address is incomplete, and clears nothing');
{
  const s = build();
  s.run('ip default-gateway 10.0.0.1');
  const out = s.run('ip default-gateway');
  ok(/^% Incomplete command: ip default-gateway <address>/.test(out), 'the missing argument is named', out);
  ok(/the default gateway is still 10\.0\.0\.1/.test(out), 'and the value in force is not lost', out);
  ok(s.dev.config.defaultGateway === '10.0.0.1', 'the gateway survives the incomplete line',
    String(s.dev.config.defaultGateway));
  const empty = build();
  const bare = empty.run('ip default-gateway');
  ok(/the default gateway is unchanged, and none is set/.test(bare),
    'on a box with none set, the sentence says there was nothing to keep', bare);
  ok(empty.dev.config.defaultGateway === undefined || empty.dev.config.defaultGateway === null,
    'and none is invented', String(empty.dev.config.defaultGateway));
}

section('4. The undo reads its argument: a word that is not an address clears nothing');
{
  const s = build();
  s.run('ip default-gateway 10.0.0.1');
  const out = s.run('no ip default-gateway frobnicate');
  ok(/^% Invalid address: "frobnicate" is not an IPv4 address, so nothing was cleared/.test(out),
    'the typo is refused in the `Invalid address` words its sibling uses', out);
  ok(/the default gateway is still 10\.0\.0\.1/.test(out), 'and the gateway is named as still set', out);
  ok(s.dev.config.defaultGateway === '10.0.0.1', 'the setting survived', String(s.dev.config.defaultGateway));
}

section('5. The undo names an address the box does not hold: refused');
{
  const s = build();
  s.run('ip default-gateway 10.0.0.1');
  const out = s.run('no ip default-gateway 10.9.9.9');
  ok(/^% Invalid address: the default gateway is 10\.0\.0\.1, not 10\.9\.9\.9/.test(out),
    'the sentence names both addresses', out);
  ok(/nothing was cleared/.test(out), 'and says the setting did not move', out);
  ok(s.dev.config.defaultGateway === '10.0.0.1', 'the gateway is still there', String(s.dev.config.defaultGateway));
  ok(/ip default-gateway 10\.0\.0\.1/.test(cfg(s)), 'and running-config still prints it', cfg(s));
}

section('6. The form that names the gateway in force clears it, in silence-free wording');
{
  const s = build();
  s.run('ip default-gateway 10.0.0.1');
  const out = s.run('no ip default-gateway 10.0.0.1');
  ok(/^Default gateway cleared$/.test(out), 'the documented no-form clears the gateway', out);
  ok(s.dev.config.defaultGateway === null, 'and the field is empty', String(s.dev.config.defaultGateway));
  ok(cfg(s) === '', 'running-config drops the line', cfg(s));
}

section('7. The bare undo over nothing says so, as its IPv6 sibling already did');
{
  const s = build();
  const out = s.run('no ip default-gateway');
  ok(out === 'No default gateway is set, nothing changed',
    'the state is reported, not a change that did not happen', out);
  ok(!/^%/.test(out), 'and no `%` marker: nothing failed', out);
  ok(cfg(s) === '', 'nothing was written', cfg(s));
  s.run('ip default-gateway 10.0.0.1');
  s.run('no ip default-gateway');
  const again = s.run('no ip default-gateway');
  ok(again === 'No default gateway is set, nothing changed',
    'a second removal answers the same way, because there is nothing left to clear', again);
}

section('8. Every surplus word is quoted, not just the first');
{
  const s = build();
  const out = s.run('ip default-gateway 10.0.0.1 10.0.0.2 250');
  ok(/the word "10\.0\.0\.2 250" was not used/.test(out),
    'the run of surplus words is quoted as typed, as `ipv6 route` quotes its own', out);
  ok(cfg(s) === '', 'and nothing was stored', cfg(s));
  const undo = build();
  undo.run('ip default-gateway 10.0.0.1');
  const two = undo.run('no ip default-gateway 10.0.0.1 10.0.0.2');
  ok(/^% no ip default-gateway 10\.0\.0\.1 10\.0\.0\.2 takes one address and nothing after it/.test(two),
    'the undo has the same shape', two);
  ok(!/a second address is not a backup/.test(two),
    'without the multi-gateway parenthetical, which is about the positive form', two);
  ok(undo.dev.config.defaultGateway === '10.0.0.1', 'and clears nothing', String(undo.dev.config.defaultGateway));
}

section('9. The line a box takes still takes it, and still reads back');
{
  const s = build();
  const out = s.run('ip default-gateway 10.0.0.1');
  ok(out === 'Default gateway: 10.0.0.1', 'the single-address receipt is unchanged', out);
  ok(cfg(s) === 'ip default-gateway 10.0.0.1', 'and the config line is the vendor spelling', cfg(s));
  s.run('ip default-gateway 10.0.0.2');
  ok(s.dev.config.defaultGateway === '10.0.0.2', 'a second line replaces the first, as one slot does',
    String(s.dev.config.defaultGateway));
  ok(cfg(s) === 'ip default-gateway 10.0.0.2', 'and only one line is printed', cfg(s));
}

section('10. A refused line leaves the box exactly as it was');
{
  const s = build();
  s.run('ip default-gateway 10.0.0.1');
  const before = (s.cli.run('show running-config').output || []).map(String).join('\n');
  const bad = [
    'ip default-gateway',
    'ip default-gateway 10.0.0.1 10.0.0.2',
    'ip default-gateway 10.0.0.1 frobnicate',
    'no ip default-gateway frobnicate',
    'no ip default-gateway 10.9.9.9',
    'no ip default-gateway 10.0.0.1 10.0.0.2'
  ];
  let same = true;
  for (const line of bad) {
    s.run(line);
    const now = (s.cli.run('show running-config').output || []).map(String).join('\n');
    if (now !== before) same = false;
  }
  ok(same, 'six refused spellings, six identical running-configs', cfg(s));
  const table = s.run('show ip route');
  ok(/Default gateway is 10\.0\.0\.1/.test(table), 'the box still has its gateway', table);
}

section('11. The help key in the undo position names the address the undo reads');
{
  const s = build();
  s.run('ip default-gateway 10.0.0.1');
  const before = cfg(s);
  const bare = s.run('no ip default-gateway ?');
  ok(/^% "\?" is the help key, not a value: `no ip default-gateway \[<address>\]`/.test(bare),
    'the sentence shows the address slot the undo now reads', bare);
  ok(/or the one named when it is the one the box holds/.test(bare),
    'and says the undo compares the address it is given', bare);
  ok(/nothing was cleared/.test(bare), 'and that asking for help changed nothing', bare);
  ok(!/`no ip default-gateway` clears/.test(bare),
    'it no longer describes the one-word undo that never read its argument', bare);
  const named = s.run('no ip default-gateway 10.0.0.1 ?');
  ok(named === bare, 'the same sentence when the key follows the address the box holds', named);
  ok(s.dev.config.defaultGateway === '10.0.0.1' && cfg(s) === before,
    'the gateway survived both help lines', cfg(s));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
