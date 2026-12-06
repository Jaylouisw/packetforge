'use strict';
// Five UniFi AC access points carry two GbE RJ45 sockets, and only one of them is a powered
// device: Ubiquiti calls the power socket "Main" and the other one "Secondary", and says in the
// same guide that the Secondary port is "used for bridging". `poe-pd` is a fact about the box, not
// about a socket, so engine/media.js derivePortHardware() filled every copper port from
// isPoePd() at 12.95 W apiece and each of these boxes asked a PSE for 25.9 W:
//
//   UAP-AC-PRO        2 sockets, both guessed   25.9 W   (the box is 9 W)
//   UAP-AC-M-PRO      2 sockets, both guessed   25.9 W   (the box is 9 W)
//   UAP-AC-Mesh-Pro   1 declared, 1 guessed     25.9 W   (the box is 9 W)
//   UAP-AC-HD         2 sockets, both guessed   25.9 W   (the box is 17 W)
//   UAP-AC-SHD        2 sockets, both guessed   25.9 W   (the box is 20 W)
//
// Vendor material (read 2026-12-06):
//   https://dl.ui.com/qsg/UAP-AC-PRO/UAP-AC-PRO_EN.html
//     "Main - The Main port is a Gigabit Ethernet port used to connect the power ..."
//     "Secondary - The Secondary port is a Gigabit Ethernet port used for bridging."
//     "Networking Interface (2) 10/100/1000 Ethernet Ports", "Power Method PoE 802.3af/802.3at",
//     "Max. Power Consumption 9W"
//   https://dl.ui.com/qsg/UAP-AC-M-PRO/UAP-AC-M-PRO_EN.html
//     "Main - The Main port is a Gigabit PoE port used to connect the power ..."
//     "Secondary - The Secondary port is a Gigabit Ethernet port used for bridging."
//     "Power Method 802.3af PoE", "Max. Power Consumption 9W"
//     AC Mesh datasheet (UAP-AC-M, UAP-AC-M-PRO): "The primary port is for data and PoE; the
//     secondary port is for bridging."
//   https://dl.ui.com/qsg/UAP-AC-HD/UAP-AC-HD_EN.html
//     same two port callouts; "Power Method PoE+ 802.3at", "Max. Power Consumption 17W"
//   https://dl.ui.com/qsg/UAP-AC-SHD/UAP-AC-SHD_EN.html
//     same two port callouts; "Power Method PoE+ 802.3at", "Max. Power Consumption 20W"
const path = require('path');
const { Topology, Simulator, validation } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  PASS ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(vendor, model) {
  return catalog.filter(function (s) { return s.vendor === vendor && s.model === model; })[0];
}
function copper(sp) {
  return sp.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
}

// model -> the published census: two copper sockets, one inlet drawing the printed maximum
const PUBLISHED = {
  'UAP-AC-PRO': { ports: 2, inlet: 9, bridge: 'eth1', qsg: /qsg\/UAP-AC-PRO\// },
  'UAP-AC-M-PRO': { ports: 2, inlet: 9, bridge: 'eth1', qsg: /qsg\/UAP-AC-M-PRO\// },
  'UAP-AC-Mesh-Pro': { ports: 2, inlet: 9, bridge: 'eth1', qsg: /qsg\/UAP-AC-M-PRO\// },
  'UAP-AC-HD': { ports: 2, inlet: 17, bridge: 'eth1', qsg: /qsg\/UAP-AC-HD\// },
  'UAP-AC-SHD': { ports: 2, inlet: 20, bridge: 'eth1', qsg: /qsg\/UAP-AC-SHD\// }
};

console.log('\nUniFi AC: two GbE sockets, one inlet, one bridge');
for (const model of Object.keys(PUBLISHED)) {
  const row = PUBLISHED[model];
  const sp = spec('ubiquiti', model);
  ok(!!sp, model + ' is in the catalogue');
  if (!sp) continue;

  const sockets = copper(sp);
  ok(sockets.length === row.ports,
    model + ' has the published ' + row.ports + ' copper sockets (' + sockets.length + ')');

  const inlet = sockets.filter(function (i) { return i.name === 'eth0'; })[0];
  ok(!!inlet, model + ': eth0 is the Main socket, the one the guide wires to power');
  ok(inlet && inlet.poeIn === row.inlet,
    model + ' draws its published ' + row.inlet + ' W (' + (inlet && inlet.poeIn) + ')');
  ok(inlet && typeof inlet.poeIn === 'number',
    model + ': the draw is watts, not true - 9 W and 25.5 W are different devices');

  const bridge = sockets.filter(function (i) { return i.name === row.bridge; })[0];
  ok(!!bridge, model + ': ' + row.bridge + ' is the Secondary socket');
  ok(bridge && bridge.poeIn === false,
    model + ': it says poeIn: false - a bridging socket is not a powered device',
    bridge && JSON.stringify(bridge.poeIn));
  ok(bridge && bridge.poeOut === undefined, model + ': and it is not a PSE either');

  ok(sockets.every(function (i) {
    return typeof i.poeIn === 'number' || i.poeIn === false;
  }), model + ': no copper socket is left silent for isPoePd() to fill in');

  ok(sp.capabilities.indexOf('poe-pd') !== -1, model + ' still claims poe-pd - the cable feeds it');
}

console.log('\nThe engine derives one drawing socket, not one per copper port');
for (const model of Object.keys(PUBLISHED)) {
  const row = PUBLISHED[model];
  const sp = spec('ubiquiti', model);
  if (!sp) continue;
  const dev = new Topology().addDevice(sp);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === row.ports, model + ': ' + row.ports + ' derived copper ports (' + hw.length + ')');

  const drawing = hw.filter(function (h) { return typeof h.poeIn === 'number' && h.poeIn > 0; });
  ok(drawing.length === 1 && drawing[0].name === 'eth0',
    model + ': exactly one port draws power, and it is eth0 (' +
      drawing.map(function (h) { return h.name + '=' + h.poeIn; }).join(',') + ')');

  const total = hw.reduce(function (a, h) { return a + (typeof h.poeIn === 'number' ? h.poeIn : 0); }, 0);
  ok(Math.abs(total - row.inlet) < 1e-9,
    model + ': the whole access point asks for ' + row.inlet + ' W, not ' +
      (row.ports * 12.95).toFixed(2) + ' W (' + total + ')');

  const cold = hw.filter(function (h) { return h.poeIn === false; });
  ok(cold.length === row.ports - 1,
    model + ': ' + (row.ports - 1) + ' derived port says false, not 12.95 W apiece (' + cold.length + ')');

  const pse = hw.filter(function (h) { return h.poeOut; });
  ok(pse.length === 0, model + ': no derived PSE port - the sheet prints no PoE output (' + pse.length + ')');
  ok(!dev.poeBudget, model + ': the box bills no budget of its own (' + dev.poeBudget + ')');
}

console.log('\nA real PSE bills the printed draw, and the bridge socket takes no power');
for (const model of Object.keys(PUBLISHED)) {
  const row = PUBLISHED[model];
  const sp = spec('ubiquiti', model);
  const sw = spec('ubiquiti', 'USW-Lite-16-PoE');
  if (!sp || !sw) continue;

  const t = new Topology();
  t.addDevice(sw, 'sw');
  t.addDevice(sp, 'ap');
  ok(!!t.connect('ap', 'eth0', 'sw', 'port1'), model + ': the Main socket cables to a PSE port');
  const sim = new Simulator(t);
  sim.computePoe();
  const line = sim.poe.filter(function (r) { return r.dev === 'sw'; })[0];
  ok(!!line && line.used === row.inlet,
    model + ': show power inline spends the printed ' + row.inlet + ' W, not 25.9 (' +
      (line && line.used) + ')');
  ok(!!line && line.ports.length === 1 && line.ports[0].powered === true,
    model + ': and that port is the one powered');

  const pd = spec('ubiquiti', 'U6-Pro');
  if (!pd) continue;
  const onBridge = validation.validateConnection({ devA: sp, devB: pd, portA: row.bridge, portB: 'eth0' });
  ok(onBridge.warnings.filter(function (w) { return w.code === 'W_POE_DRAW'; }).length === 1,
    model + ': a powered device on the Secondary socket is told it will not be fed');
  const onMain = validation.validateConnection({ devA: sp, devB: pd, portA: 'eth0', portB: 'eth0' });
  // Two warnings, not one: on this cable both ends are powered devices - the AP draws on its
  // Main socket and the camera draws on its own - so neither end feeds the other.
  ok(onMain.warnings.filter(function (w) { return w.code === 'W_POE_DRAW'; }).length === 2,
    model + ': and the Main socket feeds nothing either - both ends are powered devices');
}

console.log('\nEach sheet names where its census came from');
for (const model of Object.keys(PUBLISHED)) {
  const row = PUBLISHED[model];
  const sp = spec('ubiquiti', model);
  if (!sp) continue;
  ok(/^https:\/\//.test(String(sp.sourceUrl)), model + ': sourceUrl is an absolute URL');
  ok(row.qsg.test(String(sp.notes)),
    model + ': the notes cite the Quick Start Guide that names the two sockets (' +
      String(sp.sourceUrl) + ')');
  ok(/read 2026-12-06/.test(String(sp.notes)), model + ': notes record the reading date');
  ok(/bridg/.test(String(sp.notes)), model + ': and quote what the Secondary socket is for');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
