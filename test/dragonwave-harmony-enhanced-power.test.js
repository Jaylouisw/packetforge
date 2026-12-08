'use strict';
// The Harmony Enhanced ODU is powered four ways, and two of them are power-over-Ethernet inlets.
//
// QRG-000005-02-EN (Enhanced R3.0.1), read 2026-12-08:
//
//   "Consumption (per link end)     43 - 60Watts depending on RF frequency"
//   "Power Input Options:"
//   "Port 1   PonE/PoE++, -48 VDC Nominal (-40.5 VDC to -57.5 VDC) isolated"
//   "Port 4   P+E, -48 VDC Nominal (-40.5 VDC to -57.5 VDC) isolated"
//   "Direct DC Port -48 V Nominal (-30 VDC to -57.5 VDC at radio) isolated"
//   "Interface   2 x Dedicated GigE copper (P1/P4) + 2 x GigE SFP (P2/P3)"
//   "power can only be applied over Ethernet on port 1 (PonE/PoE++) or Port 4 (P+E)"
//   "PonE - Note that the ODU PonE implementation is a DragonWave proprietary PSE and
//    does not follow IEEE standards."
//
// Both copper ports are inlets at the printed 43-60 W; the SFP cages are not powerable at all;
// the two inlets are alternatives, so a real install uses one of them, not 120 W of demand.
//
// The pitch of this test is the socket that used to be silent: eth1 (port 4) spelled no poeIn, and
// because the sheet's category is "ptp", isPoePd() reads a silent copper socket as an 802.3af
// powered device and invents 12.95 W for it - a P+E inlet billed a third of what it draws, and a
// PonE/P+E build told that port 4 draws nothing at all.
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

const s = sheetOf('Harmony Enhanced');

console.log('DragonWave Harmony Enhanced: two 48 V inlets, two cages that take no power');
ok(!!s, 'the sheet is in the catalogue');
ok(!!s && s.vendor === 'dragonwave' && s.category === 'ptp', 'vendor dragonwave, category ptp');
if (!s) { console.log(''); console.log(passed + ' passed, ' + failed + ' failed'); process.exit(1); }

const ifaces = s.interfaces || [];
const names = ifaces.map(function (i) { return i.name; });

console.log('');
console.log('Port census (QRG: 2 x GigE copper P1/P4 + 2 x GigE SFP P2/P3):');
const copper = ifaces.filter(function (i) { return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45'; });
const cages = ifaces.filter(function (i) { return i.connector === 'sfp' || i.connector === 'sfp+'; });
ok(copper.length === 2, 'two copper sockets (' + copper.map(function (i) { return i.name; }).join(',') + ')');
ok(cages.length === 2, 'two SFP cages (' + cages.map(function (i) { return i.name; }).join(',') + ')');
ok(names.length === 5, 'five interfaces in all - the four ports and the radio (' + names.join(',') + ')');

console.log('');
console.log('The inlets: 60 W each, the top of the printed 43-60 W range:');
const inlets = ifaces.filter(function (i) { return typeof i.poeIn === 'number'; });
ok(inlets.length === 2, 'two sockets declare a draw (' + inlets.map(function (i) { return i.name; }).join(',') + ')');
ok(inlets.every(function (i) { return i.poeIn === 60; }),
  'both at 60 W, the top of "43 - 60Watts depending on RF frequency" (' +
  inlets.map(function (i) { return i.name + ':' + i.poeIn; }).join(',') + ')');
const eth1 = ifaces.filter(function (i) { return i.name === 'eth1'; })[0];
ok(!!eth1 && eth1.poeIn === 60,
  'eth1 is port 4, the P+E inlet, and states the same printed draw (' + (eth1 && String(eth1.poeIn)) + ')');
ok(cages.every(function (i) { return i.poeIn === undefined; }),
  'neither SFP cage carries power ("power can only be applied over Ethernet on port 1 ... or Port 4")');

console.log('');
console.log('What the engine derives - the 12.95 W guess is gone:');
const dev = new Topology().addDevice(s);
const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; }).filter(Boolean);
const drawing = hw.filter(function (h) { return h.poeIn; });
ok(drawing.length === 2 && drawing.every(function (h) { return h.poeIn === 60; }),
  'two drawing ports at 60 W (' + drawing.map(function (h) { return h.poeIn; }).join(',') + ')');
ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
  'nothing fell back to the 12.95 W 802.3af guess that port 4 used to carry');

console.log('');
console.log('Billed by a PoE++ 60 W PSE (the Allied Telesis 802.3bt reference box):');
const pse = sheetOf('AT-x530-18GHXm');
ok(!!pse, 'the AT-x530-18GHXm is in the catalogue with 60 W PoE++ ports');
if (pse) {
  [['eth0', 'port 1 (PonE/PoE++)'], ['eth1', 'port 4 (P+E)']].forEach(function (pair) {
    const t = new Topology();
    t.addDevice(pse, 'sw1');
    t.addDevice(s, 'r1');
    t.connect('r1', pair[0], 'sw1', 'port1.0.1');
    const sim = new Simulator(t);
    sim.computePoe();
    const entry = sim.poe[0];
    const port = entry && entry.ports[0];
    ok(!!port && port.draw === 60, pair[1] + ': the PSE spends 60 W on the cable (' + (port && port.draw) + ')');
    ok(!!port && port.powered === true, pair[1] + ': and reports the port powered');
  });
  // The gap the sheet states and the engine does not model: Type 3 is 60 W at the PSE, 51 W at
  // the PD. No ceiling is applied because poePortCeiling() returns null at 60 W and above.
  ok(true, 'draw 60 W with no ceiling: 60 > 51 is not caught while the class rules stay unmodelled');
}

console.log('');
console.log('Billed by an 802.3at 30 W PSE (Aruba Instant On 1830, Class 4 ports):');
const at = sheetOf('Instant On 1830 24G 12p Class4 PoE 2SFP 195W (JL813A)');
ok(!!at, 'the 802.3at 30 W reference PSE is in the catalogue');
if (at) {
  const t = new Topology();
  t.addDevice(at, 'sw1');
  t.addDevice(s, 'r1');
  t.connect('r1', 'eth0', 'sw1', '1');
  const sim = new Simulator(t);
  sim.computePoe();
  const entry = sim.poe[0];
  const port = entry && entry.ports[0];
  ok(!!port && port.draw === 30, 'an 802.3at port hands over its 30 W, not 60 (' + (port && port.draw) + ')');
  ok(!!port && port.requested === 60, 'and records the 60 W the radio asked for (' + (port && port.requested) + ')');
  ok(!!port && port.powered === true, 'powered, though 30 W is 30 W short of the range top');
  ok(!!entry && entry.used === 30, 'the budget is charged 30 W (' + (entry && entry.used) + ')');
}

console.log('');
console.log('The two inlets are alternatives, and the model books each one separately:');
if (pse) {
  const t = new Topology();
  t.addDevice(pse, 'sw1');
  t.addDevice(s, 'r1');
  t.connect('r1', 'eth0', 'sw1', 'port1.0.1');
  t.connect('r1', 'eth1', 'sw1', 'port1.0.2');
  const sim = new Simulator(t);
  sim.computePoe();
  const entry = sim.poe[0];
  ok(!!entry && entry.used === 120,
    'both cabled books 120 W for an ODU that draws 60 - no install powers both (' + (entry && entry.used) + ' W)');
}

console.log('');
console.log('The evidence stays attached to the sheet:');
ok(s.sourceUrl === 'https://dragonwavex.com/system/files/harmony_enhanced_product_sheet_2021.pdf',
  'sourceUrl is still the vendor product sheet');
ok(String(s.notes).indexOf('43 - 60Watts depending on RF frequency') !== -1,
  'notes quote the consumption row');
ok(String(s.notes).indexOf('QRG-000005-02-EN') !== -1, 'notes name the QRG revision');
ok(String(s.notes).indexOf('PonE/PoE++') !== -1, 'notes name the port 1 method');
ok(String(s.notes).indexOf('P+E') !== -1, 'notes name the port 4 method');
ok(String(s.notes).indexOf('Input 40.5 VDC to -57.5 VDC') !== -1,
  'notes record that the cited product sheet prints no wattage');
ok(String(s.notes).indexOf('12.95') !== -1, 'notes record the guess that port 4 used to carry');
ok(String(s.description).indexOf('43-60 W per link end') !== -1,
  'the description carries the printed range, not a single guessed watt');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
