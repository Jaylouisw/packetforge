'use strict';
// `spanning-tree port-priority` is a command a box has, and this console called it an unknown word.
//
// A Catalyst takes two per-port spanning-tree tunables, `spanning-tree cost` and `spanning-tree port-priority`:
//
//   spanning-tree [{vlan vlan-id}] port-priority port-priority
//   "To configure an interface priority when two bridges tie for position as the root bridge, use the
//    spanning-tree port-priority command in interface configuration mode ... The port priority in increments of
//    sixteen. The range is 0 to 240. The default is 128."
//   Consolidated Platform Command Reference, Cisco IOS Release 15.2(6)E (Catalyst 2960-X), `spanning-tree port-priority`
//   https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15_2_6_e/command_reference/b_1526_2960x_cr.pdf
//
//   The same page set for the 2960/2960-S (15.2(2)E configuration guide) prints the same sentence with the same
//   0-240/16 range and the same default:
//   https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/15-2_2_e/configuration/guide/b_1522e_2960_2960c_2960s_2960sf_2960p_cg/m_1522e_layer2_stp_2960_2960s_cg.html
//
//   The older books print 0-224 in steps of 32 for the same command (Nexus 7000 Layer 2 command reference,
//   `spanning-tree port-priority`: "the range of valid values is from 0 to 224"), so the *range* is one of the
//   fields the images disagree about while the default (128) is not. research/stp-port-priority-refusal.md
//   records that split and why the refusal quotes the default and not the range.
//
// What the console did on `main` before this test: both forms fell through to the unknown-word sentence, and the
// `no` form's only named exit - `no spanning-tree` - clears the *bridge* priority:
//
//   sw1(config-if)#spanning-tree port-priority 16
//   % Unknown spanning-tree sub-command "port-priority": the only form is `spanning-tree priority <0-61440 in 4096 steps>`
//   sw1(config-if)#no spanning-tree port-priority
//   % Unknown spanning-tree sub-command "port-priority": the only form here is `no spanning-tree` (clears the
//     bridge priority), or `no spanning-tree priority`
//
// The model keeps no per-port priority (engine/stp.js:104), so the honest answer names the command, says it is
// not modelled, and states what did not change. These assertions pin that answer and the two things it must not
// do: call a real command unknown, and leave the bridge priority alone.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const SWITCH = catalog.filter(function (s) { return s.model === 'generic-switch'; })[0];
const CATALYST = catalog.filter(function (s) { return s.label === 'Catalyst 2960X-24TS-L'; })[0];

// Two switches cabled together, so a tree exists to report and the bridge priority can be read back.
function lab(spec) {
  const t = new Topology();
  const sw = t.addDevice(spec, 'sw1');
  if (spec === CATALYST) {
    const peer = t.addDevice(spec, 'sw2');
    t.connect('sw1', 'Gi1/0/1', 'sw2', 'Gi1/0/1');
    return { t: t, sim: new Simulator(t), sw: sw, peer: peer };
  }
  return { t: t, sim: new Simulator(t), sw: sw };
}

function run(env, cmds) {
  return runCommands(env.sw, env.t, env.sim, ['enable', 'configure terminal'].concat(cmds));
}

function said(env, cmds) {
  return (run(env, cmds).lines || []).map(String).filter(function (l) {
    return !/^[A-Za-z0-9.-]+[>#]/.test(l);
  }).join('\n');
}

function port(spec) {
  return spec === CATALYST ? 'Gi1/0/1' : 'FastEthernet0/1';
}

// The bridge priority the tree reports, as the extended number a box prints (priority + sys-id-ext 1).
function bridgePriority(env) {
  const out = (runCommands(env.sw, env.t, env.sim, ['enable', 'show spanning-tree']).lines || []).map(String);
  const line = out.filter(function (l) { return /^  Bridge ID  Priority/.test(l); })[0] || '';
  const m = line.match(/Priority\s+(\d+)/);
  return m ? Number(m[1]) : null;
}


console.log('');
console.log('On a port, `spanning-tree port-priority <n>` is answered as a command this console does not model:');
{
  const env = lab(CATALYST);
  const out = said(env, ['interface ' + port(CATALYST), 'spanning-tree port-priority 16']);
  ok(!/Unknown spanning-tree sub-command/.test(out), 'a real IOS sub-command is not called unknown', out);
  ok(/spanning-tree port-priority is not modelled/.test(out), 'it is named as not modelled', out);
  ok(/default 128/.test(out), 'and the port priority default a box uses is quoted', out);
  ok(/nothing was changed/.test(out), 'with the reassurance that nothing was written', out);
  ok(!/0-240|0-224/.test(out), 'no range is asserted: the images disagree about it (research/stp-port-priority-refusal.md)', out);
  ok(!/the only form is/.test(out), 'and the sentence no longer claims the command has one form', out);
  ok(/`spanning-tree priority <0-61440 in 4096 steps>`/.test(out),
    'the tunable that does exist is named with its range', out);
}

console.log('');
console.log('The `no` form does not point at the command that clears the bridge priority:');
{
  const env = lab(CATALYST);
  said(env, ['spanning-tree priority 4096']);
  const out = said(env, ['interface ' + port(CATALYST), 'no spanning-tree port-priority']);
  ok(!/Unknown spanning-tree sub-command/.test(out), 'the removal is not called an unknown word', out);
  ok(/nothing to remove/.test(out), 'it says there is nothing to remove', out);
  ok(!/`no spanning-tree` \(clears/.test(out),
    'and it does not offer `no spanning-tree`, which would clear the bridge priority', out);
  ok(/unchanged/.test(out), 'the sentence says the bridge priority is unchanged', out);
  ok(bridgePriority(env) === 4097, 'and the tree still reports the priority that was set', String(bridgePriority(env)));
}

console.log('');
console.log('At `(config)#` the command is refused for its mode, not for its existence:');
{
  const env = lab(CATALYST);
  const out = said(env, ['spanning-tree port-priority 16']);
  ok(!/Unknown spanning-tree sub-command/.test(out), 'not called unknown in global config either', out);
  ok(/belongs to an interface/.test(out), 'it says the command belongs to an interface', out);
  ok(/interface Gi1\/0\/1/.test(out), 'and names a port this device actually has', out);
  ok(!/not modelled/.test(out), 'and it does not claim the command is unmodelled at all', out);
  const removed = said(env, ['no spanning-tree port-priority']);
  ok(/belongs to an interface/.test(removed), 'the `no` form answers the same way', removed);
  ok(bridgePriority(env) === null || bridgePriority(env) === 32769,
    'and no bridge priority was written', String(bridgePriority(env)));
}

console.log('');
console.log('A port-priority attempt writes nothing, so the config and the election are untouched:');
{
  const env = lab(CATALYST);
  const out = said(env, ['interface ' + port(CATALYST), 'spanning-tree port-priority 16', 'exit',
    'show running-config']);
  ok(!/spanning-tree port-priority/.test(out.split('\n').slice(-30).join('\n')),
    'no interface block carries a port-priority line', out);
  ok(bridgePriority(env) === 32769, 'and the bridge keeps the default extended priority',
    String(bridgePriority(env)));
}

console.log('');
console.log('The unknown-word sentence still answers a word that really is not a command:');
{
  const env = lab(CATALYST);
  const out = said(env, ['interface ' + port(CATALYST), 'spanning-tree port-prioriti 16']);
  ok(/Unknown spanning-tree sub-command "port-prioriti"/.test(out), 'a misspelling is still quoted back', out);
}

console.log('');
console.log('The per-VLAN spelling keeps the sentence it already had:');
{
  const env = lab(CATALYST);
  const out = said(env, ['interface ' + port(CATALYST), 'spanning-tree vlan 1 port-priority 16']);
  ok(/runs one spanning tree, not one per VLAN/.test(out), 'the per-VLAN form still explains the one tree', out);
}

console.log('');
console.log('A different device, whose ports are named `1`..`28` gets its own first port in the example:');
{
  const env = lab(SWITCH);
  const out = said(env, ['spanning-tree port-priority 16']);
  ok(/belongs to an interface/.test(out), 'the mode sentence is the same', out);
  const first = env.sw.interfaces.keys().next().value;
  ok(out.indexOf('e.g. interface ' + first) !== -1,
    "and the port named is this device's own first port (" + first + ')', out);
}

console.log('');
if (failed) { console.error(failed + ' failed, ' + passed + ' passed'); process.exit(1); }
console.log('stp-port-priority-refusal: ' + passed + ' passed, 0 failed');
