'use strict';
// The 7280R3 series is nine fixed models across five spec pages. The catalogue had two of them, and
// one of the two carried a series name as its model ("7280R3-48YC8", which Arista does not sell).
//
// The census this suite pins, from the 7280R3 Series data sheet
// (https://www.arista.com/assets/data/pdf/Datasheets/7280R3-Data-Sheet.pdf), "Model Comparison"
// pages 8-15, read with pdfplumber because pdftotext -layout interleaves the two-column spreads:
//   7280DR3-24      24 x QSFP-DD, Max 100G 96, Max 40G 24
//   7280CR3-32D4    32 x QSFP100 + 4 x QSFP-DD, Max 100G 48, Max 40G 36
//   7280CR3-96      96 x QSFP100, 2RU
//   7280TR3-40C6    40 x 10GBASE-T RJ45 (36 rate-agile 1G/10G, 4 at 10G only) + 6 x QSFP100
//   7280SR3-48YC8   48 x SFP 1/10/25G + 8 x QSFP100
//   7280SR3-40YC6   40 x SFP 1/10/25G + 6 x QSFP100, Max 1G 36 of the 40
// 7280CR3-36S is settled from Arista's "7280R3 Platform Architecture" white paper, pages 26-27, whose
// port-group tables give 24 QSFP28 + 8 QSFP56 + 4 QSFP-DD and reconcile the page-11 maxima exactly
// (Max 1G 24 is the 1-24 group alone; Max 100G 40 is 24+8+2x4). The two members still absent are
// 7280PR3-24 and 7280CR3-32P4, which need an OSFP cage the engine has no name for.
// research/arista-7280r3-series-census.md sections 5 and 6 record the settlement and the blocker.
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
function sheetOf(model) {
  return catalog.filter(function (s) { return s.vendor === 'arista' && s.model === model; })[0];
}
function portsOf(spec) {
  const t = new Topology();
  const box = t.addDevice(spec, 'r1');
  return Array.from(box.interfaces.values());
}
function count(ports, fn) { return ports.filter(fn).length; }

const models = [
  { model: '7280DR3-24', ru: '1RU', qdd: 24, q28: 0, rj45: 0, thr: /9\.6 \(19\.2\) Tbps/, eos: '4.22.2' },
  { model: '7280CR3-32D4', ru: '1RU', qdd: 4, q28: 32, rj45: 0, thr: /4\.8 \(9\.6\) Tbps/, eos: '4.22.1' },
  { model: '7280CR3-96', ru: '2RU', qdd: 0, q28: 96, rj45: 0, thr: /9\.6 \(19\.2\) Tbps/, eos: '4.24.0' },
  { model: '7280TR3-40C6', ru: '1RU', qdd: 0, q28: 6, rj45: 40, thr: /800 \(1600\) Gbps/, eos: '4.30.0' }
];

for (const m of models) {
  const spec = sheetOf(m.model);
  const ports = spec ? portsOf(spec) : [];
  section(m.model + ': cage counts, rate ladders, provenance');

  ok(!!spec, m.model + ' is in the catalogue');
  if (!spec) continue;
  ok(ports.length === m.qdd + m.q28 + m.rj45,
    (m.qdd + m.q28 + m.rj45) + ' cableable ports', String(ports.length));
  ok(count(ports, function (p) { return p.hardware.cage === 'qsfpdd'; }) === m.qdd,
    m.qdd + ' QSFP-DD cages', String(count(ports, function (p) { return p.hardware.cage === 'qsfpdd'; })));
  ok(count(ports, function (p) { return p.hardware.cage === 'qsfp28'; }) === m.q28,
    m.q28 + ' QSFP28 cages', String(count(ports, function (p) { return p.hardware.cage === 'qsfp28'; })));
  ok(count(ports, function (p) { return p.hardware.cage === 'rj45'; }) === m.rj45,
    m.rj45 + ' RJ45 cages', String(count(ports, function (p) { return p.hardware.cage === 'rj45'; })));

  const qdd = ports.filter(function (p) { return p.hardware.cage === 'qsfpdd'; });
  const q28 = ports.filter(function (p) { return p.hardware.cage === 'qsfp28'; });
  ok(qdd.every(function (p) { return p.hardware.speedCaps.join(',') === '400000,100000,40000'; }),
    'every 400G cage is 400G/100G/40G, the three printed per-cage maxima');
  ok(q28.every(function (p) { return p.hardware.speedCaps.join(',') === '100000,40000'; }),
    'every 100G cage is 100G/40G');

  ok((spec.sources || []).length >= 1, 'a source is recorded');
  ok((spec.sources || []).every(function (u) { return u === 'https://www.arista.com/assets/data/pdf/Datasheets/7280R3-Data-Sheet.pdf'; }),
    'the source is the 7280R3 data sheet');
  ok((spec.notes || '').indexOf(m.model + ' column') !== -1, 'notes name the column they were read from');
  ok(/Model Comparison/.test(spec.notes || ''), 'notes name the table');
  ok(new RegExp(m.ru).test(spec.description || ''), 'the description states the rack height', m.ru);
  ok(m.thr.test(spec.notes || ''), 'notes carry the printed throughput');
  ok((spec.notes || '').indexOf('minimum EOS ' + m.eos) !== -1, 'notes carry the EOS floor', m.eos);
}

section('7280TR3-40C6: 36 rate-agile copper ports and 4 at 10G only, as the sheet prints them');
{
  const spec = sheetOf('7280TR3-40C6');
  const ports = spec ? portsOf(spec) : [];
  const copper = ports.filter(function (p) { return p.hardware.cage === 'rj45'; });
  ok(copper.filter(function (p) { return p.hardware.speedCaps.join(',') === '1000,10000'; }).length === 36,
    '36 copper ports run 1G and 10G');
  ok(copper.filter(function (p) { return p.hardware.speedCaps.join(',') === '10000'; }).length === 4,
    '4 copper ports are 10G only');
  ok((spec.notes || '').indexOf('catalogue numbering') !== -1,
    'notes say the port numbering is the catalogue\'s, because the sheet prints counts only');
}

section('7280SR3-48YC8: the SKU, not the series name, and the old string still searched');
{
  const spec = sheetOf('7280SR3-48YC8');
  ok(!!spec, '7280SR3-48YC8 is in the catalogue');
  ok(!sheetOf('7280R3-48YC8'), 'no spec claims the model 7280R3-48YC8, which Arista does not sell');
  if (!spec) { }
  else {
    const ports = portsOf(spec);
    ok(ports.length === 56, '48 SFP plus 8 QSFP cages', String(ports.length));
    ok(ports.filter(function (p) { return p.hardware.cage === 'sfp28'; }).length === 48, '48 SFP28 cages');
    ok(ports.filter(function (p) { return p.hardware.cage === 'qsfp28'; }).length === 8, '8 QSFP28 cages');
    ok((spec.aliases || []).indexOf('7280R3-48YC8') !== -1, 'the old model string survives as an alias');
    ok((spec.aliases || []).indexOf('DCS-7280SR3-48YC8') !== -1, 'the ordering code is an alias');
    ok((spec.notes || '').indexOf('DCS-7280SR3-48YC8-F') !== -1, 'notes quote the SKU line');
    ok((spec.sources || []).length >= 1, 'the citation is recorded as a source, not only in prose');
  }
}

section('7280SR3-40YC6: every cage names its connector, and the four SFP ports without 1G are not guessed');
{
  const spec = sheetOf('7280SR3-40YC6');
  ok(!!spec, '7280SR3-40YC6 is in the catalogue');
  if (spec) {
    const ports = portsOf(spec);
    ok(ports.length === 46, '40 SFP plus 6 QSFP cages', String(ports.length));
    ok(ports.every(function (p) { return !!p.hardware.cage; }), 'no port falls back to an inferred cage');
    ok(ports.filter(function (p) { return p.hardware.cage === 'qsfp28'; }).length === 6, '6 QSFP28 cages');
    const sfp = ports.filter(function (p) { return p.hardware.cage === 'sfp28'; });
    ok(sfp.length === 40, '40 SFP28 cages');
    ok(sfp.every(function (p) { return p.hardware.speedCaps.join(',') === '10000,25000'; }),
      'the SFP ladder is 10G/25G: Max 1G is 36 of 40 and the sheet does not say which four');
    ok((spec.notes || '').indexOf('Max 1G Ports 36') !== -1, 'notes carry the 36-of-40 figure and the reason');
    ok((spec.sources || []).length >= 1, 'the citation is recorded as a source');
  }
}

section('7280CR3-36S: the port-group tables give 24/8/4, and 400G on the odd QSFP-DD ports only');
{
  const spec = sheetOf('7280CR3-36S');
  ok(!!spec, '7280CR3-36S is in the catalogue');
  if (spec) {
    const ports = portsOf(spec);
    const n = function (p) { return Number(String(p.name).replace('Ethernet', '')); };
    ok(ports.length === 36, '36 cages', String(ports.length));
    ok(ports.filter(function (p) { return p.hardware.cage === 'qsfp28'; }).length === 24,
      '24 QSFP28 cages, Ethernet1-24');
    ok(ports.filter(function (p) { return p.hardware.cage === 'qsfp56'; }).length === 8,
      '8 QSFP56 cages, Ethernet25-32');
    const qdd = ports.filter(function (p) { return p.hardware.cage === 'qsfpdd'; });
    ok(qdd.length === 4, '4 QSFP-DD cages, Ethernet33-36');
    ok(qdd.every(function (p) { return n(p) % 2 === 1 ? p.hardware.speedCaps.indexOf(400000) !== -1 : p.hardware.speedCaps.indexOf(400000) === -1; }),
      '400G only on the odd QSFP-DD ports: the toggle disables the even port');
    ok(qdd.every(function (p) { return p.hardware.speedCaps.indexOf(200000) !== -1; }),
      'both odd and even QSFP-DD ports take the 200G QSFP56 module the toggle mode calls for');
    const q56 = ports.filter(function (p) { return p.hardware.cage === 'qsfp56'; });
    ok(q56.every(function (p) { return n(p) % 2 === 1 ? p.hardware.speedCaps.indexOf(200000) !== -1 : p.hardware.speedCaps.indexOf(200000) === -1; }),
      '200G only on the odd QSFP56 ports');
    ok(ports.every(function (p) { return p.hardware.speedCaps.indexOf(1000) === -1; }),
      'no cage claims 1G: Max 1G 24 needs a QSFP-SFP adapter and is the 1-24 group alone');
    ok((spec.sources || []).indexOf('https://www.arista.com/assets/data/pdf/Whitepapers/7280R3-Platform-Architecture-WP.pdf') !== -1,
      'the platform white paper is a recorded source');
    ok((spec.sources || []).indexOf('https://www.arista.com/assets/data/pdf/Datasheets/7280R3-Data-Sheet.pdf') !== -1,
      'and so is the data sheet the maxima come from');
    ok((spec.aliases || []).indexOf('7280CR3K-36S') !== -1, 'the K model is an alias');
  }
}

section('the two OSFP models are left out for a recorded reason, not an oversight');
{
  for (const model of ['7280PR3-24', '7280CR3-32P4']) {
    ok(!sheetOf(model), model + ' is not modelled');
  }
  const fs = require('fs');
  const note = fs.readFileSync(path.join(__dirname, '..', 'research', 'arista-7280r3-series-census.md'), 'utf8');
  ok(/OSFP/.test(note), 'the research note records the OSFP blocker');
  ok(/CAGES/.test(note), 'it names where the cage would have to be added');
  ok(/28 x QSFP100, 6 x QSFP200, 2 x QSFP-DD/.test(note), 'it records the 36S conflict verbatim');
  ok(/36x100GbE QSFP\/2x400G/.test(note), 'and the ordering line it contradicted');
  ok(/24 x QSFP28 \+ 8 x QSFP56 \+ 4 x QSFP-DD/.test(note), 'and how the conflict was settled');
}

if (failed) { console.error('\n' + failed + ' failed, ' + passed + ' passed'); process.exit(1); }
console.log('\n' + passed + ' passed');
