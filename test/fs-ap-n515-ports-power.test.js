'use strict';
// The FS AP-N515 is a 40 W, three-port Wi-Fi 6 AP, and FS prints all of it.
//
// AP-N515 datasheet, 2023-11-04 (read 2026-12-08), Technical Specification:
//   Ports / Service Port  "1x 100M/1000M/2.5G/5G Ethernet port, 1x 5G SFP,
//                          1x 10/100/1000 1000Base-T RJ45"
//   Power Supply          "IEE 802.3af/at/bt, DC 54V/1.1A"
//   Power Consumption     "40W"
//   Power Type            "If 802.3at is used for power supply, the AP starts normally, but the
//                          downlink port and USB port cannot supply power to external devices."
//                         "If 802.3af is used for power supply, the AP starts normally, and both
//                          RF cards can only work in 1-stream mode, ..."
//   Features              "Radio 1: 2.4G 0.575Gbps, Radio 2: 5G 4.8Gbps", "4x4 MIMO"
// The 2023-02-17 and 2023-07-12 revisions and the product comparison table on
// fs.com/products/162394.html print the same port row and the same 40 W.
//
// The pitch: this file used to be one 1G copper port drawing 12.95 W - the 802.3af class allotment
// at the powered device, not an FS figure - plus a 1.2G 5 GHz radio the old notes admitted was an
// "AX1800 product class" guess. FS prints 40 W and 4.8G, so the sheet under-billed the AP by
// 27.05 W and halved its 5 GHz radio; a 25.5 W Type 2 port and a 15.4 W Type 1 port both report it
// powered while it cannot run as specified.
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

const s = sheetOf('AP-N515');

console.log('FS AP-N515: two copper ports, a cage, and 40 W at the inlet');
ok(!!s, 'the sheet is in the catalogue');
ok(!!s && s.vendor === 'fs' && s.category === 'wireless', 'vendor fs, category wireless');
if (!s) { console.log(''); console.log(passed + ' passed, ' + failed + ' failed'); process.exit(1); }

const ifaces = s.interfaces || [];
const names = ifaces.map(function (i) { return i.name; });
const copper = ifaces.filter(function (i) { return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45'; });
const cages = ifaces.filter(function (i) { return i.connector === 'sfp' || i.connector === 'sfp+'; });
const radios = ifaces.filter(function (i) { return i.type === 'wireless'; });

console.log('');
console.log('Port census (Service Port row: 1x 100M/1G/2.5G/5G Ethernet, 1x 5G SFP, 1x 10/100/1000 RJ45):');
ok(copper.length === 2, 'two copper sockets (' + copper.map(function (i) { return i.name; }).join(',') + ')');
ok(cages.length === 1, 'one SFP cage (' + cages.map(function (i) { return i.name; }).join(',') + ')');
ok(radios.length === 2, 'two radios (' + radios.map(function (i) { return i.name; }).join(',') + ')');
ok(names.length === 5, 'five interfaces in all (' + names.join(',') + ')');

const eth0 = ifaces.filter(function (i) { return i.name === 'eth0'; })[0];
const eth1 = ifaces.filter(function (i) { return i.name === 'eth1'; })[0];

console.log('');
console.log('The uplink is multi-rate, not 1G:');
ok(!!eth0 && eth0.speed === '5G', 'eth0 runs 5G (' + (eth0 && eth0.speed) + ')');
ok(!!eth0 && (eth0.speedCaps || []).indexOf(2500) !== -1 && (eth0.speedCaps || []).indexOf(1000) !== -1,
  'and accepts 1G and 2.5G under it (' + (eth0 && JSON.stringify(eth0.speedCaps)) + ')');
ok(!!eth1 && eth1.speed === '1G', 'the downlink eth1 is the 1G socket (' + (eth1 && eth1.speed) + ')');
ok(!!cages[0] && cages[0].speed === '2.5G',
  'the cage is 2.5G - the prose figure, and the ceiling a plain sfp cage carries (' + (cages[0] && cages[0].speed) + ')');

console.log('');
console.log('The inlet: 40 W, the printed maximum - not the 12.95 W af allotment:');
ok(!!eth0 && eth0.poeIn === 40, 'eth0 draws 40 W ("Power Consumption 40W") (' + (eth0 && String(eth0.poeIn)) + ')');
ok(!!eth0 && eth0.poeIn !== 12.95, 'eth0 no longer says 12.95 W, the 802.3af class allotment');
ok(!!eth1 && eth1.poeIn === undefined, 'the downlink is not a second inlet');
ok(!!cages[0] && cages[0].poeIn === undefined, 'and the cage carries no power');
const inlets = ifaces.filter(function (i) { return typeof i.poeIn === 'number'; });
ok(inlets.length === 1, 'exactly one socket declares a draw (' + inlets.map(function (i) { return i.name; }).join(',') + ')');
ok(s.capabilities.indexOf('802.3bt') !== -1,
  'the box declares 802.3bt, which 40 W needs and af/at cannot supply');

console.log('');
console.log('The downlink passes power on but publishes no budget:');
ok(!!eth1 && eth1.poeOut === true, 'eth1 is a PSE socket with no wattage stated');
ok(!!eth1 && typeof eth1.poeOut !== 'number', 'and no invented number on it');
ok(!!s.poe && s.poe.passthrough === true, 'the sheet marks the socket a passthrough, not a supply');
ok(!!s.poe && s.poe.budgetW === undefined, 'with no budgetW to be charged to the upstream switch');
ok(s.capabilities.indexOf('poe-pse') === -1,
  'and the box does not claim poe-pse, which would promote every copper port to a source');

console.log('');
console.log('Radios (Feature list: Radio 1 2.4G 0.575Gbps, Radio 2 5G 4.8Gbps, 4x4 MIMO):');
const r0 = radios.filter(function (i) { return (i.bands || []).indexOf('2.4') !== -1; })[0];
const r1 = radios.filter(function (i) { return (i.bands || []).indexOf('5') !== -1; })[0];
ok(!!r0 && r0.speed === '574M', 'the 2.4 GHz 2x2 radio runs 574M (' + (r0 && r0.speed) + ')');
ok(!!r1 && r1.speed === '4.8G', 'the 5 GHz 4x4 radio runs 4.8G, not the old 1.2G guess (' + (r1 && r1.speed) + ')');
ok(radios.every(function (i) { return (i.bands || []).length === 1; }),
  'each radio names its one band, so 5 GHz cannot inherit 6 GHz from its rate');

console.log('');
console.log('What the engine derives:');
const dev = new Topology().addDevice(s);
const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; }).filter(Boolean);
const drawing = hw.filter(function (h) { return h.poeIn; });
ok(drawing.length === 1 && drawing[0].poeIn === 40,
  'one drawing port at 40 W (' + drawing.map(function (h) { return h.poeIn; }).join(',') + ')');
ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
  'nothing is billed at the 12.95 W af allotment any more');
const total = hw.reduce(function (a, h) { return a + (h.poeIn || 0); }, 0);
ok(total === 40, 'the AP asks for 40 W in all (' + total + ')');
const sourcing = dev.interfaces.get('eth1');
ok(!!sourcing && !!sourcing.hardware && !!sourcing.hardware.poeOut,
  'eth1 is derived as a PSE socket');

function bill(pseModel, portName) {
  const pse = sheetOf(pseModel);
  if (!pse) return null;
  const t = new Topology();
  t.addDevice(pse, 'sw1');
  t.addDevice(s, 'ap1');
  t.connect('ap1', 'eth0', 'sw1', portName);
  const sim = new Simulator(t);
  sim.computePoe();
  const entry = sim.poe[0];
  return { entry: entry, port: entry && entry.ports[0] };
}

console.log('');
console.log('Billed by an 802.3bt port that can carry it (AT-x530-18GHXm, 60 W):');
const bt = bill('AT-x530-18GHXm', 'port1.0.1');
ok(!!bt && !!bt.port, 'the 802.3bt reference PSE is in the catalogue');
if (bt && bt.port) {
  ok(bt.port.draw === 40, 'the port spends 40 W, not its 60 W ceiling (' + bt.port.draw + ')');
  ok(bt.port.requested === undefined, 'no shortfall is recorded');
  ok(bt.port.powered === true, 'the port reports powered');
  ok(bt.entry.used === 40, 'the budget is charged 40 W (' + bt.entry.used + ')');
}

console.log('');
console.log('Billed by a 30 W 802.3at port (Instant On 1830, JL811A):');
const at = bill('Instant On 1830 8G 4p Class4 PoE 65W (JL811A)', '1');
ok(!!at && !!at.port, 'the 802.3at reference PSE is in the catalogue');
if (at && at.port) {
  ok(at.port.draw === 30, 'the port hands over its full 30 W (' + at.port.draw + ')');
  ok(at.port.requested === 40, 'while the AP asks for 40 (' + at.port.requested + ')');
  ok(at.port.powered === true,
    'and the model still says powered - the 10 W gap is the degrade-to-1-stream case');
}

console.log('');
console.log('The evidence stays attached to the sheet:');
ok(s.sourceUrl === 'https://resource.fs.com/mall/doc/20231104110535oqnrgh.pdf',
  'sourceUrl is the current FS datasheet');
ok(String(s.notes).indexOf('40W') !== -1, 'notes quote the consumption row');
ok(String(s.notes).indexOf('1x 100M/1000M/2.5G/5G Ethernet port, 1x 5G SFP, 1x 10/100/1000 1000Base-T RJ45') !== -1,
  'notes quote the port row verbatim');
ok(String(s.notes).indexOf('Radio 2: 5G 4.8Gbps') !== -1, 'notes quote the radio row');
ok(String(s.notes).indexOf('20230217173108vdnzwl.pdf') !== -1, 'notes carry the earlier revision');
ok(String(s.notes).indexOf('202307121051483d3v0p.pdf') !== -1, 'notes carry the middle revision');
ok(String(s.notes).indexOf('12.95') !== -1, 'notes record the allotment that stood in for the figure');
ok(String(s.notes).indexOf('27.05') !== -1, 'notes state the size of the under-bill');
ok(String(s.description).indexOf('40 W maximum') !== -1,
  'the description carries the printed maximum, not the class');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
