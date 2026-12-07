'use strict';
// `no ip access-group in` answered about a list called NaN, and left the ACL applied.
//
// Both slots of the vendor's block are optional:
//
//     ip access-group {access-list-number | access-list-name} {in | out}
//     no ip access-group [{access-list-number | access-list-name}] [{in | out}]
//
// (Cisco IOS IP Addressing Services Command Reference, `ip access-group`; the same block in the
// IOS XE Security Commands guide.) The `no` branch read `rest[0]` as the number with a lenient
// `parseInt` and only `rest[1]` as the direction, so a direction in the number slot became
// `parseInt('in')` = NaN: `NaN != null` is true and `Number(binds[d]) !== NaN` is true for every
// list, so the line was refused with
//
//     % Access list 101 is applied in on Gi0, not NaN
//
// - naming a list nobody typed, and leaving the binding applied. The one spelling an operator
// reaches for after reading `ip access-group 101 in` in `show running-config` was therefore a
// refusal, while the same words with the number retyped worked. `no ip access-group foo` was read
// the same way (list NaN), and a third word was dropped without a mention. The positive form had
// the matching leniency: `ip access-group 101abc in` applied list 101.
//
// The line is read by meaning now: at most one list number, at most one direction, anything else
// named in the refusal - and a direction on its own is a direction.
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

function fresh(aces) {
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
    lines: function () {
      return this.config().split('\n').filter(function (l) { return /access-group/.test(l); });
    }
  };
  (aces || ['access-list 101 permit ip any any']).forEach(function (a) {
    env.run(['configure terminal', a]);
  });
  return env;
}
function last(out) {
  const lines = ((out && out.lines) || []).map(String).filter(function (l) { return /^%|^Interface /.test(l); });
  return lines.length ? lines[lines.length - 1] : '';
}
function apply(env, cmds) { return last(env.run(['configure terminal', 'interface %P%'].concat(cmds))); }

console.log('A direction on its own is a direction');
{
  const env = fresh();
  ok(apply(env, ['ip access-group 101 in']) === 'Interface ' + env.p + ': access list 101 applied in',
    'the ACL is applied in');
  const before = env.config();
  const said = apply(env, ['no ip access-group in']);
  ok(said === 'Interface ' + env.p + ': access list unapplied in', 'and `no ip access-group in` takes it off: ' + said);
  ok(said.indexOf('NaN') === -1, 'the answer does not mention a list called NaN');
  ok(!env.d.aclBindings[env.p], 'the binding is gone from the device (' + JSON.stringify(env.d.aclBindings) + ')');
  ok(env.lines().length === 0, 'and show running-config no longer prints the line (' + JSON.stringify(env.lines()) + ')');
  ok(/^\s*ip access-group 101 in$/m.test(before), 'the line was there before');
}

console.log('`out` is its own direction, and does not read as `in`');
{
  const env = fresh();
  apply(env, ['ip access-group 101 out']);
  ok(JSON.stringify(env.d.aclBindings[env.p]) === '{"out":101}', 'the ACL is applied out (' + JSON.stringify(env.d.aclBindings) + ')');
  const said = apply(env, ['no ip access-group out']);
  ok(said === 'Interface ' + env.p + ': access list unapplied out', 'and `no ip access-group out` removes it: ' + said);
  ok(!env.d.aclBindings[env.p], 'the binding is gone (' + JSON.stringify(env.d.aclBindings) + ')');

  const env2 = fresh();
  apply(env2, ['ip access-group 101 in']);
  const none = apply(env2, ['no ip access-group out']);
  ok(none === '% No access list applied out on ' + env2.p,
    'and with only in bound it says so, about out: ' + none);
  ok(JSON.stringify(env2.d.aclBindings[env2.p]) === '{"in":101}',
    'leaving the in binding alone (' + JSON.stringify(env2.d.aclBindings) + ')');
}

console.log('A word that is neither a list nor a direction is named, and changes nothing');
{
  const env = fresh();
  apply(env, ['ip access-group 101 in']);
  const said = apply(env, ['no ip access-group foo']);
  ok(/Invalid access list "foo"/.test(said), 'the word is quoted back: ' + said);
  ok(said.indexOf('NaN') === -1, 'no NaN anywhere in the refusal');
  ok(/nothing was unapplied/.test(said), 'and it says nothing was unapplied');
  ok(JSON.stringify(env.d.aclBindings[env.p]) === '{"in":101}',
    'the binding survives (' + JSON.stringify(env.d.aclBindings) + ')');

  const said2 = apply(env, ['no ip access-group 101abc in']);
  ok(/Invalid access list "101abc"/.test(said2), 'a truncated number is refused whole, not read as 101: ' + said2);
  ok(JSON.stringify(env.d.aclBindings[env.p]) === '{"in":101}',
    'and 101 stays applied (' + JSON.stringify(env.d.aclBindings) + ')');
}

console.log('A word past the two slots is named, not dropped');
{
  const env = fresh();
  apply(env, ['ip access-group 101 in']);
  const said = apply(env, ['no ip access-group 101 in extra']);
  ok(/Unexpected word "extra"/.test(said), 'the third word is quoted: ' + said);
  ok(JSON.stringify(env.d.aclBindings[env.p]) === '{"in":101}',
    'and the binding is untouched (' + JSON.stringify(env.d.aclBindings) + ')');

  const order = apply(env, ['no ip access-group in 101']);
  ok(/Unexpected word "101"/.test(order), 'the slots are read in the vendor order: ' + order);
  ok(JSON.stringify(env.d.aclBindings[env.p]) === '{"in":101}',
    'nothing changed (' + JSON.stringify(env.d.aclBindings) + ')');
}

console.log('The spellings the index already promised still do what it says');
{
  const env = fresh(['access-list 101 permit ip any any', 'access-list 102 permit ip any any']);
  apply(env, ['ip access-group 101 in', 'ip access-group 102 out']);
  const other = apply(env, ['no ip access-group 103 in']);
  ok(other === '% Access list 101 is applied in on ' + env.p + ', not 103',
    'naming a different list refuses instead of unbinding: ' + other);
  ok(JSON.stringify(env.d.aclBindings[env.p]) === '{"in":101,"out":102}',
    'both bindings survive (' + JSON.stringify(env.d.aclBindings) + ')');

  // One refusal, one story: the direction that does hold the named list is not cleared on the way to
  // refusing about the direction that does not.
  const mixed = apply(env, ['no ip access-group 101']);
  ok(/102 is applied out/.test(mixed), 'the mismatched direction is named, with the list it holds: ' + mixed);
  ok(/not 101/.test(mixed), 'and the list that was asked for: ' + mixed);
  ok(JSON.stringify(env.d.aclBindings[env.p]) === '{"in":101,"out":102}',
    'and refuses whole - nothing was unbound (' + JSON.stringify(env.d.aclBindings) + ')');
  ok(/ip access-group 101 in( |$)/.test(env.lines().join(' ')), '101 is still applied in, as config prints it');

  const one = apply(env, ['no ip access-group 101 in']);
  ok(one === 'Interface ' + env.p + ': access list unapplied in', 'naming the direction removes just that one: ' + one);
  ok(JSON.stringify(env.d.aclBindings[env.p]) === '{"out":102}', 'and 102 out is untouched (' + JSON.stringify(env.d.aclBindings) + ')');

  const both = apply(env, ['no ip access-group']);
  ok(both === 'Interface ' + env.p + ': access list unapplied out', 'the bare form clears what is left: ' + both);
  ok(!env.d.aclBindings[env.p], 'and the map is empty (' + JSON.stringify(env.d.aclBindings) + ')');

  const env2 = fresh();
  apply(env2, ['ip access-group 101 in']);
  ok(apply(env2, ['no ip access-group 101']) === 'Interface ' + env2.p + ': access list unapplied in',
    'a list number with one direction bound clears it');
  ok(!env2.d.aclBindings[env2.p], 'and leaves the interface with none (' + JSON.stringify(env2.d.aclBindings) + ')');
}

console.log('The positive form reads its number whole');
{
  const env = fresh();
  const bad = apply(env, ['ip access-group 101abc in']);
  ok(bad === '% Invalid access list number: 101abc', 'a truncated number is refused, not read as 101: ' + bad);
  ok(!env.d.aclBindings[env.p], 'nothing was bound (' + JSON.stringify(env.d.aclBindings) + ')');

  const exp = apply(env, ['ip access-group 1e2 in']);
  ok(/Invalid access list number: 1e2/.test(exp), 'an exponent is not a list number either: ' + exp);
  ok(!env.d.aclBindings[env.p], 'and nothing was bound (' + JSON.stringify(env.d.aclBindings) + ')');

  const extra = apply(env, ['ip access-group 101 in extra']);
  ok(/Unexpected word "extra"/.test(extra), 'a third word is named: ' + extra);
  ok(!env.d.aclBindings[env.p], 'and nothing was bound (' + JSON.stringify(env.d.aclBindings) + ')');

  const good = apply(env, ['ip access-group 101 in']);
  ok(good === 'Interface ' + env.p + ': access list 101 applied in', 'the two-slot line still applies: ' + good);
  ok(JSON.stringify(env.d.aclBindings[env.p]) === '{"in":101}', 'as 101 in (' + JSON.stringify(env.d.aclBindings) + ')');

  ok(apply(env, ['no ip access-group IN']) === 'Interface ' + env.p + ': access list unapplied in',
    'and the direction is read without regard to case');
}

console.log('An unbound direction says what it looked for');
{
  const env = fresh();
  const said = apply(env, ['no ip access-group in']);
  ok(said === '% No access list applied in on ' + env.p, 'nothing applied in: ' + said);
  ok(said.indexOf('NaN') === -1, 'and no NaN');
}

if (failed) {
  console.error('\n' + passed + ' passed, ' + failed + ' FAILED');
  process.exit(1);
}
console.log('\n' + passed + ' passed, 0 failed');
