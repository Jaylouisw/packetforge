'use strict';
// What the three numbers of `Total active translations:` count.
//
// A box's first line of `show ip nat statistics` is
//   Total active translations: N (S static, D dynamic; E extended)
// and the third number is the one no field list explains: the IOS XE "Statistical Information" section
// defines only the total ("the total number of translations active in the system ... incremented each time a
// translation is created and decremented each time a translation is cleared or times out"). The Cat8000
// troubleshooting note (226027) spells the rest out - "all dynamic entries are extended translations, meaning
// they include Layer 4 information such as protocol and port numbers. This is typical for PAT traffic" - and
// its own capture is the proof: three `--- 203.0.113.x 192.0.2.y --- ---` rows beside three `icmp ...:0 ...:0`
// rows read `6 (0 static, 6 dynamic; 3 extended)`. 226027's second capture counts a PAT flow as dynamic
// (`736 static, 28741 dynamic; 28741 extended`), and the Catalyst 9000 guide's overload sample reads
// `1 (0 static, 1 dynamic; 1 extended)` - a PAT row is not a fourth bucket.
//
// PacketForge printed `Active translations: N` in its own words: no split by kind, no extended count, so a
// portless static rule and a PAT flow read alike. research/extended-translations-count.md has the captures.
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

// r1 (NAT) -- in1 inside | r1 -- out1 outside. `rules` are typed in config mode before the ports are marked.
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
function output(env, cmd, sim) {
  const s = new CliSession(env.t.getDevice('r1'), env.t, sim || new Simulator(env.t));
  return ((s.run(cmd) || {}).output || []).filter(function (l) { return l !== ''; });
}
// The one line the question is about, wherever it sits in the block.
function totals(env, sim) {
  return output(env, 'show ip nat statistics', sim).filter(function (l) {
    return /^Total active translations:/.test(l);
  });
}
const total = function (env, sim) { return totals(env, sim)[0] || ''; };
const STATIC = 'ip nat inside source static 192.168.10.50 203.0.113.5';
const POOL = 'ip nat pool WAN 203.0.113.1 203.0.113.5 netmask 255.255.255.0';
const POOL1 = 'ip nat pool ONE 203.0.113.1 203.0.113.1 netmask 255.255.255.255';
const DYN = 'ip nat inside source list 192.168.10.0/24 pool WAN';
const PAT = 'ip nat inside source list 192.168.10.0/24 pool ONE overload';
// A static rule for a host that never sends, so the traffic below belongs to the PAT rule and both kinds
// of row exist at once.
const STATIC_IDLE = 'ip nat inside source static 192.168.10.70 203.0.113.5';

console.log('');
console.log('The line is the box\'s, with its three buckets:');
{
  const env = lab([STATIC]);
  const line = total(env);
  ok(line === 'Total active translations: 1 (1 static, 0 dynamic; 0 extended)',
    'a lone static rule reads the Catalyst 9000 capture word for word', JSON.stringify(line));
  ok(/^Total active translations: /.test(line),
    'the line opens with the words a box opens with, not this console\'s paraphrase', JSON.stringify(line));
  ok(!/^Active translations:/.test(line), 'the old wording is gone, so one spelling is printed',
    JSON.stringify(line));
}

console.log('');
console.log('A portless static row is not extended - it carries no Layer 4:');
{
  const env = lab([STATIC]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.9', { count: 1 });
  ok(total(env, sim) === 'Total active translations: 1 (1 static, 0 dynamic; 0 extended)',
    'and traffic through it does not turn it into one', JSON.stringify(total(env, sim)));
}

console.log('');
console.log('A PAT flow is one dynamic, one extended - a PAT row is not a fourth bucket:');
{
  const env = lab([POOL1, PAT]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.9', { count: 1 });
  const line = total(env, sim);
  ok(line === 'Total active translations: 1 (0 static, 1 dynamic; 1 extended)',
    'the Catalyst 9000 overload sample, word for word', JSON.stringify(line));
  const rows = output(env, 'show ip nat translations', sim);
  ok(/^icmp 203\.0\.113\.1:1024 /.test(rows[1] || ''),
    'and the row it counts is the port-carrying one', JSON.stringify(rows[1]));
}

console.log('');
console.log('A dynamic translation that rewrites no port is not extended:');
{
  const env = lab([POOL, DYN]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.9', { count: 1 });
  const line = total(env, sim);
  ok(line === 'Total active translations: 1 (0 static, 1 dynamic; 0 extended)',
    'one address handed out is one dynamic and zero extended, as the 12.4T sample reads', JSON.stringify(line));
  const row = output(env, 'show ip nat translations', sim)[1] || '';
  ok(row.indexOf('192.168.10.50') !== -1 && row.indexOf(':1024') === -1,
    'and the address it holds is the host\'s, with no port beside it', JSON.stringify(row));
}

console.log('');
console.log('Both kinds at once, counted apart:');
{
  const env = lab([STATIC_IDLE, POOL1, PAT]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.10', { count: 1 });
  const line = total(env, sim);
  ok(line === 'Total active translations: 2 (1 static, 1 dynamic; 1 extended)',
    'two rows: one static half translation and one extended flow', JSON.stringify(line));
  const rows = output(env, 'show ip nat translations', sim);
  ok(rows[rows.length - 1] === 'Total number of translations: 2',
    'and the translations view counts the same two rows', JSON.stringify(rows[rows.length - 1]));
  ok(natLib.translationCounts(env.t.getDevice('r1').natTable).extended === 1,
    'the library agrees the extended count is one, not two');
}

console.log('');
console.log('Zero is printed as three zeros, and says why when it can:');
{
  const env = lab([]);
  const line = total(env);
  ok(/^Total active translations: 0 \(0 static, 0 dynamic; 0 extended\)/.test(line),
    'a box that has translated nothing counts nothing in every bucket', JSON.stringify(line));
  ok(/nothing has needed translating yet/.test(line),
    'and the sentence that explains the zero is kept, after the counts', JSON.stringify(line));

  const ruleOnly = lab([POOL, DYN]);
  const line2 = total(ruleOnly);
  ok(/^Total active translations: 0 \(0 static, 0 dynamic; 0 extended\)/.test(line2),
    'a dynamic rule with no flow yet reads three zeros too', JSON.stringify(line2));
  ok(/nothing has needed translating yet/.test(line2),
    'because the box has carried nothing - the rule has not been used', JSON.stringify(line2));
}

console.log('');
console.log('Ageing takes the extended count down with the row:');
{
  const env = lab([POOL1, PAT]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.9', { count: 1 });
  ok(/1 extended/.test(total(env, sim)), 'the flow is extended while it is live', JSON.stringify(total(env, sim)));
  sim.setRunTime(200000);
  const late = total(env, sim);
  ok(late === 'Total active translations: 0 (0 static, 0 dynamic; 0 extended)',
    'and once the icmp timeout passes, all three numbers are zero', JSON.stringify(late));
  ok(!/nothing has needed translating yet/.test(late),
    'with no note about nothing having crossed - the table did exist', JSON.stringify(late));
}

console.log('');
console.log('One line, once, where the counts sit:');
{
  const env = lab([STATIC]);
  const lines = output(env, 'show ip nat statistics');
  ok(totals(env).length === 1, 'printed exactly once', JSON.stringify(totals(env)));
  // The `Hits:` / `Misses:` pair a box prints under its interface lines follows the counts and closes the
  // report (research/nat-hits-misses.md), so the counts are the last line before it.
  ok(lines[lines.length - 2] === 'Total active translations: 1 (1 static, 0 dynamic; 0 extended)',
    'and it is the line the report reaches last but for the hit and miss pair',
    JSON.stringify(lines.slice(-2)));
  ok(!/\bundefined\b|\bNaN\b/.test(lines.join('\n')), 'no placeholders in the block', lines.join(' | '));
}

console.log('');
console.log('The buckets are a rule about rows, not rules:');
{
  const t = natLib.createNatTable();
  ok(JSON.stringify(natLib.translationCounts(null)) ===
    '{"total":0,"static":0,"dynamic":0,"extended":0}', 'no table is four zeros, not an error');
  ok(JSON.stringify(natLib.translationCounts({})) ===
    '{"total":0,"static":0,"dynamic":0,"extended":0}', 'and neither is a table with no rows');

  // An address-only dynamic row that names a protocol. The port decides, not the protocol: a box prints this
  // row `---` and counts it as no extended translation (12.4T's `2 (0 static, 2 dynamic; 0 extended)`).
  t.translations.push({ type: 'dynamic', protocol: 'icmp', insideLocal: '192.168.10.50',
    insideGlobal: '203.0.113.1', localPort: null, globalPort: null });
  ok(natLib.translationCounts(t).extended === 0, 'a row with no port is not extended, protocol or no protocol');
  ok(natLib.translationCounts(t).dynamic === 1, 'and it is dynamic');

  // A static port-forward: the form this console cannot configure, so the rule is checked directly.
  t.translations.push({ type: 'static', protocol: 'tcp', insideLocal: '192.168.10.50',
    insideGlobal: '203.0.113.5', localPort: 80, globalPort: 80 });
  const c = natLib.translationCounts(t);
  ok(c.extended === 1, 'a static row that pins a port is extended', JSON.stringify(c));
  ok(c.static === 1 && c.dynamic === 1, 'and it is counted in the static bucket, not the dynamic one',
    JSON.stringify(c));
  ok(c.total === 2 && natLib.formatStatisticsTotal(t) ===
    'Total active translations: 2 (1 static, 1 dynamic; 1 extended)',
    'the line and the counts cannot disagree', natLib.formatStatisticsTotal(t));
  ok(t.translations.length === 2, 'and counting does not add, drop or change a row', t.translations.length);

  // A row of the third kind: PAT is dynamic on a box's line.
  t.translations.push({ type: 'pat', protocol: 'tcp', insideLocal: '192.168.10.51',
    insideGlobal: '203.0.113.1', localPort: 5000, globalPort: 1024 });
  const c2 = natLib.translationCounts(t);
  ok(c2.dynamic === 2 && c2.extended === 2, 'a PAT row joins the dynamic bucket and counts as extended',
    JSON.stringify(c2));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
