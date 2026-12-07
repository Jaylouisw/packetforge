'use strict';
// `ipv6 route <prefix>/<len> <interface>` is the vendor's directly attached static route, and this console
// refused it with a sentence about a misspelt next hop:
//
//   R1(config)#ipv6 route 2001:db8:8::/64 Gi0
//   % Invalid IPv6 next hop "Gi0"
//
// The vendor's syntax is `ipv6 route ipv6-prefix/prefix-length {ipv6-address | interface-id [ipv6-address]}
// [administrative distance]`, and the interface half is a route type of its own: "In directly attached static
// routes, only the output interface is specified. The destination is assumed to be directly attached to this
// interface, so the packet destination is used as the next-hop address" (Cisco IOS XE IP Routing, "IPv6
// Static Routing", https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/ip-routing/b-ip-routing/
// m_ip6-route-static-xe.html). For point-to-point links the 2960 guide adds that there is "no need to
// specify the IPv6 address of the next hop" - the line a lab types.
//
// Nothing about forwarding was missing: `config.routes6` documents `{ dest, prefix, nextHop, iface }`
// (engine/device.js) and `route6To()` already reads `r.iface`, falling back to the packet's own destination
// as the next hop. Only the CLI never parsed the slot, so a modelled route type could not be created. The
// IPv4 sibling has taken the interface form all along (`ip route 10.9.0.0 255.255.0.0 Gi0`).
//
// The distance slot stays out: #1796 refused it and `routes6` still has no distance field.
const path = require('path');
const { Device } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const ROUTER = catalog.filter(function (s) { return /ISR 4331/.test(s.model); })[0];

function build() {
  const dev = new Device('r1', ROUTER);
  const cli = new CliSession(dev, null, null);
  const run = function (line) { return (cli.run(line).output || []).map(String).join('\n'); };
  run('enable');
  run('configure terminal');
  return { dev: dev, cli: cli, run: run };
}
function rows(s) {
  return (s.dev.config.routes6 || []).map(function (r) {
    return r.dest + '/' + r.prefix + ' ' + (r.nextHop || '-') + ' ' + (r.iface || '-');
  }).sort();
}
function v6lines(s) {
  return (s.cli.run('show running-config').output || []).map(String)
    .filter(function (l) { return /^\s*ipv6 route /.test(l); });
}

section('1. The interface-only form is a row, and it forwards');
{
  const s = build();
  const out = s.run('ipv6 route 2001:db8:8::/64 Gi0');
  ok(!/^\s*%/m.test(out), 'the line is accepted, not refused as a bad next hop', out);
  ok(/^IPv6 route 2001:db8:8::\/64 on Gi0/m.test(out), 'the receipt names the interface it goes out of', out);
  ok(rows(s).join(' | ') === '2001:db8:8::/64 - Gi0', 'the row carries the interface and no next hop', rows(s).join(' | '));
  ok(v6lines(s).join(' | ') === 'ipv6 route 2001:db8:8::/64 Gi0',
    'show running-config prints the interface in the slot the box takes it in', v6lines(s).join(' | '));
  const hit = s.dev.route6To('2001:db8:8::5');
  ok(hit && hit.iface === 'Gi0' && hit.type === 'static6',
    'route6To() sends the prefix out Gi0', JSON.stringify(hit));
  ok(hit && hit.via === '2001:db8:8::5', 'and uses the destination as the next hop, as the vendor documents', JSON.stringify(hit));
}

section('2. The optional address after the interface is the same slot');
{
  const s = build();
  const out = s.run('ipv6 route 2001:db8:8::/64 Gi0 2001:db8:9::1');
  ok(!/^\s*%/m.test(out), 'interface then address is accepted', out);
  ok(/via 2001:db8:9::1 on Gi0/.test(out), 'the receipt names both', out);
  ok(rows(s).join(' | ') === '2001:db8:8::/64 2001:db8:9::1 Gi0', 'both are stored on the row', rows(s).join(' | '));
  ok(v6lines(s).join(' | ') === 'ipv6 route 2001:db8:8::/64 Gi0 2001:db8:9::1',
    'and the printed line puts the interface first', v6lines(s).join(' | '));
  const hit = s.dev.route6To('2001:db8:8::5');
  ok(hit && hit.iface === 'Gi0' && hit.via === '2001:db8:9::1',
    'the next hop travels with the interface', JSON.stringify(hit));
}

section('3. Spelling, duplicates and second rows');
{
  const s = build();
  ok(!/^\s*%/m.test(s.run('ipv6 route 2001:db8:8::/64 gi0')), 'a lower-case spelling is taken');
  ok(rows(s).join(' | ') === '2001:db8:8::/64 - Gi0', 'and stored under the panel name', rows(s).join(' | '));
  const again = s.run('ipv6 route 2001:db8:8::/64 Gi0');
  ok(/is already configured: nothing was added/.test(again), 'typing it again is idempotent', again);
  ok(rows(s).length === 1, 'with no second copy', rows(s).join(' | '));
  const other = s.run('ipv6 route 2001:db8:8::/64 Gi0/0/0');
  ok(!/^\s*%/m.test(other) && rows(s).length === 2, 'a different interface is a second row', rows(s).join(' | '));
  s.run('ipv6 route 2001:db8:8::/64 2001:db8::1');
  ok(rows(s).length === 3, 'an address row for the same prefix is a third', rows(s).join(' | '));
  ok(v6lines(s).length === 3, 'and the running-config shows all three', v6lines(s).join(' | '));
}

section('4. The undo names the interface row and nothing else');
{
  const s = build();
  s.run('ipv6 route 2001:db8:8::/64 Gi0');
  s.run('ipv6 route 2001:db8:8::/64 Gi0/0/0');
  s.run('ipv6 route 2001:db8:8::/64 2001:db8::1');
  s.run('ipv6 route 2001:db8:9::/64 Gi0');
  const out = s.run('no ipv6 route 2001:db8:8::/64 Gi0');
  ok(/^IPv6 route 2001:db8:8::\/64 on Gi0 removed$/m.test(out), 'the receipt names the row it removed', out);
  ok(rows(s).join(' | ') === '2001:db8:8::/64 - Gi0/0/0 | 2001:db8:8::/64 2001:db8::1 - | 2001:db8:9::/64 - Gi0',
    'only that row is gone', rows(s).join(' | '));
  const again = s.run('no ipv6 route 2001:db8:8::/64 Gi0');
  ok(/^% IPv6 route 2001:db8:8::\/64 on Gi0 is not configured$/m.test(again),
    'a second removal names what it could not find, in the same words', again);
  s.run('ipv6 route 2001:db8:7::/64 Gi0 2001:db8:9::1');
  s.run('ipv6 route 2001:db8:7::/64 Gi0');
  const both = s.run('no ipv6 route 2001:db8:7::/64 Gi0 2001:db8:9::1');
  ok(/^IPv6 route 2001:db8:7::\/64 via 2001:db8:9::1 on Gi0 removed$/m.test(both),
    'the full row is named by both its words', both);
  ok(rows(s).some(function (r) { return r.indexOf('2001:db8:7::/64 - Gi0') !== -1; }),
    'the interface-only row for the same prefix stays', rows(s).join(' | '));
  const bare = s.run('no ipv6 route 2001:db8:8::/64');
  ok((bare.match(/removed$/mg) || []).length === 2, 'a bare prefix removes both rows for that prefix', bare);
  ok(rows(s).every(function (r) { return r.indexOf('2001:db8:8::/64') === -1; }), 'and no row for it is left', rows(s).join(' | '));
}

section('5. The distance slot is still refused, and the interface slot does not swallow it');
{
  const s = build();
  const only = s.run('ipv6 route 2001:db8:8::/64 Gi0 250');
  ok(/^\s*%/m.test(only), 'a number after the interface is refused', only);
  ok(/administrative distance/.test(only), 'and named as the distance slot', only);
  ok(/"250" was not used/.test(only), 'the word is quoted back', only);
  ok(rows(s).length === 0, 'nothing was added', rows(s).join(' | '));
  const afterAddr = s.run('ipv6 route 2001:db8:8::/64 Gi0 2001:db8:9::1 250');
  ok(/^\s*%/m.test(afterAddr) && rows(s).length === 0,
    'a number after the interface and address is refused too', afterAddr);
  const misspelt = s.run('ipv6 route 2001:db8:8::/64 Gi0/9');
  ok(/^% Invalid IPv6 next hop "Gi0\/9"$/.test(misspelt),
    'a port this box does not have is still a next-hop error', misspelt);
}

section('6. What was accepted before is accepted the same way');
{
  const s = build();
  const add = s.run('ipv6 route 2001:db8:1::/64 2001:db8::1');
  ok(/^IPv6 route 2001:db8:1::\/64 via 2001:db8::1$/.test(add), 'the address form is unchanged', add);
  ok(v6lines(s).join(' | ') === 'ipv6 route 2001:db8:1::/64 2001:db8::1',
    'and prints without an interface', v6lines(s).join(' | '));
  const back = s.run(v6lines(s)[0]);
  ok(/is already configured: nothing was added/.test(back), 'the printed line replays cleanly', back);
  const ifaceLine = s.run('ipv6 route 2001:db8:8::/64 Gi0');
  ok(!/^\s*%/m.test(ifaceLine), 'the interface form is taken', ifaceLine);
  ok(/is already configured/.test(s.run('ipv6 route 2001:db8:8::/64 Gi0')),
    'and its printed line replays cleanly too', v6lines(s).join(' | '));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
