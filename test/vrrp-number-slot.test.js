'use strict';
// A VRID is a number the operator types, and a VRRP line must use that number or none.
//
// The console read the VRID with `parseInt`, which stops at the first character that is not a digit. So
// `vrrp 12abc ip 10.0.0.5` configured a group 12 nobody had typed and answered "VRRP group 12 on Gi0/0 owns
// 10.0.0.5" - a receipt naming a number that was not in the line - and `show vrrp`, the running config and the
// saved lab all carried it from then on. `vrrp 1e1` became group 1, `vrrp 2.5` group 2, `vrrp +9` group 9.
//
// The `no` spelling was worse: `no vrrp 7abc` matched group 7 and deleted it - one mistyped keystroke taking a
// virtual gateway off the wire, with a receipt ("VRRP group 7 removed") about a number the operator never
// wrote. A refusal that removes something is the failure the ACL direction slot had (#1207) and the VLAN id had
// (#1409), and the rule is the same one: a number is digits and nothing else.
//
// The same lines dropped the word after a setting without a mention: `vrrp 7 ip 10.0.0.7 junk` applied the
// address, `vrrp 7 priority 50 junk` set the priority, `no vrrp 7 preempt junk` disabled preemption - each one
// silent about `junk`. A word in a slot the syntax does not have is now named, and the line is not applied.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const ROUTER = catalog.filter(function (s) { return s.model === 'generic-router'; })[0];
const PORT = 'Gi0/0';

function session() {
  const t = new Topology();
  const dev = t.addDevice(ROUTER, 'r1');
  const cli = new CliSession(dev, t, new Simulator(t));
  const run = function (cmds) {
    const lines = [];
    for (const c of cmds) {
      const r = cli.run(c);
      for (const l of ((r && r.output) || [])) lines.push(String(l));
    }
    return lines;
  };
  run(['enable', 'configure terminal', 'interface ' + PORT, 'ip address 10.0.0.1 255.255.255.0']);
  return { dev: dev, cli: cli, run: run };
}
function groups(dev) { return Array.isArray(dev.config.vrrp) ? dev.config.vrrp : []; }
function group(dev, vrid) {
  return groups(dev).filter(function (g) { return g.vrid === vrid; })[0] || null;
}

console.log('A word is not a VRID, and nothing is configured from one:');
{
  for (const typed of ['12abc', '1e1', '2.5', '+9', '0x10', 'vrid']) {
    const s = session();
    const out = s.run(['vrrp ' + typed + ' ip 10.0.0.5']);
    ok(/^% /.test(out[0] || ''), 'vrrp ' + typed + ' ip ... is refused', out[0]);
    ok((out[0] || '').indexOf('"' + typed + '"') !== -1, 'and the refusal quotes "' + typed + '"', out[0]);
    ok(groups(s.dev).length === 0, 'and no group is configured', JSON.stringify(groups(s.dev)));
  }
  const s = session();
  const zero = s.run(['vrrp 0 ip 10.0.0.5']);
  ok(/^% Invalid virtual router id "0"/.test(zero[0] || ''), 'vrid 0 is still out of range', zero[0]);
  const big = s.run(['vrrp 256 ip 10.0.0.5']);
  ok(/^% Invalid virtual router id "256"/.test(big[0] || ''), 'vrid 256 is still out of range', big[0]);
  const gone = s.run(['vrrp 12abc priority 90']);
  ok(/^% Invalid virtual router id "12abc"/.test(gone[0] || ''),
    'a word in the number slot is refused before a setting is looked at', gone[0]);
  ok(groups(s.dev).length === 0, 'with nothing configured', JSON.stringify(groups(s.dev)));
}

console.log('\nA number in the slot still works, including the whole 1-255 range:');
{
  const s = session();
  const seven = s.run(['vrrp 7 ip 10.0.0.7']);
  ok(seven[0] === 'VRRP group 7 on ' + PORT + ' owns 10.0.0.7', 'vrrp 7 ip 10.0.0.7 is accepted', seven[0]);
  ok(group(s.dev, 7) !== null, 'and group 7 exists', JSON.stringify(groups(s.dev)));
  const low = s.run(['vrrp 1 ip 10.0.0.1']);
  ok(low[0] === 'VRRP group 1 on ' + PORT + ' owns 10.0.0.1', 'vrid 1 is accepted', low[0]);
  const high = s.run(['vrrp 255 ip 10.0.0.255']);
  ok(high[0] === 'VRRP group 255 on ' + PORT + ' owns 10.0.0.255', 'vrid 255 is accepted', high[0]);
  ok(group(s.dev, 255) !== null, 'and group 255 exists', JSON.stringify(groups(s.dev)));
}

console.log('\nThe priority is read the same way:');
{
  const s = session();
  s.run(['vrrp 7 ip 10.0.0.7']);
  const bad = s.run(['vrrp 7 priority 50abc']);
  ok(/^% Invalid priority "50abc"/.test(bad[0] || ''), 'vrrp 7 priority 50abc is refused', bad[0]);
  ok((group(s.dev, 7) || {}).priority === 100, 'and the priority stays at its default', String((group(s.dev, 7) || {}).priority));
  const high = s.run(['vrrp 7 priority 254']);
  ok(high[0] === 'VRRP group 7 priority 254', 'priority 254 is accepted', high[0]);
  ok((group(s.dev, 7) || {}).priority === 254, 'and stored', String((group(s.dev, 7) || {}).priority));
  const over = s.run(['vrrp 7 priority 255']);
  ok(/^% Invalid priority "255"/.test(over[0] || ''), 'priority 255 is still refused (1-254)', over[0]);
  ok((group(s.dev, 7) || {}).priority === 254, 'and the ceiling is left where it was', String((group(s.dev, 7) || {}).priority));
}

console.log('\nA word after the address or after a setting is named, not dropped:');
{
  const s = session();
  const ipJunk = s.run(['vrrp 7 ip 10.0.0.7 junk']);
  ok(/^% Unexpected word "junk": vrrp <vrid> ip <address>/.test(ipJunk[0] || ''),
    'vrrp 7 ip 10.0.0.7 junk names "junk"', ipJunk[0]);
  ok(groups(s.dev).length === 0, 'and configures no group', JSON.stringify(groups(s.dev)));
  s.run(['vrrp 7 ip 10.0.0.7']);
  const pre = s.run(['vrrp 7 preempt junk']);
  ok(/^% Unexpected word "junk": vrrp <vrid> preempt/.test(pre[0] || ''), 'vrrp 7 preempt junk names "junk"', pre[0]);
  ok((group(s.dev, 7) || {}).preempt === true, 'and preemption is unchanged', String((group(s.dev, 7) || {}).preempt));
  const prio = s.run(['vrrp 7 priority 50 junk']);
  ok(/^% Unexpected word "junk": vrrp <vrid> priority/.test(prio[0] || ''),
    'vrrp 7 priority 50 junk names "junk"', prio[0]);
  ok((group(s.dev, 7) || {}).priority === 100, 'and the priority is unchanged', String((group(s.dev, 7) || {}).priority));
  const timers = s.run(['vrrp 7 timers advertise 3 junk']);
  ok(/^% Unexpected word "junk": vrrp <vrid> timers advertise/.test(timers[0] || ''),
    'vrrp 7 timers advertise 3 junk names "junk"', timers[0]);
  ok((group(s.dev, 7) || {}).advertSec === 1, 'and the interval stays at 1 s', String((group(s.dev, 7) || {}).advertSec));
}

console.log('\nno vrrp with a word in the VRID slot removes nothing:');
{
  const s = session();
  s.run(['vrrp 7 ip 10.0.0.7', 'vrrp 7 priority 150']);
  const typo = s.run(['no vrrp 7abc']);
  ok(/^% Invalid virtual router id "7abc"/.test(typo[0] || ''), 'no vrrp 7abc is refused', typo[0]);
  ok(groups(s.dev).length === 1, 'and group 7 is still there', JSON.stringify(groups(s.dev)));
  ok(/no group was removed/.test(typo[0] || ''), 'the refusal says nothing was removed', typo[0]);
  const dotted = s.run(['no vrrp 7.0']);
  ok(/^% Invalid virtual router id "7.0"/.test(dotted[0] || ''), 'no vrrp 7.0 is refused too', dotted[0]);
  ok(groups(s.dev).length === 1, 'and the group is still there', JSON.stringify(groups(s.dev)));
  const bare = s.run(['no vrrp']);
  ok(/^% Incomplete command/.test(bare[0] || ''), 'no vrrp with no number is short, not wrong', bare[0]);
  ok(groups(s.dev).length === 1, 'and removes nothing', JSON.stringify(groups(s.dev)));
  const junkUndo = s.run(['no vrrp 7 preempt junk']);
  ok(/^% Unexpected word "junk": no vrrp <vrid> preempt/.test(junkUndo[0] || ''),
    'no vrrp 7 preempt junk names "junk"', junkUndo[0]);
  ok((group(s.dev, 7) || {}).preempt === true, 'and preemption is untouched', String((group(s.dev, 7) || {}).preempt));
  const prioUndo = s.run(['no vrrp 7 priority now']);
  ok(/^% Unexpected word "now": no vrrp <vrid> priority/.test(prioUndo[0] || ''),
    'no vrrp 7 priority now names "now"', prioUndo[0]);
  ok((group(s.dev, 7) || {}).priority === 150, 'and the priority is untouched', String((group(s.dev, 7) || {}).priority));
  s.run(['vrrp 7 timers advertise 4', 'no vrrp 7 timers advertise']);
  const timerUndo = s.run(['no vrrp 7 timers advertise now']);
  ok(/^% Unexpected word "now": no vrrp <vrid> timers advertise/.test(timerUndo[0] || ''),
    'no vrrp 7 timers advertise now names "now"', timerUndo[0]);
  ok((group(s.dev, 7) || {}).advertSec === 1, 'and the interval is still the default', String((group(s.dev, 7) || {}).advertSec));
}

console.log('\nThe forms that do have their slots keep working:');
{
  const s = session();
  s.run(['vrrp 7 ip 10.0.0.7', 'vrrp 7 priority 150', 'vrrp 7 timers advertise 3']);
  const prio = s.run(['no vrrp 7 priority']);
  ok(prio[0] === 'VRRP group 7 priority reset to 100', 'no vrrp 7 priority resets the default', prio[0]);
  const timers = s.run(['no vrrp 7 timers advertise']);
  ok(timers[0] === 'VRRP group 7 advertises every 1 s', 'no vrrp 7 timers advertise resets the interval', timers[0]);
  const pre = s.run(['no vrrp 7 preempt']);
  ok(pre[0] === 'VRRP group 7 preempt disabled', 'no vrrp 7 preempt disables preemption', pre[0]);
  const bare = s.run(['no vrrp 7']);
  ok(bare[0] === 'VRRP group 7 removed from ' + PORT, 'the bare no vrrp 7 still removes the group', bare[0]);
  ok(groups(s.dev).length === 0, 'and nothing is left behind', JSON.stringify(groups(s.dev)));
}

console.log('\nA saved config still pastes back:');
{
  const s = session();
  s.run(['vrrp 42 ip 10.0.0.42', 'vrrp 42 priority 150', 'no vrrp 42 preempt', 'end']);
  const text = s.run(['show running-config']).join('\n');
  const topo = new Topology();
  const fresh = topo.addDevice(ROUTER, 'r2');
  const cli = new CliSession(fresh, topo, new Simulator(topo));
  const replayed = [];
  for (const line of ['enable', 'configure terminal'].concat(text.split('\n'))) {
    const r = cli.run(line);
    for (const l of ((r && r.output) || [])) replayed.push(String(l));
  }
  const rejected = replayed.filter(function (l) { return /^%/.test(l); });
  ok(rejected.length === 0, 'every line of the printed config is accepted back', JSON.stringify(rejected.slice(0, 3)));
  ok(group(fresh, 42) !== null, 'and group 42 survives the paste', JSON.stringify(groups(fresh)));
  ok(group(fresh, 42) && group(fresh, 42).priority === 150, 'with its priority',
    group(fresh, 42) ? String(group(fresh, 42).priority) : 'no group');
}

console.log('\n' + (failed ? '\u2717 ' : '\u2713 ') + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
