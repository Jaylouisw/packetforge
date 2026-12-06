'use strict';
// The Peplink AP One access points are one PoE inlet and a couple of sockets on the same faceplate, and
// `poe-pd` is a fact about the box, not about a socket: neither sheet said which port was which, so
// engine/media.js derivePortHardware() filled every copper port from isPoePd() at 12.95 W apiece.
//
//   AP One Flex    3 copper sockets, 3 guessed   38.85 W   (the box is 22 W, one inlet, one PoE out)
//   AP One Rugged  3 copper sockets, 3 guessed   38.85 W   (the box is 13 W, one inlet)
//
// Peplink material (read 2026-12-06):
//   https://download.peplink.com/resources/pepwave_apone_datasheet.pdf   ref. apone-2025-v33
//     AP One Flex column: "Ethernet Port 3x GE", "Power Consumption 22W (max.)",
//       "Power Input 802.3at PoE+ (56V Pepwave Passive PoE Input is Needed for full 1x 802.3at PoE+ LAN Output^)"
//     AP One Flex drawing: "1x GE LAN (PoE Input)" and "2x GE LAN (LAN2 - 802.3at PoE Output)", ^ "Available separately."
//   https://download.peplink.com/resources/peplink_ap_one_rugged_datasheet.pdf   ref. 2507 - v03
//     "Ethernet Port 3x 10/100/1000M Ethernet", "Power Consumption 13w (max.)", "Power Input 10V - 30V DC / 802.3at PoE"
//     port drawing: "1x Ethernet Port with 802.3at PoE Input" / "2x Ethernet Ports" / "Power Port"
//   https://www.peplink.com/products/wifi-poe/ap-one-rugged/ - "3 GE ports", PoE inlet plus two LAN ports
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

// model -> the published census
const PUBLISHED = {
  'AP One Flex': { ports: 3, inlet: 22, cold: ['eth1'], pse: 'eth2', source: /pepwave_apone_datasheet\.pdf/ },
  'AP One Rugged': { ports: 3, inlet: 13, cold: ['eth1', 'eth2'], pse: null, source: /peplink_ap_one_rugged_datasheet\.pdf/ }
};

console.log("\nPeplink AP One: one inlet per box, and every socket beside it says what it is");
for (const model of Object.keys(PUBLISHED)) {
  const row = PUBLISHED[model];
  const sp = spec('peplink', model);
  ok(!!sp, model + ' is in the catalogue');
  if (!sp) continue;

  const sockets = copper(sp);
  ok(sockets.length === row.ports,
    model + ' has the published ' + row.ports + ' copper sockets (' + sockets.length + ')');

  const inlet = sockets.filter(function (i) { return i.name === 'eth0'; })[0];
  ok(!!inlet, model + ': eth0 is the PoE inlet');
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
  ok(sp.capabilities.indexOf('802.3at') !== -1, model + ' declares the 802.3at input both sheets print');
}

console.log("\nLAN 2 on the Flex is a PSE, and says where its watts come from");
{
  const sp = spec('peplink', 'AP One Flex');
  const lan2 = sp && copper(sp).filter(function (i) { return i.name === 'eth2'; })[0];
  ok(!!lan2, 'AP One Flex: eth2 is LAN 2, the socket the drawing labels "802.3at PoE Output"');
  ok(!!lan2 && lan2.poeOut === true,
    'AP One Flex: it sources power, and carries no invented wattage (' + (lan2 && lan2.poeOut) + ')');
  ok(!!lan2 && lan2.poeOutClass === 'PoE+', 'AP One Flex: in the published class, 802.3at');
  ok(!!sp && !!sp.poe && sp.poe.passthrough === true,
    'AP One Flex: the watts arrive from the 802.3at feed or the 56 V passive injector, so the file says passthrough');
  ok(!!sp && !!sp.poe && sp.poe.budgetW === undefined,
    'AP One Flex: and states no budgetW - 25.5 W out on a 25.5 W input is arithmetic nobody published');
  ok(!!sp && sp.capabilities.indexOf('poe-pse') !== -1,
    'AP One Flex: poe-pse joins poe-pd, because the box is both');
  ok(!!sp && /56V Pepwave Passive PoE/.test(String(sp.notes)) && /read 2026-12-06/.test(String(sp.notes)),
    'AP One Flex: the notes quote the 56 V condition and record the reading date');

  const rugged = spec('peplink', 'AP One Rugged');
  ok(!!rugged && (!rugged.poe || (rugged.poe.budgetW === undefined && rugged.poe.passthrough === undefined)),
    'AP One Rugged: no PSE port and no passthrough - its sheet draws none');
  ok(!!rugged && copper(rugged).every(function (i) { return i.poeOut === undefined; }),
    'AP One Rugged: no socket claims poeOut');
}

console.log("\nThe engine derives one drawing socket, not one per copper port");
for (const model of Object.keys(PUBLISHED)) {
  const row = PUBLISHED[model];
  const sp = spec('peplink', model);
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

  const pse = hw.filter(function (h) { return h.poeOut; }).map(function (h) { return h.name; });
  ok(pse.join(',') === (row.pse ? row.pse : ''),
    model + ': derived PSE ports are ' + (row.pse || 'none') + ' (' + pse.join(',') + ')');
  ok(!dev.poeBudget, model + ': the box bills no budget of its own (' + dev.poeBudget + ')');
}

console.log("\nA real PSE bills the inlet, and LAN 2 accepts the camera it is there for");
{
  const sw = spec('peplink', 'PSW-24-850W');
  const ap = spec('peplink', 'AP One Flex');
  const pd = spec('ubiquiti', 'UCK-G2-SSD');
  ok(!!sw && !!ap && !!pd, 'the 850 W PSW, the Flex and a 9.6 W PD are in the catalogue');

  if (sw && ap && pd) {
    const t = new Topology();
    t.addDevice(sw, 'sw');
    t.addDevice(ap, 'ap');
    t.addDevice(pd, 'pd');
    ok(!!t.connect('ap', 'eth0', 'sw', 'ge1'), 'the inlet cables to a PSE port');
    ok(!!t.connect('pd', 'eth0', 'ap', 'eth2'), 'and a powered device cables into LAN 2');
    const sim = new Simulator(t);
    sim.computePoe();
    const row = sim.poe.filter(function (r) { return r.dev === 'sw'; })[0];
    ok(!!row && row.used === 22, 'show power inline spends the printed 22 W, not 38.85 (' +
      (row && row.used) + ')');
    ok(!!row && row.ports.length === 1 && row.ports[0].powered === true, 'and that port is powered');

    const onLan2 = validation.validateConnection({ devA: ap, devB: pd, portA: 'eth2', portB: 'eth0' });
    ok(onLan2.warnings.filter(function (w) { return w.code === 'W_POE_DRAW'; }).length === 0,
      'a PD on LAN 2 draws no complaint: that socket is a PSE');
    const onLan1 = validation.validateConnection({ devA: ap, devB: pd, portA: 'eth1', portB: 'eth0' });
    ok(onLan1.warnings.filter(function (w) { return w.code === 'W_POE_DRAW'; }).length === 1,
      'a PD on LAN 1 does: it is a data-only socket');
  }
}

console.log("\nEach sheet names where its census came from");
for (const model of Object.keys(PUBLISHED)) {
  const row = PUBLISHED[model];
  const sp = spec('peplink', model);
  if (!sp) continue;
  ok(/^https:\/\//.test(String(sp.sourceUrl)), model + ': sourceUrl is an absolute URL');
  ok(row.source.test(String(sp.sourceUrl)), model + ': and it is the Peplink sheet for this box');
  ok(/read 2026-12-06/.test(String(sp.notes)), model + ': notes record the reading date');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
