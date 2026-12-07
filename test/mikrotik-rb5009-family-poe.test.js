'use strict';
// The two RB5009 PoE members were both wrong, and one of them twice.
//
// MikroTik's RB5009UPr+S is the PoE variant of the RB5009: its product pages say PoE-in AND
// PoE-out on all eight Ethernet ports. Neither sheet described that.
//
//   RB5009UPr+S+OUT  claimed `poe-pd` and `poe-pse` but spelt no per-port field, so
//                    isPoePd() put a 12.95 W 802.3af guess on all eight copper sockets
//                    (103.6 W of PD demand on a board that draws 15 W), while isPoePse()
//                    answered false - the box is a router, not a switch, and the rule that
//                    lets a switch's whole port population source power deliberately does
//                    not reach routers. So the 8 x 25 W / 130 W PSE side sourced nothing.
//   RB5009UPr+S+IN   claimed neither capability and spelt no PoE field at all, so the page
//                    was a plain router that could be powered by nothing and power nothing.
//
// Vendor material, both read 2026-12-07:
//   https://mikrotik.com/product/rb5009upr_s_in
//     "Number of DC inputs 3 (DC jack, PoE-IN, 2-pin terminal)"; "Max power consumption
//     without attachments 16 W"; "PoE in 802.3af/at (ether1), Mode B (ether2-ether8)";
//     "PoE in input Voltage 24-57 V"; "PoE-out ports Ether1-Ether8"; "PoE out 802.3af/at";
//     "Total output power 130"; "Number of 1G Ethernet ports with Reverse PoE (PoE-in) 7";
//     "Number of 2.5G Ethernet ports with Reverse PoE (PoE-in) 1"; overview: "we have added
//     PoE-in & PoE-out on all eight Ethernet ports"; "Each PoE-out port can supply up to 25W
//     of power. All the ports combined are limited to 130W"; footnote "*802.3af/at PoE-In
//     only on Ether1!"
//   https://mikrotik.com/product/rb5009_out
//     "Number of DC inputs 2 (PoE-IN, 2-pin terminal)"; "Max power consumption without
//     attachments 15 W"; "PoE in 802.3af/at"; "PoE-in and PoE-out on all eight Ethernet
//     ports" among "9 possible ways of powering"; "Each PoE-out port can supply up to 25W";
//     "All the ports combined are limited to 130W"; "Total output power 130"
//
// Both boards genuinely put both roles on one socket - the IN page even lists a Mode B inlet
// on ether2-ether8 beside an 802.3af/at outlet on Ether1-Ether8 - so this suite asserts both
// numbers on the same port rather than the catalogue's usual "a PSE port is not a PD".
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const PSE_PORT_W = 25;
const BUDGET_W = 130;
const COPPER = ['rj45', 'combo'];

function spec(model) {
  return catalog.filter(function (s) { return s.vendor === 'mikrotik' && s.model === model; })[0];
}
function ports(dev) { return [...dev.interfaces.values()]; }
function copper(dev) {
  return ports(dev).filter(function (p) { return COPPER.indexOf(p.hardware.cage) !== -1; });
}
function declaredClass(sp, name) {
  const own = (sp.interfaces || []).filter(function (i) { return i.name === name; })[0];
  if (own) return own.poeOutClass;
  const t = sp.portTemplate;
  if (t && name.indexOf(t.prefix) === 0) return t.poeOutClass;
  return undefined;
}
function cages(dev) {
  return ports(dev).filter(function (p) { return COPPER.indexOf(p.hardware.cage) === -1; });
}

const ROWS = [
  { file: 'rb5009upr-s-in.json', model: 'RB5009UPr+S+IN', inW: 16, was: 103.6 },
  { file: 'rb5009upr-s-out.json', model: 'RB5009UPr+S+OUT', inW: 15, was: 103.6 }
];

ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.model + ': eight copper sockets, each ' + row.inW + ' W in and ' + PSE_PORT_W + ' W out');

  const sp = spec(row.model);
  ok(!!sp, row.model + ' is in the catalogue (' + row.file + ')');
  if (!sp) { return; }

  const dev = new Topology().addDevice(sp);
  const cu = copper(dev);
  ok(ports(dev).length === 9, row.model + ' cables to nine ports (' + ports(dev).length + ')');
  ok(cu.length === 8, row.model + ' has eight copper sockets (' + cu.length + ')');
  ok(cages(dev).length === 1 && cages(dev)[0].hardware.cage === 'sfp+',
    row.model + "'s ninth port is the 10G SFP+ cage (" +
      cages(dev).map(function (p) { return p.name + '/' + p.hardware.cage; }).join(',') + ')');

  // The silence the guess refills: an absent poeIn is what isPoePd() fills. Every socket
  // here states a number, so there is nothing left to infer.
  const silent = cu.filter(function (p) {
    return p.hardware.poeIn === null || p.hardware.poeIn === undefined;
  });
  ok(silent.length === 0,
    row.model + ': no copper socket is left silent for isPoePd() to fill in',
    silent.map(function (p) { return p.name; }).join(','));

  const wrongIn = cu.filter(function (p) { return p.hardware.poeIn !== row.inW; });
  ok(wrongIn.length === 0,
    row.model + ': every copper socket states the board draw, ' + row.inW + ' W',
    wrongIn.map(function (p) { return p.name + '=' + p.hardware.poeIn; }).join(','));

  const guessed = cu.filter(function (p) { return p.hardware.poeIn === 12.95; });
  ok(guessed.length === 0,
    row.model + ': not one socket keeps the 12.95 W 802.3af guess',
    guessed.map(function (p) { return p.name; }).join(','));

  const wrongOut = cu.filter(function (p) { return p.hardware.poeOut !== PSE_PORT_W; });
  ok(wrongOut.length === 0,
    row.model + ': every copper socket sources the vendor ceiling, ' + PSE_PORT_W + ' W',
    wrongOut.map(function (p) { return p.name + '=' + p.hardware.poeOut; }).join(','));

  // poeOutClass is kept verbatim on the port spec and nothing in the engine reads it, so this
  // reads the declaration the file carries rather than the derived hardware.
  const classes = cu.filter(function (p) { return declaredClass(sp, p.name) !== 'PoE+'; });
  ok(classes.length === 0,
    row.model + ': each one is a PoE+ port - the page prints 802.3af/at both ways',
    classes.map(function (p) { return p.name + '=' + declaredClass(sp, p.name); }).join(','));

  const cage = cages(dev)[0];
  ok((cage.hardware.poeIn === null || cage.hardware.poeIn === undefined) &&
     (cage.hardware.poeOut === null || cage.hardware.poeOut === undefined),
    row.model + ': the fibre cage carries no watts either way');

  ok(dev.poeBudget === BUDGET_W && dev.poeBudgetSource === 'research',
    row.model + ': the budget is the vendor ' + BUDGET_W + ' W, not a model-name guess (' +
      dev.poeBudget + ' W from "' + dev.poeBudgetSource + '")');

  const caps = (sp.capabilities || []).map(function (c) { return String(c).toLowerCase(); });
  ['poe-pd', 'poe-pse', '802.3af', '802.3at'].forEach(function (c) {
    ok(caps.indexOf(c) !== -1, row.model + ' claims ' + c + ' - the pages print both directions');
  });

  const dual = cu.filter(function (p) {
    return typeof p.hardware.poeIn === 'number' && typeof p.hardware.poeOut === 'number';
  });
  ok(dual.length === 8,
    row.model + ': all eight sockets are a PD and a PSE at once (' + dual.length + ')');

  const pseSpec = spec('CRS328-24P-4S+RM');
  const t = new Topology();
  t.addDevice(pseSpec, 'sw');
  t.addDevice(sp, 'r');
  t.connect('r', 'eth1', 'sw', 'eth1');
  const sim = new Simulator(t);
  sim.computePoe();
  const swRow = sim.poe.filter(function (r) { return r.dev === 'sw'; })[0];
  ok(swRow && swRow.used === row.inW,
    row.model + ': a CRS328 bills ' + row.inW + ' W for the one cable into eth1, not ' + row.was +
      ' (' + (swRow ? swRow.used : 'none') + ' W)');
  ok(swRow && swRow.ports[0].powered === true, row.model + ': and that cable passes power');
});

// The board's own envelope: 130 W admits five 25 W loads and refuses the sixth.
{
  console.log('');
  console.log('== 130 W is an envelope, not a label');
  const sp = spec('RB5009UPr+S+IN');
  const pdSpec = {
    vendor: 'test', model: 'PD-25W', label: 'synthetic 25 W PD', category: 'camera',
    capabilities: ['poe-pd'], interfaces: [
      { name: 'eth0', type: 'ethernet', connector: 'rj45', speed: '1G', poeIn: 25 }
    ]
  };
  const t = new Topology();
  t.addDevice(sp, 'r');
  for (let i = 1; i <= 6; i++) {
    t.addDevice(pdSpec, 'pd' + i);
    // force: the sixth cable is legal to plug and illegal to fund, which is the point.
    t.connect('pd' + i, 'eth0', 'r', 'eth' + i, { force: true });
  }
  const sim = new Simulator(t);
  sim.computePoe();
  const row = sim.poe.filter(function (r) { return r.dev === 'r'; })[0];
  ok(row && row.budget === BUDGET_W, 'the router reports the vendor budget (' + (row && row.budget) + ' W)');
  ok(row && row.used === 125, 'five 25 W loads spend 125 of the 130 W (' + (row && row.used) + ' W)');
  const denied = row ? row.ports.filter(function (p) { return !p.powered; }) : [];
  ok(denied.length === 1 && denied[0].iface === 'eth6',
    'the sixth is refused on eth6 (' + denied.map(function (p) { return p.iface; }).join(',') + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
