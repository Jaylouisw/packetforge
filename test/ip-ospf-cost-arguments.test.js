'use strict';
// `ip ospf cost` holds ONE argument, and this console read the line through `parseInt` and nothing else:
//
//   r1(config-if)#ip ospf cost 10 flurbish
//   OSPF cost 10 on Gi0/0/0                 <- the word after the cost went nowhere, and nothing said so
//   r1(config-if)#ip ospf cost 12abc
//   OSPF cost 12 on Gi0/0/0                 <- a token that is not a number set one
//   r1(config-if)#ip ospf cost
//   % Cost must be 1..65535                 <- a missing value answered as a range error
//   r1(config-if)#no ip ospf cost frobnicate
//   OSPF cost reset on Gi0/0/0              <- a typo destroyed the cost it was meant to name
//
// The vendor's syntax block has one slot and no second one:
//
//   ip ospf cost interface-cost
//   no ip ospf cost interface-cost
//
// "interface-cost  Unsigned integer value expressed as the link-state metric. It can be a value in the range
// from 1 to 65535." (Cisco IOS XE Catalyst SD-WAN Qualified Command Reference, IP Routing: OSPF Commands,
// `ip ospf cost`; the same block in the Cisco IOS IP Routing: OSPF Command Reference.) A missing value is the
// vendor's `% Incomplete command.` ("You did not enter all of the keywords or values required by this
// command."), not a range error. The sentences are this console's own (it prints no caret lines:
// research/parse-error-caret.md), in the surplus-word shape `ip default-gateway` uses.
//
// The one question left open is whether the `no` form's value must MATCH the cost in force: no transcript in
// hand shows a mismatched `no ip ospf cost`, so this file pins only what the line can be sure of - the word is
// validated, and a value that is the cost in force still resets it.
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
const ROUTER = catalog.filter(function (s) { return /ISR 4331/.test(s.model); })[0];

function build() {
  const dev = new Device('r1', ROUTER);
  const cli = new CliSession(dev, null, null);
  const run = function (line) { return (cli.run(line).output || []).map(String).join('\n'); };
  run('enable');
  run('configure terminal');
  run('ospf router-id 1.1.1.1');
  const port = Array.from(dev.interfaces.values())
    .filter(function (p) { return p.type === 'ethernet' && /^Gi0\/0\/0$/.test(p.name); })[0];
  run('interface ' + port.name);
  return { dev: dev, cli: cli, run: run, port: port };
}
function cost(s) {
  const ov = (s.dev.config.ospf.interfaces || []).filter(function (x) { return x.name === s.port.name; })[0];
  return ov && ov.cost;
}
function cfg(s) {
  return (s.cli.run('show running-config').output || []).map(String)
    .filter(function (l) { return /^\s+ip ospf cost /.test(l); }).map(function (l) { return l.trim(); })
    .join('|');
}

section('1. A word after the cost is refused, and nothing is stored');
{
  const s = build();
  const out = s.run('ip ospf cost 10 flurbish');
  ok(/^% ip ospf cost 10 flurbish takes one cost and nothing after it/.test(out),
    'the refusal is the surplus-word sentence, over the line as typed', out);
  ok(/the word "flurbish" was not used/.test(out), 'it quotes the word it did not use', out);
  ok(/1\.\.65535/.test(out), 'it states the range the cost is held to', out);
  ok(/the cost on Gi0\/0\/0 is still the rate's own 1 \(1G\)/.test(out),
    'and names the cost still in force', out);
  ok(cost(s) === undefined, 'no cost was stored', String(cost(s)));
  ok(cfg(s) === '', 'and running-config carries no cost line', cfg(s));
}

section('2. A token that is not an unsigned integer is refused, not truncated');
{
  for (const word of ['12abc', '1.5', '-1', '0x10', '1e3']) {
    const s = build();
    const out = s.run('ip ospf cost ' + word);
    ok(/^% Invalid cost "/.test(out), '`' + word + '` is refused as an invalid cost', out);
    ok(out.indexOf('"' + word + '"') !== -1, 'the refusal quotes "' + word + '"', out);
    ok(/unsigned integer/.test(out) && /1\.\.65535/.test(out),
      'it says the cost is an unsigned integer in 1..65535', out);
    ok(/the cost on Gi0\/0\/0 is still the rate's own 1 \(1G\)/.test(out),
      'and names the cost still in force', out);
    ok(cost(s) === undefined, 'nothing was stored', String(cost(s)));
  }
}

section('3. A bare positive line is incomplete, not out of range');
{
  const s = build();
  const out = s.run('ip ospf cost');
  ok(/^% Incomplete command/.test(out), 'the bare line answers `% Incomplete command`', out);
  ok(/ip ospf cost <1-65535>/.test(out), 'the sentence shows the slot it wanted', out);
  ok(/the cost on Gi0\/0\/0 is still the rate's own 1 \(1G\)/.test(out),
    'and names the cost still in force', out);
  ok(cost(s) === undefined, 'nothing was stored', String(cost(s)));
}

section('4. The whole range, and only the range, is accepted');
{
  const s = build();
  ok(/^OSPF cost 1 on Gi0\/0\/0$/.test(s.run('ip ospf cost 1')), 'the low edge 1 is accepted');
  ok(cost(s) === 1, 'and stored', String(cost(s)));
  ok(/^OSPF cost 65535 on Gi0\/0\/0$/.test(s.run('ip ospf cost 65535')), 'the high edge 65535 is accepted');
  ok(cost(s) === 65535, 'and stored', String(cost(s)));
  const above = s.run('ip ospf cost 65536');
  ok(/^% Cost must be 1\.\.65535/.test(above), '65536 is refused with the range', above);
  ok(/the cost on Gi0\/0\/0 is still 65535/.test(above), 'and the cost in force is named', above);
  ok(cost(s) === 65535, 'the accepted value survived the refusal', String(cost(s)));
  const zero = s.run('ip ospf cost 0');
  ok(/^% Cost must be 1\.\.65535/.test(zero), '0 is refused with the range', zero);
  ok(cost(s) === 65535, 'and nothing changed', String(cost(s)));
  ok(/^OSPF cost 25 on Gi0\/0\/0$/.test(s.run('ip ospf cost 25')), '25 is accepted');
  ok(cost(s) === 25, 'and stored', String(cost(s)));
  ok(cfg(s) === 'ip ospf cost 25', 'running-config prints the one cost line', cfg(s));
}

section('5. A repeated line is still a receipt, not a second setting');
{
  const s = build();
  s.run('ip ospf cost 25');
  const again = s.run('ip ospf cost 25');
  ok(/^OSPF cost 25 on Gi0\/0\/0$/.test(again), 'typing the same cost again reports it', again);
  ok(cfg(s) === 'ip ospf cost 25', 'and running-config still holds one line', cfg(s));
}

section('6. The undo reads its one word the same way');
{
  const s = build();
  s.run('ip ospf cost 25');
  const before = cfg(s);
  const typo = s.run('no ip ospf cost frobnicate');
  ok(/^% Invalid cost "frobnicate"/.test(typo), 'a word that is not a cost is refused', typo);
  ok(/the cost on Gi0\/0\/0 is still 25/.test(typo) && /nothing was reset/.test(typo),
    'the cost in force is named, and the sentence says nothing was reset', typo);
  ok(cost(s) === 25 && cfg(s) === before, 'the cost survived the typo', cfg(s));

  const decimal = s.run('no ip ospf cost 25.5');
  ok(/^% Invalid cost "25\.5"/.test(decimal), 'a decimal is refused too', decimal);
  ok(cost(s) === 25, 'and the cost survived it', String(cost(s)));

  const above = s.run('no ip ospf cost 70000');
  ok(/^% Cost must be 1\.\.65535/.test(above), 'an out-of-range value is refused', above);
  ok(/nothing was reset/.test(above), 'and the sentence says nothing was reset', above);
  ok(cost(s) === 25, 'the cost survived that too', String(cost(s)));

  const surplus = s.run('no ip ospf cost 25 flurbish');
  ok(/^% no ip ospf cost 25 flurbish takes one cost and nothing after it/.test(surplus),
    'a word after the named cost is refused', surplus);
  ok(/the word "flurbish" was not used/.test(surplus), 'quoting the surplus word', surplus);
  ok(cost(s) === 25, 'and the cost survived the surplus word', String(cost(s)));
}

section('7. The undo over the cost it names still resets it');
{
  const s = build();
  s.run('ip ospf cost 25');
  const out = s.run('no ip ospf cost 25');
  ok(/^OSPF cost reset on Gi0\/0\/0$/.test(out), 'the matching value resets the cost', out);
  ok(cost(s) === undefined, 'the cost is gone', String(cost(s)));
  ok(cfg(s) === '', 'and running-config carries no cost line', cfg(s));
  const bare = s.run('no ip ospf cost');
  ok(/is already the rate's own 1 \(1G\), nothing changed$/.test(bare),
    'and a bare undo over the derived cost still reports the state', bare);
}

section('8. Nine refused spellings, one unchanged running-config');
{
  const s = build();
  s.run('ip ospf cost 25');
  const before = (s.cli.run('show running-config').output || []).map(String).join('\n');
  const bad = [
    'ip ospf cost',
    'ip ospf cost 10 flurbish',
    'ip ospf cost 12abc',
    'ip ospf cost 0',
    'ip ospf cost 65536',
    'no ip ospf cost frobnicate',
    'no ip ospf cost 70000',
    'no ip ospf cost 25 flurbish',
    'no ip ospf cost 25.5'
  ];
  let same = true;
  for (const line of bad) {
    s.run(line);
    const now = (s.cli.run('show running-config').output || []).map(String).join('\n');
    if (now !== before) same = false;
  }
  ok(same, bad.length + ' refused spellings, ' + bad.length + ' identical running-configs', cfg(s));
  ok(cost(s) === 25, 'the cost is still the 25 that was set', String(cost(s)));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
