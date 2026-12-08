'use strict';
// `channel-group <id>` with no `mode` — the one line the tail-grammar test left open.
//
// The vendor's syntax keeps `mode {...}` outside every bracket and its Defaults table says what the box holds
// before the line: "No mode is configured." Two consoles answer the bare number with the parser's sentence,
//
//   SW1-3550(config-if)#channel-group 1
//   % Incomplete command.
//   https://community.cisco.com/t5/routing/basic-question-on-etherchannel/td-p/680724
//
//   SW1(config-if)#channel-group 1
//   % Incomplete command.
//   https://forum.networklessons.com/t/etherchannel-on-cisco-ios-catalyst-switch/1084?page=9
//
// and a third 2960 paste, configuring PAgP first, is answered the same way
// (https://www.scribd.com/document/818426741/01112025-Ether-Channel-Link-Aggregation).
//
// This console defaulted the missing mode to `active`, so `channel-group 5` built the bundle, joined the port and
// changed the link's forwarding — a line no switch applies, with a receipt claiming it had. This pins the refusal,
// its sentence, that nothing is written, and that the mode and membership of a group that already exists survive
// the refused line untouched. research/channel-group-needs-a-mode.md.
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
const RECEIPT = /^Creating a port-channel interface Port-channel \d+$/;
const BARE = /^% Incomplete command: channel-group (\d+) has no mode, and a box keeps none by default - type `channel-group \1 mode active\|passive\|on`; nothing was changed$/;

// ---------------------------------------------------------------- the bare number is incomplete
console.log('\nA group number with no mode is an incomplete line:');
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5');
  ok(out.length === 1, 'one line answers the line', JSON.stringify(out));
  ok(BARE.test(out[0] || ''), 'the answer names the missing mode and the form to type', out[0]);
  ok(!out.some(function (l) { return RECEIPT.test(l); }), 'no `Creating a port-channel interface` receipt');
  ok(!out.some(function (l) { return /added to channel group/.test(l); }), 'no join receipt either');
  ok(!(env.dev.config.lags || {})['5'], 'no channel group 5 exists afterwards', JSON.stringify(env.dev.config.lags));
  ok((env.dev.config.lags ? Object.keys(env.dev.config.lags).length : 0) === 0, 'the device holds no bundle at all');
  ok(say(env, 'show etherchannel summary').indexOf('Number of channel-groups in use: 0') !== -1,
    'the summary still counts no group');
  const cfg = say(env, 'show running-config').join('\n');
  ok(cfg.indexOf('channel-group') === -1, 'show running-config prints no channel-group line');
  ok(cfg.indexOf('interface GigabitEthernet1/0/1') !== -1, 'and the port block is still there, empty');
  const brief = say(env, 'show ip interface brief').join('\n');
  ok(brief.indexOf('Port-channel5') === -1, 'no Port-channel5 row appears in any view');
}
{
  const env = lab(SWITCH);
  const out = at(env, firstPort(env), 'channel-group 5');
  ok(BARE.test(out[0] || ''), 'a generic-switch answers the same sentence', out[0]);
  ok(!(env.dev.config.lags || {})['5'], 'and builds nothing either');
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5   ');
  ok(BARE.test(out[0] || ''), 'trailing spaces do not turn it into a mode', out[0]);
}
{
  // A router is answered about the box before its line is parsed: it cannot bundle at all, so the bare form and
  // the full one meet the same capability sentence and the grammar question never arises.
  const env = lab(ROUTER);
  say(env, 'interface Gi0/0');
  const bare = say(env, 'channel-group 5');
  const full = say(env, 'channel-group 5 mode active');
  ok(/cannot bundle ports into a LAG/.test(bare[0] || ''), 'a router is answered about its capability first', bare[0]);
  ok(bare[0] === full[0], 'the bare form and the full one are answered alike there');
}

// ---------------------------------------------------------------- the id is judged first
console.log('\nThe id is judged before the mode is asked for:');
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group flurbish');
  ok(/^% Invalid channel group id "flurbish"/.test(out[0] || ''), 'a word is still an invalid id, not a missing mode', out[0]);
  const none = say(env, 'channel-group');
  ok(/^% Usage: channel-group <id> mode active\|passive\|on$/.test(none[0] || ''), 'no id at all keeps the Usage line', none[0]);
}

// ---------------------------------------------------------------- a group already switched on is not moved
console.log('\nA refused bare line changes no group that already exists:');
{
  const env = lab(CAT2960);
  at(env, 'Gi1/0/1', 'channel-group 1 mode passive');
  const out = at(env, 'Gi1/0/1', 'channel-group 1');
  ok(BARE.test(out[0] || ''), 'the second, bare line is refused', out[0]);
  const g = (env.dev.config.lags || {})['1'];
  ok(!!g, 'group 1 still exists');
  ok(g && g.mode === 'lacp-passive', 'its mode is still lacp-passive, not rewritten to active', g && g.mode);
  ok(g && g.members.length === 1 && g.members[0] === 'Gi1/0/1', 'the port is still its only member');
  ok(!out.some(function (l) { return RECEIPT.test(l); }), 'no creation receipt for a group that already existed');
  const summary = say(env, 'show etherchannel summary').join('\n');
  ok(summary.indexOf('Number of channel-groups in use: 1') !== -1, 'one group is still in use');
  ok(summary.indexOf('LACP') !== -1, 'the summary still prints LACP, the stored mode');
  const cfg = say(env, 'show running-config').join('\n');
  ok(cfg.indexOf(' channel-group 1 mode passive') !== -1, 'running-config still says `channel-group 1 mode passive`');
}
{
  const env = lab(CAT2960);
  at(env, 'Gi1/0/1', 'channel-group 2 mode on');
  const out = at(env, 'Gi1/0/1', 'channel-group 7');
  ok(BARE.test(out[0] || ''), 'a bare number naming another group is refused', out[0]);
  const g = (env.dev.config.lags || {})['2'];
  ok(!!g && g.members.indexOf('Gi1/0/1') !== -1, 'the port stays in group 2');
  ok(!(env.dev.config.lags || {})['7'], 'and group 7 was not created');
}

// ---------------------------------------------------------------- the door it did not close
console.log('\nThe line with a mode still works, and its siblings still refuse as before:');
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 mode active');
  ok(out.some(function (l) { return RECEIPT.test(l); }), 'the creating receipt is printed', JSON.stringify(out));
  ok(((env.dev.config.lags || {})['5'] || {}).mode === 'lacp-active', 'the group exists in lacp-active');
  ok((env.dev.config.lags['5'].members || []).indexOf('Gi1/0/1') !== -1, 'with the port as a member');
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 mo active');
  ok(out.some(function (l) { return RECEIPT.test(l); }), '`mo` still abbreviates `mode`', JSON.stringify(out));
  ok(((env.dev.config.lags || {})['5'] || {}).mode === 'lacp-active', 'and the abbreviation configures the group');
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 mode');
  ok(/^% Incomplete command: channel-group 5 mode active\|passive\|on$/.test(out[0] || ''),
    'a missing mode word keeps its own sentence', out[0]);
  ok(!(env.dev.config.lags || {})['5'], 'and still builds nothing');
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 flurbish');
  ok(/^% channel-group takes the group number and, after it, only "mode"/.test(out[0] || ''),
    'a word where `mode` belongs keeps its refusal', out[0]);
}
{
  const env = lab(CAT2960);
  const out = at(env, 'Gi1/0/1', 'channel-group 5 mode auto');
  ok(/^% Invalid mode: auto \(use active\|passive\|on\)$/.test(out[0] || ''),
    'the PAgP mode still gets its own sentence', out[0]);
}

// ---------------------------------------------------------------- the undo side is unchanged
console.log('\n`no channel-group` still removes the port:');
{
  const env = lab(CAT2960);
  at(env, 'Gi1/0/1', 'channel-group 1 mode active');
  const out = say(env, 'no channel-group');
  ok(out.length === 1 && /removed from channel group 1/.test(out[0]),
    'the bare undo still names the group it left', JSON.stringify(out));
  ok(!(env.dev.config.lags || {})['1'], 'the empty group is gone');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
