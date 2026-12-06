'use strict';
// The UniFi in-wall access points are one PoE inlet and a handful of sockets on their own built-in
// switch. Every one of the three sheets left those sockets silent, and `poe-pd` is a fact about the
// box, not about a socket: engine/media.js derivePortHardware() filled each copper port from
// isPoePd() at 12.95 W apiece.
//
//   UAP-AC-IW   3 copper sockets, 3 guessed   38.85 W   (the box is 7 W,  one inlet)
//   UAP-IW-HD   5 copper sockets, 5 guessed   64.75 W   (the box is 11 W, one inlet)
//   U7-IW       3 copper sockets, 2 guessed   38.90 W   (the box is 13 W, one inlet)
//
// Ubiquiti's own hardware overview (read 2026-12-06):
//   https://dl.ui.com/guides/UniFi/UAP-AC-IW_QSG.pdf
//     "PoE In + Data ... supports data and 802.3at PoE+ input. The UAP-AC-IW itself requires 7W."
//     "PoE Out + Data ... supports data and PoE passthrough (requires 802.3at PoE+ input).
//      The maximum PoE passthrough output is 12W."
//     "Data - 10/100/1000 Ethernet port supports data only. Used to connect a client device to the LAN."
//   https://dl.ui.com/guides/UniFi/UAP-IW-HD_QSG.pdf
//     "PoE In + Data ... supports data and 802.3af PoE input. The UAP-IW-HD itself requires 11W."
//     "PoE Out + LAN 1 ... supports data and PoE passthrough (requires 802.3at PoE+ input).
//      The maximum PoE passthrough output is 12W."
//     "LAN 2 - LAN 4 - These three 10/100/1000 Ethernet ports support data only."
//   https://techspecs.ui.com/unifi/wifi/uap-ac-iw   "(3) GbE RJ45 ports", "7W (Excluding PoE output)"
//   https://techspecs.ui.com/unifi/wifi/uap-iw-hd  "(5) GbE RJ45 ports",
//     "Built-In Switch (4) GbE ports with (1) PoE output", "11W (Excluding PoE output)"
//   https://techspecs.ui.com/unifi/wifi/u7-iw       "(3) 2.5 GbE RJ45 ports", "13W (Excluding PoE output)",
//     "Built-In Switch (1) PoE+ input and (1) PoE output"
//
// The U7-IW table names the input and the output but not which of the three sockets carries the
// output, so that sheet declares the inlet and two cold sockets and records the output in prose.
const path = require('path');
const { Topology, Simulator, validation } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  PASS ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) {
  return catalog.filter(function (s) { return s.vendor === 'ubiquiti' && s.model === model; })[0];
}
function copper(sp) {
  return sp.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
}

// model -> the vendor's own census
const PUBLISHED = {
  'UAP-AC-IW': { ports: 3, inlet: 7, cold: ['eth2'], passthrough: 12 },
  'UAP-IW-HD': { ports: 5, inlet: 11, cold: ['eth2', 'eth3', 'eth4'], passthrough: 12 },
  'U7-IW': { ports: 3, inlet: 13, cold: ['eth1', 'eth2'], passthrough: null }
};

console.log('\nOne inlet per in-wall AP, and every socket beside it says what it is');
for (const model of Object.keys(PUBLISHED)) {
  const row = PUBLISHED[model];
  const sp = spec(model);
  ok(!!sp, model + ' is in the catalogue');
  if (!sp) continue;

  const sockets = copper(sp);
  ok(sockets.length === row.ports,
    model + ' has the vendor\'s ' + row.ports + ' copper sockets (' + sockets.length + ')');

  const inlet = sockets.filter(function (i) { return i.name === 'eth0'; })[0];
  ok(!!inlet, model + ': eth0 is the "PoE In + Data" socket');
  ok(inlet && inlet.poeIn === row.inlet,
    model + ' draws its published ' + row.inlet + ' W (' + (inlet && inlet.poeIn) + ')');
  ok(inlet && typeof inlet.poeIn === 'number', model + ': the draw is watts, not true');

  const cold = sockets.filter(function (i) { return i.name !== 'eth0' && !i.poeOut; });
  ok(cold.map(function (i) { return i.name; }).join(',') === row.cold.join(','),
    model + ': the data-only sockets are ' + row.cold.join(',') + ' (' +
      cold.map(function (i) { return i.name; }).join(',') + ')');
  ok(cold.every(function (i) { return i.poeIn === false; }),
    model + ': they declare poeIn: false - a client socket is not a powered device',
    cold.filter(function (i) { return i.poeIn !== false; })
      .map(function (i) { return i.name + '=' + JSON.stringify(i.poeIn); }).join(','));
  ok(sockets.every(function (i) { return typeof i.poeIn === 'number' || i.poeIn === false || !!i.poeOut; }),
    model + ': no copper socket is left silent for isPoePd() to fill in');
  ok(sp.capabilities.indexOf('poe-pd') !== -1, model + ' still claims poe-pd - it is fed by the cable');
}

console.log('\nA passthrough socket is a PSE, and says where its watts come from');
for (const model of Object.keys(PUBLISHED)) {
  const row = PUBLISHED[model];
  const sp = spec(model);
  if (!sp) continue;
  if (row.passthrough) {
    const out = copper(sp).filter(function (i) { return i.name === 'eth1'; })[0];
    ok(!!out && out.poeOut === row.passthrough,
      model + ': LAN 1 is the published ' + row.passthrough + ' W passthrough socket (' +
        (out && out.poeOut) + ')');
    ok(!!out && out.poeOutClass === 'PoE',
      model + ': and sources 802.3af-class power, which is what the guide says it can feed');
    ok(!!sp.poe && sp.poe.passthrough === true,
      model + ': the watts come from upstream, so the file says passthrough');
    ok(!!sp.poe && sp.poe.budgetW === undefined,
      model + ': and states no budgetW - the upstream PSE is the ceiling, not this box');
    ok(sp.capabilities.indexOf('802.3at') !== -1,
      model + ': PoE+ input is required for that passthrough, and the file says so');
  } else {
    ok(copper(sp).every(function (i) { return i.poeOut === undefined; }),
      model + ': no socket claims poeOut, because the table names no index for its one output');
    ok(!sp.poe || sp.poe.budgetW === undefined,
      model + ': and there is no budget for a PSE port it does not name');
  }
}

console.log('\nThe engine derives one drawing socket, not one per copper port');
for (const model of Object.keys(PUBLISHED)) {
  const row = PUBLISHED[model];
  const sp = spec(model);
  if (!sp) continue;
  const dev = new Topology().addDevice(sp);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === row.ports, model + ': ' + row.ports + ' derived copper ports (' + hw.length + ')');

  const drawing = hw.filter(function (h) { return typeof h.poeIn === 'number' && h.poeIn > 0; });
  ok(drawing.length === 1 && drawing[0].name === 'eth0',
    model + ': exactly one port draws power, and it is eth0 (' +
      drawing.map(function (h) { return h.name; }).join(',') + ')');

  const total = hw.reduce(function (a, h) { return a + (typeof h.poeIn === 'number' ? h.poeIn : 0); }, 0);
  ok(Math.abs(total - row.inlet) < 1e-9,
    model + ': the whole access point asks for ' + row.inlet + ' W, not ' +
      (row.ports * 12.95).toFixed(2) + ' W (' + total + ')');
  ok(hw.filter(function (h) { return h.poeIn === false; }).length === row.cold.length,
    model + ': ' + row.cold.length + ' derived ports say false, not 12.95 W apiece');
}

console.log('\nA real PSE bills the inlet, and the passthrough socket accepts a camera');
{
  const sw = spec('USW-24-POE');
  const ap = spec('UAP-IW-HD');
  const pd = spec('UCK-G2-SSD');
  ok(!!sw && !!ap && !!pd, 'the 95 W USW-24-POE and a 9.6 W PD are in the catalogue');

  if (sw && ap && pd) {
    const t = new Topology();
    t.addDevice(sw, 'sw');
    t.addDevice(ap, 'ap');
    t.addDevice(pd, 'pd');
    ok(!!t.connect('ap', 'eth0', 'sw', 'eth0'), 'the inlet cables to a PSE port');
    ok(!!t.connect('pd', 'eth0', 'ap', 'eth1'), 'and a powered device cables into LAN 1');
    const sim = new Simulator(t);
    sim.computePoe();
    const row = sim.poe.filter(function (r) { return r.dev === 'sw'; })[0];
    ok(!!row && row.used === 11, 'show power inline spends the printed 11 W, not 64.75 (' +
      (row && row.used) + ')');
    ok(!!row && row.ports.length === 1 && row.ports[0].powered === true, 'and that port is powered');

    const onLan1 = validation.validateConnection({ devA: ap, devB: pd, portA: 'eth1', portB: 'eth0' });
    ok(onLan1.warnings.filter(function (w) { return w.code === 'W_POE_DRAW'; }).length === 0,
      'a PD on LAN 1 draws no complaint: that socket is a PSE');
    const onLan2 = validation.validateConnection({ devA: ap, devB: pd, portA: 'eth2', portB: 'eth0' });
    ok(onLan2.warnings.filter(function (w) { return w.code === 'W_POE_DRAW'; }).length === 1,
      'a PD on LAN 2 does: it is a data-only socket');
  }
}

console.log('\nEach sheet names where its census came from');
for (const model of Object.keys(PUBLISHED)) {
  const sp = spec(model);
  if (!sp) continue;
  ok(/^https:\/\//.test(String(sp.sourceUrl)), model + ': sourceUrl is an absolute URL');
  ok(/techspecs\.ui\.com/.test(String(sp.sourceUrl)), model + ': and it is Ubiquiti\'s own table');
  ok(/read 2026-12-06/.test(String(sp.notes)), model + ': notes record the reading date');
  if (PUBLISHED[model].passthrough) {
    ok(/_QSG\.pdf/.test(String(sp.notes)),
      model + ': and cite the Quick Start Guide, which is the page that names the sockets');
  }
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
