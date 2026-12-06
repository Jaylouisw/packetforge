'use strict';
// `switchport ?`: the help key, one word inside the command family that has a complete table.
//
// A Catalyst answers `switchport ?` at (config-if)# with its keyword menu, and three unrelated captures print
// the same descriptions this console can honour:
//
//   https://networkengineering.stackexchange.com/questions/54464/how-can-i-set-the-switchports-trunk-protocol
//   https://wannabelab.blogspot.com/2015/07/                     (a 3560 core, the whole twelve-word menu)
//   https://community.cisco.com/t5/switching/configuring-protected-ports/td-p/2428698
//
// This console answered the key as a typo of itself - `% Unrecognized switchport command: ?` - which is the
// defect #1679 fixed for `show ?` one word higher up, and it answered it the same wrong way in every deeper
// position: `switchport trunk ?` was quoted back as two words, and `switchport trunk allowed vlan ?` was handed
// to the VLAN-list parser as a VLAN id.
//
// The load-bearing checks are the last two: every line the menu prints has to be typeable back into the prompt
// that printed it, and asking for help must leave the port's configuration byte for byte unchanged.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(re) {
  const s = catalog.filter(function (x) { return re.test(x.model); })[0];
  if (!s) throw new Error('spec not found: ' + re);
  return s;
}
const L2SW = spec(/^Catalyst2960$/);
const ROUTER = spec(/ASR 1001-X/);

function lab(which) {
  const t = new Topology();
  const dev = t.addDevice(which, 'sw1');
  const sim = new Simulator(t);
  const cli = new CliSession(dev, t, sim);
  return { t: t, dev: dev, sim: sim, cli: cli, port: [...dev.interfaces.keys()][0] };
}
function say(cli, line) { return cli.run(line).output.join('\n'); }
function lines(cli, line) { return cli.run(line).output.map(String); }

console.log('The menu is the box\'s, keyword and description');
{
  const l = lab(L2SW);
  l.cli.run('configure terminal');
  l.cli.run('interface ' + l.port);
  const before = l.cli.prompt();
  const out = lines(l.cli, 'switchport ?');
  ok(out.length === 5, 'five lines: four keywords and the <cr> a box prints', JSON.stringify(out));
  ok(out[0] === '  access  Set access mode characteristics of the interface',
    'access carries the vendor\'s description', out[0]);
  ok(out[1] === '  mode    Set trunking mode of the interface', 'so does mode', out[1]);
  ok(out[2] === '  trunk   Set trunking characteristics of the interface', 'so does trunk', out[2]);
  ok(out[3] === '  voice   Voice appliance attributes', 'so does voice', out[3]);
  ok(out[4] === '  <cr>', 'and the bare word is a command too, which <cr> says', out[4]);
  ok(!out.some(function (s) { return /%/.test(s); }), 'no % line: the key was answered, not refused',
    JSON.stringify(out));
  ok(l.cli.prompt() === before && /\(config-if\)#$/.test(l.cli.prompt()),
    'the prompt is where it was', l.cli.prompt());
}

console.log('\n`help` is the same key, as it is everywhere else');
{
  const l = lab(L2SW);
  l.cli.run('configure terminal');
  l.cli.run('interface ' + l.port);
  const a = lines(l.cli, 'switchport ?').join('\n');
  const b = lines(l.cli, 'switchport help').join('\n');
  ok(a === b, 'switchport help prints the menu', JSON.stringify(b));
  ok(l.cli.run('switchport help').output.length === 5, 'and only the menu');
}

console.log('\nOne word deeper, the answer is that position\'s syntax');
{
  const l = lab(L2SW);
  l.cli.run('configure terminal');
  l.cli.run('interface ' + l.port);
  ok(say(l.cli, 'switchport mode ?') === '% Usage: switchport mode access|trunk',
    'mode ? keeps the usage line it already had', say(l.cli, 'switchport mode ?'));
  ok(say(l.cli, 'switchport access ?') === '% Usage: switchport access vlan <id>',
    'access ? names the VLAN id', say(l.cli, 'switchport access ?'));
  ok(say(l.cli, 'switchport voice ?') === '% Usage: switchport voice vlan <id|none>',
    'voice ? names both values', say(l.cli, 'switchport voice ?'));
  const trunk = say(l.cli, 'switchport trunk ?');
  ok(/trunk native vlan <id>/.test(trunk) && /trunk allowed vlan <list\|all>/.test(trunk),
    'trunk ? names both of its forms', trunk);
  ok(say(l.cli, 'switchport trunk native vlan ?') === '% Usage: switchport trunk native vlan <id>',
    'the native VLAN position answers with its own syntax',
    say(l.cli, 'switchport trunk native vlan ?'));
  const allowed = say(l.cli, 'switchport trunk allowed vlan ?');
  ok(allowed === '% Usage: switchport trunk allowed vlan <list|all>',
    'the allowed list answers with its syntax, not with the VLAN parser', allowed);
  ok(allowed.indexOf('cannot parse VLAN token') === -1, 'the key never reached the value parser', allowed);
}

console.log('\nA word the console does not know is quoted alone, without the key');
{
  const l = lab(L2SW);
  l.cli.run('configure terminal');
  l.cli.run('interface ' + l.port);
  const out = say(l.cli, 'switchport frobnicate ?');
  ok(out === '% Unrecognized switchport command: frobnicate',
    'the wrong word is named, and the key is not one of the wrong words', out);
  ok(out.indexOf('?') === -1, 'no question mark is quoted back', out);
  ok(say(l.cli, 'switchport frobnicate') === '% Unrecognized switchport command: frobnicate',
    'asking with the key and without it agree', say(l.cli, 'switchport frobnicate'));
}

console.log('\nA no line keeps the sentence #1694 gave it');
{
  const l = lab(L2SW);
  l.cli.run('configure terminal');
  l.cli.run('interface ' + l.port);
  l.cli.run('switchport mode trunk');
  const out = say(l.cli, 'no switchport ?');
  ok(/is the help key, not a value/.test(out), 'the undo line still refuses the key in its own words', out);
  ok(/resets this port's switching/.test(out), 'and names what the line would have done', out);
  ok(l.cli.run('show interfaces ' + l.port).output.join('\n').indexOf('trunk') !== -1,
    'nothing was reset by asking');
}

console.log('\nEvery word the menu prints can be typed back');
{
  const l = lab(L2SW);
  l.cli.run('configure terminal');
  l.cli.run('interface ' + l.port);
  const tries = [
    'switchport mode access',
    'switchport access vlan 10',
    'switchport trunk native vlan 20',
    'switchport trunk allowed vlan 10,20',
    'switchport voice vlan 30'
  ];
  for (const line of tries) {
    const out = l.cli.run(line).output.join('\n');
    ok(!/Unrecognized|Invalid input|Usage:/.test(out), '"' + line + '" is accepted as printed', out);
  }
  ok(l.cli.run('switchport').output.join('\n').indexOf('Unrecognized') === -1,
    'and the <cr> the menu promises is the bare word, which is answered',
    l.cli.run('switchport').output.join('\n'));
}

console.log('\nAsking is not configuring');
{
  const l = lab(L2SW);
  l.cli.run('configure terminal');
  l.cli.run('interface ' + l.port);
  l.cli.run('switchport mode trunk');
  l.cli.run('switchport trunk allowed vlan 10,20');
  l.cli.run('end');
  const before = l.cli.run('show running-config').output.join('\n');
  for (const q of ['switchport ?', 'switchport help', 'switchport trunk ?', 'switchport access ?',
    'switchport voice ?', 'switchport trunk allowed vlan ?', 'switchport mode ?']) {
    l.cli.run('configure terminal');
    l.cli.run('interface ' + l.port);
    l.cli.run(q);
    l.cli.run('end');
  }
  const after = l.cli.run('show running-config').output.join('\n');
  ok(before === after, 'the running-config is byte for byte what it was', before === after ? '' : after);
  ok(/switchport trunk allowed vlan 10,20/.test(after), 'and it is still the port that was configured', after);
}

console.log('');
console.log('A box that cannot switch answers as it did before the key');
{
  const l = lab(ROUTER);
  l.cli.run('configure terminal');
  l.cli.run('interface ' + l.port);
  const out = say(l.cli, 'switchport ?');
  ok(/cannot switch frames/.test(out) && /l2-forward/.test(out),
    'the capability refusal still comes first: help does not get past it', out);
  ok(out === say(l.cli, 'switchport'), 'and asking for help changes nothing about that answer', out);
}

console.log('\n' + (failed ? 'FAILED ' + failed + ' of ' + (passed + failed) : 'All ' + passed + ' checks passed'));
if (failed) process.exit(1);
