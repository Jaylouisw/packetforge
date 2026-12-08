'use strict';
// A DHCP pool address line checks the address it is given: `default-router flurbish` stored the word
//
// After #2012 every pool line stops at its last value and the two list lines check each token, but the
// single-address lines still stored whatever word they were handed. `default-router flurbish`, `range
// 10.0.0.10 flurbish` and `network flurbish 255.255.255.0` each answered nothing, and the pool kept the
// word as its gateway / range end / network. validatePool() then refused the pool, so the server answered
// no DHCPDISCOVER at all and every host on the subnet stayed unaddressed - reported as `no-pool`, a
// reason naming the server's own address rather than the typo. A non-contiguous mask took the same route
// (`network 10.0.0.0 255.0.255.0`), and `default-router 192.168.1.999` - digits and dots, not an address -
// was stored exactly as typed.
//
// The check belongs at the keystroke, like `dns-server` and `excluded-address`: the line refuses a token
// that is not an address, quotes it, and writes nothing. What is *not* checked here is judgement about a
// well-formed pool - a range whose ends are the wrong way round, a gateway outside the subnet, a range
// overlapping the network address - which is still the validator's call at `exit`.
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
const specs = loadCatalog(path.join(__dirname, '..', 'devices'));
function spec(model) {
  const s = specs.find(function (x) { return x.model === model; });
  if (!s) throw new Error('missing spec ' + model);
  return s;
}
function poolSession(lines) {
  const t = new Topology();
  t.addDevice(spec('ISR 4331'), 'r1');
  const dev = t.getDevice('r1');
  const s = new CliSession(dev, t, new Simulator(t));
  ['enable', 'configure terminal', 'ip dhcp pool lan'].concat(lines || []).forEach(function (c) {
    s.run(c);
  });
  return { t: t, dev: dev, s: s };
}
function thePool(dev) {
  return (dev.config.dhcpPools || []).filter(function (p) { return p.name === 'lan'; })[0] || null;
}
function said(res) { return ((res && res.output) || []).join('\n'); }

const WORD = 'flurbish';

// ---------------------------------------------------------------------------
console.log('\nA word where an address belongs is refused, quoted, and writes nothing:');
{
  const CASES = [
    ['default-router', 'default-router ' + WORD, 'gateway', WORD],
    ['default-router (dotted non-address)', 'default-router 192.168.1.999', 'gateway', '192.168.1.999'],
    ['range (end)', 'range 10.0.0.10 ' + WORD, 'rangeEnd', WORD],
    ['range (start)', 'range 10.0.0.300 10.0.0.20', 'rangeStart', '10.0.0.300'],
    ['network', 'network ' + WORD + ' 255.255.255.0', 'network', WORD]
  ];
  for (const c of CASES) {
    const env = poolSession([]);
    const pool = thePool(env.dev);
    const out = said(env.s.run(c[1]));
    ok(/^% /.test(out), c[0] + ' answers a refusal', out);
    ok(out.indexOf('"' + c[3] + '"') !== -1, c[0] + ' quotes the word back', out);
    ok(out.indexOf('nothing was changed') !== -1, c[0] + ' says nothing was changed', out);
    ok(pool && pool[c[2]] === undefined, c[0] + ' stored no ' + c[2], JSON.stringify(pool));
    ok(/dhcp/.test(env.s.prompt()), c[0] + ' leaves the operator in the pool', env.s.prompt());
  }
}

console.log('\nA non-contiguous mask is a bad value of the same line, and is refused too:');
{
  const env = poolSession([]);
  const out = said(env.s.run('network 10.0.0.0 255.0.255.0'));
  const pool = thePool(env.dev);
  ok(/^% /.test(out), 'network with a non-contiguous mask is a refusal', out);
  ok(/255\.0\.255\.0/.test(out), 'it quotes the mask', out);
  ok(out.indexOf('nothing was changed') !== -1, 'and says nothing was changed', out);
  ok(pool && pool.network === undefined && pool.mask === undefined,
    'neither the network nor the mask was stored', JSON.stringify(pool));
}

console.log('\nA refused value leaves the value the pool already had, not a half-applied line:');
{
  const env = poolSession(['default-router 10.0.0.1', 'range 10.0.0.100 10.0.0.110',
    'network 10.0.0.0 255.255.255.0']);
  said(env.s.run('default-router ' + WORD));
  said(env.s.run('range 10.0.0.120 ' + WORD));
  said(env.s.run('network ' + WORD + ' 255.255.255.0'));
  const pool = thePool(env.dev);
  ok(pool.gateway === '10.0.0.1', 'the gateway is the one that was already set', String(pool.gateway));
  ok(pool.rangeStart === '10.0.0.100' && pool.rangeEnd === '10.0.0.110',
    'the range is the one that was already set', pool.rangeStart + '-' + pool.rangeEnd);
  ok(pool.network === '10.0.0.0' && pool.mask === '255.255.255.0',
    'the network is the one that was already set', pool.network + ' ' + pool.mask);
  const check = dhcpLib.validatePool(dhcpLib.normalizePool(pool));
  ok(check.ok, 'and the pool still passes the validator it failed before', JSON.stringify(check.errors));
}

console.log('\nThe forms a real pool needs are still taken, and still answer nothing:');
{
  const GOOD = [
    ['default-router', 'default-router 10.0.0.1', function (p) { return p.gateway === '10.0.0.1'; }],
    ['range', 'range 10.0.0.100 10.0.0.110',
      function (p) { return p.rangeStart === '10.0.0.100' && p.rangeEnd === '10.0.0.110'; }],
    ['network (dotted mask)', 'network 10.0.0.0 255.255.255.0',
      function (p) { return p.network === '10.0.0.0' && p.mask === '255.255.255.0'; }],
    ['network (bare prefix)', 'network 10.0.0.0/24',
      function (p) { return p.network === '10.0.0.0' && p.mask === '255.255.255.0'; }],
    // A bare prefix after the network is stored as typed and read as a mask by normalizePool(), which is
    // what the validator, the offer and the running-config all see.
    ['network (separate prefix)', 'network 10.0.0.0 24',
      function (p) {
        const n = dhcpLib.normalizePool(p);
        return n.network === '10.0.0.0' && n.mask === '255.255.255.0';
      }],
    ['network (mask omitted)', 'network 10.0.0.0', function (p) { return p.network === '10.0.0.0'; }]
  ];
  for (const c of GOOD) {
    const env = poolSession([]);
    const out = said(env.s.run(c[1]));
    ok(out === '', c[0] + ' answers nothing, as a pool value line does', out);
    ok(c[2](thePool(env.dev)), c[0] + ' stores what it was given', JSON.stringify(thePool(env.dev)));
  }
}

console.log('\nA well-formed pool is judged by the validator at exit, not by the keystroke:');
{
  const env = poolSession(['network 10.0.0.0 255.255.255.0', 'range 10.0.0.120 10.0.0.100']);
  const pool = thePool(env.dev);
  ok(pool.rangeStart === '10.0.0.120' && pool.rangeEnd === '10.0.0.100',
    'a backwards range is stored as typed', pool.rangeStart + '-' + pool.rangeEnd);
  const out = said(env.s.run('exit'));
  ok(/rangeStart 10\.0\.0\.120 is above rangeEnd 10\.0\.0\.100/.test(out),
    'and `exit` names it in the validator wording', out);
}

console.log('\nA typo never reaches the running-config:');
{
  const env = poolSession(['network 10.0.0.0 255.255.255.0']);
  said(env.s.run('default-router ' + WORD));
  const cfg = said(env.s.run('end')) + said(env.s.run('show running-config'));
  ok(cfg.indexOf('default-router ' + WORD) === -1, 'no default-router line carries the word', cfg);
  ok(/network 10\.0\.0\.0 255\.255\.255\.0/.test(cfg), 'the pool is printed with the network it has', cfg);
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
