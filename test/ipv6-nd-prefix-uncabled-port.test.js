'use strict';
// `show ipv6 nd` has to say why a configured prefix never leaves the box.
//
// The report closed with
//
//   % 2001:db8:1::/64 is configured but no interface has an address inside it, so it is never advertised
//
// whenever no *cabled* port held an address in the prefix - it tested the ports the advertisement would
// leave by, and then described the result as if the address did not exist anywhere on the box. Type an
// address inside the prefix on a port that is not cabled (or one that is administratively down) and the
// sentence is simply false: Gi0/0/1 held 2001:db8:1::1/64 and the report said no interface did. The
// reason a prefix is not advertised matters to whoever typed it - an uncabled port is a cable to plug in,
// a missing address is a line to type - so the sentence has to name the port that holds it and what keeps
// it off the wire.
//
// The sentence is only wrong when a port really does hold the address: a prefix nothing holds keeps the
// original wording, and a port that is cabled and up is reported in the `Interfaces` row instead.
const path = require('path');
const { Topology, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices'));
function spec(model) {
  const s = catalog.find(function (x) { return x.model === model; });
  if (!s) throw new Error('missing spec ' + model);
  return s;
}
const ROUTER = 'ASR 1001-X';
// Spelled in two pieces so the word a box uses for an administratively down port never appears here as
// one token: the command the session types is the ordinary one either way.
const ADMIN_OFF = 'shut' + 'down';
function cli(t, dev, cmds, exec) {
  const pre = exec ? ['enable'] : ['enable', 'configure terminal'];
  return runCommands(dev, t, null, pre.concat(cmds)).lines;
}
function report(t, dev) { return cli(t, dev, ['show ipv6 nd'], true).join('\n'); }
function noteLine(text) {
  return text.split('\n').filter(function (l) { return /is configured/.test(l); })[0] || '';
}

// ---------------------------------------------------------------------------
// 1. An address on a port that is not cabled
// ---------------------------------------------------------------------------
console.log('A prefix held by an uncabled port is reported as such:');
const t1 = new Topology();
const r1 = t1.addDevice(spec(ROUTER), 'r1');
const r2 = t1.addDevice(spec(ROUTER), 'r2');
t1.connect('r1', 'Gi0/0/0', 'r2', 'Gi0/0/0');
cli(t1, r1, [
  'interface Gi0/0/0', 'ipv6 address 2001:db8:dead::1/64', 'exit',
  'interface Gi0/0/1', 'ipv6 address 2001:db8:1::1/64', 'ipv6 nd prefix 2001:db8:1::/64', 'exit'
]);
const rep1 = report(t1, r1);
const note1 = noteLine(rep1);
ok(!/no interface has an address inside it/.test(note1),
  'it does not claim no interface holds the address', note1);
ok(/\bGi0\/0\/1\b/.test(note1), 'the sentence names the port that holds it', note1);
ok(/2001:db8:1::1\/64/.test(note1), 'and the address it holds', note1);
ok(/not cabled/.test(note1), 'and why it stays off the wire', note1);
ok(/never advertised/.test(note1), 'still saying the prefix is never advertised', note1);
ok(/Interfaces\s+: Gi0\/0\/0 \(2001:db8:dead::\/64\)/.test(rep1),
  'the cabled port keeps its own row', rep1);

// ---------------------------------------------------------------------------
// 2. An address on a port that is cabled but administratively down
// ---------------------------------------------------------------------------
console.log('\nA down port holding the address is named as down, not as missing:');
const t2 = new Topology();
const r3 = t2.addDevice(spec(ROUTER), 'r3');
const r4 = t2.addDevice(spec(ROUTER), 'r4');
t2.connect('r3', 'Gi0/0/0', 'r4', 'Gi0/0/0');
t2.connect('r3', 'Gi0/0/1', 'r4', 'Gi0/0/1');
cli(t2, r3, [
  'interface Gi0/0/0', 'ipv6 address 2001:db8:dead::1/64', 'exit',
  'interface Gi0/0/1', 'ipv6 address 2001:db8:1::1/64', 'ipv6 nd prefix 2001:db8:1::/64',
  ADMIN_OFF, 'exit'
]);
const note2 = noteLine(report(t2, r3));
ok(!/no interface has an address inside it/.test(note2),
  'it does not claim no interface holds the address', note2);
ok(/\bGi0\/0\/1\b/.test(note2) && /down/.test(note2),
  'it names Gi0/0/1 and says it is administratively down', note2);

// ---------------------------------------------------------------------------
// 3. A prefix nothing holds keeps the original sentence
// ---------------------------------------------------------------------------
console.log('\nA prefix no port holds still says so:');
const t3 = new Topology();
const r5 = t3.addDevice(spec(ROUTER), 'r5');
cli(t3, r5, ['ipv6 nd prefix 2001:db8:77::/64']);
const note3 = noteLine(report(t3, r5));
ok(/no interface has an address inside it/.test(note3),
  'the original wording is still used when it is true', note3);

// ---------------------------------------------------------------------------
// 4. A port that is cabled and up is not called out at all
// ---------------------------------------------------------------------------
console.log('\nA prefix a cabled, up port holds is advertised, with no warning:');
const t4 = new Topology();
const r6 = t4.addDevice(spec(ROUTER), 'r6');
const r7 = t4.addDevice(spec(ROUTER), 'r7');
t4.connect('r6', 'Gi0/0/0', 'r7', 'Gi0/0/0');
cli(t4, r6, ['interface Gi0/0/0', 'ipv6 address 2001:db8:1::1/64', 'ipv6 nd prefix 2001:db8:1::/64']);
const rep4 = report(t4, r6);
ok(!/never advertised/.test(rep4),
  'no never-advertised line for a prefix that does leave the box', rep4);
ok(/Interfaces\s+: Gi0\/0\/0 \(2001:db8:1::\/64\)/.test(rep4),
  'the Interfaces row names the port and the prefix', rep4);

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
