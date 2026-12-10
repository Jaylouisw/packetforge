'use strict';
// A saved document that states an ACL entry this engine cannot enforce (#2202, through the load door).
//
// The prompt refuses `range` and `neq` - the two IOS port operators this console has no match arm for - so its
// own parser cannot write one. A hand-edited or foreign document can, and the load door copied `config.acls`
// through untouched, which produced the worst of both readings at once:
//
//   show running-config   ->  access-list 100 permit tcp any any range 80 443
//   show access-lists     ->  30 permit tcp any any range 80 443
//
// ...a line the console itself refuses to type back, so the lab could not be replayed from its own
// configuration (the fault #1413 fixed for an address), while `portMatches()` answered `false` for the operator
// it has no arm for - so the permit permitted nothing, and not even a counter moved (the fault #2202 measured on
// a hand-built entry).
//
// An entry no packet can match is dropped and the document is told, the way an address no port can have is
// dropped and reported. A list left with no entries goes with it, and with the `ip access-group` lines that
// applied it: an empty list prints no `access-list` line at all, so a binding left behind would name a group
// that is nowhere in the file.
//
// What a packet does is unchanged: an entry with no match arm could never match, and dropping it changes no
// verdict. That is asserted below, port by port, against the reading taken before the entry was refused.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const aclLib = require('../engine/acl');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices'));
function spec(v, m) {
  const s = catalog.find(function (x) { return x.vendor === v && x.model === m; });
  if (!s) throw new Error('spec not found: ' + v + '/' + m);
  return s;
}

// The two shapes this console refuses at the prompt, as a document would carry them.
function rangeEntry(sequence) {
  return {
    sequence: sequence, acl: 100, kind: 'extended', action: 'permit', protocol: 'tcp',
    source: { ip: '0.0.0.0', wildcard: '255.255.255.255' },
    destination: { ip: '0.0.0.0', wildcard: '255.255.255.255' },
    port: { op: 'range', value: 80, high: 443 }, log: false,
    line: 'permit tcp any any range 80 443'
  };
}
function neqEntry(sequence) {
  return {
    sequence: sequence, acl: 100, kind: 'extended', action: 'permit', protocol: 'tcp',
    source: { ip: '0.0.0.0', wildcard: '255.255.255.255' },
    destination: { ip: '0.0.0.0', wildcard: '255.255.255.255' },
    port: { op: 'neq', value: 443 }, log: false,
    line: 'permit tcp any any neq 443'
  };
}

// A lab this console writes itself: one list, one binding, two operators it does model.
function savedDoc() {
  const t = new Topology();
  const r1 = t.addDevice(spec('generic', 'generic-router'), 'r1');
  const sim = new Simulator(t);
  runCommands(r1, t, sim, [
    'configure terminal',
    'access-list 100 permit tcp any any eq 80',
    'access-list 100 deny tcp any any eq 23',
    'interface Gi0/0', 'ip access-group 100 in'
  ]);
  return JSON.parse(JSON.stringify(t.serialize()));
}
function reload(doc) {
  const t2 = Topology.fromJSON(doc);
  const r1 = t2.getDevice('r1');
  const config = (runCommands(r1, t2, new Simulator(t2), ['show running-config']) || {}).lines.map(String).join('\n');
  const table = (runCommands(r1, t2, new Simulator(t2), ['show access-lists']) || {}).lines.map(String).join('\n');
  return { t: t2, r1: r1, config: config, table: table };
}
function issuesOf(t, code) {
  return (t.loadIssues || []).filter(function (i) { return i.code === code; });
}
function verdicts(list) {
  const out = {};
  for (const port of [23, 80, 443, 8080]) {
    out[port] = aclLib.evaluate(list, {
      srcIp: '10.0.1.10', dstIp: '10.0.2.20', protocol: 'tcp', srcPort: 50000, dstPort: port
    });
  }
  return out;
}

console.log('An entry this engine has no match arm for is not adopted, and the document is told');
{
  const doc = savedDoc();
  doc.devices[0].config.acls['100'].push(rangeEntry(30));
  const env = reload(doc);

  const issues = issuesOf(env.t, 'E_ACL_ENTRY_NOT_RESTORED');
  ok(issues.length === 1, 'one load issue is reported', JSON.stringify(env.t.loadIssues));
  const issue = issues[0] || { message: '' };
  ok(issue.severity === 'warning', 'the load is a warning, not a refusal - the board opens',
    JSON.stringify(issue));
  ok(issue.device === 'r1', 'the issue names the device', JSON.stringify(issue.device));
  ok(issue.message.indexOf('access list 100') !== -1, '  and the list: ' + issue.message);
  ok(issue.message.indexOf('entry 30') !== -1, '  and the entry, by the number a box prints', issue.message);
  ok(issue.message.indexOf('range') !== -1, '  and the operator that could not be kept', issue.message);

  const kept = env.r1.config.acls['100'] || [];
  ok(kept.length === 2, 'the two entries this console can enforce are kept, the third is not', String(kept.length));
  ok(!kept.some(function (e) { return e.port && e.port.op === 'range'; }),
    '  no entry in the list keeps the unmodelled operator');
  ok(!/range/.test(env.config), 'show running-config no longer prints a line the console refuses to type');
  ok(/access-list 100 permit tcp any any eq www/.test(env.config), '  and still prints the rules it keeps',
    env.config.split('\n').filter(function (l) { return /access-list/.test(l); }).join(' | '));
  ok(!/range/.test(env.table), 'show access-lists no longer prints it either');
  ok(env.r1.aclBindings && env.r1.aclBindings['Gi0/0'] && env.r1.aclBindings['Gi0/0'].in === 100,
    'the list keeps the binding it still has rules for', JSON.stringify(env.r1.aclBindings));

  // The reading taken before the entry was refused, port by port.
  const got = verdicts(kept);
  ok(got[80].action === 'permit' && got[80].matchedIndex !== null, 'port 80 still matches the permit');
  ok(got[23].action === 'deny' && got[23].implicit === false, 'port 23 still matches the deny');
  ok(got[443].implicit === true, 'port 443 is still the implicit deny - no range was invented for it');
  ok(got[8080].implicit === true, 'port 8080 is still the implicit deny');
}

console.log('\nThe same treatment for the other operator this console names and does not match');
{
  const doc = savedDoc();
  doc.devices[0].config.acls['100'].push(neqEntry(40));
  const env = reload(doc);
  const issues = issuesOf(env.t, 'E_ACL_ENTRY_NOT_RESTORED');
  ok(issues.length === 1, 'one load issue for a neq entry', JSON.stringify(env.t.loadIssues));
  const message = (issues[0] || {}).message || '';
  ok(message.indexOf('entry 40') !== -1 && message.indexOf('neq') !== -1,
    '  naming the entry and the operator: ' + message);
  ok(!/neq/.test(env.config), '  and show running-config prints no neq line');
  ok((env.r1.config.acls['100'] || []).length === 2, '  and the two good entries stay');
}

console.log('\nA list every entry of which was refused goes, with the binding that applied it');
{
  const doc = savedDoc();
  doc.devices[0].config.acls['100'] = [rangeEntry(10)];
  const env = reload(doc);
  const issues = issuesOf(env.t, 'E_ACL_ENTRY_NOT_RESTORED');
  ok(issues.length === 1, 'one load issue is reported', JSON.stringify(env.t.loadIssues));
  const message = (issues[0] || {}).message || '';
  ok(message.indexOf('ip access-group') !== -1, '  and it says the binding went with the list: ' + message);
  ok(env.r1.config.acls['100'] === undefined, 'the list is gone from the config', JSON.stringify(env.r1.config.acls));
  ok(!/access-list 100/.test(env.config), '  so show running-config prints no orphan list heading');
  ok(!/ip access-group 100/.test(env.config), '  and no group reference with no group under it',
    env.config.split('\n').filter(function (l) { return /access-group/.test(l); }).join(' | '));
  ok(/No access lists configured/.test(env.table), '  and show access-lists says none is configured',
    env.table.split('\n').slice(-1)[0]);
}

console.log('\nA board saved again after such a load carries nothing that would come back');
{
  const doc = savedDoc();
  doc.devices[0].config.acls['100'].unshift(rangeEntry(5));
  const first = reload(doc);
  ok(issuesOf(first.t, 'E_ACL_ENTRY_NOT_RESTORED').length === 1, 'the first load reports the entry');
  const second = reload(JSON.parse(JSON.stringify(first.t.serialize())));
  ok(issuesOf(second.t, 'E_ACL_ENTRY_NOT_RESTORED').length === 0,
    '  the board it wrote back reports nothing, because nothing was left to refuse',
    JSON.stringify(second.t.loadIssues));
  ok(!/range/.test(second.config), '  and its configuration is clean');
}

console.log('\nA port on an entry that never reads one is already inert, so the entry stays');
{
  // `matchEntry` consults `port` only on an extended entry. A standard entry carrying one - a shape the
  // prompt cannot produce - is not a rule that matches nothing: it matches its address, and dropping it would
  // move a verdict. The reader must not be wider than the matcher.
  const doc = savedDoc();
  doc.devices[0].config.acls['10'] = [{
    sequence: 10, acl: 10, kind: 'standard', action: 'permit', protocol: null,
    source: { ip: '0.0.0.0', wildcard: '255.255.255.255' }, destination: null,
    port: { op: 'range', value: 80, high: 443 }, log: false, line: 'permit any range 80 443'
  }];
  const env = reload(doc);
  ok(issuesOf(env.t, 'E_ACL_ENTRY_NOT_RESTORED').length === 0, 'no load issue is raised for it',
    JSON.stringify(env.t.loadIssues));
  ok((env.r1.config.acls['10'] || []).length === 1, '  and the entry is kept as the document stated it');
  const got = aclLib.evaluate(env.r1.config.acls['10'], {
    srcIp: '10.0.1.10', dstIp: '10.0.2.20', protocol: 'tcp', srcPort: 50000, dstPort: 8080
  });
  ok(got.action === 'permit' && got.implicit === false, '  and it still matches what a standard entry matches');
}

if (failed) {
  console.error('\n' + passed + ' passed, ' + failed + ' FAILED');
  process.exit(1);
}
console.log('\n' + passed + ' passed, 0 failed');
