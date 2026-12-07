'use strict';
// Two 2026 MikroTik wireless boxes where the category rule invented a power inlet per socket.
//
// engine/media.js isPoePd() reads category `wireless` as "PoE-powered" and puts the 802.3af
// floor (12.95 W) on EVERY copper port of a sheet that does not say otherwise - the guess has
// no notion of "one inlet per device". Both sheets below were silent, so:
//
//   A42G-HbeP (hAP be lite)      four 12.95 W guesses = 51.8 W asked of a box that has no PoE
//                                inlet at all: it is fed from USB-C at 5 V, ceiling 12 W.
//   wAPG-5HaxD2HaxD (wAP ax)     two 12.95 W guesses = 25.9 W on a 9 W box, and 12.95 W of it
//                                on ether2, the socket the manual leaves without power.
//
// Vendor material, read 2026-12-07:
//   https://mikrotik.com/product/hap_be_lite
//     "Number of DC inputs 1 (USB-C)"; "USB C input Voltage 5 V"; "Max power consumption 12 W";
//     "10/100/1000 Ethernet ports 3"; "Number of 2.5G Ethernet ports 1"; no PoE row of any kind
//   https://manual.mikrotik.com/hardware/hap-be-lite/
//     "Number of DC inputs: 1 (USB-C)"; "USB C input Voltage: 5 V"; "Max power consumption 12 W"
//   https://mikrotik.com/product/wap_ax
//     "Number of DC inputs 2 (DC jack, PoE-IN)"; "Max power consumption 9 W"; "Max power
//     consumption without attachments 9 W"; "PoE in 802.3af/at"; "PoE in input Voltage 18-57 V";
//     prose: "two Gigabit Ethernet ports, with PoE-in on one"
//   https://manual.mikrotik.com/hardware/wap-ax/
//     Extension slots and ports table: "Number of 1G Ethernet ports: 2"; "PoE-in: Ether1";
//     Powering: "The power consumption under maximum load can reach 9 W"
//
// The wAP ax inlet is named by the manual, so it is written down; the hAP be lite has none to
// name, so every socket says `poeIn: false`. Neither sheet is left for isPoePd() to fill.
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

// ---------------------------------------------------------------------------
// hAP be lite: USB-C only, so no socket accepts power.
// ---------------------------------------------------------------------------
{
  console.log('');
  console.log('== hAP be lite (A42G-HbeP): USB-C 5 V, 12 W ceiling, four copper sockets, no PoE');
  const sp = spec('A42G-HbeP');
  ok(!!sp, 'A42G-HbeP is in the catalogue');
  if (sp) {
    const dev = new Topology().addDevice(sp);
    const cu = copper(dev);
    ok(cu.length === 4, 'four copper sockets (' + cu.length + ')');
    ok(cu.filter(function (p) { return p.hardware.speedCaps.indexOf(2500) !== -1; }).length === 1,
      'exactly one of them is the 2.5G port the page prints ("Number of 2.5G Ethernet ports 1")');

    const silent = cu.filter(function (p) {
      return p.hardware.poeIn === null || p.hardware.poeIn === undefined;
    });
    ok(silent.length === 0,
      'no socket is left silent for the wireless-category guess',
      silent.map(function (p) { return p.name; }).join(','));

    const drawing = cu.filter(function (p) { return p.hardware.poeIn !== false; });
    ok(drawing.length === 0,
      'all four state poeIn: false, so the box draws 0 W from a cable (' +
        drawing.map(function (p) { return p.name + '=' + p.hardware.poeIn; }).join(',') + ')');

    const sourcing = cu.filter(function (p) {
      return p.hardware.poeOut !== null && p.hardware.poeOut !== undefined;
    });
    ok(sourcing.length === 0,
      'and it sources nothing either (' + sourcing.map(function (p) { return p.name; }).join(',') + ')');

    ok(caps(sp).indexOf('poe-pd') === -1 && caps(sp).indexOf('poe-pse') === -1,
      'no poe-pd / poe-pse capability: the vendor prints no PoE row');

    const pse = spec('CRS328-24P-4S+RM');
    const t = new Topology();
    t.addDevice(pse, 'sw');
    t.addDevice(sp, 'ap');
    t.connect('ap', 'eth1', 'sw', 'eth1');
    const sim = new Simulator(t);
    sim.computePoe();
    const row = sim.poe.filter(function (r) { return r.dev === 'sw'; })[0];
    ok(row && (row.used === 0 || row.used === undefined),
      'a CRS328 bills nothing for the cable (' + (row ? row.used : 'no row') + ' W, was 51.8)');
  }
}

// ---------------------------------------------------------------------------
// wAP ax: the manual names Ether1 as the inlet, at the printed 9 W.
// ---------------------------------------------------------------------------
{
  console.log('');
  console.log('== wAP ax (wAPG-5HaxD2HaxD): PoE-in on Ether1 only, 9 W at maximum load');
  const sp = spec('wAPG-5HaxD2HaxD');
  ok(!!sp, 'wAPG-5HaxD2HaxD is in the catalogue');
  if (sp) {
    const dev = new Topology().addDevice(sp);
    const cu = copper(dev);
    ok(cu.length === 2, 'two copper sockets (' + cu.length + ')');

    const inlet = cu.filter(function (p) { return p.name === 'eth1'; })[0];
    ok(inlet && inlet.hardware.poeIn === 9,
      'ether1 draws the printed 9 W ("PoE-in: Ether1", "maximum load can reach 9 W") (' +
        (inlet ? inlet.hardware.poeIn : 'none') + ')');

    const second = cu.filter(function (p) { return p.name === 'eth2'; })[0];
    ok(second && second.hardware.poeIn === false,
      'ether2 is the second LAN socket and states poeIn: false (' +
        (second ? second.hardware.poeIn : 'none') + ')');

    const guessed = cu.filter(function (p) { return p.hardware.poeIn === FLOOR; });
    ok(guessed.length === 0,
      'not one socket keeps the 12.95 W 802.3af guess',
      guessed.map(function (p) { return p.name; }).join(','));

    const sourcing = cu.filter(function (p) {
      return p.hardware.poeOut !== null && p.hardware.poeOut !== undefined;
    });
    ok(sourcing.length === 0,
      'the box has no PoE-out port, so no socket sources power (' +
        sourcing.map(function (p) { return p.name; }).join(',') + ')');

    ['poe-pd', '802.3at', '802.3af'].forEach(function (c) {
      ok(caps(sp).indexOf(c) !== -1, 'capabilities carry the vendor class word ' + c);
    });

    const pse = spec('CRS328-24P-4S+RM');
    const t = new Topology();
    t.addDevice(pse, 'sw');
    t.addDevice(sp, 'ap');
    t.connect('ap', 'eth1', 'sw', 'eth1');
    const sim = new Simulator(t);
    sim.computePoe();
    const row = sim.poe.filter(function (r) { return r.dev === 'sw'; })[0];
    ok(row && row.used === 9,
      'a CRS328 bills 9 W for the one cable, not 25.9 (' + (row ? row.used : 'no row') + ' W)');
    const apPort = ports(dev).filter(function (p) { return p.poeIn; });
    ok(apPort.length === 1 && apPort[0].name === 'eth1',
      'exactly one port accepts power: ' + apPort.map(function (p) { return p.name; }).join(','));
  }
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
