'use strict';
// `ping ipv6 <hostname>` - the name half of the v6 keyword (#1759 follow-up).
//
// The console took `ping ipv6 <literal>` but refused every name with
//   % Invalid ping target: host6.lab (ping ipv6 takes an IPv6 address)
// and a name is half of what the command documents. Cisco's IOS IPv6 Command Reference for
// `ping ipv6` defines the target as "the address or hostname of the IPv6 host", and says the
// command "attempts to resolve hostnames into IPv6 addresses before trying to resolve them into
// IPv4 addresses" - so the query it sends is an AAAA one, and a name whose zone holds only an A
// has no answer for it. The live IOS XE transcript in research/ping-ipv6-name-lookup.md shows the
// other end of the same rule: a name that cannot be mapped leaves the box with
// `% Unrecognized host or address, or protocol not running.`
//
// This console keeps its own resolver diagnostics (they name the failure and the fix, which the
// vendor's one line does not), so the failure half is the AAAA-shaped version of the lines #1375
// prints for IPv4: the record type and the `dns add` line both name AAAA.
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
const SWITCH = catalog.find(function (s) { return s.model === 'generic-switch'; });
const PC = catalog.find(function (s) { return s.model === 'generic-pc'; });
const ROUTER = catalog.find(function (s) { return s.model === 'generic-router'; });

// One segment carries the client, the v6 neighbour it pings, and the resolver, so the AAAA query
// and the echo both have somewhere to go. The zone is the only place a name exists: nothing here
// is a static `ipv6 host` entry, so a name that resolves proves the lookup ran.
const V6_NEIGHBOUR = '2001:db8:1::1';

function lab() {
  const t = new Topology();
  t.addDevice(SWITCH, 'sw'); t.addDevice(PC, 'h1'); t.addDevice(ROUTER, 'r1'); t.addDevice(ROUTER, 'dns');
  t.connect('h1', 'eth0', 'sw', 'Fa0/1');
  t.connect('r1', 'Gi0/0', 'sw', 'Fa0/2');
  t.connect('dns', 'Gi0/0', 'sw', 'Fa0/3');
  const sim = new Simulator(t);
  const S = {};
  const cli = function (id) { return (S[id] = S[id] || new CliSession(t.getDevice(id), t, sim)); };
  const cfg = function (id, lines) {
    cli(id).run('configure terminal');
    lines.forEach(function (l) { if (l === '!') cli(id).run('exit'); else cli(id).run(l); });
    cli(id).run('end');
  };
  cfg('h1', ['ip name-server 10.0.0.53',
    'interface eth0', 'ip address 10.0.0.2 255.255.255.0', 'ipv6 address 2001:db8:1::10/64', '!']);
  cfg('r1', ['interface Gi0/0', 'ip address 10.0.0.1 255.255.255.0',
    'ipv6 address ' + V6_NEIGHBOUR + '/64', '!']);
  cfg('dns', ['interface Gi0/0', 'ip address 10.0.0.53 255.255.255.0', '!',
    'dns zone lab',
    'dns add v6only AAAA ' + V6_NEIGHBOUR,
    'dns add v4only A 10.0.0.1',
    'dns add both A 10.0.0.1',
    'dns add both AAAA ' + V6_NEIGHBOUR,
    'dns add alias CNAME both.lab',
    'dns add deadend CNAME v4only.lab']);
  return {
    t: t, sim: sim, cli: cli,
    run: function (cmd) { return cli('h1').run(cmd).output; },
    joined: function (cmd) { return cli('h1').run(cmd).output.join('\n'); }
  };
}

console.log('');
console.log('A name under `ping ipv6` is resolved with an AAAA query and echoed over ICMPv6:');
{
  const L = lab();
  const text = L.joined('ping ipv6 v6only.lab');
  ok(!/^% /.test(text.split('\n')[0]), 'the name is accepted, not refused as a non-address', text.split('\n')[0]);
  ok(/^Translating "v6only\.lab"\.\.\.domain server \(10\.0\.0\.53\) \[OK\]$/m.test(text),
    'the lookup line names the server that answered and ends in [OK]', text.split('\n')[0]);
  ok(text.indexOf('Translating') < text.indexOf('Type escape sequence to abort.'),
    'the lookup comes before the sending header, as a box prints it');
  ok(/^Sending 5, 100-byte ICMP Echos to 2001:db8:1::1, timeout is 2 seconds:$/m.test(text),
    'and the target is the address the zone holds, not the name typed', text.split('\n').slice(0, 3).join(' | '));
  ok(!/Echos to v6only\.lab/.test(text), 'the name is not printed where the address belongs');
  ok(/^!!!!!$/m.test(text), 'five echoes, five marks',
    text.split('\n').filter(function (l) { return /^[!.]+$/.test(l); })[0]);
  ok(/Success rate is 100 percent \(5\/5\)/.test(text), 'and the rate is out of five', text);
}

console.log('');
console.log('The count still comes from `repeat`/positional, through the one 1-50 rule:');
{
  const L = lab();
  const two = L.joined('ping ipv6 v6only.lab repeat 2');
  ok(/^Sending 2, 100-byte ICMP Echos to 2001:db8:1::1/m.test(two), '`repeat 2` sends two', two.split('\n')[1]);
  ok(/Success rate is 100 percent \(2\/2\)/.test(two), 'and the rate is out of two', two);
  const positional = L.joined('ping ipv6 v6only.lab 3');
  ok(/^Sending 3, 100-byte ICMP Echos to 2001:db8:1::1/m.test(positional),
    'a positional count works too', positional.split('\n')[1]);
}

console.log('');
console.log('A name the zone holds only an A for has no AAAA answer, and nothing is sent:');
{
  const L = lab();
  const text = L.joined('ping ipv6 v4only.lab');
  ok(/^Translating "v4only\.lab"\.\.\.domain server \(10\.0\.0\.53\)$/m.test(text),
    'the lookup line is printed without [OK]', text.split('\n')[0]);
  ok(/^% Could not resolve "v4only\.lab": NODATA - the name exists on 10\.0\.0\.53 but has no AAAA record$/m.test(text),
    'the failure names the record type that is missing', text.split('\n')[1]);
  ok(/Add an AAAA record: dns add v4only\.lab AAAA <address>/.test(text),
    'and the fix is the AAAA line, not the A one', text.split('\n')[2]);
  ok(!/Sending 5/.test(text), 'no echo header was printed, because no echo was sent', text);
  ok(!/2001:db8/.test(text), 'and no IPv6 address was invented for it');
}

console.log('');
console.log('A CNAME chain is followed to an AAAA, and one that dead-ends at an A-only name is NODATA:');
{
  const L = lab();
  const alias = L.joined('ping ipv6 alias.lab');
  ok(/Translating "alias\.lab"\.\.\.domain server \(10\.0\.0\.53\) \[OK\]/.test(alias),
    'the alias resolves', alias.split('\n')[0]);
  ok(/^Sending 5, 100-byte ICMP Echos to 2001:db8:1::1/m.test(alias),
    'to the address at the end of the chain', alias.split('\n')[1]);
  // The old resolver fell back to `answers[0]`, which for a CNAME chain is the CNAME record itself:
  // the target would have been the name `v4only.lab`, printed where an address belongs.
  const dead = L.joined('ping ipv6 deadend.lab');
  ok(/no AAAA record/.test(dead), 'a chain that ends at an A-only name is NODATA', dead.split('\n')[1]);
  ok(!/Echos to v4only/.test(dead), 'and the CNAME target is never used as the address');
}

console.log('');
console.log('A name that is not in any zone is NXDOMAIN, and the advice points at the zone, not the type:');
{
  const L = lab();
  const text = L.joined('ping ipv6 nosuch.lab');
  ok(/% Could not resolve "nosuch\.lab": NXDOMAIN/.test(text), 'the verdict is NXDOMAIN', text.split('\n')[1]);
  ok(!/Add an AAAA record/.test(text), 'no record type is suggested for a name that does not exist');
  ok(!/Sending/.test(text), 'and nothing was sent', text);
}

console.log('');
console.log('The keyword still refuses an address of the other family, and the other spellings are unchanged:');
{
  const L = lab();
  const v4UnderV6 = L.joined('ping ipv6 10.0.0.1');
  ok(/^% Invalid ping target: 10\.0\.0\.1/.test(v4UnderV6) &&
    /ping ipv6 takes an IPv6 address or a name/.test(v4UnderV6),
    '`ping ipv6 <v4 address>` says what the keyword does take', v4UnderV6.split('\n')[0]);
  ok(!/Sending/.test(v4UnderV6), 'and sends nothing');

  const v6UnderIp = L.joined('ping ip ' + V6_NEIGHBOUR);
  ok(/ping ip takes an IPv4 address or a name/.test(v6UnderIp),
    '`ping ip <v6 address>` still refuses a v6 literal', v6UnderIp);

  const bareName = L.joined('ping v4only.lab');
  ok(/^Sending 5, 100-byte ICMP Echos to 10\.0\.0\.1/m.test(bareName),
    'a bare `ping <name>` still resolves through the A record', bareName.split('\n')[1]);
  const ipName = L.joined('ping ip both.lab');
  ok(/^Sending 5, 100-byte ICMP Echos to 10\.0\.0\.1/m.test(ipName),
    'and `ping ip <name>` takes the A record of a name that has both', ipName.split('\n')[1]);
  const literal6 = L.joined('ping ipv6 ' + V6_NEIGHBOUR);
  ok(/^Sending 5, 100-byte ICMP Echos to 2001:db8:1::1/m.test(literal6),
    'a v6 literal under the keyword is still an address, not a lookup', literal6.split('\n')[1]);
  ok(!/Translating/.test(literal6), 'and no lookup line is printed for an address');
}

console.log('');
console.log('The resolver API answers in the family it was asked for:');
{
  const L = lab();
  const pc = L.t.getDevice('h1');
  const aaaa = L.sim.resolveName(pc, 'both.lab', 'AAAA');
  ok(aaaa.ok === true && aaaa.address === V6_NEIGHBOUR,
    '`AAAA` returns the v6 record of a dual name', JSON.stringify(aaaa.address));
  ok(aaaa.qtype === 'AAAA', 'and says which type it asked for');
  const a = L.sim.resolveName(pc, 'both.lab', 'A');
  ok(a.ok === true && a.address === '10.0.0.1', 'the default still returns the A record',
    JSON.stringify(a.address));
  const noV6 = L.sim.resolveName(pc, 'v4only.lab', 'ipv6');
  ok(noV6.ok === false && noV6.status === 'NODATA' && noV6.qtype === 'AAAA',
    'the keyword spelling selects the same query', JSON.stringify(noV6.status));
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
