'use strict';
// The words after `show lldp` are views of the protocol, and three refusals in this family called real views
// "words the command does not take" - two of them naming no command at all.
//
// A Catalyst takes five views under `show lldp` - `entry`, `errors`, `interface`, `neighbors`, `traffic` (2960-X
// 15.2(6)E Layer 2 command reference) - and two words after `neighbors`: `detail`, the per-neighbour block with
// `Chassis id`, `Port id` and `Time remaining` (research/lldp-hold-time-column.md), and a port, the filtered form
// (research/lldp-total-entries.md). This console prints the status block and the neighbour table and nothing else.
//
// What it said instead:
//
//   sw1#show lldp neighbors detail
//   % show lldp neighbors does not take "detail": every neighbour on every port is listed - the Local Intf
//   column says which port each one is on
//   sw1#show lldp traffic
//   % show lldp does not take "traffic": the status view takes no word - neighbours are `show lldp neighbors`
//   sw1#show lldp neighbors Gi0/1
//   % show lldp neighbors does not take "Gi0/1": every neighbour on every port is listed - the Local Intf column
//   says which port each one is on
//
// Two defects in each: a box does take the word, so the answer teaches something false about the reader's switch,
// and the first and third name no command a reader can type back into the session that printed them. The fix is
// the one #2082 made for `show spanning-tree` (#2088): a view is refused as a view, the commands that do answer
// are named, and a word no box takes keeps `does not take` with a command beside it. No new views are printed.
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

// One cable, so both views this console does print have something in them and a refusal is only ever about the
// word that was typed.
const t = new Topology();
const sw1 = t.addDevice(pick('generic-switch'), 'sw1');
const pc1 = t.addDevice(pick('generic-pc'), 'pc1');
t.connect('pc1', 'eth0', 'sw1', 'Fa0/1');
const sim = new Simulator(t);
sim.refreshNeighbours();

function run(cmd) { return new CliSession(t.getDevice('sw1'), t, sim).run(cmd).output.map(String); }
function say(cmd) { return run(cmd).join('\n'); }

// The pasteability gate: every command the answer puts in backticks is typed back into the same session, and a
// command the session accepts does not answer with a `%` line.
function commandsIn(text) {
  const out = [];
  const re = /`([^`]+)`/g;
  let m;
  while ((m = re.exec(text)) !== null) out.push(m[1]);
  return out;
}
const COMMAND_HEADS = ['show ', 'no ', 'interface ', 'lldp ', 'spanning-tree', 'vlan ', 'ip ', 'ipv6 ', 'mac '];
function isCommand(cmd) {
  return COMMAND_HEADS.some(function (h) { return cmd.indexOf(h) === 0; });
}
function untypeable(text) {
  return commandsIn(text).filter(function (cmd) {
    // Ordinary control flow, not an exemption: this filter only picks the command-shaped strings out of the
    // sentence so a piece of prose is not run as a line of configuration.
    if (!isCommand(cmd)) return false;
    return run(cmd).some(function (l) { return /^%/.test(l); });
  });
}

console.log('Both views this console prints still answer:');
{
  const status = say('show lldp');
  const table = say('show lldp neighbors');
  ok(/Global LLDP Information:/.test(status), '`show lldp` prints the status block', status.slice(0, 80));
  ok(/Total entries displayed: 1/.test(table), '`show lldp neighbors` prints the table', table.slice(-60));
}

console.log('\nAnd they answer on a router and a host, so the named commands are safe to type anywhere:');
{
  for (const model of ['ISR 4331', 'generic-pc']) {
    const rt = new Topology();
    rt.addDevice(pick(model), 'd1');
    const sim1 = new Simulator(rt);
    const runOn = function (cmd) {
      return new CliSession(rt.getDevice('d1'), rt, sim1).run(cmd).output.map(String);
    };
    const out = runOn('show lldp traffic');
    ok(out.length === 1 && /^% /.test(out[0]), model + ': the sibling view is still refused', out.join(' | '));
    ok(commandsIn(out.join('\n')).every(function (c) {
      return !isCommand(c) || !runOn(c).some(function (l) { return /^%/.test(l); });
    }), model + ': and every command it names answers here too', out.join(' | '));
  }
}

console.log('\nA view this console has no form of is named as a view, not as a word the command lacks:');
const SIBLINGS = ['traffic', 'entry', 'errors', 'interface'];
for (const word of SIBLINGS) {
  const typed = 'show lldp ' + word;
  const out = say(typed);
  ok(out.indexOf('does not take') === -1, '`' + typed + '` is not refused as a word the command lacks', out);
  ok(out.indexOf(typed) !== -1, 'the refusal repeats the command as typed', out);
  ok(out.indexOf('`show lldp`') !== -1 && out.indexOf('`show lldp neighbors`') !== -1,
    'and names both views this console does print', out);
  ok(untypeable(out).length === 0, 'every command it names is typeable back', untypeable(out).join(' | '));
}

console.log('\nThe two words after `neighbors` are views too:');
const NEIGHBOR_TAILS = ['detail', 'Fa0/1', 'Gi0/1', 'interface Fa0/1', 'interface Gi0/1', 'g0/1'];
for (const tail of NEIGHBOR_TAILS) {
  const typed = 'show lldp neighbors ' + tail;
  const out = say(typed);
  ok(out.indexOf('does not take') === -1, '`' + typed + '` is refused as a view, not as a word', out);
  ok(out.indexOf(typed) !== -1, 'the refusal repeats the command as typed', out);
  ok(out.indexOf('`show lldp neighbors`') !== -1, 'and names the command that prints the table', out);
  ok(untypeable(out).length === 0, 'which is typeable back', untypeable(out).join(' | '));
}

console.log('\nThe port shape is read, so a port is not called junk and junk is not called a port:');
{
  const port = say('show lldp neighbors Fa0/1');
  ok(/per-port form here/.test(port), 'a known port is refused as the per-port view', port);
  const detail = say('show lldp neighbors detail');
  ok(/per-neighbour form here/.test(detail), '`detail` is refused as the per-neighbour view', detail);
  ok(/Local Intf/.test(detail), 'and the answer says where the per-port fact already is', detail);
}

console.log('\nA word no box takes keeps the `does not take` sentence, with a command beside it:');
for (const pair of [['show lldp flurbish', 'flurbish'], ['show lldp neighbors zzz', 'zzz']]) {
  const out = say(pair[0]);
  ok(out.indexOf('does not take "' + pair[1] + '"') !== -1,
    '`' + pair[0] + '` still refuses the junk word by name', out);
  ok(commandsIn(out).length > 0, 'and the answer names a command', out);
  ok(untypeable(out).length === 0, 'which is typeable back', untypeable(out).join(' | '));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
