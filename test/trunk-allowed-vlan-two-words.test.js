'use strict';
// Two ids typed side by side are two ids, not one larger one.
//
// The list on `switchport trunk allowed vlan` is glued back together from the words it arrived in, because a
// technician types `10, 20` with a space after the comma and `40 - 42` with a space around the hyphen; both are
// ordinary spellings of one list, and the parser reads them once the words are joined. The same join turned a
// *missing* comma into a different VLAN. Measured on `main` at `307aa4d8`, a generic L2 switch:
//
//   sw(config-if)#switchport trunk allowed vlan 10 20
//   Trunk on Fa0/1 allows VLANs 1020 (stored; the port is in access mode - ...)
//
//   sw(config-if)#switchport trunk allowed vlan 10-20 30
//   Trunk on Fa0/1 allows VLANs 10-2030 (stored; ...)
//
// Two ids became one (`1020`, a VLAN nobody named); a range plus an id became a range spanning two thousand
// VLANs (`10-2030`); and `except 10 20` inverted `1020` - each answered with a success receipt and stored. The
// list's grammar has no whitespace separator, and this console keeps the spellings that have a comma or a hyphen
// beside the space. What it must not do is invent the third id.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const SWITCH = catalog.filter(function (s) { return s.model === 'generic-switch'; })[0];

function lab() {
  const t = new Topology();
  const sw = t.addDevice(SWITCH, 'sw');
  const sim = new Simulator(t);
  return { t: t, sim: sim, sw: sw };
}

function said(env, cmds) {
  const r = runCommands(env.sw, env.t, env.sim, ['enable', 'configure terminal'].concat(cmds));
  return (r.lines || []).map(String).filter(function (l) { return !/^[A-Za-z0-9.\-\/ ()]+[>#]/.test(l); })
    .join('\n');
}

function allowed(env, name) {
  const iface = env.sw.interfaces.get ? env.sw.interfaces.get(name) : env.sw.interfaces[name];
  const v = iface && iface.vlan;
  return v ? v.allowedVlans : undefined;
}

console.log('');
console.log('Two ids side by side are refused, and the join that would have made a third id is named:');
{
  const env = lab();
  const out = said(env, ['interface fa0/1', 'switchport trunk allowed vlan 10 20']);
  ok(/% switchport trunk allowed vlan "10 20"/.test(out), 'the typed list is quoted whole', out);
  ok(/stored as the single token `1020`/.test(out), 'the id the join would have stored is named', out);
  ok(/nothing was changed/.test(out), 'and nothing was changed', out);
  ok(!/allows VLANs 1020/.test(out), 'no success receipt is printed', out);
  ok(allowed(env, 'Fa0/1') === 'all', 'the port still allows all VLANs', String(allowed(env, 'Fa0/1')));
  ok(/`switchport trunk allowed vlan 10,20`/.test(out), 'the next line is the comma form, typeable as printed', out);
}

console.log('');
console.log('A range and an id side by side do not become a two-thousand-VLAN range:');
{
  const env = lab();
  const out = said(env, ['interface fa0/1', 'switchport trunk allowed vlan 10-20 30']);
  ok(/stored as the single token `10-2030`/.test(out), 'the glued range is named', out);
  ok(!/allows VLANs 10-2030/.test(out), 'and no receipt prints it as a list', out);
  ok(allowed(env, 'Fa0/1') === 'all', 'nothing was stored', String(allowed(env, 'Fa0/1')));
  ok(/`switchport trunk allowed vlan 10-20,30`/.test(out), 'the comma form keeps the range typed', out);
}

console.log('');
console.log('The verb survives the refusal, and the suggestion carries it back:');
{
  const env = lab();
  const out = said(env, ['interface fa0/1', 'switchport mode trunk', 'switchport trunk allowed vlan 10,20',
    'switchport trunk allowed vlan add 30 40']);
  ok(/`switchport trunk allowed vlan add 30,40`/.test(out), 'the suggestion repeats the verb', out);
  ok(allowed(env, 'Fa0/1').join(',') === '10,20', 'the list is untouched', JSON.stringify(allowed(env, 'Fa0/1')));
  const applied = said(env, ['interface fa0/1', 'switchport trunk allowed vlan add 30,40']);
  ok(/allows VLANs 10,20,30,40/.test(applied), 'and the suggestion, typed back, does what it says', applied);
}

console.log('');
console.log('except is the same door:');
{
  const env = lab();
  const out = said(env, ['interface fa0/1', 'switchport trunk allowed vlan except 10 20']);
  ok(/stored as the single token `1020`/.test(out), 'the join is named here too', out);
  ok(/`switchport trunk allowed vlan except 10,20`/.test(out), 'with the verb in the suggestion', out);
  ok(allowed(env, 'Fa0/1') === 'all', 'the list is untouched', String(allowed(env, 'Fa0/1')));
}

console.log('');
console.log('The spellings that are one list still parse (a space beside the comma or the hyphen):');
{
  const env = lab();
  said(env, ['interface fa0/1', 'switchport trunk allowed vlan 10, 20']);
  ok(allowed(env, 'Fa0/1').join(',') === '10,20', '10, 20 is 10,20', JSON.stringify(allowed(env, 'Fa0/1')));
  const env2 = lab();
  said(env2, ['interface fa0/1', 'switchport trunk allowed vlan 40 - 42']);
  ok(allowed(env2, 'Fa0/1').join(',') === '40,41,42', '40 - 42 is the range', JSON.stringify(allowed(env2, 'Fa0/1')));
}

console.log('');
console.log('And add is still read as a word, not glued to its list (#1455):');
{
  const env = lab();
  const out = said(env, ['interface fa0/1', 'switchport mode trunk', 'switchport trunk allowed vlan 10,20',
    'switchport trunk allowed vlan add 30']);
  ok(/allows VLANs 10,20,30 \(added 30\)/.test(out), 'add 30 adds 30', out);
}

console.log('');
if (failed) { console.error('trunk-allowed-vlan-two-words: ' + passed + ' passed, ' + failed + ' FAILED'); process.exit(1); }
console.log('trunk-allowed-vlan-two-words: ' + passed + ' passed, 0 failed');
