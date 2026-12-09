'use strict';
// The port operands a box takes that this console cannot express (#2204).
//
// IOS's extended-entry operator set is five words - lt, gt, eq, neq, range - and this console parses three of
// them, matching one **destination** port. The four real lines it cannot express used to fail in a parser's
// voice, which is the fault this project refuses everywhere else:
//
//   access-list 100 permit tcp any any range 80 443   ->  % unexpected token "range"
//   access-list 100 permit tcp any any neq 443        ->  % unexpected token "neq"
//   access-list 100 permit tcp any eq 80 any          ->  % invalid IPv4 address "eq"
//   access-list 100 permit tcp any any eq 80 443      ->  % unexpected token "443"
//
// The second is the worst of the four: `eq 80` after the source is the ordinary way to filter a *source* port
// ("if the operator is positioned after the source and source-wildcard arguments, it must match the source
// port" - IOS 15S Security Configuration Guide: ACLs, Creating an IP Access List to Filter IP Options, TCP
// Flags, Noncontiguous Ports), so the console answered the vendor's own example with the sentence a misspelt
// address gets.
//
// Each refusal now names the form, says what a box does with it, says what this console does instead, and
// says that nothing changed - the shape `interface range` and the `vlan 10-12` list refusal already use.
// research/acl-range-and-neq.md holds the captures; the operators are not added, which is a scope decision,
// not a fidelity fix.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const ROUTER = catalog.filter(function (s) { return /ASR 1001-X/.test(s.model); })[0];

function fresh() {
  const t = new Topology();
  const d = t.addDevice(ROUTER, 'r1');
  const sim = new Simulator(t);
  return {
    t: t, d: d, sim: sim,
    run: function (cmds) { return runCommands(d, t, sim, cmds); },
    lines: function (cmds) { return ((this.run(cmds) || {}).lines || []).map(String); },
    said: function (line) { return lastLine(this.lines(['configure terminal', line])); },
    config: function () { return (((this.run(['show running-config']) || {}).lines) || []).map(String).join('\n'); },
    acls: function () { return JSON.stringify(this.d.config.acls || {}); }
  };
}
function lastLine(lines) {
  const kept = (lines || []).filter(function (l) { return /^%|^Extended access list |^Standard access list /.test(l); });
  return kept.length ? kept[kept.length - 1] : '';
}

console.log('Each shape a box takes is named, not called a typo');
{
  const cases = [
    ['access-list 100 permit tcp any any range 80 443', '`range 80 443`', 'range <low> <high>'],
    ['access-list 100 permit tcp any any range www 443', '`range www 443`', 'range <low> <high>'],
    ['access-list 100 permit tcp any any neq 443', '`neq 443`', 'neq <port>'],
    ['access-list 100 permit tcp any eq 80 any', '`eq 80`', 'source port'],
    ['access-list 100 permit tcp any any eq 80 443', '`eq 80 443`', 'up to ten ports']
  ];
  for (const [line, echo, what] of cases) {
    const env = fresh();
    const lines = env.lines(['configure terminal', line]);
    const said = lastLine(lines);
    ok(said.indexOf('% ' + echo) === 0, 'the operand is quoted as typed: ' + line, said);
    ok(said.indexOf('is not modelled') !== -1, '  and the sentence calls it a gap, not a syntax error', said);
    ok(said.indexOf(what) !== -1, '  and says what a box takes (' + what + ')', said);
    ok(said.indexOf('nothing was added') !== -1, '  and that nothing changed', said);
    ok(said.indexOf('unexpected token') === -1 && said.indexOf('invalid IPv4 address') === -1,
      '  with no parser sentence left in it', said);
    ok(lines.filter(function (l) { return /^%/.test(l); }).length === 1, '  as one line', lines.join(' | '));
  }
}

console.log('Nothing is filed and nothing is disturbed');
{
  const shapes = [
    'access-list 100 permit tcp any any range 80 443',
    'access-list 100 permit tcp any any neq 443',
    'access-list 100 permit tcp any eq 80 any',
    'access-list 100 permit tcp any any eq 80 443'
  ];
  for (const line of shapes) {
    const env = fresh();
    const before = env.config();
    env.said(line);
    ok(env.config() === before, 'show running-config is byte-identical after: ' + line);
    ok(env.acls() === '{}', '  and no list was created', env.acls());
    ok(lastLine(env.lines(['show access-lists'])) === '% No access lists configured',
      '  and show access-lists still says none', JSON.stringify(env.lines(['show access-lists'])));
  }
  // A list that already holds a rule keeps exactly that rule.
  const env = fresh();
  const receipt = env.said('access-list 100 deny tcp any any eq 23');
  ok(receipt === 'Extended access list 100: deny entry added', 'one rule is in place: ' + receipt);
  const held = env.acls();
  const said = env.said('access-list 100 permit tcp any any range 80 443');
  ok(said.indexOf('`range 80 443`') !== -1, 'the range line is refused over it: ' + said);
  ok(env.acls() === held, '  and list 100 holds what it held', env.acls());
}

console.log('The word is echoed as typed, matched in any case');
{
  for (const typed of ['RANGE 80 443', 'Range www 443', 'NEQ 443']) {
    const env = fresh();
    const said = env.said('access-list 100 permit tcp any any ' + typed);
    ok(said.indexOf('% `' + typed + '` is not modelled') === 0, 'the spelling the operator typed comes back: ' + typed, said);
    ok(said.indexOf('range <low> <high>') !== -1 || said.indexOf('neq <port>') !== -1,
      '  and the form a box takes is named in the vendor\'s lower case', said);
  }
}

console.log('The three operators this console matches are untouched');
{
  const env = fresh();
  ok(env.said('access-list 100 permit tcp any any eq 80') === 'Extended access list 100: permit entry added',
    'eq 80 is taken');
  ok(env.said('access-list 100 permit tcp host 192.168.10.3 host 10.2.2.1 eq 22') === 'Extended access list 100: permit entry added',
    'eq 22 is taken');
  ok(env.said('access-list 100 permit tcp any any gt 1023') === 'Extended access list 100: permit entry added',
    'gt 1023 is taken');
  ok(env.said('access-list 100 permit tcp any any lt 1024 log') === 'Extended access list 100: permit entry added',
    'lt 1024 log is taken, with the flag');
  const table = env.lines(['show access-lists']).join('\n');
  ok(/10 permit tcp any any eq www/.test(table), 'eq 80 still prints by name: ' + table.split('\n')[1]);
  ok(/20 permit tcp host 192\.168\.10\.3 host 10\.2\.2\.1 eq 22/.test(table), 'and eq 22 still prints as a number');
  const config = env.config();
  ok(/access-list 100 permit tcp any any eq www/.test(config), 'show running-config prints the same spelling');
  ok(!/range|neq/.test(config), 'and no refused line reached the file');
}

console.log('A word that is not an operator keeps the parser sentence');
{
  const env = fresh();
  ok(env.said('access-list 100 permit tcp any any eq 80 junk') === '% unexpected token "junk"',
    'a trailing junk word is still an unexpected token');
  ok(env.said('access-list 100 permit tcp any any gt 1023 1024') === '% unexpected token "1024"',
    'a second port after gt is not the eq-only list, and keeps its sentence');
  ok(env.said('access-list 100 permit tcp any any range') === '% `range` is not modelled: a box takes ' +
    '`range <low> <high>`, two ports, each printed by name on its own; this console matches one destination ' +
    'port with eq, gt or lt, and nothing was added',
    'a bare range names the operator rather than the missing operands, because the operator is the part');
}

if (failed) {
  console.error('\n' + passed + ' passed, ' + failed + ' FAILED');
  process.exit(1);
}
console.log('\n' + passed + ' passed, 0 failed');
