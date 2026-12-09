'use strict';
// EOS names a multi-lane cage `<port>/<lane>`; a bare `Ethernet3` is a port *number*, not a name.
//
// Five Arista specs had copied the port numbers out of the 7060X/7260X Q&A's port-mode tables
// ("Ports 1 - 32", "Ports 65 - 66") straight into their port names. #2157 renamed four of them;
// the fifth, `7260QX-64`, stays flat because EOS names a *single-lane* port `Ethernet <port #>`
// and its cages can never break out (#2156). This suite is the guard for both halves: the names
// and their front-panel order, the single-lane pair that must stay flat, the 40G box that must
// stay flat and say which rule keeps it there - and the prose, because the rename left two files
// arguing in their own notes that the cages were still `Ethernet1-32`.
//
// Sources (read 2026-12-09):
//   https://www.arista.com/assets/data/pdf/7060X_7260X_QA.pdf - "For 100GbE the master lane is
//     x/1, for 50GbE x/1 and x/3, and for 25GbE and 10GbE x/1, x/2, x/3 and x/4", worked example
//     "7060CX32(config)#interface ethernet 3/1", prompt "7060CX32(config-if-Et3/1)".
//   https://www.arista.com/en/um-eos/eos-ethernet-ports - "Multi-lane (or flexible lane) ports use
//     the following naming scheme: Ethernet <port #>/<lane #>"; single-lane ports are "always
//     modeled as a single interface" and named "Ethernet <port #>"; its breakout transcript
//     prints `Et45/1` .. `Et45/4` for one QSFP.
//   https://www.arista.com/assets/data/pdf/Datasheets/7060X_7260X_DS.pdf - note 1, QSFP+ to
//     4x SFP+ cabling "Not supported on 7260QX-64 QSFP+ ports", Max 10GbE Ports 2.
//   SONiC's Arista platform map (ansible/module_utils/port_utils.py) - hwsku Arista-7060CX-32S-Q32,
//     Arista-7260CX-64, Arista-7060DX5-64S and Arista-7260QX-64, ASIC port to interface name.
//   https://netboxlabs.com/ndx/arista/arista-dcs-7060cx-32s-r/ - the 34 names plus Management1.
const path = require('path');
const { Topology } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function sheetOf(model) { return catalog.filter(function (s) { return s.vendor === 'arista' && s.model === model; })[0]; }
function range(n) { const a = []; for (let i = 1; i <= n; i++) a.push(i); return a; }

// The four renamed members: cages = counted from the model's own front panel.
const RENAMED = [
  { model: '7060CX-32S', cages: 32, cage: { speed: '100G', connector: 'qsfp28', caps: '10000,25000,40000,50000,100000' } },
  { model: '7060CX2-32S', cages: 32, cage: { speed: '100G', connector: 'qsfp28', caps: '40000,100000' } },
  { model: '7260CX-64', cages: 64, cage: { speed: '100G', connector: 'qsfp28', caps: '10000,25000,40000,50000,100000' } },
  { model: '7060DX5-64S', cages: 64, cage: { speed: '400G', connector: 'qsfpdd', caps: '400000,200000,100000,40000,25000' } }
];

section('The 100G and 400G members name every cage by its master lane');
RENAMED.forEach(function (row) {
  const s = sheetOf(row.model);
  console.log('  ' + row.model + ':');
  ok(!!s, 'the model is in the catalogue');
  if (!s) return;
  const ports = s.interfaces || [];
  ok(!s.portTemplate, 'no portTemplate is left to regenerate flat names');
  ok(ports.length === row.cages + 2, row.cages + ' cages plus the SFP+ pair, and nothing else', String(ports.length));

  const want = range(row.cages).map(function (n) { return 'Ethernet' + n + '/1'; });
  const cages = ports.filter(function (p) { return /^Ethernet\d+\/1$/.test(p.name); });
  ok(cages.map(function (p) { return p.name; }).join(',') === want.join(','),
    'the cages are Ethernet1/1 .. Ethernet' + row.cages + '/1 in panel order',
    cages.length + ' slashed ports');
  ok(cages.every(function (p) { return p.connector === row.cage.connector && p.speed === row.cage.speed; }),
    'every cage is a ' + row.cage.connector + ' at ' + row.cage.speed);
  ok(cages.every(function (p) { return (p.speedCaps || []).join(',') === row.cage.caps; }),
    'the speed ladder is ' + row.cage.caps, cages[0] && (cages[0].speedCaps || []).join(','));

  const flat = ports.filter(function (p) { return /^Ethernet\d+$/.test(p.name); });
  const pair = ['Ethernet' + (row.cages + 1), 'Ethernet' + (row.cages + 2)];
  ok(flat.map(function (p) { return p.name; }).join(',') === pair.join(','),
    'only the single-lane SFP+ pair is flat: ' + pair.join(' and '),
    flat.map(function (p) { return p.name; }).join(','));
  ok(flat.every(function (p) { return p.connector === 'sfp+'; }), 'and both are SFP+ cages');

  // The prose this run repairs: a file that renamed its ports and still says it did not.
  ok(!/keeps the block name/.test(String(s.notes)), 'the notes no longer claim the flat block is still in use');
  ok(!/is the same cage as Ethernet\d+\/1/.test(String(s.notes)), 'and do not call the single-lane pair a cage');
});

section('7260QX-64 stays flat, and says why');
{
  const s = sheetOf('7260QX-64');
  ok(!!s, 'the 40G box is in the catalogue');
  const t = new Topology();
  const sw = t.addDevice(s, 'spine1');
  const dev = t.devices.get(sw.id);
  const names = [...dev.interfaces.keys()];
  ok(names.length === 66, '66 ports: 64 QSFP+ cages and the pair', String(names.length));
  ok(names.slice(0, 64).join(',') === range(64).map(function (n) { return 'Ethernet' + n; }).join(','),
    'the cages are flat Ethernet1 .. Ethernet64', names.slice(0, 3).join(','));
  ok(!names.some(function (n) { return /\/1$/.test(n); }),
    'no cage carries a lane suffix - this is the member whose cages cannot subdivide');
  ok(dev.interfaces.get('Ethernet1').cage === 'qsfp+' && dev.interfaces.get('Ethernet1').speed === '40G',
    'each flat cage is a 40G QSFP+');
  // #2156 settled this from vendor text, so the file has to carry the rule that decides it.
  ok(/stay flat/i.test(String(s.notes)), 'the notes say the cages stay flat on purpose');
  ok(/single-lane/i.test(String(s.notes)) && /fixed-lane/i.test(String(s.notes)),
    'and name the EOS rule: a single-lane port is one interface, numbered by its port');
  ok(/Not supported on 7260QX-64 QSFP\+ ports/.test(String(s.notes)),
    'and the datasheet sentence that makes these cages single-lane - no QSFP+ to 4x SFP+ cabling');
  ok((s.sources || []).some(function (u) { return /eos-ethernet-ports/.test(u); }),
    'the EOS Ethernet Ports page that states the rule is in the sources');
  // The rule is vendor text; the artefacts are the box. Both are cited, so both are pinned (#2156).
  ok(/arista_7260_deploy/.test(String(s.notes)) && /sonic_lab_links/.test(String(s.notes)),
    'and the notes cite the startup config and cabling record for this hwsku, not just the manual');
}

section('The printed names reach the console');
{
  const t = new Topology();
  const sw = t.addDevice(sheetOf('7060CX-32S'), 'leaf1');
  const dev = t.devices.get(sw.id);
  const cli = new CliSession(dev, t, null);
  const brief = (cli.run('show ip interface brief').output || []).map(String).join('\n');
  ok(brief.indexOf('Ethernet3/1') !== -1, 'show ip interface brief lists Ethernet3/1 - the Q&A example port');
  ok(!/Ethernet3\s/.test(brief), 'and not the bare port number the table prints');
  const one = (cli.run('show interfaces Ethernet3/1').output || []).map(String);
  ok(String(one[0]).indexOf('Ethernet3/1') === 0, 'show interfaces Ethernet3/1 answers about that port', one[0]);
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
