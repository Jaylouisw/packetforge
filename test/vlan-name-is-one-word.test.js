'use strict';
// A VLAN name is one word (#fidelity).
//
// The field is spelled as a single token everywhere the vendor documents it - `name vlan-name`, "an ASCII string
// from 1 to 32 characters" - and a real box's parser stops at the second word:
//
//   Switch(config-vlan)#Name VLAN 10
//                             ^
//   % Invalid input detected at '^' marker.
//
//   https://networkengineering.stackexchange.com/questions/53767/naming-a-vlan-with-a-space-in-name
//   (a Catalyst on IOS 15.2; the caret sits under the second word, not under `Name`)
//
//   Catalyst 2960-X 15.2(3)E VLAN Command Reference, `vlan` - `name vlan-name`, one ASCII string of 1-32
//   characters: https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_3_e/command_reference/vlan/b-vlan-1523e-2960x.pdf
//   Catalyst 9300 17.12 VLAN Commands, `show vlan` - the same sentence for the same field:
//   https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-12/command_reference/b_1712_9300_cr/vlan_commands.html
//
// This console joined every word after the id, so `vlan 30 name lab users` stored and printed a name no box
// holds. On a box the whole line fails to parse, so nothing is written: the VLAN is not created, and an existing
// VLAN is not renamed to its first word. research/vlan-name-space.md records the capture, that inference, and
// the one shape left open (a quoted name).
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const SWITCH = catalog.filter(function (s) { return s.model === 'generic-switch'; })[0];

function lab() {
  const t = new Topology();
  const sw = t.addDevice(SWITCH, 'sw');
  const sim = new Simulator(t);
  return { t: t, sim: sim, sw: sw };
}

function run(env, cmds) {
  const r = runCommands(env.sw, env.t, env.sim, ['enable', 'configure terminal'].concat(cmds));
  return (r.lines || []).map(String);
}

// The lines the console said, without prompts.
function said(env, cmds) {
  return run(env, cmds).filter(function (l) { return !/^[A-Za-z0-9.-]+[>#]/.test(l); }).join('\n');
}

function vlans(env) {
  return env.sw.config.vlans || {};
}

console.log('');
console.log('A name typed with a space is refused at the second word:');
{
  const env = lab();
  const out = said(env, ['vlan 30 name lab users']);
  ok(/^% VLAN name "lab users" is 2 words/m.test(out), 'the whole typed name is quoted', out);
  ok(/a box takes one word here/.test(out), 'and the rule is stated as the box\'s', out);
  ok(/refuses the line at "users"/.test(out), 'with the word it stops at', out);
  ok(/nothing was changed/.test(out), 'and nothing was changed', out);
  ok(!vlans(env)[30], 'the VLAN is not created', JSON.stringify(vlans(env)));
  ok(!/VLAN 30 created/.test(out), 'and no creation receipt is printed', out);
  ok(/`vlan 30 name <word>`/.test(out), 'the next line shows the one-word form with this id', out);
}

console.log('');
console.log('A three-word name counts the words it was given:');
{
  const env = lab();
  const out = said(env, ['vlan 31 name lab users floor']);
  ok(/is 3 words/.test(out), 'three words are counted', out);
  ok(/refuses the line at "users"/.test(out), 'and the first word past the name is the one named', out);
  ok(!vlans(env)[31], 'with nothing created', JSON.stringify(vlans(env)));
}

console.log('');
console.log('The name given without the keyword is the same field:');
{
  const env = lab();
  const out = said(env, ['vlan 32 lab users']);
  ok(/VLAN name "lab users" is 2 words/.test(out), '`vlan 32 lab users` is refused the same way', out);
  ok(!vlans(env)[32], 'and creates nothing', JSON.stringify(vlans(env)));
}

console.log('');
console.log('An existing VLAN keeps the name it had:');
{
  const env = lab();
  said(env, ['vlan 40 name sales']);
  ok(vlans(env)[40] && vlans(env)[40].name === 'sales', 'the VLAN starts named sales', JSON.stringify(vlans(env)[40]));
  const out = said(env, ['vlan 40 name lab users']);
  ok(/is 2 words/.test(out), 'the rename is refused', out);
  ok(vlans(env)[40].name === 'sales', 'and the name is still sales, not the first word', JSON.stringify(vlans(env)[40]));
  ok(!/VLAN 40 renamed/.test(out), 'no rename receipt is printed', out);
}

console.log('');
console.log('A refused name leaves the table and the config alone:');
{
  const env = lab();
  const before = JSON.stringify(vlans(env));
  const tableBefore = said(env, ['do show vlan brief']);
  said(env, ['vlan 50 name SALES FLOOR']);
  ok(JSON.stringify(vlans(env)) === before, 'the VLAN database is untouched', JSON.stringify(vlans(env)));
  ok(said(env, ['do show vlan brief']) === tableBefore, 'and `show vlan brief` prints the same table', 'table moved');
  ok(!said(env, ['do show running-config']).includes('SALES'), 'no line reaches the running-config');
}

console.log('');
console.log('One word is still taken, at every spelling:');
{
  const env = lab();
  said(env, ['vlan 60 name lab_users']);
  ok(vlans(env)[60] && vlans(env)[60].name === 'lab_users', 'an underscore name is stored', JSON.stringify(vlans(env)[60]));
  said(env, ['vlan 61 lab-2']);
  ok(vlans(env)[61] && vlans(env)[61].name === 'lab-2', 'a hyphen name is stored', JSON.stringify(vlans(env)[61]));
  said(env, ['vlan 62']);
  ok(vlans(env)[62] && vlans(env)[62].name === 'VLAN0062', 'and a bare id still invents VLAN0062',
    JSON.stringify(vlans(env)[62]));

  const thirtyTwo = 'a'.repeat(32);
  said(env, ['vlan 63 name ' + thirtyTwo]);
  ok(vlans(env)[63] && vlans(env)[63].name === thirtyTwo, 'a 32-character word is still stored',
    JSON.stringify(vlans(env)[63] || null));
  const tooLong = said(env, ['vlan 64 name ' + 'b'.repeat(33)]);
  ok(/33 characters/.test(tooLong) && !/one word/.test(tooLong), 'a 33-character word keeps the length answer',
    tooLong);
  ok(!vlans(env)[64], 'and creates nothing', JSON.stringify(vlans(env)));
}

console.log('');
console.log('Two rules, two questions, answered by the fault the parser meets first:');
{
  const env = lab();
  // A 40-character name in two words breaches both rules. A box's parser stops at the second word before the
  // field length is ever measured, so that is the answer.
  const out = said(env, ['vlan 70 name ' + 'c'.repeat(30) + ' dd']);
  ok(/is 2 words/.test(out), 'a long two-word name is answered as two words', out);
  ok(!/characters:/.test(out), 'not as a length breach', out);
  ok(!vlans(env)[70], 'and creates nothing', JSON.stringify(vlans(env)));

  // The key is answered as the key, before either rule (`_helpKeyRefusal`): a name of nothing but `?` never
  // reaches the word count.
  const keyed = said(env, ['vlan 70 name ?']);
  ok(/is the help key/.test(keyed), 'a `?` where the name belongs is still the help key', keyed);
  ok(!vlans(env)[70], 'and creates nothing', JSON.stringify(vlans(env)));
}

console.log('');
console.log('A quoted name: the one shape the evidence leaves open, pinned as it is today:');
{
  // One comment on the capture says `name "VLAN 10"` works on some images, and no transcript settles whether the
  // quotes are stripped, kept or refused. This console treats them as ordinary characters - so the line is two
  // words, and the message must not stack four double quotes around the two facts it carries.
  const env = lab();
  const out = said(env, ['vlan 30 name "VLAN 10"']);
  ok(/is 2 words/.test(out), 'a quoted name is refused as two words', out);
  ok(out.includes("'\"VLAN 10\"'"), 'and the quoted value is shown in one pair of quotes', out);
  ok(!/""/.test(out), 'with no doubled quote anywhere in the sentence', out);
  ok(!vlans(env)[30], 'and creates nothing', JSON.stringify(vlans(env)));
  // The sentence must not speak for the box on this shape. It used to say "a box takes one word here, and refuses
  // the line at `10"`" - a claim about exactly the question the research file leaves open, and the word it named
  // was one this console's whitespace split made, the trailing quote not being part of what was typed.
  ok(!/a box takes one word/.test(out), "a quoted name does not borrow the box's measured sentence", out);
  ok(/this console takes one word here/.test(out), 'it says what this console does, in its own voice', out);
  ok(/unsettled \(research\/vlan-name-space\.md\)/.test(out), 'and sends the reader to the gap it leaves open', out);
}
{
  // The discriminator: an apostrophe inside a word is not a quoted name, so that line keeps the measured sentence.
  const env = lab();
  const out = said(env, ["vlan 31 name lab's users"]);
  ok(/a box takes one word here, and refuses the line at "users"/.test(out),
    'an apostrophe inside a word is not a quoted name and keeps the measured sentence', out);
  ok(!vlans(env)[31], 'and creates nothing', JSON.stringify(vlans(env)));
}
{
  // Same door, keyword-less spelling: `vlan 32 lab "users x"` is the quoted shape too.
  const env = lab();
  const out = said(env, ['vlan 32 lab "users x"']);
  ok(/this console takes one word here/.test(out), 'the keyword-less quoted spelling takes the same sentence', out);
  ok(!vlans(env)[32], 'and creates nothing', JSON.stringify(vlans(env)));
}

console.log('');
if (failed) { console.error(failed + ' failed, ' + passed + ' passed'); process.exit(1); }
console.log('vlan-name-is-one-word: ' + passed + ' passed, 0 failed');
