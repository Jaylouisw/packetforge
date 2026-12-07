'use strict';
// The RUCKUS R-series indoor APs - R550, R650 and R760 - and the 802.3at class
// ceiling two of them carried instead of their own sheet's draw.
//
// `devices/ruckus/r550.json` and `r650.json` both spelled `poeIn: 25.5` - the
// 802.3at Class 4 PD limit. Neither number appears on a Ruckus page: the vendor
// prints a POWER / POWER CONSUMPTION table with a row per power mode. Worse,
// both notes had the modes backwards, claiming 802.3at was the mode that dropped
// the second Ethernet port and the onboard IoT radio; Ruckus prints the opposite
// - af is the reduced mode, at is "Full Functionality".
//
// What the vendor prints, read 2026-12-07 from each model's own datasheet page
// (text layer, HTTP 200, webresources.ruckuswireless.com):
//
//   R550  POWER -> Max Power Consumption
//     802.3af PoE      2.4GHz 2x2 19dBm/chain, 5GHz 2x2 18dBm/chain,
//                      2nd Ethernet port, onboard IoT & USB disabled   12.71W
//     802.3at PoE+     Full Functionality                             18.71W
//     DC Input 12VDC   Full Functionality                             16.58W
//     (Ethernet: 2 x 1GbE ports, PoE 802.3af/at)
//
//   R650  Max Power Consumption
//     802.3af PoE      2.4GHz 2x2 19dBm, 5GHz 2x4 20dBm,
//                      2nd Ethernet port, onboard IoT & USB disabled   12.25W
//     802.3at PoE+     Full Functionality, 2nd port/IoT enabled (3W)   21.59W
//     DC Power                                                        21.46W
//     (Ethernet: one 2.5Gbps port and one 1Gbps port, PoE 802.3af/at)
//
//   R760  POWER CONSUMPTION (mode / configuration / watts)
//     DC Power                                                        38.3W
//     802.3bt PoH, uPoE                                                36.08W
//     802.3at 2-5-6 Mode  (1GbE, USB, IoT off; 13/14/14 dBm)           25.5W
//     802.3at 2-5-5 Mode  (1GbE, USB, IoT off; 15/16/15 dBm)           25.5W
//
// The R760's 25.5 W is therefore a printed Ruckus figure, not a class guess:
// it stays. R550 and R650 move to the full-function at rows, because both specs
// model the second copper port and the IoT radio that af mode switches off.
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
  { model: 'R550', watts: 18.71, radios: 2, speed: '1G' },
  { model: 'R650', watts: 21.59, radios: 2, speed: '2.5G' },
  { model: 'R760', watts: 25.5, radios: 3, speed: '10G' }
];

console.log('All three R-series APs are in the catalogue with one powered inlet:');
CASES.forEach(function (c) {
  const s = spec('ruckus', c.model);
  ok(!!s, c.model + ' is in the catalogue');
  if (!s) return;
  ok(s.category === 'wireless', 'it is an AP (' + s.category + ')');
  const inlets = s.interfaces.filter(function (i) { return i.poeIn !== undefined; });
  ok(inlets.length === 1, 'exactly one PoE inlet (' + inlets.length + ')');
  ok(inlets[0] && inlets[0].speed === c.speed,
    'the inlet is the ' + c.speed + ' port (' + (inlets[0] || {}).speed + ')');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and nothing in the box sources PoE: no R-series sheet prints a PSE row');
  const radios = s.interfaces.filter(function (i) { return i.type === 'wireless'; });
  ok(radios.length === c.radios, c.radios + ' radios modelled (' + radios.length + ')');
});

console.log('');
console.log('Each inlet states the draw the vendor prints, not the 802.3at class-4 ceiling:');
CASES.forEach(function (c) {
  const s = spec('ruckus', c.model);
  if (!s) return;
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; })[0] || {};
  ok(eth.poeIn === c.watts, c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
});

const r550 = spec('ruckus', 'R550'), r650 = spec('ruckus', 'R650'), r760 = spec('ruckus', 'R760');
ok(r550 && r550.interfaces[0].poeIn !== 25.5, 'R550 no longer carries 25.5 W, which Ruckus never printed');
ok(r650 && r650.interfaces[0].poeIn !== 25.5, 'R650 no longer carries 25.5 W either');
ok(r760 && r760.interfaces[0].poeIn === 25.5,
  'R760 keeps 25.5 W, because its own table prints "802.3at 2-5-6 Mode 25.5W" twice');

console.log('');
console.log('The notes quote the table rows the numbers came from:');
ok(r550 && String(r550.notes).indexOf('12.71') !== -1, 'R550 notes name the 12.71 W af row');
ok(r550 && String(r550.notes).indexOf('18.71') !== -1, 'and the 18.71 W at row');
ok(r550 && /2nd Ethernet port, onboard IoT & USB disabled/.test(String(r550.notes)),
  'and say it is af mode that drops the second port and the IoT radio');
ok(r650 && String(r650.notes).indexOf('12.25') !== -1, 'R650 notes name the 12.25 W af row');
ok(r650 && String(r650.notes).indexOf('21.59') !== -1, 'and the 21.59 W full-function at row');
ok(r650 && String(r650.notes).indexOf('21.46') !== -1, 'and the 21.46 W DC row');
ok(r760 && String(r760.notes).indexOf('36.08') !== -1, 'R760 notes name the 36.08 W bt/PoH row');
ok(r760 && String(r760.notes).indexOf('38.3') !== -1, 'and the 38.3 W DC row');
CASES.forEach(function (c) {
  const s = spec('ruckus', c.model);
  if (!s) return;
  ok(/^https:\/\/webresources\.ruckuswireless\.com\/datasheets\//.test(String(s.sourceUrl)),
    c.model + ' sourceUrl is the vendor datasheet page (' + s.sourceUrl + ')');
});

console.log('');
console.log('The engine derives the printed draw on the hardware port:');
CASES.forEach(function (c) {
  const s = spec('ruckus', c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = dev.interfaces.get('eth0').hardware;
  ok(hw && hw.cage === 'rj45' && hw.poeIn === c.watts,
    c.model + ': the eth0 inlet draws ' + c.watts + ' W (' + (hw && hw.poeIn) + ')');
});


console.log('');
console.log('The draw is what the PoE report bills: a 110 W eight-port switch, six APs cabled');
// Cabling is forced past the connect-time greedy check, which bills every PoE+ port
// at its 30 W maximum rather than at the PD's own draw; computePoe() is the
// reporting path and sums what the APs actually ask for, which is the figure this
// change moves.
const SW = catalog.filter(function (s) { return s.vendor === 'netgear' && /m4250-9g1f/i.test(s.model); })[0];
function wire(apSpec, n, label) {
  const t = new Topology();
  const pse = t.addDevice(SW, 'SW1');
  for (let i = 1; i <= n; i++) {
    const ap = t.addDevice(apSpec, label + i);
    t.connect(ap.id, 'eth0', pse.id, 'port' + i, { force: true });
  }
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'SW1'; })[0];
}
function powered(rep) {
  return rep ? rep.ports.filter(function (p) { return p.powered; }).length : -1;
}

[['R550', 5, 93.55], ['R650', 5, 107.95]].forEach(function (row) {
  const model = row[0], want = row[1], spent = row[2];
  const s = spec('ruckus', model);
  ok(!!s && !!SW, model + ' and the Netgear M4250-9G1F-PoE+ are both in the catalogue');
  if (!s || !SW) return;

  const now = wire(s, 6, 'A');
  ok(now && now.budget === 110, 'six ' + model + 's on a 110 W budget (' + (now && now.budget) + ')');
  ok(powered(now) === want, want + ' of the six come up (' + powered(now) + '/6)');
  ok(now && Math.abs(now.used - spent) < 0.001,
    'and the report bills ' + spent + ' W (' + (now && now.used) + '), leaving ' +
    (now ? Math.round((now.budget - now.used) * 100) / 100 : '?') + ' W spare');
  ok(now && now.ports.filter(function (p) { return !p.powered; }).length === 6 - want,
    (6 - want) + ' port(s) refused rather than overcommitted');

  const old = JSON.parse(JSON.stringify(s));
  old.model = model + '-AT-CEILING';
  old.interfaces[0].poeIn = 25.5;
  const before = wire(old, 6, 'B');
  ok(powered(before) === 4, 'billed at the old 25.5 W class-4 ceiling only four came up (' +
    powered(before) + '/6)');
  ok(before && Math.abs(before.used - 102) < 0.001, 'because four at 25.5 W is 102 W (' +
    (before && before.used) + ')');
});

console.log('');
console.log('The R760 still caps at four, because 25.5 W is its real printed at figure:');
const r760now = wire(r760, 5, 'T');
ok(powered(r760now) === 4, 'five offered, four powered (' + powered(r760now) + '/5)');
ok(r760now && Math.abs(r760now.used - 102) < 0.001, 'and 102 W of the 110 W budget is spent (' +
  (r760now && r760now.used) + ')');
ok(r760now && r760now.ports.filter(function (p) { return !p.powered; }).length === 1,
  'the fifth is refused rather than overcommitted');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
