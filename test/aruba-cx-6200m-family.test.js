'use strict';
// The five HPE Aruba Networking CX 6200M SKUs, and the two places their panel differs from the 6200F
// siblings already in the catalogue.
//
//   HPE Aruba Networking CX 6200 Switch Series QuickSpecs, a00059762enw:
//     R8Q67A  "24x ports 10/100/1000BASE-T Ports / 4x 1G/10G SFP ports (2x LRM; 2x LRM/MACSec 256)"
//     R8Q68A  "24x ports 10/100/1000BASE-T Class 4 PoE Ports, supporting up to 30W per port / 4x 1G/10G
//              SFP ports"  - "Supported PSUs JL086A JL087A / Max PoE Power: 740W"
//     R8Q69A  "48x ports 10/100/1000BASE-T Ports / 4x 1G/10G SFP ports"
//     R8Q70A  "48x ports 10/100/1000BASE-T Class 4 PoE Ports, supporting up to 30W per port" -
//             "Max PoE Power: 1440W"
//     R8Q71A  "36x ports 10/100/1000BASE-T Class 6 PoE" + "12x ports 100M/1G/2.5G/5G Smart Rate Class 6
//              PoE" - "Max PoE Power: 1440 W", and the MACsec note "for downlink ports ... only on
//              ports 37-48 (SR5 ports)"
//   HPE Aruba Networking CX 6200F/M Installation and Getting Started Guide, "Table 4: Network Ports for
//   6200M switches", prints the same census as a table (36 / 12 / - / 4 and so on).
//   https://www.hpe.com/us/en/collaterals/collateral.a00059762enw.html
//   https://arubanetworking.hpe.com/techdocs/hardware/switches/6200/IGSG/Aruba_6200_IGSG.pdf
//
// Two traps the rows carry: the 36G 12SR5 is not 48x 1G (twelve of its ports are 100M-5G Smart Rate,
// numbered 37-48, and nothing on the panel runs 10G copper), and HPE's PoE maxima are two-supply
// figures for a box that ships with no supply at all. research/aruba-cx-6200m-census.md holds the
// evidence and the rows left out.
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
const IGSG = 'https://arubanetworking.hpe.com/techdocs/hardware/switches/6200/IGSG/Aruba_6200_IGSG.pdf';
const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function specOf(model) {
  return catalog.filter(function (x) { return x.vendor === 'aruba' && x.model === model; })[0];
}

const ROWS = {
  'CX 6200M 24G 4SFP+': { sku: 'R8Q67A', access: 24, sr5: 0, budget: 0, watts: 0 },
  'CX 6200M 24G CL4 PoE 4SFP+': { sku: 'R8Q68A', access: 24, sr5: 0, budget: 740, watts: 30 },
  'CX 6200M 48G 4SFP+': { sku: 'R8Q69A', access: 48, sr5: 0, budget: 0, watts: 0 },
  'CX 6200M 48G CL4 PoE 4SFP+': { sku: 'R8Q70A', access: 48, sr5: 0, budget: 1440, watts: 30 },
  'CX 6200M 36G 12SR5 CL6 PoE 4SFP+': { sku: 'R8Q71A', access: 48, sr5: 12, budget: 1440, watts: 60 }
};

function build(model) {
  const t = new Topology();
  const sw = t.addDevice(specOf(model), 'SW');
  const spec = specOf(model);
  return { t: t, sw: sw, spec: spec, first: ROWS[model].access + 1 };
}

section('All five 6200M SKUs are in the catalogue, each with its own sourced row');
for (const model of Object.keys(ROWS)) {
  const k = ROWS[model];
  const s = specOf(model);
  ok(!!s, model + ': present');
  if (!s) continue;
  ok(s.vendor === 'aruba' && s.category === 'l3-switch', model + ': an Aruba L3 switch');
  ok(s.sourceUrl === QS, model + ': sourceUrl is the CX 6200 QuickSpecs', s.sourceUrl);
  ok(String(s.notes).indexOf(k.sku) !== -1, model + ': the notes name ' + k.sku);
  ok(String(s.notes).indexOf(QS) !== -1, model + ': the notes record the QuickSpecs URL');
  ok((s.sources || []).indexOf(IGSG) !== -1, model + ': the sources list the Installation Guide table',
    JSON.stringify(s.sources));
}

section('The panel: access ports first, four SFP+ cages at the end');
for (const model of Object.keys(ROWS)) {
  const k = ROWS[model];
  const r = build(model);
  const missing = [], badUplink = [];
  for (let n = 1; n <= k.access; n++) {
    if (!r.sw.interfaces.has('1/1/' + n)) missing.push(String(n));
  }
  ok(missing.length === 0, model + ': all ' + k.access + ' access ports exist',
    missing.slice(0, 5).join(','));
  for (let i = 0; i < 4; i++) {
    const n = k.access + 1 + i;
    const p = r.sw.interfaces.get('1/1/' + n);
    if (!p) { badUplink.push(n + ':missing'); continue; }
    if (p.hardware.cage !== 'sfp+') badUplink.push(n + ':cage=' + p.hardware.cage);
    const caps = p.hardware.speedCaps || [];
    if (caps.indexOf(1000) === -1 || caps.indexOf(10000) === -1) badUplink.push(n + ':caps=' + caps.join(','));
  }
  ok(badUplink.length === 0, model + ': 1/1/' + (k.access + 1) + '-1/1/' + (k.access + 4) +
    ' are 1G/10G SFP+ cages', badUplink.join(' '));
  ok(!r.sw.interfaces.has('1/1/' + (k.access + 5)), model + ': there is no fifth cage');
  ok(r.sw.interfaces.size === k.access + 4, model + ': exactly ' + (k.access + 4) + ' ports',
    String(r.sw.interfaces.size));
}

section('The 36G 12SR5 is two panels in one row: 1-36 at 1G, 37-48 Smart Rate to 5G');
{
  const r = build('CX 6200M 36G 12SR5 CL6 PoE 4SFP+');
  const bad1g = [], badSr = [];
  for (let n = 1; n <= 36; n++) {
    const p = r.sw.interfaces.get('1/1/' + n);
    if (!p) { bad1g.push(n + ':missing'); continue; }
    if (p.hardware.cage !== 'rj45') bad1g.push(n + ':cage=' + p.hardware.cage);
    if ((p.hardware.speedCaps || []).join(',') !== '10,100,1000') bad1g.push(n + ':caps=' + p.hardware.speedCaps);
  }
  ok(bad1g.length === 0, 'ports 1-36 are 10/100/1000BASE-T', bad1g.join(' '));
  for (let n = 37; n <= 48; n++) {
    const p = r.sw.interfaces.get('1/1/' + n);
    if (!p) { badSr.push(n + ':missing'); continue; }
    if (p.hardware.cage !== 'rj45') badSr.push(n + ':cage=' + p.hardware.cage);
    if ((p.hardware.speedCaps || []).join(',') !== '100,1000,2500,5000') badSr.push(n + ':caps=' + p.hardware.speedCaps);
  }
  ok(badSr.length === 0, 'ports 37-48 are 100M/1G/2.5G/5G Smart Rate with no 10G', badSr.join(' '));
  ok(!r.sw.interfaces.has('1/1/36-sfp'), 'and no combo cages hiding behind them');
}

section('PoE: 30 W Class 4 or 60 W Class 6, and the published budget on the model');
for (const model of Object.keys(ROWS)) {
  const k = ROWS[model];
  const r = build(model);
  const rj = [...r.sw.interfaces.values()].filter(function (p) { return p.name.indexOf('1/1/') === 0 && p.hardware.cage === 'rj45'; });
  const pse = rj.filter(function (p) { return p.hardware.poeOut; });
  if (k.budget) {
    ok(r.spec.poe && r.spec.poe.budgetW === k.budget, model + ': budget is ' + k.budget + ' W',
      r.spec.poe && String(r.spec.poe.budgetW));
    ok(pse.length === rj.length, model + ': every RJ-45 sources power', pse.length + '/' + rj.length);
    ok(pse.every(function (p) { return p.hardware.poeOut === k.watts; }),
      model + ': ' + k.watts + ' W on every RJ-45',
      pse.map(function (p) { return p.name + ':' + p.hardware.poeOut; }).join(' '));
  } else {
    ok(!r.spec.poe, model + ': no poe block, since HPE sells it with the non-PoE JL085A');
    ok(pse.length === 0, model + ': no port sources power', String(pse.length));
  }
  const cages = r.sw.interfaces.get('1/1/' + (k.access + 1));
  ok(!cages.hardware.poeOut, model + ': the SFP+ cages are not PSE ports');
}

section('The standards declared are the ones the row names');
{
  const cl4 = ['CX 6200M 24G CL4 PoE 4SFP+', 'CX 6200M 48G CL4 PoE 4SFP+'];
  for (const model of cl4) {
    const caps = specOf(model).capabilities || [];
    ok(caps.indexOf('poe-pse') !== -1, model + ': claims poe-pse');
    ok(caps.indexOf('802.3af') !== -1 && caps.indexOf('802.3at') !== -1, model + ': and af/at only');
    ok(caps.indexOf('802.3bt') === -1, model + ': nothing here is a 60 W PSE');
  }
  const cl6 = specOf('CX 6200M 36G 12SR5 CL6 PoE 4SFP+').capabilities || [];
  ok(cl6.indexOf('802.3bt') !== -1, 'R8Q71A: claims 802.3bt Class 6');
  ok(cl6.indexOf('802.3af') !== -1 && cl6.indexOf('802.3at') !== -1,
    'R8Q71A: and the classes a Type 3 PSE still funds');
}

section('The console offers each port the ladder its row states');
{
  const r = build('CX 6200M 48G CL4 PoE 4SFP+');
  const sim = new Simulator(r.t);
  const s = new CliSession(r.sw, r.t, sim);
  s.run('configure terminal');
  s.run('interface 1/1/49');
  ok(/^Speed 1G on /.test(s.run('speed 1000').output.join(' ')), '48G: 1G is accepted on an uplink');
  ok(/^Speed 10G on /.test(s.run('speed 10000').output.join(' ')), '48G: 10G is accepted on an uplink');
  s.run('speed auto'); s.run('exit');
  s.run('interface 1/1/48');
  ok(/does not support 2\.5G/.test(s.run('speed 2500').output.join(' ')), '48G: 2.5G is refused on a 1G port');
  s.run('speed auto'); s.run('exit');

  const r2 = build('CX 6200M 36G 12SR5 CL6 PoE 4SFP+');
  const s2 = new CliSession(r2.sw, r2.t, new Simulator(r2.t));
  s2.run('configure terminal');
  s2.run('interface 1/1/37');
  ok(/^Speed 5G on /.test(s2.run('speed 5000').output.join(' ')), '12SR5: 5G is accepted on 1/1/37');
  ok(/^Speed 2\.5G on /.test(s2.run('speed 2500').output.join(' ')), '12SR5: 2.5G is accepted on 1/1/37');
  ok(/does not support 10G/.test(s2.run('speed 10000').output.join(' ')), '12SR5: 10G is refused on 1/1/37');
  s2.run('speed auto'); s2.run('exit');
  s2.run('interface 1/1/1');
  ok(/does not support 2\.5G/.test(s2.run('speed 2500').output.join(' ')), '12SR5: 2.5G is refused on 1/1/1');
}

section('Two 6200M boxes cable to each other over 1G, 10G and 5G copper');
{
  const a = new Topology();
  const x = a.addDevice(specOf('CX 6200M 48G CL4 PoE 4SFP+'), 'X');
  const y = a.addDevice(specOf('CX 6200M 48G CL4 PoE 4SFP+'), 'Y');
  const optic = media.canMate(x.interfaces.get('1/1/49').hardware, y.interfaces.get('1/1/52').hardware,
    { mediaId: '1000base-sx' });
  ok(optic.ok === true, 'the first and last uplink meet over a 1000BASE-SX optic', optic.code);
  const dac = media.canMate(x.interfaces.get('1/1/49').hardware, y.interfaces.get('1/1/49').hardware,
    { mediaId: 'dac-10g' });
  ok(dac.ok === true && dac.speedMbps === 10000, 'and over a 10G DAC at 10G', dac.code + ' ' + String(dac.speedMbps));

  const b = new Topology();
  const p = b.addDevice(specOf('CX 6200M 36G 12SR5 CL6 PoE 4SFP+'), 'P');
  const q = b.addDevice(specOf('CX 6200M 36G 12SR5 CL6 PoE 4SFP+'), 'Q');
  const copper = media.canMate(p.interfaces.get('1/1/40').hardware, q.interfaces.get('1/1/40').hardware,
    { mediaId: '5gbase-t' });
  ok(copper.ok === true, 'two Smart Rate ports meet over 5GBASE-T', copper.code + ': ' + copper.message);
  const slow = media.canMate(p.interfaces.get('1/1/1').hardware, q.interfaces.get('1/1/40').hardware,
    { mediaId: '5gbase-t' });
  ok(slow.ok === true && slow.speedMbps === 1000,
    'a 1G port on the same cable brings the run up at 1G, not 5G', slow.code + ' ' + String(slow.speedMbps));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
