'use strict';
// The last two CX 6200F rows: the 12-port box with a mixed uplink group (R8Q72A) and the 740 W
// 48-port (JL728A). Both are in the QuickSpecs the other six 6200 rows come from.
//
//   HPE Store R8Q72A   "12x 10/100/1000BASE-T Class 4 PoE ports, supporting up to 30W per port /
//                       2x 1/10G SFP ports; PHY-less / 2x 1 GbE ports"
//                      differentiator "12 Gigabit ports 2x 1G Ports + 2x 10G SFP+ Uplinks 139W"
//   IGSG Figure 14     "1 12p 1G Base-T Class4 PoE ports / 2 2p 1G Base-T ports / 3 2p 10G SFP+"
//   VSF Guide          reserved auto-stacking interfaces: "12-port switch models: 13 and 14",
//                      "6200 R8Q72A, R8V13A 13, 14" - so the plain 1G pair sits between the PoE
//                      block and the two cages, and the cages are 1/1/15-1/1/16.
//   HPE Store JL728A   "48x 10/100/1000BASE-T Class 4 PoE ports / 4x 1/10G SFP ports", "Fixed
//                      power supply (950W) / Up to 740W of Class 4 PoE Power"
//
// research/aruba-cx-6200f-12g-740w-census.md holds the evidence and the guide's own defective row.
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
const M12 = 'CX 6200F 12G CL4 PoE 2G/2SFP+';
const M740 = 'CX 6200F 48G CL4 PoE 4SFP+ 740W';

section('Both rows are in the catalogue, sourced, under the SKU people order');
[['12G', M12, 'R8Q72A'], ['740W', M740, 'JL728A']].forEach(function (row) {
  const s = specOf(row[1]);
  ok(!!s, row[0] + ': ' + row[1] + ' is present');
  if (!s) return;
  ok(s.vendor === 'aruba' && s.category === 'l3-switch', row[0] + ': an Aruba L3 switch');
  ok(s.sourceUrl === QS, row[0] + ': sourceUrl is the CX 6200 QuickSpecs', s.sourceUrl);
  ok((s.aliases || []).indexOf(row[2]) !== -1, row[0] + ': ' + row[2] + ' is an alias');
  ok(String(s.notes).indexOf(row[2]) !== -1, row[0] + ': the notes name ' + row[2]);
  ok((s.sources || []).indexOf(IGSG) !== -1, row[0] + ': the sources list the Installation Guide');
  ok((s.sources || []).indexOf(VSF) !== -1, row[0] + ': and the VSF guide that fixes the numbering');
});

section('The 12G panel is 12 PoE ports, then two plain 1G ports, then two cages');
{
  const t = new Topology();
  const sw = t.addDevice(specOf(M12), 'SW');
  ok(sw.interfaces.size === 16, '16 ports in all', String(sw.interfaces.size));
  const bad = [];
  for (let n = 1; n <= 16; n++) {
    const p = sw.interfaces.get('1/1/' + n);
    if (!p) { bad.push(n + ':missing'); continue; }
    if (n <= 12) {
      if (p.hardware.cage !== 'rj45') bad.push(n + ':cage=' + p.hardware.cage);
      if (p.hardware.poeOut !== 30) bad.push(n + ':poe=' + p.hardware.poeOut);
    } else if (n <= 14) {
      if (p.hardware.cage !== 'rj45') bad.push(n + ':cage=' + p.hardware.cage);
      if (p.hardware.poeOut) bad.push(n + ':poe=' + p.hardware.poeOut);
      if ((p.hardware.speedCaps || []).join(',') !== '10,100,1000') bad.push(n + ':caps=' + p.hardware.speedCaps);
    } else {
      if (p.hardware.cage !== 'sfp+') bad.push(n + ':cage=' + p.hardware.cage);
      if ((p.hardware.speedCaps || []).join(',') !== '1000,10000') bad.push(n + ':caps=' + p.hardware.speedCaps);
    }
  }
  ok(bad.length === 0, '1-12 are 30 W PoE RJ45, 13-14 plain 1G, 15-16 SFP+ at 1G/10G', bad.join(' '));
  ok(!sw.interfaces.has('1/1/17'), 'and there is no seventeenth port');
}

section('The 740 W row is the JL727A panel with a bigger supply');
{
  const t = new Topology();
  const sw = t.addDevice(specOf(M740), 'SW');
  ok(sw.interfaces.size === 52, '52 ports in all', String(sw.interfaces.size));
  const bad = [];
  for (let n = 1; n <= 48; n++) {
    const p = sw.interfaces.get('1/1/' + n);
    if (!p) { bad.push(n + ':missing'); continue; }
    if (p.hardware.cage !== 'rj45') bad.push(n + ':cage=' + p.hardware.cage);
    if (p.hardware.poeOut !== 30) bad.push(n + ':poe=' + p.hardware.poeOut);
  }
  ok(bad.length === 0, '1-48 are 30 W Class 4 PoE RJ45', bad.slice(0, 6).join(' '));
  const cages = [];
  for (let n = 49; n <= 52; n++) {
    const p = sw.interfaces.get('1/1/' + n);
    if (!p) { cages.push(n + ':missing'); continue; }
    if (p.hardware.cage !== 'sfp+') cages.push(n + ':cage=' + p.hardware.cage);
    if ((p.hardware.speedCaps || []).join(',') !== '1000,10000') cages.push(n + ':caps=' + p.hardware.speedCaps);
    if (p.hardware.poeOut) cages.push(n + ':poe=' + p.hardware.poeOut);
  }
  ok(cages.length === 0, '49-52 are 1G/10G SFP+ cages and not PSE ports', cages.join(' '));
  ok(!sw.interfaces.has('1/1/53'), 'no fifth cage');
}

section('PoE budgets: 139 W on the 12-port, 740 W on the 740 W row');
ok(specOf(M12).poe && specOf(M12).poe.budgetW === 139, 'R8Q72A: 139 W', specOf(M12).poe && String(specOf(M12).poe.budgetW));
ok(specOf(M740).poe && specOf(M740).poe.budgetW === 740, 'JL728A: 740 W', specOf(M740).poe && String(specOf(M740).poe.budgetW));
[['12G', M12], ['740W', M740]].forEach(function (r) {
  const caps = specOf(r[1]).capabilities || [];
  ok(caps.indexOf('poe-pse') !== -1, r[0] + ': claims poe-pse');
  ok(caps.indexOf('802.3af') !== -1 && caps.indexOf('802.3at') !== -1, r[0] + ': and af/at');
  ok(caps.indexOf('802.3bt') === -1, r[0] + ': nothing on this row is a 60 W PSE');
});

section('The console offers each port the ladder its row states');
{
  const t = new Topology();
  const sw = t.addDevice(specOf(M12), 'SW');
  const s = new CliSession(sw, t, new Simulator(t));
  s.run('configure terminal');
  s.run('interface 1/1/15');
  ok(/^Speed 1G on /.test(s.run('speed 1000').output.join(' ')), '12G: 1G is accepted on 1/1/15');
  ok(/^Speed 10G on /.test(s.run('speed 10000').output.join(' ')), '12G: 10G is accepted on 1/1/15');
  ok(/does not support 2\.5G/.test(s.run('speed 2500').output.join(' ')), '12G: 2.5G is refused on a cage');
  s.run('speed auto'); s.run('exit');
  s.run('interface 1/1/13');
  ok(/^Speed 1G on /.test(s.run('speed 1000').output.join(' ')), '12G: 1G is accepted on the plain 1G pair');
  ok(/does not support 10G/.test(s.run('speed 10000').output.join(' ')), '12G: 10G is refused on 1/1/13');
  s.run('speed auto'); s.run('exit');

  const t2 = new Topology();
  const sw2 = t2.addDevice(specOf(M740), 'SW');
  const s2 = new CliSession(sw2, t2, new Simulator(t2));
  s2.run('configure terminal');
  s2.run('interface 1/1/52');
  ok(/^Speed 1G on /.test(s2.run('speed 1000').output.join(' ')), '740W: 1G is accepted on the last cage');
  ok(/^Speed 10G on /.test(s2.run('speed 10000').output.join(' ')), '740W: 10G is accepted on the last cage');
  s2.run('speed auto'); s2.run('exit');
}

section('The 12G uplinks stack with the 48-port row over optics and DACs');
{
  const t = new Topology();
  const a = t.addDevice(specOf(M12), 'A');
  const b = t.addDevice(specOf(M740), 'B');
  const optic = media.canMate(a.interfaces.get('1/1/15').hardware, b.interfaces.get('1/1/49').hardware,
    { mediaId: '1000base-sx' });
  ok(optic.ok === true, 'a 1000BASE-SX optic joins 1/1/15 to 1/1/49', optic.code);
  const dac = media.canMate(a.interfaces.get('1/1/16').hardware, b.interfaces.get('1/1/50').hardware,
    { mediaId: 'dac-10g' });
  ok(dac.ok === true && dac.speedMbps === 10000, 'and a 10G DAC runs at 10G', dac.code);
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
