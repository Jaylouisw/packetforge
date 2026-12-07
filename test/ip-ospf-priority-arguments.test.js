'use strict';
// `ip ospf priority` takes one slot, and the slot is an unsigned integer:
//
//   ip ospf priority <0-255>
//   no ip ospf priority <0-255>
//
// "0-255  Router priority" (Cisco IOS IP Routing: OSPF Command Reference, `ip ospf priority`,
// https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/iproute_ospf/command/iro-cr-book.html). 0 is a legal
// priority - "ineligible to become the designated router or backup designated router" - so the check cannot
// be written as `!v`, and the test below pins it.
//
// Both forms read the line wrong, in opposite directions:
//
//   r1(config-if)#no ip ospf priority frobnicate
//   OSPF priority reset to 1 on Gi0/0/0              <- a word that is not a priority cleared the setting
//   r1(config-if)#ip ospf priority 5abc
//   % Priority must be 0..255                        <- a range sentence that never quotes the token typed
//   r1(config-if)#ip ospf priority
//   % Priority must be 0..255                        <- the same range error about a line with no argument
//
// The first is a change nobody asked for; the second and third are refusals that describe the wrong thing.
// The vendor's parser answers the word at the caret (`% Invalid input detected at '^' marker.`) and the
// missing value with `% Incomplete command.` - "You did not enter all of the keywords or values required by
// this command." (Cisco IOS Software Basic Skills, Table A-3,
// https://www.cisco.com/en/US/docs/routers/access/800/850/software/configuration/guide/baskills.html). This
// console prints no caret lines (research/parse-error-caret.md), so each refusal is a sentence that quotes
// the word, states the range and names the priority still in force - the shape the sibling `ip ospf cost`
// branch already uses (test/ip-ospf-cost-arguments.test.js).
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
const ROUTER = catalog.filter(function (s) { return /^ISR 4331$/.test(s.model); })[0];
const PORT = 'Gi0/0/0';

function build() {
  const dev = new Device('r1', ROUTER);
  const cli = new CliSession(dev, null, null);
  const run = function (line) { return (cli.run(line).output || []).map(String).join('\n'); };
  run('enable');
  run('configure terminal');
  run('ospf router-id 1.1.1.1');
  run('interface ' + PORT);
  return { dev: dev, cli: cli, run: run };
}
function storedPriority(s) {
  const ov = (s.dev.config.ospf.interfaces || []).filter(function (x) { return x.name === PORT; })[0];
  return ov ? ov.priority : undefined;
}
function cfg(s) {
  return (s.cli.run('show running-config').output || []).map(String)
    .filter(function (l) { return /^\s*ip ospf priority /.test(l); }).join('|');
}

section('1. A word that is not a priority is refused, and the priority does not move');
{
  const s = build();
  s.run('ip ospf priority 42');
  for (const word of ['5abc', '+5', '0x10', '1e2', '1.5', 'abc', '-1']) {
    const out = s.run('ip ospf priority ' + word);
    ok(/^% Invalid priority "/.test(out), '`ip ospf priority ' + word + '` is refused as an invalid priority', out);
    ok(out.indexOf('"' + word + '"') !== -1, '  the refusal quotes the token as typed', out);
    ok(/0\.\.255/.test(out), '  and states the range', out);
    ok(/nothing changed/.test(out), '  and says nothing changed', out);
    ok(/is 42, configured/.test(out), '  naming the priority still in force', out);
  }
  ok(storedPriority(s) === 42, 'none of the seven stored a priority', String(storedPriority(s)));
  ok(cfg(s) === ' ip ospf priority 42', 'running-config still carries only the configured line', cfg(s));
}

section('2. A bare positive line is incomplete, not out of range');
{
  let s = build();
  const out = s.run('ip ospf priority');
  ok(/^% Incomplete command: ip ospf priority <0\.\.255>/.test(out),
    "a line with no priority is `% Incomplete command`, the vendor table's words for a missing value", out);
  ok(!/Priority must be/.test(out), 'and not a range error about a number nobody typed', out);
  ok(/the priority on Gi0\/0\/0 is 1, the default/.test(out), 'it names the priority the box is using', out);
  ok(storedPriority(s) === undefined, 'nothing was stored', String(storedPriority(s)));

  s = build();
  s.run('ip ospf priority 20');
  const after = s.run('ip ospf priority');
  ok(/the priority on Gi0\/0\/0 is 20, configured\)$/.test(after), 'and names a configured priority as configured', after);
  ok(storedPriority(s) === 20, 'the configured priority survived the incomplete line', String(storedPriority(s)));
}

section('3. A word past the priority is refused, not dropped');
{
  const s = build();
  const out = s.run('ip ospf priority 10 flurbish');
  ok(/^% ip ospf priority 10 takes one priority and nothing after it/.test(out),
    'the refusal is the surplus-word sentence, over the line as typed', out);
  ok(/the word "flurbish" was not used/.test(out), 'it quotes the word it did not use', out);
  ok(/is unchanged \(1, the default\)/.test(out), 'and says the setting did not move, naming what it holds', out);

  const two = s.run('ip ospf priority 10 two words');
  ok(/the word "two words" was not used/.test(two), 'several surplus words are quoted together, as typed', two);

  s.run('ip ospf priority 20');
  const after = s.run('ip ospf priority 30 flurbish');
  ok(/is unchanged \(20, configured\)/.test(after), 'the same refusal names a configured priority', after);
  ok(storedPriority(s) === 20, 'and the stored priority is still 20, not 30', String(storedPriority(s)));
}

section('4. The stated range is still the enforced range');
{
  const s = build();
  const high = s.run('ip ospf priority 256');
  ok(/^% Priority must be 0\.\.255/.test(high), '256 is refused, with the range in the sentence', high);
  ok(/nothing changed; the priority on Gi0\/0\/0 is 1, the default/.test(high),
    'and the range refusal names the priority still in force', high);
  ok(/^OSPF priority 0 on Gi0\/0\/0/.test(s.run('ip ospf priority 0')), '0 is accepted - it means never DR or BDR', '');
  ok(/not eligible/.test(s.run('ip ospf priority 0')), 'and says what it means', '');
  ok(/^OSPF priority 255 on Gi0\/0\/0$/.test(s.run('ip ospf priority 255')), '255 is accepted', '');
  const over = s.run('ip ospf priority 300');
  ok(/^% Priority must be 0\.\.255/.test(over), '300 is refused', over);
  ok(storedPriority(s) === 255, 'the refused value did not overwrite 255', String(storedPriority(s)));
}

section('5. The undo reads the one argument it documents');
{
  let s = build();
  const junk = s.run('no ip ospf priority frobnicate');
  ok(/^% Invalid priority "frobnicate"/.test(junk), '`no ip ospf priority frobnicate` is refused', junk);
  ok(/nothing changed/.test(junk), '  and says nothing changed', junk);

  s = build();
  s.run('ip ospf priority 42');
  const junk2 = s.run('no ip ospf priority frobnicate');
  ok(/^% Invalid priority "frobnicate"/.test(junk2), 'the same refusal over a configured priority', junk2);
  ok(/is 42, configured/.test(junk2), '  which names the priority it did not touch', junk2);
  ok(storedPriority(s) === 42, 'the typo did not clear the priority it was meant to name', String(storedPriority(s)));
  ok(cfg(s) === ' ip ospf priority 42', 'and running-config still prints it', cfg(s));

  const extra = s.run('no ip ospf priority 42 extra');
  ok(/^% no ip ospf priority takes one priority and nothing after it/.test(extra),
    "a word past the undo's priority is refused", extra);
  ok(/the word "extra" was not used/.test(extra), '  quoting the word', extra);
  ok(storedPriority(s) === 42, 'and the priority is still 42', String(storedPriority(s)));

  const high = s.run('no ip ospf priority 300');
  ok(/^% Priority must be 0\.\.255/.test(high), "the undo's priority has the same range the positive form has", high);
  ok(storedPriority(s) === 42, 'still 42', String(storedPriority(s)));

  const bare = s.run('no ip ospf priority');
  ok(/^OSPF priority reset to 1 on Gi0\/0\/0$/.test(bare), 'the bare undo still resets', bare);
  ok(storedPriority(s) === undefined, 'and the override is gone', String(storedPriority(s)));
  ok(/is already 1 \(the default\)/.test(s.run('no ip ospf priority')),
    'a second bare undo over nothing still reports the state', s.run('no ip ospf priority'));
}

section('6. A good line still lands, and still says so');
{
  const s = build();
  ok(/^OSPF priority 25 on Gi0\/0\/0$/.test(s.run('ip ospf priority 25')), '`ip ospf priority 25` is accepted', '');
  ok(storedPriority(s) === 25, 'and stored', String(storedPriority(s)));
  ok(/^\s+ip ospf priority 25$/m.test(cfg(s)), 'running-config prints the line the parser takes back', cfg(s));
  ok(/^OSPF priority 10 on Gi0\/0\/0$/.test(s.run('ip ospf priority 010')),
    '`010` is decimal 10, not octal', s.run('ip ospf priority 010'));
  ok(storedPriority(s) === 10, 'and 10 is what is stored', String(storedPriority(s)));
  const no = s.run('no ip ospf priority 10');
  ok(/^OSPF priority reset to 1 on Gi0\/0\/0$/.test(no), '`no ip ospf priority 10` resets (10 is a priority)', no);
}

console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ': ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
