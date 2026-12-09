'use strict';
// The QFX5210-64C is a 66-socket panel, and half its port-speed story is a channel speed.
//
// The model is 64 because of the QSFP28 cages; the panel is 66 because of the two SFP+ cages
// beside them. #2174 added that pair and rewrote the breakout sentence; nothing kept either
// claim, so this suite pins the census the notes argue for:
//
//   juniper.net hardware guide, "QFX5210-64C Port Panel Overview"
//   https://www.juniper.net/documentation/us/en/hardware/qfx5210/qfx5210.pdf -
//     "The port panel of the QFX5210-64C has 64 quad small form-factor pluggable plus (QSFP28)
//      ports ... It also has two small form-factor plus (SFP+) ports for 1-Gigabit Ethernet or
//      10-Gigabit Ethernet interfaces."
//     "Until the behavior change in 19.1R1 ... When a lower port is channelized, the
//      corresponding higher port is disabled to regulate the number of allowed phy ports to 128"
//     "Ports 32 to 63 are not eligible for 4x10G breakout."
//     "Beginning in Junos OS 19.1R1 ... the channelization is not restricted only to the first
//      32 front panel ports."
//   Junos Interfaces guide Table 74 (port speed for QFX switches) - PIC 0 ports 0-63 are
//     "40 Gbps 100 Gbps"; 25G/50G/10G are channel speeds, so they belong in neither speedCaps
//     nor the port's stored rate.
//   juniper.net QFX5210 specs page - density row "128 x 10/25GbE" and "64 x 50/100GbE", which
//     is what 4-lane and 2-lane breakout out of 32 channelizable cages actually gives before
//     19.1R1. The flat "128x 50G" this file used to print was unreachable on that behaviour.
//
// Observed, not fixed (#2174): the vendor never prints the two SFP+ interface names - the
// port-speed table stops at port 63 - so the pair keeps its Ethernet65/Ethernet66 placeholders
// until a `show interfaces terse` capture names them. This suite asserts the placeholders are
// still placeholders *and* still explained, so a rename has to bring its evidence with it.
const path = require('path');
const { Topology } = require('../engine');
const media = require('../engine/media');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const sheet = catalog.filter(function (s) { return s.vendor === 'juniper' && s.model === 'QFX5210-64C'; })[0];
const t0 = new Topology();
const sw = sheet ? t0.addDevice(sheet, 'spine1') : null;
const names = sw ? Array.from(sw.interfaces.keys()) : [];
const cageNames = [];
for (let i = 0; i < 64; i++) cageNames.push('et-0/0/' + i);

section('The panel is 66 sockets: 64 QSFP28 cages and the SFP+ pair beside them');
ok(!!sheet, 'the QFX5210-64C is in the catalogue');
if (sheet) {
  ok(names.length === 66, 'the box offers 66 cableable ports, not the 64 the model number counts', String(names.length));
  ok(names.slice(0, 64).join(',') === cageNames.join(','),
    'the first 64 are et-0/0/0 .. et-0/0/63 in panel order', names.slice(0, 64).join(','));
  ok(names.slice(64).join(',') === 'Ethernet65,Ethernet66',
    'and the last two are the SFP+ pair, still the placeholders the file arrived with', names.slice(64).join(','));

  const cages = cageNames.map(function (n) { return sw.interfaces.get(n); });
  const pair = ['Ethernet65', 'Ethernet66'].map(function (n) { return sw.interfaces.get(n); });

  ok(cages.every(function (p) { return p && p.cage === 'qsfp28'; }), 'every QSFP28 cage is a qsfp28 connector');
  ok(cages.every(function (p) { return p && p.hardware && p.hardware.speedCaps.join(',') === '40000,100000'; }),
    'their ladder is 40G/100G exactly - 25G and 50G are channel speeds, not port speeds',
    cages[0] && cages[0].hardware.speedCaps.join(','));
  ok(cages.every(function (p) { return p && p.speed === '100G'; }),
    'and the stored rate is 100G, the default the guide names');

  ok(pair.every(function (p) { return p && p.cage === 'sfp+'; }), 'both extra cages are SFP+');
  ok(pair.every(function (p) { return p && p.hardware && p.hardware.speedCaps.join(',') === '1000,10000'; }),
    'they train at 1G and 10G, the two rates the guide gives them',
    pair[0] && pair[0].hardware.speedCaps.join(','));
  ok(pair.every(function (p) { return p && p.hardware && p.hardware.speedCaps.indexOf(100) === -1; }),
    'and 100M is not on that ladder - the pair is not a 100BASE cage');
}

section('What the SFP+ pair offers a cable is 1G and 10G, nothing slower');
if (sw) {
  ['Ethernet65', 'Ethernet66'].forEach(function (n) {
    const p = sw.interfaces.get(n);
    const offered = (p.hardware && p.hardware.media) || [];
    const slow = offered.filter(function (id) {
      const m = media.MEDIA[id];
      return m && typeof m.speedMbps === 'number' && m.speedMbps < 1000;
    });
    ok(slow.length === 0, n + ' offers no sub-1G medium (' + offered.length + ' accepted)', slow.join(','));
    ok(offered.some(function (id) { return id === '1000base-sx' || id === '1000base-lx'; }),
      n + ' does offer a 1G optic');
    ok(offered.some(function (id) { return id === '10gbase-sr' || id === '10gbase-lr'; }),
      n + ' does offer a 10G optic');
  });
}

section('The pair cables at 1G and at 10G, and a QSFP cage refuses an SFP');
{
  const isr = catalog.filter(function (s) { return s.vendor === 'cisco' && s.model === 'ISR 4331'; })[0];
  ok(!!isr, 'a 1G-only SFP peer is in the catalogue (Cisco ISR 4331 Gi0/0/0-sfp)');
  if (sw && isr) {
    const t = new Topology();
    const a = t.addDevice(sheet, 'spine1');
    const b = t.addDevice(isr, 'r1');
    const one = t.connect(a.id, 'Ethernet65', b.id, 'Gi0/0/0-sfp');
    ok(one && one.speedMbps === 1000, 'a 1G SFP trains the cage at 1000 Mbps', one && String(one.speedMbps));
    const mx = catalog.filter(function (s) { return s.vendor === 'juniper' && s.model === 'MX204'; })[0];
    ok(!!mx, 'a 10G-only SFP+ peer is in the catalogue (Juniper MX204 xe-0/1/0)');
    if (mx) {
      const c = t.addDevice(mx, 'mx1');
      const ten = t.connect(a.id, 'Ethernet66', c.id, 'xe-0/1/0');
      ok(ten && ten.speedMbps === 10000, 'and a 10G SFP+ brings the second cage up at 10000 Mbps',
        ten && String(ten.speedMbps));
    }
    let refused = null;
    try { t.connect(a.id, 'et-0/0/0', b.id, 'Gi0/0/2-sfp'); } catch (e) { refused = e; }
    ok(!!refused, 'an SFP in a QSFP28 cage is refused', refused && String(refused.code));
    if (refused) console.log('  ....  ' + String(refused.message).slice(0, 150));
  }
}

section('The prose carries both channelization regimes, and says the pair is unnamed');
if (sheet) {
  const d = String(sheet.description || '');
  ok(/64x QSFP28 cages/.test(d) && /plus 2x 1\/10G SFP\+/.test(d),
    'the description splits the panel the way the hardware guide does: 64 QSFP28 plus 2x 1/10G SFP+');
  ok(/19\.1R1/.test(d), 'it names the release at which the channelization rule changed');
  ok(/widest 50G build 64 ports/.test(d),
    'it gives the 50G ceiling under pre-19.1R1 behaviour (32 channelizable cages x 2), not a flat 128');
  ok(/capped at 128 PHY ports/.test(d), 'and states the 128-PHY ceiling the 4-lane arithmetic hits');
  ok(/32 cages x 4/.test(d), 'with the 25G/10G arithmetic spelled out');

  const notes = String(sheet.notes || '');
  ok(/OBSERVED, NOT FIXED/.test(notes) && /show interfaces terse/.test(notes),
    'the notes record why Ethernet65/Ethernet66 are placeholders, and what would name them');
  ok(/NetBox/.test(notes), 'and name the third-party library that was NOT used to guess the names');
  ok(Array.isArray(sheet.sources) && sheet.sources.length === 5,
    'five sources back the census', sheet.sources && String(sheet.sources.length));
  ok((sheet.sources || []).every(function (u) { return /^https:\/\//.test(u); }),
    'and every one is an https URL');
  ok(/two small form-factor plus \(SFP\+\) ports/.test(notes),
    'the notes quote the port-panel sentence the pair comes from');
  ok(/#2174/.test(notes), 'the notes point back at the issue');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
