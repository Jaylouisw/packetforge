'use strict';
// The `max` slot of `traceroute`: a keyword with no number is a short line, not a wrong value (#2052).
//
// #2053 swept the console for the shape `% Invalid ...: (none)` - a value slot validated while empty, with the
// placeholder (none) printed where the operator would have typed something - and made those branches answer
// `% Incomplete command: <syntax>` instead, which is the vendor's own row for "You did not enter all the
// keywords or values required by this command" (Command Reference, IOS XE 17.15.x, Catalyst 9300, "Using the
// Command-Line Interface", Table 3; the same table in 15.2(7)E and 17.15.x;
// research/empty-value-slot-is-incomplete.md).
//
// The hop cap kept a branch of its own and survived that sweep with both halves of the defect:
//
//   r1#traceroute 10.0.3.9 max        -> % Invalid hop limit: "max" needs a number from 1 to 255
//   r1#traceroute 10.0.3.9 max 2 max  -> % the hop limit was given twice (max 2, then max (none))
//
// The first calls a hop limit nobody typed an invalid one; the second prints (none) back at the operator and is
// the only % line in the console that starts in lower case. Both are this run's question.
//
// What is locked here:
//
//   1. `max` with nothing after it is `% Incomplete command`, and it names the missing half;
//   2. so is a *second* `max` with nothing after it - `max 2 max` - because the parser reads left to right and
//      stops at the value it never got, before any question of a double arises;
//   3. a second `max` that does carry a readable number is the double this console refuses, in the shape the
//      neighbouring `ping` uses (`% Count given twice: "3" and "repeat 2"`), quoting the two spellings
//      actually typed rather than a placeholder;
//   4. a second `max` whose number is unreadable reports *that number*, not the double: the value fault is the
//      one the operator can act on, and hiding it behind "given twice" would hide the typo;
//   5. every one of these lines is refused before a probe is sent, and every % line starts with a capital;
//   6. the refusals touch nothing: a capped walk afterwards still walks exactly the hops it asks for, and a bare
//      `traceroute` still answers `% Incomplete command: traceroute <address|name> [max <1-255>]`.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ✓ ' + msg); }
  else { failed++; console.log('  ✗ ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function eq(actual, expected, msg) {
  ok(actual === expected, msg + ' (expected ' + JSON.stringify(expected) +
    ', got ' + JSON.stringify(actual) + ')');
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices'));
function spec(model) { return catalog.find(function (x) { return x.model === model; }); }

// host --R1--R2-- server: three routed hops, so a two-hop cap is visibly short of the destination.
function bench() {
  const topo = new Topology();
  const pc = topo.addDevice(spec('generic-pc'));
  const r1 = topo.addDevice(spec('generic-router'));
  const r2 = topo.addDevice(spec('generic-router'));
  const srv = topo.addDevice(spec('generic-pc'));
  topo.connect(pc.id, 'eth0', r1.id, 'Gi0/0');
  topo.connect(r1.id, 'Gi0/1', r2.id, 'Gi0/0');
  topo.connect(r2.id, 'Gi0/1', srv.id, 'eth0');
  const sim = new Simulator(topo);
  const cfg = function (dev, cmds) {
    return runCommands(dev, topo, sim, ['enable', 'configure terminal'].concat(cmds));
  };
  cfg(pc, ['interface eth0', 'ip address 10.0.1.1 255.255.255.0', 'exit',
    'ip default-gateway 10.0.1.254', 'exit']);
  cfg(r1, ['interface Gi0/0', 'ip address 10.0.1.254 255.255.255.0', 'exit',
    'interface Gi0/1', 'ip address 10.0.2.1 255.255.255.0', 'exit',
    'ip route 10.0.3.0 255.255.255.0 10.0.2.2', 'exit']);
  cfg(r2, ['interface Gi0/0', 'ip address 10.0.2.2 255.255.255.0', 'exit',
    'interface Gi0/1', 'ip address 10.0.3.1 255.255.255.0', 'exit',
    'ip route 10.0.1.0 255.255.255.0 10.0.2.1', 'exit']);
  cfg(srv, ['interface eth0', 'ip address 10.0.3.9 255.255.255.0', 'exit',
    'ip default-gateway 10.0.3.1', 'exit']);
  return { topo: topo, pc: pc, r1: r1, r2: r2, srv: srv, sim: sim };
}
function run(env, cmd) {
  return runCommands(env.pc, env.topo, env.sim, ['enable', cmd]).lines;
}
function last(lines) { return lines[lines.length - 1]; }
function probesOf(env) {
  return env.sim.events.filter(function (e) { return e.type === 'traceroute-probe'; }).length;
}

const INCOMPLETE = '% Incomplete command: traceroute <address|name> max <1-255>';

section('1. A `max` with no number is the short line, not a wrong value');
{
  const b = bench();
  const lines = run(b, 'traceroute 10.0.3.9 max');
  eq(last(lines), INCOMPLETE, '`traceroute <target> max` names the half that is missing');
  ok(!/% Invalid hop limit/.test(lines.join('\n')), 'it is not called an invalid hop limit any more');
  ok(!/\(none\)/.test(lines.join('\n')), 'and no placeholder nobody typed is quoted back');
  ok(lines.join('\n').indexOf('Type escape sequence to abort') === -1, 'the walk never starts');
  ok(/^% [A-Z]/.test(last(lines)), 'the sentence is capitalised like every other % line');
  eq(probesOf(b), 0, 'no probe left the box');
}

section('2. A second `max` with no number is the same short line');
{
  const b = bench();
  const lines = run(b, 'traceroute 10.0.3.9 max 2 max');
  eq(last(lines), INCOMPLETE, '`max 2 max` stops at the value the parser never got');
  ok(!/\(none\)/.test(lines.join('\n')), 'and (none) is not printed back at the operator');
  ok(!/given twice/.test(lines.join('\n')), 'it is not called a double: only one number is on the line');
  ok(lines.join('\n').indexOf('Type escape sequence to abort') === -1, 'the walk never starts');
  eq(probesOf(b), 0, 'no probe left the box');
}

section('3. Two readable caps are the double, in the shape `ping` uses');
{
  const b = bench();
  const twice = run(b, 'traceroute 10.0.3.9 max 2 max 3');
  eq(last(twice), '% Hop limit given twice: "max 2" and "max 3" (traceroute <address|name> [max <1-255>])',
    'the sentence names both caps, in the order they were typed');
  ok(/^% Hop limit given twice/.test(last(twice)), 'and starts with a capital, like % Count given twice');
  ok(!/\(none\)/.test(twice.join('\n')), 'with no placeholder in it');
  ok(twice.join('\n').indexOf('Type escape sequence to abort') === -1, 'and no walk is sent');
  const backwards = run(b, 'traceroute 10.0.3.9 max 3 max 2');
  eq(last(backwards), '% Hop limit given twice: "max 3" and "max 2" (traceroute <address|name> [max <1-255>])',
    'the caps are quoted in the order typed, not sorted');
  eq(probesOf(b), 0, 'neither line sent a probe');
}

section("4. An unreadable number after the second `max` is that number's own fault");
{
  const b = bench();
  eq(last(run(b, 'traceroute 10.0.3.9 max 2 max abc')),
    '% Hop limit must be a whole number from 1 to 255 (asked for abc)',
    'a word keeps the invalid-value sentence, naming the word typed');
  eq(last(run(b, 'traceroute 10.0.3.9 max 2 max 0')),
    '% Hop limit must be a whole number from 1 to 255 (asked for 0)',
    'so does a zero, below the vendor range');
  eq(last(run(b, 'traceroute 10.0.3.9 max 2 max 256')),
    '% Hop limit must be a whole number from 1 to 255 (asked for 256)',
    'and a 256, above it');
  eq(probesOf(b), 0, 'none of the three sent a probe');
}

section('5. A single bad value, and a bare `traceroute`, are unchanged');
{
  const b = bench();
  eq(last(run(b, 'traceroute 10.0.3.9 max abc')),
    '% Hop limit must be a whole number from 1 to 255 (asked for abc)', '`max abc` keeps its sentence');
  eq(last(run(b, 'traceroute 10.0.3.9 max 0')),
    '% Hop limit must be a whole number from 1 to 255 (asked for 0)', '`max 0` is out of range, not incomplete');
  eq(last(run(b, 'traceroute 10.0.3.9 5')),
    '% Unrecognized "5" (traceroute <address|name> [max <1-255>])', 'a stray word is still refused by name');
  eq(last(run(b, 'traceroute')), '% Incomplete command: traceroute <address|name> [max <1-255>]',
    'a bare `traceroute` keeps the sentence #2053 gave it');
}

section('6. Nothing the refusals touched leaks into the next walk');
{
  const b = bench();
  const capped = run(b, 'traceroute 10.0.3.9 max 2');
  const rows = capped.filter(function (l) { return /^ +[0-9]+  /.test(l); });
  eq(rows.length, 2, '`max 2` still walks exactly two hops after the refused lines');
  eq(capped.filter(function (l) { return /destination not reached/.test(l); })[0],
    '% destination not reached after 2 hops', 'and says so in one line');
  const full = run(b, 'traceroute 10.0.3.9');
  ok(full.join('\n').indexOf('10.0.3.9') !== -1, 'a bare trace still reaches the destination');
  ok(full.join('\n').indexOf('destination not reached') === -1, 'with no summary line');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
