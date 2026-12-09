'use strict';
// The 7050X4 series is eight models on one data sheet and five in the catalogue. This suite pins the
// five, the two names in the family that Arista prints (the 32S pair, Ethernet33/34), the rule that
// names every other cage, and the three members that stay out because the engine has no cage for
// them (research/arista-7050x4-series-census.md sections 2 and 3).
//
// Sources (read 2026-12-09):
//   7050X4 Data Sheet 03-0057-27 - Ports cells p.8-9, seven-speed ladder p.2, MACsec footnote 5 p.8
//   7050X4 Quick Look 11-0029-04 - per-model 400/200/100/50/40/25/10G maxima
//   https://www.arista.com/en/um-eos/eos-ethernet-ports - multi-lane ports are Ethernet<port>/<lane>;
//     single-lane ports are a single interface named Ethernet<port>
//   https://www.arista.com/en/qsg-7050x4-series/7050x4-series-overview - scope table, RU, power
//   https://www.arista.com/en/products/7050x4-series - the 48Y-4DF's 48 ports as "25G SFP28"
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

const MODELS = [
  { model: '7050DX4-32S', cages: [1, 32], cage: { conn: 'qsfpdd', speed: '400G',
      caps: '400000,200000,100000,50000,40000,25000,10000' }, pair: ['Ethernet33', 'Ethernet34'] },
  { model: '7050DX4M-32S', cages: [1, 32], cage: { conn: 'qsfpdd', speed: '400G',
      caps: '400000,200000,100000,50000,40000,25000,10000' }, pair: ['Ethernet33', 'Ethernet34'] },
  { model: '7050CX4-24D8', cages: [1, 24], cage: { conn: 'qsfp56', speed: '200G',
      caps: '200000,100000' }, second: { span: [25, 32], conn: 'qsfpdd', speed: '400G',
      caps: '400000,200000,100000,40000' }, pair: ['Ethernet33', 'Ethernet34'] },
  { model: '7050CX4M-48D8', cages: [1, 48], cage: { conn: 'qsfp28', speed: '100G',
      caps: '100000,50000,25000,10000' }, second: { span: [49, 56], conn: 'qsfpdd', speed: '400G',
      caps: '400000,200000,100000,40000' }, pair: ['Ethernet57', 'Ethernet58'] }
];

section('The four multi-group members: cages by master lane, SFP+ pair flat');
MODELS.forEach(function (m) {
  const s = sheetOf(m.model);
  console.log('  ' + m.model + ':');
  ok(!!s, 'the model is in the catalogue');
  if (!s) return;
  const ports = portsOf(s);
  const flat = names(ports).filter(function (n) { return /^Ethernet\d+$/.test(n); });
  ok(flat.join(',') === m.pair.join(','), 'the single-lane SFP+ pair is flat: ' + m.pair.join(' and '),
    flat.join(','));
  const cages = ports.filter(function (p) { return /^Ethernet\d+\/1$/.test(p.name); });
  const want = range(m.cages[0], m.cages[1]).map(function (n) { return 'Ethernet' + n + '/1'; });
  const first = cages.slice(0, want.length);
  ok(names(first).join(',') === want.join(','),
    'the access cages are ' + want[0] + ' .. ' + want[want.length - 1], names(first).slice(0, 2).join(','));
  ok(first.every(function (p) { return p.hardware.cage === m.cage.conn && p.speed === m.cage.speed; }),
    'every access cage is a ' + m.cage.conn + ' at ' + m.cage.speed);
  ok(first.every(function (p) { return caps(p) === m.cage.caps; }),
    'the access cage ladder is ' + m.cage.caps, first[0] && caps(first[0]));
  if (m.second) {
    const want2 = range(m.second.span[0], m.second.span[1]).map(function (n) { return 'Ethernet' + n + '/1'; });
    const up = cages.slice(want.length);
    ok(names(up).join(',') === want2.join(','),
      'the 400G uplinks are ' + want2[0] + ' .. ' + want2[want2.length - 1], names(up).slice(0, 2).join(','));
    ok(up.every(function (p) { return p.hardware.cage === m.second.conn && p.speed === m.second.speed
      && caps(p) === m.second.caps; }), 'each uplink is a 400G QSFP-DD at 400/200/100/40G');
  } else {
    ok(cages.length === want.length, 'no uplink group beyond the 32 cages', String(cages.length));
  }
  ok(ports.length === cages.length + 2, 'the box is cages + the pair and nothing else', String(ports.length));
  ok(ports.filter(function (p) { return p.hardware.cage === 'sfp+'; }).length === 2, 'exactly two SFP+ cages');
  ok((s.sources || []).some(function (u) { return /eos-ethernet-ports/.test(u); }),
    'the EOS naming rule that produces the slashes is in the sources');
});

section('7050X4-48Y-4DF: 48 flat single-lane access cages, then four 400G uplinks');
{
  const s = sheetOf('7050X4-48Y-4DF');
  ok(!!s, 'the 25G member is in the catalogue');
  if (s) {
    const ports = portsOf(s);
    const flat = ports.filter(function (p) { return /^Ethernet\d+$/.test(p.name); });
    ok(flat.length === 48, '48 flat access cages - a 25G SFP cage cannot be broken out', String(flat.length));
    ok(names(flat).join(',') === range(1, 48).map(function (n) { return 'Ethernet' + n; }).join(','),
      'and they are Ethernet1 .. Ethernet48');
    ok(flat.every(function (p) { return p.hardware.cage === 'sfp28' && p.speed === '25G'
      && caps(p) === '1000,10000,25000'; }), 'each is a 25G SFP28 taking 1G/10G/25G');
    const up = ports.filter(function (p) { return /^Ethernet\d+\/1$/.test(p.name); });
    ok(names(up).join(',') === range(49, 52).map(function (n) { return 'Ethernet' + n + '/1'; }).join(','),
      'the four 400G uplinks are Ethernet49/1 .. Ethernet52/1', names(up).join(','));
    ok(up.every(function (p) { return p.hardware.cage === 'qsfpdd' && p.speed === '400G'; }),
      'each uplink is a 400G QSFP-DD');
    ok(ports.length === 52, '52 ports and no SFP+ pair - this member prints none', String(ports.length));
    ok(/no SFP\+ pair/.test(String(s.notes)), 'the notes say the missing pair is the sheet, not an omission');
    ok(/single-lane/.test(String(s.notes)), 'and name the rule that keeps the access block flat');
  }
}

section('MACsec is a port set, and the notes carry it');
{
  const m = sheetOf('7050DX4M-32S');
  ok(!!m && /ports 1-8 and 25-32/.test(String(m.notes)),
    'the DX4M-32S notes name the 16 encrypted cages from datasheet footnote 5');
  const c = sheetOf('7050CX4M-48D8');
  ok(!!c && /MACsec ports 56/.test(String(c.notes)) && /2RU/.test(String(c.notes)),
    'the CX4M-48D8 notes carry all 56 cages as MACsec and the 2RU height');
  ok(!!m && /LIC-FIX-3-MACSEC/.test(String(m.notes)), 'and the licence that turns it on');
}

section('The three members the engine cannot name stay out, and say why');
{
  ['7050PX4-32S', '7050SDX4-48D8', '7050SPX4-48D8'].forEach(function (model) {
    ok(!sheetOf(model), model + ' is not in the catalogue');
  });
  const census = require('fs').readFileSync(path.join(ROOT, 'research', 'arista-7050x4-series-census.md'), 'utf8');
  ['osfp', 'sfpdd', 'dsfp'].forEach(function (cage) {
    ok(census.indexOf(cage) !== -1, 'the census names the unmodelled ' + cage + ' cage as the blocker');
  });
  ok(/presents as RJ45 copper/.test(census), 'and records what the gate says when one is tried');
  ok(/show interfaces status/.test(census), 'and the capture that would settle the SFP-DD/DSFP names');
  const dn = sheetOf('7050DX4-32S');
  ok(!!dn && /Ethernet33/.test(String(dn.notes)) && /release notes/.test(String(dn.notes)),
    'and the one vendor-printed name in the family is cited where the pair is modelled');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
