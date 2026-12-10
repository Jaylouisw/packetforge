'use strict';
// The other half of the Catalyst 9200 data sheet: the modular C9200 SKUs.
//
// The catalogue held fourteen C9200L specs and not one modular C9200, though Table 2 of the same data
// sheet prints nine of them beside the C9200L rows. Seven are modelled here - C9200-24T, -24P, -24PB,
// -48T, -48P, -48PL, -48PB. The two multigigabit members (C9200-24PXG, C9200-48PXG) are left out on
// purpose: the data sheet says "8 mGig ports up to 10G" of a 24- or 48-port panel, and neither it nor
// the hardware installation guide says which eight positions those are, so placing them would be a
// guess. research/c9200-modular-family-census.md records the tables and the omission.
//
// Two figures in this family are easy to get wrong from the model name alone:
//   - the PoE budget is per power supply, not per switch: 370 W on one 600 W supply and 740 W on two,
//     which is why an "L" (partial) 48-port and a plain 24-port share a number;
//   - stacking on a modular C9200 is StackWise-160 at 160 Gbps, twice the C9200L's 80.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const MODELS = ['C9200-24T', 'C9200-24P', 'C9200-24PB', 'C9200-48T', 'C9200-48P', 'C9200-48PL', 'C9200-48PB'];
function specFor(model) {
  // Silent: presence is asserted once, in the first block, rather than once per lookup.
  return catalog.filter(function (x) { return x.model === model; })[0];
}
function lab(spec) {
  const t = new Topology();
  const d = t.addDevice(spec, 'SW');
  const sim = new Simulator(t);
  return { t: t, d: d, sim: sim, run: function (lines) { return runCommands(d, t, sim, lines).lines; } };
}
function names(spec) {
  const t = new Topology();
  t.addDevice(spec, 'SW');
  return Array.from(t.getDevice('SW').interfaces.keys());
}

console.log('');
console.log('The seven plain-copper modular SKUs are in the catalogue:');
{
  const have = MODELS.filter(function (m) { return catalog.some(function (s) { return s.model === m; }); });
  ok(have.length === 7, 'all seven C9200 modular SKUs are modelled (' + have.length + '/7)');
  const thin = MODELS.filter(function (m) {
    const s = catalog.filter(function (x) { return x.model === m; })[0];
    return !s || !s.sourceUrl || !Array.isArray(s.sources) || s.sources.length < 2;
  });
  ok(thin.length === 0, 'and each records its data-sheet and hardware-guide URLs in sources', thin.join(', '));
  const mg = catalog.filter(function (s) { return /^C9200-(24|48)PXG$/.test(s.model); });
  ok(mg.length === 0, 'the two mGig modular SKUs are still unmodelled, as documented',
    mg.map(function (s) { return s.model; }).join(', '));
  const l = catalog.filter(function (s) { return /^C9200L-/.test(s.model); });
  ok(l.length === 14, 'the 14 C9200L specs beside them are untouched', String(l.length));
}

console.log('');
console.log('Downlinks: 24 or 48 copper ports, numbered Gi1/0/1 up, and no more:');
{
  const bad = [];
  for (const m of MODELS) {
    const wanted = Number(m.split('-')[1].slice(0, 2));
    const own = names(specFor(m)).filter(function (n) { return /^Gi1\/0\//.test(n); });
    const caps = specFor(m).portTemplate || {};
    if (own.length !== wanted) bad.push(m + ': ' + own.length + ' copper ports, wanted ' + wanted);
    if (caps.connector !== 'rj45' || caps.speed !== '1G') bad.push(m + ': ' + caps.connector + '/' + caps.speed);
    if (JSON.stringify(caps.speedCaps) !== JSON.stringify([10, 100, 1000])) bad.push(m + ': caps ' + JSON.stringify(caps.speedCaps));
  }
  ok(bad.length === 0, 'every model holds exactly its 24 or 48 RJ-45 10/100/1000 downlinks', bad.join(' | '));
  ok(names(specFor('C9200-24T')).indexOf('Gi1/0/25') === -1, 'a 24-port model has no Gi1/0/25');
  ok(names(specFor('C9200-48P')).indexOf('Gi1/0/49') === -1, 'a 48-port model has no Gi1/0/49');
}

console.log('');
console.log('PoE follows Table 4 - the budget is the power supply, not the model name:');
{
  const rows = {
    'C9200-24T': null, 'C9200-48T': null,
    'C9200-24P': 370, 'C9200-24PB': 370, 'C9200-48PL': 370,
    'C9200-48P': 740, 'C9200-48PB': 740
  };
  const bad = [];
  for (const m of Object.keys(rows)) {
    const s = specFor(m);
    if (rows[m] === null) {
      if (s.poe) bad.push(m + ' claims a ' + s.poe.budgetW + ' W budget');
      if ((s.capabilities || []).indexOf('poe-pse') !== -1) bad.push(m + ' claims poe-pse');
      continue;
    }
    if (!s.poe || s.poe.budgetW !== rows[m]) { bad.push(m + ': ' + JSON.stringify(s.poe && s.poe.budgetW)); continue; }
    if ((s.capabilities || []).indexOf('poe-pse') === -1) bad.push(m + ' has no poe-pse');
    if (s.poe.perPortW !== 30 || s.poe.standard !== '802.3at') bad.push(m + ': ' + s.poe.perPortW + 'W/' + s.poe.standard);
  }
  ok(bad.length === 0, 'the four PoE+ SKUs carry 370/740 W and the two data SKUs carry no budget', bad.join(' | '));
  const s48pl = specFor('C9200-48PL');
  const pse = names(s48pl).filter(function (n) { return /^Gi1\/0\//.test(n); });
  ok(pse.length === 48 && s48pl.poe.budgetW === 370,
    'the PL 48-port is 48 PoE+ ports on a 370 W budget - 1440 W of port capacity against 370 W of supply');
  ok(/partial/i.test(s48pl.poe.note), 'and its note says partial, so a reader is not told 48 x 30 W fits', s48pl.poe.note);
}

console.log('');
console.log('Uplinks: the network module sits in module 1, and 4X is 1G/10G:');
{
  const bad = [];
  for (const m of MODELS) {
    const up = (specFor(m).interfaces || []);
    const ns = up.map(function (i) { return i.name; });
    if (ns.join(',') !== 'Te1/1/1,Te1/1/2,Te1/1/3,Te1/1/4') bad.push(m + ': ' + ns.join(','));
    const c = up[0] || {};
    if (c.connector !== 'sfp+' || JSON.stringify(c.speedCaps) !== JSON.stringify([1000, 10000])) {
      bad.push(m + ': ' + c.connector + ' ' + JSON.stringify(c.speedCaps));
    }
  }
  ok(bad.length === 0, 'every model ends with four SFP+ cages Te1/1/1-4 at 1G/10G, in module 1', bad.join(' | '));
  const other = catalog.filter(function (s) {
    return /^C9200-/.test(s.model) && (s.interfaces || []).some(function (i) { return /^sfp28$|^qsfp/.test(String(i.connector)); });
  });
  ok(other.length === 0, 'no plain C9200 carries the 2Y/2Q cages, which Table 3 footnote 1 limits to the PXG models',
    other.map(function (s) { return s.model; }).join(', '));
}

console.log('');
console.log('StackWise-160, twice the C9200L 80 Gbps:');
{
  const rows = { 'C9200-24T': 128000, 'C9200-24P': 128000, 'C9200-24PB': 128000, 'C9200-48T': 176000, 'C9200-48P': 176000, 'C9200-48PL': 176000, 'C9200-48PB': 176000 };
  const bad = [];
  for (const m of Object.keys(rows)) {
    const s = specFor(m);
    if (!s.fabric || s.fabric.capacityMbps !== rows[m]) bad.push(m + ': ' + JSON.stringify(s.fabric && s.fabric.capacityMbps));
    if (!(s.notes || []).some(function (n) { return /StackWise-160/.test(n); })) bad.push(m + ': no StackWise-160 note');
    if (!(s.notes || []).some(function (n) { return /C9200-STACK-KIT/.test(n); })) bad.push(m + ': no stack kit');
  }
  ok(bad.length === 0, 'each model records 128 or 176 Gbps and the StackWise-160 / C9200-STACK-KIT note', bad.join(' | '));
  ok((specFor('C9200-48P').notes || []).some(function (n) { return /does not stack with a fixed C9200L/.test(n); }),
    'and the note says a modular C9200 does not stack with a C9200L');
}

console.log('');
console.log('The B SKU is the 32-virtual-network one, and says so:');
{
  for (const m of ['C9200-24PB', 'C9200-48PB']) {
    const n = (specFor(m).notes || []).join(' ');
    ok(/32 virtual networks/.test(n) && /cannot be stacked with C9200 SKUs with 4VNs/.test(n),
      m + ' records 32 virtual networks and the 4VN stacking restriction');
  }
  ok(!/32 virtual networks/.test((specFor('C9200-48P').notes || []).join(' ')),
    'the non-B 48P does not claim 32 virtual networks');
}

console.log('');
console.log('The console answers about the modular port layout:');
{
  const env = lab(specFor('C9200-48P'));
  const brief = env.run(['show ip interface brief']);
  const rows = brief.filter(function (l) { return /\s(down|up|administratively down)\s+(down|up)\s*$/.test(l); });
  ok(rows.length === 52, 'show ip interface brief holds 52 rows - 48 copper, 4 optical', String(rows.length));
  ok(brief.some(function (l) { return /^Te1\/1\/1\s/.test(l); }), 'and Te1/1/1 is one of them');
  ok(!brief.some(function (l) { return /^Te1\/0\/49\s/.test(l); }), 'while Te1/0/49 - the old continuation - is not');
  const gone = env.run(['show interfaces Te1/0/49']);
  ok(gone.some(function (l) { return /^% No interface Te1\/0\/49 on /.test(l); }),
    'show interfaces Te1/0/49 is refused, not answered', gone.slice(0, 2).join(' / '));
  const entered = env.run(['configure terminal', 'interface Te1/1/1', 'description core uplink']);
  ok(entered.some(function (l) { return /\(config-if\)#description core uplink/.test(l); }),
    'interface Te1/1/1 puts the next command in interface configuration');
}
{
  const env = lab(specFor('C9200-24T'));
  const rows = env.run(['show ip interface brief']).filter(function (l) { return /\s(down|up|administratively down)\s+(down|up)\s*$/.test(l); });
  ok(rows.length === 28, 'a 24-port model holds 28 rows, not 52', String(rows.length));
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
