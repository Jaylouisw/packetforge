'use strict';
// The two mains-or-PoE desk switches in the Flex family asked a PSE for 12.95 W on every socket.
//
// `derivePortHardware()` fills a silent `poeIn` from `isPoePd()`, and `isPoePd()` matches /unifi/
// against the label. USW-Flex-Mini and USW-Flex-XG are five-port switches whose labels both read
// "UniFi Flex ...", so the guess billed five 802.3af PDs apiece - 64.75 W of demand from a 2.5 W
// box and 64.75 W from a 25 W one. Each has exactly one PoE inlet; the other four sockets are data
// only. The inlet is the only socket the vendor material can mean:
//
//   USW-Flex-Mini - https://dl.ui.com/ds/usw-flex-mini_ds.pdf (read 2026-12-07)
//     "PoE In  802.3af/at PoE (Pins 1, 2+; 3, 6-)"
//     "Max Power Consumption 2.5W"
//     "Five RJ45 ports offer 10/100/1000 links. One port also supports 802.3af/at PoE input."
//   and the Quick Start Guide, https://dl.ui.com/qsg/USW-Flex-Mini/USW-Flex-Mini_EN.html
//     "PoE In Port - This RJ45 port supports a 10/100/1000 Mbps Ethernet connection and
//      802.3af/at PoE input." followed by "Ports 2 - 5 - RJ45 ports support 10/100/1000 Mbps
//      Ethernet connections." - the inlet is Port 1 by the guide's own enumeration.
//
//   USW-Flex-XG - https://dl.ui.com/ds/usw-flex-xg_ds.pdf (read 2026-12-07)
//     "Networking Interfaces (1) 10/100/1000 Mbps RJ45 Ethernet
//                            (4) 100/1,000/2,500/5,000/10,000 Mbps RJ45 Ethernet"
//     "Power Method (1) 802.3at PoE, 50-57VDC, 25W / (1) USB Type-C, 5VDC, 5A"
//     "Max Power Consumption 25W"
//     "High Performance Managed Layer 2 Multi-Gigabit switch with (1) PoE input and
//      (4) 10GbE Ethernet ports."
//   One PoE input, four 10G ports, and exactly one 1G socket in the box: eth0 is the inlet.
//
// Neither model sources power - no PoE-out row, no poe-pse, no budget - so the four sockets beside
// each inlet are `poeIn: false`, not a silence the inference refills.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }

const MODELS = [
  { model: 'USW-Flex-Mini', draw: 2.5, classes: ['802.3af', '802.3at'], was: 64.75 },
  { model: 'USW-Flex-XG', draw: 25, classes: ['802.3at'], was: 64.75 }
];

console.log('The Flex desk switches declare one inlet and four cold sockets');
MODELS.forEach(function (m) {
  console.log('\n' + m.model);
  const s = spec(m.model);
  ok(!!s, m.model + ' is in the catalogue');
  if (!s) return;

  const copper = s.interfaces.filter(function (i) { return (i.connector || 'rj45') === 'rj45'; });
  ok(copper.length === 5, 'five copper sockets (' + copper.length + ')');
  ok(copper[0] && copper[0].poeIn === m.draw,
    'eth0 is the inlet at ' + m.draw + ' W (' + (copper[0] && copper[0].poeIn) + ')');
  ok(copper.slice(1).every(function (i) { return i.poeIn === false; }),
    'eth1-eth4 declare poeIn: false, not a guessed 12.95 W');
  ok(copper.every(function (i) { return i.poeOut === undefined; }),
    'no socket sources power - the sheet prints no PoE-out row');

  console.log('  capability claims match the inlet');
  ok((s.capabilities || []).indexOf('poe-pd') !== -1, 'poe-pd: the box accepts power');
  m.classes.forEach(function (c) {
    ok((s.capabilities || []).indexOf(c) !== -1, 'and ' + c + ', the row the vendor prints');
  });
  ok((s.capabilities || []).indexOf('poe-pse') === -1, 'but not poe-pse');
  if (m.model === 'USW-Flex-XG') {
    ok((s.capabilities || []).indexOf('802.3af') === -1,
      'and not 802.3af: the vendor prints 50-57 V, the PoE+ range');
  }
  ok(!s.poe || s.poe.budgetW === undefined, 'and no PSE budget is recorded');

  console.log('  the engine sees one powered device, not five');
  const dev = new Topology().addDevice(s);
  const ports = [...dev.interfaces.values()];
  const drawing = ports.filter(function (p) {
    return typeof p.hardware.poeIn === 'number' && p.hardware.poeIn > 0;
  });
  ok(drawing.length === 1 && drawing[0].name === 'eth0',
    'exactly one port draws power (' + drawing.map(function (p) { return p.name; }).join(',') + ')');
  ok(drawing.length === 1 && drawing[0].hardware.poeIn === m.draw,
    'and it draws the printed ' + m.draw + ' W');
  ok(ports.every(function (p) { return p.hardware.poeOut === null; }), 'no port sources power');
  const total = ports.reduce(function (n, p) {
    return n + (typeof p.hardware.poeIn === 'number' ? p.hardware.poeIn : 0);
  }, 0);
  ok(total === m.draw, 'the device asks for ' + m.draw + ' W, not ' + m.was + ' (' + total + ')');
});

console.log('\nA 30 W 802.3at switch upstream bills each inlet its own printed draw');
const pseModel = 'USW-Lite-16-PoE';
const uplink = spec(pseModel);
MODELS.forEach(function (m) {
  const s = spec(m.model);
  if (!s || !uplink) { ok(false, pseModel + ' and ' + m.model + ' are both in the catalogue'); return; }
  const t = new Topology();
  const pse = t.addDevice(uplink);
  const sw = t.addDevice(s);
  const psePort = [...pse.interfaces.values()].filter(function (p) { return p.hardware.poeOut; })[0];
  t.connect(pse.id, psePort.name, sw.id, 'eth0');
  const sim = new Simulator(t);
  sim.computePoe();
  const row = sim.poe.filter(function (p) { return p.dev === pse.id; })[0];
  const pd = row && row.ports.filter(function (p) { return p.pd === sw.id; })[0];
  ok(!!pd && pd.draw === m.draw, m.model + ': charging eth0 ' + m.draw + ' W (' + (pd && pd.draw) + ')');
  ok(!!pd && pd.powered, 'and it is powered');
});

console.log('\nThe family total');
const before = MODELS.reduce(function (n, m) { return n + m.was; }, 0);
const after = MODELS.reduce(function (n, m) { return n + m.draw; }, 0);
console.log('  ' + before + ' W of inferred PD demand -> ' + after + ' W of printed draw');
ok(after === 27.5 && before === 129.5, 'the pair asks 27.5 W where the guess asked 129.5 W');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
