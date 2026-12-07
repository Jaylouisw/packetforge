'use strict';
// `show mac address-table <word>`: the word after the view is matched by an unambiguous prefix, against the
// image's whole keyword list - `i`, `in` and `int` are `interface`, `d` is `dynamic`, and `s` is
// `% Ambiguous command` because it begins both `secure` and `static`.
//
// The list is the one the 2960-X 15.2(7)E index prints, page for page, in this order: address, aging-time,
// count, dynamic, interface, learning, move, multicast, notification, secure, static, vlan -
// <https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_7_e/command_reference/b_1527_2960x_cr/1527_2960x_cr_CLT_chapter.html>
// and a 3560-class box prints the same twelve for `show mac address-table ?`:
//
//   INE-SW1#show mac address-table ?
//    address      Address to lookup in the table
//    aging-time   MAC address table aging parameters
//    count        Number of MAC addresses in the table
//    dynamic      List dynamic MAC addresses
//    interface    List MAC adresses on a specific interface
//    learning     Display learning on VLAN or interface
//    move         MAC Move information
//    multicast    List multicast MAC addresses
//    notification MAC notification parameters and history table
//    secure       List secure MAC addresses
//    static       List static MAC addresses
//    vlan         List MAC addresses on a specific vlan
//
//   <https://learningnetwork.cisco.com/s/question/0D53i00000Kt34SCAR/show-mac-addresstable-show-macaddresstable>
//
// So `i`, `c`, `d`, `l`, `n` and `v` are unique prefixes and a box takes them, while `a` (address /
// aging-time), `m` (move / multicast) and `s` (secure / static) are the three that are not. The branch this test
// pins used to match the literal `int` and nothing else, so the shortest spelling a box accepts - `i` - was
// refused as a word the command does not have, and `s` was refused the same way instead of being called
// ambiguous. A refusal that calls a known abbreviation a missing word is the one error class a box never prints
// (research/mac-table-filter-word-abbreviation.md).
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const SWITCH = catalog.filter(function (s) { return s.model === 'generic-switch'; })[0];
const PC = catalog.filter(function (s) { return s.model === 'generic-pc'; })[0];

function show(dev, t, sim, command) {
  return ((new CliSession(dev, t, sim).run(command).output) || []).map(String);
}
function learnedRows(lines) {
  return lines.filter(function (l) { return /^\s*\d+\s+\S+\s+DYNAMIC\s/.test(l); });
}
function reservedRows(lines) {
  return lines.filter(function (l) { return /^\s*All\s/.test(l); });
}

// One switch, two hosts, one frame each way: two learned rows, on two different ports.
function lab() {
  const t = new Topology();
  const sw = t.addDevice(SWITCH, 'sw');
  const a = t.addDevice(PC, 'a');
  const b = t.addDevice(PC, 'b');
  t.connect('a', 'eth0', 'sw', 'Fa0/1');
  t.connect('b', 'eth0', 'sw', 'Fa0/2');
  const sim = new Simulator(t);
  runCommands(a, t, sim, ['configure terminal', 'interface eth0', 'ip address 10.0.0.9 255.255.255.0', 'end']);
  runCommands(b, t, sim, ['configure terminal', 'interface eth0', 'ip address 10.0.0.10 255.255.255.0', 'end']);
  sim.ping('a', '10.0.0.10', { count: 1 });
  return { t: t, sim: sim, sw: sw };
}

console.log('A shortened `interface` is `interface`, at every length the image leaves unique:');
{
  const env = lab();
  ['i', 'in', 'int', 'inte', 'inter', 'interf', 'interfa', 'interfac', 'interface'].forEach(function (spelling) {
    const out = show(env.sw, env.t, env.sim, 'show mac address-table ' + spelling + ' Fa0/1');
    const rows = learnedRows(out);
    ok(rows.length === 1 && /Fa0\/1/.test(rows[0]) && !/Fa0\/2/.test(out.join('\n')),
      '`' + spelling + ' Fa0/1` filters to that port', out.join(' | '));
    ok(!/^%/.test(out[0] || ''), '`' + spelling + '` draws no refusal', out[0]);
  });
}

console.log('');
console.log('A shortened `dynamic` still means dynamic, and still leaves the CPU block out:');
{
  const env = lab();
  ['d', 'dy', 'dyn', 'dyna', 'dynam', 'dynamic'].forEach(function (spelling) {
    const out = show(env.sw, env.t, env.sim, 'show mac address-table ' + spelling);
    ok(learnedRows(out).length === 2 && reservedRows(out).length === 0,
      '`' + spelling + '` prints the two learned rows and no CPU row', out.join(' | '));
    ok(/Total Mac Addresses for this criterion: 2/.test(out.join('\n')), '`' + spelling + '` counts 2', out.join(' | '));
  });
  const both = show(env.sw, env.t, env.sim, 'show mac address-table d i Fa0/2');
  ok(learnedRows(both).length === 1 && /Fa0\/2/.test(learnedRows(both).join('')),
    'two shortenings on one line still compose', both.join(' | '));
}

console.log('');
console.log('The three prefixes the image gives two words to are `% Ambiguous command`, naming both:');
[
  ['a', 'address | aging-time'],
  ['m', 'move | multicast'],
  ['s', 'secure | static']
].forEach(function (pair) {
  const env = lab();
  const out = show(env.sw, env.t, env.sim, 'show mac address-table ' + pair[0]);
  ok(out.length === 1 && /^% Ambiguous command "show mac address-table /.test(out[0]),
    '`' + pair[0] + '` is one ambiguous line', out.join(' | '));
  ok(out[0].indexOf(pair[1]) !== -1, '`' + pair[0] + '` names ' + pair[1], out[0]);
  ok(/type more characters/.test(out[0] || ''), '`' + pair[0] + '` says what to do next', out[0]);
  const withPort = show(env.sw, env.t, env.sim, 'show mac address-table ' + pair[0] + ' Fa0/1');
  ok(/^% Ambiguous command/.test(withPort[0] || ''),
    '`' + pair[0] + ' Fa0/1` is still ambiguous, not a port error', withPort.join(' | '));
});

console.log('');
console.log('One more character settles each of them, and the view it names is refused as a view:');
[['ad', 'address'], ['ag', 'aging-time'], ['mo', 'move'], ['mu', 'multicast'], ['se', 'secure'], ['st', 'static']]
  .forEach(function (pair) {
    const env = lab();
    const out = show(env.sw, env.t, env.sim, 'show mac address-table ' + pair[0]);
    ok(out.length === 1 && /^% show mac address-table does not take/.test(out[0]),
      '`' + pair[0] + '` names `' + pair[1] + '`, which this console does not print', out.join(' | '));
    ok(/dynamic/.test(out[0] || '') && /interface/.test(out[0] || ''),
      'and the refusal names the two views it does print', out[0]);
  });

console.log('');
console.log('The unique single letters the console does not print are refused the same way, never as invalid:');
['c', 'l', 'n', 'v'].forEach(function (spelling) {
  const env = lab();
  const out = show(env.sw, env.t, env.sim, 'show mac address-table ' + spelling);
  ok(out.length === 1 && /^% show mac address-table does not take/.test(out[0]),
    '`' + spelling + '` is refused as a view this console does not print', out.join(' | '));
  ok(!/Invalid show command/.test(out[0] || ''), '`' + spelling + '` is not called invalid', out[0]);
});

console.log('');
console.log('A word no keyword begins is still the old sentence, and the unfiltered table is untouched:');
{
  const env = lab();
  const bogus = show(env.sw, env.t, env.sim, 'show mac address-table flurbish');
  ok(/^% show mac address-table does not take "flurbish"/.test(bogus[0] || ''),
    'an unknown word is quoted back', bogus.join(' | '));

  const all = show(env.sw, env.t, env.sim, 'show mac address-table');
  ok(reservedRows(all).length === 20, 'the unfiltered view still prints the twenty CPU rows',
    String(reservedRows(all).length));
  ok(learnedRows(all).length === 2, 'and the two learned rows', String(learnedRows(all).length));
  ok(/Total Mac Addresses for this criterion: 22/.test(all.join('\n')), 'counting 22', all.join(' | '));

  const missing = show(env.sw, env.t, env.sim, 'show mac address-table i');
  ok(/^% interface needs a port/.test(missing[0] || ''), 'a shortened `i` with no port asks for one', missing.join(' | '));
  const noPort = show(env.sw, env.t, env.sim, 'show mac address-table in Fa0/99');
  ok(/^% No interface Fa0\/99/.test(noPort[0] || ''), 'a shortened `in` with a bad port names it', noPort.join(' | '));
}

console.log('');
console.log('Case is the box and not the operator:');
{
  const env = lab();
  const upper = show(env.sw, env.t, env.sim, 'SHOW MAC ADDRESS-TABLE I Fa0/1');
  ok(learnedRows(upper).length === 1 && !/^%/.test(upper[0] || ''),
    'a shouted line resolves the same way', upper.join(' | '));
  const shoutAmbig = show(env.sw, env.t, env.sim, 'show mac address-table S');
  ok(/^% Ambiguous command/.test(shoutAmbig[0] || ''), 'and so does a shouted ambiguous one', shoutAmbig.join(' | '));
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
