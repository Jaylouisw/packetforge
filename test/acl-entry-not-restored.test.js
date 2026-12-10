'use strict';
// A saved board restored an access-list entry no packet can match, and printed it as configuration (#2219).
//
// `Device.hydrate()` copies `config.acls` straight into the live config and the printer writes each entry's `line`
// back as configuration. The console refuses `range` and `neq` at the prompt, as operators with no match arm
// (#2202, #2206), so its own parser cannot write such an entry - a hand-edited or foreign document can. The board
// then reported a rule it did not enforce, in a line the console itself would not type back, which is the fault
// #1413 fixed for a port address one table over.
//
// What is locked here:
//   1. a document's ACL entry the matcher cannot evaluate is dropped, and the drop is reported as
//      `E_ACL_ENTRY_NOT_RESTORED` - a warning, so the board still opens - naming the list, the sequence number a
//      box prints beside that entry, and the operator the document spelled;
//   2. the entries kept around it keep the numbers they had, because a deletion does not renumber a box's list;
//   3. a list every entry of which was refused goes with them, and so do the `ip access-group` lines that applied
//      it - an empty list prints no `access-list` line at all, so a binding left behind would be a group reference
//      with no group in the file - and the report says the interface filters nothing now;
//   4. a clean list round-trips untouched: no warning, no renumbering, the same document back;
//   5. the prompt still refuses both words, and a refused line still changes nothing;
//   6. `no access-list` and the loader take a binding off a port the same way, through `Device.unbindAcl()`.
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

// A 2960 with list 100 in it, applied `in` on its first copper port, exactly as an operator would type it.
function lab(lines) {
  const t = new Topology();
  const sw = t.addDevice(spec('Catalyst2960'), 'sw');
  const port = Array.from(sw.interfaces.values())
    .filter(function (i) { return i.type === 'ethernet'; }).map(function (i) { return i.name; })[0];
  const cmds = ['enable', 'configure terminal'].concat(lines, ['interface ' + port, 'ip access-group 100 in',
    'exit', 'end']);
  const out = runCommands(sw, t, new Simulator(t), cmds).lines;
  return { t: t, sw: sw, port: port, said: out };
}

function saved(L) { return JSON.parse(JSON.stringify(L.t.serialize())); }
function reload(doc) { return Topology.fromJSON(doc); }
function only(doc) { return doc.devices[0]; }
function issuesOf(t, code) {
  return (t.loadIssues || []).filter(function (i) { return i.code === code; });
}
function said(t, dev, cmds) {
  return runCommands(dev, t, new Simulator(t), cmds).lines.join('\n');
}

// An entry the way the engine writes one for a line it accepts, with the port operand a document could state and
// the console cannot match. Built from a parsed entry so every other field is the engine's own shape.
function entryWith(op, value, line) {
  const e = acl.parseEntry('permit tcp any any eq 80', 100);
  e.line = line;
  e.port = { op: op, value: value };
  return e;
}

const GOOD10 = 'access-list 100 permit tcp any any eq 80';
const GOOD20 = 'access-list 100 permit tcp any any eq 22';
const GOOD30 = 'access-list 100 deny ip any any';

// ---------- A: a clean list round-trips untouched ----------
section('A: a list the matcher can evaluate comes back exactly as it was saved');
{
  const L = lab([GOOD10, GOOD20, GOOD30]);
  const doc = saved(L);
  const before = JSON.stringify(only(doc).config.acls);
  const back = reload(doc);
  ok(issuesOf(back, 'E_ACL_ENTRY_NOT_RESTORED').length === 0, 'a clean list produces no E_ACL_ENTRY_NOT_RESTORED');
  ok(JSON.stringify(back.devices.get(only(doc).id).config.acls) === before,
    'and the entries are the ones the document stated, field for field');
  const printed = said(back, back.devices.get(only(doc).id), ['enable', 'show running-config']);
  ok(/access-list 100 permit tcp any any eq www/.test(printed), 'show running-config still prints it');
  ok(!/range|neq/.test(printed), 'and nothing in it names an operator this console cannot match');
}

// ---------- B: one un-evaluable entry, three good ones ----------
section('B: an entry with no match arm is dropped, and the ones around it keep their numbers');
{
  const L = lab([GOOD10, GOOD20, GOOD30]);
  const doc = saved(L);
  const d = only(doc);
  // The middle entry of three becomes one a hand-edited file could state: the document is otherwise the one the
  // console wrote, so the numbers a box would print are 10, 20 and 30.
  d.config.acls['100'][1] = entryWith('range', 80, 'access-list 100 permit tcp any any range 80 443');
  const back = reload(doc);
  const warnings = issuesOf(back, 'E_ACL_ENTRY_NOT_RESTORED');
  ok(warnings.length === 1, 'exactly one entry is reported', warnings.length + ' reports');
  const w = warnings[0] || {};
  ok(w.severity === 'warning', 'it is a warning, so the board still opens (' + w.severity + ')');
  ok(w.device === d.id, 'the report names the device (' + w.device + ')');
  ok(w.acl === '100', 'and the list (' + w.acl + ')');
  ok(w.sequence === 20, 'and the sequence number a box prints beside that entry (' + w.sequence + ')');
  ok(/access-list 100 entry 20 was not restored/.test(w.message || ''),
    'the sentence names the list and the entry', w.message);
  ok(/"range"/.test(w.message || ''), 'and the operator the document spelled', w.message);
  ok(/eq, gt and lt/.test(w.message || ''), 'and what this console does match', w.message);

  const dev = back.devices.get(d.id);
  ok(Array.isArray(dev.config.acls['100']) && dev.config.acls['100'].length === 2,
    'the list keeps the two entries it can evaluate', JSON.stringify(dev.config.acls['100'] || []).slice(0, 80));
  const printed = said(back, dev, ['enable', 'show running-config']);
  ok(!/range/.test(printed), 'show running-config no longer prints the line it could not enforce');
  ok(/access-list 100 permit tcp any any eq www/.test(printed), 'the permits around it are still printed');
  ok(/access-list 100 deny ip any any/.test(printed), 'the trailing deny is still printed');
  const listed = said(back, dev, ['enable', 'show access-lists']);
  ok(/^ *10 permit tcp any any eq www/m.test(listed), 'show access-lists numbers the first entry 10', listed);
  ok(!/^ *20 /m.test(listed),
    'the number the dropped entry had is not reused, so the surviving denials do not move', listed);
  ok(/^ *30 deny ip any any/m.test(listed), 'and the last one 30', listed);
  const eighty = acl.evaluate(dev.config.acls['100'], { protocol: 'tcp', srcIp: '10.0.0.1', dstIp: '10.0.0.2', dstPort: 80 });
  ok(eighty.action === 'permit' && eighty.matchedIndex === 0, 'a packet the kept permit names is permitted');
  const ssh = acl.evaluate(dev.config.acls['100'], { protocol: 'tcp', srcIp: '10.0.0.1', dstIp: '10.0.0.2', dstPort: 22 });
  ok(ssh.action === 'deny' && ssh.implicit === false && ssh.matchedIndex === 1,
    'and a packet only the dropped entry could have matched is denied by the rule behind it (' +
      JSON.stringify(ssh.action) + ')');
}

// ---------- C: a list every entry of which was refused ----------
section('C: a list with nothing left goes, and takes the access-group line that applied it');
{
  const L = lab([GOOD10, GOOD20]);
  const doc = saved(L);
  const d = only(doc);
  d.config.acls['100'] = [entryWith('range', 80, 'access-list 100 permit tcp any any range 80 443')];
  ok(JSON.stringify(d.aclBindings) === '{"' + L.port + '":{"in":100}}',
    'the document applies list 100 in on ' + L.port, JSON.stringify(d.aclBindings));
  const back = reload(doc);
  const dev = back.devices.get(d.id);
  ok(issuesOf(back, 'E_ACL_ENTRY_NOT_RESTORED').length === 1, 'the entry is reported');
  const gone = issuesOf(back, 'E_ACL_NOT_RESTORED');
  ok(gone.length === 1, 'and the emptied list is reported as not restored', gone.length + ' reports');
  const g = gone[0] || {};
  ok(g.severity === 'warning', 'as a warning, so the board opens (' + g.severity + ')');
  ok(/access-list 100 was not restored/.test(g.message || ''), 'naming the list', g.message);
  ok(new RegExp(L.port + ' in').test(g.message || ''), 'and the port and direction it was unapplied from', g.message);
  ok(/filters nothing now/.test(g.message || ''), 'and saying what that port does now', g.message);
  ok(!dev.config.acls['100'], 'the list is gone from the config (' + JSON.stringify(dev.config.acls) + ')');
  ok(!dev.aclBindings[L.port], 'and the binding with it (' + JSON.stringify(dev.aclBindings) + ')');
  const printed = said(back, dev, ['enable', 'show running-config']);
  ok(!/access-list 100/.test(printed), 'show running-config prints no access-list line for it');
  ok(!/ip access-group 100/.test(printed),
    'and no ip access-group line under the port - a group reference with no group in the file');
  const listed = said(back, dev, ['enable', 'show access-lists']);
  ok(!/access-list 100/.test(listed) && /No access lists configured/.test(listed),
    'show access-lists answers that there are none', listed);
}

// ---------- D: the other operator a box has and this console does not ----------
section('D: neq is refused the same way, and named the same way');
{
  const L = lab([GOOD10]);
  const doc = saved(L);
  const d = only(doc);
  d.config.acls['100'] = [entryWith('neq', 443, 'access-list 100 permit tcp any any neq 443')];
  const back = reload(doc);
  const w = issuesOf(back, 'E_ACL_ENTRY_NOT_RESTORED')[0] || {};
  ok(/"neq"/.test(w.message || ''), 'the report names neq', w.message);
  ok(issuesOf(back, 'E_ACL_NOT_RESTORED').length === 1, 'and the emptied list is reported as well');
}

// ---------- E: a second way an entry can never match ----------
section('E: a port value that is not a port number is the same class of fault');
{
  const L = lab([GOOD10]);
  const doc = saved(L);
  const d = only(doc);
  d.config.acls['100'] = [entryWith('eq', 'eighty', 'access-list 100 permit tcp any any eq eighty')];
  const back = reload(doc);
  const w = issuesOf(back, 'E_ACL_ENTRY_NOT_RESTORED')[0] || {};
  ok(/port value "eighty"/.test(w.message || ''), 'the report names the value', w.message);
  ok(!back.devices.get(d.id).config.acls['100'], 'and the entry is not kept');
}

// ---------- F: the prompt is unchanged ----------
section('F: the prompt still refuses both words, and a refused line changes nothing');
{
  const L = lab([GOOD10]);
  const typed = runCommands(L.sw, L.t, new Simulator(L.t), ['enable', 'configure terminal',
    'access-list 100 permit tcp any any range 80 443',
    'access-list 100 permit tcp any any neq 443', 'end']).lines.join('\n');
  ok(/% .*range/.test(typed), 'range is refused by name at the prompt', typed);
  ok(/% .*neq/.test(typed), 'and so is neq', typed);
  ok(L.sw.config.acls['100'].length === 1, 'neither line added an entry (' + L.sw.config.acls['100'].length + ')');
  const printed = said(L.t, L.sw, ['enable', 'show running-config']);
  ok(!/range|neq/.test(printed), 'and show running-config carries neither word');
}

// ---------- G: one place takes a list off a port ----------
section('G: the prompt and the loader unbind through the same method');
{
  const L = lab([GOOD10]);
  ok(L.sw.aclBindings[L.port] && L.sw.aclBindings[L.port].in === 100,
    'list 100 is applied in on ' + L.port, JSON.stringify(L.sw.aclBindings));
  ok(typeof L.sw.unbindAcl === 'function', 'Device.unbindAcl() exists');
  const cleared = L.sw.unbindAcl(100);
  ok(cleared.length === 1 && cleared[0] === L.port + ' in',
    'it answers where the list was (' + cleared.join(', ') + ')');
  ok(!L.sw.aclBindings[L.port], 'and leaves no empty record on the port (' + JSON.stringify(L.sw.aclBindings) + ')');
  ok(L.sw.unbindAcl(999).length === 0, 'a list applied nowhere answers with nothing');

  const L2 = lab([GOOD10]);
  const after = runCommands(L2.sw, L2.t, new Simulator(L2.t),
    ['enable', 'configure terminal', 'no access-list 100', 'end']).lines.join('\n');
  ok(/Access list 100 removed/.test(after), 'no access-list still says what it removed', after);
  ok(!L2.sw.aclBindings[L2.port], 'and takes the binding off the port (' + JSON.stringify(L2.sw.aclBindings) + ')');
}

// ---------- H: the loader's verdict and validateAcl's cannot drift ----------
section('H: the one-entry question agrees with the list validator');
{
  const bad = entryWith('range', 80, 'access-list 100 permit tcp any any range 80 443');
  ok(acl.aclEntryProblem(bad) !== null, 'aclEntryProblem() refuses the entry');
  const v = acl.validateAcl({ number: 100, entries: [bad] });
  ok(v.ok === false && v.errors.some(function (e) { return e.code === 'E_PORT'; }),
    'validateAcl() refuses the same entry with E_PORT');
  const good = acl.parseEntry('permit tcp any any eq 80', 100);
  ok(acl.aclEntryProblem(good) === null, 'and a matchable entry is accepted by both');
  ok(acl.aclEntryProblem(null) !== null, 'a non-entry is not silently kept');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
