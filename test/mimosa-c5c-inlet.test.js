'use strict';
// The Mimosa C5c - the connectorized 5 GHz client radio, and the sheet that had
// three imported guesses stacked on one port.
//
// `devices/mimosa/c5c.json` spelled `poeIn: 12.95` - the 802.3af class-0 ceiling - on
// an inlet whose own power block reads "System Power Method Passive PoE (24-56VDC)":
// the radio negotiates no class at all, so the figure named a standard it cannot speak
// and happened to be 0.05 W away from the number the sheet prints. The description
// claimed "9.2 W max" and "500 Mbps PTMP", and the radio was drawn at "867M", which
// let engine/media.js hand an 866 Mbps 802.11ac rate both bands - a 2.4 GHz path this
// box does not have. None of the three appeared in any column of the datasheet.
//
// What the vendor prints, read 2026-12-07 from the C5c datasheet (DS-2024-01):
//
//   Max Power Consumption    12.9 W
//   System Power Method      Passive PoE (24-56VDC)
//   PoE Power Supply         Passive PoE compliant, 48-56 V Power over
//                            Ethernet supply (included)
//   Gigabit Ethernet         10/100/1000-BASE-T
//   Max Throughput           PTP/PTMP: 700 Mbps IP (866 Mbps PHY)
//   Modes                    PTMP Client PTP Backhaul
//   Frequency Range          PTMP: 4900-6400 MHz  PTP: 4900-6400 MHz
//   Max Output Power         27 dBm
//   Outdoor Ingress Rating   IP55
//   Prose: "The C5c has dual RP-SMA connectors"
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ✓ ' + msg); }
  else { failed++; console.error('  ✗ ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const sheet = catalog.filter(function (s) { return s.vendor === 'mimosa' && s.model === 'C5c'; })[0];

console.log('The sheet is the connectorized 5 GHz client radio:');
ok(!!sheet, 'Mimosa C5c is in the catalogue');
if (!sheet) { console.log(''); console.log(passed + ' passed, ' + failed + ' failed'); process.exit(1); }
ok(sheet.category === 'ptp', 'it is a point-to-point/point-to-multipoint radio (' + sheet.category + ')');
const copper = sheet.interfaces.filter(function (i) {
  return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
});
ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
ok(copper[0] && copper[0].name === 'eth0', 'named eth0 as its siblings name it (' + (copper[0] || {}).name + ')');
ok(copper[0] && copper[0].speed === '1G', 'at 1G, the printed 10/100/1000-BASE-T (' + (copper[0] || {}).speed + ')');
ok(Array.isArray(copper[0] && copper[0].speedCaps) && copper[0].speedCaps.join(',') === '1000,100,10',
  'with the three printed rates on speedCaps (' + ((copper[0] || {}).speedCaps || []).join(',') + ')');
const radio = sheet.interfaces.filter(function (i) { return i.type === 'wireless'; });
ok(radio.length === 1, 'one radio (' + radio.length + ')');
ok(radio[0] && radio[0].speed === '866M', 'at the printed 866 Mbps PHY (' + (radio[0] || {}).speed + ')');

console.log('');
console.log('It states the printed 12.9 W on a passive inlet, not the 802.3af ceiling:');
ok(copper[0] && copper[0].poeIn === 12.9, 'eth0 draws 12.9 W (' + JSON.stringify((copper[0] || {}).poeIn) + ')');
ok(copper[0] && typeof copper[0].poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
ok(copper[0] && copper[0].poeIn !== 12.95, 'and not the class-0 ceiling the sheet used to carry');
ok(sheet.capabilities.indexOf('poe-pd') !== -1, 'poe-pd: it is a powered device (' + sheet.capabilities.join(',') + ')');
ok(sheet.capabilities.indexOf('passive-poe') !== -1, 'passive-poe: the vendor row is Passive PoE');
['802.3af', '802.3at', '802.3bt'].forEach(function (c) {
  ok(sheet.capabilities.indexOf(c) === -1, 'no ' + c + ' token - a 24-56 V passive inlet negotiates no class');
});
ok(sheet.interfaces.every(function (i) { return !i.poeOut; }),
  'no socket sources power: the sheet prints no PoE-out row');
ok(!sheet.poe || sheet.poe.budgetW === undefined, 'and claims no PSE budget');

console.log('');
console.log('The imported guesses are gone from the description:');
ok(String(sheet.description).indexOf('12.9 W') !== -1, 'it states 12.9 W');
ok(String(sheet.description).indexOf('9.2') === -1, 'it no longer claims 9.2 W (' + sheet.description + ')');
ok(String(sheet.description).indexOf('500 Mbps') === -1, 'it no longer claims 500 Mbps of PTMP throughput');
ok(String(sheet.description).indexOf('700 Mbps') !== -1, 'it states the printed 700 Mbps IP');
ok(/no 802\.3 class|will not power/i.test(String(sheet.description)),
  'and says a standard PoE switch will not power it');

console.log('');
console.log('The notes quote the rows they declare:');
[ '"Max Power Consumption 12.9 W"',
  '"System Power Method Passive PoE (24-56VDC)"',
  '"PoE Power Supply Passive PoE compliant, 48-56 V Power over Ethernet supply (included)"',
  '"Max Throughput PTP/PTMP: 700 Mbps IP (866 Mbps PHY)"',
  '"Gigabit Ethernet 10/100/1000-BASE-T"' ].forEach(function (q) {
  ok(String(sheet.notes).indexOf(q) !== -1, 'notes quote ' + q);
});
ok(/\.pdf$/i.test(String(sheet.sourceUrl)), 'sourceUrl is a vendor document (' + sheet.sourceUrl + ')');
ok(String(sheet.sourceUrl).indexOf('mimosa.co') !== -1, 'on mimosa.co');

console.log('');
console.log('The engine derives one drawing port at 12.9 W and a 5 GHz-only radio:');
const dev = new Topology().addDevice(sheet);
const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
  .filter(function (h) { return h && (h.cage === 'rj45' || h.cage === 'combo'); });
ok(hw.length === 1 && hw[0].poeIn === 12.9, 'one drawing copper port at 12.9 W (' +
  hw.map(function (h) { return h.poeIn; }).join(',') + ')');
ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
  'no port carries the inferred 12.95 W 802.3af figure any more');
const rf = dev.interfaces.get('radio0');
ok(!!rf && rf.hardware.media.join(',') === 'wireless-5',
  'the radio carries 5 GHz alone, not the 2.4 GHz band an 802.11ac rate infers (' +
    (rf ? rf.hardware.media.join(',') : 'no radio') + ')');
ok((sheet.interfaces[1] || {}).bands !== undefined && sheet.interfaces[1].bands.join(',') === '5',
  'because the sheet states bands: ["5"] - both printed frequency rows say 4900-6400 MHz');

console.log('');
console.log('A 48 V 24 W passive injector hands the radio 12.9 W of its 24 W:');
const inj = catalog.filter(function (s) { return s.vendor === 'ubiquiti' && s.model === 'POE-48-24W'; })[0];
ok(!!inj, 'the Ubiquiti POE-48-24W 48 V/24 W passive injector is in the catalogue');
if (inj) {
  const t = new Topology();
  t.addDevice(inj, 'inj1');
  t.addDevice(sheet, 'c1');
  t.connect('c1', 'eth0', 'inj1', 'poe');
  const sim = new Simulator(t);
  sim.computePoe();
  const src = sim.poe.filter(function (p) { return p.dev === 'inj1'; })[0];
  ok(!!src && src.used === 12.9, 'the injector spends 12.9 W on the cable (' + (src && src.used) + ' W)');
  ok(src && src.budget === 24, 'of its own 24 W ceiling (' + (src && src.budget) + ' W)');
  ok(src && src.ports.length === 1 && src.ports[0].powered && src.ports[0].draw === 12.9,
    'one powered port at 12.9 W (' +
      (src ? src.ports.map(function (p) { return p.draw; }).join(',') : '') + ')');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
