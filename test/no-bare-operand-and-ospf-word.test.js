'use strict';

// Two `no` lines that answered without reading the words in front of them.
//
// `no interface` and `no ip nat pool` take an operand, and with none typed the console looked up the empty
// string and printed the lookup's failure as if it had answered the line:
//
//   r1(config)#no interface          ->  % Interface not found:
//   r1(config)#no ip nat pool        ->  % No NAT pool called "" (configured: P1)
//
// Both name an object whose name is nothing - one sentence ending in a space, the other printing a pair of
// quotes where a name goes - and neither says what the line was missing. A box does not look anything up: IOS
// answers `% Incomplete command.` when a required argument is absent ("You did not enter all of the keywords
// or values required by this command", the sentence this file already speaks for `no ip dhcp pool` and the
// rest of the `no` forms).
//
// The third is the shape #2262 fixed in six erase branches and left in this one: `no ospf` reads no word at
// all, so `no ospf flurbish` and `no ospf 5` disabled the process and printed the receipt of the right line -
// and `no ospf` printed "OSPF disabled" on a router where OSPF had never been configured, a receipt for work
// that did not happen (the branch did not look at `config.ospf` before clearing it).
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Topology, Simulator, CliSession } = require('../engine');
const { loadCatalog } = require('../devices/registry');

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) {
  const s = catalog.find(function (x) { return x.model === model; });
  if (!s) throw new Error('missing device ' + model);
  return s;
}

function lab(model) {
  const t = new Topology();
  const dev = t.addDevice(spec(model), 'd1');
  const sim = new Simulator(t);
  const cli = new CliSession(dev, t, sim);
  const run = function (cmd) {
    const r = cli.run(cmd);
    return (r.output || []).map(String).join('\n');
  };
  run('enable');
  run('configure terminal');
  return { t: t, dev: dev, sim: sim, cli: cli, run: run };
}

// `no interface` with nothing after it. The sentence has to say the line is short, name the missing operand,
// and promise (truthfully) that nothing was removed.
const NO_IFACE = '% Incomplete command: no interface <name> (nothing was removed)';
for (const model of ['generic-router', 'generic-switch']) {
  test('`no interface` with no operand asks for one instead of naming an empty interface (' + model + ')', function () {
    const l = lab(model);
    assert.strictEqual(l.run('no interface'), NO_IFACE);
    assert.strictEqual(l.run('no int'), NO_IFACE, 'the abbreviation answers the same sentence');
  });
}

test('a real subinterface is still removed by name, beside the refusal', function () {
  const l = lab('generic-router');
  assert.match(l.run('interface Gi0/0.10'), /Created subinterface Gi0\/0\.10/);
  assert.strictEqual(l.run('no interface Gi0/0.10'), 'Subinterface Gi0/0.10 removed');
  assert.ok(!l.dev.interfaces.has('Gi0/0.10'), 'and it is gone');
});

const NO_POOL = '% Incomplete command: no ip nat pool <name> (nothing was removed)';

test('`no ip nat pool` with no operand asks for the name, and leaves the pool alone', function () {
  const l = lab('generic-router');
  assert.match(l.run('ip nat pool P1 10.0.0.1 10.0.0.10 netmask 255.255.255.0'), /NAT pool "P1"/);
  assert.strictEqual(l.run('no ip nat pool'), NO_POOL);
  assert.ok(l.dev.config.nat.pools.P1, 'the pool the sentence did not name is still there');
  assert.strictEqual(l.run('no ip nat pool P1'), 'NAT pool "P1" removed', 'and the named line still works');
});

test('`no ip nat pool` with no operand and no pools at all prints no empty quotes', function () {
  const l = lab('generic-router');
  const out = l.run('no ip nat pool');
  assert.ok(out.indexOf('""') === -1, 'no empty name in the sentence: ' + out);
  assert.strictEqual(out, NO_POOL);
});

// A word after `no ospf` is a syntax error: the process keeps running, and the sentence names the word that
// was not read.
for (const word of ['flurbish', '5']) {
  test('`no ospf ' + word + '` is refused and OSPF stays up', function () {
    const l = lab('generic-router');
    assert.match(l.run('ospf router-id 1.1.1.1'), /OSPF enabled, router-id 1\.1\.1\.1/);
    const out = l.run('no ospf ' + word);
    assert.strictEqual(out, '% `no ospf` takes no argument: it disables OSPF (the word "' + word +
      '" was not used, and nothing was changed)');
    assert.ok(!/OSPF is still enabled/.test(out), 'the tail does not claim a state this line did not read');
    assert.ok(l.dev.config.ospf && l.dev.config.ospf.routerId === '1.1.1.1', 'the process is still configured');
    assert.match(l.run('show ip ospf'), /1\.1\.1\.1/, 'and the view still describes it');
  });
}

test('`no ospf` on a running process still disables it', function () {
  const l = lab('generic-router');
  assert.match(l.run('ospf router-id 1.1.1.1'), /OSPF enabled/);
  assert.strictEqual(l.run('no ospf'), 'OSPF disabled');
  assert.strictEqual(l.dev.config.ospf, null);
});

test('a word after `no ospf` is refused on a router that is not running it either', function () {
  const l = lab('generic-router');
  assert.strictEqual(l.run('no ospf flurbish'),
    '% `no ospf` takes no argument: it disables OSPF (the word "flurbish" was not used, and nothing was changed)');
  assert.strictEqual(l.dev.config.ospf, null, 'and OSPF is still not configured');
});

test('`no ospf` on a router that never ran OSPF does not claim it did the work', function () {
  const l = lab('generic-router');
  const NOTHING = 'OSPF is not enabled, so there was nothing to disable';
  assert.strictEqual(l.run('no ospf'), NOTHING);
  assert.strictEqual(l.run('no ospf'), NOTHING, 'and it says the same thing the second time');
});
