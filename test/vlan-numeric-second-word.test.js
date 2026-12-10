'use strict';
// `vlan <id> <word>` is this console's one-line form of a name, and a word that is only digits is the one
// shape where its two readings collide.
//
// The console has no vlan sub-mode, so it prints a named VLAN as `vlan 10 sales` and takes that line back
// (docs/CLI.md, the VLAN table row). That leniency is a reading of this console's own printed config: a box
// puts the name behind the `name` keyword - `vlan {vlan-id [name vlan-name]}`
//
//   vlan-name: Specifies the VLAN name. (range: 1-32 characters)
//                          (Catalyst 1300 CLI Guide, VLAN Commands)
//
// - and the same field on the platform these captures come from is one token of 1-32 characters (Catalyst
// 2960-X 15.2(3)E VLAN Command Reference). research/vlan-name-space.md collects it.
//
// A numeric word was read as a name with no question asked. Measured on `main` at 4f2455c5, a generic L2
// switch:
//
//   sw1(config)#vlan 10 20
//   VLAN 10 created (name: 20)
//   sw1(config)#do show vlan brief
//   10   20                               active
//
// Two ids typed side by side became one VLAN with the other id as its name, answered with a success receipt -
// the fault #2246 fixed one command over on `switchport trunk allowed vlan`, where `10 20` was glued into the
// id 1020. The neighbouring spellings of the same intent are honest about what this console cannot do:
// `vlan 10,20` and `vlan 10-20` both answer "% VLAN list ... is not modelled ... takes one id per line". The
// space spelling was the only one that half-worked, silently.
//
// The printed line has to stay replayable: `vlan 10 20` in a saved config is also what a VLAN 10 *called*
// "20" prints as, so a refusal without a printer change would leave the console printing a line it refuses.
// Both names that cannot be read back from the bare form - a name of digits, and the name `name`, which is
// the keyword with no value (the parser answers "% Incomplete command") - print with the keyword in front,
// and `vlan 10 name 20` reads back as the VLAN it describes.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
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
  const d = t.addDevice(SWITCH, 'sw1');
  const sim = new Simulator(t);
  return {
    t: t, d: d, sim: sim,
    run: function (cmds) {
      const c = new CliSession(d, t, sim);
      c.run('enable');
      c.run('configure terminal');
      const out = [];
      for (const cmd of cmds) for (const l of (c.run(cmd).output || [])) out.push(String(l));
      return out;
    },
    show: function (cmd) {
      const c = new CliSession(d, t, sim);
      c.run('enable');
      return (c.run(cmd).output || []).map(String);
    },
    name: function (id) {
      const v = d.config.vlans && d.config.vlans[id];
      return v ? v.name : undefined;
    },
    vlanLines: function () {
      return this.show('show running-config').filter(function (l) { return /^vlan \d/.test(l); });
    },
    vlanRows: function () {
      return this.show('show vlan brief').filter(function (l) { return /^\d+\s/.test(l); });
    }
  };
}

console.log('');
console.log('Two ids side by side are refused, before anything is stored:');
{
  const env = lab();
  const out = env.run(['vlan 10 20']);
  const text = out.join('\n');
  ok(/`vlan 10 20`/.test(text), 'the line is quoted as typed', text);
  ok(/nothing was changed/.test(text), 'and the refusal says so', text);
  ok(/`vlan 10` then `vlan 20`/.test(text), 'the two lines that make both VLANs are printed', text);
  ok(/`vlan 10 name 20`/.test(text), 'and the keyword form of a numeric name is printed', text);
  ok(env.name(10) === undefined, 'VLAN 10 was not created', String(env.name(10)));
  ok(!env.vlanRows().some(function (l) { return /^10\s/.test(l); }), 'and it is not in the table',
    env.vlanRows().join(' | '));
  ok(env.vlanLines().length === 0, 'the running-config carries no vlan line', env.vlanLines().join(' | '));
  ok(!/created \(name: 20\)/.test(text), 'no success receipt is printed', text);
}

console.log('');
console.log('A VLAN that already has a name keeps it:');
{
  const env = lab();
  env.run(['vlan 10 sales']);
  const out = env.run(['vlan 10 20']).join('\n');
  ok(/nothing was changed/.test(out), 'the second line is still refused', out);
  ok(env.name(10) === 'sales', 'and VLAN 10 is still called sales', String(env.name(10)));
}

console.log('');
console.log('The keyword form still names a VLAN with a number, and the printed line replays:');
{
  const env = lab();
  const out = env.run(['vlan 10 name 20']);
  ok(/created \(name: 20\)/.test(out.join('\n')), '`vlan 10 name 20` creates VLAN 10 named 20', out.join('\n'));
  ok(env.name(10) === '20', 'and the name is 20', String(env.name(10)));
  const printed = env.vlanLines();
  ok(printed.length === 1 && printed[0] === 'vlan 10 name 20', 'the config prints the keyword form',
    printed.join(' | '));

  // Pasteability: the lines the view printed, typed into a device that has none of them.
  const fresh = lab();
  const echoed = fresh.run(printed);
  ok(!/%/.test(echoed.join('\n')), 'and it is taken back with no refusal', echoed.join(' | '));
  ok(fresh.name(10) === '20', 'the pasted line rebuilds VLAN 10 named 20', String(fresh.name(10)));
  ok(fresh.vlanLines()[0] === 'vlan 10 name 20', 'and the second device prints the line it was given',
    fresh.vlanLines().join(' | '));
}

console.log('');
console.log('A VLAN named `name` also prints a line that reads back:');
{
  const env = lab();
  env.run(['vlan 30 name name']);
  ok(env.name(30) === 'name', 'the VLAN is called name', String(env.name(30)));
  const printed = env.vlanLines();
  ok(printed.length === 1 && printed[0] === 'vlan 30 name name', 'the config repeats the keyword',
    printed.join(' | '));
  const fresh = lab();
  const echoed = fresh.run(printed).join('\n');
  ok(!/Incomplete command/.test(echoed), 'the printed line is not short of a value', echoed);
  ok(fresh.name(30) === 'name', 'and it rebuilds VLAN 30 named name', String(fresh.name(30)));
}

console.log('');
console.log('A name that is not a number keeps the one-line form:');
{
  const env = lab();
  env.run(['vlan 20 twenty']);
  ok(env.name(20) === 'twenty', 'VLAN 20 is called twenty', String(env.name(20)));
  ok(env.vlanLines()[0] === 'vlan 20 twenty', 'and prints without the keyword, as before',
    env.vlanLines().join(' | '));
  const fresh = lab();
  fresh.run(env.vlanLines());
  ok(fresh.name(20) === 'twenty', 'the pasted line rebuilds it', String(fresh.name(20)));
}

console.log('');
console.log('The keyword path is untouched, and a third word is still refused:');
{
  const env = lab();
  const out = env.run(['vlan 40 name lab']);
  ok(env.name(40) === 'lab', '`vlan 40 name lab` names the VLAN', String(env.name(40)));
  ok(/created \(name: lab\)/.test(out.join('\n')), 'with the usual receipt', out.join('\n'));
  const words = env.run(['vlan 50 60 70']).join('\n');
  ok(/nothing was changed/.test(words), '`vlan 50 60 70` is refused too', words);
  ok(env.name(50) === undefined, 'and creates nothing', String(env.name(50)));
}

console.log('');
console.log('A run of digits that cannot be a VLAN id reads one way only - as the name:');
{
  // The refusal's second reading is the line `vlan <word>`, so it exists exactly when this console would take
  // that line. It was printed for every run of digits: `vlan 30 0` answered "one id per line: `vlan 30` then
  // `vlan 0`", and `vlan 0` is refused ("% VLAN id 0 is outside 1-4094") - as are 4095 and above, and
  // 1002-1005 ("% VLAN id 1002 is reserved"). A refusal whose own suggestion cannot be typed back is the
  // pasteability fault this project's rule names, and the ambiguity it claimed was not there: only the name
  // reading survives, so the word is the name, printed behind the keyword like every other numeric name.
  const words = ['0', '4095', '4096', '99999', '1002'];
  for (const w of words) {
    const env = lab();
    const out = env.run(['vlan 30 ' + w]).join('\n');
    ok(!/reads two ways/.test(out), '`vlan 30 ' + w + '` is not refused as two ids', out);
    ok(env.name(30) === w, 'VLAN 30 is called ' + w, String(env.name(30)));
    ok(out.indexOf('created (name: ' + w + ')') !== -1, 'with a receipt that says what it did', out);
    const printed = env.vlanLines();
    ok(printed.length === 1 && printed[0] === 'vlan 30 name ' + w,
      'and the config prints it behind the keyword', printed.join(' | '));
    const fresh = lab();
    const echoed = fresh.run(printed).join('\n');
    ok(!/%/.test(echoed), 'the printed line is taken back with no refusal', echoed);
    ok(fresh.name(30) === w, 'and rebuilds VLAN 30 called ' + w, String(fresh.name(30)));
  }
}

console.log('');
console.log('A word that this console does take as an id keeps the two-ways refusal, and both lines work:');
{
  const env = lab();
  const out = env.run(['vlan 30 20']).join('\n');
  ok(/reads two ways/.test(out), '`vlan 30 20` is still refused', out);
  ok(env.name(30) === undefined, 'and nothing is stored', String(env.name(30)));
  // Every command the refusal puts in backticks must be typeable into the session that printed it.
  const suggested = (out.match(/`vlan [0-9]+( name [0-9]+)?`/g) || []);
  ok(suggested.length >= 2, 'the refusal still prints the lines that work', suggested.join(' '));
  for (const line of suggested) {
    const cmd = line.slice(1, -1);
    const echoed = env.run([cmd]).join('\n');
    ok(!/reads two ways|Incomplete command/.test(echoed), '`' + cmd + '` is typeable', echoed);
  }
}

console.log('');
console.log('Renaming an existing VLAN to such a word is a rename, and prints the keyword form:');
{
  const env = lab();
  env.run(['vlan 30 sales']);
  const out = env.run(['vlan 30 0']).join('\n');
  ok(/renamed \(name: 0, was sales\)/.test(out), 'the receipt names the old name and the new', out);
  ok(env.vlanLines()[0] === 'vlan 30 name 0', 'and the config prints the keyword form',
    env.vlanLines().join(' | '));
}

console.log('');
if (failed) { console.error('vlan-numeric-second-word: ' + passed + ' passed, ' + failed + ' FAILED'); process.exit(1); }
console.log('vlan-numeric-second-word: ' + passed + ' passed, 0 failed');
