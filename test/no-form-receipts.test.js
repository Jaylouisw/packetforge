'use strict';
// A `no` that changes nothing must not report a change (#1779, the rest of #1685).
//
// A `no` line is how an operator asks whether a setting came from a template or from the box's own
// defaults, so its receipt must answer that question - not describe the reset it would have performed.
// Seven branches read the old value only after writing the sentence, and `no clock rate` was an eighth
// the plan never named: it cleared a clock that `clock rate` refuses on that port, and called an RJ45
// port DTE (a port with no DCE/DTE at all).
//
//   r1(config-if)#no ip ospf cost        OSPF cost reset on Gi0/0              <- derived, never set
//   r1(config-if)#no ip ospf area        OSPF area reset on Gi0/0              <- already the router area
//   r1(config-if)#no ip ospf priority    OSPF priority reset to 1 ... (it was already the default)
//   r1(config-if)#no ip ospf passive     OSPF active on Gi0/0                 <- it was never passive
//   r1(config-if)#no speed               Speed auto-negotiation on Gi0/0       <- already auto
//   r1(config-if)#no duplex              Duplex auto (full) on Gi0/0           <- already auto
//   r1(config-if)#no clock rate          Clock rate cleared - this end is now DTE
//
// The shape follows the three VRRP words fixed in #1688: the value in force, then `nothing changed`,
// unprefixed - nothing failed, and the web console colours `%` lines as errors. A `no` that really does
// restore a non-default value keeps its sentence byte for byte, and nothing about what the lines *do*
// changes, only what they say.
//
// The default OSPF cost is the one OSPF derives from the link rate (reference bandwidth 100 Mbps divided
// by the interface bandwidth), so a 1G port's is 1: Cisco, "Review OSPF Frequently Asked Questions",
// https://www.cisco.com/c/en/us/support/docs/ip/open-shortest-path-first-ospf/9237-9.html ("If ip ospf
// cost is used on the interface, it overrides this formulated cost") and the IOS command reference's
// `ip ospf cost` ("To reset the path cost to the default value, use the no form of this command"),
// http://www.cisco.com/c/en/us/td/docs/ios-xml/ios/iproute_ospf/command/iro-cr-book/m_ospf-a1.html.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function eq(actual, expected, msg) {
  ok(actual === expected, msg + ' (expected ' + JSON.stringify(expected) +
    ', got ' + JSON.stringify(actual) + ')');
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }

// One device, one port, one session. `setup` runs inside the interface block, so a row can move the
// value off its default before the command under test.
function lab(opts) {
  const t = new Topology();
  const dev = t.addDevice(spec(opts.model || 'generic-router'), 'r1');
  const cli = new CliSession(dev, t, new Simulator(t));
  const run = function (cmds) {
    const lines = [];
    for (const c of cmds) {
      const r = cli.run(c);
      for (const l of (((r && r.output) || []))) {
        const s = String(l);
        if (s && !/^r1[>#(]/.test(s) && !/^Enter configuration commands/.test(s)) lines.push(s);
      }
    }
    return lines;
  };
  const base = ['enable', 'configure terminal'];
  if (opts.ospf !== false) base.push('ospf router-id 1.1.1.1');
  base.push('interface ' + opts.port);
  run(base.concat(opts.setup || []));
  return {
    dev: dev,
    iface: dev.interfaces.get(opts.port),
    run: run,
    one: function (cmd) { return run([cmd])[0]; },
    config: function () { return run(['end', 'show running-config']).join('\n'); }
  };
}

function ovField(dev, port, field) {
  const cfg = dev.config.ospf || {};
  const ov = (cfg.interfaces || []).filter(function (x) { return x && x.name === port; })[0];
  return ov ? ov[field] : undefined;
}

const PORT = 'Gi0/0';
const DEFAULT_ROWS = [
  {
    label: 'no ip ospf cost',
    expect: "OSPF cost on Gi0/0 is already the rate's own 1 (1G), nothing changed",
    command: 'no ip ospf cost',
    value: function (e) { return ovField(e.dev, PORT, 'cost'); }
  },
  {
    label: 'no ip ospf area',
    expect: 'OSPF area on Gi0/0 is already the router-level area 0, nothing changed',
    command: 'no ip ospf area',
    value: function (e) { return ovField(e.dev, PORT, 'area'); }
  },
  {
    label: 'no ip ospf priority',
    expect: 'OSPF priority on Gi0/0 is already 1 (the default), nothing changed',
    command: 'no ip ospf priority',
    value: function (e) { return ovField(e.dev, PORT, 'priority'); }
  },
  {
    label: 'no ip ospf passive',
    expect: 'OSPF on Gi0/0 is already active, nothing changed',
    command: 'no ip ospf passive',
    value: function (e) { return !!ovField(e.dev, PORT, 'passive'); }
  },
  {
    label: 'no speed',
    expect: 'Speed on Gi0/0 is already auto-negotiation, nothing changed',
    command: 'no speed',
    value: function (e) { return e.iface.speedMbps; }
  },
  {
    label: 'speed auto',
    expect: 'Speed on Gi0/0 is already auto-negotiation, nothing changed',
    command: 'speed auto',
    value: function (e) { return e.iface.speedMbps; }
  },
  {
    label: 'no duplex',
    expect: 'Duplex on Gi0/0 is already auto (full), nothing changed',
    command: 'no duplex',
    value: function (e) { return e.iface.duplexMode; }
  },
  {
    label: 'duplex auto',
    expect: 'Duplex on Gi0/0 is already auto (full), nothing changed',
    command: 'duplex auto',
    value: function (e) { return e.iface.duplexMode; }
  }
];

console.log('Over the default, the receipt states the value and says nothing moved:');
const freshConfig = lab({ port: PORT }).config();
for (const row of DEFAULT_ROWS) {
  const e = lab({ port: PORT });
  const before = row.value(e);
  const out = e.run([row.command]);
  eq(out.length, 1, row.label + ' answers one line');
  eq(out[0], row.expect, row.label + ' names the value in force');
  ok(out[0].indexOf('%') !== 0, row.label + ' is not coloured as an error');
  eq(row.value(e), before, row.label + ' left the value alone');
  const again = e.run([row.command]);
  eq(again[0], row.expect, row.label + ' typed twice says the same thing');
  eq(e.config(), freshConfig, row.label + ' left the running-config alone');
}

console.log('\nA `no` that really restores a non-default value keeps its old sentence:');
{
  const cases = [
    { port: PORT, setup: ['ip ospf cost 20'], command: 'no ip ospf cost',
      expect: 'OSPF cost reset on Gi0/0', read: function (e) { return ovField(e.dev, PORT, 'cost'); } },
    { port: PORT, setup: ['ip ospf area 1'], command: 'no ip ospf area',
      expect: 'OSPF area reset on Gi0/0', read: function (e) { return ovField(e.dev, PORT, 'area'); } },
    { port: PORT, setup: ['ip ospf priority 50'], command: 'no ip ospf priority',
      expect: 'OSPF priority reset to 1 on Gi0/0', read: function (e) { return ovField(e.dev, PORT, 'priority'); } },
    { port: PORT, setup: ['ip ospf passive'], command: 'no ip ospf passive',
      expect: 'OSPF active on Gi0/0', read: function (e) { return ovField(e.dev, PORT, 'passive'); } },
    { port: PORT, setup: ['speed 100'], command: 'no speed',
      expect: 'Speed auto-negotiation on Gi0/0', read: function (e) { return e.iface.speedMbps; } },
    { port: PORT, setup: ['speed 100', 'duplex half'], command: 'no duplex',
      expect: 'Duplex auto (full) on Gi0/0', read: function (e) { return e.iface.duplexMode; } }
  ];
  for (const c of cases) {
    const e = lab({ port: c.port, setup: c.setup });
    eq(e.one(c.command), c.expect, c.command + ' after a real change keeps its sentence');
    const after = c.read(e);
    ok(after === undefined || after === null || after === 'auto' || after === false,
      c.command + ' really moved the value back to the default', JSON.stringify(after));
  }
}

console.log('\n`ip ospf passive` typed twice is the same defect from the other side:');
{
  const e = lab({ port: PORT });
  eq(e.one('ip ospf passive'), 'OSPF passive on Gi0/0', 'the first one is a change');
  eq(e.one('ip ospf passive'), 'OSPF on Gi0/0 is already passive, nothing changed',
    'the second says nothing moved');
  eq(e.one('no ip ospf passive'), 'OSPF active on Gi0/0', 'and turning it off is a change');
  eq(e.one('no ip ospf passive'), 'OSPF on Gi0/0 is already active, nothing changed',
    'then turning it off again is not');
}

console.log('\n`no clock rate` on a port that cannot clock is refused, not "cleared":');
{
  const e = lab({ port: PORT, ospf: false });
  const plainNo = e.one('no clock rate');
  const plainYes = e.one('clock rate 64000');
  eq(plainNo, '% clock rate is only configurable on a serial interface (Gi0/0 is rj45)',
    'the no form gives the positive form\'s refusal');
  eq(plainYes, '% clock rate is only configurable on a serial interface (Gi0/0 is rj45)',
    'byte for byte the same refusal');
  ok(!/DTE/.test(plainNo), 'and never calls an RJ45 port DTE');
}

console.log('\nOn a serial end already DTE, `no clock rate` says so - and still clears a real clock:');
{
  const e = lab({ model: '2811', port: 'Se0/0/0', ospf: false });
  eq(e.one('no clock rate'), 'No clock rate on Se0/0/0: this end is DTE, nothing changed',
    'the first `no clock rate` has nothing to clear');
  eq(e.one('no clock rate'), 'No clock rate on Se0/0/0: this end is DTE, nothing changed',
    'and neither does the second');
  eq(e.one('clock rate 64000'), 'Clock rate set to 64000 bps on Se0/0/0 (this end is DCE)',
    'a real clock can be set');
  eq(e.one('no clock rate'), 'Clock rate cleared - this end is now DTE',
    'and clearing it keeps the change sentence');
  eq(e.iface.clockRateBps, null, 'with the port back at no clock');
}

console.log('\n' + (failed ? 'FAILED ' : '') + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
