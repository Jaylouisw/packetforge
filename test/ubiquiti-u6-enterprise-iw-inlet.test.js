'use strict';
// The U6 Enterprise In-Wall is one PoE+ inlet and four data-out ports. The sheet left all five silent, so
// engine/media.js derivePortHardware() filled each one from isPoePd() - the poe-pd capability is a fact
// about the box, not about a socket - and the access point asked for 64.75 W:
//
//   eth0..eth4   5 copper sockets, 5 guessed   64.75 W   (the box is 21 W, and one socket feeds it)
//
// Ubiquiti's own rows (read 2026-12-06):
//   https://techspecs.ui.com/unifi/wifi/u6-enterprise-iw
//     "Networking Interface: (1) Data in: 1/2.5 GbE RJ45 port (4) Data out: GbE RJ45 ports"
//     "Power Method: PoE+ PoE++ (Required for PoE output)"
//     "Max. Power Consumption: 21W (Excluding PoE output)"
//     "Built-In Switch: (4) GbE ports with (1) PoE output"
//   https://dl.ui.com/ds/u6-enterprise-iw_ds.pdf
//     "PoE interface (1) PoE+ in (1) PoE out"; "Max. PoE wattage per port by PSE 15.4W*"
//     "*Requires a PoE++ switch."
//
// The vendor never says which of the four data-out ports sources that 15.4 W, so the sheet declares the
// inlet and the four cold sockets and records the output in prose. Naming a socket would be a guess.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const sp = catalog.filter(function (s) { return s.vendor === 'ubiquiti' && s.model === 'U6-Enterprise-IW'; })[0];

ok(!!sp, 'U6-Enterprise-IW is in the catalogue (devices/ubiquiti/u6-enterprise-iw.json)');

if (sp) {
  const copper = sp.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 5, 'five copper sockets: one 2.5G inlet and four 1G data-out (' + copper.length + ')');

  const inlet = copper.filter(function (i) { return i.name === 'eth0'; })[0];
  ok(!!inlet, 'eth0 is the data-in port Ubiquiti calls (1) Data in: 1/2.5 GbE RJ45');
  ok(inlet && inlet.speed === '2.5G', 'eth0 is the 2.5G uplink (' + (inlet && inlet.speed) + ')');
  ok(inlet && inlet.poeIn === 21,
    'it draws the board ceiling, 21 W excluding PoE output (' + (inlet && inlet.poeIn) + ')');
  ok(inlet && typeof inlet.poeIn === 'number', 'and states watts as a number, not true');

  const outs = copper.filter(function (i) { return i.name !== 'eth0'; });
  ok(outs.length === 4, 'four data-out sockets beside it (' + outs.length + ')');
  ok(outs.every(function (i) { return i.poeIn === false; }),
    'every one declares poeIn: false - they are fed by the built-in switch, not by the cable',
    outs.filter(function (i) { return i.poeIn !== false; })
      .map(function (i) { return i.name + '=' + JSON.stringify(i.poeIn); }).join(','));
  ok(copper.every(function (i) { return typeof i.poeIn === 'number' || i.poeIn === false; }),
    'no copper socket is left silent for isPoePd() to fill in');

  ok(sp.capabilities.indexOf('poe-pd') !== -1, 'the box still claims poe-pd - it accepts power');
  ok(sp.capabilities.indexOf('802.3at') !== -1, 'it keeps 802.3at for the PoE+ input');
  ok(sp.capabilities.indexOf('802.3bt') !== -1,
    'and adds 802.3bt, because Ubiquiti requires PoE++ for the one PoE-out port');
  ok(sp.interfaces.every(function (i) { return i.poeOut === undefined; }),
    'no socket claims poeOut: the vendor prints (1) PoE out but never names which data-out port');
  ok(!sp.poe || sp.poe.passthrough === undefined,
    'and there is no passthrough flag describing a PSE port this sheet does not declare');
}

if (sp) {
  ok(!!sp.sourceUrl && /^https:\/\//.test(sp.sourceUrl), 'the sheet names its source URL (' + sp.sourceUrl + ')');
  ok(/techspecs\.ui\.com/.test(String(sp.notes)) && /dl\.ui\.com/.test(String(sp.notes)),
    'notes cite both the tech specs page and the datasheet');
  ok(/21 ?W/.test(String(sp.notes)), 'notes quote the 21 W figure they declare');

  const dev = new Topology().addDevice(sp);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === 5, 'the engine derives five copper ports (' + hw.length + ')');
  const drawing = hw.filter(function (h) { return typeof h.poeIn === 'number' && h.poeIn > 0; });
  ok(drawing.length === 1, 'exactly one of them draws power (' + drawing.length + ')');
  ok(drawing.length === 1 && drawing[0].poeIn === 21,
    'and it draws 21 W (' + (drawing[0] && drawing[0].poeIn) + ')');
  const total = hw.reduce(function (a, h) { return a + (typeof h.poeIn === 'number' ? h.poeIn : 0); }, 0);
  ok(Math.abs(total - 21) < 1e-9, 'the whole access point asks for 21 W, not 64.75 W (' + total + ')');
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    'no port carries the inferred 12.95 W 802.3af figure any more');
  ok(hw.every(function (h) { return h.poeOut === null || h.poeOut === undefined; }),
    'and no derived port sources power');
}

if (sp) {
  const pseSpec = catalog.filter(function (s) {
    return s.vendor === 'aruba' && s.model === 'CX 6000 24G CL4 PoE 4SFP 370W';
  })[0];
  ok(!!pseSpec, 'the Aruba 370 W reference PSE is in the catalogue');
  if (pseSpec) {
    const t1 = new Topology();
    t1.addDevice(pseSpec, 'sw1');
    t1.addDevice(sp, 'ap1');
    t1.connect('ap1', 'eth0', 'sw1', '1/1/1');
    const s1 = new Simulator(t1);
    s1.computePoe();
    ok(s1.poe[0].used === 21, 'a PSE spends 21 W on the eth0 inlet (' + s1.poe[0].used + ' W)');
    ok(s1.poe[0].ports.filter(function (p) { return p.iface === '1/1/1'; })[0].powered === true,
      'and that cable is powered');

    const t2 = new Topology();
    t2.addDevice(pseSpec, 'sw2');
    t2.addDevice(sp, 'ap2');
    t2.connect('ap2', 'eth1', 'sw2', '1/1/2');
    const s2 = new Simulator(t2);
    s2.computePoe();
    ok(s2.poe[0].used === 0,
      'a cable into the data-out eth1 buys 0 W: that socket is not a PD (' + s2.poe[0].used + ' W)');
  }
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
