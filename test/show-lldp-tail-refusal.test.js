'use strict';
// `show lldp traffic` and `show lldp neighbors detail` are commands a Catalyst has, and this console answered
// both by saying the command does not take the word - so an operator was told their switch lacked a view it has.
//
// The 2960-X 15.2(6)E Layer 2 command reference lists five views under `show lldp` - `entry`, `errors`,
// `interface`, `neighbors`, `traffic` - and `show lldp neighbors` takes `detail` (the per-neighbour block,
// `Chassis id` / `Port id` / `Time remaining`, research/lldp-hold-time-column.md) and `interface <port>` (the
// filtered table, research/lldp-total-entries.md). This console prints two of those seven forms, so a word it
// does not print has to be refused as a *view* it does not print, not as a word the command cannot take.
//
// What it said instead:
//
//   sw1#show lldp traffic
//   % show lldp does not take "traffic": the status view takes no word - neighbours are `show lldp neighbors`
//
//   sw1#show lldp neighbors detail
//   % show lldp neighbors does not take "detail": every neighbour on every port is listed - the Local Intf
//   column says which port each one is on
//
// The second sentence is also untypeable: it ends in prose about a column. This is #1403's rule (a refusal names
// what it does print) plus the pasteability rule (#2088, #2091): a command the answer names is typed back into
// the device that printed it.
const path = require('path');
const { Topology } = require('../engine/topology');
const { Simulator } = require('../engine/simulator');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const pick = function (m) { return catalog.filter(function (s) { return s.model === m; })[0]; };

// One cable between two switches, so the neighbour table has a row and a refusal is only ever about the word.
const t = new Topology();
t.addDevice(pick('generic-switch'), 'sw1');
t.addDevice(pick('generic-switch'), 'sw2');
t.connect('sw1', 'Fa0/1', 'sw2', 'Fa0/1');
t.addDevice(pick('generic-pc'), 'pc1');
t.connect('pc1', 'eth0', 'sw1', 'Fa0/2');
const sim = new Simulator(t);
sim.computeStp();
sim.setRunTime(1000);
sim.refreshNeighbours();                 // the call a board makes when a cable is plugged in

function run(cmd) {
  return new CliSession(t.getDevice('sw1'), t, sim).run(cmd).output.map(String);
}
function say(cmd) { return run(cmd).join('\n'); }

// The pasteability gate: every command the answer puts in backticks is typed back, and a command this session
// accepts does not answer with a `%` line.
function commandsIn(text) {
  const out = [];
  const re = /`([^`]+)`/g;
  let m;
  while ((m = re.exec(text)) !== null) out.push(m[1]);
  return out;
}
const COMMAND_HEADS = ['show ', 'no ', 'interface ', 'lldp ', 'ip ', 'ipv6 '];
function isCommand(cmd) {
  return COMMAND_HEADS.some(function (h) { return cmd.indexOf(h) === 0; });
}
function untypeable(text) {
  return commandsIn(text).filter(function (cmd) {
    // Ordinary control flow, not an exemption: this sorts prose from command-shaped strings; nothing is skipped.
    if (!isCommand(cmd)) return false;
    return run(cmd).some(function (l) { return /^%/.test(l); });
  });
}

console.log('The two views this console prints are still printed:');
{
  const status = say('show lldp');
  ok(status.indexOf('Global LLDP Information:') === 0, '`show lldp` prints the status block', status.split('\n')[0]);
  ok(status.indexOf('Status: ACTIVE') !== -1, 'with the protocol state in it', status);
  const table = say('show lldp neighbors');
  ok(table.indexOf('Device ID') !== -1, '`show lldp neighbors` prints the table header', table.split('\n')[0]);
  ok(table.indexOf('pc1') !== -1, 'and the neighbour it heard', table);
}

console.log('\nA `show lldp` view is refused as a view this console does not print, not as a word not taken:');
// `interface` carries its own per-port wording; the counter and entry views share one sentence.
const STATUS_VIEWS = ['traffic', 'errors', 'entry', 'interface Fa0/1'];
for (const tail of STATUS_VIEWS) {
  const typed = 'show lldp ' + tail;
  const out = say(typed);
  ok(out.indexOf('does not take') === -1, '`' + typed + '` is not refused as a word the command lacks', out);
  ok(out.indexOf(typed) !== -1, 'the refusal repeats the command as typed', out);
  ok(out.indexOf('does not print') !== -1 || out.indexOf('form here') !== -1,
    'it says the view is one this console does not print', out);
  ok(commandsIn(out).length > 0, 'it names a command to type', out);
  ok(untypeable(out).length === 0, 'every command it names is typeable back', untypeable(out).join(' | '));
  ok(out.indexOf('Global LLDP Information:') === -1, 'and it does not print the status block as if it had', out);
  ok(out.split('\n').length === 1, 'it is one line, not a table with a sentence on top', out);
}

console.log('\nA `show lldp neighbors` view is refused the same way:');
const NEIGHBOUR_VIEWS = ['detail', 'interface Fa0/1'];
for (const tail of NEIGHBOUR_VIEWS) {
  const typed = 'show lldp neighbors ' + tail;
  const out = say(typed);
  ok(out.indexOf('does not take') === -1, '`' + typed + '` is not refused as a word the command lacks', out);
  ok(out.indexOf(typed) !== -1, 'the refusal repeats the command as typed', out);
  ok(out.indexOf('has no ' + (tail.indexOf('interface') === 0 ? 'per-port' : 'detail') + ' form here') !== -1,
    'it names the form this console has none of', out);
  ok(commandsIn(out).length > 0, 'it names a command to type', out);
  ok(untypeable(out).length === 0, 'which is typeable back', untypeable(out).join(' | '));
  ok(out.indexOf('Device ID') === -1, 'and it does not print the table under a `%` line', out);
}

console.log('\nA word no box takes keeps the `does not take` sentence, with a command beside it:');
{
  const out = say('show lldp flurbish');
  ok(out.indexOf('does not take "flurbish"') !== -1, 'the junk word at `show lldp` is refused by name', out);
  ok(out.indexOf('`show lldp`') !== -1, 'and the answer names the command that prints the status block', out);
  ok(untypeable(out).length === 0, 'which is typeable back', untypeable(out).join(' | '));
}
{
  // A bare port is not the filtered form - the box wants `interface <port>` - so it keeps the refusal, but the
  // answer now names a command instead of trailing off into a column description.
  const out = say('show lldp neighbors Fa0/1');
  ok(out.indexOf('does not take "Fa0/1"') !== -1, 'a bare port is still refused by name', out);
  ok(out.indexOf('`show lldp neighbors`') !== -1, 'and the answer names the command that prints every row', out);
  ok(untypeable(out).length === 0, 'which is typeable back', untypeable(out).join(' | '));
}

console.log('\nThe abbreviation that already worked is untouched:');
{
  const out = say('show lldp nei');
  ok(/^Capability codes:/.test(out), '`show lldp nei` still reaches the neighbour table', out.split('\n')[0]);
  const shorter = say('show lldp n');
  ok(/^Capability codes:/.test(shorter), 'and so does `show lldp n`', shorter.split('\n')[0]);
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
