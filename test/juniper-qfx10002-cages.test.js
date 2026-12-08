'use strict';
// The QFX10002 family: 36Q, 72Q and 60C. Juniper's port-panel page says the 36Q is
// "36 QSFP+ ports ... Of these 36 ports, 12 ports accept QSFP28 transceivers", and that
// the 100G cages are "the second and sixth port in each 6XQSFP+ socket" - Table 2 marks
// ports 1, 5, 7, 11 ... 35. The 72Q repeats that over twelve blocks (1, 5 ... 71), and the
// 60C is 60 QSFP28 cages, all of them 40 or 100G.
//
// What stood here before: the 36Q carried one portTemplate of 36 qsfp+ cages, so every
// port resolved speedCaps [40000] and maxSpeedMbps 40000 - no 100G cage existed in the
// model, and "set chassis fpc 0 pic 0 port 1 speed 100g" had no rate to move to. The 72Q
// and 60C were not in the catalogue at all.
//
// Sources (read 2026-12-08, HTTP 200):
//   https://www.juniper.net/documentation/us/en/hardware/qfx10002/topics/topic-map/qfx10002-port-panel.html
//   https://www.juniper.net/gb/en/products/switches/qfx-series/qfx10002-fixed-ethernet-switches-datasheet.html
const path = require('path');
const { Topology } = require('../engine');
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
  return [...d.interfaces.values()].filter(function (i) { return /^et-0\/0\//.test(i.name); })
    .map(function (i) { return i.hardware; });
}
function hundreds(hw) { return hw.filter(function (h) { return h.speedCaps.indexOf(100000) !== -1; }); }
const NUM36 = [1, 5, 7, 11, 13, 17, 19, 23, 25, 29, 31, 35];

const SRC = 'https://www.juniper.net/documentation/us/en/hardware/qfx10002/topics/topic-map/qfx10002-port-panel.html';
['QFX10002-36Q', 'QFX10002-72Q', 'QFX10002-60C'].forEach(function (m) {
  const s = sheetOf(m);
  ok(!!s, m + ': the model is in the catalogue');
  if (!s) return;
  ok(s.sourceUrl === SRC, m + ': sourceUrl is Juniper\'s QFX10002 port-panel page');
  ok(String(s.notes).indexOf('QSFP28') !== -1, m + ': the notes name the QSFP28 cages');
  ok(String(s.notes).indexOf('qfx10002-fixed-ethernet-switches-datasheet') !== -1,
    m + ': the notes carry the data sheet URL');
});

const h36 = hardwareOf('QFX10002-36Q');
ok(h36 && h36.length === 36, 'QFX10002-36Q: 36 network cages', h36 && String(h36.length));
const h36x = hundreds(h36 || []);
ok(h36x.length === 12, 'QFX10002-36Q: 12 cages accept a 100G QSFP28', String(h36x.length));
ok(h36x.map(function (h) { return Number(h.name.split('/').pop()); }).join(',') === NUM36.join(','),
  'QFX10002-36Q: the 100G cages are the second and sixth of each six-cage block', h36x.map(function (h) { return h.name; }).join(','));
[0, 3].forEach(function (n) {
  const h = h36 && h36[n];
  ok(h && h.speedCaps.join(',') === '40000' && h.cage === 'qsfp+',
    'QFX10002-36Q: port ' + n + ' is a QSFP+ cage that stops at 40G', h && h.cage + ' ' + JSON.stringify(h.speedCaps));
});
ok(h36 && h36[1].cage === 'qsfp28' && h36[1].maxSpeedMbps === 100000,
  'QFX10002-36Q: port 1 is a QSFP28 cage reaching 100G');
ok(h36 && h36[1].speedCaps.join(',') === '40000,100000',
  'QFX10002-36Q: port 1 keeps 40G as well - it ships at 40G and the fpc command enables 100G');
ok(h36 && h36.every(function (h) { return h.speedCaps.indexOf(10000) === -1; }),
  'QFX10002-36Q: 10G is not claimed on any cage - it is a 4x10 breakout only');
// Table 2 leaves the 40G column blank for the third cage of each group (2, 4, 8, 10 ...)
// while its own text and Table 1 say all 36 run independent 40G. The cages stay 40G here
// because the sentence is explicit and repeated; the dash is recorded in the spec notes.

const h72 = hardwareOf('QFX10002-72Q');
ok(h72 && h72.length === 72, 'QFX10002-72Q: 72 network cages', h72 && String(h72.length));
ok(hundreds(h72 || []).length === 24, 'QFX10002-72Q: 24 cages accept a 100G QSFP28', String(hundreds(h72 || []).length));
ok(h72 && h72[71].cage === 'qsfp28' && h72[71].maxSpeedMbps === 100000,
  'QFX10002-72Q: port 71, the example Juniper configures, is a 100G cage');
ok(h72 && h72[70].speedCaps.join(',') === '40000', 'QFX10002-72Q: port 70 stops at 40G');

const h60 = hardwareOf('QFX10002-60C');
ok(h60 && h60.length === 60, 'QFX10002-60C: 60 network cages', h60 && String(h60.length));
ok(h60 && h60.every(function (h) { return h.cage === 'qsfp28' && h.maxSpeedMbps === 100000; }),
  'QFX10002-60C: every cage is QSFP28 and reaches 100G');
ok(h60 && h60.every(function (h) { return h.speedCaps.join(',') === '40000,100000'; }),
  'QFX10002-60C: every cage still auto-senses a 40G QSFP+');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
