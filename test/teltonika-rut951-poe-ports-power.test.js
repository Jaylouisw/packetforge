'use strict';
// The RUT951 PoE+: three 30 W PoE+ PSE sockets and one PoE PD inlet - which of the four numbers did the spec state?
//
// The datasheet (v1.06, 2026-02-10) prints, in the POE block on p.8:
//
//   POE IN  ports         Port 1 (LAN1)
//           standards     IEEE 802.3af (PoE, Type 1) and IEEE 802.3at (PoE+, Type 2) compliant PD port (LAN1)
//   POE OUT ports         Port 2 - 4 (LAN2, LAN3, WAN)
//           standards     IEEE 802.3af (PoE, Type 1) and IEEE 802.3at (PoE+, Type 2) compliant PSE ports (LAN2, LAN3, WAN)
//           PoE Max Power per Port (at PSE)   30 W Max
//           PoE Power Budget (at PSE)         90 W
//   Power consumption     Idle: < 5 W, Max: < 6.5 W, PoE Max: 100 W
//
// The spec stated none of the three faithfully:
//
//   * the three PSE sockets carried `poeOut: true`, the schema's "sources power, wattage unstated" bit. That is not
//     a number anywhere: `Device.poeDraw()` sums `iface.poeOut`, so a boolean bills 1 W per powered port, and
//     `poePortCeiling()` (engine/simulator.js) returns null for any non-number (typeof w !== 'number'), so the
//     printed 30 W per-port ceiling was enforced nowhere - one socket could absorb the whole 90 W budget.
//     devices/ubiquiti/udr-5g-max.json records the same defect being fixed the same way ("the single PSE socket
//     carried the bare poeOut: true bit - 1 W in Device.poeDraw()").
//   * `lan1` carried `poeIn: 12.95`, which is not a Teltonika figure: it is the engine's own Type-1 PD default
//     (engine/media.js infers 12.95 W for a PD that declares no inlet), so the file was quoting the engine back
//     to itself. The chassis maximum printed on the sheet is 6.5 W.
//   * `poe.standard` was absent while the capabilities claimed both `802.3af` and `802.3at` and the ports claimed
//     `poeOutClass: PoE+`. 30 W at the PSE is Type 2, so the standard is `802.3at`.
//
// The inlet deliberately keeps the chassis draw (6.5 W), not the "PoE Max: 100 W" row: 100 W is the DC-fed figure
// (6.5 W of router plus the full 90 W of outlets) and cannot cross a cable - an 802.3at Type 2 port delivers
// 25.5 W - so a 100 W inlet would have this router refused by every PSE in the catalogue, including its own
// siblings, while the sheet powers it from a plain Type-1 port ("Power via PoE (802.3af Type 1): No PoE output
// available" - it runs, it just passes nothing on).
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const find = function (model) { return catalog.filter(function (s) { return s.model === model; })[0]; };
const RUT = find('RUT951-POE+');
// A 40 W PD: FS's AP-N515 prints "Power Consumption 40W", above this router's 30 W socket.
const HEAVY = find('AP-N515');
// A 25.5 W Class-4 802.3at PD, the Type 2 ceiling (Catalyst 9162I prints "Max PoE Power Consumption 25.5W").
const AT_PD = find('Catalyst 9162I');
// A single 802.3af 15.4 W PSE socket - the feed the sheet says still boots this router.
const UDR = find('UDR-5G-Max');

if (!RUT || !HEAVY || !AT_PD || !UDR) {
  console.error('  \u2717 a spec this test needs is not in the catalogue');
  process.exit(1);
}

const PSE = ['lan2', 'lan3', 'wan1'];

section('The spec states the vendor numbers, not the schemas "sources power" bit');
{
  const byName = {};
  for (const i of RUT.interfaces) byName[i.name] = i;
  const booleans = RUT.interfaces.filter(function (i) { return i.poeOut === true; });
  ok(booleans.length === 0, 'no port says poeOut: true any more',
    booleans.map(function (i) { return i.name; }).join(', '));
  for (const n of PSE) {
    ok(byName[n] && byName[n].poeOut === 30, n + ' sources 30 W ("PoE Max Power per Port (at PSE) 30 W Max")',
      byName[n] && String(byName[n].poeOut));
    ok(byName[n] && byName[n].poeIn === undefined, n + ' is a PSE only - no inlet');
  }
  ok(byName.lan1 && byName.lan1.poeIn === 6.5, 'lan1 draws 6.5 W ("Power consumption Max: < 6.5 W")',
    byName.lan1 && String(byName.lan1.poeIn));
  ok(byName.lan1 && byName.lan1.poeOut === undefined, 'lan1 is the PD inlet, not a PSE');
  ok(RUT.poe && RUT.poe.standard === '802.3at', 'the PSE standard is 802.3at - 30 W is Type 2',
    RUT.poe && RUT.poe.standard);
  ok(RUT.poe && RUT.poe.budgetW === 90, 'against a 90 W budget ("PoE Power Budget (at PSE) 90 W")',
    RUT.poe && String(RUT.poe.budgetW));
  ok(/^https:\/\/solwise\.co\.uk\/downloads\/files\/Datasheet_RUT951/.test(String(RUT.poe.sourceUrl)),
    'cited to the datasheet itself', RUT.poe && RUT.poe.sourceUrl);
  ok(/30 W Max/.test(String(RUT.poe.note)) && /PoE Max/.test(String(RUT.notes)),
    'the notes keep the printed rows the numbers came from');
  ok(/30 W each/.test(String(RUT.description)) && /90 W budget/.test(String(RUT.description)),
    'the description and the ports agree', RUT.description);
}

section('The loaded hardware takes those numbers, and the ceiling is a number the engine can apply');
{
  const t = new Topology();
  const rut = t.addDevice(RUT, 'rut');
  const pse = PSE.map(function (n) { return rut.interfaces.get(n); });
  ok(pse.every(function (i) { return typeof i.poeOut === 'number' && i.poeOut === 30; }),
    'all three PSE sockets resolve to the number 30',
    pse.map(function (i) { return i.name + '=' + typeof i.poeOut + ':' + i.poeOut; }).join(' '));
  ok(pse.every(function (i) { return i.hardware.poeOutDeclared === true; }),
    'declared in the spec, not inferred by the engine');
  const inlet = rut.interfaces.get('lan1');
  ok(inlet.poeIn === 6.5, 'lan1 requests 6.5 W from the cable (' + inlet.poeIn + ')');
  ok(rut.poeBudget === 90, 'poeBudget is 90 W (' + rut.poeBudget + ')');
}

section('A 40 W device on a 30 W socket is capped at 30 W - the ceiling the boolean could not state');
{
  const t = new Topology();
  t.addDevice(RUT, 'rut');
  t.addDevice(HEAVY, 'ap');
  t.connect('ap', 'eth0', 'rut', 'lan2');
  const sim = new Simulator(t);
  const entry = sim.computePoe()[0];
  const p = entry.ports.filter(function (x) { return x.iface === 'lan2'; })[0];
  ok(p && p.powered === true, 'the port is powered');
  ok(p && p.draw === 30, 'and hands out 30 W, not the 40 W asked for (' + (p && p.draw) + ')');
  ok(p && p.requested === 40, 'the ask is kept beside the allocation (' + (p && p.requested) + ')');
  ok(t.getDevice('rut').poeDraw() === 30, 'poeDraw() bills 30 W, not the 1 W a boolean summed to (' +
    t.getDevice('rut').poeDraw() + ')');
}

section('90 W is the budget: three 25.5 W devices fit');
{
  const t = new Topology();
  t.addDevice(RUT, 'rut');
  ['lan2', 'lan3', 'wan1'].forEach(function (port, i) {
    t.addDevice(AT_PD, 'ap' + i);
    t.connect('ap' + i, 'eth0', 'rut', port);
  });
  const sim = new Simulator(t);
  const entry = sim.computePoe()[0];
  ok(entry.budget === 90, 'the run counts against 90 W (' + entry.budget + ')');
  ok(entry.ports.filter(function (p) { return p.powered; }).length === 3, 'all three are powered');
  ok(entry.used === 76.5, '76.5 W of 90 W in use (' + entry.used + ')');
  const cli = new CliSession(t.getDevice('rut'), t, sim);
  const said = cli.run('show power inline').output.join('\n');
  ok(/^Available:90\.0\(w\) Used:76\.5\(w\) Remaining:13\.5\(w\)$/m.test(said),
    'show power inline prints the 90 W budget', said.split('\n')[0]);
}

section('The budget binds: two 30 W bookings leave 30 W, and a third 40 W ask is refused');
{
  const t = new Topology();
  t.addDevice(RUT, 'rut');
  // Three 40 W PDs on three 30 W sockets: each is capped to 30 W in the booking, so the first two spend
  // 60 W of the 90 W budget and the third asks 40 W against the 30 W that is left. The budget test uses
  // the ask, not the capped allocation - a box denies a port when the reserve would overrun.
  ['lan2', 'lan3', 'wan1'].forEach(function (port, i) {
    t.addDevice(HEAVY, 'pd' + i);
    t.connect('pd' + i, 'eth0', 'rut', port);
  });
  const sim = new Simulator(t);
  const entry = sim.computePoe()[0];
  const denied = entry.ports.filter(function (p) { return !p.powered; });
  ok(denied.length === 1 && denied[0].iface === 'wan1', 'wan1 is the socket refused',
    denied.map(function (p) { return p.iface; }).join(','));
  ok(denied[0] && /PSE budget exhausted: 40 W requested, 30 W left/.test(denied[0].reason),
    'and says why in the box own sentence', denied[0] && denied[0].reason);
  ok(entry.used === 60, '60 W of the 90 W budget is booked (' + entry.used + ')');
}

section('The router is a PD: a Type-1 15.4 W socket still boots it at 6.5 W');
{
  const t = new Topology();
  t.addDevice(UDR, 'udr');
  t.addDevice(RUT, 'rut');
  t.connect('rut', 'lan1', 'udr', 'eth0');
  const sim = new Simulator(t);
  const entry = sim.computePoe()[0];
  const p = entry.ports.filter(function (x) { return x.pd === 'rut'; })[0];
  ok(p && p.powered === true, 'LAN1 is powered from the 15.4 W af socket');
  ok(p && p.draw === 6.5, 'drawing 6.5 W (' + (p && p.draw) + ') - a 21.5 W inlet would have been refused ' +
    'here, though the sheet says a Type-1 feed runs the box');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
