'use strict';
// The Edgecore AS4630 trio, named the way its own platform names its ports.
//
// The datasheets print the census and nothing else: 48 copper + 4 SFP28 + 2 QSFP28 for the
// -54TE/-54PE, and 36 x 2.5G + 12 x 10G + the same six uplinks for the -54NPE. What they do
// not print is a port name, so the names come from the platform tables that ship with the
// vendor's NOS - Accton-AS4630-54TE/port_config.ini (sonic-net/sonic-buildimage) and
// Accton-AS4630-54NPE/port_config.ini (edge-core/sonic-buildimage). Those files say the two
// 100G cages are Ethernet52 and Ethernet56 (alias hundredGigE53/54): the second one skips a
// name, and a spec that "fixed" it to Ethernet53 would be describing a port no NOS has.
//
// What this pins down: three members, 54 ports each, the 48 copper ports of the PoE members
// really source 90 W, the budgets are the sheets' (1500 W / 2100 W), the uplink rates and the
// capacity figures, and the -54TE's non-PoE-ness.
const path = require('path');
const { Topology } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(m) {
  const s = catalog.find(function (x) { return x.vendor === 'edgecore' && x.model === m; });
  if (!s) throw new Error('missing spec edgecore/' + m);
  return s;
}
function ports(s) {
  const t = new Topology();
  const d = t.addDevice(s, 'sw1');
  return t.devices.get(d.id).interfaces;
}
function cap(s) { return (s.capabilities || []); }

const TE = spec('AS4630-54TE'), PE = spec('AS4630-54PE'), NPE = spec('AS4630-54NPE');

console.log('\nThe family is three members, 54 ports each:');
[['AS4630-54TE', TE], ['AS4630-54PE', PE], ['AS4630-54NPE', NPE]].forEach(function (p) {
  const n = [...ports(p[1]).keys()].filter(function (k) { return /^Ethernet/.test(k); }).length;
  ok(n === 54, p[0] + ' carries 54 Ethernet ports (' + n + ')');
});
ok(ports(TE).has('mgmt0') && ports(TE).has('console'), 'and a management port and a console');

console.log('\nThe uplinks carry the platform names, including the one that skips:');
{
  const p = ports(TE);
  ok(['Ethernet48', 'Ethernet49', 'Ethernet50', 'Ethernet51'].every(function (n) { return p.has(n); }),
    'the four SFP28 are Ethernet48..51');
  ok(p.get('Ethernet48').speed === '25G' && p.get('Ethernet48').cage === 'sfp28',
    'declared 25G in an SFP28 cage (' + p.get('Ethernet48').speed + '/' + p.get('Ethernet48').cage + ')');
  ok(p.get('Ethernet48').speedCaps.indexOf(10000) !== -1, 'and they take 10G optics too');
  ok(p.has('Ethernet52') && p.has('Ethernet56'), 'the two 100G cages are Ethernet52 and Ethernet56');
  ok(!p.has('Ethernet53'), 'there is no Ethernet53 - the platform skips that name');
  ok(p.get('Ethernet56').cage === 'qsfp28' && p.get('Ethernet56').speed === '100G', 'Ethernet56 is a 100G QSFP28');
  ok(p.get('Ethernet52').speedCaps.indexOf(40000) !== -1, 'and 40G is accepted there, as the transceiver table prints');
}

console.log('\nPower is on the copper and only there:');
{
  const te = ports(TE);
  ok([...te.values()].every(function (i) { return !i.poeOut; }), 'the -54TE sources no power');
  ok(cap(TE).indexOf('poe-pse') === -1, 'and does not claim to');
  const pe = ports(PE), npe = ports(NPE);
  const pse = function (m) { return [...m.entries()].filter(function (e) { return /^Ethernet/.test(e[0]) && e[1].poeOut; }); };
  const pePse = pse(pe);
  const npePse = pse(npe);
  ok(pePse.length === 48 && pePse.every(function (e) { return e[1].poeOut === 90; }),
    'the -54PE sources 90 W from its 48 copper ports (' + pePse.length + ')');
  ok(npePse.length === 48 && npePse.every(function (e) { return e[1].poeOut === 90; }),
    'the -54NPE does the same on 48 ports (' + npePse.length + ')');
  ok(PE.poe && PE.poe.budgetW === 1500, 'the -54PE budget is the sheet 1500 W (' + (PE.poe && PE.poe.budgetW) + ')');
  ok(NPE.poe && NPE.poe.budgetW === 2100, 'the -54NPE budget is 2100 W (' + (NPE.poe && NPE.poe.budgetW) + ')');
  ok(/^https:\/\/www\.edge-core\.com\//.test(String(PE.poe.sourceUrl)), 'cited to Edgecore', PE.poe.sourceUrl);
  ok(cap(PE).indexOf('802.3bt') !== -1 && cap(NPE).indexOf('802.3bt') !== -1, 'both name 802.3bt, as the sheets do');
}

console.log('\nThe multi-gigabit split is the sheet split:');
{
  const p = ports(NPE);
  ok(p.get('Ethernet0').speed === '2.5G' && p.get('Ethernet35').speed === '2.5G', 'Ethernet0..35 are the 2.5G block');
  ok(p.get('Ethernet0').speedCaps.indexOf(100) !== -1, 'and reach down to 100M, as the port table prints');
  ok(p.get('Ethernet36').speed === '10G' && p.get('Ethernet47').speed === '10G', 'Ethernet36..47 are the 10G block');
  ok(p.get('Ethernet36').speedCaps.indexOf(5000) !== -1, 'which also takes 5G and 2.5G');
}

console.log('\nCapacity is the sheets\' own figure, read one-directionally:');
ok(TE.fabric && TE.fabric.capacityMbps === 348000, '348 Gbps on the 1G pair (' + (TE.fabric && TE.fabric.capacityMbps) + ')');
ok(NPE.fabric && NPE.fabric.capacityMbps === 510000, '510 Gbps on the multi-gig member (' + (NPE.fabric && NPE.fabric.capacityMbps) + ')');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
