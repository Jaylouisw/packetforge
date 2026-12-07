'use strict';
// Round two of the 25.5 W sweep (round one: test/ap-class4-ceiling-watts.test.js).
// Reached through each vendor's document endpoint after the 403/JS-only pass:
//   Aruba AP-515   510 Series datasheet a00058595enw -> "PoE powered (802.3at/bt): 20.8W"
//   Juniper AP45   Mist PoE Requirements table -> AP45/45E 29.3 watts, full function
//   Cisco 9162I    9162 Series datasheet, Power Source -> "Max PoE Power Consumption 25.5W"
// Two were wrong (Aruba 4.7 W high, Juniper 3.8 W low); Cisco was right, which is
// the point of reading the row instead of the class number.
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
function switchByModel(re) {
  return catalog.filter(function (s) { return s.vendor === 'netgear' && re.test(s.model); })[0];
}

const CASES = [
  { vendor: 'aruba', model: 'AP-515', watts: 20.8, speed: '2.5G', radios: 2, eth: 2,
    host: 'hpe.com', printed: '20.8W' },
  { vendor: 'juniper', model: 'AP45', watts: 29.3, speed: '5G', radios: 3, eth: 2,
    host: 'juniper.net', printed: '29.3' },
  { vendor: 'cisco', model: 'Catalyst 9162I', watts: 25.5, speed: '2.5G', radios: 3, eth: 1,
    host: 'cisco.com', printed: '25.5W' }
];

console.log('Three APs, drawn at the figure their own vendor prints:');
CASES.forEach(function (c) {
  const s = spec(c.vendor, c.model);
  ok(!!s, c.vendor + ' ' + c.model + ' is in the catalogue');
  if (!s) return;
  ok(s.category === 'wireless', 'it is an AP (' + s.category + ')');
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; });
  ok(eth.length === c.eth, c.eth + ' Ethernet interface(s), RJ45 console excluded (' + eth.length + ')');
  const inlet = eth.filter(function (i) { return typeof i.poeIn === 'number'; });
  ok(inlet.length === 1, 'exactly one of them is a PoE inlet (' + inlet.length + ')');
  ok(inlet[0] && inlet[0].speed === c.speed,
    'the inlet is the ' + c.speed + ' port (' + (inlet[0] || {}).speed + ')');
  ok(inlet[0] && inlet[0].poeIn === c.watts,
    c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(inlet[0] && inlet[0].poeIn) + ')');
  ok(eth.filter(function (i) { return !i.poeIn; }).length === c.eth - 1,
    'the other ' + (c.eth - 1) + ' is plain data, not a second inlet');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'nothing in the box sources PoE in the model');
  const radios = s.interfaces.filter(function (i) { return i.type === 'wireless'; });
  ok(radios.length === c.radios, c.radios + ' radios modelled (' + radios.length + ')');
  ok(String(s.sourceUrl).indexOf(c.host) !== -1,
    'sourceUrl stays on the vendor site (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf(c.printed) !== -1, 'notes quote the printed figure ' + c.printed);
  ok(String(s.notes).indexOf('25.5') !== -1,
    'notes say 25.5 W was the class allotment, so the next reader does not restore it');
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

function rack(sw, list, overrides) {
  const t = new Topology();
  const pse = t.addDevice(sw, 'SW1');
  for (let n = 0; n < list.length; n++) {
    const base = spec(list[n][0], list[n][1]);
    if (!base) return null;
    const copy = JSON.parse(JSON.stringify(base));
    copy.interfaces.forEach(function (it) {
      if (typeof it.poeIn === 'number') it.poeIn = overrides ? overrides[n] : it.poeIn;
    });
    const ap = t.addDevice(copy, 'AP' + (n + 1));
    t.connect(ap.id, 'eth0', pse.id, 'port' + (n + 1), { force: true });
  }
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'SW1'; })[0];
}
function up(b) { return b ? b.ports.filter(function (p) { return p.powered; }).length : -1; }

console.log('');
console.log('AP-515 got cheaper: five on the 110 W M4250-9G1F-PoE+, where four fitted');
const SW110 = switchByModel(/m4250-9g1f/i);
ok(!!SW110, 'the M4250-9G1F-PoE+ is in the catalogue');
const five515 = [['aruba', 'AP-515'], ['aruba', 'AP-515'], ['aruba', 'AP-515'],
  ['aruba', 'AP-515'], ['aruba', 'AP-515']];
const now515 = rack(SW110, five515);
ok(now515 && now515.budget === 110, 'the budget is 110 W (' + (now515 && now515.budget) + ')');
ok(up(now515) === 5, 'all five AP-515s come up (' + up(now515) + '/5)');
ok(now515 && Math.abs(now515.used - 104) < 0.001, 'billing 104 W (' + (now515 && now515.used) + ')');
const old515 = rack(SW110, five515, [25.5, 25.5, 25.5, 25.5, 25.5]);
ok(up(old515) === 4, 'at the old 25.5 W the fifth was refused (' + up(old515) + '/5)');

console.log('');
console.log('AP45 got dearer: seven on the 220 W M4250-8G2XF-PoE+, where eight fitted');
const SW220 = switchByModel(/m4250-8g2xf/i);
ok(!!SW220, 'the M4250-8G2XF-PoE+ is in the catalogue');
const eight45 = [];
for (let i = 0; i < 8; i++) eight45.push(['juniper', 'AP45']);
const now45 = rack(SW220, eight45);
ok(now45 && now45.budget === 220, 'the budget is 220 W (' + (now45 && now45.budget) + ')');
ok(up(now45) === 7, 'seven AP45s come up (' + up(now45) + '/8)');
ok(now45 && Math.abs(now45.used - 205.1) < 0.001, 'for 205.1 W (' + (now45 && now45.used) + ')');
ok(now45 && now45.ports.filter(function (p) { return !p.powered; }).length === 1,
  'the eighth is refused rather than overcommitted');
const old45 = rack(SW220, eight45, [25.5, 25.5, 25.5, 25.5, 25.5, 25.5, 25.5, 25.5]);
ok(up(old45) === 8, 'at 25.5 W all eight fitted on paper, which was the under-billing bug');

console.log('');
console.log('The 9162I stays where it was: four on 110 W, five is 127.5 W');
const five9162 = [];
for (let i = 0; i < 5; i++) five9162.push(['cisco', 'Catalyst 9162I']);
const now9162 = rack(SW110, five9162);
ok(up(now9162) === 4, 'four 9162Is come up (' + up(now9162) + '/5)');
ok(now9162 && Math.abs(now9162.used - 102) < 0.001, 'billing 102 W (' + (now9162 && now9162.used) + ')');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
