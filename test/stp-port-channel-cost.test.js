'use strict';
// What a bundle of ports charges the spanning tree, and which part of that is a published number.
//
// Cisco says the cost of a port-channel comes from the port-channel's bandwidth, which is the sum of the
// *active* member interfaces' bandwidths - "the bandwidth of the Port-channel interface is automatically
// updated to the sum of bandwidths of the active member interfaces" (community.cisco.com/t5/switching/
// cost-stp-for-etherchannel/td-p/2401310), and the tree only reconverges when that bandwidth changes
// (Catalyst 3750 config guide, Configuring EtherChannels). A Catalyst 9600 running the long method prints
// `Po1 Desg FWD 10000` beside `Po2 Desg FWD 20000` on the same box, so two members cost half of one
// (cisco.com/c/en/us/support/docs/lan-switching/spanning-tree-protocol-stp-8021d/221588-change-of-
// etherchannel-member-interface.pdf).
//
// The short-method arithmetic - the method this model runs, Cisco's default ("Command Default: short") - is now
// a published row rather than an inference. Cisco's community answer prints the GEC table for `N x 1 Gbps`
// (community.cisco.com/t5/switching/etherchannel-and-stp/m-p/1543217):
//
//   members   1    2    3    4    5    6    7    8
//   short     4    3    2    2    2    2    2    1
//   long   20000 10000 6666 5000 4000 3333 2857 2500
//
// and a live IOS XE 17.18.2 capture agrees at both ends of it: `Po1 ... FWD 3` for two 1 Gb members, and
// "Eight 1G links bundled show as cost 1" (pinglabz.com/etherchannel-spanning-tree). The long column also
// matches the 10,000 a Catalyst 9600 prints for a two-member bundle (doc 221588), so the two columns are one
// table and not two guesses.
//
// This model divided a member's cost by the member count: 2 at two members, 1 at three - numbers no box prints,
// and the 2 contradicted the row above. It now divides by sqrt(members), which reproduces all eight published
// rows. That divisor is a *fit* to the table, not a vendor formula, so the figures this file pins are the
// published row for 1 Gb members; research/port-channel-path-cost.md says which part is quoted and which is
// derived.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const SWITCH = catalog.filter(function (s) { return s.model === 'generic-switch'; })[0];

// Two switches, `members` live 1 Gb cables between them, all in channel-group 1. Returns the port-channel's
// entry in the elected tree as the near switch sees it.
function bundle(members, shutLast) {
  const t = new Topology();
  t.addDevice(SWITCH, 's1');
  t.addDevice(SWITCH, 's2');
  const cmds = ['configure terminal'];
  for (let i = 1; i <= members; i++) {
    t.connect('s1', 'Fa0/' + i, 's2', 'Fa0/' + i);
    cmds.push('interface Fa0/' + i, 'channel-group 1 mode active');
  }
  if (shutLast) cmds.push('interface Fa0/' + members, 'shutdown');
  cmds.push('end');
  const sim = new Simulator(t);
  for (const id of ['s1', 's2']) runCommands(t.getDevice(id), t, sim, cmds);
  sim.computeStp();
  return sim.stpResult.ports.s1;
}

console.log('');
console.log('a bundle is one port in the tree, not one port per member:');
{
  const ports = bundle(2);
  ok(Object.keys(ports).length === 1, 'two 1 Gb members appear as a single port',
    Object.keys(ports).join(','));
  ok(ports['lag-1'] !== undefined, 'and it is the logical port (lag-1)', Object.keys(ports).join(','));
  ok(ports['lag-1'].cost !== undefined, 'the tree carries a cost for the bundle',
    JSON.stringify(ports['lag-1']));
}

console.log('\nthe short table\'s own row, before any bundling:');
{
  const ports = bundle(1);
  ok(ports['lag-1'].cost === 4, 'a single 1 Gb member costs 4 - the vendor\'s short row',
    String(ports['lag-1'] && ports['lag-1'].cost));
}

console.log('\nthe vendor\'s GEC row, member by member - 4, 3, 2, 2, 2, 2, 2, 1:');
{
  const published = [4, 3, 2, 2, 2, 2, 2, 1];
  const measured = [];
  for (let n = 1; n <= published.length; n++) measured.push(bundle(n)['lag-1'].cost);
  ok(measured.join(',') === published.join(','), 'every published row is printed (' +
    measured.join(',') + ')', measured.join(','));
  ok(measured[1] === 3, 'two 1 Gb members cost 3 - the capture\'s `Po1 ... FWD 3`, not half of 4',
    String(measured[1]));
  ok(measured[2] === 2 && measured[3] === 2, 'three and four members cost 2, not the table floor',
    measured[2] + '/' + measured[3]);
  ok(measured[7] === 1, 'eight members cost 1 - the capture\'s other end', String(measured[7]));
  // The direction the vendor's rule gives: a wider bundle never costs more, and only the last doubling
  // reaches the floor.
  let monotone = true;
  for (let i = 1; i < measured.length; i++) if (measured[i] > measured[i - 1]) monotone = false;
  ok(monotone, 'no bundle costs more than a narrower one (' + measured.join('>=') + ')');
  ok(measured.filter(function (c) { return c === 1; }).length === 1,
    'exactly one member count reaches the short table\'s floor of 1');
}

console.log('\nonly the members whose own link is up are counted:');
{
  const two = bundle(2)['lag-1'].cost;
  const twoPlusShut = bundle(3, true)['lag-1'].cost;
  ok(twoPlusShut === two, 'three members with one shut cost what two live members cost (' +
    two + ' vs ' + twoPlusShut + ')');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
