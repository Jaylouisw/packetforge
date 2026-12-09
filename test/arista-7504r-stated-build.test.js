'use strict';
// The 7504R is the catalogue's published example of a "stated build", and it did not state one.
//
// docs/DEVICE_SCHEMA.md ("A port list may be a stated build") and
// docs/plans/stated-configurations.md ("the precedent, 144 ports") both point at
// devices/arista/7504r.json as the entry to copy. Until this run that file had 144 bare ports with
// no connector, no notes, no sources and no slot count - a chassis whose card complement, card part
// number and table were all unwritten, which is exactly what that schema section requires. The
// engine hid it: a port whose speed is 100G and whose connector is absent resolves to a QSFP28 cage
// by inference, so audit-port-types.js had nothing to report.
//
// The census this suite pins, from the 7500R Series data sheet
// (https://www.arista.com/assets/data/pdf/Datasheets/7500RDataSheet.pdf, Copyright 2023):
//   Chassis table, DCS-7504N column (the 7504R bundle ships that chassis -
//     "DCS-7504R-BND-DC ... Includes 7504N chassis"): Linecard Slots 4, Supervisor slots 2, Fabric
//     Module Slots 6, 7RU, Maximum 40GbE/50GbE/100GbE Density 144/288/144, 38 Tbps / 17.3 Bpps.
//   "7500R Series | Line Card Technical Specifications", 7500R-36CQ column: Ports "36 QSFP100",
//     Max 10GbE 144, Max 25GbE 144, Max 40GbE 36, Max 50GbE 72, Max 100GbE 36.
//   4 slots x 36 cages = 144, which is also the chassis table's 100GbE density.
//
// 25G/10G/50G are channelisation modes ("quad 10GbE or 25GbE, dual 50GbE or single 40GbE and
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
const sheet = catalog.filter(function (s) { return s.vendor === 'arista' && s.model === '7504R'; })[0];
const t0 = new Topology();
const box = sheet ? t0.addDevice(sheet, 'spine1') : null;
const names = box ? Array.from(box.interfaces.keys()) : [];

const expected = [];
for (let slot = 1; slot <= 4; slot++) for (let p = 1; p <= 36; p++) expected.push('Ethernet' + slot + '/' + p);

section('The stated build is four 36-cage cards, so 144 sockets in slot order');
ok(!!sheet, 'the 7504R is in the catalogue');
if (sheet) {
  ok(names.length === 144, 'the box offers 144 cableable ports', String(names.length));
  ok(names.join(',') === expected.join(','),
    'slot 1-4, cage 1-36 within each card: Ethernet1/1 .. Ethernet4/36',
    names.slice(0, 3).join(',') + ' ... ' + names.slice(-1).join(','));
}

section('Every socket is a declared QSFP100 cage at 40G/100G, not an inferred one');
if (sheet) {
  const ports = expected.map(function (n) { return box.interfaces.get(n); });
  ok(ports.every(function (p) { return p && p.hardware.cage === 'qsfp28'; }),
    'all 144 resolve to a qsfp28 cage', ports[0] && ports[0].hardware.cage);
  ok(ports.every(function (p) { return p.hardware.speedCaps.join(',') === '40000,100000'; }),
    'their ladder is 40G/100G exactly', ports[0] && ports[0].hardware.speedCaps.join(','));
  ok(ports.every(function (p) { return p.speed === '100G'; }),
    'the stored rate is 100G, the card\'s headline port speed');
  ok(ports.every(function (p) { return p.hardware.speedCaps.indexOf(25000) === -1 &&
                                       p.hardware.speedCaps.indexOf(50000) === -1; }),
    '25G and 50G are channel speeds and are not on the ladder');

  const media = ports[0].hardware.media || [];
  ok(media.indexOf('100gbase-sr4') !== -1 && media.indexOf('100gbase-lr4') !== -1,
    'a 100G optic cables the socket', media.join(','));
  ok(media.indexOf('40gbase-sr4') !== -1 && media.indexOf('40gbase-lr4') !== -1,
    'and so does a 40G QSFP+ optic', media.join(','));
  ok(media.indexOf('25gbase-sr') === -1 && media.indexOf('50gbase-sr') === -1 && media.indexOf('10gbase-sr') === -1,
    'while a single-lane 25G/50G/10G optic is refused - those are breakout modes, not port speeds');
}

section('The complement lives in label, the model stays searchable, and the provenance is written down');
if (sheet) {
  ok(sheet.label === '7504R (4x 36CQ)', 'the label states the card complement', sheet.label);
  ok(sheet.aliases && sheet.aliases.indexOf('DCS-7504R') !== -1, 'the ordering code is an alias');
  ok(/Linecard Slots\s+4/.test(sheet.notes || ''), 'notes quote the slot row of the chassis table');
  ok(/DCS-7500R-36CQ-LC/.test(sheet.notes || ''), 'notes name the line-card part number');
  ok(/Line Card Technical Specifications/.test(sheet.notes || ''), 'notes name the table the cage count came from');
  ok(/38 Tbps/.test(sheet.notes || '') && /17\.3 Bpps/.test(sheet.notes || ''),
    'notes carry the chassis throughput figures');
  ok((sheet.sources || []).length >= 2, 'two sources are recorded', String((sheet.sources || []).length));
  ok((sheet.sources || []).every(function (u) { return /^https:\/\/www\.arista\.com\//.test(u); }),
    'both are arista.com documents');
  ok(/144x 40G\/100G/.test(sheet.description || ''),
    'the description states the same census the ports carry', sheet.description);
}

if (failed) { console.error('\n' + failed + ' failed, ' + passed + ' passed'); process.exit(1); }
console.log('\n' + passed + ' passed');
