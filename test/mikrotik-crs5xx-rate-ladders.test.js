'use strict';
// The CRS5xx 100G family publishes its rate ladders, and two of the four specs did not carry
// them: the engine's cage defaults spoke instead, and both defaults were narrower than
// MikroTik's own table.
//
//   CRS504-4XQ-IN manual: "100G QSFP28 supported speeds: 1x 100G; 2x 50G; 1x 50G; 1x 40G;
//     4x 25G; 4x 10G; 4x 1G. Not supported: 2x 40G"
//   CRS518-16XS-2XQ-RM manual: the same line, plus "25G SFP28 supported speeds: 1x 25G;
//     1x 10G; 1x 2.5G; 1x 1G. Not supported: 1x 5G"
//
// So `speed 2.5g` on a CRS518 SFP28 cage was refused on a port the vendor lists as
// supporting 1x 2.5G, and `speed 50g` was refused on every 100G cage in the family. `1x`
// rates are one interface; `2x`/`4x` are breakout modes and stay out of speedCaps.
//
// The CRS510 and CRS520 manuals print port counts and no ladder, so those two specs keep the
// cage defaults on purpose - asserted below so the silence stays visible.
//
// Sources (read 2026-12-08, HTTP 200):
//   https://manual.mikrotik.com/hardware/crs504-4xq-in/
//   https://manual.mikrotik.com/hardware/crs518-16xs-2xq-rm/
//   https://manual.mikrotik.com/hardware/crs510-8xs-2xq-in/
//   https://manual.mikrotik.com/hardware/crs520-4xs-16xq-rm/
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function sheetOf(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }
function hardwareOf(model) {
  const s = sheetOf(model);
  if (!s) return null;
  const d = new Topology().addDevice(s);
  return [...d.interfaces.values()].map(function (i) { return i.hardware; });
}
function capsOf(model, re) {
  return (hardwareOf(model) || []).filter(function (h) { return re.test(h.name); });
}

const SRC504 = 'https://mikrotik.com/product/crs504_4xq_in';
const SRC518 = 'https://mikrotik.com/product/crs518_16xs_2xq';
const QSFP_LADDER = '40000,50000,100000';
const SFP28_LADDER = '1000,2500,10000,25000';

// ---- CRS504-4XQ-IN: four QSFP28 cages, each 40/50/100G -------------------------------
const s504 = sheetOf('CRS504-4XQ-IN');
ok(!!s504, 'CRS504-4XQ-IN: the model is in the catalogue');
if (s504) {
  ok(s504.sourceUrl === SRC504, 'CRS504-4XQ-IN: sourceUrl is the product page', s504.sourceUrl);
  ok(String(s504.notes).indexOf('1x 50G') !== -1, 'CRS504-4XQ-IN: the notes carry the manual rate ladder');
  ok(String(s504.notes).indexOf(SRC504) !== -1 && String(s504.notes).indexOf('manual.mikrotik.com') !== -1,
    'CRS504-4XQ-IN: the notes name both the product page and the manual');
  ok(String(s504.notes).indexOf('PoE in') !== -1, 'CRS504-4XQ-IN: the earlier PoE evidence survives the edit');
}
const q504 = capsOf('CRS504-4XQ-IN', /^QSFP28-/);
ok(q504.length === 4, 'CRS504-4XQ-IN: four QSFP28 cages', String(q504.length));
ok(q504.every(function (h) { return h.speedCaps.join(',') === QSFP_LADDER; }),
  'CRS504-4XQ-IN: every QSFP28 cage is 40G/50G/100G', q504.map(function (h) { return h.speedCaps.join(','); }).join(' | '));
ok(q504.every(function (h) { return h.maxSpeedMbps === 100000; }),
  'CRS504-4XQ-IN: the 50G rung did not raise the maximum', q504.map(function (h) { return h.maxSpeedMbps; }).join(','));
ok(q504.every(function (h) { return h.speedCaps.indexOf(25000) === -1 && h.speedCaps.indexOf(10000) === -1; }),
  'CRS504-4XQ-IN: 25G/10G stay out - they are 4x breakout modes, not port rates');

// ---- CRS518-16XS-2XQ-RM: sixteen SFP28 at 1/2.5/10/25G, two QSFP28 at 40/50/100G -----
const s518 = sheetOf('CRS518-16XS-2XQ-RM');
ok(!!s518, 'CRS518-16XS-2XQ-RM: the model is in the catalogue');
if (s518) {
  ok(s518.sourceUrl === SRC518, 'CRS518-16XS-2XQ-RM: sourceUrl is the product page', s518.sourceUrl);
  ok(String(s518.notes).indexOf('1x 2.5G') !== -1, 'CRS518-16XS-2XQ-RM: the notes carry the SFP28 ladder');
  ok(String(s518.notes).indexOf('1x 50G') !== -1, 'CRS518-16XS-2XQ-RM: the notes carry the QSFP28 ladder');
  ok(String(s518.notes).indexOf(SRC518) !== -1 && String(s518.notes).indexOf('manual.mikrotik.com') !== -1,
    'CRS518-16XS-2XQ-RM: the notes name both the product page and the manual');
}
const s518sfp = capsOf('CRS518-16XS-2XQ-RM', /^SFP28-/);
ok(s518sfp.length === 16, 'CRS518-16XS-2XQ-RM: sixteen SFP28 cages', String(s518sfp.length));
ok(s518sfp.every(function (h) { return h.speedCaps.join(',') === SFP28_LADDER; }),
  'CRS518-16XS-2XQ-RM: every SFP28 cage is 1G/2.5G/10G/25G',
  s518sfp.map(function (h) { return h.speedCaps.join(','); }).join(' | '));
ok(s518sfp.every(function (h) { return h.speedCaps.indexOf(5000) === -1; }),
  'CRS518-16XS-2XQ-RM: 5G is not offered - the manual excludes it by name');
ok(s518sfp.every(function (h) { return h.maxSpeedMbps === 25000; }),
  'CRS518-16XS-2XQ-RM: 2.5G did not change the 25G maximum');
const s518q = capsOf('CRS518-16XS-2XQ-RM', /^QSFP28-/);
ok(s518q.length === 2, 'CRS518-16XS-2XQ-RM: two QSFP28 cages', String(s518q.length));
ok(s518q.every(function (h) { return h.speedCaps.join(',') === QSFP_LADDER; }),
  'CRS518-16XS-2XQ-RM: both QSFP28 cages are 40G/50G/100G',
  s518q.map(function (h) { return h.speedCaps.join(','); }).join(' | '));

// ---- the console speaks the new ladders ----------------------------------------------
function speak(model, cmds) {
  const t = new Topology();
  const d = t.addDevice(sheetOf(model), 'sw');
  const sim = new Simulator(t);
  const out = runCommands(d, t, sim, cmds);
  return { lines: out.lines, text: out.lines.join('\n'), dev: d };
}
const a = speak('CRS518-16XS-2XQ-RM', ['configure terminal', 'interface SFP28-1', 'speed 2.5g']);
ok(/Speed 2\.5G on SFP28-1/.test(a.text), 'CRS518: speed 2.5g on an SFP28 cage is accepted', a.lines.slice(-1)[0]);

const b = speak('CRS518-16XS-2XQ-RM', ['configure terminal', 'interface SFP28-1', 'speed 5g']);
ok(/does not support 5G/.test(b.text), 'CRS518: speed 5g is still refused', b.lines.slice(-1)[0]);
ok(/1G, 2\.5G, 10G, 25G/.test(b.text), 'CRS518: the refusal prints the vendor ladder', b.lines.slice(-1)[0]);

const c = speak('CRS518-16XS-2XQ-RM', ['configure terminal', 'interface QSFP28-1', 'speed 50g']);
ok(/Speed 50G on QSFP28-1/.test(c.text), 'CRS518: speed 50g on a QSFP28 cage is accepted', c.lines.slice(-1)[0]);

const dd = speak('CRS518-16XS-2XQ-RM', ['configure terminal', 'interface QSFP28-1', 'speed 25g']);
ok(/does not support 25G/.test(dd.text), 'CRS518: speed 25g on a QSFP28 cage is refused - 4x25G is breakout-only', dd.lines.slice(-1)[0]);

const e = speak('CRS504-4XQ-IN', ['configure terminal', 'interface QSFP28-3', 'speed 50g']);
ok(/Speed 50G on QSFP28-3/.test(e.text), 'CRS504: speed 50g on a QSFP28 cage is accepted', e.lines.slice(-1)[0]);
const f = speak('CRS504-4XQ-IN', ['configure terminal', 'interface QSFP28-3', 'speed 10g']);
ok(/does not support 10G/.test(f.text), 'CRS504: speed 10g is still refused - 4x10G is breakout-only', f.lines.slice(-1)[0]);

// ---- the two manuals with no ladder keep the cage defaults ---------------------------
const c510 = capsOf('CRS510-8XS-2XQ-IN', /^SFP28-/);
ok(c510.length === 8 && c510.every(function (h) { return h.speedCaps.join(',') === '1000,10000,25000'; }),
  'CRS510: its manual prints no ladder, so its SFP28 cages keep the default (2.5G is unclaimed)',
  c510.map(function (h) { return h.speedCaps.join(','); }).join(' | '));
const c510q = capsOf('CRS510-8XS-2XQ-IN', /^QSFP28-/);
ok(c510q.length === 2 && c510q.every(function (h) { return h.speedCaps.indexOf(50000) === -1; }),
  'CRS510: no 50G rung was invented for a manual that does not state one');
const c520q = capsOf('CRS520-4XS-16XQ-RM', /^QSFP28-/);
ok(c520q.length === 16 && c520q.every(function (h) { return h.speedCaps.join(',') === '40000,100000'; }),
  'CRS520: QSFP28 cages keep the 40G/100G default', c520q.map(function (h) { return h.speedCaps.join(','); }).join(','));
const c520e = capsOf('CRS520-4XS-16XQ-RM', /^eth/);
ok(c520e.length === 2, 'CRS520: the two 1G/10G management sockets are present', String(c520e.length));

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
