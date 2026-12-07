'use strict';
// The IPv6 prefix length door read a typo as a number.
//
// The project's rule for a number in a line is stated at `wholeNumberIn()` in `engine/cli.js`: digits and
// nothing else. `parseInt` stops at the first non-digit, so the prefix length in `ipv6 address <addr>/<len>`
// was read as a number the operator never typed:
//
//   r1(config-subif)#ipv6 address 2001:db8::1/64abc
//   IPv6 address 2001:db8::1/64 on Gi0/0.10
//   r1(config-subif)#ipv6 address 2001:db8::1/1e2
//   IPv6 address 2001:db8::1/1 on Gi0/0.10
//
// and a second slash was dropped the same way (`/64/12` stored /64). Each receipt named a prefix nobody
// typed and the running-config kept it. A bare `2001:db8::1/` answered `% Invalid prefix length ""` - a
// quote of nothing, for a line that is simply short.
//
// This is docs/plans/number-slots.md step 4. The refusal is the sentence the door already prints for a
// prefix outside 0-128, so nothing about a correct line changes: a missing length is still /64, as the
// vendor's `ipv6 address <address>[/<prefix-length>]` syntax says.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function eq(actual, expected, msg) {
  ok(actual === expected, msg + ' (expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual) + ')');
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
// The generic router keeps the port names the plan's transcript measured (`Gi0/0.10`), so the door this
// test pins is reached by the line the plan records.
const ROUTER = catalog.filter(function (s) { return s.vendor === 'generic' && s.model === 'generic-router'; })[0];

function fresh() {
  const t = new Topology();
  const d = t.addDevice(ROUTER, 'r1');
  const sim = new Simulator(t);
  const env = {
    t: t, d: d, sim: sim,
    run: function (cmds) { return runCommands(d, t, sim, cmds); },
    config: function () {
      return (((new CliSession(d, t, sim).run('show running-config').output) || []).map(String)).join('\n');
    },
    stored: function () {
      const entry = d.config.ip6 && d.config.ip6['Gi0/0.10'];
      return entry ? entry.addr + '/' + entry.prefix : '(none)';
    }
  };
  return env;
}
function last(out) {
  const lines = ((out && out.lines) || []).map(String).filter(function (l) {
    return /^%|^IPv6 address /.test(l);
  });
  return lines.length ? lines[lines.length - 1] : '';
}
const IFACE = ['enable', 'configure terminal', 'interface Gi0/0.10'];

console.log('A prefix length is digits and nothing else');
{
  const env = fresh();
  const typos = ['64abc', '64x', '1e2', '64.5', '+64', '0x40', '064a', '64/12'];
  const read = [];
  // Create the subinterface first, so the byte-identical comparison is about the refused line and not
  // about `interface Gi0/0.10` appearing for the first time.
  env.run(IFACE);
  for (const word of typos) {
    const before = env.config();
    const said = last(env.run(IFACE.concat(['ipv6 address 2001:db8::1/' + word])));
    if (said !== '% Invalid prefix length "' + word + '"') read.push(word + ' -> ' + said);
    ok(env.config() === before, 'and `/' + word + '` left show running-config byte-identical');
  }
  ok(read.length === 0, 'each typo is refused with the word quoted, not read as its digits',
    read.join(' ; '));
  eq(env.stored(), '(none)', 'and no address was stored on Gi0/0.10');
}

console.log('A typo does not disturb an address the interface already has');
{
  const env = fresh();
  env.run(IFACE.concat(['ipv6 address 2001:db8:1::1/64']));
  eq(env.stored(), '2001:db8:1::1/64', 'the good line is applied as before');
  const said = last(env.run(IFACE.concat(['ipv6 address 2001:db8:2::1/48abc'])));
  eq(said, '% Invalid prefix length "48abc"', 'the typo is refused');
  eq(env.stored(), '2001:db8:1::1/64', 'and the stored address is unchanged');
}

console.log('A bare `/` is short, not invalid');
{
  const env = fresh();
  const said = last(env.run(IFACE.concat(['ipv6 address 2001:db8::1/'])));
  ok(/^% Incomplete command: ipv6 address /.test(said), '`2001:db8::1/` answers Incomplete, quoted as nothing', said);
  eq(env.stored(), '(none)', 'and nothing is written');
}

console.log('The prefix a clean line types is the prefix that is stored');
{
  const good = [['2001:db8::1', '2001:db8::1/64', 64], ['2001:db8::1/48', '2001:db8::1/48', 48],
    ['2001:db8::1/0', '2001:db8::1/0', 0], ['2001:db8::1/128', '2001:db8::1/128', 128]];
  for (const row of good) {
    const env = fresh();
    eq(last(env.run(IFACE.concat(['ipv6 address ' + row[0]]))), 'IPv6 address ' + row[1] + ' on Gi0/0.10',
      '`' + row[0] + '` answers its own prefix');
    eq(env.stored(), row[1], 'and stores it');
  }
}

console.log('A number out of range keeps the sentence it already had');
{
  for (const word of ['129', '999', '4096']) {
    const env = fresh();
    eq(last(env.run(IFACE.concat(['ipv6 address 2001:db8::1/' + word]))), '% Invalid prefix length "' + word + '"',
      '`/' + word + '` is out of range');
    eq(env.stored(), '(none)', 'and nothing is written');
  }
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
