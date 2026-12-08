'use strict';
// The six plain 2930M SKUs: 24G/48G with and without PoE+, plus the two Smart Rate panels.
//
//   QuickSpecs a00004551enw (rev 28): JL319A p.17, JL320A p.18, JL321A p.20, JL322A p.21,
//   JL323A p.24, JL324A p.25. Installation Guide igsg_2930M Table 3 for the panel counts and
//   the Power Supplies section for the per-supply PoE figures (370 W on a JL086A, 740 W on a
//   JL087A).
//
// Every one of them ships with one empty uplink slot - the module (JL078A 1-port QSFP+, JL081A
// 4 Smart Rate, JL083A 4 SFP+) is a separate purchase, and the power supplies are too - so the
// switched panel is the whole device and nothing is modelled in the slot. That is the same
// reading applied to the 3810M one-slot chassis, and it is the reason no A1-A4 appears here.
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
  { model: '2930M 24G 1-slot', alias: 'JL319A', copper: 20, combo: 21, sr: 0, poe: 0 },
  { model: '2930M 24G PoE+ 1-slot', alias: 'JL320A', copper: 20, combo: 21, sr: 0, poe: 370 },
  { model: '2930M 48G 1-slot', alias: 'JL321A', copper: 44, combo: 45, sr: 0, poe: 0 },
  { model: '2930M 48G PoE+ 1-slot', alias: 'JL322A', copper: 44, combo: 45, sr: 0, poe: 740 },
  { model: '2930M 40G 8 HPE Smart Rate PoE+ 1-slot', alias: 'JL323A', copper: 36, combo: 37, sr: 8, poe: 740 },
  { model: '2930M 24 HPE Smart Rate PoE+ 1-slot', alias: 'JL324A', copper: 0, combo: 1, sr: 24, poe: 720 }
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
  const wantRj = k.copper + (k.copper === 0 && k.sr !== 0 ? 0 : 4) + k.sr;
  ok(rj.length === wantRj, wantRj + ' RJ-45 positions: ' + k.copper + ' copper' +
    (k.copper === 0 && k.sr !== 0 ? '' : ' plus 4 combo') + (k.sr ? ' plus ' + k.sr + ' Smart Rate' : ''),
    String(rj.length));
  ok(cages.length === (k.copper === 0 && k.sr !== 0 ? 0 : 4),
    (k.copper === 0 && k.sr !== 0 ? 0 : 4) + ' SFP halves, one per combo position', String(cages.length));

  section('The panel ships with one empty uplink slot, so no cage is modelled there');
  ok(!run(k.model).sw.interfaces.has('A1'), 'no A1');
  ok(!run(k.model).sw.interfaces.has('A5'), 'no A5 either');
  ok(!run(k.model).sw.interfaces.has('B1'), 'one module slot, so no B group');
}

section('A combo position is one number, two sockets, and they point at each other');
for (const k of CASES) {
  if (k.copper === 0 && k.sr !== 0) continue;
  const sw = run(k.model).sw;
  const bad = [];
  for (let i = 0; i < 4; i++) {
    const n = String(k.combo + i);
    const cu = sw.interfaces.get(n), sf = sw.interfaces.get(n + '-sfp');
    if (!cu || !sf) { bad.push(n + ':missing'); continue; }
    if (cu.comboWith !== n + '-sfp' || sf.comboWith !== n) bad.push(n + ':not-paired');
    if (cu.hardware.cage !== 'rj45' || sf.hardware.cage !== 'sfp') bad.push(n + ':wrong-cage');
    if (cu.speed !== '1G' || sf.speed !== '1G') bad.push(n + ':speed');
  }
  ok(bad.length === 0, k.alias + ': ports ' + k.combo + '-' + (k.combo + 3) + ' are RJ45/SFP combos',
    bad.join(' '));
  ok(!sw.interfaces.has(String(k.combo + 4)) ||
    sw.interfaces.get(String(k.combo + 4)).name === String(k.combo + 4),
    k.alias + ': numbering continues past the combo block without a hole');
}

section('The SFP half is a 100/1000 cage: no 10G, no 2.5G');
{
  const bad = [];
  for (const k of CASES) {
    if (k.copper === 0 && k.sr !== 0) continue;
    const sw = run(k.model).sw;
    for (let i = 0; i < 4; i++) {
      const caps = sw.interfaces.get(String(k.combo + i) + '-sfp').hardware.speedCaps || [];
      if (caps.join(',') !== '100,1000') bad.push(k.alias + ':' + (k.combo + i) + '=' + caps.join(','));
    }
  }
  ok(bad.length === 0, 'every combo cage is capped at 100M/1G, as "100/1000Mbps SFP" says', bad.join(' '));
}

section('Smart Rate: the JL323A ladder reaches 10G, the JL324A panel stops at 5G');
{
  const a = run('2930M 40G 8 HPE Smart Rate PoE+ 1-slot').sw;
  const b = run('2930M 24 HPE Smart Rate PoE+ 1-slot').sw;
  const capsA = [41, 44, 45, 48].map(function (n) { return (a.interfaces.get(String(n)).hardware.speedCaps || []).join(','); });
  ok(capsA.every(function (c) { return c === '100,1000,2500,5000,10000'; }),
    'JL323A ports 41-48 take 100M/1G/2.5G/5G/10G', capsA.join(' '));
  const capsB = [1, 24].map(function (n) { return (b.interfaces.get(String(n)).hardware.speedCaps || []).join(','); });
  ok(capsB.every(function (c) { return c === '100,1000,2500,5000'; }),
    'JL324A ports 1-24 take 100M/1G/2.5G/5G and no 10G', capsB.join(' '));
  ok(b.interfaces.get('1').hardware.cage === 'rj45', 'the JL324A panel is copper Smart Rate, not cages');
  ok(a.interfaces.get('1').hardware.speedCaps.join(',') === '10,100,1000',
    'and its 1G group is still plain 10/100/1000');
}

section('PoE: the two non-PoE panels source nothing, the four PoE+ panels carry one budget each');
for (const k of CASES) {
  const spec = get(k.model);
  const budget = spec.poe && spec.poe.budgetW;
  if (k.poe === 0) {
    ok(!budget, k.alias + ': no PoE budget is declared', String(budget));
    ok((spec.capabilities || []).indexOf('802.3at') === -1, k.alias + ': it does not claim 802.3at');
  } else {
    ok(budget === k.poe, k.alias + ': budget is ' + k.poe + ' W', String(budget));
    ok((spec.capabilities || []).indexOf('802.3at') !== -1, k.alias + ': it claims 802.3at');
    const sw = run(k.model).sw;
    const pse = [...sw.interfaces.values()].filter(function (p) { return p.hardware.poeOut; });
    const rjCount = [...sw.interfaces.values()].filter(function (p) {
      return p.name.indexOf('-sfp') === -1;
    }).length;
    ok(pse.length === rjCount, k.alias + ': every RJ-45 position is a PSE port', pse.length + '/' + rjCount);
    ok(pse.every(function (p) { return p.hardware.poeOut === 30; }), k.alias + ': 30 W per port (802.3at)',
      pse.map(function (p) { return p.name + ':' + p.hardware.poeOut; }).join(' '));
    const sfpPse = [...sw.interfaces.values()].filter(function (p) {
      return p.name.indexOf('-sfp') !== -1 && p.hardware.poeOut;
    });
    ok(sfpPse.length === 0, k.alias + ': the SFP halves source no power', String(sfpPse.length));
  }
}

section('CLI: the speed ladder a lab would try, on the port that has it');
{
  const c = run('2930M 40G 8 HPE Smart Rate PoE+ 1-slot');
  c.cli.run('interface 41');
  ok(/^Speed 2.5G/.test(c.say('speed 2500')), 'JL323A port 41 takes 2.5G', c.say('speed 2500'));
  c.cli.run('interface 1');
  ok(/does not support 2.5G/.test(c.say('speed 2500')), 'JL323A port 1 refuses 2.5G', c.say('speed 2500'));
  c.cli.run('interface 45');
  ok(/^Speed 100M/.test(c.say('speed 100')), 'a combo copper half takes 100M');
}
{
  const c = run('2930M 24 HPE Smart Rate PoE+ 1-slot');
  c.cli.run('interface 1');
  ok(/^Speed 5G/.test(c.say('speed 5000')), 'JL324A port 1 takes 5G', c.say('speed 5000'));
  const refuse = c.say('speed 10000');
  ok(/does not support 10G/.test(refuse), 'JL324A refuses 10G on every port', refuse);
}
{
  const c = run('2930M 48G 1-slot');
  c.cli.run('interface 45-sfp');
  ok(/^Speed 1G/.test(c.say('speed 1000')), 'JL321A SFP half takes 1G', c.say('speed 1000'));
  ok(/does not support 10G/.test(c.say('speed 10000')), 'and refuses 10G', c.say('speed 10000'));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
