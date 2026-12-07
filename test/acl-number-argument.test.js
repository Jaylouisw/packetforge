'use strict';
// The `access-list` definition door read a typo as a number (#—).
//
// The project's rule for a number in a line is stated at `wholeNumberIn()` in `engine/cli.js`: digits and
// nothing else. `parseInt` stops at the first non-digit, so a line typed with a finger-slip was read as a
// number the operator never typed - `access-list 101abc permit ip any any` added a permit entry to list
// 101 and answered "Extended access list 101: permit entry added". The ACL *binding* already refuses the
// same token (`% Invalid access list number: 101abc`, pinned in test/access-group-direction-slot.test.js),
// so the box took an entry under a list it would not accept in an `ip access-group` line: one token, two
// readings, and the definition was the lenient one.
//
// docs/plans/number-slots.md step 2 owns this door. The refusal is the sentence the definition already
// prints for a number outside 1-2699, so nothing about a correct line changes.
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
const ROUTER = catalog.filter(function (s) { return /ASR 1001-X/.test(s.model); })[0];

function fresh() {
  const t = new Topology();
  const d = t.addDevice(ROUTER, 'r1');
  const sim = new Simulator(t);
  const p = [...d.interfaces.values()].filter(function (i) { return i.type === 'ethernet'; })[0].name;
  const env = {
    t: t, d: d, sim: sim, p: p,
    run: function (cmds) {
      return runCommands(d, t, sim, cmds.map(function (c) { return String(c).replace('%P%', p); }));
    },
    config: function () {
      return (((new CliSession(d, t, sim).run('show running-config').output) || []).map(String)).join('\n');
    },
    acls: function () { return JSON.stringify(this.d.config.acls || {}); }
  };
  return env;
}
function last(out) {
  const lines = ((out && out.lines) || []).map(String).filter(function (l) {
    return /^%|^Extended access list |^Standard access list /.test(l);
  });
  return lines.length ? lines[lines.length - 1] : '';
}
function define(env, line) { return last(env.run(['configure terminal', line])); }

console.log('A list number is digits and nothing else');
{
  const env = fresh();
  const typos = ['101abc', '101x', '1e2', '101.5', '+101', '0x10', '0101a', 'abc'];
  const read = [];
  for (const word of typos) {
    const before = env.config();
    const said = define(env, 'access-list ' + word + ' permit ip any any');
    if (said !== '% Invalid access list number: ' + word) read.push(word + ' -> ' + said);
    ok(env.config() === before, 'and `' + word + '` left show running-config byte-identical');
  }
  ok(read.length === 0, 'each typo is refused with the word quoted, not read as its digits',
    read.join(' ; '));
  ok(env.acls() === '{}', 'and no entry was filed under any list number: ' + env.acls());
}

console.log('The number a typo truncates to is left alone');
{
  // 101 already holds an entry; a typo that used to truncate to 101 must add nothing to it.
  const env = fresh();
  define(env, 'access-list 101 deny tcp any any eq 23');
  const before = env.config();
  const said = define(env, 'access-list 101abc permit ip any any');
  ok(said === '% Invalid access list number: 101abc', 'the typo is refused: ' + said);
  ok(env.config() === before, 'and 101 still holds exactly what it held');
  ok((env.d.config.acls['101'] || []).length === 1, 'one entry in 101, not two',
    JSON.stringify(env.d.config.acls));
}

console.log('The definition and the binding read one token the same way');
{
  const env = fresh();
  const definition = define(env, 'access-list 101abc permit ip any any');
  const binding = last(env.run(['configure terminal', 'interface %P%', 'ip access-group 101abc in']));
  ok(definition === '% Invalid access list number: 101abc', 'the definition refuses: ' + definition);
  ok(binding === '% Invalid access list number: 101abc', 'the binding refuses in the same words: ' + binding);
  ok(definition === binding, 'so the two doors no longer disagree about the same token');
}

console.log('A whole number still configures a list');
{
  const env = fresh();
  ok(define(env, 'access-list 101 permit ip any any') === 'Extended access list 101: permit entry added',
    '101 is extended and takes the entry');
  ok(define(env, 'access-list 10 permit 10.0.0.0 0.0.0.255') === 'Standard access list 10: permit entry added',
    '10 is standard and takes its one address');
  ok(Object.keys(env.d.config.acls).sort().join(',') === '10,101', 'both lists exist: ' + env.acls());
  ok(/access-list 101 permit ip any any/.test(env.config()), 'and show running-config prints the entry');
  ok(define(env, 'access-list') === '% Incomplete command', 'a bare line is still Incomplete');
  ok(define(env, 'access-list 2700 permit ip any any') === '% Invalid access list number: 2700',
    'and 2700, out of range, is still refused with its own number');
}

if (failed) {
  console.error('\n' + passed + ' passed, ' + failed + ' FAILED');
  process.exit(1);
}
console.log('\n' + passed + ' passed, 0 failed');
