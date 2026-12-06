'use strict';
// One table for the `no` forms that restore a default (#1685).
//
// A receipt is the only signal a simulator gives that a line moved the box, so a receipt shaped exactly like
// a change over a value that was already there is worse than silence: it tells the operator their line did
// something. Measured on 5f9ee9d2, one session, nothing configured but the OSPF process (`ospf router-id
// 1.1.1.1`) and a fresh Gi0/0:
//
//   r1(config-if)#no ip ospf cost      OSPF cost reset on Gi0/0          <- OSPF derived this cost; never set
//   r1(config-if)#no ip ospf cost      OSPF cost reset on Gi0/0          <- and again
//   r1(config-if)#no ip ospf area      OSPF area reset on Gi0/0          <- already the router-level area
//   r1(config-if)#no ip ospf priority  OSPF priority reset to 1 on Gi0/0 (it was already the default)
//   r1(config-if)#no ip ospf passive   OSPF active on Gi0/0              <- it was never passive
//   r1(config-if)#no speed             Speed auto-negotiation on Gi0/0   <- the port was already auto
//   r1(config-if)#no duplex            Duplex auto (full) on Gi0/0       <- and already auto
//   r1(config-if)#no clock rate        Clock rate cleared - this end is now DTE   <- on an RJ45 port, where
//                                                                          `clock rate 64000` is refused by
//                                                                          name and there is no DCE or DTE
//
// VRRP's three words were fixed first (8903de01, #1688) and their rows here guard that fix rather than the new
// work: the shape is theirs - the fact, then `nothing changed` after a comma, with no `%` in front, because
// nothing failed. Every branch reads the value first and only then writes; a `no` that really does move a
// value keeps the sentence it has always had, byte for byte.
//
// docs/plans/no-form-receipts.md is the plan this finishes.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const ROUTER = catalog.filter(function (s) { return s.model === 'generic-router'; })[0];
const SERIAL = catalog.filter(function (s) { return s.model === '2811'; })[0];

function lab(spec, name) {
  const t = new Topology();
  const dev = t.addDevice(spec, name || 'r1');
  const cli = new CliSession(dev, t, new Simulator(t));
  function run(cmd) {
    const r = cli.run(cmd);
    return ((r && r.output) || []).map(String).join('\n');
  }
  return { t: t, dev: dev, cli: cli, run: run };
}

// The value the branch owns, read straight off the device: a receipt is a claim, this is the claim's subject.
function ospfOverride(dev, port) {
  const list = (dev.config.ospf && dev.config.ospf.interfaces) || [];
  return list.filter(function (x) { return x.name === port; })[0] || null;
}
function vrrpGroup(dev, port) {
  return (dev.config.vrrp || []).filter(function (g) { return g.vrid === 42 && g.interface === port; })[0] || null;
}

const CASES = [
  {
    label: 'no ip ospf cost',
    spec: ROUTER, port: 'Gi0/0',
    config: ['ospf router-id 1.1.1.1'],
    noop: 'no ip ospf cost',
    noopReceipt: /^OSPF cost on Gi0\/0 is already the rate's own 1 \(1G\), nothing changed$/,
    move: 'ip ospf cost 20',
    moveReceipt: /^OSPF cost 20 on Gi0\/0$/,
    changeReceipt: /^OSPF cost reset on Gi0\/0$/,
    stored: function (dev) { const o = ospfOverride(dev, 'Gi0/0'); return o ? o.cost : undefined; },
    atDefault: undefined, afterMove: 20
  },
  {
    label: 'no ip ospf area over an unset router-level area',
    spec: ROUTER, port: 'Gi0/0',
    config: ['ospf router-id 1.1.1.1'],
    noop: 'no ip ospf area',
    noopReceipt: /^OSPF area on Gi0\/0 is already the router-level area 0, nothing changed$/,
    move: 'ip ospf area 0.0.0.5',
    moveReceipt: /^OSPF area 0\.0\.0\.5 on Gi0\/0$/,
    changeReceipt: /^OSPF area reset on Gi0\/0$/,
    stored: function (dev) { const o = ospfOverride(dev, 'Gi0/0'); return o ? o.area : undefined; },
    atDefault: undefined, afterMove: '0.0.0.5'
  },
  {
    label: 'no ip ospf area over a named router-level area',
    spec: ROUTER, port: 'Gi0/0',
    config: ['ospf router-id 1.1.1.1', 'ospf area 0.0.0.9'],
    noop: 'no ip ospf area',
    noopReceipt: /^OSPF area on Gi0\/0 is already the router-level area 0\.0\.0\.9, nothing changed$/,
    move: 'ip ospf area 0.0.0.5',
    moveReceipt: /^OSPF area 0\.0\.0\.5 on Gi0\/0$/,
    changeReceipt: /^OSPF area reset on Gi0\/0$/,
    stored: function (dev) { const o = ospfOverride(dev, 'Gi0/0'); return o ? o.area : undefined; },
    atDefault: undefined, afterMove: '0.0.0.5'
  },
  {
    label: 'no ip ospf priority',
    spec: ROUTER, port: 'Gi0/0',
    config: ['ospf router-id 1.1.1.1'],
    noop: 'no ip ospf priority',
    noopReceipt: /^OSPF priority on Gi0\/0 is already 1 \(the default\), nothing changed$/,
    move: 'ip ospf priority 5',
    moveReceipt: /^OSPF priority 5 on Gi0\/0$/,
    changeReceipt: /^OSPF priority reset to 1 on Gi0\/0$/,
    stored: function (dev) { const o = ospfOverride(dev, 'Gi0/0'); return o ? o.priority : undefined; },
    atDefault: undefined, afterMove: 5
  },
  {
    label: 'no ip ospf passive',
    spec: ROUTER, port: 'Gi0/0',
    config: ['ospf router-id 1.1.1.1'],
    noop: 'no ip ospf passive',
    noopReceipt: /^OSPF on Gi0\/0 is already active, nothing changed$/,
    move: 'ip ospf passive',
    moveReceipt: /^OSPF passive on Gi0\/0$/,
    changeReceipt: /^OSPF active on Gi0\/0$/,
    stored: function (dev) { const o = ospfOverride(dev, 'Gi0/0'); return o ? !!o.passive : false; },
    atDefault: false, afterMove: true
  },
  {
    label: 'no speed',
    spec: ROUTER, port: 'Gi0/0',
    noop: 'no speed',
    noopReceipt: /^Speed on Gi0\/0 is already auto-negotiation, nothing changed$/,
    move: 'speed 100',
    moveReceipt: /^Speed 100M on Gi0\/0$/,
    changeReceipt: /^Speed auto-negotiation on Gi0\/0$/,
    stored: function (dev) { return dev.interfaces.get('Gi0/0').speedMbps; },
    atDefault: null, afterMove: 100
  },
  {
    label: 'no duplex',
    spec: ROUTER, port: 'Gi0/0',
    noop: 'no duplex',
    noopReceipt: /^Duplex on Gi0\/0 is already auto \(full\), nothing changed$/,
    move: 'duplex full',
    moveReceipt: /^Duplex full on Gi0\/0$/,
    changeReceipt: /^Duplex auto \(full\) on Gi0\/0$/,
    stored: function (dev) { return dev.interfaces.get('Gi0/0').duplexMode; },
    atDefault: 'auto', afterMove: 'full'
  },
  {
    label: 'no clock rate on a serial port already DTE',
    spec: SERIAL, port: 'Se0/0/0',
    noop: 'no clock rate',
    noopReceipt: /^No clock rate on Se0\/0\/0: this end is DTE, nothing changed$/,
    move: 'clock rate 64000',
    moveReceipt: /^Clock rate set to 64000 bps on Se0\/0\/0/,
    changeReceipt: /^Clock rate cleared - this end is now DTE$/,
    // A fresh serial port carries no `clockRateBps` key at all, and "no clock" is what both spellings mean.
    stored: function (dev) { return dev.interfaces.get('Se0/0/0').clockRateBps || null; },
    atDefault: null, afterMove: 64000
  },
  {
    label: 'no vrrp 42 priority',
    spec: ROUTER, port: 'Gi0/0',
    ifaceConfig: ['ip address 10.0.0.1 255.255.255.0', 'vrrp 42 ip 10.0.0.254'],
    noop: 'no vrrp 42 priority',
    noopReceipt: /^VRRP group 42 priority is already 100 \(the default\), nothing changed$/,
    move: 'vrrp 42 priority 120',
    moveReceipt: /^VRRP group 42 priority 120$/,
    changeReceipt: /^VRRP group 42 priority reset to 100$/,
    stored: function (dev) { const g = vrrpGroup(dev, 'Gi0/0'); return g ? g.priority : undefined; },
    atDefault: 100, afterMove: 120
  },
  {
    label: 'no vrrp 42 preempt',
    spec: ROUTER, port: 'Gi0/0',
    ifaceConfig: ['ip address 10.0.0.1 255.255.255.0', 'vrrp 42 ip 10.0.0.254'],
    // A fresh group preempts, so the "already off" state is one real `no` away.
    from: ['no vrrp 42 preempt'],
    noop: 'no vrrp 42 preempt',
    noopReceipt: /^VRRP group 42 preemption is already disabled, nothing changed$/,
    move: 'vrrp 42 preempt',
    moveReceipt: /^VRRP group 42 preempt enabled$/,
    changeReceipt: /^VRRP group 42 preempt disabled$/,
    stored: function (dev) { const g = vrrpGroup(dev, 'Gi0/0'); return g ? g.preempt : undefined; },
    atDefault: false, afterMove: true
  },
  {
    label: 'no vrrp 42 timers advertise',
    spec: ROUTER, port: 'Gi0/0',
    ifaceConfig: ['ip address 10.0.0.1 255.255.255.0', 'vrrp 42 ip 10.0.0.254'],
    noop: 'no vrrp 42 timers advertise',
    noopReceipt: /^VRRP group 42 already advertises every 1 s, nothing changed$/,
    move: 'vrrp 42 timers advertise 3',
    moveReceipt: /^VRRP group 42 advertises every 3 s$/,
    changeReceipt: /^VRRP group 42 advertises every 1 s$/,
    stored: function (dev) { const g = vrrpGroup(dev, 'Gi0/0'); return g ? g.advertSec : undefined; },
    atDefault: 1, afterMove: 3
  }
];

function opened(row) {
  const env = lab(row.spec);
  env.run('enable');
  env.run('configure terminal');
  for (const c of (row.config || [])) env.run(c);
  env.run('interface ' + row.port);
  for (const c of (row.ifaceConfig || [])) env.run(c);
  for (const c of (row.from || [])) env.run(c);
  return env;
}

section('1. A `no` over the default reports the state and says nothing changed');
for (const row of CASES) {
  const env = opened(row);
  const before = env.run('show running-config');
  const first = env.run(row.noop);
  ok(row.noopReceipt.test(first), row.label + ': says the value is already the default', first);
  ok(!/^\s*%/m.test(first), row.label + ': a no-op is not an error, so no line starts with `%`', first);
  ok(!/reset|cleared/.test(first), row.label + ': and no word of a change', first);

  const second = env.run(row.noop);
  ok(second === first, row.label + ': typing it a second time says the same thing', second);

  const after = env.run('show running-config');
  ok(after === before, row.label + ': two no-ops write nothing to the configuration');
  ok(row.stored(env.dev) === row.atDefault, row.label + ': and the stored value is still the default',
    String(row.stored(env.dev)));
}

section('2. A `no` that really moves the value keeps its change sentence');
for (const row of CASES) {
  const env = opened(row);
  const moved = env.run(row.move);
  ok(row.moveReceipt.test(moved), row.label + ': the setting moves off the default', moved);
  ok(row.stored(env.dev) === row.afterMove, row.label + ': and is stored', String(row.stored(env.dev)));

  const changed = env.run(row.noop);
  ok(row.changeReceipt.test(changed), row.label + ': the `no` reports the change', changed);
  ok(!/nothing changed/.test(changed), row.label + ': and does not claim nothing moved', changed);
  ok(row.stored(env.dev) === row.atDefault, row.label + ': the value is back at the default',
    String(row.stored(env.dev)));
}

section('3. The positive forms are no-ops too, and say so');
{
  const env = lab(ROUTER);
  env.run('configure terminal');
  env.run('interface Gi0/0');
  const speed = env.run('speed auto');
  ok(/^Speed on Gi0\/0 is already auto-negotiation, nothing changed$/.test(speed),
    '`speed auto` over a port already auto-negotiating says nothing moved', speed);
  const duplex = env.run('duplex auto');
  ok(/^Duplex on Gi0\/0 is already auto \(full\), nothing changed$/.test(duplex),
    'and so does `duplex auto`', duplex);
}
{
  const env = lab(ROUTER);
  env.run('configure terminal');
  env.run('ospf router-id 1.1.1.1');
  env.run('interface Gi0/0');
  ok(/^OSPF passive on Gi0\/0$/.test(env.run('ip ospf passive')), '`ip ospf passive` sets it');
  const again = env.run('ip ospf passive');
  ok(/^OSPF on Gi0\/0 is already passive, nothing changed$/.test(again),
    'typing it again says it was already passive', again);
}

section('4. `no clock rate` on a port that cannot clock clears nothing and claims nothing');
{
  const env = lab(ROUTER);
  env.run('configure terminal');
  env.run('interface Gi0/0');
  const positive = env.run('clock rate 64000');
  const negative = env.run('no clock rate');
  ok(/^% clock rate is only configurable on a serial interface \(Gi0\/0 is rj45\)$/.test(positive),
    'the positive form names the serial-only rule', positive);
  ok(negative === positive,
    'and the `no` form gives the same answer instead of a clear it cannot perform', negative);
  ok(!/DTE|DCE/.test(negative),
    'an RJ45 port is neither DCE nor DTE, so neither word is printed', negative);
  ok(env.dev.interfaces.get('Gi0/0').clockRateBps == null, 'and no clock was invented');
}

section('5. The change sentences the table quotes are still the ones printed');
{
  const env = lab(ROUTER);
  env.run('configure terminal');
  env.run('ospf router-id 1.1.1.1');
  env.run('interface Gi0/0');
  env.run('ip ospf cost 20');
  ok(/^OSPF cost reset on Gi0\/0$/.test(env.run('no ip ospf cost')), '`no ip ospf cost` still resets');
  env.run('ip ospf priority 5');
  ok(/^OSPF priority reset to 1 on Gi0\/0$/.test(env.run('no ip ospf priority')),
    '`no ip ospf priority` still resets to 1, with no parenthetical');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
