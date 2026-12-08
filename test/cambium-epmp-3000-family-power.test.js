'use strict';
// The ePMP 3000 series is three boxes on one data sheet with three different sockets, and
// no family-wide wattage is right for more than one of them.
//
// Cambium data sheet "ePMP 3000 Series" (PDF text layer, read 2026-12-08, HTTP 200):
//   Ethernet Interfaced   3000:  "100/1000 BaseT, rate auto negotiated, 802.3at compliant &
//                                 Aux SFP port"
//                         3000L: "100/1000 BaseT, rate auto-negotiated"
//                         MicroPOP: "100/1000 BaseT, rate auto-negotiated"
//   Supported Powering    3000:  "56 V PoE (included), standard 802.3at PoE Supply, or CMM5
//                                 with 56 V and 5 pin to 7 pin cross over cable adapter"
//                         3000L: "29 V Cambium PoE (included)"
//                         MicroPOP: "802.3af or 802.3at Powered Device; 56 VDC Passive PoE
//                                 Injector (included)"
//   Power Consumption     3000:  "25W Maximum**"
//                         3000L: "12W (Up to 15W in extreme cold temperatures when heater is
//                                 activated.)"
//                         MicroPOP: "13W (Up to 15W in extreme cold temperatures when heater
//                                 is activated.)"
//   Input Voltage         3000:  "44V to 59V"
//                         3000L: "30 V Nominal (14 V to 30 V Range)"
//                         MicroPOP: "56 V Nominal (input range 41 V to 59 V)"
//
// The pitch: the 3000 spelled 25.5 W, 802.3at Type 2's allotment at the powered device, while
// its own description already said 25 W; the 3000L and the MicroPOP did not exist in the
// catalogue at all. All three are `ptp`, so isPoePd() answers yes for every one of them and a
// silent inlet is billed 12.95 W - the 802.3af Class 3 allotment - which is neither Cambium's
// figure nor, on the two passive-fed members, a standard they speak.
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
  t.addDevice(pd, 'ap1');
  t.connect('ap1', 'eth0', 'sw1', psePort);
  const sim = new Simulator(t);
  sim.computePoe();
  const entry = sim.poe[0];
  return { entry: entry, port: entry && entry.ports[0] };
}

const s3000 = sheetOf('ePMP 3000');
const s3000l = sheetOf('ePMP 3000L');
const sMicro = sheetOf('MP 3000 MicroPOP');

console.log('The three sheets of the ePMP 3000 series are in the catalogue');
ok(!!s3000 && !!s3000l && !!sMicro, 'ePMP 3000, ePMP 3000L and MP 3000 MicroPOP all load');
[s3000, s3000l, sMicro].forEach(function (s) {
  ok(!!s && s.vendor === 'cambium' && s.category === 'ptp', 'cambium / ptp: ' + (s && s.model));
});
if (!s3000 || !s3000l || !sMicro) { console.log(''); console.log(passed + ' passed, ' + failed + ' failed'); process.exit(1); }

console.log('');
console.log('Port census: one copper socket each, an SFP cage only on the flagship');
ok((s3000.interfaces || []).length === 3, 'the 3000 has three interfaces - eth0, sfp1, radio0');
ok((s3000l.interfaces || []).length === 2, 'the 3000L has two - eth0 and radio0, no cage');
ok((sMicro.interfaces || []).length === 2, 'the MicroPOP has two - eth0 and radio0, no cage');
ok(!!ifaceOf(s3000, 'sfp1'), 'the 3000 keeps its Aux SFP cage');
ok(!ifaceOf(s3000l, 'sfp1') && !ifaceOf(sMicro, 'sfp1'),
  'neither 3000L nor MicroPOP invents a cage - their rows print one copper port');
ok(ifaceOf(s3000, 'sfp1').poeIn === undefined, 'the Aux SFP cage carries no poeIn (data only)');
ok(ifaceOf(s3000, 'eth0').speed === '1G' && ifaceOf(s3000l, 'eth0').speed === '1G',
  'both copper sockets are 1G, as 100/1000 BaseT reads');
ok(ifaceOf(s3000l, 'radio0').speed === '600M', 'the 3000L radio is 600M, the figure its overview prints');
[s3000, s3000l, sMicro].forEach(function (s) {
  const r = ifaceOf(s, 'radio0');
  ok(r && Array.isArray(r.bands) && r.bands.length === 1 && r.bands[0] === '5',
    s.model + ': the radio declares the 5 GHz band its frequency range prints');
});

console.log('');
console.log('The inlets: three sockets, three figures, none of them 12.95 W');
ok(ifaceOf(s3000, 'eth0').poeIn === 25, 'the 3000 draws its printed 25 W ("Power Consumption 25W Maximum") (' + ifaceOf(s3000, 'eth0').poeIn + ')');
ok(ifaceOf(s3000, 'eth0').poeIn !== 25.5, 'and not 25.5 W, the 802.3at Type 2 allotment at the PD');
ok(ifaceOf(s3000l, 'eth0').poeIn === 15, 'the 3000L reserves 15 W, the top of "12W (Up to 15W ... heater is activated)" (' + ifaceOf(s3000l, 'eth0').poeIn + ')');
ok(ifaceOf(s3000l, 'eth0').poeIn !== 12, 'not the 12 W steady figure - the heater is a reachable draw');
ok(ifaceOf(sMicro, 'eth0').poeIn === 15, 'the MicroPOP reserves the same 15 W top of "13W (Up to 15W ... heater is activated)" (' + ifaceOf(sMicro, 'eth0').poeIn + ')');
ok(ifaceOf(sMicro, 'eth0').poeIn !== 13, 'not the 13 W steady figure, for the same reason');

console.log('');
console.log('What the engine derives (no socket left silent):');
[s3000, s3000l, sMicro].forEach(function (s) {
  const hw = hwOf(s);
  const drawing = hw.filter(function (h) { return typeof h.poeIn === 'number'; });
  ok(drawing.length === 1, s.model + ': exactly one drawing port (' + drawing.length + ')');
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    s.model + ': nothing fell back to the 12.95 W 802.3af guess');
});
const familyTotal = [s3000, s3000l, sMicro].reduce(function (a, s) {
  return a + hwOf(s).reduce(function (b, h) { return b + (h.poeIn || 0); }, 0);
}, 0);
ok(familyTotal === 55, 'the family asks for 25 + 15 + 15 = 55 W, not three class-3 guesses (36.85) (' + familyTotal + ')');

console.log('');
console.log('Powering methods: at, passive 29 V, and af/at with a passive injector');
ok(s3000.capabilities.indexOf('802.3at') !== -1 && s3000.capabilities.indexOf('poe-pd') !== -1,
  'the 3000 is an 802.3at PD ("standard 802.3at PoE Supply")');
ok(s3000l.capabilities.indexOf('passive-poe') !== -1, 'the 3000L carries passive-poe ("29 V Cambium PoE")');
ok(s3000l.capabilities.indexOf('802.3at') === -1 && s3000l.capabilities.indexOf('802.3af') === -1,
  'and no IEEE token - a 44-57 V at PSE is outside its 14-30 V input range');
ok(sMicro.capabilities.indexOf('802.3af') !== -1 && sMicro.capabilities.indexOf('802.3at') !== -1,
  'the MicroPOP carries both af and at, the data sheet powering row');
ok(sMicro.capabilities.indexOf('passive-poe') !== -1,
  'and passive-poe, because a 56 V passive injector ships in the box');

console.log('');
console.log('Billed by an 802.3at Class 4 PSE (Aruba Instant On 1830 8G 4p Class4 PoE 65W):');
[['ePMP 3000', 25], ['ePMP 3000L', 15], ['MP 3000 MicroPOP', 15]].forEach(function (row) {
  const r = bill('Instant On 1830 8G 4p Class4 PoE 65W (JL811A)', '1', row[0]);
  ok(!!r && !!r.port, row[0] + ': the at reference PSE is in the catalogue');
  if (r && r.port) {
    ok(r.port.draw === row[1], row[0] + ': the port bills ' + row[1] + ' W (' + r.port.draw + ')');
    ok(r.port.powered === true, row[0] + ': the port reports powered');
    ok(r.entry.used === row[1], row[0] + ': the 65 W budget is charged ' + row[1] + ' (' + r.entry.used + ')');
  }
});

console.log('');
console.log('Billed by an 802.3af 15.4 W port (UniFi UDR eth0):');
const af3000 = bill('UDR', 'eth0', 'ePMP 3000');
ok(!!af3000 && !!af3000.port, 'the 15.4 W reference port is in the catalogue');
if (af3000 && af3000.port) {
  ok(af3000.port.draw === 15.4, 'the 3000 is capped at the 15.4 W port (' + af3000.port.draw + ')');
  ok(af3000.port.requested === 25, 'while its inlet still asks for 25 (' + af3000.port.requested + ')');
}
const af3000l = bill('UDR', 'eth0', 'ePMP 3000L');
if (af3000l && af3000l.port) {
  ok(af3000l.port.draw === 15, 'the 3000L fits a 15.4 W af port at its 15 W (' + af3000l.port.draw + ')');
  ok(af3000l.port.powered === true,
    'and the model says powered: the known gap - a 44-57 V af/at port is not this box 14-30 V supply');
}

console.log('');
console.log('The evidence stays attached to the three sheets:');
const SRC = 'https://www.cambiumnetworks.com/wp-content/uploads/Cambium_Networks_data_sheet_ePMP_3000_Series.pdf';
[s3000, s3000l, sMicro].forEach(function (s) {
  ok(s.sourceUrl === SRC, s.model + ': sourceUrl is the Cambium data sheet');
});
ok(String(s3000.notes).indexOf('Power Consumption 25W Maximum') !== -1, 'the 3000 notes quote its consumption row');
ok(String(s3000l.notes).indexOf('12W (Up to 15W in extreme cold') !== -1, 'the 3000L notes quote its consumption row');
ok(String(sMicro.notes).indexOf('13W (Up to 15W in extreme cold') !== -1, 'the MicroPOP notes quote its consumption row');
ok(String(s3000l.notes).indexOf('29 V Cambium PoE') !== -1, 'the 3000L notes quote its powering method');
ok(String(sMicro.notes).indexOf('802.3af or 802.3at Powered Device') !== -1, 'the MicroPOP notes quote its powering row');
ok(String(s3000.notes).indexOf('Aux SFP port') !== -1, 'the 3000 notes explain the cage in its Ethernet row');
ok(String(s3000.notes).indexOf('25.5') !== -1, 'the 3000 notes record the allotment that stood in for the figure');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
