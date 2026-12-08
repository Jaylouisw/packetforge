'use strict';
// What may follow `channel-group <id>` on a real switch — and what this console did with everything else.
//
// The vendor's command-mode syntax is one closed line:
//
//   channel-group channel-group-number mode {active | auto [non-silent] | desirable [non-silent]
//                                          | on | passive}
//
// (Command Reference, Cisco IOS XE Amsterdam 17.2.x (Catalyst 9600 Switches), Layer 2/3 Commands,
// `channel-group`,
// https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9600/software/release/17-2/command_reference/b_172_9600_cr/layer_2_3_commands.html
// ; "Configuring EtherChannels", Catalyst 9500 IOS XE 16.6.x prints the same line as
// `{auto [non-silent] | desirable [non-silent] | on} | {active | passive}`, with `non-silent` described as
// "(Optional) ... Use in PAgP mode with the auto or desirable keyword" -
// https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/16-6/configuration_guide/b_166_lyr2_lyr3_9500_cg/b_166_lyr2_lyr3_9500_cg_chapter_011.html .)
//
// Three things follow, and each one was a silence here before this change:
//
//   * `mode` is the only word that may follow the group number. The handler read the mode with
//     `indexOf('mode')` and dropped every other word, so `channel-group 5 flurbish` printed
//     `Creating a port-channel interface Port-channel 5` and joined the port: a typo built a bundle and moved
//     the link's forwarding, the class the undo side was fixed for in #1510.
//   * A mode with no word after it is an incomplete line, not `active`: `channel-group 5 mode` was applied as
//     `mode active`, where a box stops at the missing keyword.
//   * Nothing may follow the mode. The one word the syntax admits there is `non-silent`, which the vendor
//     binds to the two PAgP modes this console refuses (`% Invalid mode: auto`), so no `non-silent` line here
//     is one a box would take.
//
// A word is accepted where a box accepts one: `mode` abbreviates to any prefix (`channel-group 5 mo active`),
// because it is the only keyword in that position. The number *with no mode at all* was still taken here; that
// line is settled separately - a box answers `% Incomplete command.` - in
// test/channel-group-needs-a-mode.test.js. The PAgP sentence keeps priority over the tail refusal, so
// `channel-group 5 mode auto non-silent` still reports the fault that cannot be fixed here.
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
function model(m) { return catalog.filter(function (s) { return s.model === m; })[0]; }
const SWITCH = model('generic-switch');
const CAT2960 = model('C2960X-24TS-L');
const CAT48 = model('C2960X-48FPS-L');
const ROUTER = model('generic-router');

function lab(spec) {
  const t = new Topology();
  const dev = t.addDevice(spec || SWITCH, 'sw1');
  const cli = new CliSession(dev, t, new Simulator(t));
  cli.run('enable');
  cli.run('configure terminal');
  return { t: t, dev: dev, cli: cli };
}
function say(env, cmd) { return ((env.cli.run(cmd).output) || []).map(String); }
function at(env, port, line) { env.cli.run('interface ' + port); return say(env, line); }
function firstPort(env) {
  return [...env.dev.interfaces.values()].filter(function (i) {
    return i.type !== 'console' && i.type !== 'subinterface';
  })[0].name;
}
const RECEIPT = /^Creating a port-channel interface Port-channel \d+$/;
const HEAD_REFUSAL = /^% channel-group takes the group number and, after it, only "mode": the word "(.*)" was not used, and nothing was changed$/;
const TAIL_REFUSAL = /^% channel-group takes the group number and one mode, and then nothing: the word "(.*)" was not used, and nothing was changed$/;
const INCOMPLETE = /^% Incomplete command: channel-group \d+ mode active\|passive\|on$/;

// ---------------------------------------------------------------- a typo does not build a bundle
console.log('\nA word where `mode` belongs builds nothing:');
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 flurbish');
  ok(out.length === 1, 'one line answers the line', JSON.stringify(out));
  const m = HEAD_REFUSAL.exec(out[0] || '');
  ok(!!m, 'the answer is the refusal that names the slot', out[0]);
  ok(!!m && m[1] === 'flurbish', 'it quotes the word that was typed', m && m[1]);
  ok(!out.some(function (l) { return RECEIPT.test(l); }), 'no `Creating a port-channel interface` receipt');
  ok(!(env.dev.config.lags || {})['5'], 'no channel group 5 exists afterwards', JSON.stringify(env.dev.config.lags));
  ok(say(env, 'show etherchannel summary').indexOf('Number of channel-groups in use: 0') !== -1,
    'the summary still counts no group');
  ok((env.dev.config.lags ? Object.keys(env.dev.config.lags).length : 0) === 0,
    'the device holds no bundle at all');
}
{
  const env = lab(SWITCH);
  const out = at(env, firstPort(env), 'channel-group 5 flurbish');
  ok(HEAD_REFUSAL.test(out[0] || ''), 'a generic-switch answers the same sentence', out[0]);
  ok(!(env.dev.config.lags || {})['5'], 'and builds nothing either');
}
{
  const env = lab(CAT48);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 flurbish');
  ok(HEAD_REFUSAL.test(out[0] || ''), 'a 48-port Catalyst answers the same sentence', out[0]);
}

// ---------------------------------------------------------------- the word before `mode`
console.log('\nA mode word without its keyword is not a mode:');
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 active');
  const m = HEAD_REFUSAL.exec(out[0] || '');
  ok(!!m && m[1] === 'active', '`channel-group 5 active` quotes "active"', out[0]);
  ok(!(env.dev.config.lags || {})['5'], 'and creates no group');
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 on non-silent');
  const m = HEAD_REFUSAL.exec(out[0] || '');
  ok(!!m && m[1] === 'on', '`channel-group 5 on non-silent` quotes the first word out of place', out[0]);
  ok(!(env.dev.config.lags || {})['5'], 'and creates no group');
}

// ---------------------------------------------------------------- the word after the mode
console.log('\nNothing follows the mode:');
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 mode active flurbish');
  const m = TAIL_REFUSAL.exec(out[0] || '');
  ok(!!m && m[1] === 'flurbish', '`... mode active flurbish` quotes "flurbish"', out[0]);
  ok(!(env.dev.config.lags || {})['5'], 'no group 5 was created');
  ok(!out.some(function (l) { return RECEIPT.test(l); }), 'and no receipt was printed');
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 mode on non-silent');
  const m = TAIL_REFUSAL.exec(out[0] || '');
  ok(!!m && m[1] === 'non-silent',
    '`non-silent` is refused after `on`, the mode the vendor binds it not to', out[0]);
  ok(!(env.dev.config.lags || {})['5'], 'and no group was created');
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 mode passive 7');
  const m = TAIL_REFUSAL.exec(out[0] || '');
  ok(!!m && m[1] === '7', 'a number after the mode is quoted too', out[0]);
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 mode active foo bar');
  const m = TAIL_REFUSAL.exec(out[0] || '');
  ok(!!m && m[1] === 'foo bar', 'two surplus words are quoted as one run', out[0]);
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 mode auto non-silent');
  ok(/^% Invalid mode: auto \(use active\|passive\|on\)$/.test(out[0] || ''),
    'the PAgP sentence still wins on a line that carries a PAgP mode', out[0]);
  ok(!(env.dev.config.lags || {})['5'], 'and nothing was built');
}

// ---------------------------------------------------------------- a mode with no word after it
console.log('\nA mode with nothing after it is an incomplete line:');
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 mode');
  ok(INCOMPLETE.test(out[0] || ''), '`channel-group 5 mode` names the form', out[0]);
  ok(out.length === 1, 'one line, and no receipt', JSON.stringify(out));
  ok(!(env.dev.config.lags || {})['5'], 'no group was created from the missing word');
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 m');
  ok(INCOMPLETE.test(out[0] || ''), 'the abbreviated keyword stops the same way', out[0]);
}

// ---------------------------------------------------------------- an existing group is untouched
console.log('\nA refused line changes nothing that already exists:');
{
  const env = lab(CAT2960);
  at(env, 'Gi1/0/1', 'channel-group 7 mode on');
  const out = at(env, 'Gi1/0/2', 'channel-group 7 flurbish');
  ok(HEAD_REFUSAL.test(out[0] || ''), 'the second port is refused', out[0]);
  // `mode on` is stored under the model's own name for it, `static` (engine/cli.js `canonicalMode`).
  ok((env.dev.config.lags || {})['7'] && env.dev.config.lags['7'].mode === 'static',
    'group 7 keeps its mode', JSON.stringify((env.dev.config.lags || {})['7']));
  ok(((env.dev.config.lags || {})['7'].members || []).length === 1,
    'and its one member', JSON.stringify((env.dev.config.lags || {})['7'].members));
  ok(((env.dev.config.lags || {})['7'].members || []).indexOf('Gi1/0/2') === -1,
    'the refused port did not join it');
  const run = say(env, 'show running-config').join('\n');
  const block = run.split('interface GigabitEthernet1/0/2')[1] || '';
  ok(!/^\schannel-group/m.test(block.split('interface ')[0]),
    'the second port has no `channel-group` line in the running config', block.split('interface ')[0]);
  ok(say(env, 'show etherchannel summary').indexOf('Number of channel-groups in use: 1') !== -1,
    'the summary still counts one group');
}
{
  const env = lab(CAT2960);
  at(env, 'Gi1/0/1', 'channel-group 3 mode active');
  const out = at(env, 'Gi1/0/1', 'channel-group 9 flurbish');
  ok(HEAD_REFUSAL.test(out[0] || ''), 'a refused line on a member is refused', out[0]);
  ok(!(env.dev.config.lags || {})['9'], 'and does not open the group it names');
  ok((((env.dev.config.lags || {})['3'] || {}).members || []).indexOf('Gi1/0/1') !== -1,
    'the port stays in the group it was in');
}

// ---------------------------------------------------------------- the lines a box takes still work
console.log('\nEvery form the vendor line admits still works here:');
{
  const env = lab(CAT2960);
  let out = at(env, 'Gi1/0/1', 'channel-group 8 mode active');
  ok(out.some(function (l) { return RECEIPT.test(l); }), '`channel-group 8 mode active` still builds the bundle',
    JSON.stringify(out));
  ok((env.dev.config.lags || {})['8'] && env.dev.config.lags['8'].members.indexOf('Gi1/0/1') !== -1,
    'and joins the port');
  out = at(env, 'Gi1/0/1', 'channel-group 8 mode passive');
  ok(/passive/.test(out.join(' ')), '`mode passive` is still applied', JSON.stringify(out));
  ok((env.dev.config.lags || {})['8'].mode === 'lacp-passive', 'and the group is LACP passive',
    JSON.stringify((env.dev.config.lags || {})['8']));
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 9 mo active');
  ok(out.some(function (l) { return RECEIPT.test(l); }), '`mo` is accepted as `mode`', JSON.stringify(out));
  ok((env.dev.config.lags || {})['9'] && env.dev.config.lags['9'].mode === 'lacp-active',
    'and the group is LACP active', JSON.stringify((env.dev.config.lags || {})['9']));
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 10 mode static');
  ok(!!(env.dev.config.lags || {})['10'], '`mode static` is still taken (this console owns that spelling)',
    JSON.stringify(out));
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 4096 mode active');
  ok(!!(env.dev.config.lags || {})['4096'], 'the top of the stated range still builds', JSON.stringify(out));
}

// ---------------------------------------------------------------- the undo side is unchanged
console.log('\nThe undo side keeps the sentence it already had:');
{
  const env = lab(CAT2960);
  at(env, 'Gi1/0/1', 'channel-group 5 mode active');
  const out = say(env, 'no channel-group 5 flurbish');
  ok(/^% no channel-group takes the group number and nothing after it: the word "flurbish" was not used, and nothing was changed$/.test(out[0] || ''),
    '`no channel-group 5 flurbish` is refused in its own words', out[0]);
  ok((((env.dev.config.lags || {})['5'] || {}).members || []).indexOf('Gi1/0/1') !== -1,
    'and the port stays in group 5');
}

// ---------------------------------------------------------------- a box that cannot bundle says so
console.log('\nA device that cannot bundle answers about its capability, not about the word:');
{
  const env = lab(ROUTER);
  const port = firstPort(env);
  const out = at(env, port, 'channel-group 5 flurbish');
  ok(/has no l2-forward capability$/.test(out[0] || ''), 'the router names the capability', out[0]);
  const out2 = at(env, port, 'channel-group 5 mode');
  ok(/has no l2-forward capability$/.test(out2[0] || ''),
    'and the capability check runs before the tail check, so the order cannot drift', out2[0]);
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
