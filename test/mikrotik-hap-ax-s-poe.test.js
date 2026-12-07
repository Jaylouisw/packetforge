'use strict';
// hAP ax S (E62iUGS-2axD5axT): the one 2026 MikroTik box whose inlet socket nobody had named.
//
// docs/DEVICE_SCHEMA.md recorded it as deliberately left alone: the brochure and the manual
// printed "PoE-In Passive PoE, 18-28 V" and "PoE-out ports Ether5" but never said WHICH socket
// takes the cable, and this catalogue does not guess a socket. The manual's Powering section
// now names it, so the sheet can state all six power facts instead of asking isPoePd() for five:
//
//   https://mikrotik.com/product/hap_ax_s         (specification table, read 2026-12-07)
//     "10/100/1000 Ethernet ports 5"; "Number of 1G Ethernet ports with PoE-out 1";
//     "SFP ports 1 (2.5G supported)"; "Number of DC inputs 2 (DC jack, PoE-IN)";
//     "DC jack input Voltage 12-28 V"; "PoE in Passive PoE"; "PoE in input Voltage 18-28 V";
//     "PoE-out ports Ether5"; "PoE out Passive PoE"; "Low voltage PoE-Out current limit 0.6 A";
//     "Max total out (A) 0.6 A"; "Total output power 16.8"; "Max power consumption 34 W";
//     "Max power consumption without attachments 11 W"
//   https://manual.mikrotik.com/hardware/hap-ax-s/  (Powering, read 2026-12-07)
//     "The device accepts power from a DC jack or from the first Ethernet port: PoE-in: passive
//      PoE on Ether1, 18-28 V. DC jack: 12-28 V. PoE-out: passive PoE on Ether5, up to 0.6 A and
//      16.8 W in total."
//
// Before this sheet: five copper sockets x 12.95 W of category-wireless guess = 64.75 W of PD
// demand on a box that draws 11 W, and the outlet sourced nothing (isPoePse() wants a port-name
// marker on a device that is not a switch) with no budget behind its printed 16.8 W.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok  ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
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
function caps(sp) { return (sp.capabilities || []).map(function (c) { return String(c).toLowerCase(); }); }

console.log('== hAP ax S (E62iUGS-2axD5axT): passive PoE-in on Ether1, 11 W; passive outlet on Ether5, 16.8 W');
const sp = spec('E62iUGS-2axD5axT');
ok(!!sp, 'E62iUGS-2axD5axT is in the catalogue');
if (sp) {
  const dev = new Topology().addDevice(sp);
  const cu = copper(dev);
  ok(cu.length === 5, 'five copper sockets, as the page prints ("10/100/1000 Ethernet ports 5") (' + cu.length + ')');

  const inlet = cu.filter(function (p) { return p.name === 'eth1'; })[0];
  ok(inlet && inlet.hardware.poeIn === 11,
    'ether1 draws the printed 11 W without attachments (' + (inlet ? inlet.hardware.poeIn : 'none') + ')');

  const cold = ['eth2', 'eth3', 'eth4'].map(function (n) {
    return cu.filter(function (p) { return p.name === n; })[0];
  });
  ok(cold.every(function (p) { return p && p.hardware.poeIn === false; }),
    'ether2-ether4 state poeIn: false - the manual names only the first port as an inlet',
    cold.map(function (p) { return p ? p.name + '=' + p.hardware.poeIn : 'missing'; }).join(','));

  const outlet = cu.filter(function (p) { return p.name === 'eth5'; })[0];
  ok(outlet && outlet.hardware.poeIn === false,
    'ether5 is an outlet, so it is not a powered device either (' +
      (outlet ? outlet.hardware.poeIn : 'none') + ')');
  ok(outlet && outlet.hardware.poeOut === 16.8,
    'ether5 sources the printed 16.8 W total (' + (outlet ? outlet.hardware.poeOut : 'none') + ')');
  const raw5 = (sp.interfaces || []).filter(function (i) { return i.name === 'eth5'; })[0];
  ok(raw5 && raw5.poeOutClass === 'passive',
    'and its class word is passive, not an 802.3 class (' + (raw5 ? raw5.poeOutClass : 'none') + ')');

  ok(cu.filter(function (p) { return p.hardware.poeIn === FLOOR; }).length === 0,
    'not one socket keeps the 12.95 W 802.3af guess, which asked 64.75 W of this box');

  ok(ports(dev).filter(function (p) { return p.poeIn; }).length === 1,
    'exactly one socket accepts power: ' + ports(dev).filter(function (p) { return p.poeIn; })
      .map(function (p) { return p.name; }).join(','));

  ok(caps(sp).indexOf('poe-pd') !== -1, 'capabilities say poe-pd: a cable can feed it');
  ok(caps(sp).indexOf('poe-pse') !== -1, 'capabilities say poe-pse: ether5 feeds something else');
  ok(caps(sp).indexOf('passive-poe') !== -1, 'capabilities say passive-poe');
  ok(caps(sp).indexOf('802.3af') === -1 && caps(sp).indexOf('802.3at') === -1,
    'and claim no 802.3 class: the inlet is 18-28 V passive, which a 48 V PSE does not speak');

  ok(sp.poe && sp.poe.budgetW === 16.8,
    'the sheet carries the vendor total 16.8 W as poe.budgetW (' +
      (sp.poe ? sp.poe.budgetW : 'none') + ')');

  const radioBands = (sp.interfaces || []).filter(function (i) { return i.type === 'wireless'; })
    .map(function (i) { return i.name + '=' + (i.bands || []).join('+'); }).join(',');
  ok(radioBands === 'radio0=2.4,radio1=5',
    'the two Wi-Fi 6 radios state the one band each has (574 Mbit/s 2.4 GHz, 2400 Mbit/s 5 GHz) (' +
      radioBands + ')');

  const pse = spec('CRS328-24P-4S+RM');
  ok(!!pse, 'CRS328-24P-4S+RM is in the catalogue, as the PSE under test');
  if (pse) {
    let t = new Topology();
    t.addDevice(pse, 'sw');
    t.addDevice(sp, 'ap');
    t.connect('ap', 'eth1', 'sw', 'eth1');
    let sim = new Simulator(t);
    sim.computePoe();
    let row = sim.poe.filter(function (r) { return r.dev === 'sw'; })[0];
    ok(row && row.used === 11,
      'a CRS328 bills 11 W for one cable into ether1, not 64.75 (' + (row ? row.used : 'no row') + ' W)');

    t = new Topology();
    t.addDevice(pse, 'sw');
    t.addDevice(sp, 'ap');
    t.connect('ap', 'eth2', 'sw', 'eth1');
    sim = new Simulator(t);
    sim.computePoe();
    row = sim.poe.filter(function (r) { return r.dev === 'sw'; })[0];
    ok(row && (row.used === 0 || row.used === undefined),
      'a cable into ether2 draws nothing - that socket is not a PD (' +
        (row ? row.used : 'no row') + ' W)');

    t = new Topology();
    t.addDevice(sp, 'aps');
    t.addDevice(spec('wAPG-5HaxD2HaxD'), 'wap');
    t.connect('aps', 'eth5', 'wap', 'eth1');
    sim = new Simulator(t);
    sim.computePoe();
    row = sim.poe.filter(function (r) { return r.dev === 'aps'; })[0];
    ok(row && row.used === 9,
      'ether5 powers a wAP ax at its printed 9 W inside the 16.8 W total (' +
        (row ? row.used : 'no row') + ' W)');
  }
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
