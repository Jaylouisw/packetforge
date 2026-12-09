'use strict';
// A static NAT rule holds its row before any packet crosses it.
//
// `ip nat inside source static 192.168.10.50 203.0.113.5` is configuration, and a box builds the translation
// when the rule is entered: the Catalyst 9000 NAT guide labels the row "static NAT translation added as a
// result of the configuration" and says of its own capture "It is expected to see half of a translation with
// static NAT when there is no active flow translated", with the statistics line reading `1 (1 static, 0
// dynamic; 0 extended)` over `Hits: 0`. Its dynamic rule is the opposite - "with dynamic NAT it does not
// create any entries with only the configuration".
//
// PacketForge only built the row on the first packet, so a box with a static rule and no traffic answered
// `No translations: no packet needing NAT has crossed this device` and counted zero - a claim about traffic
// where the truth was a rule. research/nat-static-row-before-traffic.md has the captures.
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
const STATIC = 'ip nat inside source static 192.168.10.50 203.0.113.5';
const ROW = '--- 203.0.113.5            192.168.10.50          ---                    ---';

console.log('');
console.log('A static rule is a row straight after configuration, before any packet:');
{
  const env = lab([STATIC]);
  const lines = output(env, 'show ip nat translations');
  ok(/^Pro Inside global\s+Inside local/.test(lines[0]), 'the table opens with its headings', JSON.stringify(lines[0]));
  ok(lines.indexOf(ROW) !== -1, 'the half translation is the row a box prints', JSON.stringify(lines));
  ok(lines[lines.length - 1] === 'Total number of translations: 1',
    'and the count closes it at one', JSON.stringify(lines[lines.length - 1]));
  ok(!/No translations: no packet/.test(lines.join('\n')),
    'the sentence about nothing having crossed is not printed over a configured rule');
  ok(!/\bundefined\b|\bNaN\b/.test(lines.join('\n')), 'no placeholders in the row', lines.join(' | '));
}

console.log('');
console.log('`show ip nat statistics` counts it as active, and says nothing has been hit:');
{
  const env = lab([STATIC]);
  const stats = output(env, 'show ip nat statistics');
  const active = stats.filter(function (l) { return /^Total active translations:/.test(l); })[0] || '';
  ok(active === 'Total active translations: 1 (1 static, 0 dynamic; 0 extended)',
    'the count is the row a box counts, and it is a static row and no extended one', JSON.stringify(active));
  ok(!/nothing has needed translating yet/.test(stats.join('\n')),
    'the no-traffic note is gone: the table exists', active);
}

console.log('');
console.log('Traffic uses the row the rule already holds - it does not add a second:');
{
  const env = lab([STATIC]);
  const sim = new Simulator(env.t);
  sim.setRunTime(60000);
  sim.ping('in1', '203.0.113.9', { count: 1 });
  const table = env.t.getDevice('r1').natTable;
  const statics = (table.translations || []).filter(function (e) { return e.type === 'static'; });
  ok(statics.length === 1, 'one static row after the flow, not two', String(statics.length));
  ok(statics[0] && statics[0].hits > 0, 'and the flow is counted on it', statics[0] && String(statics[0].hits));
  const lines = output(env, 'show ip nat translations', sim);
  ok(lines[lines.length - 1] === 'Total number of translations: 1',
    'the table still counts one translation', JSON.stringify(lines[lines.length - 1]));
}

console.log('');
console.log('The row is the rule: change the rule and the table follows it:');
{
  const env = lab([STATIC]);
  output(env, 'show ip nat translations');
  const cli = new CliSession(env.t.getDevice('r1'), env.t, new Simulator(env.t));
  cli.run('enable'); cli.run('configure terminal');
  cli.run('no ' + STATIC);
  cli.run('ip nat inside source static 192.168.10.50 203.0.113.6');
  cli.run('end');
  const lines = output(env, 'show ip nat translations');
  ok(lines[lines.length - 1] === 'Total number of translations: 1',
    'the table still counts one row after the rule moves', JSON.stringify(lines[lines.length - 1]));
  ok(!lines.some(function (l) { return /203.0.113.5\b/.test(l); }),
    'the removed rule row is gone', JSON.stringify(lines));
  ok(lines.some(function (l) { return /203.0.113.6/.test(l); }), 'and the new rule row is there');
  const rows = (env.t.getDevice('r1').natTable.translations || []);
  ok(rows.length === 1 && rows[0].insideGlobal === '203.0.113.6',
    'and the surviving row is the one the config now holds',
    JSON.stringify(rows.map(function (e) { return e.insideGlobal; })));
}

console.log('');
console.log('Two static rules are two rows:');
{
  const env = lab([STATIC, 'ip nat inside source static 192.168.10.51 203.0.113.7']);
  const lines = output(env, 'show ip nat translations');
  ok(lines[lines.length - 1] === 'Total number of translations: 2',
    'both rules are listed', JSON.stringify(lines[lines.length - 1]));
  ok(lines.some(function (l) { return /203\.0\.113\.7/.test(l); }), 'the second address is in the table');
}

console.log('');
console.log('A rule set with no static rule still waits for the first packet:');
{
  const env = lab(['ip nat pool WAN 203.0.113.1 203.0.113.1 netmask 255.255.255.0',
    'ip nat inside source list 192.168.10.0/24 pool WAN']);
  const lines = output(env, 'show ip nat translations');
  ok(/No translations: no packet needing NAT has crossed/.test(lines[0]),
    'the sentence still explains a dynamic-only box', JSON.stringify(lines[0]));
  ok(lines[lines.length - 1] === 'Total number of translations: 0',
    'and the count is zero', JSON.stringify(lines[lines.length - 1]));
  ok(!env.t.getDevice('r1').natTable, 'reading the view still did not create a table');
}

console.log('');
console.log('`seedStaticTranslations()` is idempotent, and seeding is not a hit:');
{
  const table = natLib.createNatTable();
  table.rules = [{ type: 'static', insideLocal: '10.0.0.5', insideGlobal: '198.51.100.5', protocol: 'any', port: null }];
  ok(natLib.seedStaticTranslations(table, 0) === 1, 'the first call adds the row');
  ok(natLib.seedStaticTranslations(table, 0) === 0, 'the second adds nothing');
  ok(table.translations.length === 1, 'one row', String(table.translations.length));
  const e = table.translations[0];
  ok(e.type === 'static' && e.insideLocal === '10.0.0.5' && e.insideGlobal === '198.51.100.5',
    'the row is the rule own addresses', JSON.stringify([e.type, e.insideLocal, e.insideGlobal]));
  ok(e.globalPort === null && e.localPort === null && e.dstIp === null && e.dstPort === null,
    'an address-only rule has no port and no outside half', JSON.stringify([e.globalPort, e.localPort, e.dstIp]));
  ok(e.hits === 0, 'seeding is not a hit', String(e.hits));
  const rows = natLib.formatTable(table);
  ok(rows.length === 1, 'the table renders one row', String(rows.length));
  ok(rows[0].indexOf('---') === 0, 'and it starts with the box no-protocol cell', JSON.stringify(rows[0]));
}

console.log('');
console.log('A dynamic rule is not seeded, and a static one next to it is:');
{
  const table = natLib.createNatTable();
  table.rules = [
    { type: 'dynamic', insideLocal: '10.0.0.0/24', insideGlobal: '198.51.100.1', protocol: 'any', port: null },
    { type: 'pat', insideLocal: '10.0.1.0/24', insideGlobal: '198.51.100.2', protocol: 'any', port: null },
    { type: 'static', insideLocal: '10.0.2.5', insideGlobal: '198.51.100.5', protocol: 'any', port: null }
  ];
  natLib.seedStaticTranslations(table, 0);
  ok(table.translations.length === 1, 'only the static rule holds a row', String(table.translations.length));
  ok(table.translations[0].insideLocal === '10.0.2.5', 'and it is the static one', table.translations[0].insideLocal);
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
