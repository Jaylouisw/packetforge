'use strict';
// Three Hanwha Vision Wisenet domes, each carrying poeIn: 12.95 - the 802.3af Class 3 PD
// allotment, the power a PSE must hold back for a Class 3 device - as if it were the camera's
// own draw. computePoe() in engine/simulator.js bills interface.poeIn straight against the
// switch budget, so every port each of these takes was over-reserved.
//
// What Hanwha prints, read 2026-12-07 from each model's own product page, Environmental &
// Electrical table (all HTTP 200):
//
//   QNV-8080R  Input Voltage  PoE(IEEE802.3af, Class3)
//              Power Consumption -> PoE  Max. 8.90W, typical 6.60W
//              Ethernet  RJ-45(10/100BASE-T)
//   XNV-6081Z  Input Voltage  PoE(IEEE802.3af, Class3), 12VDC, 24VAC
//              Power Consumption -> PoE  Max 11W, typical 4.80W
//                                 12VDC  Max 8.5W, typical 3.71W
//                                 24VAC  Max 11W, typical 5.00W
//              Ethernet  RJ-45(10/100BASE-T)
//   XNV-8080R  Input Voltage  PoE(IEEE802.3af, Class3), 12VDC, 24VAC
//              Power Consumption -> PoE  Max 12.95W
//                                 12VDC  Max 11.5W
//                                 24VAC  Max 14W
//              Ethernet  RJ-45(10/100BASE-T)
//
// The XNV-8080R is the deliberate exception: its PoE row IS 12.95 W, so the inlet keeps the
// printed number rather than a smaller one nobody printed. It carries a second, separate
// defect the same table names: the port is 10/100BASE-T, and the sheet modelled it at 1G.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }

const CEILING = 12.95;
const CASES = [
  { model: 'QNV-8080R', watts: 8.9,   typical: 6.6, row: 'Max. 8.90W, typical 6.60W',
    printed: 'PoE is the only input',
    url: 'https://www.hanwhavision.com/us/products/product-details/QNV-8080R' },
  { model: 'XNV-6081Z', watts: 11,    typical: 4.8, row: 'Max 11W, typical 4.80W',
    printed: '12VDC `Max 8.5W, typical 3.71W`',
    url: 'https://www.hanwhavision.com/us/products/product-details/XNV-6081Z' },
  { model: 'XNV-8080R', watts: 12.95, typical: 0,   row: 'Max 12.95W',
    printed: '24VAC `Max 14W`',
    url: 'https://www.hanwhavision.com/us/products/product-details/XNV-8080R' }
];

console.log('All three domes are catalogued, one printed 10/100 socket each, nothing sourcing:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  ok(!!s, c.model + ' is present');
  if (!s) return;
  ok(s.category === 'camera', 'it is a camera (' + s.category + ')');
  const copper = s.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
  ok(copper[0] && copper[0].speed === '100M',
    'at 100M, the printed RJ-45(10/100BASE-T) port (' + (copper[0] || {}).speed + ')');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and no socket sources power: none of these tables prints a PoE-out row');
  ok(s.capabilities.indexOf('poe-pd') !== -1,
    'poe-pd is declared (' + s.capabilities.join(',') + ')');
  ok(s.capabilities.indexOf('802.3af') !== -1,
    'and the printed 802.3af class (' + s.capabilities.join(',') + ')');
});

console.log('');
console.log('Every inlet states the printed PoE draw:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; })[0] || {};
  ok(eth.poeIn === c.watts, c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  if (c.watts !== CEILING) {
    ok(eth.poeIn !== CEILING, 'and not the 12.95 W Class 3 allotment');
    ok(eth.poeIn > c.typical, 'above the printed typical ' + c.typical + ' W, which is not a ceiling (' +
      eth.poeIn + ')');
  }
  ok(String(s.notes).indexOf(c.row) !== -1, 'the notes quote the printed "' + c.row + '" row');
  ok(String(s.notes).indexOf(c.printed) !== -1,
    'and record the other power input the same table names ("' + c.printed + '")');
  ok(String(s.sourceUrl) === c.url, 'sourceUrl is the page it was read from (' + s.sourceUrl + ')');
});

console.log('');
console.log('The 12.95 W row that stays is the one Hanwha printed as the PoE maximum:');
{
  const s = spec('XNV-8080R');
  ok(!!s, 'XNV-8080R is in the catalogue');
  if (s) {
    ok(s.interfaces[0].poeIn === CEILING,
      'its PoE row reads "Max 12.95W", so the inlet keeps 12.95 W (' + s.interfaces[0].poeIn + ')');
    ok(String(s.notes).indexOf('24VAC `Max 14W`') !== -1,
      'and the note says a smaller number would be this catalogue guess, not Hanwha row');
    ok(String(s.description).indexOf('10/100BASE-T') !== -1,
      'the description names the 10/100 port (' + s.description.slice(0, 60) + '...)');
    ok(String(s.description).indexOf('10/100/1000') === -1,
      'and the description no longer calls the port 10/100/1000');
  }
}

console.log('');
console.log('The engine derives each printed draw on the derived port:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === 1 && hw[0].poeIn === c.watts,
    c.model + ': one drawing copper port at ' + c.watts + ' W (' +
      hw.map(function (h) { return h.poeIn; }).join(',') + ')');
});

function labWith(pseSpec, cams) {
  const t = new Topology();
  const pse = t.addDevice(pseSpec, 'PSE1');
  const outlets = [...pse.interfaces.values()].filter(function (i) { return i.hardware.poeOut; })
    .map(function (i) { return i.name; });
  cams.forEach(function (s, idx) {
    const cam = t.addDevice(s, 'C' + idx);
    t.connect(cam.id, 'eth0', pse.id, outlets[idx]);
  });
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'PSE1'; })[0];
}
function atCeiling(model, n) {
  return new Array(n).fill(model).map(function (m, i) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-CEILING' + i;
    s.interfaces[0].poeIn = CEILING;
    return s;
  });
}
function powered(row) { return row ? row.ports.filter(function (p) { return p.powered; }).length : -1; }

console.log('');
console.log('Four QNV-8080R fit a 42 W eight-port switch; at the old ceiling one is refused:');
const USW16 = spec('USW-16-POE');
ok(!!USW16, 'USW-16-POE is in the catalogue');
if (USW16) {
  const now = labWith(USW16, new Array(4).fill('QNV-8080R').map(spec));
  ok(now && now.budget === 42, 'the switch budgets 42 W (' + (now && now.budget) + ')');
  ok(now && Math.abs(now.used - 35.6) < 0.001,
    'the four printed draws total 35.6 W (' + (now && now.used) + ')');
  ok(now && powered(now) === 4, 'all four are powered (' + powered(now) + '/4)');

  const before = labWith(USW16, atCeiling('QNV-8080R', 4));
  ok(before && Math.abs(before.used - 38.85) < 0.001,
    'at the old ceiling three spend 38.85 W (' + (before && before.used) + ')');
  ok(before && powered(before) === 3, 'and only three are powered (' + powered(before) + '/4)');
  const denied = before && before.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && /budget exhausted/.test(String(denied.reason)),
    'the fourth is refused on budget (' + (denied && denied.reason) + ')');
}

console.log('');
console.log('Eight XNV-6081Z on a 95 W switch: 88 W of printed draw, 103.6 W of ceiling:');
const USW24 = spec('USW-24-POE');
ok(!!USW24, 'USW-24-POE is in the catalogue');
if (USW24) {
  const now = labWith(USW24, new Array(8).fill('XNV-6081Z').map(spec));
  ok(now && now.budget === 95, 'the switch budgets 95 W (' + (now && now.budget) + ')');
  ok(now && powered(now) === 8, 'all eight are powered (' + powered(now) + '/8)');
  ok(now && Math.abs(now.used - 88) < 0.001, 'for 88 W (' + (now && now.used) + ')');

  const before = labWith(USW24, atCeiling('XNV-6081Z', 8));
  ok(before && powered(before) === 7, 'at the old ceiling only seven fit (' + powered(before) + '/8)');
  ok(before && Math.abs(before.used - 90.65) < 0.001,
    'the seven spend 90.65 W (' + (before && before.used) + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
