'use strict';
// Two Hikvision G2 AcuSense cameras carried poeIn: 12.95 - the 802.3af Class 3 PD allotment,
// the power a PSE must hold back for a Class 3 device - as if it were the camera's own draw.
// computePoe() in engine/simulator.js bills interface.poeIn straight against the switch budget,
// so every port each of these takes was over-reserved by more than 6 W.
//
// What Hikvision prints, read 2026-12-07 from each model's own datasheet, text layer extracted:
//
//   DS-2CD2143G2-I(S)  V5.5.113_20230303
//     Power Supply        PoE: 802.3af, Class 3
//     Power Consumption   PoE (802.3af, 36 V to 57 V), 0.2 A to 0.15 A, max. 6.5 W
//                         12 VDC, 0.4 A, max. 5 W
//     Ethernet Interface  1 RJ45 10M/100M self-adaptive Ethernet port
//
//   DS-2CD2386G2-I(U)  V5.5.112_20230217
//     Power Supply        PoE: 802.3af, Class 3
//     Power Consumption   PoE (802.3af, 36 V to 57 V), 0.19 A to 0.12 A, max. 6.8 W
//                         12 VDC, 0.48 A, max. 5.8 W
//     Ethernet Interface  1 RJ45 10 M/100 M self-adaptive Ethernet port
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
  { model: 'DS-2CD2143G2-I', watts: 6.5,
    row: 'max. 6.5 W', vdcRow: '12 VDC, 0.4 A, max. 5 W',
    url: 'https://www.hikvision.com/content/dam/hikvision/mena/support/sira/admcc-2023-oliver/DS-2CD2143G2-IS_Datasheet_V5.5.113_20230303.pdf' },
  { model: 'DS-2CD2386G2-IU', watts: 6.8,
    row: 'max. 6.8 W', vdcRow: '12 VDC, 0.48 A, max. 5.8 W',
    url: 'https://assets.hikvision.com/prd/public/all/doc/sm000059270/DS-2CD2386G2-IU-C_Datasheet_V5.5.112_20230217.pdf' }
];

console.log('Both cameras are catalogued, one printed 10/100 socket each, nothing sourcing:');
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
    'at 100M, the printed self-adaptive 10/100 port (' + (copper[0] || {}).speed + ')');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and no socket sources power: neither sheet prints a PoE-out row');
  ok(s.capabilities.indexOf('poe-pd') !== -1,
    'poe-pd is declared (' + s.capabilities.join(',') + ')');
  ok(s.capabilities.indexOf('802.3af') !== -1,
    'and the printed 802.3af class (' + s.capabilities.join(',') + ')');
});

console.log('');
console.log('Every inlet states the printed PoE draw, not the Class 3 allotment:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; })[0] || {};
  ok(eth.poeIn === c.watts, c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(eth.poeIn !== CEILING, 'and not the 12.95 W Class 3 allotment');
  ok(String(s.notes).indexOf(c.row) !== -1, 'the notes quote the printed "' + c.row + '" row');
  ok(String(s.notes).indexOf(c.vdcRow) !== -1,
    'and the 12 VDC alternative the same block prints ("' + c.vdcRow + '")');
  ok(String(s.sourceUrl) === c.url, 'sourceUrl is the sheet it was read from (' + s.sourceUrl + ')');
});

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
console.log('Four of either camera fit a 32 W four-port switch; at the old ceiling the third is refused:');
const HPE = spec('officeconnect-1420-5g-poe-32w');
ok(!!HPE, 'the 32 W HPE OfficeConnect 1420 5G is in the catalogue (' + (HPE && HPE.label) + ')');
if (HPE) {
  ok(HPE.poe && HPE.poe.budgetW === 32, 'the switch budgets 32 W (' + (HPE.poe && HPE.poe.budgetW) + ')');

  const domeNow = labWith(HPE, new Array(4).fill('DS-2CD2143G2-I').map(spec));
  ok(domeNow && Math.abs(domeNow.used - 26) < 0.001,
    'four 2143G2-I draw 26 W (' + (domeNow && domeNow.used) + ')');
  ok(domeNow && powered(domeNow) === 4, 'all four domes are powered (' + powered(domeNow) + '/4)');

  const domeBefore = labWith(HPE, atCeiling('DS-2CD2143G2-I', 4));
  ok(domeBefore && Math.abs(domeBefore.used - 25.9) < 0.001,
    'at the old ceiling two spend 25.9 W (' + (domeBefore && domeBefore.used) + ')');
  ok(domeBefore && powered(domeBefore) === 2, 'and only two are powered (' + powered(domeBefore) + '/4)');
  const deniedDome = domeBefore && domeBefore.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!deniedDome && /budget exhausted/.test(String(deniedDome.reason)),
    'the third is refused on budget (' + (deniedDome && deniedDome.reason) + ')');

  const turretNow = labWith(HPE, new Array(4).fill('DS-2CD2386G2-IU').map(spec));
  ok(turretNow && Math.abs(turretNow.used - 27.2) < 0.001,
    'four 2386G2-IU draw 27.2 W (' + (turretNow && turretNow.used) + ')');
  ok(turretNow && powered(turretNow) === 4, 'all four turrets are powered (' + powered(turretNow) + '/4)');

  const turretBefore = labWith(HPE, atCeiling('DS-2CD2386G2-IU', 4));
  ok(turretBefore && powered(turretBefore) === 2,
    'at the old ceiling only two fit (' + powered(turretBefore) + '/4)');
  ok(turretBefore && Math.abs(turretBefore.used - 25.9) < 0.001,
    'the two spend 25.9 W (' + (turretBefore && turretBefore.used) + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
