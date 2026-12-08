'use strict';
// The `Pri` column of `show ip ospf neighbor` on a point-to-point link.
//
// A p2p link elects no DR and no BDR, and IOS fills the priority cell with the value the election
// did not use - `0` - rather than with the one the far port's Hello carried. This console printed
// the Hello's value there (1 by default, or whatever `ip ospf priority` set), so a serial link that
// a real box reports as `2.2.2.2  0  FULL/ -` read `2.2.2.2  1  FULL/ -` here: the one row an
// operator checks first when a serial circuit misbehaves, disagreeing with the box beside it.
//
// The evidence, and the split in it, is in research/ospf-p2p-neighbor-pri.md: IOS XE 17.12 prints 0
// beside a Hello that still carries 1 (networklessons' capture shows both), the ntc-templates raw
// capture prints 0 on three p2p interfaces at once, and the one capture in hand that prints 1 is
// IOS 12.2(27) from 2007 - a version whose own community thread shows the two ends of one link
// disagreeing (0 at one end, 1 at the other).
//
// What is asserted here is therefore two facts at once: the printed cell is 0, and the record under
// it still carries the far port's real priority - the number `ip ospf priority` set, which is what
// the election on a broadcast segment would use. A change that zeroed the record instead of the cell
// would put `0` under both ends of every serial link and break the election test that reads it,
// which is exactly the kind of fix a test has to be able to tell apart.
const { loadCatalog } = require('../devices/registry');
const { Topology } = require('../engine/topology');
const { Simulator } = require('../engine/simulator');
const cliModule = require('../engine/cli');
const CliSession = cliModule.CliSession || cliModule;

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
const ROOT = require('path').join(__dirname, '..');
const specs = loadCatalog(ROOT + '/devices').filter(function (s) { return !s.error; });
const ISR = specs.find(function (s) { return /2811/.test(s.model); });
const ROUTER = specs.find(function (s) { return /^ISR 4331$/.test(s.model); }) ||
  specs.find(function (s) { return /ISR 4331/.test(s.model); });

function sess(t, id, sim) { return new CliSession(t.getDevice(id), t, sim || null); }
function configure(t, id, cmds) {
  const s = sess(t, id);
  const out = [];
  ['enable', 'configure terminal'].concat(cmds).forEach(function (c) {
    out.push(((s.run(c) || {}).output || []).join(' '));
  });
  return out.filter(Boolean).join('\n');
}
function show(t, sim, id, cmd) { return ((sess(t, id, sim).run(cmd) || {}).output || []).join('\n'); }
function rowOf(text, name) {
  return text.split('\n').filter(function (l) { return l.trim().indexOf(name + ' ') === 0; })[0] || '';
}
// The Pri cell is right-aligned in three columns ending at 19 (the vendor's own widths, measured off
// the ntc raw capture - research/ospf-neighbor-table-layout.md). Read it by position, because a row
// whose priority shifted a digit would still "contain" a zero.
function priCell(row) { return row.slice(16, 19); }

// a1 --- a2 over a serial line: OSPF's default network type there is point-to-point.
function serialLab(extra) {
  const t = new Topology();
  t.addDevice(ISR, 'a1');
  t.addDevice(ISR, 'a2');
  configure(t, 'a1', ['interface Se0/0/0', 'ip address 10.9.0.1 255.255.255.0', 'clock rate 64000']);
  configure(t, 'a2', ['interface Se0/0/0', 'ip address 10.9.0.2 255.255.255.0']);
  t.connect('a1', 'Se0/0/0', 'a2', 'Se0/0/0', { mediaId: 'serial-v35' });
  configure(t, 'a1', ['ospf router-id 1.1.1.1'].concat((extra && extra.a1) || []));
  configure(t, 'a2', ['ospf router-id 2.2.2.2'].concat((extra && extra.a2) || []));
  return t;
}
function broadcastLab(extra) {
  const t = new Topology();
  t.addDevice(ROUTER, 'b1');
  t.addDevice(ROUTER, 'b2');
  t.connect('b1', 'Gi0/0/0', 'b2', 'Gi0/0/0', { mediaId: '1000base-t', speedMbps: 1000 });
  const addr = function (dev, port, ip) {
    const i = t.getDevice(dev).interfaces.get(port);
    i.ip = ip; i.mask = '255.255.255.0';
  };
  addr('b1', 'Gi0/0/0', '10.1.0.1');
  addr('b2', 'Gi0/0/0', '10.1.0.2');
  configure(t, 'b1', ['ospf router-id 1.1.1.1'].concat((extra && extra.b1) || []));
  configure(t, 'b2', ['ospf router-id 2.2.2.2'].concat((extra && extra.b2) || []));
  return t;
}

console.log('');
console.log('A point-to-point neighbour prints 0 in the Pri column, whatever its Hello carried:');
{
  const t = serialLab();
  const sim = new Simulator(t);
  sim.computeOspf();
  const table = show(t, sim, 'a1', 'show ip ospf neighbor');
  const row = rowOf(table, '2.2.2.2');
  ok(/^Neighbor ID\s+Pri\s+State\s+Dead Time\s+Address\s+Interface$/.test(table.split('\n')[0]),
    'the table is the box six columns, in the box order', table.split('\n')[0]);
  ok(priCell(row) === '  0', 'the serial row prints Pri 0', row);
  ok(/\s0\s+FULL\/ -\s/.test(row), 'and still FULL/ - beside it, so the row reads as a p2p adjacency', row);
  const rec = t.getDevice('a1').ospfNeighbors.filter(function (n) { return n.routerId === '2.2.2.2'; })[0];
  ok(rec && rec.p2p === true, 'the record marks the row as a point-to-point adjacency', JSON.stringify(rec));
  ok(rec && rec.priority === 1, 'the record still holds the far port Hello priority (1), which is what an ' +
    'election on a broadcast segment would use', rec && String(rec.priority));
  ok(row.slice(19, 22) === '   ' && row.slice(22, 26) === 'FULL', 'the State column has not moved',
    JSON.stringify(row.slice(16, 32)));
}

console.log('');
console.log('A broadcast segment is untouched - the cell is still the neighbour Hello priority:');
{
  const t = broadcastLab();
  const sim = new Simulator(t);
  sim.computeOspf();
  const table = show(t, sim, 'b1', 'show ip ospf neighbor');
  const row = rowOf(table, '2.2.2.2');
  ok(priCell(row) === '  1', 'the default priority still reads 1', row);
  ok(/FULL\/(DR|BDR)/.test(row), 'and the role is printed after the slash', row);
  const rec = t.getDevice('b1').ospfNeighbors.filter(function (n) { return n.routerId === '2.2.2.2'; })[0];
  ok(rec && rec.p2p === false, 'the record says this row is not point-to-point', JSON.stringify(rec));

  const t2 = broadcastLab({ b2: ['interface Gi0/0/0', 'ip ospf priority 200'] });
  const sim2 = new Simulator(t2);
  sim2.computeOspf();
  const row2 = rowOf(show(t2, sim2, 'b1', 'show ip ospf neighbor'), '2.2.2.2');
  ok(priCell(row2) === '200', 'a far port at 200 reads 200, right-aligned in the same three columns', row2);
  ok(/FULL\/DR/.test(row2), 'and it wins the election, as the highest priority does', row2);
}

console.log('');
console.log('A typed priority on a serial port is not printed for it either - no election uses it:');
{
  const t = serialLab({ a2: ['interface Se0/0/0', 'ip ospf priority 200'] });
  const sim = new Simulator(t);
  sim.computeOspf();
  const row = rowOf(show(t, sim, 'a1', 'show ip ospf neighbor'), '2.2.2.2');
  ok(priCell(row) === '  0', 'the neighbour row still reads 0, not 200', row);
  // The far box's own view keeps the number it was given: this table's Pri column is the port's Hello
  // priority, which the box really does send (and which a p2p link simply never uses).
  const own = show(t, sim, 'a2', 'show ip ospf interface Se0/0/0');
  ok(/\b200\b/.test(own), 'a2 own interface row still reports the 200 it was configured with', own);
}

console.log('');
console.log('Both ends at priority 0 on a serial line still come up - the zero is not a refusal there:');
{
  // `ip ospf priority 0` disqualifies a port from the election, and on a *broadcast* segment two such
  // ports stop at 2WAY and this model refuses the link (research/ospf-segment-adjacency.md). A p2p link
  // holds no election at all, so the two ends are adjacent exactly as they were.
  const t = serialLab({
    a1: ['interface Se0/0/0', 'ip ospf priority 0'],
    a2: ['interface Se0/0/0', 'ip ospf priority 0']
  });
  const sim = new Simulator(t);
  sim.computeOspf();
  const table = show(t, sim, 'a1', 'show ip ospf neighbor');
  const row = rowOf(table, '2.2.2.2');
  ok(row && priCell(row) === '  0', 'the adjacency is listed, Pri 0', row || table);
  ok(/FULL\/ -/.test(row), 'and reads FULL/ -', row);
  ok(!(t.getDevice('a1').ospfRejected || []).length, 'nothing was refused',
    JSON.stringify(t.getDevice('a1').ospfRejected));
  ok(/all Fully adjacent/.test(table), 'the count sentence is the one a full adjacency gets', table);
}

console.log('');
if (failed) { console.error(failed + ' failed, ' + passed + ' passed'); process.exit(1); }
console.log(passed + ' passed, 0 failed');
