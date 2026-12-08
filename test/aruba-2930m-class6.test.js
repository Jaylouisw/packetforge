'use strict';
// The two 802.3bt Class 6 2930M SKUs: R0M67A (40G 8 Smart Rate) and R0M68A (24 Smart Rate).
//
//   QuickSpecs a00004551enw (rev 28): R0M67A p.23-24, R0M68A p.27-28. Installation Guide
//   igsg_2930M Table 3 for the panel counts and footnotes 3-5 (R0M67A Smart Rate is
//   1G/2.5G/5G/10G, R0M68A is 1G/2.5G/5G with no 10G, and 10/100/1000 PoE ports take 60 W).
//   ArubaOS-Switch 16.11 MCG, "802.3bt support": only these two 2930M models, Class 6, up to
//   60 W per port, 1440 W total needs 2x JL087A.
//
// The panels are the JL323A and JL324A panels; what changes is the class behind every socket
// (60 W instead of 30 W) and the PoE ceiling that comes with it.
const path = require('path');
const { Topology, CliSession, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices'));
const CASES = [
  { model: '2930M 40G 8 HPE Smart Rate PoE Class 6 1-slot', alias: 'R0M67A',
    copper: 36, combo: 37, sr: 8, cages: 4, budget: 740, top: 10000 },
  { model: '2930M 24 HPE Smart Rate PoE Class 6 1-slot', alias: 'R0M68A',
    copper: 0, combo: 0, sr: 24, cages: 0, budget: 740, top: 5000 }
];

function get(model) {
  return catalog.filter(function (s) { return s.vendor === 'aruba' && s.model === model; })[0];
}
function run(model) {
  const spec = get(model);
  const topo = new Topology();
  const sw = topo.addDevice(spec, 'SW');
  const cli = new CliSession(sw, topo, new Simulator(topo));
  cli.run('configure terminal');
  return { spec: spec, sw: sw, cli: cli,
    say: function (cmd) { return (cli.run(cmd).output || []).map(String).join(' '); } };
}

for (const k of CASES) {
  const label = k.alias + ' (' + k.model + ')';
  section(label);
  const spec = get(k.model);
  ok(!!spec, 'aruba/' + k.model + ' exists');
  if (!spec) continue;
  ok((spec.aliases || []).indexOf(k.alias) !== -1, k.alias + ' is searchable as an alias');
  ok(spec.category === 'l3-switch', 'it is catalogued as an L3 switch', spec.category);

  const ports = [...run(k.model).sw.interfaces.values()];
  const rj = ports.filter(function (p) { return p.name.indexOf('-sfp') === -1; });
  const cages = ports.filter(function (p) { return p.name.indexOf('-sfp') !== -1; });
  const wantRj = k.copper + k.cages + k.sr;
  ok(rj.length === wantRj, wantRj + ' RJ-45 positions (' + k.copper + ' copper + ' + k.cages +
    ' combo + ' + k.sr + ' Smart Rate)', String(rj.length));
  ok(cages.length === k.cages, k.cages + ' SFP halves, one per combo position', String(cages.length));

  section('The panel ships with one empty uplink slot, so no cage is modelled there');
  ok(!run(k.model).sw.interfaces.has('A1'), 'no A1');
  ok(!run(k.model).sw.interfaces.has('B1'), 'one module slot, so no B group');
}

section('R0M67A keeps the JL323A panel: 36 copper, 4 combo, 8 Smart Rate');
{
  const sw = run(CASES[0].model).sw;
  const bad = [];
  for (let n = 1; n <= 36; n++) {
    const p = sw.interfaces.get(String(n));
    if (!p) { bad.push(n + ':missing'); continue; }
    if (p.hardware.cage !== 'rj45' || p.speed !== '1G') bad.push(n + ':' + p.hardware.cage + '/' + p.speed);
  }
  ok(bad.length === 0, 'ports 1-36 are 1G RJ-45', bad.join(' '));
  const sr = [41, 44, 45, 48].map(function (n) { return sw.interfaces.get(String(n)); });
  ok(sr.every(function (p) { return p && (p.hardware.speedCaps || []).join(',') === '100,1000,2500,5000,10000'; }),
    'ports 41-48 take 100M/1G/2.5G/5G/10G',
    sr.map(function (p) { return p && p.hardware.speedCaps; }).join(' | '));
}

section('R0M68A keeps the JL324A panel: 24 Smart Rate, 100M-5G, no 10G');
{
  const sw = run(CASES[1].model).sw;
  const bad = [];
  for (let n = 1; n <= 24; n++) {
    const p = sw.interfaces.get(String(n));
    if (!p) { bad.push(n + ':missing'); continue; }
    if (p.hardware.cage !== 'rj45') bad.push(n + ':cage=' + p.hardware.cage);
    if ((p.hardware.speedCaps || []).join(',') !== '100,1000,2500,5000') bad.push(n + ':caps=' + p.hardware.speedCaps);
  }
  ok(bad.length === 0, 'every position is 100M/1G/2.5G/5G copper with no 10G', bad.join(' '));
  ok(!sw.interfaces.has('25'), 'there is no port 25');
  ok(!sw.interfaces.has('1-sfp'), 'and no combo cage on this panel');
}

section('A combo position is one number, two sockets, and they point at each other');
{
  const sw = run(CASES[0].model).sw;
  const bad = [];
  for (let n = 37; n <= 40; n++) {
    const cu = sw.interfaces.get(String(n)), sf = sw.interfaces.get(n + '-sfp');
    if (!cu || !sf) { bad.push(n + ':missing'); continue; }
    if (cu.comboWith !== n + '-sfp' || sf.comboWith !== String(n)) bad.push(n + ':not-paired');
    if (cu.hardware.cage !== 'rj45' || sf.hardware.cage !== 'sfp') bad.push(n + ':wrong-cage');
    if ((sf.hardware.speedCaps || []).join(',') !== '100,1000') bad.push(n + ':sfp-caps=' + sf.hardware.speedCaps);
    if (sf.hardware.poeOut) bad.push(n + ':sfp-sources');
    if (cu.hardware.poeOut !== 60) bad.push(n + ':cu=' + cu.hardware.poeOut);
  }
  ok(bad.length === 0, 'ports 37-40 are RJ45/SFP combos, 60 W on copper, nothing on the cage',
    bad.join(' '));
}

section('PoE: 60 W on every RJ-45, 740 W from the single supply, 802.3bt claimed');
for (const k of CASES) {
  const r = run(k.model);
  const spec = r.spec;
  const rj = [...r.sw.interfaces.values()].filter(function (p) { return p.name.indexOf('-sfp') === -1; });
  const pse = rj.filter(function (p) { return p.hardware.poeOut; });
  ok(spec.poe && spec.poe.budgetW === k.budget, k.alias + ': budget is ' + k.budget + ' W',
    spec.poe && String(spec.poe.budgetW));
  ok(pse.length === rj.length, k.alias + ': every RJ-45 position is a PSE port', pse.length + '/' + rj.length);
  ok(pse.every(function (p) { return p.hardware.poeOut === 60; }), k.alias + ': 60 W per port (Class 6)',
    pse.map(function (p) { return p.name + ':' + p.hardware.poeOut; }).join(' '));
  const caps = spec.capabilities || [];
  ok(caps.indexOf('802.3bt') !== -1, k.alias + ': it claims 802.3bt');
  ok(caps.indexOf('802.3at') !== -1 && caps.indexOf('802.3af') !== -1, k.alias + ': and the two older standards');
  const classified = (spec.interfaces || []).filter(function (i) { return i.poeOut; });
  ok(classified.length === rj.length, k.alias + ': the raw spec marks all ' + rj.length + ' sockets',
    String(classified.length));
  ok(classified.every(function (i) { return i.poeOutClass === 'PoE++'; }), k.alias + ': each one is classed PoE++');
  ok(60 * rj.length > k.budget, k.alias + ': the panel alone can outdraw one supply (' + 60 * rj.length + ' W)');
}

section('CLI: the speed ladder a lab would try, on the port that has it');
{
  const c = run(CASES[0].model);
  c.cli.run('interface 41');
  ok(/^Speed 10G/.test(c.say('speed 10000')), 'R0M67A port 41 takes 10G', c.say('speed 10000'));
  ok(/^Speed 5G/.test(c.say('speed 5000')), 'and 5G', c.say('speed 5000'));
  c.cli.run('interface 1');
  ok(/does not support 2.5G/.test(c.say('speed 2500')), 'R0M67A port 1 refuses 2.5G', c.say('speed 2500'));
  c.cli.run('interface 37');
  ok(/^Speed 1G/.test(c.say('speed 1000')), 'the combo copper half takes 1G');
  c.cli.run('interface 37-sfp');
  ok(/does not support 10G/.test(c.say('speed 10000')), 'the combo cage refuses 10G', c.say('speed 10000'));
}
{
  const c = run(CASES[1].model);
  c.cli.run('interface 1');
  ok(/^Speed 5G/.test(c.say('speed 5000')), 'R0M68A port 1 takes 5G', c.say('speed 5000'));
  ok(/does not support 10G/.test(c.say('speed 10000')), 'R0M68A refuses 10G on every port', c.say('speed 10000'));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
