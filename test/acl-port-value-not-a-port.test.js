'use strict';
// An access-list entry whose port is not a port number was restored, printed, and could never match.
//
// #2223 closed the load door on the operators this console has no match arm for (`range`, `neq`) and left the
// operand alone: `aclEntryProblem()` answers null as soon as the operator is one of `PORT_OPS`. But `portMatches()`
// then reads the *value*, and answers `false` for anything that is not a whole number in 0-65535 - so an entry a
// hand-edited document states as `eq eighty` is the same fault one field over: a rule the board prints in
// `show running-config` and `show access-lists`, that permits nothing, and that its own parser refuses at the prompt
// (`% bad port value "eighty"`). Nothing this console writes can produce one; only a document can.
//
// What is locked here:
//   1. a value that is not a port number is refused, named the way the document spells it, and the entry is not kept;
//   2. a value that is one - including a number a document spells as a string - is kept and still matches;
//   3. port 0 and port 65535 are ports (the boundary is not a mistake), and 65536 is not;
//   4. an absent value is not `0` (`Number(null)` and `Number('')` both are), so it is refused;
//   5. the rule stays where #2223 put it: a standard entry's `port` is inert, so it is left alone rather than
//      dropped, and an extended entry with no port is untouched.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const acl = require('../engine/acl');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices'));
function spec(model) {
  const s = catalog.find(function (x) { return x.model === model; });
  if (!s) throw new Error('spec not found: ' + model);
  return s;
}

function lab(lines) {
  const t = new Topology();
  const sw = t.addDevice(spec('Catalyst2960'), 'sw');
  const port = Array.from(sw.interfaces.values())
    .filter(function (i) { return i.type === 'ethernet'; }).map(function (i) { return i.name; })[0];
  runCommands(sw, t, new Simulator(t), ['enable', 'configure terminal'].concat(lines,
    ['interface ' + port, 'ip access-group 100 in', 'exit', 'end']));
  return { t: t, sw: sw, port: port };
}
function saved(L) { return JSON.parse(JSON.stringify(L.t.serialize())); }
function entryWith(value, line) {
  const e = acl.parseEntry('permit tcp any any eq 80', 100);
  e.line = line || 'permit tcp any any eq ' + String(value);
  e.port = { op: 'eq', value: value };
  return e;
}
function said(t, dev, cmds) { return runCommands(dev, t, new Simulator(t), cmds).lines.join('\n'); }

const GOOD10 = 'access-list 100 permit tcp any any eq 80';
const GOOD40 = 'access-list 100 deny ip any any';

// ---------- A: the value the console itself refuses at the prompt ----------
section('A: a port value the parser refuses at the prompt is not restored from a document either');
{
  const L = lab([GOOD10, GOOD40]);
  const doc = saved(L);
  const d = doc.devices[0];
  d.config.acls['100'] = [d.config.acls['100'][0], entryWith('eighty'), d.config.acls['100'][1]];
  const back = Topology.fromJSON(doc);
  const warnings = (back.loadIssues || []).filter(function (i) { return i.code === 'E_ACL_ENTRY_NOT_RESTORED'; });
  ok(warnings.length === 1, 'the entry is reported once', warnings.length + ' reports');
  const w = warnings[0] || {};
  ok(w.severity === 'warning', 'as a warning, so the board opens (' + w.severity + ')');
  ok(/entry 20/.test(w.message || ''), 'naming the number a box prints beside it', w.message);
  ok(/port value "eighty"/.test(w.message || ''), 'and the value the document spelled', w.message);
  ok(/0-65535/.test(w.message || ''), 'and what a port number is', w.message);

  const dev = back.devices.get(d.id);
  ok(dev.config.acls['100'].length === 2, 'the entry is not kept (' + dev.config.acls['100'].length + ' left)');
  const printed = said(back, dev, ['enable', 'show running-config']);
  ok(!/eq eighty/.test(printed), 'show running-config prints no line for it');
  ok(/access-list 100 permit tcp any any eq www/.test(printed), 'and the entry above it is untouched');
  const listed = said(back, dev, ['enable', 'show access-lists']);
  ok(!/eighty/.test(listed), 'show access-lists does not list it either', listed);
}

// ---------- B: a number a document spells as a string is a number ----------
section('B: a value that is a port survives, however the document spells it');
{
  const L = lab([GOOD10]);
  const doc = saved(L);
  const d = doc.devices[0];
  d.config.acls['100'] = [entryWith('22'), GOOD40];
  const back = Topology.fromJSON(doc);
  const dev = back.devices.get(d.id);
  ok((back.loadIssues || []).filter(function (i) { return i.code === 'E_ACL_ENTRY_NOT_RESTORED'; }).length === 0,
    'an entry reading eq "22" is restored, not refused as a word');
  ok(dev.config.acls['100'].length === 2, 'and the list keeps both entries');
  const verdict = acl.evaluate(dev.config.acls['100'],
    { protocol: 'tcp', srcIp: '10.0.0.1', dstIp: '10.0.0.2', dstPort: 22 });
  ok(verdict.action === 'permit' && verdict.matchedIndex === 0,
    'and it matches the port it names (' + JSON.stringify(verdict.action) + ')');
}

// ---------- C: the boundaries ----------
section('C: 0 and 65535 are ports; 65536 and a word are not');
{
  ok(acl.aclEntryProblem(entryWith(0)) === null, 'port 0 is a port');
  ok(acl.aclEntryProblem(entryWith(65535)) === null, 'port 65535 is a port');
  ok(acl.aclEntryProblem(entryWith(65536)) !== null, 'port 65536 is not');
  ok(acl.aclEntryProblem(entryWith(-1)) !== null, 'and neither is -1');
  ok(acl.aclEntryProblem(entryWith(22.5)) !== null, 'nor a fraction of a port');
  ok(acl.aclEntryProblem(entryWith(null)) !== null,
    'an absent value is refused, not read as 0 - Number(null) is 0 and 0 is a port');
  ok(acl.aclEntryProblem(entryWith('')) !== null, 'and so is an empty one');
}

// ---------- D: the rule #2223 set stays where it is ----------
section('D: the check judges only what the matcher reads');
{
  const standard = { kind: 'standard', action: 'permit', source: { ip: '10.0.0.1', wildcard: '0.0.0.0' },
    port: { op: 'eq', value: 'eighty' } };
  ok(acl.aclEntryProblem(standard) === null,
    'a standard entry carrying a port is left alone - matchEntry never reads it, so dropping it would move a verdict');
  const noPort = { kind: 'extended', action: 'permit', protocol: 'tcp' };
  ok(acl.aclEntryProblem(noPort) === null, 'an extended entry with no port is untouched');
  const rangeBad = entryWith('eighty');
  rangeBad.port = { op: 'range', value: 80 };
  const problem = acl.aclEntryProblem(rangeBad);
  ok(problem && problem.code === 'E_PORT_OP', 'and an unmodelled operator is still refused as one (' +
    JSON.stringify(problem && problem.code) + ')');
}

// ---------- E: the prompt is the same door's other side ----------
section('E: the prompt already refuses the same value, and writes nothing');
{
  const L = lab([GOOD10]);
  const typed = runCommands(L.sw, L.t, new Simulator(L.t), ['enable', 'configure terminal',
    'access-list 100 permit tcp any any eq eighty', 'end']).lines.join('\n');
  ok(/bad port value "eighty"/.test(typed), 'the console refuses it at the prompt', typed);
  ok(L.sw.config.acls['100'].length === 1, 'and adds no entry (' + L.sw.config.acls['100'].length + ')');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
