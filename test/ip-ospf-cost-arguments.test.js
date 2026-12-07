'use strict';
// `ip ospf cost` takes one slot, and the slot is an unsigned integer:
//
//   ip ospf cost interface-cost
//   no ip ospf cost interface-cost
//
// "interface-cost  Unsigned integer value expressed as the link-state metric. It can be a value in the range
// from 1 to 65535." (Cisco IOS XE Catalyst SD-WAN Qualified Command Reference, IP Routing: OSPF Commands,
// `ip ospf cost`,
// https://www.cisco.com/c/en/us/td/docs/routers/sdwan/command/iosxe/qualified-cli-command-reference-guide/m-ip-ospf-commands.html
// ; the same block, same wording, in the Cisco IOS IP Routing: OSPF Command Reference, `ip ospf cost`,
// https://www.dcc.fc.up.pt/~rprior/1920/AR/CiscoDocs/iro-cr-book.pdf).
//
// The branch behind it read the line three wrong ways at once, and each one stored a number nobody typed:
//
//   r1(config-if)#ip ospf cost 10 flurbish
//   OSPF cost 10 on Gi0/0/0                        <- the surplus word went nowhere, and nothing said so
//   r1(config-if)#ip ospf cost 12abc
//   OSPF cost 12 on Gi0/0/0                        <- parseInt stops at the first non-digit; "12abc" is no cost
//   r1(config-if)#ip ospf cost
//   % Cost must be 1..65535                        <- a *range* error about a line with no argument at all
//
// A real box answers the first two with `% Invalid input detected at '^' marker.` at the bad token and the
// third with `% Incomplete command.` - "You did not enter all of the keywords or values required by this
// command." (Cisco IOS Software Basic Skills, Table A-3,
// https://www.cisco.com/en/US/docs/routers/access/800/850/software/configuration/guide/baskills.html). This
// console prints no caret lines (research/parse-error-caret.md), so both refusals are sentences that name the
// word and say the setting did not move, in the surplus-word shape `speed 100 <word>` and `switchport mode
// trunk <word>` already use.
//
// research/ip-ospf-cost-argument.md records what is capture, what is inference, and the half left open: what
// the `no` form does with a valid cost that differs from the one in force.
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
function storedCost(s) {
  const ov = (s.dev.config.ospf.interfaces || []).filter(function (x) { return x.name === PORT; })[0];
  return ov ? ov.cost : undefined;
}
function cfg(s) {
  return (s.cli.run('show running-config').output || []).map(String)
    .filter(function (l) { return /^\s*ip ospf cost /.test(l); }).join('|');
}

section('1. A word after the cost is refused, and the cost does not move');
{
  let s = build();
  const out = s.run('ip ospf cost 10 flurbish');
  ok(/^% ip ospf cost 10 takes one cost and nothing after it/.test(out),
    'the refusal is the surplus-word sentence, over the line as typed', out);
  ok(/the word "flurbish" was not used/.test(out), 'it quotes the word it did not use', out);
  ok(/the cost on Gi0\/0\/0 is unchanged/.test(out), 'and says the setting did not move', out);
  ok(/1, the rate's own at 1G/.test(out), 'naming the cost the box is actually using', out);
  ok(storedCost(s) === undefined, 'no cost was stored', String(storedCost(s)));
  ok(cfg(s) === '', 'and running-config carries no ip ospf cost line', cfg(s));

  s = build();
  s.run('ip ospf cost 20');
  const after = s.run('ip ospf cost 30 flurbish');
  ok(/^% ip ospf cost 30 takes one cost and nothing after it/.test(after),
    'the same refusal with a cost already configured', after);
  ok(/is unchanged \(20, configured\)/.test(after), 'the sentence names the cost still in force', after);
  ok(storedCost(s) === 20, 'and the stored cost is still 20, not 30', String(storedCost(s)));
  ok(/^\s+ip ospf cost 20$/m.test(cfg(s)), 'running-config still prints ip ospf cost 20', cfg(s));
}

section('2. A token glued to a number is refused, because it is not that number');
{
  const s = build();
  for (const word of ['12abc', '0x20', '65536x', '1e3', '-5', '1.5']) {
    const out = s.run('ip ospf cost ' + word);
    ok(/^% Invalid cost "/.test(out), '`ip ospf cost ' + word + '` is refused as an invalid cost', out);
    ok(out.indexOf('"' + word + '"') !== -1, '  the refusal quotes the token as typed', out);
    ok(/1-65535/.test(out), '  and states the range', out);
    ok(/nothing changed/.test(out), '  and says nothing changed', out);
  }
  ok(storedCost(s) === undefined, 'none of the six stored a cost', String(storedCost(s)));
  ok(cfg(s) === '', 'running-config is still empty of ip ospf cost', cfg(s));
  // `0x20` was already refused (parseInt reads 0); the interesting one is the prefix case, which used to be
  // accepted as the digits in front of the junk.
  const glued = s.run('ip ospf cost 12abc');
  ok(!/OSPF cost 12 on/.test(glued), '`12abc` is not read as 12 any more', glued);
}

section('3. A leading zero is still a decimal number, not octal');
{
  const s = build();
  const out = s.run('ip ospf cost 010');
  ok(/^OSPF cost 10 on Gi0\/0\/0$/.test(out), '`ip ospf cost 010` is cost 10, which is what it prints', out);
  ok(storedCost(s) === 10, 'and 10 is what is stored', String(storedCost(s)));
}

section('4. A bare line is incomplete, not out of range');
{
  let s = build();
  const out = s.run('ip ospf cost');
  ok(/^% Incomplete command: ip ospf cost <1-65535>/.test(out),
    'a line with no cost is `% Incomplete command`, the vendor table\'s words for a missing value', out);
  ok(!/Cost must be/.test(out), 'and not a range error about a number nobody typed', out);
  ok(/the cost on Gi0\/0\/0 is 1, the rate's own/.test(out), 'the sentence says which cost the box uses', out);
  ok(storedCost(s) === undefined, 'nothing was stored', String(storedCost(s)));

  s = build();
  s.run('ip ospf cost 20');
  const after = s.run('ip ospf cost');
  ok(/the cost on Gi0\/0\/0 is 20, configured\)$/.test(after), 'and names a configured cost as configured', after);
  ok(storedCost(s) === 20, 'the configured cost survived the incomplete line', String(storedCost(s)));
}

section('5. The stated range is still the enforced range');
{
  const s = build();
  ok(/^% Cost must be 1\.\.65535/.test(s.run('ip ospf cost 0')), '0 is refused, with the range in the sentence',
    s.run('ip ospf cost 0'));
  ok(/^OSPF cost 1 on Gi0\/0\/0$/.test(s.run('ip ospf cost 1')), '1 is accepted', '');
  ok(/^OSPF cost 65535 on Gi0\/0\/0$/.test(s.run('ip ospf cost 65535')), '65535 is accepted', '');
  const high = s.run('ip ospf cost 65536');
  ok(/^% Cost must be 1\.\.65535/.test(high), '65536 is refused', high);
  ok(/nothing changed; the cost on Gi0\/0\/0 is 65535, configured/.test(high),
    'and the range refusal names the cost that is still in force', high);
  ok(storedCost(s) === 65535, 'the refused high value did not overwrite 65535', String(storedCost(s)));
}

section('6. The undo reads the one argument it documents');
{
  let s = build();
  const junk = s.run('no ip ospf cost frobnicate');
  ok(/^% Invalid cost "frobnicate"/.test(junk), '`no ip ospf cost frobnicate` is refused', junk);
  ok(/nothing changed/.test(junk), '  and says nothing changed', junk);

  s = build();
  s.run('ip ospf cost 20');
  const junk2 = s.run('no ip ospf cost frobnicate');
  ok(/^% Invalid cost "frobnicate"/.test(junk2), 'the same refusal over a configured cost', junk2);
  ok(/is 20, configured/.test(junk2), '  which names the cost it did not touch', junk2);
  ok(storedCost(s) === 20, 'the typo did not clear the cost it was meant to name', String(storedCost(s)));

  const extra = s.run('no ip ospf cost 20 extra');
  ok(/^% no ip ospf cost takes one cost and nothing after it/.test(extra),
    'a word past the undo\'s cost is refused', extra);
  ok(/the word "extra" was not used/.test(extra), '  quoting the word', extra);
  ok(storedCost(s) === 20, 'and the cost is still 20', String(storedCost(s)));

  const bare = s.run('no ip ospf cost');
  ok(/^OSPF cost reset on Gi0\/0\/0$/.test(bare), 'the bare undo still resets', bare);
  ok(storedCost(s) === undefined, 'and the override is gone', String(storedCost(s)));
  ok(/is already the rate's own 1 \(1G\), nothing changed/.test(s.run('no ip ospf cost')),
    'a second bare undo over nothing still reports the state', s.run('no ip ospf cost'));
}

section('7. A good line still lands, and still says so');
{
  const s = build();
  ok(/^OSPF cost 25 on Gi0\/0\/0$/.test(s.run('ip ospf cost 25')), '`ip ospf cost 25` is accepted', '');
  ok(storedCost(s) === 25, 'and stored', String(storedCost(s)));
  ok(/^\s+ip ospf cost 25$/m.test(cfg(s)), 'running-config prints it', cfg(s));
  const no = s.run('no ip ospf cost 25');
  ok(/^OSPF cost reset on Gi0\/0\/0$/.test(no), '`no ip ospf cost 25` resets (the value it names is a cost)', no);
}

section('8. The undo\'s cost has the same range the positive form has');
{
  const s = build();
  s.run('ip ospf cost 20');
  const zero = s.run('no ip ospf cost 0');
  ok(/^% Cost must be 1\.\.65535/.test(zero), '`no ip ospf cost 0` is refused, not applied', zero);
  ok(/is 20, configured/.test(zero), 'and names the cost still in force', zero);
  ok(storedCost(s) === 20, 'the cost is still 20', String(storedCost(s)));
  const high = s.run('no ip ospf cost 65536');
  ok(/^% Cost must be 1\.\.65535/.test(high), '`no ip ospf cost 65536` is refused too', high);
  ok(storedCost(s) === 20, 'still 20', String(storedCost(s)));
}

console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ': ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);
