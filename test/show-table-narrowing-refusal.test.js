'use strict';
// Two tables narrow by a selector a box has and this console does not print, and both said the command
// lacked the word rather than that the form was missing (#2209).
//
//   sw1#show access-lists 101
//   % show access-lists does not take "101": every list is printed - each list is headed by its number
//
//   sw1#show vlan id 20
//   % show vlan does not take "id 20": every VLAN is listed - the Id column is the VLAN number
//     (a column `show vlan` has not got: its header is `VLAN Name Status Ports`, and #2229 fixed the pointer)
//
// A box takes both. `show access-lists [access-list-number | access-list-name]` selects one list, and
// `show vlan {brief | id vlan-id | name vlan-name | mtu vlan-id}` is the 2960-X's own syntax line
// (research/vlan-brief-trunk-ports.md). "does not take" is the sentence this project reserves for a word no
// box takes - `show lldp flurbish` - and it is the sentence `show etherchannel 1` used to answer before that
// was ruled a bug in these words: "a complaint about a typo [that] sent an operator who had copied a line
// out of a vendor document back to the whole table" (docs/CLI.md, `show etherchannel`).
//
// The refusal now names the form: what a box prints with the selector, what this console prints instead, and
// the command that prints it. The selectors themselves are not added - docs/plans/table-selectors.md carries
// that work and it needs Jay's approval on the spelling. A tail no box takes keeps "does not take".
const path = require('path');
const { CliSession } = require('../engine/cli');
const { Topology } = require('../engine/topology');
const { Simulator } = require('../engine/simulator');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const pick = function (m) { return catalog.filter(function (s) { return s.model === m; })[0]; };

const t = new Topology();
t.addDevice(pick('C9300-24T'), 'sw1');
const sim = new Simulator(t);
const sw = t.getDevice('sw1');
{
  const s = new CliSession(sw, t, sim);
  s.run('enable'); s.run('configure terminal');
  for (const c of ['access-list 10 permit 10.0.0.0 0.0.0.255',
    'access-list 101 permit tcp any any eq 80',
    'access-list 101 deny ip any any',
    'vlan 20 name SALES']) s.run(c);
  s.run('end');
}
function show(cmd) {
  const s = new CliSession(sw, t, sim);
  s.run('enable');
  return (s.run(cmd).output || []).map(String);
}

console.log('The whole tables are untouched');
{
  const lists = show('show access-lists').join('\n');
  ok(/Standard IP access list 10/.test(lists) && /Extended IP access list 101/.test(lists),
    'show access-lists still prints every list', lists.split('\n')[0]);
  ok(/permit tcp any any eq www/.test(lists), 'and the entries under each header', lists.split('\n')[2]);
  const vlans = show('show vlan').join('\n');
  ok(/VLAN\s+Name/.test(vlans) && /\b20\b/.test(vlans), 'show vlan still prints the table', vlans.split('\n')[0]);
  ok(/SALES/.test(vlans), 'with the name it was given',
    vlans.split('\n').filter(function (l) { return /SALES/.test(l); })[0]);
}

console.log('');
console.log('A selector a box has is named as a form, not as a word the command lacks');
const FORMS = [
  ['show access-lists 101', 'show access-lists 101', 'show access-lists', 'one list by its number'],
  ['show access-lists 999', 'show access-lists 999', 'show access-lists', 'one list by its number'],
  ['show access-lists FOO', 'show access-lists FOO', 'show access-lists', 'one list by its number'],
  ['show vlan id 20', 'show vlan id 20', 'show vlan', 'one VLAN by its id'],
  ['show vlan name SALES', 'show vlan name SALES', 'show vlan', 'one VLAN by its name']
];
for (const f of FORMS) {
  const out = show(f[0]);
  const said = out.join(' | ');
  ok(out.length === 1 && /^% /.test(out[0]), 'refused in one line: ' + f[0], said);
  ok(out[0] && out[0].indexOf('% ' + f[1] + ' has no ') === 0,
    '  naming the form as typed: ' + f[1], said);
  ok(out[0] && out[0].indexOf('does not take') === -1,
    '  without claiming the command lacks the word', said);
  ok(out[0] && out[0].indexOf('this console prints') !== -1,
    '  saying what this console prints instead', said);
  ok(out[0] && out[0].indexOf('`' + f[2] + '`') !== -1,
    '  and naming the command to run: ' + f[2], said);
  ok(out[0] && out[0].indexOf(f[3]) !== -1, '  and what a box does with it (' + f[3] + ')', said);
  // The row the reader asked about is not on the page: a refusal that prints the table is the wrong answer
  // this suite's sibling (#1403) exists to prevent.
  ok(!/Standard IP access list|VLAN\s+Name/.test(said), '  and no table under it', said);
}

console.log('');
console.log('A tail no box takes keeps the sentence a bad word gets');
const BAD = [
  ['show access-lists 101 extra', 'show access-lists does not take "101 extra"'],
  ['show vlan 999', 'show vlan does not take "999"'],
  ['show vlan brief 20', 'show vlan brief does not take "20"'],
  ['show vlan zzz', 'show vlan does not take "zzz"']
];
for (const b of BAD) {
  const out = show(b[0]);
  ok(out.length === 1 && out[0].indexOf('% ' + b[1]) === 0, 'still `' + b[1] + '`', out.join(' | '));
}

console.log('');
console.log('The third selector a box has is named as a form, not as a word the command lacks');
{
  // The vendor's syntax line is `show vlan {brief | id vlan-id | name vlan-name | mtu vlan-id}`
  // (research/show-tail-abbreviation.md:84), so `mtu <id>` is the same fault #2209 fixed for `id` and `name`:
  // the command was said not to take a word it takes. The MTU is not in this console's brief table at all, so
  // the sentence names the view that does print it instead of pointing at a column that is not there.
  const out = show('show vlan mtu 20');
  const said = out.join(' | ');
  ok(out.length === 1 && out[0].indexOf('% show vlan mtu 20 has no per-VLAN form here') === 0,
    '`show vlan mtu 20` is refused as a form, naming it as typed', said);
  ok(out[0] && out[0].indexOf('does not take') === -1,
    '  without claiming the command lacks `mtu`', said);
  ok(out[0] && /MTU/.test(out[0]) && out[0].indexOf('`show vlan`') !== -1,
    '  saying where the MTU is printed and naming that command', said);
  ok(!/Standard IP access list|VLAN\s+Name/.test(said), '  and no table under it', said);
}

console.log('');
console.log('A selector with no operand is incomplete, not a word the command lacks');
for (const pair of [['show vlan id', 'id', 'vlan-id'], ['show vlan name', 'name', 'vlan-name'],
  ['show vlan mtu', 'mtu', 'vlan-id']]) {
  const out = show(pair[0]);
  const said = out.join(' | ');
  ok(out.length === 1 && out[0].indexOf('% Incomplete command: show vlan ' + pair[1] + ' <' + pair[2]) === 0,
    '`' + pair[0] + '` asks for the operand it is missing', said);
  ok(out[0] && out[0].indexOf('does not take') === -1,
    '  without saying the command does not take `' + pair[1] + '`', said);
}

console.log('');
console.log('A refusal points at a column the table it names actually prints');
{
  // The header `show vlan` prints, read from the table itself rather than written down here.
  const header = show('show vlan')[0] || '';
  const cols = header.trim().split(/\s{2,}|\s+/).filter(Boolean);
  for (const cmd of ['show vlan id 20', 'show vlan name SALES', 'show vlan 999']) {
    const said = show(cmd).join(' | ');
    const named = said.match(/([A-Za-z]+) column/g) || [];
    const words = named.map(function (n) { return n.split(' ')[0]; });
    ok(words.length > 0, '`' + cmd + '` names the column to read', said);
    ok(words.every(function (w) { return cols.indexOf(w) !== -1; }),
      '  and every column it names is a header word (' + words.join(', ') + ' vs ' + cols.join(', ') + ')', said);
    ok(said.indexOf('Id column') === -1, '  never an `Id` column, which this table has not got', said);
  }
}

console.log('');
console.log('The command a refusal names is typeable back into the session that printed it');
{
  for (const cmd of ['show access-lists', 'show vlan']) {
    const out = show(cmd);
    ok(out.length > 0 && !/^% Unrecognized|^% /.test(out[0]),
      '`' + cmd + '` answers rather than refusing', out[0]);
  }
}

console.log('');
if (failed) { console.error(failed + ' failed, ' + passed + ' passed'); process.exit(1); }
console.log(passed + ' passed, 0 failed');
