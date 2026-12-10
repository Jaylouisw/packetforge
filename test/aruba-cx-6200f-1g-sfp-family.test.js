'use strict';
// The five CX 6200F "4SFP" rows: the 1G-SFP uplink variants of the 24- and 48-port panels
// (S0M81A/S0M82A/S0M83A/S0M84A/S0M85A) and their TAA twins (S0G13A-S0G17A).
//
// The field that separates them from the JL724A-JL728B rows already in the catalogue is the
// missing plus in the model name. HPE sells these as "4SFP", and three HPE documents say the
// same thing three ways:
//
//   QuickSpecs, Technical Specifications  "24x ports 10/100/1000BASE-T Ports / 4x 100M/1G SFP ports"
//   QuickSpecs, Configuration             "Min=0 Max = 4 SFP 1G Transceiver"
//   IGSG, front-panel footnote            "S0M81A and S0G13A have 4p 1G SFP ports" (per pair)
//   VSF Guide                             reserved 25/26 on the 24-port rows, 49/50 on the 48-port rows
//
// research/aruba-cx-6200f-1g-sfp-family.md holds the evidence and the S0G17A alias correction.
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
const VSF = 'https://arubanetworking.hpe.com/techdocs/AOS-CX/10.17/PDF/vsf.pdf';
const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function specOf(model) {
  return catalog.filter(function (x) { return x.vendor === 'aruba' && x.model === model; })[0];
}
const ROWS = [
  { model: 'CX 6200F 24G 4SFP (S0M81A)', sku: 'S0M81A', taa: 'S0G13A', copper: 24, poe: 0 },
  { model: 'CX 6200F 24G CL4 PoE 4SFP 370W (S0M82A)', sku: 'S0M82A', taa: 'S0G14A', copper: 24, poe: 370 },
  { model: 'CX 6200F 48G 4SFP (S0M83A)', sku: 'S0M83A', taa: 'S0G15A', copper: 48, poe: 0 },
  { model: 'CX 6200F 48G CL4 PoE 4SFP 370W (S0M84A)', sku: 'S0M84A', taa: 'S0G16A', copper: 48, poe: 370 },
  { model: 'CX 6200F 48G CL4 PoE 4SFP 740W (S0M85A)', sku: 'S0M85A', taa: 'S0G17A', copper: 48, poe: 740 }
];

section('Five rows, each sourced and each carrying its own TAA twin');
ROWS.forEach(function (r) {
  const s = specOf(r.model);
  ok(!!s, r.sku + ': ' + r.model + ' is in the catalogue');
  if (!s) return;
  ok(s.vendor === 'aruba' && s.category === 'l3-switch', r.sku + ': an Aruba L3 switch');
  ok(s.sourceUrl === QS, r.sku + ': sourceUrl is the CX 6200 QuickSpecs', s.sourceUrl);
  ok((s.aliases || []).indexOf(r.sku) !== -1, r.sku + ': the SKU is an alias');
  ok((s.aliases || []).indexOf(r.taa) !== -1, r.sku + ': the TAA twin ' + r.taa + ' is an alias of the same panel');
  ok((s.sources || []).indexOf(IGSG) !== -1, r.sku + ': the sources list the Installation Guide footnote');
  ok((s.sources || []).indexOf(VSF) !== -1, r.sku + ': and the VSF guide that fixes the numbering');
});

section('Every panel is copper 1..N, then four 100M/1G SFP cages');
ROWS.forEach(function (r) {
  const t = new Topology();
  const sw = t.addDevice(specOf(r.model), 'SW');
  ok(sw.interfaces.size === r.copper + 4, r.sku + ': ' + (r.copper + 4) + ' ports in all', String(sw.interfaces.size));
  const bad = [];
  for (let n = 1; n <= r.copper; n++) {
    const p = sw.interfaces.get('1/1/' + n);
    if (!p) { bad.push(n + ':missing'); continue; }
    if (p.hardware.cage !== 'rj45') bad.push(n + ':cage=' + p.hardware.cage);
    if ((p.hardware.speedCaps || []).join(',') !== '10,100,1000') bad.push(n + ':caps=' + p.hardware.speedCaps);
    if (r.poe) {
      if (p.hardware.poeOut !== 30) bad.push(n + ':poe=' + p.hardware.poeOut);
    } else if (p.hardware.poeOut) {
      bad.push(n + ':poe=' + p.hardware.poeOut);
    }
  }
  ok(bad.length === 0, r.sku + ': 1-' + r.copper + ' are 10/100/1000BASE-T RJ45'
    + (r.poe ? ' at 30 W' : ' with no PoE'), bad.slice(0, 6).join(' '));
  const cages = [];
  for (let n = r.copper + 1; n <= r.copper + 4; n++) {
    const p = sw.interfaces.get('1/1/' + n);
    if (!p) { cages.push(n + ':missing'); continue; }
    if (p.hardware.cage !== 'sfp') cages.push(n + ':cage=' + p.hardware.cage);
    if (p.hardware.maxSpeedMbps !== 1000) cages.push(n + ':maxSpeed=' + p.hardware.maxSpeedMbps);
    if ((p.hardware.speedCaps || []).join(',') !== '100,1000') cages.push(n + ':caps=' + p.hardware.speedCaps);
    if (p.hardware.poeOut) cages.push(n + ':poe=' + p.hardware.poeOut);
  }
  ok(cages.length === 0, r.sku + ': ' + (r.copper + 1) + '-' + (r.copper + 4) + ' are 100M/1G SFP cages, not SFP+ and not PSE',
    cages.join(' '));
  ok(!sw.interfaces.has('1/1/' + (r.copper + 5)), r.sku + ': there is no fifth cage');
});

section('The 4SFP rows are not the 4SFP+ rows: no cage here takes 10G');
ROWS.forEach(function (r) {
  const s = specOf(r.model);
  const wide = (s.interfaces || []).filter(function (i) { return (i.speedCaps || []).indexOf(10000) !== -1; });
  ok(wide.length === 0, r.sku + ': no cage declares 10G');
  ok(JSON.stringify(s.aliases).indexOf('JL7') === -1, r.sku + ': no SFP+ SKU is aliased onto this spec');
});
{
  const sfpPlus = specOf('CX 6200F 48G CL4 PoE 4SFP+ 740W');
  ok(!!sfpPlus, 'the JL728A row is still in the catalogue');
  ok((sfpPlus.aliases || []).indexOf('S0G17A') === -1,
    'JL728A no longer claims S0G17A - the guide says S0G17A has 4p 1G SFP ports');
  ok((sfpPlus.aliases || []).indexOf('S0M90A') !== -1, 'JL728A keeps S0M90A, the true 4SFP+ TAA twin');
  const plusCages = (sfpPlus.interfaces || []).filter(function (i) { return i.connector === 'sfp+'; });
  ok(plusCages.length === 4 && plusCages.every(function (i) { return (i.speedCaps || []).join(',') === '1000,10000'; }),
    'and JL728A still declares 1/10G on all four of its cages');
}

section('PoE budgets and the arithmetic each one buys');
ROWS.forEach(function (r) {
  const s = specOf(r.model);
  if (!r.poe) {
    ok(!s.poe, r.sku + ': no poe block on a non-PoE row');
    ok((s.capabilities || []).indexOf('poe-pse') === -1, r.sku + ': and no poe-pse capability');
    return;
  }
  ok(s.poe && s.poe.budgetW === r.poe, r.sku + ': ' + r.poe + ' W budget', s.poe && String(s.poe.budgetW));
  ok(s.poe && s.poe.sourceUrl === QS, r.sku + ': the budget is sourced to the QuickSpecs');
  const caps = s.capabilities || [];
  ok(caps.indexOf('poe-pse') !== -1, r.sku + ': claims poe-pse');
  ok(caps.indexOf('802.3af') !== -1 && caps.indexOf('802.3at') !== -1, r.sku + ': af and at, nothing newer');
  ok(caps.indexOf('802.3bt') === -1, r.sku + ': not a 60 W PSE');
});

section('The console offers 100M and 1G on a cage, and refuses 2.5G and 10G');
{
  const t = new Topology();
  const sw = t.addDevice(specOf('CX 6200F 24G 4SFP (S0M81A)'), 'SW');
  const s = new CliSession(sw, t, new Simulator(t));
  s.run('configure terminal');
  s.run('interface 1/1/25');
  ok(/^Speed 1G on /.test(s.run('speed 1000').output.join(' ')), '1/1/25 takes 1G');
  ok(/^Speed 100M on /.test(s.run('speed 100').output.join(' ')), '1/1/25 takes 100M - HPE calls the cage 100M/1G');
  ok(/does not support 10G/.test(s.run('speed 10000').output.join(' ')), '1/1/25 refuses 10G');
  ok(/does not support 2\.5G/.test(s.run('speed 2500').output.join(' ')), '1/1/25 refuses 2.5G');
  s.run('speed auto'); s.run('exit');
  s.run('interface 1/1/1');
  ok(/does not support 100M/.test(s.run('speed 100').output.join(' ')) === false,
    'and the copper port still runs 100M as a 10/100/1000BASE-T port');
  s.run('speed auto');
}

section('A 1000BASE-SX optic joins two of these cages');
{
  const t = new Topology();
  const a = t.addDevice(specOf('CX 6200F 24G CL4 PoE 4SFP 370W (S0M82A)'), 'A');
  const b = t.addDevice(specOf('CX 6200F 48G 4SFP (S0M83A)'), 'B');
  const m = media.canMate(a.interfaces.get('1/1/28').hardware, b.interfaces.get('1/1/52').hardware,
    { mediaId: '1000base-sx' });
  ok(m.ok === true && m.speedMbps === 1000, '1G optics at both ends', m.code);
  const ten = media.canMate(a.interfaces.get('1/1/28').hardware, b.interfaces.get('1/1/52').hardware,
    { mediaId: '10gbase-sr' });
  ok(a.interfaces.get('1/1/28').hardware.media.indexOf('10gbase-sr') === -1,
    'and a 10G optic is not even offered on a 100M/1G cage');
  ok(ten.ok === false || ten.speedMbps !== 10000, 'a 10G optic cannot run at 10G here', ten.code);
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
