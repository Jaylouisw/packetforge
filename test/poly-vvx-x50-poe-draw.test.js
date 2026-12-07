'use strict';
// The two Poly VVX x50 desk phones - the VVX 350 and the VVX 450 - and the
// class-0 ceiling both of them carried.
//
// `devices/poly/vvx-350.json` spelled `poeIn: 12.95` (the 802.3af class-0 PD
// allotment) and `devices/poly/vvx-450.json` spelled `poeIn: 13` (the datasheet's
// "13 W (Max)"). One vendor, two siblings, one claim, two different numbers - and
// neither number is what the phone draws.
//
// What the vendor prints:
//
//   Datasheet, both models
//     Power   Built-in auto sensing IEEE 802.3af Power over Ethernet (Class 0)
//             13 W (Max)
//             External Universal AC/DC Adapter (optional) 5VDC @ 3A (15W)
//
//   13 W is what the 15 W adapter is sized for. The measured draw is in Poly
//   Engineering Advisory 184953, "Power Consumption and Management on Poly
//   Phones" (April 2021, 3725-47162-001), Table 5 "Power Dissipation and
//   Advertisement for Poly Phones":
//
//     Phone Model  Idle State  Call State  Maximum  Class  CDP Advertisement
//                  (minimum)   (hands-free) Power          (IEEE 802.3af)
//     VVX 150      1.8W        2.3W        3.6W     2      3.5W
//     VVX 250      2.2W        3.2W        4.2W     2      5.0W
//     VVX 350      2.5W        3.6W        4.4W     0      5.0W
//     VVX 450      2.6W        3.7W        4.8W     0      5.0W
//     VVX EM50     2.7W        N/A         3.0W     N/A    5.0W
//
//   and the test conditions: "Power consumption measured using PoE IEEE802.3af
//   standard powering - The measurements were taken as average from six
//   IEEE802.3af compliant PoE switches."
//
// So class 0 is the detection class, 4.4 W / 4.8 W is the draw, 5.0 W is the
// CDP advertisement. The inlets now state the draw.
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
  { model: 'VVX 350', watts: 4.4, idle: 2.5, call: 3.6, old: 12.95 },
  { model: 'VVX 450', watts: 4.8, idle: 2.6, call: 3.7, old: 13 }
];

console.log('Both VVX x50 desk phones are in the catalogue with a LAN inlet and a cold PC port:');
CASES.forEach(function (c) {
  const s = spec('poly', c.model);
  ok(!!s, c.model + ' is in the catalogue');
  if (!s) return;
  ok(s.category === 'phone', 'it is a phone (' + s.category + ')');
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; });
  ok(eth.length === 2, 'two copper sockets, LAN plus PC (' + eth.length + ')');
  ok(eth[0] && eth[0].speed === '1G' && eth[1] && eth[1].speed === '1G',
    'both gigabit, the printed "two-port gigabit Ethernet switch" (' +
      eth.map(function (i) { return i.speed; }).join(',') + ')');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and neither socket sources power: the PC port is a passthrough, not a PSE');
});

console.log('');
console.log('Each inlet states the measured maximum, not the class-0 ceiling:');
CASES.forEach(function (c) {
  const s = spec('poly', c.model);
  if (!s) return;
  const wan = s.interfaces[0];
  ok(wan.name === 'wan' && wan.poeIn === c.watts,
    c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(wan.poeIn) + ')');
  ok(typeof wan.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(wan.poeIn !== 12.95 && wan.poeIn !== 13,
    'and not the ' + c.old + ' W it used to carry');
  ok(wan.poeIn < 12.95, 'below the 802.3af PD ceiling, because 4.x W is what the meter showed');
  ok(String(s.description).indexOf(String(c.watts) + ' W') !== -1,
    'the description states ' + c.watts + ' W (' + s.description + ')');
  ok(String(s.description).indexOf('13 W') === -1, 'and no longer claims 13 W as the draw');
  ok(String(s.notes).indexOf('VVX ' + c.model.slice(-3) + ' ' + c.idle + 'W ' + c.call + 'W ' + c.watts + 'W 0 5.0W') !== -1,
    'the notes quote the advisory row "' + c.model + ' ' + c.idle + 'W ' + c.call + 'W ' + c.watts + 'W 0 5.0W"');
  ok(String(s.notes).indexOf('184953') !== -1 && String(s.notes).indexOf('3725-47162-001') !== -1,
    'and name Engineering Advisory 184953 / 3725-47162-001');
  ok(String(s.notes).indexOf('six IEEE802.3af') !== -1,
    'and the measurement basis - the average of six 802.3af switches');
  ok(String(s.sourceUrl).indexOf('https://') === 0 && String(s.sourceUrl).slice(-4).toLowerCase() === '.pdf',
    'sourceUrl points at a datasheet PDF (' + s.sourceUrl + ')');
});

console.log('');
console.log('The two siblings no longer disagree: the 450 is not 13 W while the 350 is 12.95 W');
const a = spec('poly', 'VVX 350'), b = spec('poly', 'VVX 450');
ok(a && b && a.interfaces[0].poeIn < b.interfaces[0].poeIn,
  'the 12-line 450 draws more than the 6-line 350 (' +
    (a && a.interfaces[0].poeIn) + ' W vs ' + (b && b.interfaces[0].poeIn) + ' W)');
ok(a && b && Math.abs((b.interfaces[0].poeIn - a.interfaces[0].poeIn) - 0.4) < 0.001,
  'by the 0.4 W the advisory table separates them by');

console.log('');
console.log('The engine derives the printed draw on the LAN port and leaves the PC port cold:');
CASES.forEach(function (c) {
  const s = spec('poly', c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; });
  const drawing = hw.filter(function (h) { return h && h.poeIn; });
  ok(drawing.length === 1 && drawing[0].poeIn === c.watts,
    c.model + ': one drawing socket at ' + c.watts + ' W (' +
      drawing.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h && h.poeIn === 12.95; }).length === 0,
    'no socket carries the inferred 12.95 W 802.3af figure');
});

console.log('');
console.log('Four phones fit a 32 W four-port PoE switch; at the old ceiling only two did:');
CASES.forEach(function (c) {
  const s = spec('poly', c.model);
  const sw = spec('hpe', 'officeconnect-1420-5g-poe-32w');
  ok(!!s && !!sw, c.model + ' and the HPE OfficeConnect 1420 5G PoE+ 32W are both in the catalogue');
  if (!s || !sw) return;

  function wire(phoneSpec, label) {
    const t = new Topology();
    const pse = t.addDevice(sw, 'SW1');
    for (let i = 1; i <= 4; i++) {
      const ph = t.addDevice(phoneSpec, label + i);
      t.connect(ph.id, 'wan', pse.id, 'ge' + i);
    }
    const sim = new Simulator(t);
    sim.computePoe();
    return sim.poe.filter(function (p) { return p.dev === 'SW1'; })[0];
  }

  const now = wire(s, 'P');
  const total = Math.round(c.watts * 4 * 10) / 10;
  ok(!!now && now.budget === 32, 'the switch budgets 32 W (' + (now && now.budget) + ')');
  ok(now && now.ports.length === 4 && now.ports.every(function (p) { return p.powered; }),
    'all four phones are powered at ' + c.watts + ' W each (' +
      (now ? now.ports.filter(function (p) { return p.powered; }).length : 0) + '/4)');
  ok(now && Math.abs(now.used - total) < 0.001,
    'the switch spends ' + total + ' W of it (' + (now && now.used) + ')');

  const old = JSON.parse(JSON.stringify(s));
  old.model = c.model + '-CEILING';
  old.interfaces[0].poeIn = c.old;
  const before = wire(old, 'C');
  ok(before && before.ports.filter(function (p) { return p.powered; }).length === 2,
    'billed at the old ' + c.old + ' W the same switch funds only two (' +
      (before ? before.ports.filter(function (p) { return p.powered; }).length : '?') + '/4)');
  ok(before && Math.abs(before.used - Math.round(c.old * 2 * 10) / 10) < 0.001,
    'and spends ' + Math.round(c.old * 2 * 10) / 10 + ' W refusing the other two (' +
      (before && before.used) + ' W used)');
});

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
