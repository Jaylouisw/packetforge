'use strict';
// `Hits:` / `Misses:` in `show ip nat statistics` - the pair under the two interface lines.
//
// A box prints, under `Outside interfaces:` and `Inside interfaces:` and above `Expired translations:`:
//
//     Hits: 0  Misses: 0
//
// Two counters, two spaces between them. 12.4T's own field list defines them: a hit is "the number of times the
// software does a translations table lookup and finds an entry", a miss is "the number of times the software
// does a translations table lookup, fails to find an entry, and must try to create one". The Cat8000 note
// restates the same rule for the datapath, in packets: "Hits: the number of packets that matched an existing
// NAT translation entry" / "Misses: the number of packets that did not match an existing NAT translation entry
// at lookup time. In dynamic NAT/PAT, this commonly occurs on the first packet of a new flow before the
// translation is created". research/nat-hits-misses.md has the pages.
//
// The one capture whose arithmetic can be checked end to end is Cisco's 221481: five echoes through one
// dynamic rule read `Hits: 4  Misses: 1`, and a second, answered ping of five reads `Hits: 9  Misses: 1` - five
// more hits, still one miss, although ten more packets were translated in that second ping (five echoes out,
// five replies back). Two things follow, and this suite holds the model to both: the creating packet is a
// miss, and the return direction is not counted.
const { loadCatalog } = require('../devices/registry');
const { Topology } = require('../engine/topology');
const { Simulator } = require('../engine/simulator');
const natLib = require('../engine/nat');
const cliModule = require('../engine/cli');
const CliSession = cliModule.CliSession || cliModule;

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
const ROOT = require('path').join(__dirname, '..');
const specs = loadCatalog(ROOT + '/devices').filter(function (s) { return !s.error; });
const ROUTER = specs.find(function (s) { return /ISR 4331/.test(s.model); });
const HOST = specs.find(function (s) { return /Raspberry Pi 5/.test(s.model); });

// r1 (NAT) -- in1 inside | r1 -- out1 outside
function lab(rules) {
  const t = new Topology();
  t.addDevice(ROUTER, 'r1');
  t.addDevice(HOST, 'in1');
  t.addDevice(HOST, 'out1');
  const c = function (a, ap, b, bp) { t.connect(a, ap, b, bp, { mediaId: '1000base-t', speedMbps: 1000 }); };
  c('r1', 'Gi0/0/0', 'in1', 'eth0');
  c('r1', 'Gi0/0/1', 'out1', 'eth0');
  const r1 = t.getDevice('r1');
  r1.interfaces.get('Gi0/0/0').ip = '192.168.10.1'; r1.interfaces.get('Gi0/0/0').mask = '255.255.255.0';
  r1.interfaces.get('Gi0/0/1').ip = '203.0.113.1'; r1.interfaces.get('Gi0/0/1').mask = '255.255.255.0';
  const in1 = t.getDevice('in1');
  in1.interfaces.get('eth0').ip = '192.168.10.50'; in1.interfaces.get('eth0').mask = '255.255.255.0';
  in1.config.defaultGateway = '192.168.10.1';
  const out1 = t.getDevice('out1');
  out1.interfaces.get('eth0').ip = '203.0.113.9'; out1.interfaces.get('eth0').mask = '255.255.255.0';
  out1.config.defaultGateway = '203.0.113.1';
  const cli = new CliSession(r1, t, new Simulator(t));
  cli.run('enable'); cli.run('configure terminal');
  for (const line of (rules || [])) cli.run(line);
  cli.run('interface Gi0/0/0'); cli.run('ip nat inside'); cli.run('exit');
  cli.run('interface Gi0/0/1'); cli.run('ip nat outside'); cli.run('exit');
  cli.run('end');
  return { t: t, cli: cli };
}
function stats(env, sim) {
  const s = new CliSession(env.t.getDevice('r1'), env.t, sim || new Simulator(env.t));
  return (((s.run('show ip nat statistics') || {}).output) || []).filter(function (l) { return l !== ''; });
}
// The one line the question is about, wherever it sits in the block.
function hitsLine(env, sim) {
  const found = stats(env, sim).filter(function (l) { return /^Hits: /.test(l); });
  return found[0] || '';
}
const HITS = /^Hits: (\d+)  Misses: (\d+)$/;
function pair(env, sim) {
  const m = HITS.exec(hitsLine(env, sim));
  return m ? { hits: Number(m[1]), misses: Number(m[2]) } : null;
}
const STATIC = 'ip nat inside source static 192.168.10.50 203.0.113.5';
const POOL1 = 'ip nat pool ONE 203.0.113.1 203.0.113.1 netmask 255.255.255.255';
const PAT = 'ip nat inside source list 192.168.10.0/24 pool ONE overload';
const DYN = 'ip nat inside source list 192.168.10.0/24 pool ONE';

console.log('');
console.log('The line is the box\'s, down to the two spaces:');
{
  const env = lab([STATIC]);
  const line = hitsLine(env);
  ok(line === 'Hits: 0  Misses: 0', 'a box with one static rule and no traffic reads both counters at zero',
    JSON.stringify(line));
  ok(HITS.test(line), 'the two counters are one line, two spaces between them, as every capture prints them',
    JSON.stringify(line));
  const lines = stats(env);
  const at = lines.indexOf(line);
  ok(at !== -1 && /^Total active translations: /.test(lines[at - 1]),
    'and it sits directly under the translation counts, where the capture has it under the interface lines',
    JSON.stringify(lines.slice(-2)));
  ok(at === lines.length - 1, 'the pair closes the report', JSON.stringify(lines.slice(-1)));
}

console.log('');
console.log('A box with no table at all prints the pair too:');
{
  const env = lab([]);
  ok(!env.t.getDevice('r1').natTable, 'no rule and no traffic: there is no table');
  ok(hitsLine(env) === 'Hits: 0  Misses: 0',
    'and the counters are still printed, because they are since boot, not a property of a table',
    JSON.stringify(stats(env).slice(-1)));
}

console.log('');
console.log('Five echoes through one dynamic rule - the 221481 capture, packet for packet:');
{
  const env = lab([POOL1, PAT]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.9', { count: 5 });
  const p = pair(env, sim);
  ok(p && p.hits === 4 && p.misses === 1,
    'reads "Hits: 4  Misses: 1": four echoes found the entry the first one created',
    JSON.stringify(hitsLine(env, sim)));
  ok(stats(env, sim).filter(function (l) { return /^Total active translations: 1 /.test(l); }).length === 1,
    'over one translation, which is the box the capture was taken on',
    JSON.stringify(stats(env, sim).slice(-2)));

  const entry = env.t.getDevice('r1').natTable.translations[0];
  ok(entry && entry.hits === 10,
    'the entry itself was used by all ten translated packets - five echoes out and five replies back',
    entry && String(entry.hits));
  ok(p && p.hits === 4,
    'and the counter counts four, so the return direction is not what "Hits:" counts',
    JSON.stringify(p));
}

console.log('');
console.log('A second, answered ping of five takes the pair to 9 and 1:');
{
  const env = lab([POOL1, PAT]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.9', { count: 5 });
  sim.setRunTime(90000);
  sim.ping('in1', '203.0.113.9', { count: 5 });
  const p = pair(env, sim);
  ok(p && p.hits === 9 && p.misses === 1,
    'five more hits, no new miss - the second ping reuses the entry the first one made',
    JSON.stringify(hitsLine(env, sim)));
  ok(p && p.hits === 9, 'not fourteen, which is what counting both directions would give', JSON.stringify(p));
}

console.log('');
console.log('A static rule never misses - its row is configuration, not state:');
{
  const env = lab([STATIC]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.9', { count: 5 });
  const p = pair(env, sim);
  ok(p && p.hits === 5 && p.misses === 0,
    'five echoes through a static rule are five hits and no miss at all', JSON.stringify(hitsLine(env, sim)));
  ok(/^Total active translations: 1 \(1 static, 0 dynamic; 0 extended\)$/.test(stats(env, sim).slice(-2)[0]),
    'the row was there before the first packet, so nothing had to be created',
    JSON.stringify(stats(env, sim).slice(-2)[0]));
}

console.log('');
console.log('A dynamic rule with no overload: the first packet misses, the rest hit:');
{
  const env = lab([POOL1, DYN]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.9', { count: 3 });
  const p = pair(env, sim);
  ok(p && p.hits === 2 && p.misses === 1,
    'three packets, one address handed out: 2 hits, 1 miss', JSON.stringify(hitsLine(env, sim)));
}

console.log('');
console.log('The pair is cumulative - ageing a row out does not take its counts with it:');
{
  const env = lab([POOL1, PAT]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.9', { count: 5 });
  const before = pair(env, sim);
  sim.setRunTime(60000 + 360000); // well past the 60-second ICMP timeout
  const lines = stats(env, sim);
  ok(/^Total active translations: 0 /.test(lines[lines.length - 2]),
    'the entry has aged out and the table is empty', JSON.stringify(lines.slice(-2)));
  ok(pair(env, sim) && pair(env, sim).hits === before.hits && pair(env, sim).misses === before.misses,
    'while the counters still read what they read - they are since boot, not the live table',
    JSON.stringify(hitsLine(env, sim)));
}

console.log('');
console.log('Reading the views does not move the counters:');
{
  const env = lab([POOL1, PAT]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.9', { count: 2 });
  const first = pair(env, sim);
  pair(env, sim); pair(env, sim);
  ok(first && pair(env, sim).hits === first.hits && pair(env, sim).misses === first.misses,
    'three readings report the same pair', JSON.stringify({ first: first, then: pair(env, sim) }));
}

console.log('');
console.log('The rule itself, on a table built by hand:');
{
  const fresh = natLib.createNatTable();
  ok(natLib.formatStatisticsCounters(fresh) === 'Hits: 0  Misses: 0',
    'a new table starts at zero and zero', natLib.formatStatisticsCounters(fresh));
  ok(natLib.statisticsCounters(null).hits === 0 && natLib.statisticsCounters(null).misses === 0,
    'and a table that does not exist reads zero rather than throwing');

  // A dynamic rule with one address: the first host is served, the second cannot be.
  const t = natLib.createNatTable();
  t.rules.push(natLib.normalizeRule({ type: 'dynamic', insideLocal: '192.168.10.0/24',
    insideGlobal: '203.0.113.1-203.0.113.1' }));
  const a = natLib.translateOutbound(t, { srcIp: '192.168.10.50', dstIp: '198.51.100.9', protocol: 'icmp' }, 10);
  ok(a.action === 'translate' && natLib.statisticsCounters(t).misses === 1 &&
    natLib.statisticsCounters(t).hits === 0,
    'the first lookup misses and creates', JSON.stringify(natLib.statisticsCounters(t)));
  const b = natLib.translateOutbound(t, { srcIp: '192.168.10.50', dstIp: '198.51.100.10', protocol: 'icmp' }, 11);
  ok(b.action === 'translate' && natLib.statisticsCounters(t).hits === 1 &&
    natLib.statisticsCounters(t).misses === 1,
    'the second finds the same address and hits', JSON.stringify(natLib.statisticsCounters(t)));
  const c = natLib.translateOutbound(t, { srcIp: '192.168.10.60', dstIp: '198.51.100.9', protocol: 'icmp' }, 12);
  ok(c.action === 'drop' && natLib.statisticsCounters(t).misses === 2,
    'a host the pool cannot serve still fetched a lookup that missed - the attempt is the miss',
    JSON.stringify({ action: c.action, counters: natLib.statisticsCounters(t) }));
  ok(natLib.statisticsCounters(t).hits === 1,
    'and no hit was invented for the packet that was dropped', JSON.stringify(natLib.statisticsCounters(t)));

  const inbound = natLib.createNatTable();
  inbound.rules.push(natLib.normalizeRule({ type: 'static', insideLocal: '192.168.10.50',
    insideGlobal: '203.0.113.5' }));
  natLib.seedStaticTranslations(inbound, 5);
  const r = natLib.translateInbound(inbound, { srcIp: '198.51.100.9', dstIp: '203.0.113.5',
    protocol: 'icmp' }, 6);
  ok(r.action === 'translate', 'an outside-to-inside packet is translated against the static rule');
  ok(natLib.statisticsCounters(inbound).hits === 0 && natLib.statisticsCounters(inbound).misses === 0,
    'and it moves neither counter, because the return direction is not what the pair counts (221481)',
    JSON.stringify(natLib.statisticsCounters(inbound)));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
