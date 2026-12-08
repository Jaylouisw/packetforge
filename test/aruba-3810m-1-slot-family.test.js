'use strict';
// The four one-slot 3810M SKUs that were still missing, and the bare JL074A they sit beside.
//
//   QuickSpecs c04843019, Technical Specifications: JL071A p.20, JL072A p.22, JL073A p.24,
//   JL074A p.26, JL076A p.30.  Every one of them prints "1 open module slot" and an "Included
//   accessories" list that names only the fan tray, so the switched panel is the whole device:
//   24, 48, 24 and 40+8 copper ports, no cage to cable until a module is bought.
//
// That last point is why the bare JL074A spec was corrected here: it carried four cages named
// A1-A4 that no JL074A ships with. The SKU that does ship a JL083A in the slot is the 4SFP+ build
// (JL428A/JL429A, ordering rule p.14 "std 1 // max 1 ... min 0 / max 0"), and those specs keep
// their four cages.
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
  { model: '3810M 24G 1-slot', alias: 'JL071A', copper: 24, sr: 0, poe: null },
  { model: '3810M 48G 1-slot', alias: 'JL072A', copper: 48, sr: 0, poe: null },
  { model: '3810M 24G PoE+ 1-slot', alias: 'JL073A', copper: 24, sr: 0, poe: 370 },
  { model: '3810M 40G 8 HPE Smart Rate PoE+ 1-slot', alias: 'JL076A', copper: 40, sr: 8, poe: 370 }
];

for (const k of CASES) {
  const spec = catalog.filter(function (s) { return s.vendor === 'aruba' && s.model === k.model; })[0];
  section(k.alias + ' (' + k.model + ')');
  ok(!!spec, 'aruba/' + k.model + ' exists');
  if (!spec) continue;
  ok((spec.aliases || []).indexOf(k.alias) !== -1, k.alias + ' is searchable as an alias');

  const topo = new Topology();
  const sw = topo.addDevice(spec, 'SW');
  const ports = [...sw.interfaces.values()];
  const total = k.copper + k.sr;
  ok(ports.length === total, total + ' traffic ports: ' + k.copper + ' copper' +
    (k.sr ? ' and ' + k.sr + ' Smart Rate' : ''), String(ports.length));

  section('The panel is 1..' + total + ', and the module slot contributes nothing');
  const names = ports.map(function (p) { return p.name; });
  const want = Array.from({ length: total }, function (_, i) { return String(i + 1); }).join(',');
  ok(names.join(',') === want, 'the numbering is 1..' + total + ' with no gap', names.join(','));
  ok(!sw.interfaces.has('A1'), 'no A1: the uplink slot ships empty, so no cage exists there');
  ok(!sw.interfaces.has('A5'), 'no A5 either: nothing was modelled at all in the slot');
  ok(!sw.interfaces.has('B1'), 'one module slot, so no B group');
  ok(!sw.interfaces.has(String(total + 1)), 'no ' + (total + 1) + 'th port is invented');

  section('Speeds: the copper group is 10/100/1000, the Smart Rate group is 100M-10G');
  const copper = ports.filter(function (p) { return Number(p.name) <= k.copper; });
  const srp = ports.filter(function (p) { return Number(p.name) > k.copper; });
  ok(copper.length === k.copper, k.copper + ' copper ports named 1-' + k.copper);
  ok(copper.every(function (p) { return p.cage === 'rj45'; }), 'every copper port is an RJ-45 socket',
    copper.filter(p => p.cage !== 'rj45').map(p => p.name + ':' + p.cage).join(' '));
  ok(copper.every(function (p) { return p.speed === '1G'; }), 'they are 1G ports');
  ok(srp.length === k.sr, k.sr + ' Smart Rate ports, named ' + (k.copper + 1) + '-' + total);
  const badSr = srp.filter(function (p) {
    const caps = p.hardware.speedCaps || [];
    return p.cage !== 'rj45' || [100, 1000, 2500, 5000, 10000].some(function (s) { return caps.indexOf(s) === -1; }) ||
      caps.indexOf(10) !== -1;
  });
  ok(badSr.length === 0, 'each Smart Rate socket takes 100M/1G/2.5G/5G/10G and not 10M, as the vendor names them',
    badSr.map(p => p.name + ':' + JSON.stringify(p.hardware.speedCaps)).join(' '));

  section('PoE: ' + (k.poe ? k.poe + ' W, single supply' : 'none, this chassis is a non-PoE box'));
  if (k.poe) {
    ok(!!spec.poe && spec.poe.budgetW === k.poe, 'poe.budgetW is ' + k.poe, spec.poe && String(spec.poe.budgetW));
    ok(!!spec.poe.sourceUrl, 'the budget names its source document');
    const pse = ports.filter(function (p) { return p.poeOut; });
    ok(pse.length === total, 'all ' + total + ' copper ports source PoE', String(pse.length));
  } else {
    ok(!spec.poe, 'no poe block on a chassis whose supply is the 12VDC X371');
    ok(ports.every(function (p) { return !p.poeOut; }), 'no port sources power');
    ok((spec.capabilities || []).indexOf('poe-pse') === -1, 'capabilities do not claim poe-pse');
  }
}

// The CLI has to agree with the census: a 10/100/1000 port takes `speed 100`, a Smart Rate port
// takes `speed 2500`, and each refuses the other's rates instead of pretending to negotiate them.
function run(model) {
  const spec = catalog.filter(function (s) { return s.vendor === 'aruba' && s.model === model; })[0];
  const topo = new Topology();
  const sw = topo.addDevice(spec, 'SW');
  const cli = new CliSession(sw, topo, new Simulator(topo));
  cli.run('configure terminal');
  return { cli: cli, say: function (cmd) { return (cli.run(cmd).output || []).map(String).join(' '); } };
}

section('JL071A: copper takes 100M, refuses 10G');
{
  const c = run('3810M 24G 1-slot');
  c.cli.run('interface 1');
  ok(/^Speed 100M/.test(c.say('speed 100')), 'speed 100 is accepted on port 1');
  const refuse = c.say('speed 10000');
  ok(/does not support 10G/.test(refuse), 'speed 10000 is refused', refuse);
  c.cli.run('interface 24');
  ok(/^Speed 1G/.test(c.say('speed 1000')), 'speed 1000 is accepted on the last port, 24');
}

section('JL076A: the Smart Rate group negotiates 2.5G and 5G, the copper group does not');
{
  const c = run('3810M 40G 8 HPE Smart Rate PoE+ 1-slot');
  c.cli.run('interface 41');
  ok(/^Speed 2.5G/.test(c.say('speed 2500')), 'speed 2500 is accepted on port 41');
  ok(/^Speed 5G/.test(c.say('speed 5000')), 'speed 5000 is accepted on port 41');
  ok(/^Speed 10G/.test(c.say('speed 10000')), 'speed 10000 is accepted on port 41');
  const noTen = c.say('speed 10');
  ok(/does not support 10M/.test(noTen), 'speed 10 is refused: a Smart Rate port starts at 100M', noTen);
  c.cli.run('interface 40');
  const copperNo = c.say('speed 2500');
  ok(/does not support 2.5G/.test(copperNo), 'port 40 is plain copper and refuses 2.5G', copperNo);
}

section('The bare JL074A ships empty; the 4SFP+ builds are the ones with a module');
{
  const bare = catalog.filter(function (s) { return s.vendor === 'aruba' && s.model === '3810M 48G PoE+ 1-slot'; })[0];
  ok(!!bare, 'aruba/3810M 48G PoE+ 1-slot still exists');
  const topo = new Topology();
  const sw = topo.addDevice(bare, 'SW');
  ok(sw.interfaces.size === 48, 'the bare chassis is 48 ports', String(sw.interfaces.size));
  ok(!sw.interfaces.has('A1'), 'and has no A1-A4: nothing ships in its module slot');
  for (const build of ['3810M 48G PoE+ 4SFP+ 680W', '3810M 48G PoE+ 4SFP+ 1050W']) {
    const b = catalog.filter(function (s) { return s.vendor === 'aruba' && s.model === build; })[0];
    const t2 = new Topology();
    const s2 = t2.addDevice(b, 'SW');
    ok(s2.interfaces.size === 52 && s2.interfaces.has('A4'),
      build + ' keeps its 48+4 panel', String(s2.interfaces.size));
  }
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
