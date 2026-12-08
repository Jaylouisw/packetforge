'use strict';
// `channel-group auto` - the word in the number position, which is not a number at all.
//
// The 2960-X configuration guide gives auto-LAG its own procedure, and its step 4 is `[no] channel-group auto`
// with the note "By default, the auto-LAG feature is enabled on the port"; the global half is
// `[no] port-channel auto`, and "auto-LAG is disabled globally and is enabled on all port interfaces. The
// auto-LAG applies to a switch only when it is enabled globally".
//   https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_7_e/configuration_guide/
//   b_1527e_consolidated_2960x_cg/m_lay2_ethchl_cg_2960.html
// The same step is printed on the 3850 (16.1.x), 3650, 9300 (17.15.x), 9500 and 9600 configuration guides, and
// the same guide's `show etherchannel auto` sample output carries the `A - formed by Auto LAG` flag.
//
// This console answered both doors with the id's range - `% Invalid channel group id "auto": a channel group is
// identified by a number, 1-4096` - which tells an operator who typed a documented keyword that they mistyped a
// number, and cannot be acted on: there is no number to correct. Auto-LAG forms a bundle by itself (an LACP
// negotiation with a partner, with no `channel-group <n> mode` line) and this console models none of it, so the
// line is refused by name instead, and nothing is written. research/channel-group-auto-is-auto-lag.md.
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

const SET = /^% channel-group auto is auto-LAG, not a group number: it switches auto-LAG on for this port, which the box has on already and acts on only after `port-channel auto`\. This console models no auto-LAG, so nothing was changed$/;
const NO = /^% no channel-group auto is auto-LAG, not a group number: on the box it switches auto-LAG off for this port\. This console models no auto-LAG, so nothing was changed$/;
const RECEIPT = /^Creating a port-channel interface Port-channel \d+$/;

// ---------------------------------------------------------------- the word is named, not called a number
console.log('\n`channel-group auto` is answered as auto-LAG:');
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group auto');
  ok(out.length === 1, 'one line comes back', JSON.stringify(out));
  ok(SET.test(out[0] || ''), 'the sentence names auto-LAG and the global half that arms it', out[0]);
  ok(!/Invalid channel group id/.test(out.join(' ')),
    'a documented keyword is not reported as a number outside 1-4096', out.join(' '));
  ok(!out.some(function (l) { return RECEIPT.test(l); }), 'no port-channel is created', JSON.stringify(out));
  ok(Object.keys(env.dev.config.lags || {}).length === 0, 'no channel group exists afterwards',
    JSON.stringify(env.dev.config.lags));
  ok(!(env.dev.interfaces.get('Gi1/0/1') || {}).channelGroup, 'the port records no group');
  env.cli.run('end');
  const cfg = say(env, 'show running-config').join('\n');
  const cfgLines = cfg.split('\n').filter(function (l) { return /channel-group/.test(l); }).join(' | ');
  ok(!/channel-group/.test(cfg), 'the running-config carries no channel-group line', cfgLines);
  const summ = say(env, 'show etherchannel summary').join('\n');
  ok(/Number of channel-groups in use: 0/.test(summ), 'the summary still counts zero groups');
  ok(!/Po\d+/.test(summ), 'the summary prints no port-channel row', summ);
}

// ---------------------------------------------------------------- one word, three spellings
console.log('\nThe keyword is read the way the parser reads it - any case, any unique prefix:');
{
  const env = lab(CAT2960);
  ok(SET.test((at(env, 'Gi1/0/1', 'channel-group AUTO') || [''])[0] || ''),
    'AUTO in capitals is the same word');
  ok(SET.test((at(env, 'Gi1/0/1', 'channel-group au') || [''])[0] || ''),
    '`au` is a unique prefix of the only keyword at that node');
  ok(SET.test((at(env, 'Gi1/0/1', 'channel-group aut') || [''])[0] || ''), '`aut` too');
  ok(Object.keys(env.dev.config.lags || {}).length === 0, 'none of the three built a group',
    JSON.stringify(env.dev.config.lags));
}

// ---------------------------------------------------------------- the tail is reported, not swallowed
console.log('\nA word after the keyword is reported:');
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group auto non-silent');
  ok(/^% channel-group auto is auto-LAG/.test(out[0] || ''), 'the auto-LAG sentence still comes first', out[0]);
  ok(/the word "non-silent" after it was not used$/.test(out[0] || ''),
    'the surplus word is named, not dropped', out[0]);
  ok(Object.keys(env.dev.config.lags || {}).length === 0, 'nothing was built');
}

// ---------------------------------------------------------------- the undo side names the same feature
console.log('\n`no channel-group auto` is auto-LAG off, not a group undo:');
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'no channel-group auto');
  ok(out.length === 1, 'one line comes back', JSON.stringify(out));
  ok(NO.test(out[0] || ''), 'the undo names auto-LAG and says it is not modelled', out[0]);
  ok(!/Invalid channel group id/.test(out.join(' ')), 'it is not answered as a bad number', out.join(' '));
  ok(!/not in a channel group/.test(out.join(' ')), 'and not as a port that is in none', out.join(' '));
}

console.log('\nA port in a bundle keeps it:');
{
  const env = lab(CAT2960);
  at(env, 'Gi1/0/1', 'channel-group 1 mode active');
  const out = at(env, 'Gi1/0/1', 'no channel-group auto');
  ok(NO.test((out[0] || '').split(' - ')[0]), 'the auto-LAG sentence is the answer', out[0]);
  ok(/ - Gi1\/0\/1 stays in channel group 1$/.test(out[0] || ''),
    'the sentence says the port did not leave its group', out[0]);
  const g = env.dev.config.lags['1'];
  ok(!!g, 'the group is still there', JSON.stringify(env.dev.config.lags));
  ok(g && g.members.indexOf('Gi1/0/1') !== -1, 'with the port still in it', JSON.stringify(g && g.members));
  ok(g && g.mode === 'lacp-active', 'and its mode untouched', g && g.mode);
  ok(!/removed from channel group/.test(out.join(' ')), 'nothing reports a removal', out.join(' '));
  env.cli.run('end');
  const cfg = say(env, 'show running-config').join('\n');
  ok(/channel-group 1 mode active/.test(cfg), 'the running-config still prints the join', cfg);
  ok(!/no channel-group auto/.test(cfg), 'and gains no auto-LAG line');
}

console.log('\nThe set form on a member changes nothing either:');
{
  const env = lab(CAT2960);
  at(env, 'Gi1/0/1', 'channel-group 1 mode active');
  const out = at(env, 'Gi1/0/1', 'channel-group auto');
  ok(SET.test(out[0] || ''), 'the auto-LAG sentence', out[0]);
  ok(env.dev.config.lags['1'].members.join(',') === 'Gi1/0/1', 'the member list is the same',
    JSON.stringify(env.dev.config.lags['1'].members));
  ok(Object.keys(env.dev.config.lags).length === 1, 'no second group appeared',
    JSON.stringify(Object.keys(env.dev.config.lags)));
}

// ---------------------------------------------------------------- every box answers the same word
console.log('\nThe word is a word on every box, not a number that happened to parse:');
{
  const sw = lab(SWITCH);
  const swPort = firstPort(sw);
  const swOut = at(sw, swPort, 'channel-group auto');
  ok(SET.test(swOut[0] || ''), 'a generic switch answers the same sentence', swOut[0]);
  const rt = lab(ROUTER);
  const rtPort = firstPort(rt);
  const rtOut = at(rt, rtPort, 'channel-group auto');
  ok(/cannot bundle ports into a LAG/.test(rtOut[0] || ''),
    'a box with no L2 capability is still answered about itself, before the word is read', rtOut[0]);
  ok(!(rt.dev.config.lags && Object.keys(rt.dev.config.lags).length), 'and nothing was built on it');
  const rtNo = at(rt, rtPort, 'no channel-group auto');
  ok(NO.test(rtNo[0] || ''), 'its undo still names auto-LAG and changes nothing', rtNo[0]);
}

// ---------------------------------------------------------------- the numbered forms are untouched
console.log('\nThe forms around it still answer as they did:');
{
  const env = lab(CAT2960);
  ok(/Invalid channel group id "flurbish"/.test((at(env, 'Gi1/0/1', 'channel-group flurbish') || [''])[0] || ''),
    'a word that is not a keyword is still an invalid id');
  ok(/^% Incomplete command: channel-group 5 has no mode/.test((at(env, 'Gi1/0/1', 'channel-group 5') || [''])[0] || ''),
    'a bare number is still an incomplete line');
  ok(/^% Invalid mode: auto \(use active\|passive\|on\)$/.test((at(env, 'Gi1/0/1', 'channel-group 5 mode auto') || [''])[0] || ''),
    '`mode auto` is still the PAgP mode sentence, a different word in a different position');
  const join = at(env, 'Gi1/0/1', 'channel-group 5 mode active');
  ok(RECEIPT.test(join[0] || '') && /added to channel group 5/.test(join[1] || ''),
    'the numbered form still builds the bundle', JSON.stringify(join));
  const undo = at(env, 'Gi1/0/1', 'no channel-group 5');
  ok(/removed from channel group 5/.test(undo[0] || ''), 'and its undo still removes it', undo[0]);
  ok(!(env.dev.config.lags || {})['5'], 'the empty group is gone');
  ok(/takes the group number and nothing after it/.test((at(env, 'Gi1/0/2', 'no channel-group 5 mode on') || [''])[0] || ''),
    '`no channel-group 5 mode on` still gets the grammar sentence');
  ok(/is not in a channel group/.test((at(env, 'Gi1/0/2', 'no channel-group') || [''])[0] || ''),
    'a bare undo on a loose port still says where it looked');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
