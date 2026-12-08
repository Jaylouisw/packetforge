'use strict';
// A line that stops where a value is due - `% Incomplete command.` on a box, not an invalid value here.
//
// Six lines ended at the value: `clock rate`, `ip access-group`, `vrrp`, `vrrp <vrid> priority`, `ping`,
// `traceroute`. Each answered with the invalid-value sentence and printed `(none)` in the place the operator
// would have typed something, so a line that carried no value at all was reported as a line that carried a bad
// one:
//
//   Router(config-if)#ip access-group
//   % Invalid access list number: (none)
//
// The vendor's error table has a row for the short line and it is not that one: `% Incomplete command.`, "You
// did not enter all of the keywords or values required by this command" (Catalyst 2960-X 15.2(6)E, 9300 17.15.x,
// 9200 17.12.x, "Common CLI Error Messages"; Cisco IOS Software Basic Skills, Table A-3). Two transcripts of a
// serial port show it firing for exactly `clock rate`:
//
//   Router(config-if)#clock rate
//   % Incomplete command.
//   Router(config-if)#clock rate 64000
//   https://www.scribd.com/document/184788857/Configuracion-Del-Router-Con-DCE
//
// For `ping` and `traceroute` a box does not answer at all - it opens the extended dialog (`Protocol [ip]:`,
// Cisco's extended ping/traceroute note, https://www.cisco.com/c/en/us/support/docs/ip/routing-information-protocol-rip/13730-ext-ping-trace.html)
// - and this console has no prompt loop, so it names the missing half in the words `ping ip` already used.
//
// What is pinned here: the sentence for each line, that nothing was written, that a TYPED wrong value keeps its
// invalid-value sentence, and that the `ping ip` form is unchanged. research/empty-value-slot-is-incomplete.md.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function eq(actual, expected, msg) { ok(actual === expected, msg, 'got ' + JSON.stringify(actual)); }
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function model(m) { return catalog.filter(function (s) { return s.model === m; })[0]; }
const R2811 = model('2811');
const ASR = catalog.filter(function (s) { return /ASR 1001-X/.test(s.model); })[0];

function lab(spec, name) {
  const t = new Topology();
  const dev = t.addDevice(spec, name || 'r1');
  return { t: t, sim: new Simulator(t), dev: dev };
}
function say(env, lines, dev) {
  const c = new CliSession(dev || env.dev, env.t, env.sim);
  let out = { output: [] };
  for (const l of lines) out = c.run(l);
  return (out.output || []).map(String);
}
// The answer to one config line, reached through `configure terminal` and an interface when one is named.
function at(env, iface, line) {
  const lines = ['enable', 'configure terminal'];
  if (iface) lines.push('interface ' + iface);
  lines.push(line);
  return say(env, lines);
}

// ---------------------------------------------------------------- clock rate
section('`clock rate` with nothing after it is a short line, not a bad rate');
{
  const env = lab(R2811);
  const ser = [...env.dev.interfaces.values()].filter(function (i) { return i.type === 'serial'; })[0];
  const out = at(env, ser.name, 'clock rate');
  eq(out.length, 1, 'one line, no receipt');
  eq(out[0], '% Incomplete command: clock rate <bps> (give bits per second, e.g. 64000)',
    'the parser sentence, in this console\'s colon shape, with the rate still to come');
  ok(ser.clockRateBps === undefined || ser.clockRateBps === null, 'and no clock was stored',
    JSON.stringify(ser.clockRateBps));

  const bad = at(env, ser.name, 'clock rate banana');
  eq(bad[0], '% Invalid clock rate: banana (give bits per second, e.g. 64000)',
    'a typed word keeps the invalid-value sentence, quoting it');
  ok(ser.clockRateBps === undefined || ser.clockRateBps === null, 'and still nothing is stored');

  const good = at(env, ser.name, 'clock rate 64000');
  ok(/^Clock rate set to 64000 bps/.test(good[0] || ''), 'and the rate itself still applies', good[0]);
  eq(ser.clockRateBps, 64000, 'the port holds it');

  const notSerial = at(env, 'Fa0/0', 'clock rate');
  ok(/^% clock rate is only configurable on a serial interface/.test(notSerial[0] || ''),
    'a copper port is still answered about itself, not with a rate sentence', notSerial[0]);
}

// ---------------------------------------------------------------- ip access-group
section('`ip access-group` with no list named is the same short line');
{
  const env = lab(ASR);
  const out = at(env, 'Gi0', 'ip access-group');
  eq(out[0], '% Incomplete command: ip access-group <acl> in|out',
    'it names both slots rather than inventing list "(none)"');
  ok(!env.dev.aclBindings || !env.dev.aclBindings.Gi0, 'and nothing was bound',
    JSON.stringify(env.dev.aclBindings));

  eq(at(env, 'Gi0', 'ip access-group 101abc in')[0], '% Invalid access list number: 101abc',
    'a typo still gets the invalid-number sentence, quoting the word');
  eq(at(env, 'Gi0', 'ip access-group 101')[0], '% Usage: ip access-group <acl> in|out',
    'and a number with no direction keeps its own usage sentence');
  ok(!env.dev.aclBindings || !env.dev.aclBindings.Gi0, 'neither line bound anything');
}

// ---------------------------------------------------------------- vrrp
section('`vrrp` with no group named, and `vrrp 1 priority` with no number');
{
  const env = lab(ASR);
  const out = at(env, 'Gi0', 'vrrp');
  eq(out[0], '% Incomplete command: vrrp <vrid> ip <address>',
    'the missing group id is a short line, not the id "(none)"');
  ok(!Array.isArray(env.dev.config.vrrp) || env.dev.config.vrrp.length === 0,
    'and no group was left behind', JSON.stringify(env.dev.config.vrrp));

  eq(at(env, 'Gi0', 'vrrp flurbish')[0],
    '% Invalid virtual router id "flurbish": expected a whole number 1-255; the line was not applied',
    'a typed word keeps the invalid-id sentence, quoting it');
  eq(at(env, 'Gi0', 'vrrp 1 ip')[0], '% Incomplete command: vrrp <vrid> ip <address>',
    '`vrrp 1 ip` with no address still asks for the address');

  // A group that exists, so the priority branch is the one reached.
  at(env, 'Gi0', 'ip address 10.0.0.1 255.255.255.0');
  at(env, 'Gi0', 'vrrp 1 ip 10.0.0.5');
  const group = (env.dev.config.vrrp || []).filter(function (g) { return g.vrid === 1 && g.interface === 'Gi0'; })[0];
  ok(!!group, 'the group is there for the next line to change');
  const before = group.priority;

  const bare = at(env, 'Gi0', 'vrrp 1 priority');
  eq(bare[0], '% Incomplete command: vrrp <vrid> priority <1-254>',
    'a bare priority names the range rather than reporting a priority of "(none)"');
  eq(group.priority, before, 'and the priority did not move');
  eq(before, 100, 'which is the group default a box would print');

  eq(at(env, 'Gi0', 'vrrp 1 priority 300')[0],
    '% Invalid priority "300": expected a whole number 1-254; the priority was not changed',
    'a typed number out of range keeps the invalid-priority sentence');
  eq(group.priority, 100, 'and still did not move');
  ok(/^VRRP group 1 priority 150$/.test(at(env, 'Gi0', 'vrrp 1 priority 150')[0] || ''),
    'while a number in range still applies');
  eq(group.priority, 150, 'and is stored');
}

// ---------------------------------------------------------------- ping / traceroute
section('`ping` and `traceroute` with no target name the missing half');
{
  const env = lab(ASR);
  const out = say(env, ['enable', 'ping']);
  eq(out.length, 1, 'a bare `ping` prints one line and sends nothing');
  eq(out[0], '% Incomplete command: ping needs an address or a name ' +
    '(ping <address|name> [<count 1-50> | repeat <count 1-50>] [at <ms>])',
    'it names the target and the whole syntax, instead of a target called "(none)"');

  const withFamily = say(env, ['enable', 'ping ip']);
  eq(withFamily[0], '% Incomplete command: ping ip needs an address or a name ' +
    '(ping <address|name> [<count 1-50> | repeat <count 1-50>] [at <ms>])',
    '`ping ip` already spoke this way, and its sentence is unchanged');

  const bad = say(env, ['enable', 'ping 10.0.0.999']);
  ok(/^% Invalid ping target: 10\.0\.0\.999 \(/.test(bad[0] || ''),
    'a typed address that is not one keeps the invalid-target sentence', bad[0]);

  const tr = say(env, ['enable', 'traceroute']);
  eq(tr.length, 1, 'a bare `traceroute` prints one line and probes nothing');
  eq(tr[0], '% Incomplete command: traceroute <address|name> [max <1-255>]',
    'and names the target it needs');

  eq(say(env, ['enable', 'traceroute 10.0.9.999'])[0],
    '% Invalid traceroute target: 10.0.9.999 (not an IPv4 address, and not a name that could resolve)',
    'a typed typo keeps the invalid-target sentence, unchanged');
}

// ---------------------------------------------------------------- the console's own link words
section('`link state` and `link ... at` name what they need');
{
  const env = lab(ASR);
  eq(say(env, ['enable', 'link state'])[0], '% Incomplete command: link state <linkId>',
    'no id is a short line, not "No such link: (none)"');
  eq(say(env, ['enable', 'link down l1 at'])[0], '% Incomplete command: link down <linkId> at <ms>',
    '`at` with no instant asks for the instant');
  eq(say(env, ['enable', 'link state l9'])[0], '% No such link: l9',
    'an id that was typed and is not there keeps its own sentence');
  eq(say(env, ['enable', 'link down l1 at -5'])[0], '% Invalid time: -5',
    'and a typed instant that is not one keeps its sentence, quoting it');
}

// ---------------------------------------------------------------- the placeholder itself
section('No refusal in this file prints `(none)` as a value');
{
  const answers = [
    at(lab(R2811), 'Se0/0/0', 'clock rate'),
    at(lab(ASR), 'Gi0', 'ip access-group'),
    at(lab(ASR), 'Gi0', 'vrrp'),
    say(lab(ASR), ['enable', 'ping']),
    say(lab(ASR), ['enable', 'traceroute']),
    say(lab(ASR), ['enable', 'link state']),
    say(lab(ASR), ['enable', 'link down l1 at'])
  ];
  const words = answers.map(function (a) { return a.join(' '); }).join(' | ');
  ok(words.indexOf('(none)') === -1, 'the word is gone from every one of them', words);
  ok(answers.every(function (a) { return a.length === 1 && /^% /.test(a[0]); }),
    'and each is still a single sentence, opening with %');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
