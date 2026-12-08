'use strict';
// `ipv6 address <prefix>/64 eui-64` keeps neither half of what it names.
//
// A box forms the low 64 bits from the port's MAC - "Only the 64-bit network prefix for the address needs
// to be specified; the last 64 bits are automatically computed from the interface ID" (Cisco IOS XE 17.15
// IP Addressing guide, IPv6 Addressing and Basic Connectivity; IOS 15.0S; Catalyst 2960 12.2(55)SE) - and
// prints the address it formed, marked [EUI]:
//
//   Switch# show ipv6 interface gigabitethernet0/1
//   Global unicast address(es):
//   2001:0DB8:c18:1:20B:46FF:FE2F:D940, subnet is 2001:0DB8:c18:1::/64 [EUI]
//
// This console dropped the keyword and stored the typed prefix with an all-zero interface ID, which is the
// subnet-router anycast address (RFC 4291 2.6.1): a port that answers for every host on the link, and a
// `show running-config` with no `eui-64` line, so a saved config replayed to the anycast address.
//
// The removal grammar is the vendor's own - `no ipv6 address [ipv6-prefix/prefix-length eui-64]` (Cisco IOS
// IPv6 Command Reference, `ipv6 address eui-64`; Catalyst 2960 15.2(1)E) - and this console answered it as
// a word it did not take. A second keyword that was neither `link-local` nor `eui-64` was silently dropped,
// so `... anycast` configured a plain address and answered as if it had been understood.
const path = require('path');
const v6 = require('../engine/ipv6');
const { Topology, runCommands } = require('../engine');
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
function cli(t, dev, cmds) {
  return runCommands(dev, t, null, ['enable', 'configure terminal'].concat(cmds)).lines;
}
function show(t, dev, cmd) {
  return runCommands(dev, t, null, ['enable', cmd]).lines.join('\n');
}
function cfg(dev) { return JSON.stringify(dev.config.ip6 || {}); }
function fresh(name) {
  const t = new Topology();
  const d = t.addDevice(spec('cisco', 'ISR 4331'));
  d.name = name;
  return { t: t, d: d, mac: d.interfaces.get('Gi0/0/0').mac };
}

const PORT = 'Gi0/0/0';
// Gi0/0/0 of an ISR 4331 in this tree is 02:00:00:00:00:01, whose EUI-64 interface ID is 0:ff:fe00:1 -
// the universal/local bit is flipped and ff:fe is spliced into the middle.
const IID = '0:ff:fe00:1';
const FORMED = '2001:db8:1::ff:fe00:1';

console.log('The keyword forms the interface ID from the port MAC, and the receipt says so:');
let a = fresh('R1');
eq(v6.eui64FromMac(a.mac), IID, 'the port MAC yields the interface ID this test expects');
let out = cli(a.t, a.d, ['interface ' + PORT, 'ipv6 address 2001:db8:1::/64 eui-64']);
eq(out[out.length - 1], 'IPv6 address ' + FORMED + '/64 on ' + PORT + ' (eui-64: interface ID ' + IID +
  ' from the port MAC)', 'the receipt names the formed address, not the anycast one');
const held = (a.d.config.ip6 || {})[PORT];
ok(held && held.addr === FORMED && Number(held.prefix) === 64, 'the port holds the formed address at /64', cfg(a.d));
ok(!(held && held.addr === '2001:db8:1::'), 'and not the subnet-router anycast address the prefix spells');
ok(/ipv6: 2001:db8:1::ff:fe00:1\/64 \(eui-64\)/.test(show(a.t, a.d, 'show interfaces ' + PORT)),
  'show interfaces names the formed address and marks where it came from');

console.log('\nThe configuration keeps the typed line, so replaying it forms the same address:');
const saved = show(a.t, a.d, 'show running-config');
ok(/^\s+ipv6 address 2001:db8:1::\/64 eui-64$/m.test(saved),
  'running-config prints the prefix and the keyword, not the formed address', saved);
let b = fresh('R2');
cli(b.t, b.d, ['interface ' + PORT, 'ipv6 address 2001:db8:1::/64 eui-64']);
function v6lines(text) {
  return text.split(String.fromCharCode(10)).filter(function (l) {
    return l.trim().indexOf('ipv6 address ') === 0;
  }).join(String.fromCharCode(10));
}
eq(v6lines(saved), v6lines(show(b.t, b.d, 'show running-config')),
  'the saved ipv6 lines come back identical on another port');
out = cli(b.t, b.d, ['interface ' + PORT, 'no ipv6 address 2001:db8:1::/64 eui-64']);
eq(out[out.length - 1], 'IPv6 address ' + FORMED + '/64 removed from ' + PORT +
  ' (it was formed from 2001:db8:1::/64 eui-64)', 'the named eui-64 removal takes it away and names both');
eq(cfg(b.d), '{}', 'and the port holds nothing');

console.log('\nThe named eui-64 removal names a prefix and nothing else:');
b = fresh('R3');
cli(b.t, b.d, ['interface ' + PORT, 'ipv6 address 2001:db8:1::/64 eui-64']);
out = cli(b.t, b.d, ['interface ' + PORT, 'no ipv6 address 2001:db8:9::/64 eui-64']);
eq(out[out.length - 1], '% Invalid address: ' + PORT + ' holds ' + FORMED +
  '/64 (formed from 2001:db8:1::/64 eui-64), not 2001:db8:9::/64 eui-64 - nothing was removed',
  'another prefix is refused and named against what the port holds');
ok(cfg(b.d).indexOf(FORMED) !== -1, 'and nothing was removed');
out = cli(b.t, b.d, ['interface ' + PORT, 'no ipv6 address 2001:db8:1::/64']);
eq(out[out.length - 1], '% Invalid address: ' + PORT + ' holds ' + FORMED +
  '/64 (formed from 2001:db8:1::/64 eui-64), not 2001:db8:1::/64 - nothing was removed',
  'the plain named form cannot name the formed address, and says what the port holds');
const typed = fresh('R3B');
cli(typed.t, typed.d, ['interface ' + PORT, 'ipv6 address 2001:db8:7::1/64']);
out = cli(typed.t, typed.d, ['interface ' + PORT, 'no ipv6 address 2001:db8:7::/64 eui-64']);
eq(out[out.length - 1], '% Invalid address: ' + PORT + ' holds 2001:db8:7::1/64, which was typed as an ' +
  'address, not formed by eui-64 - nothing was removed',
  'and the eui-64 form does not remove an address that was typed');

console.log('\nThe forms the sources do not settle are refused by name, and nothing is configured:');
b = fresh('R4');
out = cli(b.t, b.d, ['interface ' + PORT, 'ipv6 address 2001:db8:1::/48 eui-64']);
eq(out[out.length - 1], '% ipv6 address eui-64 needs a /64 prefix: "48" is not a /64, and nothing was configured',
  'a prefix length other than /64 is refused whole');
out = cli(b.t, b.d, ['interface ' + PORT, 'ipv6 address 2001:db8:1:0:1::/64 eui-64']);
eq(out[out.length - 1], '% Invalid address "2001:db8:1:0:1::/64 eui-64": eui-64 forms the low 64 bits from ' +
  'the port MAC, so the prefix must have them zero - nothing was configured',
  'host bits beside the keyword are refused, because two sources for one interface ID is a guess');
eq(cfg(b.d), '{}', 'and neither refusal configured anything');

console.log('\nA second keyword that is not understood is refused, not dropped:');
b = fresh('R5');
out = cli(b.t, b.d, ['interface ' + PORT, 'ipv6 address 2001:db8:1::1/64 anycast']);
eq(out[out.length - 1], '% Unrecognised keyword "anycast" on ipv6 address: this console takes ' +
  '<address>/<prefix>, <prefix>/64 eui-64, <address> link-local, or autoconfig - nothing was configured',
  'the word is quoted back instead of configuring a plain address');
eq(cfg(b.d), '{}', 'and nothing was configured');
cli(b.t, b.d, ['interface ' + PORT, 'ipv6 address 2001:db8:5::1/64']);
const before = cfg(b.d);
out = cli(b.t, b.d, ['interface ' + PORT, 'ipv6 address 2001:db8:1::/64 eui-64 extra']);
ok(/Unrecognised keyword "eui-64 extra"/.test(out.join(' ')), 'a word after the keyword is named too', out.join(' | '));
eq(cfg(b.d), before, 'and an address already configured survives the refusal');

console.log('\nA formed address is still addressable, and the named form removes it too:');
b = fresh('R6');
cli(b.t, b.d, ['interface ' + PORT, 'ipv6 address 2001:db8:1::/64 eui-64']);
out = cli(b.t, b.d, ['interface ' + PORT, 'no ipv6 address ' + FORMED + '/64']);
eq(out[out.length - 1], 'IPv6 address ' + FORMED + '/64 removed from ' + PORT,
  'naming the address it holds removes it, keyword or not');
eq(cfg(b.d), '{}', 'and nothing is left');

console.log('\nSummary: ' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
