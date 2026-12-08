'use strict';
// The nine columns of `show vrrp`, and the two numbers in them that a reader compares against a box.
//
// This view printed a seven-column table of its own - `Interface Group Pri State Master Virtual IP
// Virtual MAC` - which is nobody's. A Catalyst prints
//
//   Interface          Grp Pri Time  Own Pre State   Master addr     Group addr
//   Fa0/1              1   110 3570       Y  Master  192.168.88.2    192.168.88.1
//   Fa0/1.4            4   100 3609       Y  Init    10.0.4.3        10.0.4.1
//
// (machine-recorded, spaces intact: ntc-templates
// tests/cisco_ios/show_vrrp_brief/cisco_ios_show_vrrp_brief.raw, whose .yml settles which cell each mark
// belongs to - `own: ""` beside `preempt: "Y"`). Nine fields at columns 0, 19, 23, 27, 33, 37, 41, 49 and
// 65, so the widths are 19, 4, 4, 6, 4, 4, 8, 16 and the rest of the line. There is no `Virtual MAC` here:
// a box prints the virtual MAC in the detail block (`Virtual MAC address is 0000.5e00.0101`), and the
// address stays visible in `show arp` (test/show-arp-vrrp-virtual-address.test.js).
// research/show-vrrp-brief-columns.md holds the captures.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function eq(got, want, msg) { ok(got === want, msg, JSON.stringify(got) + ' !== ' + JSON.stringify(want)); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const ROUTER = catalog.filter(function (s) { return /ASR 1001-X/.test(s.model); })[0];
const SWITCH = catalog.filter(function (s) { return s.model === 'generic-switch'; })[0];
const eth = function (d) {
  return [...d.interfaces.values()].filter(function (i) { return i.type === 'ethernet'; });
};

// The capture's own heading, byte for byte. Pinned as a literal so a width that drifts in the code cannot
// drift in the test with it.
const CAPTURE_HEADER = 'Interface          Grp Pri Time  Own Pre State   Master addr     Group addr';
// Where each field starts and ends, read off the capture. `group` runs to the end of the row.
const AT = { iface: [0, 19], grp: [19, 23], pri: [23, 27], time: [27, 33], own: [33, 37],
  pre: [37, 41], state: [41, 49], master: [49, 65], group: [65, 999] };
function fld(line, name) {
  const at = AT[name];
  return String(line).slice(at[0], at[1]).trim();
}
function rowFor(lines, vrid) {
  return lines.filter(function (l) { return fld(l, 'grp') === String(vrid); })[0] || '';
}
function show(dev, t, sim) {
  return ((new CliSession(dev, t, sim).run('show vrrp').output) || []).map(String);
}

// One router on a wire, five groups, so one table holds the priorities whose master-down intervals the
// captures print (200, 110, 100), the one whose figure only the rule gives (90), and one group advertising
// every three seconds.
function lab() {
  const t = new Topology();
  const r = t.addDevice(ROUTER, 'r1');
  const sw = t.addDevice(SWITCH, 'sw');
  t.connect('r1', eth(r)[0].name, 'sw', 'Fa0/1');
  const sim = new Simulator(t);
  const port = eth(r)[0].name;
  runCommands(r, t, sim, ['configure terminal', 'interface ' + port,
    'ip address 10.0.0.1 255.255.255.0',
    'vrrp 1 ip 10.0.0.251', 'vrrp 1 priority 200',
    'vrrp 2 ip 10.0.0.252', 'vrrp 2 priority 110',
    'vrrp 3 ip 10.0.0.253', 'vrrp 3 priority 100',
    'vrrp 4 ip 10.0.0.254', 'vrrp 4 priority 90',
    'vrrp 11 ip 10.0.0.250', 'vrrp 11 timers advertise 3',
    'end']);
  sim.computeVrrp();
  return { t: t, sim: sim, r: r, port: port, lines: show(r, t, sim) };
}

console.log('The heading is the box\'s, at the box\'s columns:');
{
  const L = lab();
  eq(L.lines[0], CAPTURE_HEADER, 'the header is the capture\'s output, byte for byte');
  eq(L.lines[0].indexOf('Own'), 33, 'Own starts at column 33');
  eq(L.lines[0].indexOf('Pre'), 37, 'Pre at 37');
  eq(L.lines[0].indexOf('State'), 41, 'State at 41');
  eq(L.lines[0].indexOf('Master addr'), 49, 'Master addr at 49');
  eq(L.lines[0].indexOf('Group addr'), 65, 'Group addr at 65');
  ok(L.lines.every(function (l) { return l === l.replace(/\s+$/, ''); }),
    'no row trails padding a terminal would never show');
}

console.log('');
console.log('Time is the master-down interval in milliseconds, truncated:');
{
  const L = lab();
  eq(fld(rowFor(L.lines, 1), 'time'), '3218', 'priority 200 prints 3218, not 3219 - the figure is truncated');
  eq(fld(rowFor(L.lines, 2), 'time'), '3570', 'priority 110 prints 3570');
  eq(fld(rowFor(L.lines, 3), 'time'), '3609', 'priority 100 prints 3609, the number every capture shows');
  // The ntc-templates fixture's priority-90 row prints 3570, the priority-110 figure. Its own four other rows
  // and both other captures agree with the arithmetic, so this asserts the rule's figure and says so: no
  // capture in hand shows this cell (research/show-vrrp-brief-columns.md, unresolved 6).
  eq(fld(rowFor(L.lines, 4), 'time'), '3648',
    'priority 90 prints the 3648 the rule gives - and no capture in hand shows this cell');
  eq(fld(rowFor(L.lines, 11), 'time'), '9609', 'a three-second advertisement puts the interval at 9609');
  const vrrpLib = require('../engine/vrrp');
  eq(String(Math.floor(vrrpLib.masterDownInterval({ priority: 200 }) * 1000)), fld(rowFor(L.lines, 1), 'time'),
    'and it is the election\'s own timer, to the millisecond');
}

console.log('');
console.log('Own, Pre and the state word:');
{
  const L = lab();
  eq(fld(rowFor(L.lines, 3), 'own'), '', 'a router that does not hold the group address prints no Own mark');
  eq(fld(rowFor(L.lines, 3), 'pre'), 'Y', 'and Y under Pre, because preemption is on by default');
  eq(fld(rowFor(L.lines, 3), 'state'), 'Master', 'the state word starts at column 41');
  eq(fld(rowFor(L.lines, 3), 'master'), '10.0.0.1', 'Master addr is the elected router\'s interface address');
  eq(fld(rowFor(L.lines, 3), 'group'), '10.0.0.253', 'and Group addr the virtual address');
  ok(!/[A-Za-z]/.test(fld(rowFor(L.lines, 3), 'master')),
    'never a device name - the cell is an address', fld(rowFor(L.lines, 3), 'master'));
}

console.log('');
console.log('The address owner is marked, and runs at 255:');
{
  const t = new Topology();
  const r = t.addDevice(ROUTER, 'r1');
  const sw = t.addDevice(SWITCH, 'sw');
  t.connect('r1', eth(r)[0].name, 'sw', 'Fa0/1');
  const sim = new Simulator(t);
  const port = eth(r)[0].name;
  runCommands(r, t, sim, ['configure terminal', 'interface ' + port,
    'ip address 10.0.0.9 255.255.255.0', 'vrrp 7 ip 10.0.0.9', 'end']);
  sim.computeVrrp();
  const row = rowFor(show(r, t, sim), 7);
  eq(fld(row, 'own'), 'Y', 'the router whose own address is the group address is marked Own');
  eq(fld(row, 'pri'), '255', 'and prints the priority the group votes with');
  eq(fld(row, 'group'), '10.0.0.9', 'with the address it holds as the group address');
}

console.log('');
console.log('Preemption off is an empty cell, and a shut group says why:');
{
  const t = new Topology();
  const r = t.addDevice(ROUTER, 'r1');
  const sw = t.addDevice(SWITCH, 'sw');
  t.connect('r1', eth(r)[0].name, 'sw', 'Fa0/1');
  const sim = new Simulator(t);
  const port = eth(r)[0].name;
  runCommands(r, t, sim, ['configure terminal', 'interface ' + port,
    'ip address 10.0.0.9 255.255.255.0', 'vrrp 8 ip 10.0.0.8', 'no vrrp 8 preempt', 'end']);
  sim.computeVrrp();
  const row = rowFor(show(r, t, sim), 8);
  eq(fld(row, 'pre'), '', 'no preemption prints no mark under Pre');
  eq(fld(row, 'state'), 'Master', 'and the group still runs');

  runCommands(r, t, sim, ['configure terminal', 'interface ' + port, 'shutdown', 'end']);
  sim.computeVrrp();
  const shut = rowFor(show(r, t, sim), 8);
  eq(fld(shut, 'state'), 'Init', 'a shut group reads Init');
  eq(fld(shut, 'master'), '-', 'with no invented master address');
}

console.log('');
console.log((failed ? '\u2717 ' : '\u2713 ') + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
