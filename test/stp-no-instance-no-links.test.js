'use strict';
// `show spanning-tree` on a switch whose VLAN has no operational link: the box's one line, not a header over a
// sentence of this console's own (#1970).
//
// A Catalyst brings a VLAN's spanning-tree instance up only when at least one of that VLAN's ports has a link in
// an operational state. Until then `show spanning-tree` answers exactly `No spanning tree instance exists.` -
// the same line an IOS router prints, and nothing else: no `VLAN0001`, no Root ID, no Bridge ID, no timers.
//
//   Switch# show spanning-tree
//   No spanning tree instance exists.
//
// (Cisco CCNP SWITCH 6.0 lab, every port shut; a brand-new 2960-X on 15.2(2)E3 in PVST mode; and an operator who
// had built the VLANs but not yet patched the trunks. research/stp-no-instance-wording.md has the three.)
//
// This console printed the full header and then `No ports are bridging: this device is not part of an L2 loop.`,
// which is a claim no box makes - and a false one, because spanning tree runs on a port whether or not the lab
// happens to contain a loop.
const path = require('path');
const { CliSession } = require('../engine/cli');
const { Topology } = require('../engine/topology');
const { Simulator } = require('../engine/simulator');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ✓ ' + msg); }
  else { failed++; console.error('  ✗ ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const pick = function (re) { return catalog.filter(function (s) { return re.test(s.model); })[0]; };
const SWITCH = pick(/^generic-switch$/);
const HOST = pick(/^Raspberry Pi 5$/);
const ROUTER = pick(/^ISR 4331$/);
const VENDOR_LINE = 'No spanning tree instance exists.';

function show(t, id, sim) {
  const cli = new CliSession(t.getDevice(id), t, sim);
  cli.run('enable');
  return (cli.run('show spanning-tree').output || []).map(String);
}

console.log('');
console.log('A bridge with no operational link has no instance to report');
{
  const t = new Topology();
  t.addDevice(SWITCH, 'sw1');
  const sim = new Simulator(t);
  sim.setRunTime(60000);
  sim.recomputeStp();
  const out = show(t, 'sw1', sim);
  ok(out.length === 1, 'the whole answer is one line', JSON.stringify(out));
  ok(out[0] === VENDOR_LINE, 'and the line is the box line', out[0]);
  const text = out.join('\n');
  ok(!/VLAN0001/.test(text), 'no VLAN header is printed over nothing', text);
  ok(!/Root ID|Bridge ID/.test(text), 'no root and no bridge ID', text);
  ok(!/Hello Time|Aging Time/.test(text), 'and none of the timers', text);
  ok(!/^Interface/m.test(text), 'no empty port table', text);
  ok(text.indexOf('%') === -1, 'the line is not a refusal: no percent prefix', text);
  ok(!/L2 loop/.test(text), 'and the old claim about a loop is gone', text);
  ok(!/No ports are bridging/.test(text), 'along with the sentence that carried it', text);
}

console.log('');
console.log('Every port shut by configuration reads the same as every port unplugged');
{
  const t = new Topology();
  t.addDevice(SWITCH, 'sw1');
  t.addDevice(HOST, 'h1');
  t.connect('sw1', 'Fa0/1', 'h1', 'eth0');
  const sim = new Simulator(t);
  sim.setRunTime(60000);
  sim.recomputeStp();
  ok(show(t, 'sw1', sim).length > 1, 'a cabled port gives the VLAN an instance, and the tree is printed');
  const cli = new CliSession(t.getDevice('sw1'), t, sim);
  cli.run('configure terminal');
  cli.run('interface Fa0/1');
  cli.run('shutdown');
  cli.run('end');
  const out = cli.run('show spanning-tree').output.map(String);
  ok(out.join('\n') === VENDOR_LINE, 'and closing that port takes the instance away again', out.join(' / '));
}

console.log('');
console.log('The one line is the whole report, and a link brings the tree back');
{
  const t = new Topology();
  t.addDevice(SWITCH, 'sw1');
  const sim = new Simulator(t);
  sim.setRunTime(0);
  sim.recomputeStp();
  ok(show(t, 'sw1', sim)[0] === VENDOR_LINE, 'nothing plugged in: the box line');
  t.addDevice(HOST, 'h1');
  t.connect('sw1', 'Fa0/1', 'h1', 'eth0');
  sim.setRunTime(60000);
  sim.recomputeStp();
  const out = show(t, 'sw1', sim);
  ok(out[0] === 'VLAN0001', 'one cable, and the tree appears', out[0]);
  ok(/This bridge is the root/.test(out.join('\n')), 'the one-bridge tree is its own root');
  ok(/Fa0\/1\s+Desg FWD/.test(out.join('\n')), 'with the cabled port forwarding');
  ok(out.join('\n') !== VENDOR_LINE, 'and the line is no longer the answer');
}

console.log('');
console.log('A box that is not a bridge answers the same line for its own reason');
{
  const t = new Topology();
  t.addDevice(ROUTER, 'r1');
  const sim = new Simulator(t);
  sim.setRunTime(60000);
  const out = show(t, 'r1', sim);
  ok(out.length === 1 && out[0] === VENDOR_LINE, 'a router still prints the one line', JSON.stringify(out));
}

console.log('');
console.log('A console with no simulator behind it still says it has not looked');
{
  const t = new Topology();
  t.addDevice(SWITCH, 'sw1');
  const cli = new CliSession(t.getDevice('sw1'), t, null);
  cli.run('enable');
  const out = (cli.run('show spanning-tree').output || []).map(String).join('\n');
  ok(/Not measured \(no simulation run\)/.test(out), 'the session-level sentence is kept for the session-level case', out);
  ok(out.indexOf(VENDOR_LINE) === -1, 'and it does not claim the lab has no instance', out);
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
