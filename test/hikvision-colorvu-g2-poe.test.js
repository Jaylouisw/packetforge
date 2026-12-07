'use strict';
// The Hikvision ColorVu G2 fixed cameras - the bullet and the turret - and the
// class-ceiling guess both of them carried.
//
// `devices/hikvision/ds-2cd2087g2-lu.json` and `ds-2cd2347g2-lu.json` spelled
// `poeIn: 12.95` - the 802.3af Class 3 PD limit - on cameras whose own sheets
// print 7.5 W and 7.6 W. 12.95 W is what a class-3 PSE may *offer*, not what these
// boxes ask for, and the turret's description already said "about 7.6 W" while its
// inlet said 12.95: the sheet contradicted itself and the engine billed the ceiling.
//
// What the vendor prints, read 2026-12-07 from each model's own datasheet PDF:
//
//   DS-2CD2087G2-LU (V5.5.115, 2023-04-18)
//     Power          12 VDC +- 25%, 0.5 A, max. 6 W
//     PoE            (802.3af, Class 3, 36 V to 57 V), 0.25 A to 0.15 A, max. 7.5 W
//     Interface      1 RJ45 10 M/100 M self-adaptive Ethernet port
//     Protection     IP67 (IEC 60529-2013)
//     Available      DS-2CD2087G2-LU (2.8/4/6 mm)
//     (the 2020 V5.5.154 revision of the same sheet printed 7 W / 8.5 W)
//
//   DS-2CD2347G2-LU
//     Power          12 VDC +- 25%, 0.55 A, max. 6.6 W
//     PoE            (802.3af, Class 3, 36 V to 57 V), 0.22 A to 0.13 A, max. 7.6 W
//     Interface      1 RJ45 10 M/100 M self-adaptive Ethernet port
//     Protection     IP67 (IEC 60529-2013)
//     Available      DS-2CD2347G2-LU (2.8/4/6 mm)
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
  { model: 'DS-2CD2087G2-LU', watts: 7.5, dc: 6 },
  { model: 'DS-2CD2347G2-LU', watts: 7.6, dc: 6.6 }
];

console.log('Both ColorVu G2 cameras are in the catalogue with one printed 10/100 socket:');
CASES.forEach(function (c) {
  const s = spec('hikvision', c.model);
  ok(!!s, c.model + ' is in the catalogue');
  if (!s) return;
  ok(s.category === 'camera', 'it is a camera (' + s.category + ')');
  const copper = s.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 1, 'one copper socket (' + copper.length + ') - the sheet prints "1 RJ45"');
  ok(copper[0] && copper[0].speed === '100M', 'at 100M, the printed 10 M/100 M (' + (copper[0] || {}).speed + ')');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and no socket sources power: neither sheet prints a PoE-out row');
});

console.log('');
console.log('Each inlet states the draw its own sheet prints, not the 802.3af class-3 limit:');
CASES.forEach(function (c) {
  const s = spec('hikvision', c.model);
  if (!s) return;
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; })[0] || {};
  ok(eth.poeIn === c.watts, c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(eth.poeIn !== 12.95, 'and not the 12.95 W class-3 ceiling it used to carry');
  ok(s.capabilities.indexOf('poe-pd') !== -1, 'poe-pd: the sheet row is PoE 802.3af, Class 3 (' +
    s.capabilities.join(',') + ')');
  ok(String(s.description).indexOf(String(c.watts) + ' W') !== -1,
    'the description states ' + c.watts + ' W (' + s.description + ')');
  ok(String(s.description).indexOf('12.95') === -1, 'and no longer carries the ceiling anywhere');
  ok(String(s.notes).indexOf('max. ' + c.watts + ' W') !== -1,
    'the notes quote the printed "max. ' + c.watts + ' W" row');
  ok(String(s.notes).indexOf('802.3af, Class 3') !== -1, 'and the "802.3af, Class 3" power-supply row');
  ok(String(s.notes).indexOf('1 RJ45 10 M/100 M self-adaptive Ethernet port') !== -1,
    'and the port row the speed came from');
  ok(/^https:\/\/www\.hikvision\.com\//.test(String(s.sourceUrl)) && /\.pdf$/i.test(String(s.sourceUrl)),
    'sourceUrl is a vendor PDF on hikvision.com (' + s.sourceUrl + ')');
});

console.log('');
console.log('The 2020 revision of the bullet sheet is quoted, because it printed a different draw:');
const bullet = spec('hikvision', 'DS-2CD2087G2-LU');
ok(bullet && String(bullet.notes).indexOf('V5.5.154') !== -1,
  'the notes name the superseded V5.5.154 sheet');
ok(bullet && String(bullet.notes).indexOf('max. 8.5 W') !== -1,
  'and the 8.5 W it printed, so the 7.5 W is not mistaken for a typo');

console.log('');
console.log('The engine derives the printed draw on the derived port:');
CASES.forEach(function (c) {
  const s = spec('hikvision', c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === 1 && hw[0].poeIn === c.watts,
    c.model + ': one drawing copper port at ' + c.watts + ' W (' +
      hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    'no port carries the inferred 12.95 W 802.3af figure any more');
});

console.log('');
console.log('Four of them fit a 32 W four-port PoE switch; at the old ceiling only two did:');
CASES.forEach(function (c) {
  const s = spec('hikvision', c.model);
  const sw = spec('hpe', 'officeconnect-1420-5g-poe-32w');
  ok(!!s && !!sw, c.model + ' and the HPE OfficeConnect 1420 5G PoE+ 32W are both in the catalogue');
  if (!s || !sw) return;

  function wire(cameraSpec, label) {
    const t = new Topology();
    const pse = t.addDevice(sw, 'SW1');
    for (let i = 1; i <= 4; i++) {
      const cam = t.addDevice(cameraSpec, label + i);
      t.connect(cam.id, 'eth0', pse.id, 'ge' + i);
    }
    const sim = new Simulator(t);
    sim.computePoe();
    return sim.poe.filter(function (p) { return p.dev === 'SW1'; })[0];
  }

  const now = wire(s, 'C');
  const total = Math.round(c.watts * 4 * 10) / 10;
  ok(!!now && now.budget === 32, 'the switch budgets 32 W (' + (now && now.budget) + ')');
  ok(now && now.ports.length === 4 && now.ports.every(function (p) { return p.powered; }),
    'all four cameras are powered at ' + c.watts + ' W each (' +
      (now ? now.ports.filter(function (p) { return p.powered; }).length : 0) + '/4)');
  ok(now && Math.abs(now.used - total) < 0.001,
    'the switch spends ' + total + ' W of it (' + (now && now.used) + ')');

  const old = JSON.parse(JSON.stringify(s));
  old.model = c.model + '-CEILING';
  old.interfaces[0].poeIn = 12.95;
  const before = wire(old, 'B');
  ok(before && Math.abs(before.used - 25.9) < 0.001,
    'billed at the old 12.95 W ceiling the same switch funds only two (' + (before && before.used) + ' W used)');
  ok(before && before.ports.filter(function (p) { return !p.powered; }).length === 2,
    'and refuses two of the four ports (' +
      (before ? before.ports.filter(function (p) { return !p.powered; }).length : '?') + ' refused)');
});

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
