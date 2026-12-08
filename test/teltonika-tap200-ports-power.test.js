'use strict';
// The Teltonika TAP200 is one gigabit socket drawing under 5.5 W, and Teltonika prints all of it.
//
// TAP200 datasheet v1.23, 2026-05-29 (read 2026-12-08), and v1.0, 2023, which agree row for row:
//   Ethernet              "1 x RJ45 port, 10/100/1000 Mbps, compliance with IEEE 802.3, IEEE 802.3u,
//                          802.3az standards, supports auto MDI/MDIX crossover"
//   PoE standards         "802.3af PoE Class 1"
//   Power consumption     "Idle: < 4 W / Max: < 5.5 W"
//   Input voltage range   "44.0 - 57.0 V"
//   Wireless mode         "802.11b/g/n/ac Wave 2 (Wi-Fi 5) with data transmission rates up to
//                          867 Mbps (Dual Band, MU-MIMO)"
//
// The pitch: this file claimed 802.3af AND 802.3at while naming no inlet wattage at all, so the
// budget audit had nothing to bill and an at-only PSE looked necessary for a Class 1 load.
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

const s = sheetOf('TAP200');

console.log('Teltonika TAP200: one gigabit socket, an af Class 1 inlet, under 5.5 W');
ok(!!s, 'the sheet is in the catalogue');
ok(!!s && s.vendor === 'teltonika' && s.category === 'wireless', 'vendor teltonika, category wireless');
if (!s) { console.log(''); console.log(passed + ' passed, ' + failed + ' failed'); process.exit(1); }

const ifaces = s.interfaces || [];
const names = ifaces.map(function (i) { return i.name; });
const copper = ifaces.filter(function (i) { return i.type === 'ethernet'; });
const radios = ifaces.filter(function (i) { return i.type === 'wireless'; });

console.log('');
console.log('Port census (Ethernet: 1 x RJ45 10/100/1000 Mbps; no console socket):');
ok(copper.length === 1, 'one copper socket (' + copper.map(function (i) { return i.name; }).join(',') + ')');
ok(radios.length === 2, 'two radios (' + radios.map(function (i) { return i.name; }).join(',') + ')');
ok(names.length === 3, 'three interfaces in all (' + names.join(',') + ')');
ok(ifaces.filter(function (i) { return i.type === 'console'; }).length === 0,
  'no console line - the wiki puts the only UART on the PCB, for manufacturing purposes');
ok(ifaces.filter(function (i) { return (i.connector === 'usb') || /^usb/.test(i.name); }).length === 0,
  'no USB socket');

const eth0 = ifaces.filter(function (i) { return i.name === 'eth0'; })[0];

console.log('');
console.log('The uplink is gigabit on a 10/100/1000 socket:');
ok(!!eth0 && eth0.speed === '1G', 'eth0 runs 1G (' + (eth0 && eth0.speed) + ')');
ok(!!eth0 && JSON.stringify(eth0.speedCaps) === JSON.stringify([10, 100, 1000]),
  'and accepts 10M/100M/1G under it (' + (eth0 && JSON.stringify(eth0.speedCaps)) + ')');

console.log('');
console.log('The inlet: under 5.5 W, the printed maximum, on a Class 1 allocation:');
ok(!!eth0 && eth0.poeIn === 5.5, 'eth0 draws 5.5 W (Idle: < 4 W / Max: < 5.5 W) (' + (eth0 && String(eth0.poeIn)) + ')');
ok(!!eth0 && eth0.poeIn !== 12.95, 'eth0 does not say 12.95 W, the af Class 0-3 allocation');
ok(!!eth0 && eth0.poeIn < 6.49, 'and stays under the 6.49 W af Class 1 floor the sheet names (' + (eth0 && String(eth0.poeIn)) + ')');
const inlets = ifaces.filter(function (i) { return typeof i.poeIn === 'number'; });
ok(inlets.length === 1, 'exactly one socket declares a draw (' + inlets.map(function (i) { return i.name; }).join(',') + ')');
ok(ifaces.filter(function (i) { return i.poeOut !== undefined; }).length === 0,
  'and nothing on the box sources power');

console.log('');
console.log('The standard row is af Class 1, and the file no longer claims more:');
ok(s.capabilities.indexOf('802.3af') !== -1, 'the box declares 802.3af');
ok(s.capabilities.indexOf('802.3at') === -1,
  'and not 802.3at, which Teltonika does not print (only 802.3af PoE Class 1)');
ok(s.capabilities.indexOf('802.3bt') === -1, 'nor 802.3bt');
ok(s.capabilities.indexOf('poe-pd') !== -1, 'it is a powered device');
ok(s.capabilities.indexOf('poe-pse') === -1, 'and not a source, so no copper port is promoted to a PSE');

console.log('');
console.log('Radios (Wireless mode: up to 867 Mbps, dual band, MU-MIMO):');
const r0 = radios.filter(function (i) { return (i.bands || []).indexOf('2.4') !== -1; })[0];
const r1 = radios.filter(function (i) { return (i.bands || []).indexOf('5') !== -1; })[0];
ok(!!r0, 'one radio is the 2.4 GHz one (' + (r0 && r0.speed) + ')');
ok(!!r0 && r0.speed === '300M', 'and runs the 2x2 802.11n rate, 300M (' + (r0 && r0.speed) + ')');
ok(!!r1, 'one radio is the 5 GHz one (' + (r1 && r1.speed) + ')');
ok(!!r1 && r1.speed === '867M', 'and runs the printed 867 Mbps (' + (r1 && r1.speed) + ')');
ok(radios.every(function (i) { return (i.bands || []).length === 1; }),
  'each radio names its one band, so the 5 GHz radio cannot inherit 6 GHz from its 802.11ac rate');
ok(radios.filter(function (i) { return i.speed === '1.2G' || i.speed === '2.4G'; }).length === 0,
  'neither radio was promoted past what the sheet prints');

console.log('');
console.log('What the engine derives:');
const dev = new Topology().addDevice(s);
const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; }).filter(Boolean);
const drawing = hw.filter(function (h) { return h.poeIn; });
ok(drawing.length === 1 && drawing[0].poeIn === 5.5,
  'one drawing port at 5.5 W (' + drawing.map(function (h) { return h.poeIn; }).join(',') + ')');
const total = hw.reduce(function (a, h) { return a + (h.poeIn || 0); }, 0);
ok(total === 5.5, 'the AP asks for 5.5 W in all (' + total + ')');
const copperHw = dev.interfaces.get('eth0').hardware;
ok(copperHw.maxSpeedMbps === 1000, 'the socket tops out at 1000 Mbps (' + copperHw.maxSpeedMbps + ')');
ok(JSON.stringify(copperHw.speedCaps) === JSON.stringify([10, 100, 1000]),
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
  ok(af.link && af.link.state === 'up', 'the gigabit socket links up');
  ok(af.port.draw === 5.5, 'the port spends the printed 5.5 W, not the 15.4 W ceiling (' + af.port.draw + ')');
  ok(af.port.requested === undefined, 'no shortfall is recorded');
  ok(af.port.powered === true, 'the port reports powered');
  ok(af.entry.used === 5.5, 'the budget is charged 5.5 W (' + af.entry.used + ')');
}

console.log('');
console.log('The evidence stays attached to the sheet:');
ok(s.sourceUrl === 'https://www.farnell.com/datasheets/4785191.pdf',
  'sourceUrl is the current Teltonika datasheet (v1.23)');
ok(String(s.notes).indexOf('Max: < 5.5 W') !== -1, 'notes quote the consumption row');
ok(String(s.notes).indexOf('802.3af PoE Class 1') !== -1, 'notes quote the PoE standards row');
ok(String(s.notes).indexOf('1 x RJ45 port, 10/100/1000 Mbps') !== -1, 'notes quote the Ethernet row verbatim');
ok(String(s.notes).indexOf('up to 867 Mbps (Dual Band, MU-MIMO)') !== -1, 'notes quote the radio row');
ok(String(s.notes).indexOf('mouser.com/pdfDocs/tap200-datasheet-2023-v10.pdf') !== -1,
  'notes carry the v1.0 revision too');
ok(String(s.notes).indexOf('802.3at') !== -1, 'notes record the standard the file wrongly claimed');
ok(String(s.notes).indexOf('300 Mbps') !== -1, 'notes name the one inferred number and where it comes from');
ok(String(s.notes).indexOf('64.4') === -1, 'no TAP400 row was copied in');
ok(String(s.description).indexOf('5.5 W') !== -1, 'the description carries the printed maximum, not the class');
ok(String(s.description).indexOf('1000') !== -1, 'and the port rate');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
