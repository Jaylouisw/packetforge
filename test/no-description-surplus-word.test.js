'use strict';
// `no description` takes no argument, and its word used to go nowhere (#2128).
//
// The branch that clears the description tested no length, so
//
//   sw1(config-if)#description lab
//   sw1(config-if)#no description flurbish
//   Description removed: lab
//
// used "flurbish", never named it, and still changed state. The receipt is shaped exactly like the one a
// correct `no description` gives, so nothing on screen distinguishes the line an operator meant from the
// line a slipped keystroke produced. The same class as #1819 (`no ip default-gateway <word>`) and #2118
// (the `no` form of the port-close command): a `no` line is not safer than its positive form.
//
// The vendor's syntax is the bare `no description` (IOS XE qualified reference; Catalyst 2960 guide), and a
// box answers a word past a complete command with `% Invalid input detected at '^' marker.` rather than
// taking it as a suffix of the description being removed - research/no-description-surplus-word.md. The
// guard sits before the state check so a port that had nothing to remove refuses in the same sentence:
// `had no description` was true, and still hid the dropped word.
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
// The sentence the console uses wherever a no-argument door is handed one: it names the door, says what the
// door does, names the word, and says the state did not move.
const SENTENCE = /^% `no description` takes no argument: it clears the description, `description <text>` sets one \(the word "(.+)" was not used, and the description was not removed\)$/;

section('a word after `no description` is refused, and the description survives');
{
  const env = lab();
  env.run('description lab');
  ok(env.port().description === 'lab', 'the port has a description to begin with');
  const out = env.run('no description flurbish');
  ok(SENTENCE.test(out), 'the line names the word it did not use', JSON.stringify(out));
  ok(out.indexOf('flurbish') !== -1, 'and the word is the one that was typed', out);
  ok(out.indexOf('%') === 0, 'it is an error line, not a receipt', out);
  ok(out.indexOf('Description removed') === -1, 'it does not claim to have removed anything', out);
  ok(env.port().description === 'lab', 'the description is still "lab"', JSON.stringify(env.port().description));
}

section('on a port with no description the word is named, not swallowed by "had no description"');
{
  const env = lab();
  const out = env.run('no description flurbish');
  ok(SENTENCE.test(out), 'the refusal comes before the empty-state answer', JSON.stringify(out));
  ok(out.indexOf('had no description') === -1, 'and it is not the had-none receipt', out);
  ok(env.port().description === '', 'the port still has no description');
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

section('the bare line still clears, and its two receipts are unchanged');
{
  const env = lab();
  env.run('description uplink to core');
  const out = env.run('no description');
  ok(out === 'Description removed: uplink to core', 'a bare `no description` reports the removal', JSON.stringify(out));
  ok(env.port().description === '', 'and the description is gone');
  const again = env.run('no description');
  ok(again === PORT + ' had no description', 'the repeat still says there was nothing to remove', JSON.stringify(again));
}

section('the refusal leaves every other surface agreeing');
{
  const env = lab();
  env.run('description lab');
  env.run('no description flurbish');
  ok(env.run('show interfaces ' + PORT).indexOf('desc: lab') !== -1,
    '`show interfaces` still prints the description');
  ok(env.run('show running-config').indexOf('description lab') !== -1,
    'and `show running-config` still carries the line');
}

section('the abbreviation is the same door');
{
  const env = lab();
  env.run('description lab');
  const out = env.run('no desc flurbish');
  ok(SENTENCE.test(out), '`no desc flurbish` is refused the same way', JSON.stringify(out));
  ok(env.port().description === 'lab', 'and the description survives it');
}

section('the help key keeps its own answer');
{
  const env = lab();
  env.run('description lab');
  const out = env.run('no description ?');
  ok(out.indexOf('is the help key, not a value') !== -1, '`no description ?` is still the help-key refusal', out);
  ok(env.port().description === 'lab', 'and nothing was cleared');
}

section('a router port is the same branch');
{
  const env = lab(ROUTER, 'Gi0/0/0');
  env.run('description lab');
  const out = env.run('no description flurbish');
  ok(SENTENCE.test(out), 'the router refuses it too', JSON.stringify(out));
  ok(env.port().description === 'lab', 'and the router port keeps its description');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
