'use strict';
// The ePMP Force 300 series is four subscriber modules on one data sheet, and every one of them
// was billed an 802.3af guess rather than a Cambium figure.
//
// Cambium data sheet "ePMP Force 300 Series" (PDF text layer, read 2026-12-08, HTTP 200,
// 1,956,082 B), https://www.cambiumnetworks.com/wp-content/uploads/Cambium_Networks_data_sheet_ePMP_Force_300_Series.pdf
//   Available Models    Force 300-16, Force 300-19R, Force 300-25, Force 300 CSM
//   Ethernet Interfaced "10/100/1000 BaseT, compatible with Cambium PoE & standard PoE pinouts"
//   Frequency Range     "Wide band operation 4910-6080 MHz"
//   Power Consumption   "12W (Up to 15W in extreme cold temperatures when heater is activated)"
//   Input Voltage       "30V passive PoE (14-30V DC input)"
//   Antenna             "-16 Panel 16 dBi"; "-19R Panel 19 dBi"; "-25 Dish 25 dBi"; "CSM: Connectorized, N/A"
//
// What stood here before: only the Force 300-25 existed, filed under category "ptp", its copper
// socket silent. isPoePd() answers yes for anything filed as a ptp radio, so derivePortHardware()
// billed it 12.95 W - 802.3af Type 1's allotment at the powered device, not a printed maximum -
// while the sheet's consumption row says 12 W and 15 W with the heater, and its supply row names
// 30 V passive PoE with a 14-30 V window that no 44-57 V af/at PSE fits. Its radio port carried a
// 867 Mbps rate and no band, which infers a generation and hands the radio both bands on a
// 4910-6080 MHz-only part.
//
// The four now reserve 15 W - the heater's reachable top, the same call this catalogue makes on
// the ePMP 3000L and MP 3000 MicroPOP, whose sheets carry the identical consumption row - and
// declare poe-pd + passive-poe with no IEEE token, and bands: ["5"].
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');
const { derivePortHardware } = require('../engine/media');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function sheetOf(model) {
  return catalog.filter(function (s) { return s.model === model; })[0];
}
function ifaceOf(s, name) {
  return (s.interfaces || []).filter(function (i) { return i.name === name; })[0];
}
function hwOf(s) {
  return [...new Topology().addDevice(s).interfaces.values()]
    .map(function (i) { return i.hardware; }).filter(Boolean);
}
function bill(pseModel, psePort, pdModel) {
  const pse = sheetOf(pseModel), pd = sheetOf(pdModel);
  if (!pse || !pd) return null;
  const t = new Topology();
  t.addDevice(pse, 'sw1');
  t.addDevice(pd, 'sm1');
  t.connect('sm1', 'eth0', 'sw1', psePort);
  const sim = new Simulator(t);
  sim.computePoe();
  const entry = sim.poe[0];
  return { entry: entry, port: entry && entry.ports[0] };
}

const MODELS = ['Force 300-16', 'Force 300-19R', 'Force 300-25', 'Force 300 CSM'];
const SHEETS = MODELS.map(sheetOf);

console.log('The four models the data sheet names are all in the catalogue');
MODELS.forEach(function (m, i) { ok(!!SHEETS[i], m + ' loads from devices/cambium/'); });
SHEETS.forEach(function (s) {
  ok(!!s && s.vendor === 'cambium' && s.category === 'ptp', 'cambium / ptp: ' + (s && s.model));
});
if (SHEETS.some(function (s) { return !s; })) {
  console.log(''); console.log(passed + ' passed, ' + failed + ' failed'); process.exit(1);
}

console.log('');
console.log('Port census: one copper socket, one 5 GHz radio, no cage on any member');
SHEETS.forEach(function (s) {
  ok((s.interfaces || []).length === 2, s.model + ': two interfaces - eth0 and radio0 (' + (s.interfaces || []).length + ')');
  ok(!ifaceOf(s, 'sfp1'), s.model + ': no SFP cage - the sheet prints one Ethernet row and no fibre port');
  const eth = ifaceOf(s, 'eth0');
  ok(eth && eth.type === 'ethernet' && (eth.connector || 'rj45') === 'rj45',
    s.model + ': eth0 is an RJ45 copper socket (' + (eth && eth.connector) + ')');
  ok(eth && eth.speed === '1G', s.model + ': a 1G socket ("10/100/1000 BaseT") (' + (eth && eth.speed) + ')');
  ok(eth && JSON.stringify(eth.speedCaps) === '[10,100,1000]',
    s.model + ': and it states all three copper rates (' + (eth && JSON.stringify(eth.speedCaps)) + ')');
});

console.log('');
console.log('The band: 5 GHz only, on every member');
SHEETS.forEach(function (s) {
  const r = ifaceOf(s, 'radio0');
  ok(r && Array.isArray(r.bands) && r.bands.length === 1 && r.bands[0] === '5',
    s.model + ': radio0 declares bands ["5"], the 4910-6080 MHz row (' + (r && JSON.stringify(r.bands)) + ')');
  const hw = derivePortHardware(r);
  ok(hw.media.indexOf('wireless-5') !== -1, s.model + ': the engine derives a 5 GHz radio (' + hw.media.join(',') + ')');
  ok(hw.media.indexOf('wireless-2.4') === -1,
    s.model + ': and not a 2.4 GHz half - an 866 Mbps rate alone infers both bands');
});

console.log('');
console.log('The inlet: 15 W reserved, not 12.95 W and not the 12 W steady figure');
SHEETS.forEach(function (s) {
  const eth = ifaceOf(s, 'eth0');
  ok(eth.poeIn === 15, s.model + ': eth0 reserves 15 W ("12W (Up to 15W ... heater is activated)") (' + eth.poeIn + ')');
  ok(eth.poeIn !== 12.95, s.model + ': not the 802.3af Type 1 allotment the engine guessed');
  ok(eth.poeIn !== 12, s.model + ': not the 12 W steady figure either - the heater is a reachable draw');
  ok(!eth.poeOut, s.model + ': no poeOut - the series takes power from one cable and ships with the injector');
});

console.log('');
console.log('Capabilities: a passive PD, with no IEEE class token');
SHEETS.forEach(function (s) {
  const caps = s.capabilities || [];
  ok(caps.indexOf('poe-pd') !== -1, s.model + ': claims poe-pd');
  ok(caps.indexOf('passive-poe') !== -1, s.model + ': claims passive-poe ("30V passive PoE (14-30V DC input)")');
  ok(caps.indexOf('802.3af') === -1 && caps.indexOf('802.3at') === -1,
    s.model + ': claims no 802.3 class - a 44-57 V af/at PSE is outside the printed 14-30 V window');
  ok(caps.indexOf('wireless') !== -1, s.model + ': claims wireless');
});

console.log('');
console.log('What the engine derives: one drawing port, 15 W, nothing left silent');
SHEETS.forEach(function (s) {
  const hw = hwOf(s);
  const drawing = hw.filter(function (h) { return typeof h.poeIn === 'number' && h.poeIn > 0; });
  ok(drawing.length === 1, s.model + ': exactly one drawing port (' + drawing.length + ')');
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    s.model + ': nothing fell back to the 12.95 W af guess');
  const total = hw.reduce(function (a, h) { return a + (typeof h.poeIn === 'number' ? h.poeIn : 0); }, 0);
  ok(total === 15, s.model + ': the whole radio asks for 15 W (' + total + ')');
});
const familyTotal = SHEETS.reduce(function (a, s) {
  return a + hwOf(s).reduce(function (b, h) { return b + (typeof h.poeIn === 'number' ? h.poeIn : 0); }, 0);
}, 0);
ok(familyTotal === 60, 'the four SMs ask 60 W together, not four 12.95 W class guesses (51.8) (' + familyTotal + ')');

console.log('');
console.log('Billed by an 802.3at Class 4 PSE (Aruba Instant On 1830 8G 4p Class4 PoE 65W):');
SHEETS.forEach(function (s) {
  const r = bill('Instant On 1830 8G 4p Class4 PoE 65W (JL811A)', '1', s.model);
  ok(!!r && !!r.port, s.model + ': the at reference PSE is in the catalogue');
  if (r && r.port) {
    ok(r.port.draw === 15, s.model + ': the port bills 15 W (' + r.port.draw + ')');
    ok(r.port.powered === true, s.model + ': the port reports powered');
    ok(r.entry.used === 15, s.model + ': the 65 W budget is charged 15 (' + r.entry.used + ')');
  }
});

console.log('');
console.log('Billed by an 802.3af 15.4 W port (UniFi UDR eth0): the known unmodelled gap');
const af = bill('UDR', 'eth0', 'Force 300-25');
ok(!!af && !!af.port, 'the 15.4 W reference port is in the catalogue');
if (af && af.port) {
  ok(af.port.draw === 15, 'the 15 W inlet fits inside the 15.4 W port and bills 15 (' + af.port.draw + ')');
  ok(af.port.powered === true,
    'and the model says powered, though a 48 V af port is outside this radio 14-30 V supply - the engine has no voltage check');
}

console.log('');
console.log('The evidence stays attached to the four sheets:');
const SRC = 'https://www.cambiumnetworks.com/wp-content/uploads/Cambium_Networks_data_sheet_ePMP_Force_300_Series.pdf';
SHEETS.forEach(function (s) {
  ok(s.sourceUrl === SRC, s.model + ': sourceUrl is the Cambium Force 300 series data sheet');
  ok(String(s.notes).indexOf('12W (Up to 15W in extreme cold') !== -1,
    s.model + ': the notes quote the consumption row');
  ok(String(s.notes).indexOf('30V passive PoE (14-30V DC input)') !== -1,
    s.model + ': the notes quote the input voltage row');
  ok(String(s.notes).indexOf('10/100/1000 BaseT') !== -1, s.model + ': the notes quote the Ethernet row');
  ok(String(s.notes).indexOf('4910-6080 MHz') !== -1, s.model + ': the notes quote the frequency row');
});
ok(String(sheetOf('Force 300-25').notes).indexOf('12.95') !== -1,
  'the Force 300-25 notes record the allotment that stood in for the printed figure');
ok(String(sheetOf('Force 300 CSM').notes).indexOf('RP-SMA') !== -1,
  'the CSM notes explain why its radio has no integrated antenna');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
