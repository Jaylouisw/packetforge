'use strict';
// The 7060CX-32S and 7060CX2-32S named their 32 QSFP cages `Ethernet1`..`Ethernet32`.
//
// Those are the port *numbers* the Arista datasheet's port-mode table prints, not the names an
// EOS box prints. The family Q&A states the addressing rule and then types it on this platform:
//
//   "For 100GbE the master lane is x/1, for 50GbE x/1 and x/3, and for 25GbE and 10GbE
//    x/1, x/2, x/3 and x/4"
//   "7060CX32(config)#interface ethernet 3/1"
//   https://www.arista.com/assets/data/pdf/7060X_7260X_QA.pdf
//
// and the NetBox community device-type library files both 7060CX-32S and both 7060CX2-32S builds
// with exactly the names under test - Ethernet1/1 .. Ethernet32/1 as 100gbase-x-qsfp28, then
// Ethernet33 and Ethernet34 as 10gbase-x-sfpp:
//
//   https://netboxlabs.com/ndx/arista/arista-dcs-7060cx-32s-r/
//   device-types/Arista/DCS-7060CX2-32S-R.yaml (netbox-community/devicetype-library)
//
// The SFP+ pair stays flat because it is not a cage and has no master lane. What this suite pins
// down is the panel: 32 cages named with the master-lane suffix, the pair flat and in front-panel
// order, the connector and speed ladder untouched by the rename - and that the suffix survives the
// round trip through `addDevice()`, where a portTemplate could only ever have generated flat names.
const path = require('path');
const { Topology } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function sheetOf(model) { return catalog.filter(function (s) { return s.vendor === 'arista' && s.model === model; })[0]; }

const QA = 'https://www.arista.com/assets/data/pdf/7060X_7260X_QA.pdf';

[
  { model: '7060CX-32S', caps: '10000,25000,40000,50000,100000' },
  { model: '7060CX2-32S', caps: '40000,100000' }
].forEach(function (row) {
  const s = sheetOf(row.model);
  console.log('');
  console.log(row.model + ':');
  ok(!!s, row.model + ' is in the catalogue');
  if (!s) return;

  const ports = s.interfaces || [];
  ok(ports.length === 34, row.model + ': 32 cages plus the SFP+ pair are declared, and nothing else', String(ports.length));
  ok(!s.portTemplate, row.model + ': no portTemplate is left to regenerate flat names');

  const cages = ports.filter(function (p) { return /^Ethernet\d+\/1$/.test(p.name); });
  ok(cages.length === 32, row.model + ': 32 cages carry the master-lane suffix', String(cages.length));
  const expected = [];
  for (let n = 1; n <= 32; n++) expected.push('Ethernet' + n + '/1');
  ok(cages.map(function (p) { return p.name; }).join(',') === expected.join(','),
    row.model + ': the cages are Ethernet1/1 .. Ethernet32/1 in panel order',
    cages.map(function (p) { return p.name; }).slice(0, 4).join(','));
  ok(cages.every(function (p) { return p.connector === 'qsfp28' && p.type === 'ethernet'; }),
    row.model + ': every cage is a QSFP28 ethernet port');
  ok(cages.every(function (p) { return (p.speedCaps || []).join(',') === row.caps; }),
    row.model + ': the speed ladder is unchanged by the rename (' + row.caps + ')',
    cages[0] && (cages[0].speedCaps || []).join(','));

  const flat = ports.filter(function (p) { return /^Ethernet\d+$/.test(p.name); });
  ok(flat.map(function (p) { return p.name; }).join(',') === 'Ethernet33,Ethernet34',
    row.model + ': only the SFP+ pair is flat - Ethernet33 and Ethernet34, the pair the Q&A numbers 33-34',
    flat.map(function (p) { return p.name; }).join(','));
  ok(flat.every(function (p) { return p.connector === 'sfp+' && (p.speedCaps || []).indexOf(10000) !== -1; }),
    row.model + ': and both are 1/10G SFP+ cages');

  const flatCage = ports.filter(function (p) { return /^Ethernet([1-9]|[12]\d|3[0-2])$/.test(p.name); });
  ok(flatCage.length === 0, row.model + ': no cage is left under the datasheet number',
    flatCage.map(function (p) { return p.name; }).join(','));

  ok(String(s.notes).indexOf('master lane') !== -1,
    row.model + ': the notes state the master-lane rule the names come from');
  ok((s.sources || []).indexOf(QA) !== -1, row.model + ': and cite the Q&A the rule was read in');
});

console.log('');
console.log('The names survive addDevice(), where a portTemplate could only generate flat ones:');
{
  const s = sheetOf('7060CX-32S');
  const t = new Topology();
  const sw = t.addDevice(s, 'leaf1');
  const dev = t.devices.get(sw.id);
  const names = [...dev.interfaces.keys()];
  ok(names.length === 34, 'the built device has 34 ports', String(names.length));
  ok(dev.interfaces.has('Ethernet1/1') && dev.interfaces.has('Ethernet32/1'),
    'Ethernet1/1 and Ethernet32/1 are the ports the spec named');
  ok(!dev.interfaces.has('Ethernet1') && !dev.interfaces.has('Ethernet3'),
    'and Ethernet1 / Ethernet3 - the datasheet numbering - are not ports at all');
  ok(names[0] === 'Ethernet1/1' && names[33] === 'Ethernet34',
    'front-panel order is 1/1 first and the second SFP+ last', names[0] + ' .. ' + names[33]);
  const p = dev.interfaces.get('Ethernet3/1');
  ok(p && p.cage === 'qsfp28' && p.speed === '100G', 'Ethernet3/1 is the 100G cage the Q&A configures',
    p && p.cage + ' ' + p.speed);

  const cli = new CliSession(dev, t, null);
  const brief = (cli.run('show ip interface brief').output || []).map(String).join('\n');
  ok(brief.indexOf('Ethernet3/1') !== -1, 'show ip interface brief lists Ethernet3/1, not Ethernet3');
  const one = (cli.run('show interfaces Ethernet3/1').output || []).map(String);
  ok(String(one[0]).indexOf('Ethernet3/1') === 0,
    'and show interfaces Ethernet3/1 answers about that port, by the name the panel gives it', one[0]);
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
