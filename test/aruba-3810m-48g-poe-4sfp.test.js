'use strict';
// JL428A and JL429A are BUILDS, not bare chassis: HPE ships the JL074A with its one module slot
// already filled by a JL083A and one X372 supply in one of the two supply slots.
//
//   QuickSpecs c04843019, Technical Specifications p.32 (JL428A) and p.34 (JL429A), "Included
//   accessories": "1 Aruba 3810M 48G PoE+ 1-slot Switch (JL074A); 1 Aruba X372 54VDC 680W Power
//   Supply (JL086A) | 1050W (JL087A); 1 Aruba 3810M 4SFP+ Module (JL083A); 1 Aruba 3810 Switch Fan
//   Tray (JL088A)".
//
// The I/O paragraph in those blocks still says "1 open module slot" - it is the bare JL074A text
// carried over. The ordering rule on p.14 decides it: "JL428A, JL429A Only System (std 1 // max 1)
// User Selection (min 0 / max 0) per Chassis", so the box ships one module and may take no more.
//
// The electrical page for BOTH SKUs reprints the JL430A table (JL085A PSU, 70W/55W, 310.31,
// "PoE Power (Max Possible) N/A"), which no 48-port PoE+ box with a 680 W supply can be. The PoE
// budget therefore comes from the Installation Guide's Power Supplies section: 680 W -> 370 W of
// PoE+, 1050 W -> 740 W, "and is keyed so that it does not fit into the power supply slots of
// non-PoE+ 3810M switches".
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
  { model: '3810M 48G PoE+ 4SFP+ 680W', alias: 'JL428A', psu: 'JL086A', watts: 680, budget: 370 },
  { model: '3810M 48G PoE+ 4SFP+ 1050W', alias: 'JL429A', psu: 'JL087A', watts: 1050, budget: 740 }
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
  ok(ports.length === 52, '52 traffic ports: 48 copper and one 4-cage module', String(ports.length));

  section('The 48 copper ports are the chassis, not the module');
  const fixed = ports.filter(function (p) { return /^\d+$/.test(p.name); });
  ok(fixed.length === 48, '48 ports named 1-48', fixed.map(p => p.name).join(','));
  const wantNames = Array.from({ length: 48 }, function (_, i) { return String(i + 1); }).join(',');
  ok(fixed.map(function (p) { return p.name; }).join(',') === wantNames, 'the numbering is 1..48 with no gap');
  ok(fixed.every(function (p) { return p.cage === 'rj45'; }), 'every one of them is an RJ-45 socket',
    fixed.filter(p => p.cage !== 'rj45').map(p => p.name + ':' + p.cage).join(' '));
  ok(fixed.every(function (p) { return p.speed === '1G'; }), 'they are 1G ports');

  section('One module slot, shipped full: a JL083A with four cages');
  ok(!sw.interfaces.has('B1'), 'there is no second module slot: p.14 allows std 1 // max 1');
  ok(!sw.interfaces.has('A5'), 'the module has four cages, not five');
  ok(!sw.interfaces.has('49'), 'no 49th copper port is invented');
  const mod = ports.filter(function (p) { return p.name[0] === 'A'; });
  ok(mod.length === 4, 'four cages named A1-A4', mod.map(p => p.name).join(','));
  const badMod = mod.filter(function (p) {
    const caps = p.hardware.speedCaps || [];
    return p.cage !== 'sfp+' || caps.indexOf(100) === -1 || caps.indexOf(1000) === -1 || caps.indexOf(10000) === -1;
  });
  ok(badMod.length === 0, 'each cage takes 100M, 1G and 10G, as the JL083A is named',
    badMod.map(p => p.name + ':' + JSON.stringify(p.hardware.speedCaps)).join(' '));

  section('PoE: one included supply, ' + k.budget + ' W');
  ok(spec.poe && spec.poe.budgetW === k.budget, 'the budget is the ' + k.watts + ' W supply figure',
    JSON.stringify(spec.poe && spec.poe.budgetW));
  ok(sw.poeBudget === k.budget, 'the topology gives the PSE that budget', String(sw.poeBudget));
  ok(!!(spec.poe && /Getting Started Guide/.test(spec.poe.note || '')), 'the note names the Install Guide, not the copied QuickSpecs page');

  section('The CLI agrees with the port census');
  const cli = new CliSession(sw, topo, new Simulator(topo));
  cli.run('configure terminal');
  function say(cmd) { return (cli.run(cmd).output || []).map(String).join(' '); }
  cli.run('interface 7');
  ok(/Speed 100M/.test(say('speed 100')), 'speed 100 on a copper port is accepted (10/100/1000 autosensing)');
  ok(/Speed 1G/.test(say('speed 1000')), 'speed 1000 on a copper port is accepted');
  cli.run('interface A3');
  ok(/Speed 100M/.test(say('speed 100')), 'speed 100 on a module cage is accepted');
  ok(/Speed 10G/.test(say('speed 10000')), 'speed 10000 on a module cage is accepted');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
