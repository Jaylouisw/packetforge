'use strict';
// `shutdown` / `no shutdown` typed twice: the line that changed nothing says so.
//
// A box prints nothing at the prompt for either of these two commands - the only output is the syslog pair
// (`%LINK-5-CHANGED ... changed state to administratively down`, `%LINK-3-UPDOWN ... changed state to up`),
// and that pair is emitted when the interface's state *changes*. Re-typing the line that put the port where
// it already is moves nothing, so the box emits nothing and the prompt stays empty; this console answered
// with the change sentence both times, a receipt #1685 already removed from `no speed` and `no duplex`.
//
// Captures and the half this test does not settle: research/shutdown-typed-twice.md.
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

function lab() {
  const t = new Topology();
  const sw = t.addDevice(SWITCH, 'sw1');
  const cli = new CliSession(sw, t, new Simulator(t));
  function run(cmd) {
    const r = cli.run(cmd);
    return ((r && r.output) || []).map(String).join('\n');
  }
  return { t: t, sw: sw, cli: cli, run: run };
}

section('a line that moves the state keeps its receipt');
{
  const env = lab();
  env.run('configure terminal');
  env.run('interface Gi1/0/2');
  const shut = env.run('shutdown');
  ok(shut === 'Gi1/0/2 administratively down', 'the first close reports the state it moved to', JSON.stringify(shut));
  ok(env.sw.interfaces.get('Gi1/0/2').enabled === false, 'and the port is shut');

  const again = env.run('shutdown');
  ok(again === 'Gi1/0/2 is already administratively down, nothing changed',
    'a second close says the state did not move', JSON.stringify(again));
  ok(again.indexOf('%') === -1, 'and it is not an error line', again);
  ok(/^Gi1\/0\/2 is already administratively down/.test(again),
    'the line names the port and the state it is in', again);
  ok(env.sw.interfaces.get('Gi1/0/2').enabled === false, 'the port is still shut');

  const open = env.run('no shutdown');
  ok(open === 'Gi1/0/2 up', 'reopening reports the change', JSON.stringify(open));
  ok(env.sw.interfaces.get('Gi1/0/2').enabled === true, 'and the port is open');

  const openAgain = env.run('no shutdown');
  ok(openAgain === 'Gi1/0/2 is already open, nothing changed',
    'a second `no shutdown` says the state did not move', JSON.stringify(openAgain));
  ok(openAgain.indexOf('%') === -1, 'and it is not an error line', openAgain);
  ok(env.sw.interfaces.get('Gi1/0/2').enabled === true, 'the port is still open');
}

section('the repeat writes nothing');
{
  const env = lab();
  env.run('configure terminal');
  env.run('interface Gi1/0/2');
  env.run('shutdown');
  const first = env.run('show running-config').split('\n').filter(function (l) { return l.trim() === 'shutdown'; });
  ok(first.length === 1, 'one close leaves one `shutdown` line in the running-config', String(first.length));

  env.run('shutdown');
  env.run('shutdown');
  const after = env.run('show running-config').split('\n').filter(function (l) { return l.trim() === 'shutdown'; });
  ok(after.length === 1, 'and two more closes leave the same one line', String(after.length));

  // A close that drops a learned address says so; the repeat has nothing to drop and must not claim a drop.
  const second = env.run('shutdown');
  ok(!/learned address/.test(second), 'the repeat claims no learned address dropped', JSON.stringify(second));
}

section('the no-op is not the change sentence');
{
  const env = lab();
  env.run('configure terminal');
  env.run('interface Gi1/0/2');
  env.run('shutdown');
  const repeat = env.run('shutdown');
  ok(repeat !== 'Gi1/0/2 administratively down', 'the repeat is not the close receipt');
  ok(/nothing changed$/.test(repeat), 'it ends in the console\'s no-op clause', JSON.stringify(repeat));
  const repeatOpen = (function () {
    env.run('no shutdown');
    return env.run('no shutdown');
  })();
  ok(repeatOpen !== 'Gi1/0/2 up', 'and the reopening no-op is not the open receipt');
  ok(/nothing changed$/.test(repeatOpen), 'it ends in the same clause', JSON.stringify(repeatOpen));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
