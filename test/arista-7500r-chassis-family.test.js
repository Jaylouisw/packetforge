'use strict';
// The 7500R series is four frames sharing one chassis table and one line card. The catalogue had the
// 4-slot frame only (devices/arista/7504r.json, the stated-build precedent), so a lab asking for an
// 8-, 12- or 16-slot 7500R found a switch that could not be ordered.
//
// The census this suite pins, from the 7500R Series data sheet
// (https://www.arista.com/assets/data/pdf/Datasheets/7500RDataSheet.pdf, Copyright 2023), "Chassis"
// technical specification table - DCS-7508N / DCS-7512N / DCS-7516N columns:
//   Linecard Slots 8 / 12 / 16, Supervisor slots 2, Fabric Module Slots 6, Power Supply Slots 8 / 12 / 20
//   13RU / 18RU / 29RU, Maximum 100GbE Density 288 / 432 / 576, 75 / 115 / 150 Tbps.
//   Ordering table: "DCS-7508R-BND ... Includes 7508N chassis", and likewise for 7512N, 7516N.
//   "7500R Series | Line Card Technical Specifications", 7500R-36CQ column: Ports "36 QSFP100".
//   slots x 36 cages = 288 / 432 / 576, which is also each column's 100GbE density.
//
// 25G/10G/50G stay channelisation modes ("quad 10GbE or 25GbE, dual 50GbE or single 40GbE and
// 100GbE"), so they belong in neither speedCaps nor extra interfaces.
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
  { model: '7508R', slots: 8, ru: '13RU', thr: /75 Tbps \/ 34\.5 Bpps/, ps: 8 },
  { model: '7512R', slots: 12, ru: '18RU', thr: /115 Tbps \/ 51 Bpps/, ps: 12 },
  { model: '7516R', slots: 16, ru: '29RU', thr: /150 Tbps \/ 69 Bpps/, ps: 20 }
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

  section(f.model + ': every socket is a declared QSFP100 cage at 40G/100G');
  const ports = expected.map(function (n) { return box.interfaces.get(n); });
  ok(ports.every(function (p) { return p && p.hardware.cage === 'qsfp28'; }),
    'all ' + expected.length + ' resolve to a qsfp28 cage', ports[0] && ports[0].hardware.cage);
  ok(ports.every(function (p) { return p.hardware.speedCaps.join(',') === '40000,100000'; }),
    'their ladder is 40G/100G exactly', ports[0] && ports[0].hardware.speedCaps.join(','));
  ok(ports.every(function (p) { return p.speed === '100G'; }), 'the stored rate is 100G');
  ok(ports.every(function (p) { return p.hardware.speedCaps.indexOf(25000) === -1 && p.hardware.speedCaps.indexOf(50000) === -1; }),
    '25G and 50G are channel speeds and are not on the ladder');

  section(f.model + ': the complement is in label and the provenance is written down');
  ok(sheet.label === f.model + ' (' + f.slots + 'x 36CQ)', 'the label states the card complement', sheet.label);
  ok(sheet.model === f.model, 'the model stays the bare ordering name', sheet.model);
  ok((sheet.aliases || []).indexOf('DCS-' + f.model) !== -1, 'the ordering code is an alias');
  ok((sheet.notes || '').includes('Linecard Slots ' + f.slots + ','), 'notes quote the slot row of the chassis table');
  ok((sheet.notes || '').includes('Power Supply Slots ' + f.ps + ';'), 'notes quote the power-supply slot row');
  ok(new RegExp(f.ru).test(sheet.description || ''), 'the description states the rack height', f.ru);
  ok(f.thr.test(sheet.notes || ''), 'notes carry the chassis throughput figures');
  ok(/DCS-7500R-36CQ-LC/.test(sheet.notes || ''), 'notes name the line-card part number');
  ok(/Line Card Technical Specifications/.test(sheet.notes || ''), 'notes name the table the cage count came from');
  ok(/DCS-75(08|12|16)N/.test(sheet.notes || ''), 'notes name the chassis SKU its column was read from');
  ok((sheet.sources || []).length >= 2, 'two sources are recorded', String((sheet.sources || []).length));
  ok((sheet.sources || []).every(function (u) { return /^https:\/\/www\.arista\.com\//.test(u); }),
    'both are arista.com documents');
  ok((sheet.description || '').indexOf(expected.length + 'x 40G/100G') !== -1,
    'the description states the same census the ports carry', (sheet.description || '').slice(0, 80));
}

if (failed) { console.error('\n' + failed + ' failed, ' + passed + ' passed'); process.exit(1); }
console.log('\n' + passed + ' passed');
