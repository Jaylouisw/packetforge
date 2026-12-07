'use strict';

// `encapsulation dot1q <vlan-id> [native]` - the VLAN id is a whole number, and a word in that slot is refused.
//
// The id was read with `parseInt`, which stops at the first non-digit: `encapsulation dot1q 100abc` tagged the
// subinterface VLAN 100, `1e2` tagged VLAN 1 and `10.5` VLAN 10, each with a receipt that printed the number
// nobody typed, and `show running-config` carried that number from then on. Those lines were not refusals in a
// bad mood - they were accepted. The word after the id and the `native` tail were already strict (#1872); the
// number in front of them was not, so every one of those checks could be stepped around with a typo.
//
// The load-bearing checks: a word is refused and the state is unchanged (the id the subinterface already had,
// and the config of one that had no line); a bare `encapsulation dot1q` is an incomplete command rather than a
// range complaint about an empty string; and the numbers a box does take, including the whole 1-4094 range and
// the `native` form, still apply. The out-of-range sentence stays the one test/subinterface-number.test.js pins
// (`% VLAN out of range: 5000`).

const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Topology, Simulator, CliSession } = require('../engine');
const { loadCatalog } = require('../devices/registry');

const catalog = loadCatalog(path.join(__dirname, '..', 'devices'));
const ROUTER = catalog.find(function (s) { return s.vendor === 'generic' && s.model === 'generic-router'; });

// `.5000` is a subinterface this console opens and prints no encapsulation line for - its number is outside the
// 802.1Q range, so it carries no tag until one is typed (research/subinterface-number.md). The first check uses
// it so that "nothing was written" can be read off the config, not only off the object.
function lab(name) {
  const port = name || 'Gi0/0.5000';
  const t = new Topology();
  const dev = t.addDevice(ROUTER, 'r1');
  const sim = new Simulator(t);
  const cli = new CliSession(dev, t, sim);
  const run = function (cmd) { return cli.run(cmd).output.join('\n'); };
  run('enable');
  run('configure terminal');
  run('hostname r1');
  run('interface ' + port);
  return { t: t, dev: dev, cli: cli, run: run, iface: dev.interfaces.get(port) };
}

test('a non-digit VLAN id is refused and nothing is configured', function () {
  const env = lab();
  assert.ok(!/encapsulation dot1q/.test(env.run('show running-config')),
    'the baseline subinterface already prints an encapsulation line');
  for (const word of ['100abc', '1e2', '10.5', '+10', '0x20', 'abc']) {
    const out = env.run('encapsulation dot1q ' + word);
    assert.match(out, /^% /, '`encapsulation dot1q ' + word + '` was accepted: ' + JSON.stringify(out));
    assert.match(out, /Invalid VLAN id "/,
      'the refusal does not quote the word that was refused: ' + JSON.stringify(out));
    assert.ok(out.indexOf(word) !== -1,
      'the refusal does not name `' + word + '`: ' + JSON.stringify(out));
    assert.strictEqual(env.iface.encapVid, null,
      '`encapsulation dot1q ' + word + '` wrote an encapsulation nobody typed');
  }
  assert.ok(!/encapsulation dot1q/.test(env.run('show running-config')),
    'a refused word left an `encapsulation dot1q` line in the config');
});

test('a refused word leaves the id the subinterface already had', function () {
  const env = lab('Gi0/0.10');
  assert.match(env.run('encapsulation dot1q 20'), /dot1q 20/);
  assert.strictEqual(env.iface.encapVid, 20);
  const out = env.run('encapsulation dot1q 20abc');
  assert.match(out, /^% /, 'a truncated id was accepted over a configured one: ' + JSON.stringify(out));
  assert.strictEqual(env.iface.encapVid, 20, 'the refused line moved the subinterface to VLAN 20 anyway');
  assert.match(env.run('show running-config'), /encapsulation dot1q 20\b/);
  assert.ok(!/dot1q 20abc/.test(env.run('show running-config')));
});

test('a bare `encapsulation dot1q` is an incomplete command, not a range complaint', function () {
  const env = lab();
  const out = env.run('encapsulation dot1q');
  assert.match(out, /Incomplete command/, 'a missing id answered ' + JSON.stringify(out));
  assert.ok(!/out of range/.test(out), 'a missing id was answered with a range complaint: ' + JSON.stringify(out));
  assert.strictEqual(env.iface.encapVid, null);
});

test('whole numbers across the range still apply, native included', function () {
  const env = lab('Gi0/0.10');
  assert.match(env.run('encapsulation dot1q 1'), /dot1q 1\b/);
  assert.strictEqual(env.iface.encapVid, 1);
  assert.match(env.run('encapsulation dot1q 4094'), /dot1q 4094\b/);
  assert.strictEqual(env.iface.encapVid, 4094);
  assert.match(env.run('encapsulation dot1q 10 native'), /dot1q 10 native/);
  assert.strictEqual(env.iface.encapVid, 10);
  assert.strictEqual(env.iface.encapNative, true);
  // The range is still checked, with the sentence the subinterface-number test pins.
  assert.strictEqual(env.run('encapsulation dot1q 5000'), '% VLAN out of range: 5000');
  assert.strictEqual(env.iface.encapVid, 10);
});
