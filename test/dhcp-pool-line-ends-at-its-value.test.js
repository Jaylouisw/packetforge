'use strict';
// A DHCP pool value line ends at its last value: `dns-server 8.8.8.8 flurbish` kept "flurbish" as a server
//
// The pool sub-mode's seven value lines were the one place the console still swallowed a word it did not know
// (docs/CLI.md, "A word the console does not know is never swallowed"; docs/plans/word-after-a-value.md, step 2).
// Two of them were worse than silent: `dns-server` joins every token and `excluded-address` concatenates every
// token, so a stray word became a *value*, the pool failed validation, and every host on the subnet went
// unaddressed - told `no-pool`, a reason that names the server's address rather than the typo. The other five
// dropped the word and configured what came before it, with no witness at all.
//
// A list is still a list: `dns-server 1.1.1.1 8.8.8.8` is two servers and `excluded-address a b` is two
// exclusions, so those two lines check each token where it is typed rather than refusing the second. The five
// single-value lines refuse a token past their last value with the sentence the interface handlers print.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');
const dhcpLib = require('../engine/dhcp');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
const ROOT = path.join(__dirname, '..');
const specs = loadCatalog(path.join(ROOT, 'devices'));
function spec(model) {
  const s = specs.find(function (x) { return x.model === model; });
  if (!s) throw new Error('missing spec ' + model);
  return s;
}

// A router holding one open pool, driven line by line.
function poolSession(lines) {
  const t = new Topology();
  t.addDevice(spec('ISR 4331'), 'r1');
  const dev = t.getDevice('r1');
  const s = new CliSession(dev, t, new Simulator(t));
  const outputs = [];
  ['enable', 'configure terminal', 'ip dhcp pool lan'].concat(lines || []).forEach(function (c) {
    const r = s.run(c);
    outputs.push(((r && r.output) || []).join('\n'));
  });
  return { t: t, dev: dev, s: s, outputs: outputs, last: outputs[outputs.length - 1] || '' };
}
function thePool(dev) {
  return (dev.config.dhcpPools || []).filter(function (p) { return p.name === 'lan'; })[0] || null;
}

const WORD = 'flurbish';

// ---------------------------------------------------------------------------
console.log('\nEvery value line refuses a word past its last value, and names it:');
{
  const CASES = [
    ['network', 'network 10.0.0.0 255.255.255.0 ' + WORD, 'takes a network and an optional mask'],
    ['network (prefix form)', 'network 10.0.0.0/24 ' + WORD, 'takes a network and an optional mask'],
    ['default-router', 'default-router 10.0.0.1 ' + WORD, 'takes one address'],
    ['range', 'range 10.0.0.100 10.0.0.110 ' + WORD, 'takes a start and an end'],
    ['host', 'host 10.0.0.104 aa:bb:cc:00:00:98 ' + WORD, 'takes an address and a MAC'],
    ['dns-server', 'dns-server 8.8.8.8 ' + WORD, 'takes one or more IPv4 addresses'],
    ['excluded-address', 'excluded-address 10.0.0.105 ' + WORD, 'takes an address or an address range'],
    ['excluded address (two words)', 'excluded address 10.0.0.105 ' + WORD,
      'takes an address or an address range']
  ];
  for (const c of CASES) {
    const env = poolSession([c[1]]);
    ok(new RegExp('"' + WORD + '"').test(env.last), c[0] + ' quotes the word back', env.last);
    ok(env.last.indexOf('nothing was changed') !== -1, c[0] + ' says nothing was changed', env.last);
    ok(env.last.indexOf(c[2]) !== -1, c[0] + ' names the values it does take', env.last);
    const p = thePool(env.dev) || {};
    const wrote = [p.network, p.mask, p.gateway, p.dns, p.rangeStart, p.rangeEnd, p.leaseSec].some(function (v) {
      return v !== undefined && v !== null;
    }) || (p.excluded && p.excluded.length) || (p.reservations && Object.keys(p.reservations).length);
    ok(!wrote, c[0] + ' stored nothing', JSON.stringify(p));
  }
}

// ---------------------------------------------------------------------------
console.log('\nA list is a list, and a number list keeps its three places:');
{
  const env = poolSession(['dns-server 1.1.1.1 8.8.8.8']);
  ok(thePool(env.dev).dns === '1.1.1.1 8.8.8.8', 'two DNS servers are still two servers',
    String(thePool(env.dev).dns));
  ok(env.last === '', 'and the line says nothing, as a box says nothing', JSON.stringify(env.last));

  const ex = poolSession(['excluded-address 10.0.0.105 10.0.0.106']);
  ok(Array.isArray(thePool(ex.dev).excluded) && thePool(ex.dev).excluded.length === 2,
    'two excluded addresses are still two', JSON.stringify(thePool(ex.dev).excluded));
  const range = poolSession(['excluded-address 10.0.0.5-10.0.0.10']);
  ok(thePool(range.dev).excluded[0] === '10.0.0.5-10.0.0.10', 'and the a-b form is still an exclusion',
    JSON.stringify(thePool(range.dev).excluded));

  const lease = poolSession(['lease 0 12 0']);
  ok(String(thePool(lease.dev).leaseSec) === '43200', '`lease 0 12 0` is still twelve hours',
    String(thePool(lease.dev).leaseSec));
  const inf = poolSession(['lease infinite']);
  ok(thePool(inf.dev).leaseSec === 'infinite', 'and `lease infinite` is still the word',
    String(thePool(inf.dev).leaseSec));

  const net = poolSession(['network 10.5.0.0/24']);
  ok(thePool(net.dev).network === '10.5.0.0' && thePool(net.dev).mask === '255.255.255.0',
    'the `/prefix` form still splits into network and mask',
    JSON.stringify([thePool(net.dev).network, thePool(net.dev).mask]));

  const host = poolSession(['host aa:bb:cc:00:00:98 10.0.0.104']);
  ok(thePool(host.dev).reservations['aa:bb:cc:00:00:98'] === '10.0.0.104',
    'a reservation in the MAC-first order is still stored', JSON.stringify(thePool(host.dev).reservations));
}

// ---------------------------------------------------------------------------
console.log('\nThe value that was already there survives the refused line:');
{
  const env = poolSession([
    'network 10.0.0.0 255.255.255.0',
    'default-router 10.0.0.1',
    'dns-server 1.1.1.1',
    'excluded-address 10.0.0.105',
    'lease 0 12 0',
    'host 10.0.0.104 aa:bb:cc:00:00:98'
  ]);
  ok(env.last === '', 'the six valid lines said nothing', JSON.stringify(env.last));
  const bad = [
    'network 10.9.0.0 255.255.255.0 ' + WORD,
    'default-router 10.9.0.1 ' + WORD,
    'dns-server 8.8.8.8 ' + WORD,
    'excluded-address 10.9.0.105 ' + WORD,
    'lease 1 ' + WORD,
    'host 10.9.0.104 aa:bb:cc:00:00:99 ' + WORD
  ];
  for (const line of bad) {
    const r = env.s.run(line);
    ok(/^%/.test(((r && r.output) || [''])[0] || ''), '`' + line.split(' ')[0] + ' ... ' + WORD + '` is refused',
      JSON.stringify(r && r.output));
  }
  const p = thePool(env.dev);
  ok(p.network === '10.0.0.0' && p.mask === '255.255.255.0', 'the network is the one that was accepted',
    p.network + '/' + p.mask);
  ok(p.gateway === '10.0.0.1', 'the gateway too', String(p.gateway));
  ok(p.dns === '1.1.1.1', 'and the DNS list is not the typo', String(p.dns));
  ok(p.excluded.length === 1 && p.excluded[0] === '10.0.0.105', 'the exclusion list is unchanged',
    JSON.stringify(p.excluded));
  ok(String(p.leaseSec) === '43200', 'the lease is still twelve hours', String(p.leaseSec));
  ok(Object.keys(p.reservations).length === 1, 'and no second reservation appeared',
    JSON.stringify(p.reservations));
}

// ---------------------------------------------------------------------------
console.log('\n`lease` names the token that is not a number, and the fourth number:');
{
  const word = poolSession(['lease 1 ' + WORD]);
  ok(/"flurbish" is not a number/.test(word.last), 'a word where a number belongs is quoted', word.last);
  ok(!/Incomplete/.test(word.last), 'and is not reported as a missing argument', word.last);
  ok(thePool(word.dev).leaseSec === undefined, 'so no lease is stored', String(thePool(word.dev).leaseSec));

  const fourth = poolSession(['lease 1 2 3 4']);
  ok(/"4"/.test(fourth.last) && /nothing after it/.test(fourth.last), 'a fourth number is refused by name',
    fourth.last);

  const zero = poolSession(['lease 0']);
  ok(/longer than zero/.test(zero.last), '`lease 0` is still the zero-length refusal it was', zero.last);
}

// ---------------------------------------------------------------------------
console.log('\nThe refused line does not take the pool out of service:');
{
  // The fault this closes, named: the stray word used to be stored *as a server*, and a pool holding it fails
  // validation - so every host on the subnet went unaddressed while `show ip dhcp pool` blamed the address.
  const looksTheSame = dhcpLib.validatePool(dhcpLib.normalizePool({
    name: 'lan', network: '10.0.0.0', mask: '255.255.255.0', rangeStart: '10.0.0.100',
    rangeEnd: '10.0.0.110', gateway: '10.0.0.1', dns: '8.8.8.8 ' + WORD
  }));
  ok(!looksTheSame.ok && looksTheSame.errors.some(function (e) { return e.code === 'E_DHCP_BAD_DNS'; }),
    'the pool a swallowed word would have made is the one that cannot serve',
    JSON.stringify(looksTheSame.errors));

  const topo = new Topology();
  const r = topo.addDevice(spec('generic-router'));
  r.name = 'R1';
  const pc = topo.addDevice(spec('generic-pc'));
  pc.name = 'PC1';
  topo.connect(pc.id, 'eth0', r.id, 'Gi0/0');
  const sim = new Simulator(topo);
  const rs = new CliSession(r, topo, sim);
  ['enable', 'configure terminal', 'interface Gi0/0', 'ip address 10.0.0.1 255.255.255.0', 'exit',
    'ip dhcp pool lan', 'network 10.0.0.0 255.255.255.0', 'default-router 10.0.0.1',
    'dns-server 1.1.1.1', 'range 10.0.0.100 10.0.0.110', 'dns-server 8.8.8.8 ' + WORD,
    'exit', 'end'].forEach(function (c) { rs.run(c); });
  const ps = new CliSession(pc, topo, sim);
  ['enable', 'configure terminal', 'interface eth0', 'ip address dhcp', 'exit', 'end']
    .forEach(function (c) { ps.run(c); });

  const res = sim.ping(pc.id, '10.0.0.1', { count: 1 });
  const dhcpEvents = res.events.filter(function (e) { return e.type === 'dhcp'; });
  const ack = dhcpEvents.filter(function (e) { return e.phase === 'ack'; })[0];
  ok(!!ack, 'a host still gets an ACK after the refused line', JSON.stringify(dhcpEvents));
  ok(ack && ack.ip === '10.0.0.100', 'with the first address in the range', ack && String(ack.ip));
  const lease = pc.interfaces.get('eth0').dhcpLease;
  ok(lease && lease.dns.indexOf('1.1.1.1') !== -1, 'and the server list is the one that was accepted',
    JSON.stringify(lease && lease.dns));
  ok(lease && lease.dns.indexOf(WORD) === -1, 'not the word', JSON.stringify(lease && lease.dns));
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
