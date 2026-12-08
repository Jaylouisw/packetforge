'use strict';
// JL430A is a BUILD, not a bare chassis: HPE ships it as a JL075A with both Flex Port slots already
// filled by 4-port SFP+ modules, and it cannot take another one.
//
//   QuickSpecs c04843019, Technical Specifications p.35, "Aruba 3810M 24SFP+ 250W Switch (JL430A)",
//   Included accessories: "1 Aruba 3810M 16SFP+ 2-slot Switch (JL075A); 1 Aruba X371 12VDC 250W
//   Power Supply (JL085A); 2 Aruba 3810M 4SFP+ Module (JL083A); 1 Aruba 3810 Switch Fan Tray (JL088A)".
//
// 16 fixed cages + 2 x 4 module cages is the 24SFP+ in the SKU name. The same block's I/O paragraph
// still reads "2 open module slots" because it is the JL075A text copied over; the ordering rule on
// p.14 is what settles it - "JL430A Only System (std 2 // max 2) User Selection (min 0 / max 0) per
// Chassis" - so a spec that also declared two free slots would offer a module this box refuses.
//
// The module is the "3810M/2930M 4-port 100M/1G/10G SFP+ MACsec Module (JL083A)", so its cages take a
// 100BASE-FX SFP as well as 1G and 10G, while the 16 fixed cages are 1000/10000 only. Port names are
// ArubaOS-Switch: "A1, A2, A3...AN, B1, B2...BN" (ATMG for AOS-S 16.11, Naming FUP in standalone).
const path = require('path');
const { Topology, CliSession, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const MODEL = '3810M 24SFP+ 250W';
const spec = loadCatalog(path.join(__dirname, '..', 'devices'))
  .filter(function (s) { return s.vendor === 'aruba' && s.model === MODEL; })[0];

section('The JL430A is in the catalogue as a 24-cage build');
ok(!!spec, 'aruba/' + MODEL + ' exists');
if (!spec) { console.error('\n' + failed + ' failed, ' + passed + ' passed'); process.exit(1); }

const topo = new Topology();
const sw = topo.addDevice(spec, 'SW');
const ports = [...sw.interfaces.values()];

ok(ports.length === 24, '24 SFP+ cages, not 16 and not 32', String(ports.length));
ok((spec.aliases || []).indexOf('JL430A') !== -1, 'JL430A is searchable as an alias');

section('The 16 fixed cages are 1000/10000, like the JL075A they sit on');
const fixed = ports.filter(function (p) { return /^\d+$/.test(p.name); });
ok(fixed.length === 16, '16 fixed ports named 1-16', fixed.map(p => p.name).join(','));
const badFixed = fixed.filter(function (p) {
  const caps = p.hardware.speedCaps || [];
  return p.cage !== 'sfp+' || caps.indexOf(1000) === -1 || caps.indexOf(10000) === -1 || caps.indexOf(100) !== -1;
});
ok(badFixed.length === 0, 'each fixed cage takes a 1G SFP and a 10G SFP+ and nothing slower',
  badFixed.map(p => p.name + ':' + JSON.stringify(p.hardware.speedCaps)).join(' '));

section('Both Flex Port slots ship with a 4-cage JL083A module');
for (const slot of ['A', 'B']) {
  const group = ports.filter(function (p) { return p.name[0] === slot; });
  ok(group.length === 4, 'slot ' + slot + ' exposes four cages', group.map(p => p.name).join(','));
  const wantNames = [1, 2, 3, 4].map(function (n) { return slot + n; }).join(',');
  ok(group.map(function (p) { return p.name; }).join(',') === wantNames,
    'slot ' + slot + ' is named ' + slot + '1..' + slot + '4', group.map(p => p.name).join(','));
  const bad = group.filter(function (p) {
    const caps = p.hardware.speedCaps || [];
    return p.cage !== 'sfp+' || caps.indexOf(100) === -1 || caps.indexOf(1000) === -1 || caps.indexOf(10000) === -1;
  });
  ok(bad.length === 0, 'slot ' + slot + ' cages take 100M, 1G and 10G, as the JL083A module is named',
    bad.map(p => p.name + ':' + JSON.stringify(p.hardware.speedCaps)).join(' '));
}
ok(!sw.interfaces.has('A5') && !sw.interfaces.has('B5'), 'no fifth cage is invented in either slot');
ok(!sw.interfaces.has('C1'), 'there is no third Flex Port slot: p.14 allows min 0 / max 0 more modules');

section('No PoE: the X371 250W is a 12VDC system supply');
ok((spec.capabilities || []).indexOf('poe-pse') === -1, 'capabilities do not claim poe-pse');
ok(ports.every(function (p) { return !p.poeOut && !p.hardware.poe; }), 'no port sources power');

section('The CLI agrees with the port census');
const cli = new CliSession(sw, topo, new Simulator(topo));
cli.run('configure terminal');
function say(cmd) { return (cli.run(cmd).output || []).map(String).join(' '); }
cli.run('interface A2');
ok(/^Speed 1G/.test(say('speed 1000')), 'speed 1000 on a module cage is accepted');
ok(/Speed 100M/.test(say('speed 100')), 'speed 100 on a module cage is accepted');
cli.run('interface 5');
const refuse = say('speed 100');
ok(/does not support 100M/.test(refuse), 'speed 100 on a fixed cage is refused', refuse);
ok(/^Speed 1G/.test(say('speed 1000')), 'speed 1000 on a fixed cage is accepted');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
