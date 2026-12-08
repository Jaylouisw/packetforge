'use strict';
// The PTP 550 ODU draws 30 W, and Cambium prints it.
//
// Data sheet, rev 05082024 (read 2026-12-08):
//   "Power Consumption   30W maximum (22W typical)"
//   "Power Supply        AC power injector: 32 to 104 F (0 to +40 C); 30 W , 56V"
//   "Flexible I/O        1 Gigabit port: Data + PoE power input
//                        1 SFP port (single-mode fiber, multi-mode fiber, and copper
//                        Gigabit Ethernet options available)"
// User guide, PTP 550/550E System Release 4.5:
//   Table 7 "Main Ethernet  RJ45  POE input  802.3at Power over Ethernet (POE).
//            Management and/or data."
//   "The Main PSU port ... accepts power from the AC Power Injector to the ODU (802.3at)."
//   "The SFP port is a small format pluggable receptacle accepting copper or optical
//    plug-in modules."
//   Table 11 "DC output voltage to the ODU  55V +/- 5%"
//
// The pitch: eth0 spelled 25.5 W, which is 802.3at Type 2's allotment at the powered device,
// not a Cambium figure. The ODU's printed maximum is 30 W - 4.5 W more than the class the port
// is labelled with guarantees - so the model under-billed the radio by exactly the margin a lab
// would notice, and an 802.3at port booked at 25.5 W reports it powered while 4.5 W short.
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

const s = sheetOf('PTP 550');

console.log('Cambium PTP 550: one inlet at the printed 30 W, one cage that carries no power');
ok(!!s, 'the sheet is in the catalogue');
ok(!!s && s.vendor === 'cambium' && s.category === 'ptp', 'vendor cambium, category ptp');
if (!s) { console.log(''); console.log(passed + ' passed, ' + failed + ' failed'); process.exit(1); }

const ifaces = s.interfaces || [];
const names = ifaces.map(function (i) { return i.name; });

console.log('');
console.log('Port census (data sheet: 1 Gigabit port data + PoE in, 1 SFP port):');
const copper = ifaces.filter(function (i) { return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45'; });
const cages = ifaces.filter(function (i) { return i.connector === 'sfp' || i.connector === 'sfp+'; });
ok(copper.length === 1, 'one copper socket (' + copper.map(function (i) { return i.name; }).join(',') + ')');
ok(cages.length === 1, 'one SFP cage (' + cages.map(function (i) { return i.name; }).join(',') + ')');
ok(names.length === 3, 'three interfaces in all - the two ports and the radio (' + names.join(',') + ')');
ok(copper[0].speed === '1G' && cages[0].speed === '1G', 'both at 1G, as the sheet prints');

console.log('');
console.log('The inlet: 30 W, the printed maximum - not the 25.5 W class-4 allotment:');
const eth0 = ifaces.filter(function (i) { return i.name === 'eth0'; })[0];
ok(!!eth0 && eth0.poeIn === 30, 'eth0 draws 30 W ("Power Consumption 30W maximum") (' + (eth0 && String(eth0.poeIn)) + ')');
ok(!!eth0 && eth0.poeIn !== 25.5, 'eth0 no longer says 25.5 W, the 802.3at Type 2 figure at the PD');
ok(!!eth0 && eth0.poeIn !== 22, 'and not the 22 W typical either - a budget is built on the maximum');
const inlets = ifaces.filter(function (i) { return typeof i.poeIn === 'number'; });
ok(inlets.length === 1, 'exactly one socket declares a draw (' + inlets.map(function (i) { return i.name; }).join(',') + ')');
ok(cages[0].poeIn === undefined,
  'the SFP cage carries no poeIn - only the Main PSU port accepts power from the injector');

console.log('');
console.log('What the engine derives:');
const dev = new Topology().addDevice(s);
const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; }).filter(Boolean);
const drawing = hw.filter(function (h) { return h.poeIn; });
ok(drawing.length === 1 && drawing[0].poeIn === 30,
  'one drawing port at 30 W (' + drawing.map(function (h) { return h.poeIn; }).join(',') + ')');
ok(hw.filter(function (h) { return h.poeIn === 25.5; }).length === 0,
  'nothing is billed at the 25.5 W allotment any more');
ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
  'and nothing fell back to the 12.95 W 802.3af guess (the cage is not a copper PD)');
const total = hw.reduce(function (a, h) { return a + (h.poeIn || 0); }, 0);
ok(total === 30, 'the ODU asks for 30 W in all (' + total + ')');

function bill(pseModel, portName) {
  const pse = sheetOf(pseModel);
  if (!pse) return null;
  const t = new Topology();
  t.addDevice(pse, 'sw1');
  t.addDevice(s, 'r1');
  t.connect('r1', 'eth0', 'sw1', portName);
  const sim = new Simulator(t);
  sim.computePoe();
  const entry = sim.poe[0];
  return { entry: entry, port: entry && entry.ports[0] };
}

console.log('');
console.log('Billed by an 802.3at 30 W PSE (Aruba Instant On 1830 8G 4p Class4 PoE 65W, JL811A):');
const at = bill('Instant On 1830 8G 4p Class4 PoE 65W (JL811A)', '1');
ok(!!at && !!at.port, 'the 802.3at reference PSE is in the catalogue');
if (at && at.port) {
  ok(at.port.draw === 30, 'the port bills the full 30 W the radio prints (' + at.port.draw + ')');
  ok(at.port.requested === undefined, 'no shortfall is recorded: the 30 W port meets the 30 W request');
  ok(at.port.powered === true, 'the port reports powered');
  ok(at.entry.used === 30, 'the 65 W budget is charged 30 W (' + at.entry.used + ')');
  ok(at.entry.used < 65, 'which fits the enclosure with 35 W left (' + (65 - at.entry.used) + ' W)');
}

console.log('');
console.log('Billed by an 802.3bt 60 W PSE (a PoE++ port is more than the radio needs):');
const bt = bill('AT-x530-18GHXm', 'port1.0.1');
ok(!!bt && !!bt.port, 'the 60 W PoE++ switch is in the catalogue');
if (bt && bt.port) {
  ok(bt.port.draw === 30, 'the port spends 30 W, not its 60 W ceiling (' + bt.port.draw + ')');
  ok(bt.entry.used === 30, 'the budget is charged 30 W (' + bt.entry.used + ')');
  ok(bt.port.powered === true, 'and the port is powered');
}

console.log('');
console.log('The socket that cannot carry it: a port declared at 25.5 W');
const short = bill('NV4108E-HS', 'PoE 1');
ok(!!short && !!short.port, 'the 25.5 W PSE sockets are in the catalogue (Amcrest NV4108E-HS)');
if (short && short.port) {
  ok(short.port.draw === 25.5, 'the port hands over its 25.5 W (' + short.port.draw + ')');
  ok(short.port.requested === 30, 'while the radio asks for 30 (' + short.port.requested + ')');
  ok(short.port.powered === true, 'and the model still says powered - the 4.5 W gap is not refused');
  ok(short.entry.used === 25.5, 'the budget is charged 25.5 W (' + short.entry.used + ')');
}

console.log('');
console.log('The evidence stays attached to the sheet:');
ok(s.sourceUrl === 'https://brandcentral.cambiumnetworks.com/m/39ef3ab6dea49ee1/original/PTP_550_Spec_sheet.pdf',
  'sourceUrl is the Cambium data sheet');
ok(String(s.notes).indexOf('30W maximum (22W typical)') !== -1,
  'notes quote the consumption row');
ok(String(s.notes).indexOf('30 W , 56V') !== -1, 'notes quote the injector rating');
ok(String(s.notes).indexOf('802.3at Power over Ethernet') !== -1,
  'notes quote the user guide port label');
ok(String(s.notes).indexOf('55V +/- 5%') !== -1, 'notes quote the injector output voltage');
ok(String(s.notes).indexOf('PTP550_550E-User-Guide.pdf') !== -1, 'notes carry the user guide URL');
ok(String(s.notes).indexOf('25.5') !== -1, 'notes record the allotment that stood in for the figure');
ok(String(s.description).indexOf('30 W maximum') !== -1,
  'the description carries the printed maximum, not the class');
ok(String(s.description).indexOf('802.3at') === -1,
  'and the description does not repeat the label as if it were a wattage');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
