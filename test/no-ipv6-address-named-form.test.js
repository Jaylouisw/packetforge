'use strict';
// `no ipv6 address` is two commands, and this console answered both the same way.
//
// The vendor writes the difference down in the only place it is written down: "To remove all manually
// configured IPv6 addresses from an interface, use the no ipv6 address interface configuration command
// without arguments" (Cisco IOS XE 17.15 IP Routing guide for the Catalyst 9200/9300/9500; Catalyst 2960
// 12.2(55)SE; the Cisco IOS IPv6 Command Reference, ipv6-i1.html). A sentence that says the argument-less
// form removes them all is a sentence that says the named form removes one.
//
// The handler read neither the address nor the prefix: `no ipv6 address 2001:db8:99::1/64` on a port
// holding 2001:db8::1/64 deleted the port's address, cleared a pending autoconfiguration and answered
// "IPv6 address removed from <port>". The IPv4 handler beside it had already been taught out of exactly
// that (#1785's shape, and research/no-ip-address-named-form.md): it reads both words and refuses a name
// the port does not hold, in the box's own two words, saying that nothing was removed.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg); }
}
function eq(actual, expected, msg) {
  ok(actual === expected, msg + ' (expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual) + ')');
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices'));
function spec(vendor, model) {
  const s = catalog.find(function (x) { return x.vendor === vendor && x.model === model; });
  if (!s) throw new Error('missing spec ' + vendor + '/' + model);
  return s;
}

// The console runs one session per device, so every call reopens with the mode prefix it needs.
function cli(t, dev, cmds, sim) {
  return runCommands(dev, t, sim || null, ['enable', 'configure terminal'].concat(cmds)).lines;
}
function show(t, dev, cmd, sim) {
  return runCommands(dev, t, sim || null, ['enable', cmd]).lines.join('\n');
}
function cfg(dev) { return JSON.stringify(dev.config.ip6 || {}); }

const t = new Topology();
const r1 = t.addDevice(spec('cisco', 'ISR 4331'));
r1.name = 'R1';
const PORT = 'Gi0/0/0';
const HELD = '2001:db8::1/64';

console.log('A named removal that names the port\'s address removes it:');
let out = cli(t, r1, ['interface ' + PORT, 'ipv6 address ' + HELD]);
ok(/^IPv6 address 2001:db8::1\/64 on Gi0\/0\/0$/m.test(out.join('\n')), 'the address is configured', out.join(' | '));

// ...uppercase and expanded to eight groups: the same address, spelled differently.
out = cli(t, r1, ['interface ' + PORT, 'no ipv6 address 2001:DB8:0:0:0:0:0:1/64']);
eq(out[out.length - 1], 'IPv6 address 2001:db8::1/64 removed from Gi0/0/0',
  'the receipt names the canonical address it took away');
ok(cfg(r1) === '{}', 'and the configuration no longer holds it', cfg(r1));
ok(!/ipv6:/.test(show(t, r1, 'show interfaces ' + PORT)), 'and the port prints no IPv6 line any more');

console.log('\nA named removal that names another address changes nothing:');
out = cli(t, r1, ['interface ' + PORT, 'ipv6 address ' + HELD]);
out = cli(t, r1, ['interface ' + PORT, 'no ipv6 address 2001:db8:99::1/64']);
eq(out[out.length - 1],
  '% Invalid address: Gi0/0/0 holds 2001:db8::1/64, not 2001:db8:99::1/64 - nothing was removed',
  'the refusal names what the port holds and what was typed');
ok(/ipv6: 2001:db8::1\/64/.test(show(t, r1, 'show interfaces ' + PORT)),
  'the address the port held is still there');
ok(/ipv6 address 2001:db8::1\/64/.test(show(t, r1, 'show running-config')),
  'and its line is still in the configuration');

console.log('\nThe prefix length is part of the name:');
out = cli(t, r1, ['interface ' + PORT, 'no ipv6 address 2001:db8::1/48']);
eq(out[out.length - 1],
  '% Invalid address: Gi0/0/0 holds 2001:db8::1/64, not 2001:db8::1/48 - nothing was removed',
  'the same address at a different length is not the address configured');
ok(/ipv6 address 2001:db8::1\/64/.test(show(t, r1, 'show running-config')), 'nothing was removed');

console.log('\nThe bare form says so when there is nothing to remove, and names what it takes:');
out = cli(t, r1, ['interface ' + PORT, 'no ipv6 address ' + HELD]);
eq(out[out.length - 1], 'IPv6 address 2001:db8::1/64 removed from Gi0/0/0', 'the bare form removes what it holds');
out = cli(t, r1, ['interface ' + PORT, 'no ipv6 address']);
eq(out[out.length - 1], '% No IPv6 address on Gi0/0/0', 'a second bare form reports no address, not a removal');
out = cli(t, r1, ['interface ' + PORT, 'no ipv6 address 2001:db8::1/64']);
eq(out[out.length - 1], '% Invalid address: Gi0/0/0 holds no address, not 2001:db8::1/64 - nothing was removed',
  'a named form on an empty port says the port holds nothing');

console.log('\nA word this console cannot honour is refused, and nothing is touched:');
cli(t, r1, ['interface ' + PORT, 'ipv6 address ' + HELD]);
const before = cfg(r1);
out = cli(t, r1, ['interface ' + PORT, 'no ipv6 address 2001:db8::1/64 link-local']);
// The removal grammar now includes the vendor's eui-64 form (#1953), so the refusal names what it
// takes rather than only what it does not.
ok(out.join(' ').indexOf('takes <address>/<prefix>, <prefix>/64 eui-64, or nothing') !== -1,
  'a trailing word is named and refused', out.join(' | '));
ok(/nothing was removed/.test(out.join(' ')), 'and the refusal says nothing was removed');
out = cli(t, r1, ['interface ' + PORT, 'no ipv6 address 2001:db8:nope/64']);
ok(/Invalid IPv6 address "2001:db8:nope" - nothing was removed/.test(out.join(' ')), 'an address that does not parse is refused', out.join(' | '));
out = cli(t, r1, ['interface ' + PORT, 'no ipv6 address 2001:db8::1/129']);
ok(/Invalid prefix length "129"/.test(out.join(' ')), 'a length outside 0-128 is refused', out.join(' | '));
out = cli(t, r1, ['interface ' + PORT, 'no ipv6 address 2001:db8::1/6x']);
ok(/Invalid prefix length "6x"/.test(out.join(' ')), 'a length that is not digits is refused whole', out.join(' | '));
ok(cfg(r1) === before, 'and the four refusals changed nothing at all', cfg(r1));

console.log('\nA refused named removal does not switch off a pending autoconfiguration:');
const t2 = new Topology();
const r2 = t2.addDevice(spec('cisco', 'ISR 4331'));
r2.name = 'R2';
cli(t2, r2, ['interface ' + PORT, 'ipv6 address autoconfig']);
out = cli(t2, r2, ['interface ' + PORT, 'no ipv6 address 2001:db8::1/64']);
ok(/holds no address, not 2001:db8::1\/64 - nothing was removed/.test(out.join(' ')), 'the refusal is the empty-port sentence', out.join(' | '));
ok(/ipv6 address autoconfig/.test(show(t2, r2, 'show running-config')),
  'and the interface is still asking a router for its address');
ok(/ipv6: autoconfig, no address yet/.test(show(t2, r2, 'show interfaces ' + PORT)), 'which the port still reports');

console.log('\nA learned address is withdrawn by the command that owns it:');
const t3 = new Topology();
const r3 = t3.addDevice(spec('generic', 'generic-router'));
const sw3 = t3.addDevice(spec('generic', 'generic-switch'));
const pc3 = t3.addDevice(spec('generic', 'generic-pc'));
r3.name = 'R3'; sw3.name = 'SW3'; pc3.name = 'PC3';
t3.connect(pc3.id, 'eth0', sw3.id, 'Fa0/1');
t3.connect(r3.id, 'Gi0/0', sw3.id, 'Fa0/3');
cli(t3, r3, ['interface Gi0/0', 'ipv6 address 2001:db8:aa::1/64']);
cli(t3, pc3, ['interface eth0', 'ipv6 address autoconfig']);
const sim3 = new Simulator(t3);
sim3.announceRa();
const learned = (pc3.config.ip6 && pc3.config.ip6.eth0) || null;
ok(!!learned && !!learned.autoconfig, 'the host learned an address from the advertisement',
  JSON.stringify(learned));
if (learned) {
  out = cli(t3, pc3, ['interface eth0', 'no ipv6 address ' + learned.addr + '/' + learned.prefix], sim3);
  ok(out.some(function (l) { return /^SLAAC address .+ removed from eth0$/.test(l); }),
    'the receipt says the address was learned, not typed', out.join(' | '));
  ok(/^IPv6 autoconfiguration disabled on eth0$/.test(out[out.length - 1]),
    'and that the autoconfiguration went with it', out.join(' | '));
  ok(!pc3.config.ip6.eth0, 'the entry is gone');
}

console.log('');
console.log('The bare form is not a synonym for `no ipv6 address autoconfig` either:');
{
  // The same rig, a fresh host: an address on the port, and it was formed rather than typed.
  const t4 = new Topology();
  const r4 = t4.addDevice(spec('generic', 'generic-router'));
  const sw4 = t4.addDevice(spec('generic', 'generic-switch'));
  const pc4 = t4.addDevice(spec('generic', 'generic-pc'));
  r4.name = 'R4'; sw4.name = 'SW4'; pc4.name = 'PC4';
  t4.connect(pc4.id, 'eth0', sw4.id, 'Fa0/1');
  t4.connect(r4.id, 'Gi0/0', sw4.id, 'Fa0/3');
  cli(t4, r4, ['interface Gi0/0', 'ipv6 address 2001:db8:bb::1/64']);
  cli(t4, pc4, ['interface eth0', 'ipv6 address autoconfig']);
  const sim4 = new Simulator(t4);
  sim4.announceRa();
  const learned4 = (pc4.config.ip6 && pc4.config.ip6.eth0) || null;
  ok(!!learned4 && learned4.autoconfig === true, 'the host formed an address from the advertisement',
    JSON.stringify(learned4));
  const formed = learned4 ? learned4.addr + '/' + learned4.prefix : '';
  out = cli(t4, pc4, ['interface eth0', 'no ipv6 address'], sim4);
  eq(out[out.length - 1],
    '% No configured IPv6 address on eth0: ' + formed + ' was formed by autoconfiguration ' +
    '(`no ipv6 address autoconfig` removes it), and nothing was removed',
    'the bare form names the address and the command that owns it');
  ok(!!(pc4.config.ip6 && pc4.config.ip6.eth0 && pc4.config.ip6.eth0.autoconfig),
    'the learned address is still on the port', cfg(pc4));
  ok(pc4.interfaces.get('eth0').autoconfig === true, 'and autoconfiguration is still on');
  ok(/ipv6 address autoconfig/.test(show(t4, pc4, 'show running-config')),
    'so the running-config still asks for it');
  ok(/\(autoconfig\)/.test(show(t4, pc4, 'show interfaces eth0')),
    'and the port still reports the address as learned');
  out = cli(t4, pc4, ['interface eth0', 'no ipv6 address autoconfig'], sim4);
  ok(out.some(function (l) { return /^SLAAC address .+ removed from eth0$/.test(l); }),
    'only `no ipv6 address autoconfig` withdraws it', out.join(' | '));
  ok(!(pc4.config.ip6 && pc4.config.ip6.eth0), 'and the entry is gone');
}

console.log('');
console.log('A port still waiting for a router says what it is waiting for:');
{
  const t5 = new Topology();
  const r5 = t5.addDevice(spec('cisco', 'ISR 4331'));
  r5.name = 'R5';
  cli(t5, r5, ['interface ' + PORT, 'ipv6 address autoconfig']);
  out = cli(t5, r5, ['interface ' + PORT, 'no ipv6 address']);
  eq(out[out.length - 1],
    '% No IPv6 address on Gi0/0/0 (autoconfiguration is on, waiting for a router advertisement)',
    'the bare form names the wait and changes nothing');
  ok(/ipv6: autoconfig, no address yet/.test(show(t5, r5, 'show interfaces ' + PORT)),
    'the port is still waiting for a router advertisement');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
