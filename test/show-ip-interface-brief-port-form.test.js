'use strict';
// `show ip interface <port> brief` is the vendor's own syntax, and this console refused it (#fidelity).
//
// The box documents the view as `show ip interface [type number] [brief]` and says what the argument does: "If you
// specify an optional interface type, information for that specific interface is displayed. If you specify no
// optional arguments, information on all the interfaces is displayed" (Cisco IOS Interface and Hardware Component
// Command Reference, `show ip interface`, "show interfaces vlan mapping through show scp", p. 11). This console
// refused every tail word on the brief door - a spelled-out `GigabitEthernet0/1` included - with "does not take
// ...: every interface is listed", and handed the documented pair `show ip interface <port> brief` to the detail
// view, which answered `% ... has no "show interfaces <port> brief"`. Both were refusals of a spelling the box
// documents, in sentences that made a claim about the vendor's syntax that the reference contradicts.
//
// What is locked here:
//   1. the narrowed answer is the brief table with one row in it - the same header, and a row byte-identical to
//      the one the full table prints for that port, so a port cannot read two ways depending on the spelling;
//   2. both orders a reader types reach that answer (`<port> brief` is the documented one, `brief <port>` the one
//      that reads naturally from the bare command), and so do the shortened spellings;
//   3. a word that names no port is refused in the sentence every other view uses for a name that is not a
//      socket here, and prints no table;
//   4. a console socket is a line, not an interface: it has no row in the table and none on request;
//   5. the bare `show ip interface brief` is untouched.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices'));
function spec(model) {
  const s = catalog.find(function (x) { return x.model === model; });
  if (!s) throw new Error('spec not found: ' + model);
  return s;
}

// A 2960 with Fa0/1 cabled and addressed, Fa0/2 cabled and unaddressed, and Fa0/3 shut.
function lab() {
  const t = new Topology();
  t.addDevice(spec('Catalyst2960'), 'sw');
  t.addDevice(spec('Catalyst2960'), 'sw2');
  const sw = t.devices.get('sw');
  const ports = Array.from(sw.interfaces.values())
    .filter(function (i) { return i.type === 'ethernet'; }).map(function (i) { return i.name; });
  t.connect('sw', ports[0], 'sw2', ports[1]);
  t.connect('sw', ports[1], 'sw2', ports[3]);
  const sim = new Simulator(t);
  runCommands(sw, t, sim, ['enable', 'configure terminal',
    'interface ' + ports[0], 'ip address 10.9.9.1 255.255.255.0', 'exit',
    'interface ' + ports[2], 'shutdown', 'exit', 'end']);
  return { t: t, sw: sw, sim: sim, ports: ports };
}
const show = function (L, cmd) {
  // Drop the echoed prompt lines (`...>enable` and `...#<cmd>`); what is left is the answer.
  return runCommands(L.sw, L.t, L.sim, ['enable', cmd]).lines
    .filter(function (l) { return !/[>#]/.test(l.slice(0, 24)) || l.indexOf('%') === 0; });
};
const header = function (lines) {
  return lines.filter(function (l) { return /^Interface\s+IP-Address/.test(l); })[0];
};
const row = function (lines, name) {
  return lines.filter(function (l) { return l.indexOf(name + ' ') === 0 || l.indexOf(name + '  ') === 0; })[0];
};
const longName = function (p) { return p.replace(/^Fa/, 'FastEthernet').replace(/^Gi/, 'GigabitEthernet'); };

const L = lab();
const P1 = L.ports[0], P2 = L.ports[1], P3 = L.ports[2];

// ---------- A: the documented order answers one row ----------
section('A: `show ip interface <port> brief` is the table with one row in it');
{
  const full = show(L, 'show ip interface brief');
  const one = show(L, 'show ip interface ' + P1 + ' brief');
  ok(header(one) !== undefined, 'the answer opens with the table header', one[0]);
  ok(header(one) === header(full), 'and it is the same header the full table prints', header(one));
  const fullRow = row(full, longName(P1));
  ok(fullRow !== undefined, 'the full table has the row for this port', fullRow);
  ok(one[1] !== undefined && one[1] === fullRow, 'the narrowed row is byte-identical to it', one[1]);
  ok(one.length === 2, 'two lines: header and one row, nothing else (' + one.length + ')');
  ok(one.join('\n').indexOf('status:') === -1, 'and it is not the detail block', one[1]);
  ok(/10\.9\.9\.1/.test(one[1]) && /YES manual/.test(one[1]), 'the address and its method are on it', one[1]);
}

// ---------- B: both orders and the shortened spellings ----------
section('B: both orders, and the spellings a reader types, reach that answer');
{
  const a = show(L, 'show ip interface ' + P1 + ' brief').join('\n');
  const spellings = [
    'show ip interface brief ' + P1,
    'show ip interface ' + P1 + ' br',
    'show ip interface br ' + P1,
    'show ip int br ' + P1,
    'show ip int ' + P1 + ' brief',
    'show ip interface ' + longName(P1) + ' brief',
    'show ip interface brief ' + longName(P1),
    'show ip interface ' + P1.toLowerCase() + ' brief'
  ];
  for (const cmd of spellings) {
    const got = show(L, cmd).join('\n');
    ok(got === a, '`' + cmd + '` answers the row', got.split('\n')[1]);
  }
}

// ---------- C: the row is the port's own state ----------
section('C: each port answers with its own row, not a fixed one');
{
  const p2 = show(L, 'show ip interface brief ' + P2);
  ok(/unassigned/.test(p2[1]), 'a port with no address reads unassigned', p2[1]);
  ok(/YES unset/.test(p2[1]), 'with no method (unset), not a claim that somebody configured one', p2[1]);
  const p3 = show(L, 'show ip interface ' + P3 + ' brief');
  ok(/administratively down/.test(p3[1]), 'a shut port reads administratively down', p3[1]);
  ok(/administratively down down/.test(p3[1]), 'and its protocol is down', p3[1]);
  const full = show(L, 'show ip interface brief');
  ok(row(full, longName(P3)) === p3[1], 'the same row the full table prints for it', p3[1]);
  const p1 = show(L, 'show ip interface ' + P1 + ' brief');
  ok(/up\s+up$/.test(p1[1]), 'a cabled, addressed port reads up and up', p1[1]);
}

// ---------- D: a word that is not a port ----------
section('D: a word that names no port is refused, in the sentence the other views use');
{
  const typo = show(L, 'show ip interface brief ZZZNOPE');
  ok(typo.length === 1, 'one line, no table (' + typo.length + ')');
  ok(/^% No interface ZZZNOPE on /.test(typo[0]), 'naming the word and the box', typo[0]);
  ok(typo[0].indexOf('does not take') === -1, 'and not claiming the view takes no argument', typo[0]);
  const spread = show(L, 'show ip interface Fa9/9 brief');
  ok(/^% No interface Fa9\/9 on /.test(spread[0]), 'a port number the box has not got, same refusal', spread[0]);
  const trailing = show(L, 'show ip interface brief ' + P1 + ' extra');
  ok(/^% No interface /.test(trailing[0]), 'a word after the port is not silently dropped', trailing[0]);
}

// ---------- E: a console socket ----------
section('E: a console socket has no row, and is not given one on request');
{
  const full = show(L, 'show ip interface brief');
  ok(!full.some(function (l) { return /^Console\s/.test(l); }), 'the table prints no Console row');
  const asked = show(L, 'show ip interface brief Console');
  ok(/^% No interface Console on /.test(asked[0]), 'and asking for one is refused the same way', asked[0]);
}

// ---------- F: the bare table is untouched ----------
section('F: the bare table still lists every port');
{
  const full = show(L, 'show ip interface brief');
  ok(full.length > 2, 'it has a header and many rows (' + full.length + ')');
  ok(full.filter(function (l) { return /^FastEthernet/.test(l); }).length === L.ports.length,
    'one row per port', String(L.ports.length));
  ok(header(full) === 'Interface              IP-Address      OK? Method Status                Protocol',
    'the header is the one the view has always printed', header(full));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
