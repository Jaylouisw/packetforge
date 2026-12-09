'use strict';
// show-access-lists-port-names.test.js -- the port operand of an ACE is printed by the name the platform has
// for that port, not as the word that was typed.
//
// One Cisco Networking Academy lab types both halves in the same list and prints them a page later:
//
//   R1(config)# access-list 100 permit tcp host 192.168.10.3 host 10.2.2.1 eq 22
//   R1(config)# access-list 100 permit tcp any any eq 80
//   R1# show access-lists
//   Extended IP access list 100
//      10 permit tcp host 192.168.10.3 host 10.2.2.1 eq 22 (22 matches)
//      20 permit tcp any any eq www (111 matches)
//
// 80 comes back as `www` because the named-port list has an entry for it; 22 stays a number because the list
// does not (ssh is not an IOS ACL port name). A TechRepublic walk-through of the same prompt - and its
// transcription of the `eq ?` list - is the second witness, and says why 443 keeps its number: HTTPS at 443 and
// RDP at 3389 are what the article says the list still needs, i.e. this release has neither.
// research/show-access-lists-port-names.md holds the captures.
//
// What this file pins: the rewrite touches the port operand alone, `show running-config` still echoes the typed
// line (the half no capture in hand settles), and the rule counters - keyed by the typed text - still land on
// the line they belong to after the rewrite.
const path = require('path');
const { Topology, Simulator, runCommands, CliSession } = require('../engine');
const { loadCatalog } = require('../devices/registry');
const aclLib = require('../engine/acl');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail === undefined ? '' : '  [' + detail + ']')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices'));
function spec(v, m) {
  const s = catalog.find(function (x) { return x.vendor === v && x.model === m; });
  if (!s) throw new Error('spec not found: ' + v + '/' + m);
  return s;
}

// One access list on a router with nothing cabled: the question is what the printer says.
function listOf(lines) {
  const t = new Topology();
  const r = t.addDevice(spec('generic', 'generic-router'));
  const sim = new Simulator(t);
  runCommands(r, t, sim, ['configure terminal'].concat(lines).concat(['end']));
  return new CliSession(r, t, sim).run('show access-lists').output;
}

function rowFor(entry) {
  const out = listOf(['access-list 100 ' + entry]);
  const row = out.filter(function (l) { return /^\s+10 /.test(l); })[0];
  return (row || '').replace(/^\s+10\s+/, '');
}

console.log('A port the platform has a name for is printed by that name:');
{
  const pairs = [
    ['permit tcp any any eq 80', 'permit tcp any any eq www', 'a typed `eq 80` prints as `eq www`'],
    ['permit tcp any any eq 23', 'permit tcp any any eq telnet', 'a typed `eq 23` prints as `eq telnet`'],
    ['permit udp any host 10.0.0.5 eq 53', 'permit udp any host 10.0.0.5 eq domain',
      'a typed `eq 53` prints as `eq domain`, with the address untouched'],
    ['permit tcp any any eq 21', 'permit tcp any any eq ftp', 'a typed `eq 21` prints as `eq ftp`'],
    ['permit tcp any any eq 20', 'permit tcp any any eq ftp-data', 'a typed `eq 20` prints as `eq ftp-data`'],
    ['permit tcp any any eq 25', 'permit tcp any any eq smtp', 'a typed `eq 25` prints as `eq smtp`'],
    ['permit tcp any any eq 179', 'permit tcp any any eq bgp', 'a typed `eq 179` prints as `eq bgp`'],
    ['permit tcp any any eq 43', 'permit tcp any any eq whois', 'a typed `eq 43` prints as `eq whois`'],
    ['permit tcp any any eq 512', 'permit tcp any any eq exec', 'a typed `eq 512` prints as `eq exec`']
  ];
  for (const p of pairs) ok(rowFor(p[0]) === p[1], p[2], rowFor(p[0]));
}

console.log('A port the platform has no name for keeps its number:');
{
  const pairs = [
    ['permit tcp any any eq 22', 'the same line the academy lab prints beside its `eq www`'],
    ['permit tcp any any eq 443', 'HTTPS has no name in this list'],
    ['permit tcp any any eq 3389', 'RDP has no name either'],
    ['permit tcp any any eq 5060', 'an unregistered port stays a number'],
    ['permit tcp any any eq 514', '`cmd` and `syslog` both name 514 and no capture says which prints']
  ];
  for (const p of pairs) ok(rowFor(p[0]) === p[0], p[0] + ' stays as typed - ' + p[1], rowFor(p[0]));
}

console.log('A name the console accepts but the platform spells another way prints as the platform spells it:');
{
  ok(rowFor('permit tcp any any eq http') === 'permit tcp any any eq www',
    '`eq http` prints as `eq www`', rowFor('permit tcp any any eq http'));
  ok(rowFor('permit udp any any eq dns') === 'permit udp any any eq domain',
    '`eq dns` prints as `eq domain`', rowFor('permit udp any any eq dns'));
  ok(rowFor('permit tcp any any eq https') === 'permit tcp any any eq 443',
    '`eq https` prints as `eq 443`, because the box would hold a number there',
    rowFor('permit tcp any any eq https'));
  ok(rowFor('permit tcp any any eq ssh') === 'permit tcp any any eq 22',
    '`eq ssh` prints as `eq 22`', rowFor('permit tcp any any eq ssh'));
  ok(rowFor('permit tcp any any eq telnet') === 'permit tcp any any eq telnet',
    'a name that is already the platform spelling is unchanged',
    rowFor('permit tcp any any eq telnet'));
}

console.log('The other operators carry the same operand, and nothing else in the line moves:');
{
  ok(rowFor('permit tcp any any gt 1024') === 'permit tcp any any gt 1024',
    '`gt 1024` has no name and stays numeric', rowFor('permit tcp any any gt 1024'));
  ok(rowFor('permit tcp any any gt 21') === 'permit tcp any any gt ftp',
    '`gt 21` spells the same way `eq 21` does', rowFor('permit tcp any any gt 21'));
  ok(rowFor('permit tcp any any lt 23') === 'permit tcp any any lt telnet',
    '`lt 23` spells the same way `eq 23` does', rowFor('permit tcp any any lt 23'));
  ok(rowFor('permit tcp any any eq 80 log') === 'permit tcp any any eq www log',
    'the `log` flag after the operand survives the rewrite', rowFor('permit tcp any any eq 80 log'));
  ok(rowFor('deny tcp 10.0.0.0 0.0.0.255 host 10.9.9.9 eq 80')
      === 'deny tcp 10.0.0.0 0.0.0.255 host 10.9.9.9 eq www',
    'wildcards, `host` and the action are untouched',
    rowFor('deny tcp 10.0.0.0 0.0.0.255 host 10.9.9.9 eq 80'));
}

console.log('A standard list has no port operand and is not touched:');
{
  const out = listOf(['access-list 1 permit any']);
  ok(out.indexOf('    10 permit any') !== -1, 'the standard line prints unchanged', out.join(' | '));
}

console.log('The library helper, called directly:');
{
  ok(aclLib.displayPortName(80) === 'www', 'displayPortName(80) is www');
  ok(aclLib.displayPortName(22) === null, 'displayPortName(22) is null');
  ok(aclLib.displayPortName(514) === null, 'displayPortName(514) is null (two names, neither witnessed)');
  ok(aclLib.spellPorts('permit tcp any any eq 80') === 'permit tcp any any eq www',
    'spellPorts rewrites one operand');
  ok(aclLib.spellPorts('permit ip any any') === 'permit ip any any',
    'spellPorts leaves a line with no operator alone');
  ok(aclLib.spellPorts('permit tcp any any eq 80 gt 443') === 'permit tcp any any eq www gt 443',
    'spellPorts walks every operator in the line');
}

console.log('The counters still land on the line they belong to, and read back with the name:');
{
  const t = new Topology();
  const pc = t.addDevice(spec('generic', 'generic-pc'));
  const srv = t.addDevice(spec('generic', 'generic-server'));
  const r = t.addDevice(spec('generic', 'generic-router'));
  t.connect(pc.id, 'eth0', r.id, 'Gi0/0');
  t.connect(srv.id, 'eth0', r.id, 'Gi0/1');
  const sim = new Simulator(t);
  runCommands(pc, t, sim, ['configure terminal', 'interface eth0',
    'ip address 10.0.1.10 255.255.255.0', 'exit', 'ip default-gateway 10.0.1.1']);
  runCommands(srv, t, sim, ['configure terminal', 'interface eth0',
    'ip address 10.0.2.80 255.255.255.0', 'exit', 'ip default-gateway 10.0.2.1']);
  runCommands(r, t, sim, ['configure terminal',
    'interface Gi0/0', 'ip address 10.0.1.1 255.255.255.0', 'exit',
    'interface Gi0/1', 'ip address 10.0.2.1 255.255.255.0', 'exit',
    'access-list 110 permit tcp any host 10.0.2.80 eq 80',
    'access-list 110 deny ip any any',
    'interface Gi0/0', 'ip access-group 110 in', 'end']);

  const web = sim.openFlow({ proto: 'tcp', srcDevice: pc.id, dstDevice: srv.id, dstPort: 80, bytes: 600 });
  ok(web.ok === true, 'a TCP flow to port 80 is permitted by the rule typed as `eq 80`',
    web.ok ? '' : (web.code + ': ' + web.reason));

  const cli = new CliSession(r, t, sim);
  const out = cli.run('show access-lists').output;
  const webRow = out.filter(function (l) { return /permit tcp/.test(l); })[0] || '';
  ok(/\beq www \((?:\d+) match/.test(webRow),
    'the counting line prints `eq www` and carries a match count', webRow);
  const denyRow = out.filter(function (l) { return /deny ip/.test(l); })[0] || '';
  ok(/\bdeny ip any any\s*$/.test(denyRow), 'the deny line is untouched by the rewrite', denyRow);

  // The file is regenerated from the parsed entry on a box, so the saved line carries the name too. Two
  // captures: a CCNA lab that types `access-list 121 permit tcp any host 192.168.4.1 eq 80` and prints
  // `access-list 121 permit tcp any host 192.168.4.1 eq www` back from `show run` on IOS 15.4, and a 12.2
  // 1760 thread where a typed `eq 80` comes back `eq www` (beside a wildcard mask the box also normalised).
  const run = cli.run('show running-config').output;
  const saved = run.filter(function (l) { return /^access-list 110 /.test(l); });
  ok(saved.length === 2, 'the config carries both lines of ACL 110', saved.join(' | '));
  ok(saved[0] === 'access-list 110 permit tcp any host 10.0.2.80 eq www',
    'a rule typed `eq 80` is saved as `eq www`', saved[0]);
  ok(saved[1] === 'access-list 110 deny ip any any',
    'a line with no port operand is saved as it was typed', saved[1]);

  // A file the box cannot read back is not a file. Replaying the printed lines must restore the same rule,
  // which is the reason the spelling has to be one the parser takes (`spellPorts` only ever emits names that
  // are in the same table `parsePort` reads).
  runCommands(r, t, sim, ['configure terminal', 'no access-list 110']);
  ok(cli.run('show access-lists').output.join(String.fromCharCode(10)).indexOf('permit tcp') === -1,
    'the list is gone before the replay');
  runCommands(r, t, sim, ['configure terminal'].concat(saved, ['end']));
  const replayed = cli.run('show access-lists').output.filter(function (l) { return /permit tcp/.test(l); })[0] || '';
  ok(/eq www$/.test(replayed),
    'the replayed config gives the same rule, still spelled `eq www`', replayed);
  const again = sim.openFlow({ proto: 'tcp', srcDevice: pc.id, dstDevice: srv.id, dstPort: 80, bytes: 600 });
  ok(again.ok === true, 'and it still permits port 80', again.ok ? '' : (again.code + ': ' + again.reason));
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
