'use strict';
// The 7800R3 series is the 400G successor to the 7500R, and no member of it was in the catalog.
// A lab holding a 7804R3, 7808R3, 7812R3, 7816R3 or 7816LR3 found nothing to name, though the sheet
// prints all five frames in one chassis table.
//
// Pinned here, from the 7800R3 Series data sheet
// (https://www.arista.com/assets/data/pdf/Datasheets/7800R3-Data-Sheet.pdf, 26 pages):
//   "7800R3 Series | Technical Specifications" Chassis table, DCS-7804 / DCS-7808 / DCS-7812 /
//   DCS-7816 / DCS-7816L columns - Line card slots 4 / 8 / 12 / 16 / 16, Supervisor slots 2,
//   Maximum 400G Density 144 / 288 / 432 / 576 / 576, Maximum 100G Density 576 / 1152 / 1728 / 2304 /
//   2304, Maximum 50G Density 1152 / 2304 / 3456 / 4608 / 4608.
//   "7800R3 Series | Line Card Technical" table, 7800R3-36D column: Ports "36x QSFP-DD", Max 100G 144,
//   Max 400G 36, "Chassis Support DCS-7816L, DCS-7816, DCS-7812, DCS-7808, DCS-7804".
//   slots x 36 cages = 144 / 288 / 432 / 576 / 576, which is each column's 400G density.
//
// 10G/25G/50G stay channelisation modes (up to 8 channels per cage), so they belong in neither
// speedCaps nor extra interfaces; 200G is a module rate a QSFP-DD cage presents, so it does.
const path = require('path');
const { Topology } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });

const frames = [
  { model: '7804R3', chassis: 'DCS-7804', slots: 4, ru: '10RU', ps: '8 (24 KW)', m100: '576', m50: '1,152', thr: /115 Tbps \/ 24 Bpps/ },
  { model: '7808R3', chassis: 'DCS-7808', slots: 8, ru: '16RU', ps: '12 (36 KW)', m100: '1,152', m50: '2,304', thr: /230 Tbps \/ 48 Bpps/ },
  { model: '7812R3', chassis: 'DCS-7812', slots: 12, ru: '32RU', ps: '18 (54 KW)', m100: '1,728', m50: '3,456', thr: /345 Tbps \/ 72 Bpps/ },
  { model: '7816R3', chassis: 'DCS-7816', slots: 16, ru: '32RU', ps: '24 (72 KW)', m100: '2,304', m50: '4,608', thr: /460 Tbps \/ 96 Bpps/ },
  { model: '7816LR3', chassis: 'DCS-7816L', slots: 16, ru: '32RU', ps: '24 (72 KW)', m100: '2,304', m50: '4,608', thr: /460 Tbps \/ 96 Bpps/ }
];

for (const f of frames) {
  const sheet = catalog.filter(function (s) { return s.vendor === 'arista' && s.model === f.model; })[0];
  const expected = [];
  for (let slot = 1; slot <= f.slots; slot++) for (let p = 1; p <= 36; p++) expected.push('Ethernet' + slot + '/' + p);
  const t = new Topology();
  const box = sheet ? t.addDevice(sheet, 'spine1') : null;
  const names = box ? Array.from(box.interfaces.keys()) : [];

  section(f.model + ': ' + f.slots + ' cards x 36 cages = ' + expected.length + ' sockets, in slot order');
  ok(!!sheet, f.model + ' is in the catalogue');
  if (!sheet) continue;
  ok(names.length === expected.length, 'the box offers ' + expected.length + ' cableable ports', String(names.length));
  ok(names.join(',') === expected.join(','),
    'slot 1-' + f.slots + ', cage 1-36 within each card',
    names.slice(0, 2).join(',') + ' ... ' + names.slice(-1).join(','));

  section(f.model + ': every socket is a declared QSFP-DD cage at 400G/200G/100G/40G');
  const ports = expected.map(function (n) { return box.interfaces.get(n); });
  ok(ports.every(function (p) { return p && p.hardware.cage === 'qsfpdd'; }),
    'all ' + expected.length + ' resolve to a qsfpdd cage', ports[0] && ports[0].hardware.cage);
  ok(ports.every(function (p) { return p.hardware.speedCaps.join(',') === '400000,200000,100000,40000'; }),
    'their ladder is 400G/200G/100G/40G exactly', ports[0] && ports[0].hardware.speedCaps.join(','));
  ok(ports.every(function (p) { return p.speed === '400G'; }), 'the stored rate is 400G');
  ok(ports.every(function (p) { return p.hardware.speedCaps.indexOf(50000) === -1 && p.hardware.speedCaps.indexOf(25000) === -1; }),
    '50G and 25G are channel speeds and are not on the ladder');
}

for (const f of frames) {
  const sheet = catalog.filter(function (s) { return s.vendor === 'arista' && s.model === f.model; })[0];
  if (!sheet) continue;
  section(f.model + ': the complement is in label and the provenance is written down');
  ok(sheet.label === f.model + ' (' + f.slots + 'x 36D)', 'the label states the card complement', sheet.label);
  ok(sheet.model === f.model, 'the model stays the bare ordering name', sheet.model);
  ok((sheet.aliases || []).indexOf('DCS-' + f.model) !== -1, 'the bundle code is an alias');
  ok((sheet.aliases || []).indexOf(f.chassis) !== -1, 'the chassis SKU is an alias too');
  ok((sheet.notes || '').includes('Line card slots ' + f.slots + ','), 'notes quote the slot row of the chassis table');
  ok((sheet.notes || '').includes('Power Supply Slots ' + f.ps), 'notes quote the power-supply slot row');
  ok((sheet.notes || '').includes(f.chassis + ' column reads'), 'notes name the column the figures came from');
  ok(new RegExp(f.ru).test(sheet.description || ''), 'the description states the rack height', f.ru);
  ok(f.thr.test(sheet.notes || ''), 'notes carry the chassis throughput figures');
  ok(/DCS-7800R3-36D-LC/.test(sheet.notes || ''), 'notes name the line-card part number');
  ok(/Line Card Technical/.test(sheet.notes || ''), 'notes name the table the cage count came from');
  ok((sheet.notes || '').includes('Maximum 100G Density ' + f.m100) && (sheet.notes || '').includes('Maximum 50G Density ' + f.m50),
    'notes quote the density rows that fix the build');
  ok((sheet.notes || '').includes('7800R3A-36D stops at 232'), 'notes say why the A-card is not the build');
  ok((sheet.sources || []).length >= 1, 'a source is recorded', String((sheet.sources || []).length));
  ok((sheet.sources || []).every(function (u) { return /^https:\/\/www\.arista\.com\//.test(u); }),
    'the source is an arista.com document');
  ok((sheet.description || '').indexOf((f.slots * 36) + 'x 400G QSFP-DD') !== -1,
    'the description states the same census the ports carry', (sheet.description || '').slice(0, 80));
}

section('the 7812R3 rack-height disagreement is recorded rather than smoothed over');
const twelve = catalog.filter(function (s) { return s.vendor === 'arista' && s.model === '7812R3'; })[0];
ok(twelve && /Rack Units 32/.test(twelve.notes || ''), 'notes print the table figure, 32');
ok(twelve && /"23RU"/.test(twelve.notes || ''), 'notes print the prose figure, 23RU, and say which one the spec follows');

if (failed) { console.error('\n' + failed + ' failed, ' + passed + ' passed'); process.exit(1); }
console.log('\n' + passed + ' passed');
