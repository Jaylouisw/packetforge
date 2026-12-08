'use strict';
// The four Aruba CX 6200F rows in the catalogue each carry four SFP+ uplinks, and HPE says all four are
// "1/10G SFP ports" - one uplink group, not one 10G cage and three of something else.
//
//   HPE Aruba Networking CX 6200 Switch Series QuickSpecs, Technical Specifications:
//     JL724A  "24x ports 10/100/1000BASE-T Ports / 4x 1/10G SFP ports"
//     JL725A  "24x ports 10/100/1000BASE-T Class 4 PoE Ports, supporting up to 30W per port / 4x 1/10G SFP ports"
//     JL726A  "48x ports 10/100/1000BASE-T Ports / 4x 1/10G SFP ports"
//     JL727A  "48x ports 10/100/1000BASE-T Class 4 PoE Ports, supporting up to 30W per port / 4x 1/10G SFP ports"
//   https://www.hpe.com/us/en/collaterals/collateral.a00059762enw.html
//
// The catalogue had that right on the first uplink of each model and wrong on the rest: 1/1/25 (24-port
// rows) and 1/1/49 (48-port rows) carried speedCaps [1000, 10000] while their identical siblings carried
// [10000], so `speed 1000` on 1/1/26 answered "% 1/1/26 does not support 1G - it supports 10G". That is
// the residue of a per-model patch, the same defect class #1066 fixed on the 2930F. The specs also
// carried no sourceUrl at all; both files now record the QuickSpecs row for their own SKU.
// research/aruba-cx-6200f-uplink-speeds.md holds the evidence and the rows deliberately left alone.
const path = require('path');
const { Topology, Simulator, CliSession } = require('../engine');
const media = require('../engine/media');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const QS = 'https://www.hpe.com/us/en/collaterals/collateral.a00059762enw.html';
const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function specOf(model) {
  return catalog.filter(function (x) { return x.vendor === 'aruba' && x.model === model; })[0];
}

const ROWS = {
  'CX 6200F 24G 4SFP+': { sku: 'JL724A', first: 25, access: 24 },
  'CX 6200F 24G CL4 PoE 4SFP+': { sku: 'JL725A', first: 25, access: 24 },
  'CX 6200F 48G 4SFP+': { sku: 'JL726A', first: 49, access: 48 },
  'CX 6200F 48G CL4 PoE 4SFP+': { sku: 'JL727A', first: 49, access: 48 }
};

function uplinks(model) {
  const row = ROWS[model];
  const names = [0, 1, 2, 3].map(function (i) { return '1/1/' + (row.first + i); });
  const t = new Topology();
  const sw = t.addDevice(specOf(model), 'SW');
  return { t: t, sw: sw, names: names, ports: names.map(function (n) { return sw.interfaces.get(n); }) };
}

section('Every CX 6200F spec records where its uplink group comes from');
for (const model of Object.keys(ROWS)) {
  const s = specOf(model);
  ok(!!s, model + ': the model is in the catalogue');
  if (!s) continue;
  ok(s.sourceUrl === QS, model + ': sourceUrl is the CX 6200 QuickSpecs', s.sourceUrl);
  ok(String(s.notes).indexOf('4x 1/10G SFP ports') !== -1,
    model + ': the notes quote this SKU uplink row');
  ok(String(s.notes).indexOf(ROWS[model].sku) !== -1 && String(s.notes).indexOf(QS) !== -1,
    model + ': the notes name the SKU and the URL');
}

section('All four uplinks are SFP+ cages, and each declares 1G as well as 10G');
for (const model of Object.keys(ROWS)) {
  const u = uplinks(model);
  const badCage = [], badCaps = [], badMedia = [];
  u.ports.forEach(function (p, i) {
    const n = u.names[i];
    if (!p || p.cage !== 'sfp+') badCage.push(n + '=' + (p && p.cage));
    const caps = (p && p.hardware && p.hardware.speedCaps) || [];
    if (!(caps.indexOf(1000) !== -1 && caps.indexOf(10000) !== -1)) badCaps.push(n + '=' + JSON.stringify(caps));
    const offered = (p && p.hardware && p.hardware.media) || [];
    if (offered.indexOf('1000base-sx') === -1 || offered.indexOf('10gbase-sr') === -1) badMedia.push(n);
  });
  ok(badCage.length === 0, model + ': four uplinks, all sfp+' +
    (badCage.length ? ' (' + badCage.join(', ') + ')' : ''));
  ok(badCaps.length === 0, model + ': every uplink trains at 1G and 10G' +
    (badCaps.length ? ' (' + badCaps.join(', ') + ')' : ''));
  ok(badMedia.length === 0, model + ': every uplink offers a 1000BASE-SX and a 10GBASE-SR optic' +
    (badMedia.length ? ' (' + badMedia.join(', ') + ')' : ''));
}

section('The ladder is HPE 1/10G, not the cage default plus whatever fits');
for (const model of Object.keys(ROWS)) {
  const u = uplinks(model);
  const overWide = [];
  u.ports.forEach(function (p, i) {
    const caps = (p && p.hardware && p.hardware.speedCaps) || [];
    if (caps.indexOf(2500) !== -1 || caps.indexOf(25000) !== -1 || caps.indexOf(100) !== -1) {
      overWide.push(u.names[i] + '=' + JSON.stringify(caps));
    }
  });
  ok(overWide.length === 0, model + ': no 2.5G, 25G or 100M on an SFP+ uplink' +
    (overWide.length ? ' (' + overWide.join(', ') + ')' : ''));
}

section('The console accepts 1G on every uplink, and refuses what the cage cannot do');
for (const model of Object.keys(ROWS)) {
  const u = uplinks(model);
  const sim = new Simulator(u.t);
  const session = new CliSession(u.sw, u.t, sim);
  session.run('configure terminal');
  const refused = [], noTen = [], accepted25 = [];
  u.names.forEach(function (n) {
    session.run('interface ' + n);
    const one = session.run('speed 1000').output.join(' ');
    if (!/^Speed 1G on /.test(one)) refused.push(n + ': ' + one);
    const ten = session.run('speed 10000').output.join(' ');
    if (!/^Speed 10G on /.test(ten)) noTen.push(n + ': ' + ten);
    const bad = session.run('speed 2500').output.join(' ');
    if (!/does not support 2\.5G/.test(bad)) accepted25.push(n + ': ' + bad);
    session.run('speed auto');
    session.run('exit');
  });
  ok(refused.length === 0, model + ': speed 1000 is accepted on all four uplinks' +
    (refused.length ? ' (' + refused.join(' | ') + ')' : ''));
  ok(noTen.length === 0, model + ': speed 10000 is accepted on all four uplinks' +
    (noTen.length ? ' (' + noTen.join(' | ') + ')' : ''));
  ok(accepted25.length === 0, model + ': speed 2500 is refused with the 1/10G ladder printed' +
    (accepted25.length ? ' (' + accepted25.join(' | ') + ')' : ''));
}

section('The uplinks are interchangeable: a 1G optic lands in the last one as in the first');
for (const model of Object.keys(ROWS)) {
  const u = uplinks(model);
  const first = u.ports[0], last = u.ports[3];
  const optic = media.canMate(first.hardware, last.hardware, { mediaId: '1000base-sx' });
  ok(optic.ok === true, model + ': ' + u.names[0] + ' and ' + u.names[3] + ' meet over a 1000BASE-SX optic',
    optic.code + ': ' + optic.message);
  ok(optic.media.indexOf('1000base-sx') !== -1, model + ': the 1G optic stays on the pair menu',
    JSON.stringify(optic.media));
  const dac = media.canMate(first.hardware, last.hardware, { mediaId: 'dac-10g' });
  ok(dac.ok === true && dac.speedMbps === 10000, model + ': and over a 10G DAC at 10G',
    dac.code + ' ' + String(dac.speedMbps));
  const t = new Topology();
  const a = t.addDevice(specOf(model), 'A');
  const b = t.addDevice(specOf(model), 'B');
  const link = t.connect(a.id, u.names[3], b.id, u.names[u.names.length - 1], { mediaId: '1000base-sx' });
  ok(link && link.speedMbps === 1000, model + ': a run from ' + u.names[3] + ' comes up at 1G',
    link && String(link.speedMbps));
}

section('The access ports did not move: they are still 10/100/1000BASE-T');
for (const model of Object.keys(ROWS)) {
  const row = ROWS[model];
  const t = new Topology();
  const sw = t.addDevice(specOf(model), 'SW');
  const bad = [];
  ['1', String(row.access)].forEach(function (n) {
    const p = sw.interfaces.get('1/1/' + n);
    const caps = (p && p.hardware && p.hardware.speedCaps) || [];
    if (!p || p.cage !== 'rj45' || JSON.stringify(caps) !== JSON.stringify([10, 100, 1000])) {
      bad.push('1/1/' + n + '=' + (p && p.cage) + JSON.stringify(caps));
    }
  });
  ok(bad.length === 0, model + ': 1/1/1 and 1/1/' + row.access + ' are RJ-45 at 10/100/1000' +
    (bad.length ? ' (' + bad.join(', ') + ')' : ''));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
