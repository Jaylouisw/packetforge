'use strict';
// `channel-group 5 flurbish` is not a command: the setting form stops at its last word (#2026).
//
// The vendor's syntax line is
//
//   channel-group channel-group-number mode { active | auto [non-silent] | desirable [non-silent] | on | passive }
//
// (Catalyst 2960-X Layer 2 Commands, 15.2(4)E - the same line research/no-channel-group-undo-grammar.md quotes
// for the undo), so the setting form has exactly two shapes: the number on its own, or the number, `mode`, and
// one mode. This console read the number, and the mode when it found the keyword anywhere on the line, and
// dropped every other word - so the line a box refuses *built a bundle* and answered with a receipt that never
// mentioned the word:
//
//   sw1(config-if)#channel-group 5 flurbish
//   Creating a port-channel interface Port-channel 5
//   Interface Fa0/1 added to channel group 5 (mode active)
//
// The worst spelling is a word *before* the keyword: `channel-group 10 flurbish mode on` ignored the stray word
// and then changed the mode of the whole group, which is the one thing a technician retyping a mis-remembered
// line must not do by accident. The undo form was fixed for the same silence in #2354; this is its twin, and a
// refused line must leave the bundle exactly as it found it.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const SWITCH = catalog.filter(function (s) { return s.model === 'Catalyst2960'; })[0];
const ROUTER = catalog.filter(function (s) { return s.model === 'ISR 4331'; })[0];

function say(env, cmd) {
  return ((env.cli.run(cmd).output) || []).map(String);
}

function members(env, id) {
  const l = env.dev.config.lags[id];
  return l && Array.isArray(l.members) ? l.members.slice() : [];
}

// Two switches, two cables, one bundle each: a member list that is genuinely carrying, so a refused line is
// judged against a live bundle rather than ports with no cable in them.
function lab() {
  const t = new Topology();
  const a = t.addDevice(SWITCH, 'sw1');
  const b = t.addDevice(SWITCH, 'sw2');
  t.connect('sw1', 'Fa0/1', 'sw2', 'Fa0/1');
  t.connect('sw1', 'Fa0/2', 'sw2', 'Fa0/2');
  const sim = new Simulator(t);
  const cli = new CliSession(a, t, sim);
  cli.run('enable');
  cli.run('configure terminal');
  for (const port of ['Fa0/1', 'Fa0/2']) {
    cli.run('interface ' + port);
    cli.run('channel-group 1 mode active');
  }
  cli.run('end');
  cli.run('configure terminal');
  cli.run('interface Fa0/1');
  return { t: t, dev: a, cli: cli };
}

const EXTRA_WORD = /^% channel-group (\d+) takes `mode active\|passive\|on` and nothing else: the word "(.+)" was not used, and nothing was changed$/;
const EXTRA_AFTER_MODE = /^% channel-group (\d+) takes `mode ([a-z]+)` and nothing after it: the word "(.+)" was not used, and nothing was changed$/;

console.log('\n1. A word the setting form does not take is refused, quoted, and named in one line:');
{
  const ROWS = [
    // [line, the words that must be quoted back]
    ['channel-group 5 flurbish', 'flurbish'],
    ['channel-group 5 5', '5'],
    // The mode is right and the word is past it.
    ['channel-group 5 mode active flurbish', 'flurbish'],
    ['channel-group 5 mode passive flurbish', 'flurbish'],
    ['channel-group 5 mode on flurbish', 'flurbish'],
    // A word *before* the keyword: the line used to apply `mode on` and say nothing about the word.
    ['channel-group 5 flurbish mode on', 'flurbish mode on'],
    ['channel-group 5 flurbish mode passive', 'flurbish mode passive']
  ];
  for (const row of ROWS) {
    const env = lab();
    env.cli.run('interface Fa0/3');
    const said = say(env, row[0]);
    const m = EXTRA_WORD.exec(said[0] || '') || EXTRA_AFTER_MODE.exec(said[0] || '');
    ok(said.length === 1 && !!m, '`' + row[0] + '` is refused in one line', JSON.stringify(said));
    ok(!!m && m[m.length - 1] === row[1], 'and the line quotes "' + row[1] + '"', said[0]);
    ok(!!m && m[1] === '5', 'and names the group the operator asked for', said[0]);
    ok(!env.dev.config.lags['5'], 'no group 5 was created', JSON.stringify(Object.keys(env.dev.config.lags)));
    ok(members(env, '1').length === 2, 'and the live bundle is still two members',
      JSON.stringify(members(env, '1')));
  }
}

console.log('\n2. The `mode` keyword without a value is an incomplete command, not `mode active`:');
{
  const env = lab();
  env.cli.run('interface Fa0/3');
  const said = say(env, 'channel-group 8 mode');
  ok(said.length === 1 && /^% Incomplete command: channel-group 8 mode <active\|passive\|on>$/.test(said[0]),
    '`channel-group 8 mode` names the argument it is missing', JSON.stringify(said));
  ok(!env.dev.config.lags['8'], 'and builds no bundle', JSON.stringify(Object.keys(env.dev.config.lags)));
  const again = lab();
  again.cli.run('interface Fa0/3');
  const upper = say(again, 'channel-group 8 MODE');
  ok(/^% Incomplete command: channel-group 8 mode/.test(upper[0] || ''),
    '`MODE` with no value is answered the same way', JSON.stringify(upper));
  ok(!again.dev.config.lags['8'], 'and still builds no bundle', JSON.stringify(Object.keys(again.dev.config.lags)));
}

console.log('\n3. The refusal is a parse error: it comes before any question about membership or capacity:');
{
  // A port in group 1 is asked to join 5 - the grammar answer, not a sentence about the move.
  const env = lab();
  const said = say(env, 'channel-group 5 mode active flurbish');
  ok(EXTRA_AFTER_MODE.test(said[0] || ''), 'a port in group 1 gets the grammar sentence', JSON.stringify(said));
  ok(!/moved from channel group 1/.test(said.join(' ')), 'and is not told it moved', said.join(' '));
  ok(members(env, '1').indexOf('Fa0/1') !== -1, 'it is still in group 1', JSON.stringify(members(env, '1')));

  // A full group: the grammar answer, not the eight-member answer the same line gets once the word is gone.
  const full = lab();
  for (const port of ['Fa0/1', 'Fa0/2', 'Fa0/3', 'Fa0/4', 'Fa0/5', 'Fa0/6', 'Fa0/7', 'Fa0/8']) {
    full.cli.run('interface ' + port);
    full.cli.run('channel-group 3 mode on');
  }
  full.cli.run('interface Fa0/9');
  const refused = say(full, 'channel-group 3 mode on flurbish');
  ok(EXTRA_AFTER_MODE.test(refused[0] || ''), 'the ninth member with a word after the mode gets the grammar sentence',
    JSON.stringify(refused));
  ok(!/holds|would make/.test(refused.join(' ')), 'and not the sentence about eight links', refused.join(' '));
  ok(members(full, '3').length === 8, 'and the group still holds eight', JSON.stringify(members(full, '3')));
  const honest = say(full, 'channel-group 3 mode on');
  ok(/already holds 8 members/.test(honest.join(' ')),
    'the same line without the word still gets the capacity sentence', honest.join(' '));
  ok(members(full, '3').length === 8, 'and still holds eight', JSON.stringify(members(full, '3')));
}

console.log('\n4. A refused line does not retune a live group:');
{
  const env = lab();
  const said = say(env, 'channel-group 1 mode on flurbish');
  ok(EXTRA_AFTER_MODE.test(said[0] || ''), '`channel-group 1 mode on flurbish` is refused', JSON.stringify(said));
  ok(!/mode changed/.test(said.join(' ')), 'and does not announce a change of mode', said.join(' '));
  ok(env.dev.config.lags['1'] && env.dev.config.lags['1'].mode === 'lacp-active',
    'the group is still LACP active', JSON.stringify(env.dev.config.lags['1']));
  ok(members(env, '1').length === 2, 'with both members', JSON.stringify(members(env, '1')));
  say(env, 'end');
  const cfg = say(env, 'show running-config').join('\n');
  ok(!/channel-group 1 mode on\b/.test(cfg), 'and the running-config carries only the mode it was built with',
    cfg.split('\n').filter(function (l) { return /channel-group/.test(l); }).join(' | '));
}

console.log('\n5. The valid forms still work:');
{
  const env = lab();
  env.cli.run('interface Fa0/3');
  const bare = say(env, 'channel-group 2');
  ok(/added to channel group 2 \(mode active\)/.test(bare.join(' ')), '`channel-group 2` still bundles, mode active',
    bare.join(' '));
  const retune = say(env, 'channel-group 2 mode passive');
  ok(/mode changed from active to passive/.test(retune.join(' ')), '`mode passive` still retunes it',
    retune.join(' '));
  const upper = say(env, 'channel-group 2 MODE PASSIVE');
  ok(!/^%/.test(upper.join(' ')), '`MODE PASSIVE` is still accepted', JSON.stringify(upper));
  const undo = say(env, 'no channel-group 2');
  ok(/removed from channel group 2/.test(undo.join(' ')), 'and the undo still removes the port', undo.join(' '));
  ok(!env.dev.config.lags['2'], 'leaving no group behind', JSON.stringify(Object.keys(env.dev.config.lags)));

  const fresh = lab();
  fresh.cli.run('interface Fa0/4');
  const staticJoin = say(fresh, 'channel-group 4 mode on');
  ok(/added to channel group 4 \(mode on\)/.test(staticJoin.join(' ')), '`mode on` still bundles as static',
    staticJoin.join(' '));
  ok(fresh.dev.config.lags['4'] && fresh.dev.config.lags['4'].mode === 'static', 'and records a static group',
    JSON.stringify(fresh.dev.config.lags['4']));

  // The id and mode checks still answer first, so the new rule does not hide them.
  const badId = say(fresh, 'channel-group flurbish mode active');
  ok(/Invalid channel group id "flurbish"/.test(badId.join(' ')), 'a bad id is still called a bad id',
    badId.join(' '));
  const badMode = say(fresh, 'channel-group 6 mode flurbish');
  ok(/Invalid mode: flurbish/.test(badMode.join(' ')), 'a bad mode is still called a bad mode', badMode.join(' '));
  // The mode is judged before the tail: the first thing wrong with the line is the value, and that is what the
  // correction needs.
  const badModeTail = say(fresh, 'channel-group 6 mode flurbish extra');
  ok(/Invalid mode: flurbish/.test(badModeTail.join(' ')) && !/nothing after it/.test(badModeTail.join(' ')),
    'a bad mode with a word after it is answered as the bad mode', badModeTail.join(' '));
  ok(!fresh.dev.config.lags['6'], 'and builds no group 6', JSON.stringify(Object.keys(fresh.dev.config.lags)));
  const outOfRange = say(fresh, 'channel-group 4097 mode active');
  ok(/Invalid channel group id "4097"/.test(outOfRange.join(' ')), 'and 4097 is still outside the range',
    outOfRange.join(' '));
  const nothing = say(fresh, 'channel-group');
  ok(/Usage: channel-group <id>/.test(nothing.join(' ')), 'a bare `channel-group` still asks for the id',
    nothing.join(' '));
  // A word *after* a whole valid line is the one case the docs already quote for the undo; here it is the set side.
  const retyped = say(fresh, 'channel-group 4 mode on');
  ok(/already in channel group 4/.test(retyped.join(' ')), 'retyping a valid line is still a no-op with a reason',
    retyped.join(' '));
}

console.log('\n6. A router is still told it cannot bundle at all:');
{
  const t = new Topology();
  const r = t.addDevice(ROUTER, 'r1');
  const cli = new CliSession(r, t, new Simulator(t));
  cli.run('enable');
  cli.run('configure terminal');
  const port = Array.from(r.interfaces.values()).filter(function (p) { return p.type === 'ethernet'; })[0].name;
  cli.run('interface ' + port);
  const said = ((cli.run('channel-group 5 flurbish').output) || []).map(String);
  ok(said.length === 1 && /cannot bundle ports into a LAG: it has no l2-forward capability/.test(said[0]),
    'the capability sentence comes first, because a router has no channel-group to parse', JSON.stringify(said));
  ok(!r.config.lags || Object.keys(r.config.lags).length === 0, 'and nothing was written',
    JSON.stringify(r.config.lags));
}

console.log('');
if (failed) {
  console.error(passed + ' passed, ' + failed + ' failed');
  process.exit(1);
}
console.log(passed + ' passed, 0 failed');
