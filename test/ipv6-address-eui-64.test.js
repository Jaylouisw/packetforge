'use strict';
// `ipv6 address <prefix>/64 eui-64` names a prefix, not an address.
//
// The keyword tells the box to build the low 64 bits itself: "Only the 64-bit network prefix for the address
// needs to be specified; the last 64 bits are automatically computed from the interface ID"
// (Cisco IOS XE 17.15 IP Addressing guide, IPv6 Addressing and Basic Connectivity, step 4 -
// https://www.cisco.com/c/en/us/td/docs/routers/ios-xe/ip-addressing/ip-addressing/m_ip6-add-basic-conn-xe.html;
// the same sentence is in the IOS 15.0S guide and the Catalyst 2960 12.2(55)SE guide). The address the box
// forms is the one it prints, `[EUI]` and all:
//
//   Device# show ipv6 interface gigabitethernet0/1
//   GigabitEthernet0/1 is up, line protocol is up
//   IPv6 is enabled, link-local address is FE80::20B:46FF:FE2F:D940
//   Global unicast address(es):
//   2001:0DB8:c18:1:20B:46FF:FE2F:D940, subnet is 2001:0DB8:c18:1::/64 [EUI]
//     https://www.cisco.com/en/us/td/docs/switches/lan/catalyst2960/software/release/12-2_55_se/configuration/guide/scg_2960/swipv6.html
//     (the same block, for a different platform, at
//      https://www.cisco.com/c/en/us/td/docs/IIOT/switches/ie3x00/config/ip-routing/ip-routing/g_configuring-ipv6-unicast-routing/configuration_examples.html)
//
// and the running-config keeps the line as typed rather than the address it produced:
//
//   Router# show running-config
//   interface Ethernet0
//    ipv6 address 2001:DB8:0:1::/64 eui-64
//     https://www.cisco.com/en/US/docs/ios-xml/ios/ipv6/configuration/15-0sy/ip6-addrg-bsc-con.html
//
// This console read `tokens[1]` only for `link-local` and let `eui-64` fall on the floor: it stored
// `2001:db8::/64` - an all-zero interface ID, which RFC 4291 2.6.1 calls the subnet-router anycast address
// and no host owns - and answered with a receipt for it. The tests below pin the address the port forms, the
// line the config keeps, the answer the box gives when the port is pinged, and the four forms this console
// refuses by name instead of guessing at them.
const path = require('path');
const { Topology, Simulator, CliSession, runCommands, ipv6 } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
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
function cli(t, dev, cmds, exec) {
  const pre = exec ? ['enable'] : ['enable', 'configure terminal'];
  return runCommands(dev, t, null, pre.concat(cmds));
}
function fresh() {
  const t = new Topology();
  return { t: t, r1: t.addDevice(spec('generic', 'generic-router'), 'R1') };
}
const PREFIX = '2001:db8:1::/64';
// The interface ID `eui64FromMac` splices out of Gi0/0 (02:00:00:00:00:00): the universal/local bit is
// flipped, fffe goes in the middle, and the eight groups of the answer are the last four of the address.
function formedFor(prefix) {
  const p = ipv6.parseIpv6(prefix);
  const iid = ipv6.eui64FromMac('02:00:00:00:00:00').split(':').map(function (h) { return parseInt(h, 16); });
  return ipv6.formatIpv6(p.groups.slice(0, 4).concat(iid));
}

// ---------------------------------------------------------------------------
// 1. The address the port forms
// ---------------------------------------------------------------------------
console.log('`ipv6 address 2001:db8:1::/64 eui-64` forms the interface ID from the MAC:');
{
  const { t, r1 } = fresh();
  const mac = r1.interfaces.get('Gi0/0').mac;
  const res = cli(t, r1, ['interface Gi0/0', 'ipv6 address ' + PREFIX + ' eui-64']);
  const held = r1.config.ip6['Gi0/0'];
  const formed = formedFor('2001:db8:1::');
  eq(held && held.addr, formed, 'the port holds the address the interface ID makes, not the prefix');
  eq(held && held.prefix, 64, 'with the /64 it was given');
  eq(held && held.eui64, true, 'and the fact that an interface ID built it');
  ok(res.output.indexOf('IPv6 address 2001:db8:1::ff:fe00:0/64 on Gi0/0 (EUI-64') !== -1,
    'the receipt prints the formed address', res.output);
  ok(res.output.indexOf('(EUI-64: interface ID from the port MAC 0200.0000.0000)') !== -1,
    'and says where the interface ID came from', res.output);
  const macGroups = ipv6.eui64FromMac(mac).split(':').map(function (h) { return parseInt(h, 16); });
  ok(JSON.stringify(ipv6.parseIpv6(held.addr).groups.slice(4)) === JSON.stringify(macGroups),
    'the low four groups are the EUI-64 of this port',
    JSON.stringify(ipv6.parseIpv6(held.addr).groups.slice(4)) + ' vs ' + JSON.stringify(macGroups));
  ok(JSON.stringify(ipv6.parseIpv6(r1.linkLocal6(r1.interfaces.get('Gi0/0'))).groups.slice(4)) ===
    JSON.stringify(macGroups), 'and the link-local on the same port takes them from the same place');
}

// ---------------------------------------------------------------------------
// 2. The line the config keeps, and what happens when it is replayed
// ---------------------------------------------------------------------------
console.log('');
console.log('The running-config keeps the line as typed:');
{
  const { t, r1 } = fresh();
  cli(t, r1, ['interface Gi0/0', 'ipv6 address ' + PREFIX + ' eui-64']);
  const cfg = cli(t, r1, ['end', 'show running-config'], true).output;
  ok(cfg.indexOf(' ipv6 address 2001:db8:1::/64 eui-64') !== -1,
    'the prefix and the keyword are what a box prints back', cfg);
  ok(cfg.indexOf('2001:db8:1::ff:fe00:0') === -1,
    'not the address the keyword produced - that would be a line nobody typed', cfg);

  // Pasteability is the test of that: the printed line, run on another box with the same MAC, has to reach
  // the same state. Reading the file back as a full address would quietly configure a different one.
  const { t: t2, r1: r2 } = fresh();
  cli(t2, r2, ['interface Gi0/0', 'ipv6 address 2001:db8:1::/64 eui-64']);
  eq(r2.config.ip6['Gi0/0'].addr, r1.config.ip6['Gi0/0'].addr,
    'the line replays to the same address on a box with the same port MAC');
  eq(r2.config.ip6['Gi0/0'].eui64, true, 'and to the same kind of address');
  const cfg2 = cli(t2, r2, ['end', 'show running-config'], true).output;
  eq(cfg2, cfg, 'so the two configs are identical, line for line');
}

// ---------------------------------------------------------------------------
// 3. What `show interfaces` says
// ---------------------------------------------------------------------------
console.log('');
console.log('`show interfaces` prints the formed address and marks it:');
{
  const { t, r1 } = fresh();
  cli(t, r1, ['interface Gi0/0', 'ipv6 address ' + PREFIX + ' eui-64']);
  const show = cli(t, r1, ['end', 'show interfaces Gi0/0'], true).output;
  ok(/^\s+ipv6: 2001:db8:1::ff:fe00:0\/64 \(EUI-64\), link-local fe80::/m.test(show),
    'the address is the formed one, named as EUI-64', show);
}

// ---------------------------------------------------------------------------
// 4. The formed address answers on the wire
// ---------------------------------------------------------------------------
console.log('');
console.log('A host on the link reaches the address the keyword formed:');
{
  const t = new Topology();
  t.addDevice(spec('generic', 'generic-switch'), 'SW1');
  const r1 = t.addDevice(spec('generic', 'generic-router'), 'R1');
  const p1 = t.addDevice(spec('generic', 'generic-pc'), 'PC1');
  t.connect('R1', 'Gi0/0', 'SW1', 'Fa0/1');
  t.connect('PC1', 'eth0', 'SW1', 'Fa0/3');
  const sim = new Simulator(t);
  const session = {};
  const at = function (dev) { return (session[dev.name] = session[dev.name] || new CliSession(dev, t, sim)); };
  const cfg = function (dev, lines) {
    at(dev).run('configure terminal');
    lines.forEach(function (l) { return at(dev).run(l); });
    at(dev).run('end');
  };
  cfg(r1, ['interface Gi0/0', 'ipv6 address ' + PREFIX + ' eui-64']);
  cfg(p1, ['interface eth0', 'ipv6 address 2001:db8:1::10/64']);
  const formed = r1.config.ip6['Gi0/0'].addr;
  const text = at(p1).run('ping ' + formed).output.join('\n');
  ok(/Success rate is 100 percent \(5\/5\)/.test(text), 'all five echoes come back to the formed address', text);
  ok(sim.events.filter(function (e) { return e.type === 'icmp6-echo' && e.dev === r1.id; }).length === 5,
    'five echoes left the host', '');
  ok(sim.events.filter(function (e) { return e.type === 'icmp6-received' && e.dev === p1.id; }).length === 5,
    'and five replies came back from the address the keyword formed', '');
}

// ---------------------------------------------------------------------------
// 5. The forms this console refuses by name
// ---------------------------------------------------------------------------
console.log('');
console.log('A prefix length other than 64 is refused, and nothing is configured:');
{
  const { t, r1 } = fresh();
  const res = cli(t, r1, ['interface Gi0/0', 'ipv6 address 2001:db8:1::/80 eui-64']);
  ok(/eui-64 form at \/64 only/.test(res.output), 'the refusal says which length is modelled', res.output);
  ok(/not modelled here/.test(res.output), 'and that a box does accept the others', res.output);
  eq(r1.config.ip6['Gi0/0'], undefined, 'the port holds nothing');
  eq(cli(t, r1, ['end', 'show running-config'], true).output.indexOf('ipv6 address'), -1,
    'and there is no line to paste back');
}
console.log('');
console.log('Host bits beside the keyword are refused, with the bare prefix named:');
{
  const { t, r1 } = fresh();
  const res = cli(t, r1, ['interface Gi0/0', 'ipv6 address 2001:db8:1::1/64 eui-64']);
  ok(/has host bits set/.test(res.output), 'the refusal names what is wrong', res.output);
  ok(/`ipv6 address 2001:db8:1::\/64 eui-64`/.test(res.output),
    'and prints the form it does model', res.output);
  eq(r1.config.ip6['Gi0/0'], undefined, 'nothing was configured');
}
console.log('');
console.log('A keyword this console does not model is named, not dropped:');
{
  const { t, r1 } = fresh();
  const res = cli(t, r1, ['interface Gi0/0', 'ipv6 address 2001:db8:1::1/64 anycast']);
  ok(/the word "anycast" was not used/.test(res.output), 'the word is quoted back', res.output);
  eq(r1.config.ip6['Gi0/0'], undefined, 'and the address it came beside was not configured either');
}
console.log('');
console.log('A third word after `eui-64` is refused:');
{
  const { t, r1 } = fresh();
  const res = cli(t, r1, ['interface Gi0/0', 'ipv6 address ' + PREFIX + ' eui-64 extra']);
  ok(/the word "extra" was not used/.test(res.output), 'the word is quoted back', res.output);
  eq(r1.config.ip6['Gi0/0'], undefined, 'nothing was configured');
}

// ---------------------------------------------------------------------------
// 6. Taking it away
// ---------------------------------------------------------------------------
console.log('');
console.log('`no ipv6 address <prefix>/64 eui-64` removes the address that line formed:');
{
  const { t, r1 } = fresh();
  cli(t, r1, ['interface Gi0/0', 'ipv6 address ' + PREFIX + ' eui-64']);
  const formed = r1.config.ip6['Gi0/0'].addr;
  const res = cli(t, r1, ['interface Gi0/0', 'no ipv6 address ' + PREFIX + ' eui-64']);
  ok(res.output.indexOf('IPv6 address ' + formed + '/64 removed from Gi0/0') !== -1,
    'the receipt names the address that went', res.output);
  eq(r1.config.ip6['Gi0/0'], undefined, 'and the port holds nothing');
  const bare = cli(t, r1, ['interface Gi0/0', 'no ipv6 address']);
  ok(bare.output.indexOf('% No IPv6 address on Gi0/0') !== -1, 'the bare form then says so', bare.output);
}
console.log('');
console.log('A removal that names the address instead of the line is refused, by name:');
{
  const { t, r1 } = fresh();
  cli(t, r1, ['interface Gi0/0', 'ipv6 address ' + PREFIX + ' eui-64']);
  const formed = r1.config.ip6['Gi0/0'].addr;
  const res = cli(t, r1, ['interface Gi0/0', 'no ipv6 address ' + formed + '/64']);
  ok(/formed: the removal names/.test(res.output), 'the refusal says where the address came from', res.output);
  ok(res.output.indexOf('no ipv6 address 2001:db8:1::/64 eui-64') !== -1,
    'and prints the line that removes it', res.output);
  eq(r1.config.ip6['Gi0/0'].addr, formed, 'the address is still there');
}
console.log('');
console.log('A removal with the wrong prefix, or of an address a human typed, is refused:');
{
  const { t, r1 } = fresh();
  cli(t, r1, ['interface Gi0/0', 'ipv6 address ' + PREFIX + ' eui-64']);
  const wrong = cli(t, r1, ['interface Gi0/0', 'no ipv6 address 2001:db8:9::/64 eui-64']);
  ok(/% Invalid address: Gi0\/0 holds 2001:db8:1::ff:fe00:0\/64, not 2001:db8:9::\/64 eui-64/.test(wrong.output),
    'the prefix that is held is printed beside the one asked for', wrong.output);
  ok(/nothing was removed/.test(wrong.output), 'and nothing changed', wrong.output);
  eq(r1.config.ip6['Gi0/0'].eui64, true, 'the port still holds what the keyword formed');

  const { t: t3, r1: r3 } = fresh();
  cli(t3, r3, ['interface Gi0/0', 'ipv6 address 2001:db8:1::1/64']);
  const typed = cli(t3, r3, ['interface Gi0/0', 'no ipv6 address ' + PREFIX + ' eui-64']);
  ok(/nothing was removed/.test(typed.output), 'a typed address is not the one an eui-64 line formed', typed.output);
  eq(r3.config.ip6['Gi0/0'].addr, '2001:db8:1::1', 'and it survives');
}

// ---------------------------------------------------------------------------
// 7. One address, two sources of truth
// ---------------------------------------------------------------------------
console.log('');
console.log('An eui-64 address cancels a pending autoconfiguration, and vice versa:');
{
  const { t, r1 } = fresh();
  cli(t, r1, ['interface Gi0/0', 'ipv6 address autoconfig']);
  eq(r1.interfaces.get('Gi0/0').autoconfig, true, 'the port is waiting for a router');
  cli(t, r1, ['interface Gi0/0', 'ipv6 address ' + PREFIX + ' eui-64']);
  eq(r1.interfaces.get('Gi0/0').autoconfig, false, 'the eui-64 address stops it waiting');
  const cfg = cli(t, r1, ['end', 'show running-config'], true).output;
  ok(cfg.indexOf('ipv6 address autoconfig') === -1, 'and the config keeps one line, not two', cfg);
  ok(cfg.indexOf(' ipv6 address 2001:db8:1::/64 eui-64') !== -1, 'the line that replaced it is there', cfg);

  cli(t, r1, ['configure terminal', 'interface Gi0/0', 'ipv6 address autoconfig']);
  eq(r1.config.ip6['Gi0/0'], undefined, 'autoconfig afterwards takes the manual address away');
}

// ---------------------------------------------------------------------------
console.log('');
console.log('---');
console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
