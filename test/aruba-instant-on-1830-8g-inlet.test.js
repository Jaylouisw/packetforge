'use strict';
// The 1830 8G (JL810A) is one 802.3af Class 3 PD inlet and seven cold sockets. The sheet declared the
// poe-pd capability and 802.3af but named no inlet, so engine/media.js derivePortHardware() filled
// every copper socket from isPoePd() - a fact about the box read as a fact about each port:
//
//   ports 1..8   8 copper sockets, 8 guessed   103.6 W   (the switch is an 8.09 W box, one inlet)
//
// HPE's own rows (read 2026-12-06):
//   https://www.hpe.com/us/en/instant-on/switches/1830-series.html
//     "Gigabit copper ports: 8; Class 3 PD (port 1)"
//     "the PD powered 8-port non-PoE model that can be powered from an external PoE switch"
//   datasheet DS_AIO_1830SwitchSeries
//     "Port 1 supports Class 3 PoE with the capability of receiving IEEE 802.3af PoE power up to a
//      maximum of 13W."
//     JL810A column: "PoE power 13W max Class 3 PD"; ordering table: "Class 4 PoE - / Class 3 PD Port 1"
//   https://arubanetworking.hpe.com/techdocs/hardware/switches/1830/1830_IGSG.pdf
//     item 1 of JL810A: "PD & 1GbE RJ45 port"; "connect the LAN cable on Port 1"
//
// The vendor rounds the receive ceiling to 13 W; the 802.3af Class 3 PD maximum is 12.95 W at the PD,
// which is what the sheet states. Ports 2-8 say poeIn: false: they are cold sockets, not quiet ones.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const sp = catalog.filter(function (s) {
  return s.vendor === 'aruba' && s.model === 'Instant On 1830 8G (JL810A)';
})[0];

ok(!!sp, 'the 1830 8G is in the catalogue (devices/aruba/instant-on-1830-8g.json)');

if (sp) {
  const copper = sp.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 8, 'eight copper sockets, no uplink cages (' + copper.length + ')');

  const inlet = copper.filter(function (i) { return i.name === '1'; })[0];
  ok(!!inlet, 'port 1 is the socket HPE calls "Class 3 PD (port 1)"');
  ok(inlet && inlet.poeIn === 12.95,
    'it draws the 802.3af Class 3 PD ceiling, 12.95 W (' + (inlet && inlet.poeIn) + ')');
  ok(inlet && typeof inlet.poeIn === 'number', 'and states watts as a number, not true');

  const cold = copper.filter(function (i) { return i.name !== '1'; });
  ok(cold.length === 7, 'seven sockets beside it (' + cold.length + ')');
  ok(cold.every(function (i) { return i.poeIn === false; }),
    'every one declares poeIn: false - only port 1 can be fed by the cable',
    cold.filter(function (i) { return i.poeIn !== false; })
      .map(function (i) { return i.name + '=' + JSON.stringify(i.poeIn); }).join(','));
  ok(copper.every(function (i) { return typeof i.poeIn === 'number' || i.poeIn === false; }),
    'no copper socket is left silent for isPoePd() to fill in');

  ok(sp.capabilities.indexOf('poe-pd') !== -1, 'the switch still claims poe-pd - it accepts power');
  ok(sp.capabilities.indexOf('802.3af') !== -1, 'and keeps 802.3af for the Class 3 input');
  ok(sp.capabilities.indexOf('802.3at') === -1, 'it does not claim 802.3at: the inlet is Class 3');
  ok(sp.interfaces.every(function (i) { return i.poeOut === undefined; }),
    'no socket claims poeOut: JL810A is the non-PoE model (Class 4 PoE: -)');
  ok(!sp.poe, 'and there is no PoE budget for PSE ports it does not have');
}

if (sp) {
  ok(!!sp.sourceUrl && /^https:\/\//.test(sp.sourceUrl), 'the sheet names its source URL (' + sp.sourceUrl + ')');
  ok(/hpe\.com\/us\/en\/instant-on/.test(String(sp.sourceUrl)), 'and it is the vendor product page');
  ok(/DS_AIO_1830SwitchSeries/.test(String(sp.notes)) && /1830_IGSG\.pdf/.test(String(sp.notes)),
    'notes cite the datasheet and the installation guide');
  ok(/12\.95/.test(String(sp.notes)) && /13W|13 W/.test(String(sp.notes)),
    'notes quote both the declared wattage and the 13 W figure the vendor prints');

  const dev = new Topology().addDevice(sp);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === 8, 'the engine derives eight copper ports (' + hw.length + ')');
  const drawing = hw.filter(function (h) { return typeof h.poeIn === 'number' && h.poeIn > 0; });
  ok(drawing.length === 1, 'exactly one of them draws power (' + drawing.length + ')');
  ok(drawing.length === 1 && drawing[0].name === '1', 'and it is port 1 (' + (drawing[0] && drawing[0].name) + ')');
  const total = hw.reduce(function (a, h) { return a + (typeof h.poeIn === 'number' ? h.poeIn : 0); }, 0);
  ok(Math.abs(total - 12.95) < 1e-9, 'the whole switch asks for 12.95 W, not 103.6 W (' + total + ')');
  ok(hw.filter(function (h) { return h.poeIn === false; }).length === 7,
    'seven derived ports say false, not 12.95 W apiece');
}

if (sp) {
  const pseSpec = catalog.filter(function (s) {
    return s.vendor === 'aruba' && s.model === 'CX 6000 24G CL4 PoE 4SFP 370W';
  })[0];
  ok(!!pseSpec, 'the Aruba 370 W reference PSE is in the catalogue');
  if (pseSpec) {
    const t1 = new Topology();
    t1.addDevice(pseSpec, 'sw1');
    t1.addDevice(sp, 'sw8');
    t1.connect('sw8', '1', 'sw1', '1/1/1');
    const s1 = new Simulator(t1);
    s1.computePoe();
    ok(s1.poe[0].used === 12.95, 'a PSE spends 12.95 W on the port 1 inlet (' + s1.poe[0].used + ' W)');
    ok(s1.poe[0].ports.filter(function (p) { return p.iface === '1/1/1'; })[0].powered === true,
      'and that cable is powered');

    const t2 = new Topology();
    t2.addDevice(pseSpec, 'sw2');
    t2.addDevice(sp, 'sw9');
    t2.connect('sw9', '5', 'sw2', '1/1/2');
    const s2 = new Simulator(t2);
    s2.computePoe();
    ok(s2.poe[0].used === 0,
      'a cable into port 5 buys 0 W: that socket is not a PD (' + s2.poe[0].used + ' W)');
    ok(s2.poe[0].ports.filter(function (p) { return p.iface === '1/1/2'; })[0] === undefined,
      'and no allocation row is written for it');
  }
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
