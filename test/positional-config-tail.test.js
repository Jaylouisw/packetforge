'use strict';
// Three config-mode doors that take a fixed list of words, and the word after the list (#2032).
//
//   ip dhcp pool <name>
//   ip nat pool <name> <start> <end> netmask <mask>
//   ip nat inside | ip nat outside          (on a port)
//
// Each one read its words and dropped the rest, so a typo applied the line anyway:
//
//   R1(config)#ip dhcp pool P1 flurbish
//   Created DHCP pool P1                    <- and the prompt is (dhcp-config)
//   R1(config)#ip nat pool P 10.0.0.1 10.0.0.9 netmask 255.255.255.0 flurbish
//   NAT pool "P" 10.0.0.1 - 10.0.0.9 netmask 255.255.255.0
//   R1(config-if)#ip nat inside flurbish
//   Interface Gi0 is now the inside interface for NAT
//
// The `no` side of the port line was worse than silent: `no ip nat inside flurbish` left the port branch (its
// guard wanted nothing after the side) and was answered `% Usage: no ip nat pool <name> | no ip nat inside
// source` - two forms that are neither what was typed nor what a port can do.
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
const ROUTER = catalog.filter(function (s) { return s.model === 'ISR 4331'; })[0];
const SWITCH = catalog.filter(function (s) { return s.model === 'Catalyst2960'; })[0];
const WORD = 'flurbish';

function lab(model) {
  const t = new Topology();
  const d = t.addDevice(model || ROUTER, 'R1');
  const cli = new CliSession(d, t, new Simulator(t));
  cli.run('enable');
  cli.run('configure terminal');
  const ports = Array.from(d.interfaces.values()).filter(function (p) { return p.type === 'ethernet'; })
    .map(function (p) { return p.name; });
  return { t: t, dev: d, cli: cli, port: ports[0] };
}

function say(env, cmd) {
  return ((env.cli.run(cmd).output) || []).map(String);
}

function pools(env) {
  return (env.dev.config.dhcpPools || []).map(function (p) { return p.name; });
}

function natPools(env) {
  return Object.keys((env.dev.config.nat && env.dev.config.nat.pools) || {});
}

const TAIL = function (head) {
  return new RegExp('^% ' + head + ' takes .* and nothing after it: the word "' + WORD +
    '" was not used, and nothing was (created|changed)$');
};

console.log('\n1. `ip dhcp pool <name>` takes the name and stops:');
{
  const env = lab();
  const said = say(env, 'ip dhcp pool P1 ' + WORD);
  ok(said.length === 1 && /^% ip dhcp pool takes the pool name and nothing after it: the word "flurbish" was not used, and nothing was created$/
    .test(said[0]), '`ip dhcp pool P1 flurbish` is refused in one line, quoting the word', JSON.stringify(said));
  ok(pools(env).length === 0, 'and no pool was created', JSON.stringify(pools(env)));
  ok(env.cli.mode === 'config', 'and the session is still at (config), not in a pool sub-mode', env.cli.mode);
  const stray = say(env, 'network 10.0.0.0 255.255.255.0');
  ok(stray.some(function (l) { return /^% Unrecognized config command: network /.test(l); }),
    'so the next line is answered as a config-mode line, not written into a pool', stray.join(' '));
  ok(pools(env).length === 0, 'and still no pool exists', JSON.stringify(pools(env)));

  // The control: the same line without the word still opens the pool, and its body still works.
  const good = say(env, 'ip dhcp pool P1');
  ok(/^Created DHCP pool P1$/.test(good.join(' ')), '`ip dhcp pool P1` still creates the pool', good.join(' '));
  ok(env.cli.mode === 'dhcp-pool', 'and enters its sub-mode', env.cli.mode);
  const body = say(env, 'network 10.0.0.0 255.255.255.0');
  ok(!/^%/.test(body.join(' ')), 'and `network` inside it is still accepted', body.join(' '));
}

console.log('\n2. `ip nat pool` takes five words and stops:');
{
  const env = lab();
  const said = say(env, 'ip nat pool P 10.0.0.1 10.0.0.9 netmask 255.255.255.0 ' + WORD);
  ok(said.length === 1 && TAIL('ip nat pool').test(said[0]) && /nothing was created$/.test(said[0]),
    '`ip nat pool ... flurbish` is refused in one line, quoting the word', JSON.stringify(said));
  ok(natPools(env).length === 0, 'and no pool was created', JSON.stringify(natPools(env)));
  say(env, 'end');
  const cfg = say(env, 'show running-config').join('\n');
  ok(!/ip nat pool/.test(cfg), 'and the running-config has no pool line',
    cfg.split('\n').filter(function (l) { return /nat/.test(l); }).join(' | '));
  say(env, 'configure terminal');

  // An existing pool is untouched, and the parse error wins over "already exists".
  ok(/NAT pool/.test(say(env, 'ip nat pool P 10.0.0.1 10.0.0.9 netmask 255.255.255.0').join(' ')),
    'the control line still creates the pool');
  const again = say(env, 'ip nat pool P 10.0.0.1 10.0.0.9 netmask 255.255.255.0 ' + WORD);
  ok(TAIL('ip nat pool').test(again[0] || '') && !/already exists/.test(again.join(' ')),
    'a tail on an existing pool is the parse error, not "already exists"', JSON.stringify(again));
  const dup = say(env, 'ip nat pool P 10.0.0.1 10.0.0.9 netmask 255.255.255.0');
  ok(/already exists/.test(dup.join(' ')), 'and the tail-less duplicate still says so', dup.join(' '));
  ok(natPools(env).length === 1, 'with still one pool', JSON.stringify(natPools(env)));

  // The value faults still answer first: an address and a mask are what the line is wrong about.
  const badAddr = say(env, 'ip nat pool Q 10.0.0.1 fish netmask 255.255.255.0 ' + WORD);
  ok(/Invalid pool address "fish"/.test(badAddr.join(' ')), 'a bad address is still the address sentence',
    badAddr.join(' '));
  const badMask = say(env, 'ip nat pool Q 10.0.0.1 10.0.0.9 netmask 255.0.255.0 ' + WORD);
  ok(/Invalid netmask: 255\.0\.255\.0/.test(badMask.join(' ')), 'and a bad mask is still the mask sentence',
    badMask.join(' '));
  ok(natPools(env).length === 1, 'and neither made a pool', JSON.stringify(natPools(env)));
}

console.log('\n3. `ip nat inside|outside` takes the side and stops:');
{
  const env = lab();
  say(env, 'interface ' + env.port);
  for (const side of ['inside', 'outside']) {
    const said = say(env, 'ip nat ' + side + ' ' + WORD);
    ok(said.length === 1 && /^% ip nat (inside|outside) takes nothing after it: the word "flurbish" was not used, and nothing was changed$/
      .test(said[0]), '`ip nat ' + side + ' flurbish` is refused, quoting the word', JSON.stringify(said));
    ok(env.dev.interfaces.get(env.port).natRole === null || env.dev.interfaces.get(env.port).natRole === undefined,
      'and the port still has no NAT role', String(env.dev.interfaces.get(env.port).natRole));
  }
  const good = say(env, 'ip nat inside');
  ok(/is now the inside interface for NAT/.test(good.join(' ')), '`ip nat inside` still sets the role',
    good.join(' '));
  const again = say(env, 'ip nat outside ' + WORD);
  ok(/takes nothing after it/.test(again[0] || ''), 'and a refused line does not change it either',
    JSON.stringify(again));
  ok(env.dev.interfaces.get(env.port).natRole === 'inside', 'the role is still inside',
    String(env.dev.interfaces.get(env.port).natRole));

  // The undo: the port's own sentence, not the pool/rule usage line.
  const undo = say(env, 'no ip nat inside ' + WORD);
  ok(/^% no ip nat inside takes nothing after it: the word "flurbish" was not used, and nothing was changed$/
    .test(undo[0] || ''), '`no ip nat inside flurbish` is refused by the port\'s sentence', JSON.stringify(undo));
  ok(!/Usage: no ip nat pool/.test(undo.join(' ')), 'and not the pool/rule usage line', undo.join(' '));
  ok(env.dev.interfaces.get(env.port).natRole === 'inside', 'and the role is untouched',
    String(env.dev.interfaces.get(env.port).natRole));
  const cleared = say(env, 'no ip nat inside');
  ok(/is no longer the inside interface|cleared|no NAT role/.test(cleared.join(' ')),
    'while the bare `no ip nat inside` still clears it', cleared.join(' '));
  ok(!env.dev.interfaces.get(env.port).natRole, 'so the port has no role', String(env.dev.interfaces.get(env.port).natRole));

  // `no ip nat inside source ...` is a rule line, and still reaches the rule handler.
  const rule = say(env, 'no ip nat inside source static 10.0.0.5 203.0.113.5');
  ok(/No NAT rules configured/.test(rule.join(' ')), '`no ip nat inside source ...` still reaches the rules',
    rule.join(' '));
}

console.log('\n4. A device without the capability is still told that first:');
{
  const env = lab(SWITCH);
  say(env, 'interface ' + env.port);
  const said = say(env, 'ip nat inside ' + WORD);
  ok(said.length === 1 && /cannot translate addresses: it has no nat capability/.test(said[0]),
    'a switch gets the capability sentence, because it has no NAT to configure', JSON.stringify(said));
  ok(!env.dev.interfaces.get(env.port).natRole, 'and no role was written',
    String(env.dev.interfaces.get(env.port).natRole));
}

console.log('\n5. Nothing a refused line names survives in the config:');
{
  const env = lab();
  const before = JSON.stringify(env.dev.config);
  for (const line of ['ip nat pool P 10.0.0.1 10.0.0.9 netmask 255.255.255.0 ' + WORD,
    'ip dhcp pool P1 ' + WORD]) {
    const said = say(env, line);
    ok(said.length === 1 && /^%/.test(said[0]), '`' + line + '` is one refusal', JSON.stringify(said));
  }
  say(env, 'interface ' + env.port);
  say(env, 'ip nat outside ' + WORD);
  say(env, 'end');
  ok(JSON.stringify(env.dev.config) === before, 'and the whole device config is byte-identical to before',
    before);
}

console.log('');
if (failed) {
  console.error(passed + ' passed, ' + failed + ' failed');
  process.exit(1);
}
console.log(passed + ' passed, 0 failed');
