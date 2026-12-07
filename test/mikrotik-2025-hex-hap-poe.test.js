'use strict';
// The 2025 hEX S and the hAP ax lite pair: one box powers both ways, two boxes not at all.
//
// All three have five or four copper sockets and no per-port PoE field, so the engine's
// category rule did the talking - and it talked in both directions wrongly.
//
//   E60iUGS (hEX S 2025)  claimed poe-pd, poe-pse, passive-poe and 802.3af/at but spelt no
//                         per-port field, so isPoePd() put 12.95 W on all five copper sockets
//                         (64.75 W of PD demand on a board that prints 5 W without
//                         attachments) and isPoePse() answered false - the box is a router,
//                         not a switch - so Ether5, the one port the page names as a PoE
//                         outlet, sourced nothing.
//   L41G-2axD             no PoE claim anywhere in the sheet but category `wireless`, which
//   L41G-2axD&FG621-EA    isPoePd() reads as "PoE-powered": four 12.95 W guesses apiece,
//                         51.8 W on boxes fed from a 5 V USB-C adapter that print no PoE row.
//
// Vendor material, read 2026-12-07:
//   https://mikrotik.com/product/hex_s_2025
//     "5x Gigabit Ethernet ports (including PoE Input on port #1 and PoE Output on port #5),
//     plus a 2.5 Gigabit SFP cage"; "Number of DC inputs 2 (DC jack, PoE-IN)"; "DC jack input
//     Voltage 12-57 V"; "Max power consumption 23 W"; "Max power consumption without
//     attachments 5 W"; "PoE in 802.3af/at"; "PoE in input Voltage 18-57 V"; "PoE-out ports
//     Ether5"; "PoE out Passive PoE up to 57V"; "Low voltage PoE-Out current limit 0.5 A";
//     "High voltage PoE-Out current limit 0.5 A"; "Number of 1G Ethernet ports with PoE-out 1";
//     "SFP ports 1 (2.5G supported)"
//   https://mikrotik.com/product/hap_ax_lite
//     "10/100/1000 Ethernet ports 4"; "Number of DC inputs 1 (USB-C) (USB-C)"; "Supported
//     Voltage 5 V"; "Max power consumption 8 W"; no PoE row of any kind
//   https://mikrotik.com/product/hap_ax_lite_lte6
//     "10/100/1000 Ethernet ports 4"; "Number of DC inputs 1 (USB-C) (USB-C)"; "Supported
//     Voltage 5 V"; "Max power consumption 12 W"; "Max power consumption without attachments
//     12 W"; no PoE row of any kind
//
// The hAP ax S (E62iUGS-2axD5axT) is deliberately NOT here: its brochure and manual print
// "PoE-In Passive PoE, 18-28 V" and "PoE-out ports Ether5" but never name which socket is
// the inlet, and a guessed socket is the one thing this catalogue refuses to write.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const COPPER = ['rj45', 'combo'];
const FLOOR = 12.95;

function spec(model) {
  return catalog.filter(function (s) { return s.vendor === 'mikrotik' && s.model === model; })[0];
}
function ports(dev) { return [...dev.interfaces.values()]; }
function copper(dev) {
  return ports(dev).filter(function (p) { return COPPER.indexOf(p.hardware.cage) !== -1; });
}
function claim(sp, name) {
  const own = (sp.interfaces || []).filter(function (i) { return i.name === name; })[0];
  return own || {};
}

// ---------------------------------------------------------------------------
// hEX S (2025): one inlet at port #1, one passive outlet at port #5.
// ---------------------------------------------------------------------------
{
  console.log('');
  console.log('== hEX S (2025), E60iUGS: 5 W in on ether1, passive out on ether5');
  const sp = spec('E60iUGS');
  ok(!!sp, 'E60iUGS is in the catalogue');
  if (sp) {
    const dev = new Topology().addDevice(sp);
    const cu = copper(dev);
    ok(cu.length === 5, 'five copper sockets (' + cu.length + ')');
    ok(ports(dev).length === 6, 'the sixth port is the 2.5G SFP cage (' + ports(dev).length + ')');

    const silent = cu.filter(function (p) {
      return p.hardware.poeIn === null || p.hardware.poeIn === undefined;
    });
    ok(silent.length === 0,
      'no copper socket is left silent for isPoePd() to fill',
      silent.map(function (p) { return p.name; }).join(','));

    const guessed = cu.filter(function (p) { return p.hardware.poeIn === FLOOR; });
    ok(guessed.length === 0,
      'not one socket keeps the 12.95 W 802.3af guess',
      guessed.map(function (p) { return p.name; }).join(','));

    const inlet = cu.filter(function (p) { return p.name === 'eth1'; })[0];
    ok(inlet && inlet.hardware.poeIn === 5,
      'ether1 is the inlet and draws the printed 5 W without attachments (' +
        (inlet ? inlet.hardware.poeIn : 'none') + ')');

    const plain = cu.filter(function (p) {
      return p.name !== 'eth1' && p.name !== 'eth5' && p.hardware.poeIn !== false;
    });
    ok(plain.length === 0,
      'ether2-ether4 state poeIn: false - no watts either way',
      plain.map(function (p) { return p.name + '=' + p.hardware.poeIn; }).join(','));

    const outlet = cu.filter(function (p) { return p.name === 'eth5'; })[0];
    ok(outlet && outlet.hardware.poeOut === true && outlet.hardware.poeIn === false,
      'ether5 is the passive outlet and not a PD (' +
        (outlet ? 'in=' + outlet.hardware.poeIn + ' out=' + outlet.hardware.poeOut : 'none') + ')');
    ok(outlet && claim(sp, 'eth5').poeOutClass === 'passive',
      'ether5 is declared `passive`, the class the page prints ("PoE out Passive PoE")');

    const cage = ports(dev).filter(function (p) { return COPPER.indexOf(p.hardware.cage) === -1; })[0];
    ok(cage && (cage.hardware.poeIn === null || cage.hardware.poeIn === undefined) &&
       (cage.hardware.poeOut === null || cage.hardware.poeOut === undefined),
      'the SFP cage carries no watts either way');

    ok(dev.poeBudgetSource === 'unknown' && dev.poeBudget === 0,
      'no budgetW: MikroTik prints a per-port current limit, not a total (' +
        dev.poeBudget + ' W from "' + dev.poeBudgetSource + '")');

    const caps = (sp.capabilities || []).map(function (c) { return String(c).toLowerCase(); });
    ['poe-pd', 'poe-pse', '802.3af', '802.3at', 'passive-poe'].forEach(function (c) {
      ok(caps.indexOf(c) !== -1, 'E60iUGS claims ' + c);
    });

    const pseSpec = spec('CRS328-24P-4S+RM');
    const t = new Topology();
    t.addDevice(pseSpec, 'sw');
    t.addDevice(sp, 'r');
    t.connect('r', 'eth1', 'sw', 'eth1');
    const sim = new Simulator(t);
    sim.computePoe();
    const swRow = sim.poe.filter(function (r) { return r.dev === 'sw'; })[0];
    ok(swRow && swRow.used === 5,
      'a CRS328 bills 5 W for the one cable into ether1, not 64.75 (' +
        (swRow ? swRow.used : 'none') + ' W)');

    // A PSE with no published total has poeBudget 0 and poeBudgetSource 'unknown' -
    // computePoe() skips those devices rather than inventing a ceiling - so the outlet
    // is asserted on the port list, which is what `show power inline` reads to name it.
    const outPorts = dev.activeInterfaces().filter(function (i) { return i.poeOut; });
    ok(outPorts.length === 1 && outPorts[0].name === 'eth5',
      'the box offers exactly one PoE-out port, ether5 (' +
        outPorts.map(function (i) { return i.name; }).join(',') + ')');
    ok(dev.poeBudget === 0 && dev.poeBudgetSource === 'unknown',
      'and it is not handed a watt ceiling the vendor never printed (' +
        dev.poeBudget + ' W, ' + dev.poeBudgetSource + ')');
  }
}

// ---------------------------------------------------------------------------
// hAP ax lite and hAP ax lite LTE6: USB-C only, no PoE inlet at all.
// ---------------------------------------------------------------------------
[
  { model: 'L41G-2axD', w: 8 },
  { model: 'L41G-2axD&FG621-EA', w: 12 }
].forEach(function (row) {
  console.log('');
  console.log('== ' + row.model + ': four copper sockets, no PoE in or out');
  const sp = spec(row.model);
  ok(!!sp, row.model + ' is in the catalogue');
  if (!sp) { return; }

  const dev = new Topology().addDevice(sp);
  const cu = copper(dev);
  ok(cu.length === 4, row.model + ' has four copper sockets (' + cu.length + ')');

  const silent = cu.filter(function (p) {
    return p.hardware.poeIn === null || p.hardware.poeIn === undefined;
  });
  ok(silent.length === 0,
    row.model + ': no socket is left silent for the wireless-category guess',
    silent.map(function (p) { return p.name; }).join(','));

  const drawing = cu.filter(function (p) { return p.hardware.poeIn !== false; });
  ok(drawing.length === 0,
    row.model + ': all four state poeIn: false (' +
      drawing.map(function (p) { return p.name + '=' + p.hardware.poeIn; }).join(',') + ')');

  const sourcing = cu.filter(function (p) { return p.hardware.poeOut !== null && p.hardware.poeOut !== undefined; });
  ok(sourcing.length === 0,
    row.model + ' sources no power either (' +
      sourcing.map(function (p) { return p.name; }).join(',') + ')');

  const caps = (sp.capabilities || []).map(function (c) { return String(c).toLowerCase(); });
  ok(caps.indexOf('poe-pd') === -1 && caps.indexOf('poe-pse') === -1,
    row.model + ' claims no PoE capability - the page prints none');

  const pseSpec = spec('CRS328-24P-4S+RM');
  const t = new Topology();
  t.addDevice(pseSpec, 'sw');
  t.addDevice(sp, 'r');
  t.connect('r', 'eth1', 'sw', 'eth1');
  const sim = new Simulator(t);
  sim.computePoe();
  const swRow = sim.poe.filter(function (r) { return r.dev === 'sw'; })[0];
  ok(swRow && (swRow.used === 0 || swRow.used === undefined),
    row.model + ': a PSE bills nothing for the cable into a USB-C-only box (' +
      (swRow ? swRow.used : 'no row') + ' W)');
});

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
