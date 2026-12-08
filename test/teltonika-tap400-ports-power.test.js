'use strict';
// The Teltonika TAP400 is one 2.5G socket drawing under 11 W, and Teltonika prints all of it.
//
// TAP400 datasheet v1.02, 2026-08-28 (read 2026-12-08), and v1.00, 2026-01-15, which agree row for row:
//   Ethernet              "1 x RJ45 port, 100/1000/2500 Mbps, compliance with IEEE 802.3, IEEE 802.3u,
//                          802.3az standards, supports auto MDI/MDIX crossover"
//   PoE standards         "802.3af PoE Class 3"
//   Power consumption     "Idle: < 7 W / Max: < 11 W"
//   Input voltage range   "44.0 - 57.0 V, surge protection >64.4 VDC 10us max"
//   Wireless mode         "802.11b/g/n/ac/ax (Wi-Fi 6) with data transmission rates up to 2402 Mbps on
//                          5GHz and 576 Mbps on 2.4GHz (Dual Band, MU-MIMO)"
//
// The pitch: this file used to bill the AP at 12.95 W - the 802.3af Class 3 allotment at the powered
// device, not a Teltonika figure - while the sheet prints "< 11 W", and it claimed 802.3at that the
// datasheet does not print. Its 5 GHz radio was 1.2G, an AX1800 product-class guess of the same shape
// the FS AP-N515 carried, where Teltonika prints 2402 Mbps.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function sheetOf(model) {
  return catalog.filter(function (s) { return s.model === model; })[0];
}

const s = sheetOf('TAP400');

console.log('Teltonika TAP400: one 2.5G socket, an af Class 3 inlet, under 11 W');
ok(!!s, 'the sheet is in the catalogue');
ok(!!s && s.vendor === 'teltonika' && s.category === 'wireless', 'vendor teltonika, category wireless');
if (!s) { console.log(''); console.log(passed + ' passed, ' + failed + ' failed'); process.exit(1); }

const ifaces = s.interfaces || [];
const names = ifaces.map(function (i) { return i.name; });
const copper = ifaces.filter(function (i) { return i.type === 'ethernet'; });
const radios = ifaces.filter(function (i) { return i.type === 'wireless'; });

console.log('');
console.log('Port census (Ethernet: 1 x RJ45 100/1000/2500 Mbps; no console socket):');
ok(copper.length === 1, 'one copper socket (' + copper.map(function (i) { return i.name; }).join(',') + ')');
ok(radios.length === 2, 'two radios (' + radios.map(function (i) { return i.name; }).join(',') + ')');
ok(names.length === 3, 'three interfaces in all (' + names.join(',') + ')');
ok(ifaces.filter(function (i) { return i.type === 'console'; }).length === 0,
  'no console line - the wiki puts the only UART on the PCB, for manufacturing purposes');
ok(ifaces.filter(function (i) { return (i.connector === 'usb') || /^usb/.test(i.name); }).length === 0,
  'no USB socket');

const eth0 = ifaces.filter(function (i) { return i.name === 'eth0'; })[0];

console.log('');
console.log('The uplink is multi-rate, and says which three rates:');
ok(!!eth0 && eth0.speed === '2.5G', 'eth0 runs 2.5G (' + (eth0 && eth0.speed) + ')');
ok(!!eth0 && JSON.stringify(eth0.speedCaps) === JSON.stringify([100, 1000, 2500]),
  'and accepts 100M/1G/2.5G under it (' + (eth0 && JSON.stringify(eth0.speedCaps)) + ')');

console.log('');
console.log('The inlet: under 11 W, the printed maximum - not the 12.95 W af allocation:');
ok(!!eth0 && eth0.poeIn === 11, 'eth0 draws 11 W (Idle: < 7 W / Max: < 11 W) (' + (eth0 && String(eth0.poeIn)) + ')');
ok(!!eth0 && eth0.poeIn !== 12.95, 'eth0 no longer says 12.95 W, the 802.3af Class 3 allocation');
const inlets = ifaces.filter(function (i) { return typeof i.poeIn === 'number'; });
ok(inlets.length === 1, 'exactly one socket declares a draw (' + inlets.map(function (i) { return i.name; }).join(',') + ')');
ok(ifaces.filter(function (i) { return i.poeOut !== undefined; }).length === 0,
  'and nothing on the box sources power');

console.log('');
console.log('The standard row is af Class 3, and the file no longer claims more:');
ok(s.capabilities.indexOf('802.3af') !== -1, 'the box declares 802.3af');
ok(s.capabilities.indexOf('802.3at') === -1,
  'and not 802.3at, which Teltonika does not print (only 802.3af PoE Class 3)');
ok(s.capabilities.indexOf('802.3bt') === -1, 'nor 802.3bt');
ok(s.capabilities.indexOf('poe-pd') !== -1, 'it is a powered device');
ok(s.capabilities.indexOf('poe-pse') === -1, 'and not a source, so no copper port is promoted to a PSE');

console.log('');
console.log('Radios (Wireless mode: up to 2402 Mbps on 5GHz and 576 Mbps on 2.4GHz):');
const r0 = radios.filter(function (i) { return (i.bands || []).indexOf('2.4') !== -1; })[0];
const r1 = radios.filter(function (i) { return (i.bands || []).indexOf('5') !== -1; })[0];
ok(!!r0 && r0.speed === '576M', 'the 2.4 GHz radio runs 576M, the printed rounding (' + (r0 && r0.speed) + ')');
ok(!!r1 && r1.speed === '2.4G', 'the 5 GHz radio runs 2402 Mbps, not the old 1.2G guess (' + (r1 && r1.speed) + ')');
ok(radios.every(function (i) { return (i.bands || []).length === 1; }),
  'each radio names its one band, so 5 GHz cannot inherit 6 GHz from its 802.11ax rate');
ok(radios.filter(function (i) { return i.speed === '867M' || i.speed === '1.2G'; }).length === 0,
  'nothing carries the 867 Mbps Wi-Fi 5 template row that both revisions leave in the PDF');

console.log('');
console.log('What the engine derives:');
const dev = new Topology().addDevice(s);
const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; }).filter(Boolean);
const drawing = hw.filter(function (h) { return h.poeIn; });
ok(drawing.length === 1 && drawing[0].poeIn === 11,
  'one drawing port at 11 W (' + drawing.map(function (h) { return h.poeIn; }).join(',') + ')');
ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
  'nothing is billed at the 12.95 W af allocation any more');
const total = hw.reduce(function (a, h) { return a + (h.poeIn || 0); }, 0);
ok(total === 11, 'the AP asks for 11 W in all (' + total + ')');
const copperHw = dev.interfaces.get('eth0').hardware;
ok(copperHw.maxSpeedMbps === 2500, 'the socket tops out at 2500 Mbps (' + copperHw.maxSpeedMbps + ')');
ok(JSON.stringify(copperHw.speedCaps) === JSON.stringify([100, 1000, 2500]),
  'and advertises all three rates (' + JSON.stringify(copperHw.speedCaps) + ')');
ok(copperHw.poeOut === null, 'and sources nothing');

function bill(pseModel, portName) {
  const pse = sheetOf(pseModel);
  if (!pse) return null;
  const t = new Topology();
  t.addDevice(pse, 'sw1');
  t.addDevice(s, 'ap1');
  const link = t.connect('ap1', 'eth0', 'sw1', portName);
  const sim = new Simulator(t);
  sim.computePoe();
  const entry = sim.poe[0];
  return { entry: entry, port: entry && entry.ports[0], link: link };
}

console.log('');
console.log('Billed by an 802.3af PSE, which is what the datasheet asks for (GS110TP, 15.4 W):');
const af = bill('GS110TP', 'port1');
ok(!!af && !!af.port, 'the 802.3af reference PSE is in the catalogue');
if (af && af.port) {
  ok(af.link && af.link.state === 'up', 'the 2.5G socket links up into a gigabit port');
  ok(af.port.draw === 11, 'the port spends the printed 11 W, not the 15.4 W ceiling (' + af.port.draw + ')');
  ok(af.port.requested === undefined, 'no shortfall is recorded');
  ok(af.port.powered === true, 'the port reports powered');
  ok(af.entry.used === 11, 'the budget is charged 11 W (' + af.entry.used + ')');
}

console.log('');
console.log('The evidence stays attached to the sheet:');
ok(s.sourceUrl === 'https://cdn.bueromarkt-ag.de/downloads/produktdatenblaetter/tap400000000.pdf',
  'sourceUrl is the current Teltonika datasheet (v1.02)');
ok(String(s.notes).indexOf('Max: < 11 W') !== -1, 'notes quote the consumption row');
ok(String(s.notes).indexOf('802.3af PoE Class 3') !== -1, 'notes quote the PoE standards row');
ok(String(s.notes).indexOf('1 x RJ45 port, 100/1000/2500 Mbps') !== -1, 'notes quote the Ethernet row verbatim');
ok(String(s.notes).indexOf('2402 Mbps on 5GHz and 576 Mbps on 2.4GHz') !== -1, 'notes quote the radio row');
ok(String(s.notes).indexOf('download.axilogi.com/teltonika/datasheet/TAP400.pdf') !== -1,
  'notes carry the v1.00 revision too');
ok(String(s.notes).indexOf('12.95') !== -1, 'notes record the allocation that stood in for the figure');
ok(String(s.notes).indexOf('802.3at') !== -1, 'notes record the standard the file wrongly claimed');
ok(String(s.notes).indexOf('802.11b/g/n/ac Wave 2') !== -1,
  'notes name the stale Wi-Fi 5 row both revisions print, and say it is not modelled');
ok(String(s.description).indexOf('11 W') !== -1,
  'the description carries the printed maximum, not the class');
ok(String(s.description).indexOf('2.5G') !== -1, 'and the port rate');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
