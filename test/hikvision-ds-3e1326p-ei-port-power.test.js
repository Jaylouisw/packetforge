'use strict';
// The DS-3E1326P-EI: 24 sockets, a vendor-printed 30 W per port, and a spec that stated neither number.
//
// The datasheet (2020-03-31) prints the PoE power supply block as one row with three cells:
//
//   PoE port         Ports 1 to 24
//   Max. port power  30 W
//   PoE power budget 370 W
//
// and the row above it names the standard: "PoE standard - Ports 1 to 24: IEEE 802.3af, IEEE 802.3at",
// "PoE power pin - Ethernet cables 1/2/3/6 and 4/5/7/8 provide power supply simultaneously". The spec
// quoted "30 W per port" in its prose and carried `poe.budgetW: 370`, but every one of the 24 ports still
// said `poeOut: true` - the schema's "sources power, wattage unstated" bit:
//
//   * `Device.poeDraw()` (engine/device.js) adds `iface.poeOut` straight into the watt total, so `true`
//     is 1 W. Twenty-four powered ports billed 24 W against a 370 W supply.
//   * `poePortCeiling()` (engine/simulator.js) returns null for anything that is not a number
//     (`typeof w !== 'number'`), so the printed 30 W ceiling was enforced nowhere: a 40 W PD cabled to one
//     socket booked 40 W of the 370 W, and nothing stopped a single port from absorbing the whole budget.
//
// 30 W at the PSE is IEEE 802.3at Type 2, which is the standard the same table names and the class the
// ports already declared (`poeOutClass: "PoE+"`), so the standard is recorded beside the number.
//
// This is the defect class #1976 fixed on the RUT951 PoE+ and the UniFi 24/48 PoE specs carry pinned:
// a boolean where the vendor printed watts.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ✓ ' + msg); }
  else { failed++; console.error('  ✗ ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const find = function (model) { return catalog.filter(function (s) { return s.model === model; })[0]; };
const SW = find('ds-3e1326p-ei');
// A 40 W PD: FS's AP-N515 prints "Power Consumption 40W", above this switch's 30 W socket.
const HEAVY = find('AP-N515');
// A 25.5 W Class-4 802.3at PD - the Type 2 PD ceiling, inside the 30 W PSE allocation.
const AT_PD = find('Catalyst 9162I');

if (!SW || !HEAVY || !AT_PD) {
  console.error('  ✗ a spec this test needs is not in the catalogue');
  process.exit(1);
}

const PSE = [];
for (let i = 1; i <= 24; i++) PSE.push('poe' + i);

section('The spec states the vendor row, not the schema "sources power" bit');
{
  const booleans = SW.interfaces.filter(function (i) { return i.poeOut === true; });
  ok(booleans.length === 0, 'no port says poeOut: true any more',
    booleans.map(function (i) { return i.name; }).join(', '));
  const byName = {};
  for (const i of SW.interfaces) byName[i.name] = i;
  ok(PSE.every(function (n) { return byName[n] && byName[n].poeOut === 30; }),
    'all 24 PoE ports source 30 W ("Max. port power 30 W")',
    PSE.filter(function (n) { return !byName[n] || byName[n].poeOut !== 30; }).join(', '));
  ok(PSE.every(function (n) { return byName[n] && byName[n].poeOutClass === 'PoE+'; }),
    'every socket is still classed PoE+');
  ok(byName.combo1 && byName.combo1.poeOut === false && byName.combo2 && byName.combo2.poeOut === false,
    'the two gigabit combos say false - the PoE rows name ports 1 to 24 only',
    [byName.combo1 && String(byName.combo1.poeOut), byName.combo2 && String(byName.combo2.poeOut)].join(','));
  ok(SW.poe && SW.poe.budgetW === 370, 'against a 370 W budget ("PoE power budget 370 W")',
    SW.poe && String(SW.poe.budgetW));
  ok(SW.poe && SW.poe.standard === '802.3at', 'the PSE standard is 802.3at - 30 W is Type 2',
    SW.poe && SW.poe.standard);
  ok(/Datasheet-of-DS-1326P-EI/.test(String(SW.poe.sourceUrl)), 'cited to the datasheet itself',
    SW.poe && SW.poe.sourceUrl);
  ok(/Max\. port power 30 W/.test(String(SW.poe.note)) && /PoE power budget 370 W/.test(String(SW.poe.note)),
    'the poe note keeps the printed row the numbers came from');
  ok(/30 W per port/.test(String(SW.description)) && /370 W budget/.test(String(SW.description)),
    'the description and the ports agree', SW.description);
}

section('The loaded hardware takes those numbers, and the ceiling is a number the engine can apply');
{
  const t = new Topology();
  const sw = t.addDevice(SW, 'sw');
  const ports = PSE.map(function (n) { return sw.interfaces.get(n); });
  ok(ports.every(function (i) { return typeof i.poeOut === 'number' && i.poeOut === 30; }),
    'all 24 ports resolve to the number 30',
    ports.filter(function (i) { return i.poeOut !== 30; }).map(function (i) { return i.name; }).join(','));
  ok(ports.every(function (i) { return i.hardware.poeOutDeclared === true; }),
    'declared in the spec, not inferred by the engine');
  ok(sw.poeBudget === 370, 'poeBudget is 370 W (' + sw.poeBudget + ')');
  const up = sw.interfaces.get('combo1');
  ok(up.hardware.poeOut === false, 'a combo uplink is a stated no, not a 15.4 W Type-1 socket the engine inferred',
    String(up.hardware.poeOut));
  ok(up.hardware.poeOutDeclared === true, 'and the spec said so, rather than the engine guessing');
  ok(sw.interfaces.get('combo2').hardware.poeOut === false, 'the second combo likewise');
}

section('A 40 W device on a 30 W socket is capped at 30 W - the ceiling the boolean could not state');
{
  const t = new Topology();
  t.addDevice(SW, 'sw');
  t.addDevice(HEAVY, 'ap');
  t.connect('ap', 'eth0', 'sw', 'poe1');
  const sim = new Simulator(t);
  const entry = sim.computePoe()[0];
  const p = entry.ports.filter(function (x) { return x.iface === 'poe1'; })[0];
  ok(p && p.powered === true, 'the port is powered');
  ok(p && p.draw === 30, 'and hands out 30 W, not the 40 W asked for (' + (p && p.draw) + ')');
  ok(p && p.requested === 40, 'the ask is kept beside the allocation (' + (p && p.requested) + ')');
  ok(t.getDevice('sw').poeDraw() === 30, 'poeDraw() bills 30 W, not the 1 W a boolean summed to (' +
    t.getDevice('sw').poeDraw() + ')');
}

section('A 25.5 W Class-4 PoE+ device runs at its own ceiling - the cap is not a downgrade');
{
  const t = new Topology();
  t.addDevice(SW, 'sw');
  t.addDevice(AT_PD, 'ap');
  t.connect('ap', 'eth0', 'sw', 'poe9');
  const sim = new Simulator(t);
  const p = sim.computePoe()[0].ports.filter(function (x) { return x.iface === 'poe9'; })[0];
  ok(p && p.powered === true, 'poe9 powers the 25.5 W AP');
  ok(p && p.draw === 25.5, 'at the full 25.5 W, with no cap applied (' + (p && p.draw) + ')');
  ok(!(p && p.requested), 'nothing is recorded as capped');
  // poeDraw() bills each socket at the wattage it declares (30 W here), not the PD's own draw: it is the
  // reservation the box makes, which is why a boolean's 1 W was so wrong.
  ok(t.getDevice('sw').poeDraw() === 30, 'poeDraw() reserves the socket ceiling, 30 W (' + t.getDevice('sw').poeDraw() + ')');
}

section('24 x 30 W is 720 W: the 370 W budget binds, at twelve full sockets');
{
  const t = new Topology();
  t.addDevice(SW, 'sw');
  // Twelve 40 W PDs: each socket books its 30 W ceiling, so twelve spend 360 W of the 370 W budget. The
  // thirteenth asks 40 W into the 10 W that is left, and `Topology.connect()` refuses the cable - the
  // validation rule sums the declared ceilings, 13 x 30 = 390 W against 370 W.
  for (let i = 0; i < 12; i++) {
    t.addDevice(HEAVY, 'pd' + i);
    t.connect('pd' + i, 'eth0', 'sw', PSE[i]);
  }
  const sim = new Simulator(t);
  const entry = sim.computePoe()[0];
  ok(entry.budget === 370, 'the run counts against 370 W (' + entry.budget + ')');
  ok(entry.ports.filter(function (p) { return p.powered; }).length === 12, 'twelve sockets are powered');
  ok(entry.used === 360, '360 W of the 370 W budget is booked (' + entry.used + ')');
  const cli = new CliSession(t.getDevice('sw'), t, sim);
  const said = cli.run('show power inline').output.join('\n');
  ok(/^Available:370\.0\(w\) Used:360\.0\(w\) Remaining:10\.0\(w\)$/m.test(said),
    'show power inline prints the 370 W budget', said.split('\n')[0]);

  t.addDevice(HEAVY, 'pd12');
  let err = null;
  try { t.connect('pd12', 'eth0', 'sw', 'poe13'); } catch (e) { err = e; }
  ok(err && err.code === 'E_POE_BUDGET', 'the thirteenth 40 W cable is refused', err && err.code);
  ok(err && /PoE budget exceeded: 13 powered ports draw 390 W of a 370 W budget/.test(err.message),
    'the refusal counts the ceilings, 13 x 30 W = 390 W', err && err.message);
  ok(err && /poe13/.test(err.message), 'and names the socket');
}

section('One socket can no longer absorb the whole supply');
{
  // The boolean let a single port book every watt the box has. With the ceiling stated, the same 40 W
  // ask is a 30 W booking, and the rest of the budget stays available to the other sockets.
  const t = new Topology();
  t.addDevice(SW, 'sw');
  t.addDevice(HEAVY, 'ap');
  t.connect('ap', 'eth0', 'sw', 'poe24');
  const sim = new Simulator(t);
  const p = sim.computePoe()[0].ports.filter(function (x) { return x.iface === 'poe24'; })[0];
  ok(p && p.draw === 30, 'the last socket books 30 W (' + (p && p.draw) + ')');
  const sw = t.getDevice('sw');
  ok(sw.poeBudget - sw.poeDraw() === 340, 'and 340 W of the supply remains for the other 23 ports (' +
    (sw.poeBudget - sw.poeDraw()) + ')');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
