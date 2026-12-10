'use strict';
// The 7060X5 series is six models on one data sheet; two land here. This suite pins the two 400G
// members, the names derived for them by the EOS rule, the maxima rows that are not per-port claims,
// and the three 800G/OSFP members that stay out (research/arista-7060x5-series-census.md §2-4).
//
// Sources (read 2026-12-09):
//   7060X5 Data Sheet 03-0059-24 - Ports cells and maxima rows p.6-7, Model Overview p.2, ordering p.10-15
//   7060X5 Quick Start Guide DOC-06886-02 - dimensions, power (the 793 W row the datasheet calls 799 W)
//   https://www.arista.com/en/um-eos/eos-ethernet-ports - multi-lane ports are Ethernet<port>/<lane>;
//     single-lane ports are one flat interface Ethernet<port>
const fs = require('fs');
const path = require('path');
const { Topology } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const ROOT = path.join(__dirname, '..');
const catalog = loadCatalog(path.join(ROOT, 'devices')).filter(function (s) { return !s.error; });
function sheetOf(model) {
  return catalog.filter(function (s) { return s.vendor === 'arista' && s.model === model; })[0];
}
function portsOf(spec) {
  const t = new Topology();
  const box = t.addDevice(spec, 'r1');
  return Array.from(box.interfaces.values());
}
function range(a, b) { const out = []; for (let i = a; i <= b; i++) out.push(i); return out; }
function names(ports) { return ports.map(function (p) { return p.name; }); }
function caps(p) { return (p.hardware.speedCaps || []).join(','); }
function slashed(a, b) { return range(a, b).map(function (n) { return 'Ethernet' + n + '/1'; }).join(','); }

section('7060DX5-32: 32 QSFP-DD cages by master lane, one flat SFP+');
{
  const s = sheetOf('7060DX5-32');
  ok(!!s, 'the 400G 1RU member is in the catalogue');
  if (s) {
    const ports = portsOf(s);
    ok(ports.length === 33, '32 cages plus one SFP+ and nothing else', String(ports.length));
    const cages = ports.filter(function (p) { return /^Ethernet\d+\/1$/.test(p.name); });
    ok(names(cages).join(',') === slashed(1, 32), 'the cages are Ethernet1/1 .. Ethernet32/1',
      names(cages).slice(-1).join(','));
    ok(cages.every(function (p) { return p.hardware.cage === 'qsfpdd' && p.speed === '400G'; }),
      'each is a 400G QSFP-DD');
    ok(cages.every(function (p) { return caps(p) === '400000,200000,100000'; }),
      'the ladder is the three modes the Model Overview names, 400/200/100G', caps(cages[0]));
    const flat = ports.filter(function (p) { return /^Ethernet\d+$/.test(p.name); });
    ok(names(flat).join(',') === 'Ethernet33', 'the single SFP+ is flat Ethernet33', names(flat).join(','));
    ok(flat.length === 1 && flat[0].hardware.cage === 'sfp+' && flat[0].speed === '10G'
      && caps(flat[0]) === '10000,1000', 'and it is a 10G/1G SFP+');
    ok((s.sources || []).some(function (u) { return /eos-ethernet-ports/.test(u); }),
      'the EOS naming rule that produces the slashes is in the sources');
    ok(/289 W \/ 799 W/.test(String(s.notes)) && /793 W/.test(String(s.notes)),
      'the notes carry the datasheet power row and the QSG conflict beside it');
    ok(/End of Sale/.test(String(s.notes)), 'and the sheet\'s "E" end-of-sale footnote');
  }
}

section('7060CX5-56D8: 56 QSFP100, then 8 QSFP-DD, then one flat SFP+');
{
  const s = sheetOf('7060CX5-56D8');
  ok(!!s, 'the 100G/400G 2RU member is in the catalogue');
  if (s) {
    const ports = portsOf(s);
    ok(ports.length === 65, '56 + 8 + 1 = 65 ports', String(ports.length));
    const access = ports.filter(function (p) { return /^Ethernet(?:[1-9]|[1-4]\d|5[0-6])\/1$/.test(p.name); });
    ok(access.length === 56 && names(access)[0] === 'Ethernet1/1' && names(access)[55] === 'Ethernet56/1',
      'the 56 QSFP100 cages are Ethernet1/1 .. Ethernet56/1', String(access.length));
    ok(access.every(function (p) { return p.hardware.cage === 'qsfp28' && p.speed === '100G'; }),
      'each QSFP100 is modelled as a 100G QSFP28 cage');
    ok(access.every(function (p) { return caps(p) === '100000,25000'; }),
      'and runs the 100G and 25G modes the Model Overview names', caps(access[0]));
    const up = ports.filter(function (p) { return p.hardware.cage === 'qsfpdd'; });
    ok(names(up).join(',') === slashed(57, 64), 'the 8 uplinks are Ethernet57/1 .. Ethernet64/1',
      names(up).join(','));
    ok(up.every(function (p) { return p.speed === '400G' && caps(p) === '400000,200000,100000'; }),
      'each uplink is a 400G QSFP-DD at 400/200/100G');
    const flat = ports.filter(function (p) { return /^Ethernet\d+$/.test(p.name); });
    ok(names(flat).join(',') === 'Ethernet65', 'the lone SFP+ is flat Ethernet65', names(flat).join(','));
    ok(/Max 50GbE/.test(String(s.notes)) && /recorded/.test(String(s.notes)),
      'the unexplained 50G/10G maxima are recorded, not read as per-port claims');
    ok(/2RU/.test(String(s.notes)) && /322 W \/ 818 W/.test(String(s.notes)),
      'and the notes carry the 2RU height and the power row');
  }
}

section('The family sibling is untouched, and the three 800G/OSFP members stay out');
{
  const s = sheetOf('7060DX5-64S');
  ok(!!s && portsOf(s).length === 66, 'the 7060DX5-64S is still the 64 cages + 2 SFP+ box');
  ['7060DX5-64E', '7060DX5-64', '7060PX5-64E'].forEach(function (model) {
    ok(!sheetOf(model), model + ' is not in the catalogue');
  });
  const census = fs.readFileSync(path.join(ROOT, 'research', 'arista-7060x5-series-census.md'), 'utf8');
  ok(/no 800G medium at all/.test(census), 'the census records that the media table has no 800G medium');
  ok(/OSFP is not a cage/.test(census), 'and names the missing OSFP cage as the PX5\'s second blocker');
  ok(/40000, 100000, 200000, 400000/.test(census), 'and quotes the QSFP-DD ladder it stops at');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
