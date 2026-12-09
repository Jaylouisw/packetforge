// What makes a port print `switchport mode access` in `show running-config`?
//
// A Catalyst's factory VLAN-membership mode is dynamic auto - 'The default switchport mode for all Ethernet
// interfaces is dynamic auto' (Catalyst 9300/9500 17.15 VLAN Configuration Guide, Configuring VLAN Trunks) -
// and defaults are not printed. So the mode line appears exactly when somebody chose a mode, and an access
// VLAN is not a mode: a port configured with `switchport access vlan 50` alone still reports 'Administrative
// Mode: dynamic auto' in `show interfaces ... switchport` (networklessons, 'Trunking on Cisco IOS Switch'),
// and a Cisco Learning Network thread states the printing rule - 'the switchport mode statement would also
// show up ... because the switchport mode is explicitly set to access, which is not the default'. This
// console had the rule backwards in both directions: `switchport access vlan 20` invented a `switchport mode
// access` line nobody typed, and `switchport mode access` on a port whose access VLAN was still 1 was
// accepted with a receipt and printed nowhere. Both follow from one missing fact - whether the mode was
// chosen - which is what `modeSet` records (research/running-config-switchport-mode-line.md).
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');
const vlanLib = require('../engine/vlan');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
const ROOT = path.join(__dirname, '..');
const catalog = loadCatalog(path.join(ROOT, 'devices')).filter(function (s) { return !s.error; });
const SWITCH = catalog.filter(function (s) { return s.model === 'C2960X-24TS-L'; })[0];
const PORT = 'Gi1/0/1';

function lab() {
  const t = new Topology();
  const sw = t.addDevice(SWITCH, 'sw');
  const sim = new Simulator(t);
  const cli = new CliSession(sw, t, sim);
  const say = function (line) { return (cli.run(line).output || []).map(String); };
  const cfg = function (lines) {
    say('configure terminal');
    say('interface ' + PORT);
    for (const l of lines) say(l);
    say('end');
  };
  const stanza = function () {
    const lines = say('show running-config');
    const at = lines.indexOf('interface GigabitEthernet1/0/1');
    if (at === -1) return [];
    const out = [];
    for (let i = at + 1; i < lines.length && lines[i] !== '!'; i++) out.push(lines[i]);
    return out;
  };
  return { t: t, sw: sw, sim: sim, cli: cli, say: say, cfg: cfg, stanza: stanza };
}

console.log('');
console.log('An access VLAN is not a mode: the port stays at the factory mode and prints no mode line');
{
  const env = lab();
  env.cfg(['switchport access vlan 20']);
  const lines = env.stanza();
  ok(JSON.stringify(lines) === JSON.stringify([' switchport access vlan 20']),
    'one line, the access VLAN, and nothing about the mode', JSON.stringify(lines));
  ok(env.sw.interfaces.get(PORT).vlan.mode === 'access' &&
     env.sw.interfaces.get(PORT).vlan.modeSet !== true,
    'the port forwards as an access port in VLAN 20, at the default mode',
    JSON.stringify(env.sw.interfaces.get(PORT).vlan));
  // The data plane is unchanged: the VLAN line alone puts the port in VLAN 20, untagged.
  ok(JSON.stringify(vlanLib.classifyEgress(env.sw.interfaces.get(PORT).vlan, 20)) ===
     JSON.stringify({ action: 'untagged', vid: 20 }),
    'and egress for VLAN 20 is untagged, exactly as before');
  ok(env.say('show interfaces ' + PORT).some(function (l) { return /switchport: access VLAN 20/.test(l); }),
    '`show interfaces` still says access VLAN 20');
}

console.log('');
console.log('A mode the operator chose is printed, even when the access VLAN is the default');
{
  const env = lab();
  env.cfg(['switchport mode access']);
  const lines = env.stanza();
  ok(JSON.stringify(lines) === JSON.stringify([' switchport mode access']),
    '`switchport mode access` on a factory port is a change, and the line is in the backup', JSON.stringify(lines));
}

console.log('');
console.log('Both lines, in the order a switch writes them');
{
  const env = lab();
  env.cfg(['switchport mode access', 'switchport access vlan 20']);
  const lines = env.stanza();
  ok(JSON.stringify(lines) === JSON.stringify([' switchport access vlan 20', ' switchport mode access']),
    'the VLAN parameter first, then the mode it selects', JSON.stringify(lines));
}

console.log('');
console.log('A trunk still prints its mode line');
{
  const env = lab();
  env.cfg(['switchport mode trunk']);
  ok(JSON.stringify(env.stanza()) === JSON.stringify([' switchport mode trunk']),
    'one line, as before', JSON.stringify(env.stanza()));
}

console.log('');
console.log('`no switchport mode` takes a chosen access mode back out');
{
  const env = lab();
  env.cfg(['switchport access vlan 20', 'switchport mode access']);
  ok(env.stanza().length === 2, 'two lines before', JSON.stringify(env.stanza()));
  env.say('configure terminal');
  env.say('interface ' + PORT);
  const said = env.say('no switchport mode');
  ok(/back to the default switchport mode/.test(said[0] || ''),
    'the receipt says the mode went back to the default', JSON.stringify(said));
  env.say('end');
  ok(JSON.stringify(env.stanza()) === JSON.stringify([' switchport access vlan 20']),
    'and the mode line is gone from the backup while the VLAN line stays', JSON.stringify(env.stanza()));

  env.say('configure terminal');
  env.say('interface ' + PORT);
  const again = env.say('no switchport mode');
  ok(/^% .*is already in access mode/.test(again[0] || ''),
    'a second `no` has nothing to undo and says so', JSON.stringify(again));
  env.say('end');
  ok(env.stanza().length === 1, 'and writes nothing', JSON.stringify(env.stanza()));
}

console.log('');
console.log('A trunk taken back to access prints no mode line, because access is the factory mode');
{
  const env = lab();
  env.cfg(['switchport mode trunk']);
  env.say('configure terminal');
  env.say('interface ' + PORT);
  env.say('no switchport mode');
  env.say('end');
  ok(JSON.stringify(env.stanza()) === JSON.stringify([]),
    'the port stanza is empty again', JSON.stringify(env.stanza()));
}

console.log('');
console.log('The backup replays into the same switch, byte for byte');
{
  const env = lab();
  env.cfg(['switchport mode access', 'switchport access vlan 20', 'switchport voice vlan 30']);
  const first = env.say('show running-config');
  const fresh = lab();
  for (const line of ['configure terminal'].concat(first.slice(1)).concat(['end'])) fresh.say(line);
  const second = fresh.say('show running-config');
  ok(first.join('\n') === second.join('\n'), 'identical after replay',
    'first difference at line ' + (second.findIndex(function (l, i) { return l !== first[i]; }) + 1));
}

console.log('');
console.log('A saved lab comes back with the mode line it had');
{
  const env = lab();
  env.cfg(['switchport mode access']);
  const doc = JSON.parse(JSON.stringify(env.t.serialize()));
  const portDoc = doc.devices[0].interfaces.filter(function (i) { return i.name === PORT; })[0];
  ok(portDoc.vlan.modeSet === true, 'the port document records that the mode was chosen',
    JSON.stringify(portDoc.vlan));
  const factoryDoc = lab();
  factoryDoc.cfg(['switchport access vlan 20']);
  const factoryPort = JSON.parse(JSON.stringify(factoryDoc.t.serialize()))
    .devices[0].interfaces.filter(function (i) { return i.name === PORT; })[0];
  ok(!('modeSet' in factoryPort.vlan),
    'and a port at the factory mode grows no such key', JSON.stringify(factoryPort.vlan));

  const reopened = Topology.fromJSON(JSON.parse(JSON.stringify(env.t.serialize())));
  const sw2 = reopened.getDevice('sw');
  const cli2 = new CliSession(sw2, reopened, new Simulator(reopened));
  const lines = (cli2.run('show running-config').output || []).map(String);
  ok(lines.indexOf(' switchport mode access') !== -1,
    'and the reopened switch prints it again',
    JSON.stringify(lines.filter(function (l) { return /switchport/.test(l); })));
}

console.log('');
console.log('Bare `no switchport` takes a chosen access mode out with everything else');
{
  const env = lab();
  env.cfg(['switchport mode access']);
  env.say('configure terminal');
  env.say('interface ' + PORT);
  const said = env.say('no switchport');
  ok(/mode access -> the factory mode/.test(said[0] || ''),
    'the reset names the mode it took back', JSON.stringify(said));
  env.say('end');
  ok(JSON.stringify(env.stanza()) === JSON.stringify([]),
    'and the port stanza is empty', JSON.stringify(env.stanza()));
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
