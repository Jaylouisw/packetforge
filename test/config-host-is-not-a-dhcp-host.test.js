'use strict';
// `host <address> <mac>` typed at `(config)#` renamed the box to the reservation and said nothing (#1988)
//
// `host` is a documented abbreviation of `hostname` (docs/CLI.md), and it is also the first word of the DHCP
// pool static reservation. A pool block pasted without its `ip dhcp pool <name>` line - or onto a switch that
// refused to open one, because it is not a DHCP server - sent its `host 192.168.1.5 aa:bb:cc:dd:ee:ff` line to
// the rename handler: the box took the whole remainder as its name, printed nothing at all, and every prompt
// after it read `192.168.1.5 aa:bb:cc:dd:ee:ff(config)#` - a prompt nobody can type back. The rest of the block
// (`network`, `default-router`, `lease`, `dns-server`) already answered `% Unrecognized config command`; `host`
// was the one line that changed the device instead.
//
// The literal `hostname <name>` line keeps the multi-word leniency it has by design
// (research/hostname-multi-word.md), and `host r1` still renames: the guard fires only when the remainder is
// the two tokens of a reservation.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
const catalog = loadCatalog(path.join(__dirname, '..', 'devices'));
function spec(m) {
  const s = catalog.find(function (x) { return x.model === m; });
  if (!s) throw new Error('missing spec ' + m);
  return s;
}
function env(model, name) {
  const t = new Topology();
  t.addDevice(spec(model), name || 'r1');
  const dev = t.getDevice(name || 'r1');
  const s = new CliSession(dev, t, new Simulator(t));
  s.run('enable');
  s.run('configure terminal');
  return { t: t, dev: dev, s: s };
}
function said(res) { return (res.output || []).join('\n'); }

console.log('A pool reservation typed at (config)# is refused, and the name is left alone:');
(function () {
  const e = env('ISR 4331', 'r1');
  const before = { name: e.dev.name, hostname: e.dev.config.hostname, prompt: e.s.prompt() };
  const out = said(e.s.run('host 192.168.1.5 aa:bb:cc:dd:ee:ff'));
  ok(/^% /.test(out), 'the line is a refusal, not silence', out);
  ok(/DHCP pool/i.test(out), 'it says the line is a DHCP pool reservation', out);
  ok(/ip dhcp pool/.test(out), 'and names the door the line belongs behind', out);
  ok(/hostname is (still|unchanged)/i.test(out), 'and says the hostname did not change', out);
  ok(e.dev.config.hostname === before.hostname, 'config.hostname is untouched', String(e.dev.config.hostname));
  ok(e.dev.name === before.name, 'and so is the device name every surface renders', String(e.dev.name));
  ok(e.s.prompt() === before.prompt, 'the prompt is still the one it had, and still typeable', e.s.prompt());
  ok(!/hostname 192\.168\.1\.5/.test(said(e.s.run('show running-config'))),
    'show running-config carries no hostname line naming the reservation');
})();

console.log('\nThe other spellings the pool accepts are refused the same way:');
[['host aa:bb:cc:00:00:98 192.168.10.104', 'MAC first'],
  ['host 192.168.10.105 0200.0000.0001', 'dotted MAC'],
  ['host 192.168.10.104 02-00-00-00-00-02', 'hyphenated MAC']].forEach(function (pair) {
  const e = env('ISR 4331', 'r1');
  const out = said(e.s.run(pair[0]));
  ok(/DHCP pool/i.test(out) && e.dev.config.hostname === null,
    pair[1] + ' is a reservation too, not a name', out);
});

console.log('\nThe rename door keeps working, one word at a time:');
(function () {
  const e = env('ISR 4331', 'r1');
  const out = said(e.s.run('host r1'));
  ok(e.dev.config.hostname === 'r1', 'host r1 still renames the box', String(e.dev.config.hostname));
  ok(out === '', 'and answers what hostname r1 answers: nothing', out);
})();
(function () {
  const e = env('ISR 4331', 'r1');
  const out = said(e.s.run('hostname two words here'));
  ok(e.dev.config.hostname === 'two words here',
    'a literal multi-word hostname line is still taken (research/hostname-multi-word.md)',
    String(e.dev.config.hostname));
  ok(out === '', 'silently, as before', out);
})();
(function () {
  const e = env('ISR 4331', 'r1');
  e.s.run('host 192.168.1.5');
  ok(e.dev.config.hostname === '192.168.1.5', 'one token after host is still a name, not a reservation',
    String(e.dev.config.hostname));
})();

console.log('\nInside a real pool the same line is the reservation it is:');
(function () {
  const e = env('ISR 4331', 'r1');
  const open = said(e.s.run('ip dhcp pool LAN'));
  ok(/LAN/.test(open), 'the pool opens on a DHCP server', open);
  ok(/dhcp-config/.test(e.s.prompt()), 'the prompt is the pool prompt', e.s.prompt());
  const out = said(e.s.run('host 192.168.1.5 aa:bb:cc:dd:ee:ff'));
  const pool = (e.dev.config.dhcpPools || []).filter(function (p) { return p.name === 'LAN'; })[0];
  ok(!!pool, 'the pool exists');
  ok(pool && pool.reservations && pool.reservations['aa:bb:cc:dd:ee:ff'] === '192.168.1.5',
    'the reservation is stored against the MAC', JSON.stringify(pool && pool.reservations));
  ok(out === '', 'and the line answers nothing, as a pool line does', out);
})();

console.log('\nA switch that refused to open the pool gets the same refusal, and keeps its name:');
(function () {
  const e = env('C9300-48P', 'sw1');
  const prompt = e.s.prompt();
  const refused = said(e.s.run('ip dhcp pool LAN'));
  ok(/^% /.test(refused), 'the pool itself is refused on a non-DHCP device', refused);
  const out = said(e.s.run('host 192.168.1.5 aa:bb:cc:dd:ee:ff'));
  ok(/DHCP pool/i.test(out), 'the reservation line is refused, not mistaken for a rename', out);
  ok(e.dev.config.hostname === null && e.s.prompt() === prompt,
    'the switch keeps its name and the prompt it had', e.s.prompt());
})();

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exitCode = 1;
