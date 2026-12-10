'use strict';
// The Catalyst 1300X four plain-copper SKUs: C1300X-24T-4X, -48T-4X, -24P-4X, -48P-4X.
//
// The catalogue held 19 Catalyst 1300 specs and no 1300X at all, though the family data sheet
// (C78-3659554-09, printed 11/26) prints eight 1300X SKUs beside them. The four modelled here are
// the ones whose panel is copper 1G plus an SFP28 uplink bank - the same two type words the C1300
// already uses. The other four (24MU-4X, 10NU-2X, 24NGU-4X, 48NGU-4X) carry 2.5G/5G ports, a third
// interface type word this console does not parse, and are left unmodelled on purpose
// (research/c1300x-plain-copper-census.md section 4).
//
// The figure that is easy to get wrong is the uplink rate. The comparison table prints
// "4 x SFP28 (10G Uplink, 25G available for stacking only)": the cage is 25G-capable hardware, but a
// data port runs 10G. A spec that put 25000 in speedCaps would let a lab cable a 25G uplink the port
// cannot carry as one.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const MODELS = ['C1300X-24T-4X', 'C1300X-48T-4X', 'C1300X-24P-4X', 'C1300X-48P-4X'];
function specFor(model) {
  const s = catalog.filter(function (x) { return x.model === model; })[0];
  ok(!!s, 'the catalogue has ' + model);
  return s;
}
function dev(model) {
  const t = new Topology();
  const d = t.addDevice(specFor(model), 'SW');
  return { t: t, d: d, sim: new Simulator(t) };
}

console.log('\nThe four plain-copper SKUs are in the catalogue:');
{
  const found = MODELS.filter(function (m) { return catalog.some(function (s) { return s.model === m; }); });
  ok(found.length === 4, 'all four C1300X plain-copper SKUs are modelled (' + found.length + '/4)');
  const bad = MODELS.filter(function (m) {
    const s = specFor(m);
    return !s || !s.sourceUrl || !Array.isArray(s.sources) || s.sources.length < 2;
  });
  ok(bad.length === 0, 'and every one records its data-sheet URLs in sources', bad.join(', '));
  const mgp = catalog.filter(function (s) { return /^C1300X-/.test(s.model) && /(MU|NU|NGU)-/.test(s.model); });
  ok(mgp.length === 0, 'the 2.5G/5G C1300X siblings are still unmodelled, as documented',
    mgp.map(function (s) { return s.model; }).join(', '));
}

console.log('\nThe uplink bank is SFP28 at 10G - 25G is a stacking rate, not a data rate:');
{
  const bad = [];
  for (const m of MODELS) {
    const s = specFor(m);
    const cages = (s.interfaces || []).filter(function (i) { return i.connector === 'sfp28'; });
    const names = cages.map(function (c) { return c.name; }).join(',');
    if (names !== 'Te1/0/1,Te1/0/2,Te1/0/3,Te1/0/4') bad.push(m + ': ' + names);
    if (!cages.every(function (c) { return String(c.speed) === '10G'; })) bad.push(m + ': speed');
    if (!cages.every(function (c) { return (c.speedCaps || []).indexOf(25000) === -1; })) {
      bad.push(m + ': 25000 in speedCaps');
    }
    if (!cages.every(function (c) { return (c.speedCaps || []).indexOf(1000) !== -1; })) {
      bad.push(m + ': no 1G in speedCaps');
    }
  }
  ok(bad.length === 0, 'each box has four SFP28 cages, Te1/0/1..4, 10G data rate, 1G accepted', bad.join(' | '));
  const s = specFor('C1300X-24T-4X');
  ok(/stacking only/.test(String(s.notes)), 'and the notes say where the 25G rate went');
}

console.log('\nThe port census is the panel the data sheet prints:');
{
  const t24 = dev('C1300X-24T-4X');
  const n24 = Array.from(t24.d.interfaces.keys());
  ok(n24.length === 29, 'the 24-port box holds 24 copper, 4 cages and a console (' + n24.length + ')');
  ok(n24.indexOf('Gi1/0/1') !== -1 && n24.indexOf('Gi1/0/24') !== -1, 'its copper is Gi1/0/1..Gi1/0/24');
  ok(n24.indexOf('Gi1/0/25') === -1, 'the uplink bank does not continue the copper numbering');

  const t48 = dev('C1300X-48P-4X');
  const n48 = Array.from(t48.d.interfaces.keys());
  ok(n48.length === 53, 'the 48-port box holds 48 copper, 4 cages and a console (' + n48.length + ')');
  ok(n48.indexOf('Gi1/0/48') !== -1 && n48.indexOf('Gi1/0/49') === -1, 'its copper ends at Gi1/0/48');
}

console.log('\nPoE is the budget the data sheet prints, and only where it prints one:');
{
  const p24 = specFor('C1300X-24P-4X');
  const p48 = specFor('C1300X-48P-4X');
  ok(p24.poe && p24.poe.budgetW === 385, 'C1300X-24P-4X carries the 385 W budget');
  ok(p48.poe && p48.poe.budgetW === 740, 'C1300X-48P-4X carries the 740 W budget');
  ok(p24.poe && p24.poe.perPortW === 30 && p48.poe && p48.poe.perPortW === 30,
    'both ceiling every port at 30 W PoE+ (802.3at)');
  const tModels = ['C1300X-24T-4X', 'C1300X-48T-4X'].map(specFor);
  ok(tModels.every(function (s) { return !s.poe; }), 'the two T models declare no PoE budget');
  ok(tModels.every(function (s) { return !s.portTemplate || s.portTemplate.poeOut === undefined; }),
    'and their copper ports source no power');
  const env = dev('C1300X-24P-4X');
  ok(env.d.poeBudget === 385, 'the device carries 385 W into a run (' + env.d.poeBudget + ')');
  const pse = Array.from(env.d.interfaces.values()).filter(function (i) { return i.poeOut; });
  ok(pse.length === 24 && pse.every(function (i) { return i.cage === 'rj45'; }),
    'exactly its 24 copper ports are PSE ports (' + pse.length + ')');
  env.sim.computePoe();
  const cli = new CliSession(env.d, env.t, env.sim);
  ok(/Available:385\.0\(w\)/.test(cli.run('show power inline').output.join('\n')),
    'show power inline prints the 385 W ceiling');
}

console.log('\nThe fabric is the stated aggregate, not a guess:');
{
  const bad = MODELS.filter(function (m) {
    const s = specFor(m);
    return !s.fabric || Number(s.fabric.capacityMbps) < 10000;
  });
  ok(bad.length === 0, 'every one declares a switching capacity above its fastest port', bad.join(', '));
  ok((specFor('C1300X-24T-4X').fabric || {}).capacityMbps === 128000,
    'the 24-port box states 128 Gbps');
  ok((specFor('C1300X-48P-4X').fabric || {}).capacityMbps === 176000,
    'the 48-port box states 176 Gbps');
}

console.log('\nThe console answers by the names the vendor guide uses:');
{
  const env1 = dev('C1300X-24P-4X');
  const c1 = new CliSession(env1.d, env1.t, env1.sim);
  const said = c1.run('show interfaces Te1/0/4').output.join('\n');
  ok(/^Te1\/0\/4 \(ethernet, 10G\), MAC /.test(said),
    'show interfaces Te1/0/4 answers about that cage', said.split('\n')[0]);
  const brief = c1.run('show ip interface brief').output.join('\n');
  const rows = brief.split('\n').filter(function (l) { return /\s(down|up|administratively down)\s+(down|up)\s*$/.test(l); });
  ok(rows.length === 28, 'show ip interface brief holds 28 rows - 24 copper, 4 optical (' + rows.length + ')');

  const env2 = dev('C1300X-48T-4X');
  const c2 = new CliSession(env2.d, env2.t, env2.sim);
  c2.run('configure terminal');
  c2.run('interface Gi1/0/48');
  const desc = c2.run('description lab uplink').output.join('\n');
  ok(/Description set: lab uplink/.test(desc), 'interface Gi1/0/48 takes a description', desc);
  c2.run('exit');
  const block = c2.run('show interfaces Gi1/0/48').output.join('\n');
  ok(/^Gi1\/0\/48 \(ethernet, 1G\), MAC /.test(block) && /desc: lab uplink/.test(block),
    'and the description lands on the 48th copper port, not on a phantom Gi1/0/49',
    block.split('\n')[0]);
  const past = c2.run('configure terminal');
  const five = c2.run('interface Te1/0/5').output.join('\n');
  ok(/Interface not found/.test(five), 'interface Te1/0/5 - there is no fifth cage - is refused', five);
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
