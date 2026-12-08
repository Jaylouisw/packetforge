'use strict';
// The bridge priority the spanning tree has always honoured, and the command that never reached it (#1364).
//
// `computeStp()` has read `dev.config.stpPriority` since STP was modelled. Nothing in the product ever wrote
// it: no catalogue spec sets it, no CLI command set it, and `Device.serialize()` did not carry it. So every
// switch in every lab ran the default 32768, the root election was decided by MAC address alone, and an
// operator had no way to say "this one is the root" - which is the first thing anyone does to a switched
// network. `show spanning-tree` did not print the priority either, so the report could not explain why the
// tree looked the way it did.
//
// This file checks the whole path: the command, the refusals, the election, the report, the running-config
// line, and the save.
const { loadCatalog } = require('../devices/registry');
const { Topology } = require('../engine/topology');
const { Simulator } = require('../engine/simulator');
const cliModule = require('../engine/cli');
const stpLib = require('../engine/stp');
const CliSession = cliModule.CliSession || cliModule;

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
const ROOT = require('path').join(__dirname, '..');
const specs = loadCatalog(ROOT + '/devices').filter(function (s) { return !s.error; });
const SW = specs.find(function (s) { return /CX 6000/.test(s.model); });
const ROUTER = specs.find(function (s) { return /ISR 4331/.test(s.model); });

// Three switches in a triangle: a real loop, so there is an election to lose.
function triangle() {
  const t = new Topology();
  t.addDevice(SW, 's1'); t.addDevice(SW, 's2'); t.addDevice(SW, 's3');
  const c = function (a, ap, b, bp) { t.connect(a, ap, b, bp, { mediaId: '1000base-t', speedMbps: 1000 }); };
  c('s1', '1/1/1', 's2', '1/1/1');
  c('s2', '1/1/2', 's3', '1/1/1');
  c('s3', '1/1/2', 's1', '1/1/2');
  // The bridge ID is priority then MAC. The catalogue's switches report the same lowest MAC, so set them
  // explicitly: without that, "the lower priority won" could be the tie-break on the id and prove nothing.
  // Every port, not one of them: the bridge ID uses the lowest MAC on the box, and a port left at the
  // catalogue's shared default is lower than anything set here.
  const macs = { s1: '02:00:00:00:00:03', s2: '02:00:00:00:00:02', s3: '02:00:00:00:00:01' };
  for (const id of Object.keys(macs)) {
    for (const iface of t.getDevice(id).interfaces.values()) iface.mac = macs[id];
  }
  return { t: t, sim: new Simulator(t) };
}
function run(env, devId, cmds) {
  const s = new CliSession(env.t.getDevice(devId), env.t, env.sim);
  const out = [];
  for (const c of cmds) out.push(((s.run(c) || {}).output || []).join(' '));
  return out.join('\n');
}
function election(env, atMs) {
  env.sim.setRunTime(atMs === undefined ? Infinity : atMs);
  if (typeof env.sim.recomputeStp === 'function') env.sim.recomputeStp();
  else env.sim.computeStp();
  const res = env.sim.stpResult || {};
  return res.root || null;
}

console.log('');
console.log('The root is decided by MAC until somebody sets a priority:');
{
  const env = triangle();
  const r = election(env);
  ok(!!r, 'an election ran');
  ok(r && r.key === 's3', 'the switch with the lowest MAC is root (s3)', r && r.key);
  ok(r && r.priority === stpLib.STP_DEFAULT_PRIORITY, 'at the default priority', r && r.priority);
}

console.log('');
console.log('Setting a priority moves the root:');
{
  const env = triangle();
  const said = run(env, 's1', ['enable', 'configure terminal', 'spanning-tree priority 4096']);
  ok(/Bridge priority set to 4096/.test(said), 'the command says what it did', said.slice(0, 90));
  ok(env.t.getDevice('s1').config.stpPriority === 4096, 'and stores it on the device');
  const r = election(env);
  ok(r && r.key === 's1', 's1 is now the root, though its MAC is the highest', r && r.key);
  ok(r && r.priority === 4096, 'and the election reports the priority it used', r && r.priority);

  // The other direction: the box that used to win by MAC now loses to a lower priority elsewhere.
  const env2 = triangle();
  run(env2, 's1', ['enable', 'configure terminal', 'spanning-tree priority 61440']);
  const r2 = election(env2);
  ok(r2 && r2.key === 's3', 'making one switch the worst candidate leaves the MAC winner in place', r2 && r2.key);
  ok(r2 && r2.priority === stpLib.STP_DEFAULT_PRIORITY, 'and the root still runs the default', r2 && r2.priority);
}

console.log('');
console.log('A priority the standard cannot express is refused, not rounded:');
{
  const env = triangle();
  // The answers are read line by line, not as one joined blob: the shape of this message is its lines.
  const badSession = new CliSession(env.t.getDevice('s3'), env.t, env.sim);
  badSession.run('enable'); badSession.run('configure terminal');
  const bad = (badSession.run('spanning-tree priority 4500') || {}).output.map(String);
  // The box's own answer, not a sentence about the command: two lines of message and its sixteen allowed values in
  // a six-wide column, eight to a line at the default width (research/stp-priority-step-refusal.md). The entered
  // number is not echoed back - a box's value check does not quote the value it rejected.
  const tail = bad.slice(-4);
  ok(tail[0] === '% Bridge Priority must be in increments of 4096.',
    'a value in range but off the 4096 ladder draws the box\'s own sentence', tail[0]);
  ok(tail[1] === '% Allowed values are:', 'and the heading of the list it prints after it', tail[1]);
  ok(tail[2] === '0     4096  8192  12288 16384 20480 24576 28672',
    'eight values on the first line, each in a six-character field', JSON.stringify(tail[2]));
  ok(tail[3] === '32768 36864 40960 45056 49152 53248 57344 61440',
    'and the other eight on the second', JSON.stringify(tail[3]));
  ok(!bad.join(' ').includes('4500'), 'the entered number is not echoed back', bad.join(' | ').slice(0, 120));
  // Every value the refusal offers must be one this check accepts: a table of corrections that are themselves
  // refused is the defect #1505 removed from the old "nearest valid values" sentence, in longer form.
  const offered = (tail[2] + ' ' + tail[3]).split(/\s+/).map(Number);
  ok(offered.length === 16 && offered.every(function (v) { return Number.isInteger(v); }),
    'the list holds sixteen numbers', JSON.stringify(offered).slice(0, 120));
  const refusedOffers = [];
  for (const v of offered) {
    const again = new CliSession(env.t.getDevice('s3'), env.t, env.sim);
    again.run('enable'); again.run('configure terminal');
    const said = (again.run('spanning-tree priority ' + v) || {}).output.map(String);
    if (said.some(function (l) { return /%/.test(l); })) refusedOffers.push(v + ': ' + said.join(' '));
    again.run('no spanning-tree priority');
  }
  ok(refusedOffers.length === 0, 'and every value it lists is one the command accepts', refusedOffers.join('; '));
  ok(env.t.getDevice('s3').config.stpPriority === null, 'nothing was stored');

  const high = run(env, 's3', ['enable', 'configure terminal', 'spanning-tree priority 65536']);
  ok(/range is 0 to 61440/.test(high), 'a value above the range is refused with the range', high.slice(0, 90));

  const notNumber = run(env, 's3', ['enable', 'configure terminal', 'spanning-tree priority high']);
  // It used to print the bare usage line. Naming the word is the difference between "something is wrong here"
  // and "this word is the problem" - and it keeps `priority high` distinguishable from `spanning-tree portfast`,
  // which is now answered about portfast (#1493).
  ok(/"high" is not a bridge priority/.test(notNumber), 'a word instead of a number is quoted back as the problem', notNumber.slice(0, 110));
  ok(/takes a number/.test(notNumber), 'and the refusal says what the command does take');
  ok(env.t.getDevice('s3').config.stpPriority === null, 'and still nothing is stored');

  // IOS spells this per VLAN. One spanning tree means one priority, so a VLAN id must not be accepted and
  // quietly applied to everything.
  const perVlan = run(env, 's3', ['enable', 'configure terminal', 'spanning-tree vlan 1 priority 4096']);
  ok(/one spanning tree, not one per VLAN/.test(perVlan), 'a per-VLAN form is refused, naming the reason', perVlan.slice(0, 100));
  ok(env.t.getDevice('s3').config.stpPriority === null, 'and it does not set the device-wide value instead');
}

console.log('');
console.log('A word after the priority is refused, and the election does not move:');
{
  // The handler read `tokens[2]` and dropped the rest, so `spanning-tree priority 4096 flurbish` set the priority
  // and never mentioned the word. Of every command in this console that is the one to be strict about: an operator
  // sets the root once and then stops looking at it, so a priority that moved on a typo is a wrong election that
  // nobody re-reads. Both doors are checked here, and the setting form on both device kinds.
  const WORD = 'flurbish';
  const env = triangle();
  const typo = run(env, 's2', ['enable', 'configure terminal', 'spanning-tree priority 4096 ' + WORD]);
  ok(new RegExp('the word "' + WORD + '" was not used').test(typo), 'the word is quoted back as the problem', typo.slice(0, 120));
  ok(/spanning-tree priority 4096 takes one priority and nothing after it/.test(typo),
    'and the refusal names the form that was typed, not a usage line', typo.slice(0, 120));
  ok(env.t.getDevice('s2').config.stpPriority === null, 'and nothing was stored', String(env.t.getDevice('s2').config.stpPriority));
  ok(election(env).key === 's3', 'so the root did not move', election(env).key);

  // Two words: the whole remainder is quoted, so a pasted half-line is refused as one thing rather than the first
  // word being reported and the rest disappearing.
  const two = run(env, 's2', ['enable', 'configure terminal', 'spanning-tree priority 4096 ' + WORD + ' mode on']);
  ok(new RegExp('the word "' + WORD + ' mode on" was not used').test(two),
    'a longer tail is quoted whole', two.slice(0, 140));

  // A device that already holds a priority: the refusal has to say the value did not move, and name it - the reader
  // cannot tell from "nothing changed" which root is in force.
  run(env, 's1', ['enable', 'configure terminal', 'spanning-tree priority 4096']);
  const held = run(env, 's1', ['enable', 'configure terminal', 'spanning-tree priority 8192 ' + WORD]);
  ok(/the bridge priority is unchanged \(4096\)/.test(held), 'with a priority held, the refusal names the value left in force', held.slice(-90));
  ok(env.t.getDevice('s1').config.stpPriority === 4096, 'and 8192 was not stored', String(env.t.getDevice('s1').config.stpPriority));
  ok(election(env).key === 's1', 'so s1 is still the root it was made', election(env).key);

  // The router takes the same sentence; it has no election to move, which is exactly why the old answer was silent
  // and harmless-looking there while the switch's was not.
  const routerT = new Topology();
  const routerEnv = { t: routerT, sim: new Simulator(routerT) };
  routerT.addDevice(ROUTER, 'r1');
  const rTypo = run(routerEnv, 'r1', ['enable', 'configure terminal', 'spanning-tree priority 8192 ' + WORD]);
  ok(new RegExp('the word "' + WORD + '" was not used').test(rTypo), 'the router refuses it in the same words', rTypo.slice(0, 120));
  ok(routerEnv.t.getDevice('r1').config.stpPriority === null, 'and stores nothing either',
    String(routerEnv.t.getDevice('r1').config.stpPriority));

  // The undo is the destructive half: it put the bridge back on the default and answered only "cleared".
  const undo = run(env, 's1', ['enable', 'configure terminal', 'no spanning-tree priority ' + WORD]);
  ok(new RegExp('the word "' + WORD + '" was not used').test(undo), 'the no form quotes the word too', undo.slice(0, 120));
  ok(env.t.getDevice('s1').config.stpPriority === 4096, 'and the priority it was about to clear is still there',
    String(env.t.getDevice('s1').config.stpPriority));
  ok(election(env).key === 's1', 'so the tree is unchanged', election(env).key);

  // `no spanning-tree priority 4096` is "no" in front of the line `show running-config` prints, which is how an
  // operator pastes a line back out. It has to keep working, or the strictness above breaks the printed config.
  const pasted = run(env, 's1', ['enable', 'configure terminal', 'no spanning-tree priority 4096']);
  ok(/Bridge priority cleared \(was 4096\)/.test(pasted), 'the value the config prints is accepted by the undo', pasted.slice(0, 100));
  ok(env.t.getDevice('s1').config.stpPriority === null, 'and it clears', String(env.t.getDevice('s1').config.stpPriority));

  // The checks that were already there still answer first when the value itself is wrong: a bad number is the
  // fault, and the table/range answers are not replaced by a complaint about a word.
  const offLadder = run(env, 's2', ['enable', 'configure terminal', 'spanning-tree priority 4500 ' + WORD]);
  ok(/increments of 4096/.test(offLadder), 'an off-ladder value is still answered by the table the box prints', offLadder.slice(0, 90));
  const high = run(env, 's2', ['enable', 'configure terminal', 'spanning-tree priority 61441 ' + WORD]);
  ok(/range is 0 to 61440/.test(high), 'and an out-of-range value by the range', high.slice(0, 90));
}

console.log('');
console.log('Clearing it puts the election back:');
{
  const env = triangle();
  run(env, 's1', ['enable', 'configure terminal', 'spanning-tree priority 0']);
  ok(election(env).key === 's1', 'priority 0 is the lowest possible and wins', election(env).key);
  const cleared = run(env, 's1', ['enable', 'configure terminal', 'no spanning-tree priority']);
  ok(/back to the default 32768/.test(cleared), 'clearing says what the default is', cleared.slice(0, 90));
  ok(env.t.getDevice('s1').config.stpPriority === null, 'and stores nothing');
  ok(election(env).key === 's3', 'so the MAC winner is root again', election(env).key);
  const again = run(env, 's1', ['enable', 'configure terminal', 'no spanning-tree priority']);
  ok(/No bridge priority set/.test(again), 'clearing twice refuses rather than pretending', again.slice(0, 90));
}

console.log('');
console.log('The report explains the tree it prints:');
{
  const env = triangle();
  run(env, 's1', ['enable', 'configure terminal', 'spanning-tree priority 4096']);
  election(env);
  // The report is a Catalyst's two header blocks (#1713), so the priority is read where a box prints it: the
  // extended value in the Root ID block, and the number the operator typed in the Bridge ID block beside the
  // `sys-id-ext` half that produced the 4097. The root is identified the only way a box identifies it - by its
  // bridge address - and a non-root prints what it pays to reach it.
  const shown = run(env, 's1', ['enable', 'show spanning-tree']);
  ok(/Root ID    Priority    4097/.test(shown), 'show spanning-tree prints the extended priority in the Root ID block');
  ok(/Bridge ID  Priority    4097  [(]priority 4096 sys-id-ext 1[)]/.test(shown),
    'and the Bridge ID block spells out the 4096 that produced it');
  ok(/This bridge is the root/.test(shown), 'and says when this bridge is the root');
  ok(/Address     0200[.]0000[.]0003/.test(shown), 'the root is identified by its bridge address, as a box prints it');
  const other = run(env, 's2', ['enable', 'show spanning-tree']);
  ok(/[(]priority 32768 sys-id-ext 1[)]/.test(other), 'a switch that kept the default says 32768');
  ok(!/This bridge is the root/.test(other), 'and does not claim to be the root');
  ok(/Address     0200[.]0000[.]0003/.test(other), 'while still naming the root, by its address');
  ok(/Cost        4/.test(other), 'the non-root prints the cost it pays to reach the root');
  ok(/Port        1 [(]1[/]1[/]1[)]/.test(other), 'and the port it pays it on, with the port number a box prints');

  // No simulator: the command must not invent an election result.
  const bare = new CliSession(env.t.getDevice('s2'), env.t, null);
  bare.run('enable');
  const unmeasured = (bare.run('show spanning-tree') || {}).output.join('\n');
  ok(/root bridge not measured/.test(unmeasured), 'with no election behind it, the root is reported as not measured',
    unmeasured.split('\n').slice(0, 2).join(' / '));
}

console.log('');
console.log('A router with nothing to bridge is told the truth:');
{
  const t = new Topology();
  t.addDevice(ROUTER, 'r1');
  const sim = new Simulator(t);
  const s = new CliSession(t.getDevice('r1'), t, sim);
  s.run('enable'); s.run('configure terminal');
  const said = (s.run('spanning-tree priority 4096') || {}).output.join(' ');
  ok(/no bridging ports/.test(said), 'setting it on a router says no election runs here', said.slice(0, 120));
  ok(t.getDevice('r1').config.stpPriority === 4096, 'the value is still stored, because the box can gain ports later');
}

console.log('');
console.log('The priority survives a save, and so does the root it chose:');
{
  const env = triangle();
  run(env, 's2', ['enable', 'configure terminal', 'spanning-tree priority 4096']);
  const before = election(env);
  const doc = env.t.serialize();
  const json = JSON.parse(JSON.stringify(doc));
  const back = Topology.fromJSON(json, specs);
  const sim2 = new Simulator(back);
  sim2.setRunTime(Infinity);
  if (typeof sim2.recomputeStp === 'function') sim2.recomputeStp(); else sim2.computeStp();
  const after = (sim2.stpResult || {}).root || {};
  ok(back.getDevice('s2').config.stpPriority === 4096, 'the reloaded device has its priority', back.getDevice('s2').config.stpPriority);
  ok(after.key === before.key, 'and the root is the same bridge (' + before.key + ')', after.key);
  ok(after.priority === before.priority, 'with the same priority', after.priority);

  // A device that never set one must not grow a value on the way through.
  ok(back.getDevice('s3').config.stpPriority === null, 'a switch that kept the default comes back with no value');
  const doc2 = back.serialize();
  const s3doc = doc2.devices.filter(function (d) { return d.id === 's3'; })[0];
  ok(!('stpPriority' in s3doc.config),
    'and the document does not carry a priority it never had (key absent, not null)',
    JSON.stringify(s3doc.config.stpPriority));
}

console.log('');
console.log('The running-config carries it, so a restore keeps the root:');
{
  const env = triangle();
  run(env, 's2', ['enable', 'configure terminal', 'spanning-tree priority 4096']);
  const config = run(env, 's2', ['enable', 'show running-config']);
  const line = config.split('\n').filter(function (l) { return /spanning-tree/.test(l); })[0];
  ok(!!line && /spanning-tree priority 4096/.test(line), 'the line is printed', line);

  // Replay it onto a fresh box: the printer and the parser have to agree, or a paste changes the election.
  const fresh = new Topology();
  fresh.addDevice(SW, 's2');
  const s = new CliSession(fresh.getDevice('s2'), fresh, null);
  s.run('enable'); s.run('configure terminal');
  const replay = (s.run('spanning-tree priority 4096') || {}).output.join(' ');
  ok(fresh.getDevice('s2').config.stpPriority === 4096, 'replaying the printed line sets the same value', replay.slice(0, 60));

  const bare = run(triangle(), 's2', ['enable', 'show running-config']);
  ok(!/spanning-tree/.test(bare), 'a device with no priority prints no line for it');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
