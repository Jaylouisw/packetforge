'use strict';
// `no shutdown` takes no argument either, and its word used to go nowhere.
//
// The positive form was fixed first (#1495): `shutdown flurbish` named the word and left the port alone,
// because a typo that costs a link had to have a witness. The `no` form, one branch below it in
// engine/cli.js, tested no length at all - so
//
//   sw1(config-if)#no shutdown flurbish
//   Gi1/0/2 up
//
// reopened a shut port and never mentioned "flurbish". The same class as #1819, where `no ip
// default-gateway` cleared the default gateway on a word it did not understand: a `no` line is not safer
// than its positive form, and the console has one surplus-word sentence for both.
//
// The refusal has to come before the state check, or a port that is already open answers `nothing changed`
// and the word is lost on the one line where nothing else would have said it. #2118.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const SWITCH = catalog.filter(function (s) { return s.model === 'C2960X-24TS-L'; })[0];
const ROUTER = catalog.filter(function (s) { return s.model === 'ISR 4331'; })[0];
const PORT = 'Gi1/0/2';

function lab(model, port) {
  const t = new Topology();
  const dev = t.addDevice(model || SWITCH, 'sw1');
  const p = port || PORT;
  const cli = new CliSession(dev, t, new Simulator(t));
  function run(cmd) { return (((cli.run(cmd) || {}).output) || []).map(String).join('\n'); }
  run('configure terminal');
  run('interface ' + p);
  return { t: t, dev: dev, cli: cli, run: run, port: function () { return dev.interfaces.get(p); } };
}
// The sentence the console uses everywhere a no-argument door is given one: it names the door, says what
// the door does, names the word, and says the state did not move.
const SENTENCE = /^% `no shutdown` takes no argument: it opens this port, `shutdown` closes it \(the word "(.+)" was not used/;

section('a word after `no shutdown` is refused, and a shut port stays shut');
{
  const env = lab();
  env.run('shutdown');
  ok(env.port().enabled === false, 'the port is shut to begin with');
  const out = env.run('no shutdown flurbish');
  ok(SENTENCE.test(out), 'the line names the word it did not use', JSON.stringify(out));
  ok(out.indexOf('flurbish') !== -1, 'and the word is the one that was typed', out);
  ok(out.indexOf('%') === 0, 'it is an error line, not a receipt', out);
  ok(env.port().enabled === false, 'the shut port is still shut', String(env.port().enabled));
  ok(env.run('show interfaces ' + PORT).indexOf('administratively down') !== -1,
    'and `show interfaces` still says administratively down');
}

section('on an open port the word is named, not swallowed by "nothing changed"');
{
  const env = lab();
  const out = env.run('no shutdown flurbish');
  ok(SENTENCE.test(out), 'the refusal comes before the already-open answer', JSON.stringify(out));
  ok(out.indexOf('already open') === -1, 'and it is not the nothing-changed receipt', out);
  ok(env.port().enabled === true, 'the port is still open');
}

section('every word past the door is named, not just the first');
{
  const env = lab();
  env.run('shutdown');
  const out = env.run('no shutdown flurbish napkin');
  const m = SENTENCE.exec(out);
  ok(!!m && m[1] === 'flurbish napkin', 'the refusal quotes the surplus words together', JSON.stringify(out));
  ok(env.port().enabled === false, 'and the port did not move');
}

section('the bare line still opens the port, and its receipt is unchanged');
{
  const env = lab();
  env.run('shutdown');
  const out = env.run('no shutdown');
  ok(out === PORT + ' up', 'a bare `no shutdown` reports the change', JSON.stringify(out));
  ok(env.port().enabled === true, 'and the port is open');
  const again = env.run('no shutdown');
  ok(again === PORT + ' is already open, nothing changed', 'the repeat still says the state did not move', JSON.stringify(again));
}

section('the positive form is unchanged, so the two halves agree');
{
  const env = lab();
  const out = env.run('shutdown flurbish');
  ok(/^% `shutdown` takes no argument: it closes this port, `no shutdown` opens it \(the word "flurbish" was not used/.test(out),
    '`shutdown flurbish` still names the word', JSON.stringify(out));
  ok(env.port().enabled === true, 'and the port was not closed');
}

section('the abbreviation is the same door');
{
  const env = lab();
  env.run('shutdown');
  const out = env.run('no shut flurbish');
  ok(SENTENCE.test(out), '`no shut flurbish` is refused the same way', JSON.stringify(out));
  ok(env.port().enabled === false, 'and the port stays shut');
}

section('a router port is the same branch');
{
  const env = lab(ROUTER, 'Gi0/0/0');
  env.run('shutdown');
  const out = env.run('no shutdown flurbish');
  ok(SENTENCE.test(out), 'the router refuses it too', JSON.stringify(out));
  ok(env.port().enabled === false, 'and the router port stays shut');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
