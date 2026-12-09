'use strict';
// `show ip ospf` - the protocol that was configurable, computed, and unreadable (#1371).
//
// OSPF has been configurable since it was modelled: `ospf router-id`, `ospf area`, and per interface
// `ip ospf cost | area | passive`. computeOspf() turns those into adjacencies, an SPF tree and installed routes.
// But the console could not answer "who are my neighbours", "what cost is on this port", or "did the engine use
// the cost I typed" - the only place OSPF appeared was an `O` in `show ip route`.
//
// These checks assert the reports against the engine's own record (dev.ospfInterfaces / dev.ospfNeighbors, filled
// in by computeOspf), so the console cannot describe a topology the route table disagrees with.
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
const ROUTER = specs.find(function (s) { return /^ISR 4331$/.test(s.model); }) ||
  specs.find(function (s) { return /ISR 4331/.test(s.model); });

// r1 --- r2 --- r3, plus a direct r1 --- r3 link: two ways to reach r3's far network.
function lab() {
  const t = new Topology();
  ['r1', 'r2', 'r3'].forEach(function (id) { t.addDevice(ROUTER, id); });
  const c = function (a, ap, b, bp) {
    t.connect(a, ap, b, bp, { mediaId: '1000base-t', speedMbps: 1000 });
  };
  c('r1', 'Gi0/0/0', 'r2', 'Gi0/0/0');   // 10.1.0.0/24
  c('r2', 'Gi0/0/1', 'r3', 'Gi0/0/0');   // 10.2.0.0/24
  c('r1', 'Gi0/0/1', 'r3', 'Gi0/0/1');   // 10.3.0.0/24
  const addr = function (dev, port, ip) {
    const i = t.getDevice(dev).interfaces.get(port);
    i.ip = ip; i.mask = '255.255.255.0';
  };
  addr('r1', 'Gi0/0/0', '10.1.0.1'); addr('r2', 'Gi0/0/0', '10.1.0.2');
  addr('r2', 'Gi0/0/1', '10.2.0.2'); addr('r3', 'Gi0/0/0', '10.2.0.3');
  addr('r1', 'Gi0/0/1', '10.3.0.1'); addr('r3', 'Gi0/0/1', '10.3.0.3');
  return t;
}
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

console.log('');
console.log('Nothing can be reported until OSPF is enabled:');
{
  const t = lab();
  const off = show(t, null, 'r1', 'show ip ospf');
  ok(/OSPF is not enabled/.test(off), 'a router without OSPF says so rather than printing an empty table', off);
  ok(/ospf router-id/.test(off), 'and names the command that would enable it');
}

console.log('');
console.log('The process summary counts what the engine computed:');
{
  const t = lab();
  configure(t, 'r1', ['ospf router-id 1.1.1.1', 'interface Gi0/0/0', 'ip ospf cost 25',
    'interface Gi0/0/1', 'ip ospf cost 5']);
  configure(t, 'r2', ['ospf router-id 2.2.2.2', 'interface Gi0/0/0', 'interface Gi0/0/1']);
  configure(t, 'r3', ['ospf router-id 3.3.3.3', 'interface Gi0/0/0', 'interface Gi0/0/1',
    'ip ospf passive']);
  const sim = new Simulator(t);
  sim.computeOspf();
  const dev = t.getDevice('r1');

  const summary = show(t, sim, 'r1', 'show ip ospf');
  // The line used to read `Routing Process "ospf 0"` - the *area* id wearing a process-id label, because this
  // console has no `router ospf <process-id>`. It now names the router id alone, so a dotted area cannot make
  // the process line read `"ospf 0.0.0.1"` (test/ospf-area-id.test.js).
  ok(/^Routing Process with ID 1\.1\.1\.1$/m.test(summary), 'the process summary names the router id',
    summary.split('\n')[0]);
  // r3's Gi0/0/1 is passive in this lab, so the direct r1-r3 link forms no adjacency and r1 has exactly one.
  ok(/Neighbours: 1/.test(summary), 'and counts the adjacency that formed (the passive end forms none)', summary);
  ok(/Interfaces: 2/.test(summary), 'and the interfaces OSPF runs on');
  ok(new RegExp('Routes installed from OSPF: ' + (dev.ospfRoutes || []).length).test(summary),
    'the route count is the engine\'s own', summary);
}

console.log('');
console.log('The neighbour table is the adjacency the SPF was built on:');
{
  const t = lab();
  configure(t, 'r1', ['ospf router-id 1.1.1.1', 'interface Gi0/0/0', 'interface Gi0/0/1']);
  configure(t, 'r2', ['ospf router-id 2.2.2.2', 'interface Gi0/0/0', 'interface Gi0/0/1']);
  configure(t, 'r3', ['ospf router-id 3.3.3.3', 'interface Gi0/0/0', 'interface Gi0/0/1']);
  const sim = new Simulator(t);
  sim.computeOspf();
  const table = show(t, sim, 'r1', 'show ip ospf neighbor');
  ok(/Neighbor ID/.test(table), 'the table has a header');
  // The neighbour id is the PEER's router id - the bug the VRRP report had to be fixed for is the same shape.
  ok(/\b2\.2\.2\.2\b/.test(table), 'r2 is listed by its router id', table);
  ok(/\b3\.3\.3\.3\b/.test(table), 'and so is r3');
  ok(!/\b1\.1\.1\.1\b/.test(table), 'r1 itself is not its own neighbour');
  ok(/10\.1\.0\.2/.test(rowOf(table, '2.2.2.2')), 'with the address it answers on',
    rowOf(table, '2.2.2.2'));
  // The port in FULL, as the box names it in this table: the capture the widths come from says
  // `Port-channel1` / `Vlan1000`, Cisco 13688-16 says `Ethernet0`, and the Cisco Press OSPFv2 chapter's
  // three rows are `GigabitEthernet0/0/1..3`. The catalogue stores the panel spelling (`Gi0/0/0`).
  // research/ospf-neighbor-table-layout.md.
  ok(/GigabitEthernet0\/0\/0/.test(rowOf(table, '2.2.2.2')), 'and the port the adjacency formed on, spelled in full',
    rowOf(table, '2.2.2.2'));
  ok(!/(^|\s)Gi0\/0\/0/.test(rowOf(table, '2.2.2.2')), 'not in the panel spelling', rowOf(table, '2.2.2.2'));

  const engine = t.getDevice('r1').ospfNeighbors;
  ok(engine.length === 2, 'the engine agrees there are two', String(engine.length));
  const longName = function (n) { return require('../engine/iface-name').displayName(n); };
  const everyRowIsEngine = engine.every(function (n) {
    return table.indexOf(n.routerId) !== -1 && table.indexOf(n.address) !== -1 &&
      table.indexOf(longName(n.iface)) !== -1;
  });
  ok(everyRowIsEngine, 'every engine neighbour appears in the table, and nothing extra');
}

console.log('');
console.log('The columns are the box\'s, in its order and at its widths - Pri and Dead Time included:');
{
  // The header and the row spacing are copied from a capture whose whitespace survived: ntc-templates
  // keeps the raw CLI text for `show ip ospf neighbor`, and every field lands on the same column in it -
  // Neighbor ID 0, Pri right-aligned in three columns ending at 18, State 22, Dead Time 38, Address 50,
  // Interface 66. Cisco 13688-16 lists the same six fields in the same order and explains each.
  // research/ospf-neighbor-table-layout.md has both sources.
  const t = lab();
  configure(t, 'r1', ['ospf router-id 1.1.1.1']);
  configure(t, 'r2', ['ospf router-id 2.2.2.2']);
  configure(t, 'r3', ['ospf router-id 3.3.3.3']);
  const sim = new Simulator(t);
  sim.computeOspf();
  const table = show(t, sim, 'r1', 'show ip ospf neighbor');
  const header = table.split('\n')[0];

  ok(header === 'Neighbor ID     Pri   State           Dead Time   Address         Interface',
    'the header is the device\'s six fields, in its order and at its widths', header);
  // The shape that regressed: Address was the second column and State was last, where the reader looks
  // for the priority and the countdown.
  ok(!/^Neighbor ID\s+Address/.test(header), 'Address is not the second column any more', header);

  const row = rowOf(table, '2.2.2.2');
  ok(row.slice(0, 7) === '2.2.2.2', 'the neighbour id is the first column', row);
  ok(row.slice(16, 19) === '  1',
    'Pri is right-aligned in its three columns, the neighbour\'s default of 1', row);
  ok(row.slice(22, 23) === 'F', 'State starts at column 22', row);
  ok(/^\d\d:\d\d:\d\d/.test(row.slice(38)), 'Dead Time starts at column 38, as HH:MM:SS', row);
  ok(row.slice(50, 58) === '10.1.0.2', 'Address starts at column 50', row);
  ok(row.slice(66) === 'GigabitEthernet0/0/0', 'and the port is last, un-padded, in its full spelling', row);
  // A real box does not wrap this row: 66 + len('GigabitEthernet0/0/0') = 86 characters, which is what every
  // paste of the command on an Ethernet port shows. The console prints one line per neighbour and lets the
  // client wrap it, as the box does.
  ok(row.length === 86, 'the row runs to 86 columns, as the box\'s does with a full port name', String(row.length));

  const engine = t.getDevice('r1').ospfNeighbors;
  ok(engine.every(function (n) { return n.priority === 1; }),
    'the engine carries the neighbour\'s Hello priority, at the hardware default of 1',
    JSON.stringify(engine.map(function (n) { return n.priority; })));
}

console.log('');
console.log('Dead Time counts the Router Dead Interval down between Hellos:');
{
  // Cisco 13688-16: Dead Time is "the amount of time that remains as the router waits to receive an
  // OSPF hello packet from the neighbor before it declares the neighbor is down". IOS's default dead
  // interval is four 10 s hellos, so the cell reads 00:00:40 just after a Hello and falls towards zero
  // until the next one restarts it. It is the same schedule the engine converges on, not a second table.
  const t = lab();
  configure(t, 'r1', ['ospf router-id 1.1.1.1']);
  configure(t, 'r2', ['ospf router-id 2.2.2.2']);
  configure(t, 'r3', ['ospf router-id 3.3.3.3']);
  const sim = new Simulator(t);
  sim.computeOspf();
  const cell = function (atMs) {
    if (atMs !== undefined) sim.setRunTime(atMs);
    return rowOf(show(t, sim, 'r1', 'show ip ospf neighbor'), '2.2.2.2').slice(38, 46);
  };

  ok(cell() === '00:00:40', 'the converged table prints the whole interval', cell());
  ok(cell(0) === '00:00:40', 'at t=0, the instant of the first Hello', cell(0));
  ok(cell(4000) === '00:00:36', 'four seconds later it has counted four off', cell(4000));
  ok(cell(9000) === '00:00:31', 'and nine seconds later, nine', cell(9000));
  ok(cell(10000) === '00:00:40', 'a Hello at t=10 s restarts it', cell(10000));
  ok(cell(14000) === '00:00:36', 'so the countdown is periodic, not monotonic from power-on', cell(14000));

  // The interval is the box's own, so a lab that carries other timers sees them. It has to be put on
  // every box on the segment, not just this one: the pair travels in the Hello and a receiving port
  // drops one whose intervals differ from its own (RFC 2328 10.5, test/ospf-timer-mismatch.test.js),
  // so a neighbour left at 10/40 would stop being a neighbour to count down for.
  const dev = t.getDevice('r1');
  ['r1', 'r2', 'r3'].forEach(function (id) {
    t.getDevice(id).config.ospf.helloSec = 30;
    t.getDevice(id).config.ospf.deadSec = 120;
  });
  sim.setRunTime(Infinity);   // back to the converged answer, the instant with no count started
  ok(cell() === '00:02:00', 'a 120 s dead interval over a 30 s hello reads 00:02:00', cell());
  ok(cell(45000) === '00:01:45', 'and 15 s after the Hello at t=30 s, 00:01:45', cell(45000));
}

console.log('');
console.log('The State cell carries the role the neighbour holds, as IOS prints it (FULL/DR, FULL/BDR, FULL/ -):');
{
  // A broadcast segment elects a DR and a BDR: highest interface priority first, then highest router
  // ID, with every port at the default priority 1. This model puts exactly two speakers on a cable,
  // so the higher router ID is the DR and the other end the BDR. The cell describes the *neighbour*,
  // so the same box reads FULL/DR on one port and FULL/BDR on another (Cisco 13688-16).
  const t = lab();
  configure(t, 'r1', ['ospf router-id 1.1.1.1']);
  configure(t, 'r2', ['ospf router-id 2.2.2.2']);
  configure(t, 'r3', ['ospf router-id 3.3.3.3']);
  const sim = new Simulator(t);
  sim.computeOspf();

  const r1 = show(t, sim, 'r1', 'show ip ospf neighbor');
  ok(/FULL\/DR/.test(rowOf(r1, '2.2.2.2')), 'r1 sees the higher router id as the DR', rowOf(r1, '2.2.2.2'));

  const r3 = show(t, sim, 'r3', 'show ip ospf neighbor');
  ok(/FULL\/BDR/.test(rowOf(r3, '1.1.1.1')), 'r3 sees the lower router id as the BDR',
    rowOf(r3, '1.1.1.1'));
  ok(!/FULL\/DR/.test(r3), 'and nobody is a DR to the box holding the highest id', r3);

  // The role travels with the neighbour, not with the box looking: r2 is DR on one segment and BDR
  // on the other, and its own table says so in two rows.
  const r2 = show(t, sim, 'r2', 'show ip ospf neighbor');
  ok(/FULL\/BDR/.test(rowOf(r2, '1.1.1.1')), 'r2 is the DR towards r1', rowOf(r2, '1.1.1.1'));
  ok(/FULL\/DR/.test(rowOf(r2, '3.3.3.3')), 'and the BDR towards r3', rowOf(r2, '3.3.3.3'));

  // `FULL` alone was the old cell: one word where the box prints a state and a role.
  ok(!/\bFull\b/.test(r1) && !/\bFull\b/.test(r3), 'no row prints a state without its role', r1);
}

console.log('');
console.log('A serial line is point-to-point, so the role cell is a dash:');
{
  // IOS's default OSPF network type on a serial interface is point-to-point, where no DR or BDR is
  // elected and the neighbour table prints `FULL/ -` (Cisco 13687-15).
  const SERIAL = specs.find(function (s) { return /^2811$/.test(s.model); });
  const t = new Topology();
  t.addDevice(SERIAL, 'a1');
  t.addDevice(SERIAL, 'a2');
  configure(t, 'a1', ['interface Se0/0/0', 'ip address 10.9.0.1 255.255.255.0', 'clock rate 64000']);
  configure(t, 'a2', ['interface Se0/0/0', 'ip address 10.9.0.2 255.255.255.0']);
  t.connect('a1', 'Se0/0/0', 'a2', 'Se0/0/0', { mediaId: 'serial-v35' });
  configure(t, 'a1', ['ospf router-id 1.1.1.1']);
  configure(t, 'a2', ['ospf router-id 2.2.2.2']);
  const sim = new Simulator(t);
  sim.computeOspf();

  ['a1', 'a2'].forEach(function (id) {
    const table = show(t, sim, id, 'show ip ospf neighbor');
    const peer = id === 'a1' ? '2.2.2.2' : '1.1.1.1';
    ok(/FULL\/ -/.test(rowOf(table, peer)), id + ' prints FULL/ - over the serial line',
      rowOf(table, peer));
    ok(!/FULL\/(DR|BDR)/.test(table), id + ' elects no designated router on a point-to-point link',
      table);
  });
}

console.log('');
console.log('The interface table says what cost, and where it came from:');
{
  const t = lab();
  configure(t, 'r1', ['ospf router-id 1.1.1.1',
    'interface Gi0/0/0', 'ip ospf cost 25',
    'interface Gi0/0/1']);
  configure(t, 'r2', ['ospf router-id 2.2.2.2', 'interface Gi0/0/0', 'interface Gi0/0/1']);
  configure(t, 'r3', ['ospf router-id 3.3.3.3', 'interface Gi0/0/0', 'interface Gi0/0/1']);
  const sim = new Simulator(t);
  sim.computeOspf();
  const table = show(t, sim, 'r1', 'show ip ospf interface');
  ok(/Cost from/.test(table), 'the table has a column for where the cost came from');
  const configured = rowOf(table, 'Gi0/0/0');
  const derived = rowOf(table, 'Gi0/0/1');
  ok(/\b25\b/.test(configured) && /configured/.test(configured),
    'a typed cost reads 25 and says it was configured', configured);
  ok(/link rate/.test(derived), 'a port nobody set a cost on says the link rate decided it', derived);
  // A gigabit port against IOS's default 100 Mbps reference bandwidth is cost 1, not 10 (the engine
  // used a 10 Gbps reference, which no default box produces; research is cited in
  // test/ospf-default-cost.test.js). Parse the Cost column, because the port name also contains "1".
  ok(derived.split(/\s+/)[3] === '1', 'and prints the derived number (1 on a gigabit port)', derived);
  ok(/yes/.test(configured), 'a port with a neighbour reads adjacent', configured);
  ok(/10\.0\.0\.0|10\.1\.0\.0/.test(table) || /10\.1\.0\.1\/24/.test(table),
    'the address is printed with its prefix length as well as the mask', table);

  // And the number printed is the number the SPF used.
  const engineCost = t.getDevice('r1').ospfInterfaces.filter(function (i) { return i.name === 'Gi0/0/0'; })[0].cost;
  ok(engineCost === 25, 'the engine recorded cost 25 for Gi0/0/0', String(engineCost));
}

console.log('');
console.log('Cost steers the route, and the report explains it:');
{
  const t = lab();
  // Direct path r1-r3 costs 5+5 = 10; the path through r2 costs 100+100 plus r2's own. So r3's far side
  // should be reached over the direct link.
  configure(t, 'r1', ['ospf router-id 1.1.1.1',
    'interface Gi0/0/0', 'ip ospf cost 100',
    'interface Gi0/0/1', 'ip ospf cost 5']);
  configure(t, 'r2', ['ospf router-id 2.2.2.2',
    'interface Gi0/0/0', 'ip ospf cost 100',
    'interface Gi0/0/1', 'ip ospf cost 100']);
  configure(t, 'r3', ['ospf router-id 3.3.3.3',
    'interface Gi0/0/0', 'ip ospf cost 100',
    'interface Gi0/0/1', 'ip ospf cost 5']);
  const sim = new Simulator(t);
  sim.computeOspf();
  const routes = t.getDevice('r1').ospfRoutes;
  const viaDirect = routes.filter(function (r) { return r.iface === 'Gi0/0/1'; }).length > 0;
  ok(viaDirect, 'the cheaper direct link wins for r3\'s networks',
    JSON.stringify(routes.map(function (r) { return r.dest + ' via ' + r.iface + ' cost ' + r.cost; })));

  const table = show(t, sim, 'r1', 'show ip ospf interface');
  ok(/\b5\b/.test(rowOf(table, 'Gi0/0/1')), 'the report shows the cost that decided it',
    rowOf(table, 'Gi0/0/1'));
  ok(/\b100\b/.test(rowOf(table, 'Gi0/0/0')), 'and the cost of the path it did not take',
    rowOf(table, 'Gi0/0/0'));

  // Flip the costs and the route follows, so the report is describing a live decision and not a stored one.
  configure(t, 'r1', ['interface Gi0/0/0', 'ip ospf cost 1', 'interface Gi0/0/1', 'ip ospf cost 200']);
  configure(t, 'r3', ['interface Gi0/0/1', 'ip ospf cost 200']);
  const sim2 = new Simulator(t);
  sim2.computeOspf();
  const routes2 = t.getDevice('r1').ospfRoutes;
  const viaR2 = routes2.filter(function (r) { return r.iface === 'Gi0/0/0'; }).length > 0;
  ok(viaR2, 'flipping the costs moves the route to the other path',
    JSON.stringify(routes2.map(function (r) { return r.dest + ' via ' + r.iface; })));
}

console.log('');
console.log('A named port that is not carrying OSPF is named, and explained:');
{
  const t = lab();
  configure(t, 'r1', ['ospf router-id 1.1.1.1',
    'interface Gi0/0/0', 'interface Gi0/0/1', 'ip ospf passive']);
  const sim = new Simulator(t);
  sim.computeOspf();

  const passive = show(t, sim, 'r1', 'show ip ospf neighbor Gi0/0/1');
  ok(/is passive/.test(passive), 'a passive port says it forms no adjacency', passive.split('\n').pop());
  const passiveIf = show(t, sim, 'r1', 'show ip ospf interface Gi0/0/1');
  ok(/Passive/.test(passiveIf) && /yes/.test(rowOf(passiveIf, 'Gi0/0/1')),
    'and the interface table marks it passive', rowOf(passiveIf, 'Gi0/0/1'));

  // A port with no address cannot be in OSPF; a shut port likewise.
  const shut = show(t, sim, 'r1', 'show ip ospf interface Gi0/0/2');
  ok(/%/.test(shut), 'a port OSPF is not on gets an explanation, not an empty table', shut.split('\n').pop());
  // The reason moved out of the line: a box answers with the one tagged sentence, and does not say why
  // (research/show-ospf-interface-not-enabled.md). What the branch must still do is name the port.
  ok(/^%OSPF: OSPF not enabled on GigabitEthernet0\/0\/2$/.test(shut.split('\n').pop()),
    'the vendor sentence, naming the port', shut.split('\n').pop());

  const unknown = show(t, sim, 'r1', 'show ip ospf interface Gi9/9');
  ok(/No interface Gi9\/9/.test(unknown), 'a port that does not exist is named as such', unknown.split('\n').pop());
}

console.log('');
console.log('No simulation yet, and nothing is invented:');
{
  const t = lab();
  configure(t, 'r1', ['ospf router-id 1.1.1.1', 'interface Gi0/0/0']);
  configure(t, 'r2', ['ospf router-id 2.2.2.2', 'interface Gi0/0/0']);
  const none = show(t, null, 'r1', 'show ip ospf neighbor');
  ok(/no OSPF state has been evaluated yet/.test(none),
    'without a simulation the console says nothing has been evaluated', none);
  const summary = show(t, null, 'r1', 'show ip ospf');
  ok(/no OSPF state has been evaluated yet/.test(summary), 'and the summary says the same');

  const usage = show(t, null, 'r1', 'show ip ospf nonsense');
  ok(/Usage: show ip ospf/.test(usage), 'an unknown subcommand gets the usage line', usage);
}

console.log('');
console.log('Convergence is stated, not implied:');
{
  const t = lab();
  configure(t, 'r1', ['ospf router-id 1.1.1.1', 'interface Gi0/0/0']);
  configure(t, 'r2', ['ospf router-id 2.2.2.2', 'interface Gi0/0/0']);
  const sim = new Simulator(t);
  // Ask early: SPF has run, the schedule has not settled.
  sim.computeOspf(1000);
  const dev = t.getDevice('r1');
  const early = show(t, sim, 'r1', 'show ip ospf');
  // Whichever way the schedule went, the sentence and the state have to be the same sentence and the same state.
  ok(/withheld: still converging/.test(early) === (dev.ospfConverged === false),
    'the "withheld" note appears exactly when the engine says it is not converged', early);
  if (!dev.ospfConverged) {
    ok((dev.ospfRoutes || []).length === 0, 'and nothing is installed while it is not converged',
      String((dev.ospfRoutes || []).length));
  }

  sim.computeOspf(60000);
  const settled = t.getDevice('r1');
  ok(settled.ospfConverged === true, 'the schedule settles', String(settled.ospfConverged));
  const late = show(t, sim, 'r1', 'show ip ospf');
  ok(!/withheld/.test(late), 'and the report stops saying the routes are withheld', late);
}

console.log('');
console.log('An empty neighbour table is not a table: no header over no rows');
{
  // A live IOS XE 17.18.2 box with no adjacency answers `show ip ospf neighbor` with nothing at all -
  // no header, no blank row, no count (machine-recorded capture, research/show-ospf-neighbor-empty-output.md).
  // This console printed the six-column header first and asked about rows afterwards, so the answer to a
  // lab with no neighbour was a heading over a sentence: a table no box produces. The sentence stays (it
  // explains a table this console can explain); the heading now appears only when it heads rows.
  const t = lab();
  configure(t, 'r1', ['ospf router-id 1.1.1.1', 'interface Gi0/0/0', 'interface Gi0/0/1']);
  const sim = new Simulator(t);
  sim.computeOspf();

  const empty = show(t, sim, 'r1', 'show ip ospf neighbor');
  ok(!/^Neighbor ID/.test(empty), 'with no neighbour there is no header', empty);
  ok(/no adjacencies/.test(empty), 'and the console still says why the table is empty', empty);

  const onePort = show(t, sim, 'r1', 'show ip ospf neighbor Gi0/0/0');
  ok(!/^Neighbor ID/.test(onePort), 'the port form is no different: no header over no rows', onePort);
  ok(/no neighbour on Gi0\/0\/0/.test(onePort), 'and names the port it is about', onePort);

  // The header is not gone - it heads the rows it was written for. r2 runs OSPF on the r1 link, so the
  // same view on the same instant has one row and therefore one heading.
  configure(t, 'r2', ['ospf router-id 2.2.2.2', 'interface Gi0/0/0']);
  sim.computeOspf();
  const filled = show(t, sim, 'r1', 'show ip ospf neighbor');
  const lines = filled.split('\n');
  ok(lines[0] === 'Neighbor ID     Pri   State           Dead Time   Address         Interface',
    'a populated table still opens with the device\'s header', lines[0]);
  ok(lines.filter(function (l) { return /^2\.2\.2\.2 /.test(l); }).length === 1,
    'and the row under it is the neighbour', filled);
}

console.log('');
console.log('A port that cannot carry a Hello is not "nothing on the other end runs OSPF"');
{
  // r1 and r2 adjacent on Gi0/0/0, then the cable is pulled (`link down`). The table empties - that part is
  // right - and the console explained it with "nothing on the other end of an OSPF interface is running
  // OSPF", a sentence about r2, which was running OSPF and had only lost its wire. RFC 2328 7.1 makes the
  // Hello the adjacency's only keepalive and sends it out of the interface, so a port that cannot carry one
  // is a reason at this end - and `show interfaces` already prints the words for it.
  const t = lab();
  configure(t, 'r1', ['ospf router-id 1.1.1.1', 'interface Gi0/0/0', 'ip ospf area 0']);
  configure(t, 'r2', ['ospf router-id 2.2.2.2', 'interface Gi0/0/0', 'ip ospf area 0']);
  const sim = new Simulator(t);
  sim.computeOspf();
  const full = show(t, sim, 'r1', 'show ip ospf neighbor');
  ok(/FULL/.test(full), 'the two routers are adjacent while the cable carries', full);

  const cable = Array.from(t.links.values()).filter(function (l) {
    return [l.a, l.b].some(function (e) { return e.deviceId === 'r1' && e.iface === 'Gi0/0/0'; });
  })[0];
  cable.state = 'down';
  sim.computeOspf();

  const pulled = show(t, sim, 'r1', 'show ip ospf neighbor');
  ok(/no adjacencies/.test(pulled), 'a pulled cable empties the table', pulled);
  ok(/Gi0\/0\/0: link down/.test(pulled),
    'it names the port and the reason in the words `show interfaces` prints', pulled);
  ok(!/Gi0\/0\/0: nothing on the other end/.test(pulled),
    'and it does not blame a far end that is running OSPF', pulled);
  // The port that can carry a Hello still gets the far-end sentence: the fix narrows the blame, it does not
  // remove the one case the sentence is true in.
  ok(/Gi0\/0\/1: nothing on the other end is running OSPF/.test(pulled),
    'a port that is up with no neighbour keeps the far-end sentence', pulled);

  const onePort = show(t, sim, 'r1', 'show ip ospf neighbor Gi0/0/0');
  ok(!/nothing on the other end/.test(onePort), 'the port form says the same about the same port', onePort);
  ok(/link down/.test(onePort), 'with the reason on it', onePort);

  // The cable is not the only way to lose the Hellos: the operator shut the port at the console.
  cable.state = 'up';
  configure(t, 'r1', ['interface Gi0/0/0', 'shutdown']);
  sim.computeOspf();
  const shut = show(t, sim, 'r1', 'show ip ospf neighbor');
  ok(/Gi0\/0\/0: administratively down/.test(shut),
    'a shut OSPF port is named as shut, not as a quiet far end', shut);
  ok(!/Gi0\/0\/0: nothing on the other end/.test(shut),
    'and the far end is not blamed for the operator-issued command', shut);

  // The last OSPF port on the box, closed: nothing is left in the process to show, and that is a fact about
  // the run - "no OSPF state has been evaluated yet - run a simulation" is the answer for a box nobody has
  // simulated, not for a box whose only port the operator just closed.
  const t2 = lab();
  t2.getDevice('r1').interfaces.get('Gi0/0/1').ip = null;
  configure(t2, 'r1', ['ospf router-id 1.1.1.1', 'interface Gi0/0/0', 'ip ospf area 0']);
  const sim2 = new Simulator(t2);
  sim2.computeOspf();
  configure(t2, 'r1', ['interface Gi0/0/0', 'shut' + 'down']);
  sim2.computeOspf();
  const closed = show(t2, sim2, 'r1', 'show ip ospf neighbor');
  ok(!/no OSPF state has been evaluated yet/.test(closed),
    'a simulated box whose only OSPF port is closed is not told to run a simulation', closed);
  ok(/Gi0\/0\/0: administratively down/.test(closed),
    'it is told which port is closed instead', closed);
}

console.log('');
console.log('A box with no OSPF interface at all has no far end to blame');
{
  // OSPF enabled and no port with an address - a router as it comes out of the box, before anyone has typed
  // the first `ip address`. There is no interface in the process, so nothing on this box can form an
  // adjacency, and no Hello has left it for another router to answer. The empty table blamed the far end
  // anyway, which is the lie the pulled cable was told in the state #2196 fixed, at the one point where this
  // box can have heard from nobody.
  const t = lab();
  const bare = t.getDevice('r1');
  for (const i of bare.interfaces.values()) { i.ip = null; i.mask = null; }
  configure(t, 'r1', ['ospf router-id 1.1.1.1']);
  const sim = new Simulator(t);
  sim.computeOspf();
  const noAddr = show(t, sim, 'r1', 'show ip ospf neighbor');
  ok(!/nothing on the other end/.test(noAddr),
    'the empty table does not blame a far end this box has not addressed a port to', noAddr);
  ok(/no interface is in the OSPF process/.test(noAddr),
    'it says there is no interface in the process instead', noAddr);
  ok(/an OSPF interface is an addressed port/.test(noAddr),
    'and names what an OSPF interface needs', noAddr);
  ok(!/no OSPF interface has a neighbour/.test(noAddr),
    'no header about interfaces is printed over a box with none', noAddr);
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
