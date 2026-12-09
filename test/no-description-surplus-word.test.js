'use strict';
// `no description` takes no argument, and its word used to go nowhere.
//
// The branch cleared the port's description whatever followed it:
//
//   sw1(config-if)#description lab
//   sw1(config-if)#no description flurbish
//   Description removed: lab
//
// "flurbish" was not used, was never named, and the line still changed state. #2118 fixed the same
// defect one door over (`no shutdown flurbish` reopened a shut port); #1495 and #1819 are the rest of
// the family. A `no` line is the erase operation, so a surplus word here discards a setting the
// operator may have meant to keep, and the receipt is shaped exactly like a correct one.
//
// The guard sits before the state check, so a port that never had a description refuses in the same
// sentence instead of answering "had no description" - true, and silent about half the line. #2128.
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

// The no-argument sentence this console uses: the door, what the door does, the surplus word quoted,
// and the state that did not move.
const SENTENCE = /^% `no description` takes no argument: it clears the description, `description <text>` sets one \(the word "(.+)" was not used, and the description was not removed\)$/;

section('a word after `no description` is refused, and the description stays');
{
  const env = lab();
  env.run('description lab');
  ok(env.port().description === 'lab', 'the port has a description to begin with');
  const out = env.run('no description flurbish');
  ok(SENTENCE.test(out), 'the line names the word it did not use', JSON.stringify(out));
  ok(env.port().description === 'lab', 'the description is still there', String(env.port().description));
  const shown = env.run('do show interfaces ' + PORT);
  ok(shown.indexOf('lab') !== -1, 'and the port still prints it', shown);
}

section('a port with no description refuses in the same sentence, and still has none');
{
  const env = lab();
  const out = env.run('no description flurbish');
  ok(SENTENCE.test(out), 'the surplus word is named before the "had no description" answer', JSON.stringify(out));
  ok(out.indexOf('had no description') === -1, 'and it is not the empty-state receipt', out);
  ok(!env.port().description, 'the port still has no description', String(env.port().description));
}

section('every word past the door is named, not just the first');
{
  const env = lab();
  env.run('description lab');
  const out = env.run('no description flurbish napkin');
  const m = SENTENCE.exec(out);
  ok(!!m && m[1] === 'flurbish napkin', 'the refusal quotes the surplus words together', JSON.stringify(out));
  ok(env.port().description === 'lab', 'and the description did not move');
}

section('the bare line still clears the description, and its receipts are unchanged');
{
  const env = lab();
  env.run('description lab');
  const out = env.run('no description');
  ok(out === 'Description removed: lab', 'a bare `no description` says what it removed', JSON.stringify(out));
  ok(env.port().description === '', 'and the description is gone', String(env.port().description));
  const again = env.run('no description');
  ok(again === PORT + ' had no description', 'the repeat does not pretend to remove one', JSON.stringify(again));
}

section('the help key is still the help key, not a surplus word');
{
  const env = lab();
  env.run('description lab');
  const out = env.run('no description ?');
  ok(SENTENCE.test(out) === false, '`no description ?` is not the surplus-word refusal', out);
  ok(/help key/.test(out), 'it is still answered as the help key', out);
  ok(env.port().description === 'lab', 'and the description is untouched');
}

section('the abbreviation is the same door');
{
  const env = lab();
  env.run('description lab');
  const out = env.run('no descr flurbish');
  ok(SENTENCE.test(out), '`no descr flurbish` is refused the same way', JSON.stringify(out));
  ok(env.port().description === 'lab', 'and the description stays');
}

section('a router port is the same branch');
{
  const env = lab(ROUTER, 'Gi0/0/0');
  env.run('description uplink');
  const out = env.run('no description flurbish');
  ok(SENTENCE.test(out), 'the router refuses it too', JSON.stringify(out));
  ok(env.port().description === 'uplink', 'and the router port keeps its description');
}

section('the refusal leaves every surface that prints the description agreeing');
{
  const env = lab();
  env.run('description lab');
  env.run('no description flurbish');
  ok(env.run('show interfaces ' + PORT).indexOf('desc: lab') !== -1,
    '`show interfaces` still prints the description the refusal kept');
  ok(env.run('show running-config').indexOf('description lab') !== -1,
    'and `show running-config` still carries the line');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
