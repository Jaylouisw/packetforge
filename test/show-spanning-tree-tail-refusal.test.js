'use strict';
// `show spanning-tree detail` is a command a Catalyst has, and this console answered it by saying the command
// does not take the word - then named no command that does print the tree.
//
// The words after `show spanning-tree` are views: `detail` (the per-port sentences, `Port 14
// (GigabitEthernet0/0/7) of VLAN0001 is alternate blocking`, research/show-spanning-tree-aging-time.md),
// `active` and `bridge` (2960-X 15.2(6)E Layer 2 command reference, same note), `vlan <id>` (the 4500 and 2960-X
// transcripts in research/stp-mode-default.md and stp-port-table-cost-column.md), `interface <port>`
// (research/port-channel-path-cost.md), `mst <n>` (research/show-spanning-tree-aging-time.md's "what would settle
// the rest"), `root`. This console keeps one of those views, so the refusal has to say the view is missing rather
// than the word, and it has to name a command the reader can type into the session that printed it.
//
// What it said instead, for every word and for a word no box takes:
//
//   sw1#show spanning-tree detail
//   % show spanning-tree does not take "detail": this device's tree is reported - the Interface column names the
//   port each row is about
//
// Two lies in one line: a box does take `detail`, and nothing in the answer is a command. The rule is #1403's -
// a refusal names what it does print - and the pasteability rule: a command a view prints is typeable back.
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

// A live triangle, so the plain command has a real tree to print and a refusal is only ever about the word.
const t = new Topology();
for (const id of ['sw1', 'sw2', 'sw3']) t.addDevice(pick('generic-switch'), id);
t.addDevice(pick('ISR 4331'), 'r1');
t.connect('sw1', 'Fa0/1', 'sw2', 'Fa0/1');
t.connect('sw2', 'Fa0/2', 'sw3', 'Fa0/1');
t.connect('sw3', 'Fa0/2', 'sw1', 'Fa0/2');
const sim = new Simulator(t);
sim.computeStp();

function run(devId, cmd) {
  return new CliSession(t.getDevice(devId), t, sim).run(cmd).output.map(String);
}
function say(devId, cmd) { return run(devId, cmd).join('\n'); }

// The pasteability gate: every command the answer puts in backticks is typed back into the same device, and a
// command a session can accept does not answer with a `%` line.
function commandsIn(text) {
  const out = [];
  const re = /`([^`]+)`/g;
  let m;
  while ((m = re.exec(text)) !== null) out.push(m[1]);
  return out;
}
// The heads a line in this session can start with; a noun or a quoted phrase in the prose is not a command and
// is never typed back at a console.
const COMMAND_HEADS = ['show ', 'no ', 'interface ', 'spanning-tree', 'vlan ', 'mac ', 'ip ', 'ipv6 ', 'lldp '];
function isCommand(cmd) {
  return COMMAND_HEADS.some(function (h) { return cmd.indexOf(h) === 0; });
}
function untypeable(devId, text) {
  return commandsIn(text).filter(function (cmd) {
    // Ordinary control flow, not an exemption: this filter only picks the command-shaped strings out of the
    // sentence so a piece of prose is not run as a line of configuration.
    if (!isCommand(cmd)) return false;
    return run(devId, cmd).some(function (l) { return /^%/.test(l); });
  });
}

console.log('The plain command still prints the tree:');
{
  const out = say('sw1', 'show spanning-tree');
  ok(out.indexOf('VLAN0001') !== -1, '`show spanning-tree` prints the VLAN block', out.slice(0, 120));
}

console.log('\nA view this console has no form of is named as a view, not as a word the command lacks:');
const VIEWS = ['detail', 'vlan 10', 'interface Fa0/1', 'root', 'bridge', 'summary', 'active', 'mst 0'];
for (const tail of VIEWS) {
  const typed = 'show spanning-tree ' + tail;
  const out = say('sw1', typed);
  ok(out.indexOf('does not take') === -1, '`' + typed + '` is not refused as a word the command lacks', out);
  ok(out.indexOf(typed) !== -1, 'the refusal repeats the command as typed', out);
  ok(commandsIn(out).length > 0, 'the refusal names a command to type', out);
  ok(untypeable('sw1', out).length === 0, 'every command it names is typeable back',
    untypeable('sw1', out).join(' | '));
}

console.log('\nA word no box takes keeps the `does not take` sentence, with a command beside it:');
{
  const out = say('sw1', 'show spanning-tree flurbish');
  ok(out.indexOf('does not take "flurbish"') !== -1, 'the junk word is still refused by name', out);
  ok(out.indexOf('`show spanning-tree`') !== -1, 'and the answer names the command that prints the tree', out);
  ok(untypeable('sw1', out).length === 0, 'which is typeable back', untypeable('sw1', out).join(' | '));
}

console.log('\nOn a device that runs no tree, the named command is the one that says so:');
{
  const out = say('r1', 'show spanning-tree detail');
  ok(out.indexOf('does not take') === -1, 'a router is not told the word is un-takeable', out);
  const named = commandsIn(out).filter(function (c) { return c === 'show spanning-tree'; });
  ok(named.length === 1, 'the refusal names `show spanning-tree` once', out);
  ok(say('r1', 'show spanning-tree').indexOf('No spanning tree instance exists.') !== -1,
    'and that command answers with the box\'s own line', say('r1', 'show spanning-tree'));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
