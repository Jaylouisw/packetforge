'use strict';
// Four access points that spelled 25.5 W - the 802.3at Class 4 PD allotment -
// where their own vendor prints a different number. This is the same failure
// the Ruckus R-series run fixed (test/ruckus-r-series-poe.test.js): a class
// ceiling copied in place of the printed draw.
//
// The four, read 2026-12-07 from each vendor's own page:
//
//   Cambium XV2-2      Access Point Specifications -> Power
//        "Max power 21 W, 802.3at powered device"
//        "15.4 W (802.3af) operation with reduced function settings"
//        "Typical 11 W (USB disabled)"                          -> 21 W
//        (Ports: 1 x 10/100/1000/2500 Mbps, 1 x USB 2.0, 1 x serial console)
//
//   Cisco Meraki MR46  Installation Guide -> Power
//        "Power over Ethernet: 42.5 - 57 V (802.3at compliant)"
//        "Power consumption: 30W max (802.3at)"                 -> 30 W
//        (the datasheet MR36/MR44/MR46/MR56 comparison table prints 30 W
//         for the MR46 column too)
//
//   Cisco Meraki MR56  Installation Guide -> Power
//        "Power consumption: 30W max (802.3at)"                 -> 30 W
//
//   EnGenius EWS377AP  Power
//        "Maximum Power Consumption  EWS377AP : 17.5W"          -> 17.5 W
//        "Power Source  EWS377AP : DC12V/2A or 802.3at Input"
//
// Two move up (the Merakis: 25.5 W understated a 30 W box, so a PSE that looked
// big enough no longer is) and two move down (Cambium and EnGenius were billed
// as ceiling-sized PDs when they are 21 W and 17.5 W). The rack test at the end
// shows both directions on one 110 W switch.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(v, m) {
  return catalog.filter(function (s) { return s.vendor === v && s.model === m; })[0];
}

const CASES = [
  { vendor: 'cambium', model: 'XV2-2', watts: 21, speed: '2.5G', radios: 2,
    host: 'www.cambiumnetworks.com', printed: '21 W' },
  { vendor: 'cisco-meraki', model: 'MR46', watts: 30, speed: '2.5G', radios: 2,
    host: 'documentation.meraki.com', printed: '30W max' },
  { vendor: 'cisco-meraki', model: 'MR56', watts: 30, speed: '5G', radios: 2,
    host: 'documentation.meraki.com', printed: '30W max' },
  { vendor: 'engenius', model: 'EWS377AP', watts: 17.5, speed: '2.5G', radios: 2,
    host: 'www.engeniustech.com', printed: '17.5W' }
];

console.log('Four APs, one powered inlet each, drawn at the vendor figure:');
CASES.forEach(function (c) {
  const s = spec(c.vendor, c.model);
  ok(!!s, c.vendor + ' ' + c.model + ' is in the catalogue');
  if (!s) return;
  ok(s.category === 'wireless', 'it is an AP (' + s.category + ')');
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; });
  ok(eth.length === 1, 'exactly one Ethernet interface (' + eth.length + ')');
  ok(eth[0] && eth[0].speed === c.speed, 'the inlet is the ' + c.speed + ' port (' + (eth[0] || {}).speed + ')');
  ok(eth[0] && eth[0].poeIn === c.watts, c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(eth[0] && eth[0].poeIn) + ')');
  ok(eth[0] && typeof eth[0].poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(eth[0] && eth[0].poeIn !== 25.5, 'and no longer 25.5 W, which none of these four vendors prints');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0, 'nothing in the box sources PoE');
  const radios = s.interfaces.filter(function (i) { return i.type === 'wireless'; });
  ok(radios.length === c.radios, c.radios + ' client-serving radios modelled (' + radios.length + ')');
});

console.log('');
console.log('The notes quote the row the number came from:');
CASES.forEach(function (c) {
  const s = spec(c.vendor, c.model);
  if (!s) return;
  ok(String(s.notes).indexOf(c.printed) !== -1, c.model + ' notes name "' + c.printed + '"');
  ok(String(s.sourceUrl).indexOf(c.host) !== -1, c.model + ' sourceUrl stays on the vendor site (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf('25.5') !== -1,
    c.model + ' notes say 25.5 W was the class ceiling, so the next reader does not restore it');
});

console.log('');
console.log('The engine derives the printed draw on the hardware port:');
CASES.forEach(function (c) {
  const s = spec(c.vendor, c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = dev.interfaces.get('eth0').hardware;
  ok(hw && hw.cage === 'rj45' && hw.poeIn === c.watts,
    c.model + ': the eth0 inlet draws ' + c.watts + ' W (' + (hw && hw.poeIn) + ')');
});

console.log('');
console.log('On one 110 W Netgear M4250-9G1F-PoE+, five APs now cable where four did:');
const SW = catalog.filter(function (s) { return s.vendor === 'netgear' && /m4250-9g1f/i.test(s.model); })[0];
ok(!!SW, 'the M4250-9G1F-PoE+ is in the catalogue');
// Two XV2-2 (21 each), two EWS377AP (17.5 each) and one MR46 (30) = 107 W.
const RACK = [['cambium', 'XV2-2'], ['cambium', 'XV2-2'], ['engenius', 'EWS377AP'],
  ['engenius', 'EWS377AP'], ['cisco-meraki', 'MR46']];
function rack(list, overrides) {
  const t = new Topology();
  const pse = t.addDevice(SW, 'SW1');
  list.forEach(function (row, i) {
    const base = spec(row[0], row[1]);
    const copy = JSON.parse(JSON.stringify(base));
    if (overrides) copy.interfaces[0].poeIn = overrides;
    const ap = t.addDevice(copy, 'AP' + (i + 1));
    t.connect(ap.id, 'eth0', pse.id, 'port' + (i + 1), { force: true });
  });
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'SW1'; })[0];
}
const now = rack(RACK);
ok(now && now.budget === 110, 'the budget is 110 W (' + (now && now.budget) + ')');
ok(now && now.ports.filter(function (p) { return p.powered; }).length === 5,
  'all five come up (' + (now ? now.ports.filter(function (p) { return p.powered; }).length : '?') + '/5)');
ok(now && Math.abs(now.used - 107) < 0.001, 'billing 107 W (' + (now && now.used) + ')');

const before = rack(RACK, 25.5);
ok(before && before.ports.filter(function (p) { return p.powered; }).length === 4,
  'the old 25.5 W figures powered only four (' +
  (before ? before.ports.filter(function (p) { return p.powered; }).length : '?') + '/5)');
ok(before && Math.abs(before.used - 102) < 0.001, 'for 102 W (' + (before && before.used) + ')');

console.log('');
console.log('The Merakis went up, not down: four MR56s need three ports, not four:');
function fourMerakis(watts) {
  const s = spec('cisco-meraki', 'MR56');
  if (!s) return null;
  const t = new Topology();
  const pse = t.addDevice(SW, 'SW1');
  for (let i = 1; i <= 4; i++) {
    const copy = JSON.parse(JSON.stringify(s));
    copy.interfaces[0].poeIn = watts;
    const ap = t.addDevice(copy, 'AP' + i);
    t.connect(ap.id, 'eth0', pse.id, 'port' + i, { force: true });
  }
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'SW1'; })[0];
}
const mr56now = fourMerakis(30);
ok(mr56now && mr56now.ports.filter(function (p) { return p.powered; }).length === 3,
  'three of four MR56s come up at 30 W (' +
  (mr56now ? mr56now.ports.filter(function (p) { return p.powered; }).length : '?') + '/4)');
ok(mr56now && Math.abs(mr56now.used - 90) < 0.001, 'and 90 W is spent (' + (mr56now && mr56now.used) + ')');
ok(mr56now && mr56now.ports.filter(function (p) { return !p.powered; }).length === 1,
  'the fourth is refused rather than overcommitted');
const mr56old = fourMerakis(25.5);
ok(mr56old && mr56old.ports.filter(function (p) { return p.powered; }).length === 4,
  'billed at the old 25.5 W ceiling all four fitted, which was the bug');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
