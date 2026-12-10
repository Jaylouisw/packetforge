'use strict';
// `show running-config` has to be a config you can paste back (#1230).
//
// It was not. The printer wrote `interface <name>` blocks back to back with no `exit`, so a reader
// never left interface mode: every line after the first block was parsed as an interface command, and
// the paste *silently applied the config to the wrong port* - an address meant for Gi0/0/0 and a
// shutdown meant for Gi0/0/1 both landed on the first interface. On top of that the printer's own
// first line, `! PacketForge running-config`, was rejected as an unrecognised command.
//
// The properties asserted here:
//   * a config pasted from `show running-config` reproduces itself, on the same ports;
//   * a config copied out BEFORE the fix (no `exit` between blocks) still replays;
//   * comment lines are comments, in every mode;
//   * `interface <name>` inside interface mode switches interface, as every CLI does;
//   * across the catalogue, no model's own running-config is rejected when read back.
const path = require('path');
const { Device } = require('../engine');
const { CliSession } = require('../engine/cli');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(re) { return catalog.filter(function (s) { return re.test(s.model || ''); })[0]; }

function session(deviceSpec) {
  const dev = new Device('d1', deviceSpec);
  const cli = new CliSession(dev, null, null);
  return {
    dev: dev,
    cli: cli,
    run: function (cmds) {
      const out = [];
      for (const c of cmds) {
        let r;
        try { r = cli.run(c); } catch (e) { out.push('% EXCEPTION: ' + e.message); continue; }
        for (const l of ((r && r.output) || [])) out.push(String(l));
      }
      return out;
    }
  };
}

function configureRouting(s) {
  s.run([
    'enable', 'configure terminal',
    'hostname EDGE-1',
    'ip route 0.0.0.0 0.0.0.0 10.1.2.1',
    'interface Gi0/0/0', 'ip address 10.1.2.3 255.255.255.0', 'exit',
    'interface Gi0/0/1', 'shutdown', 'exit',
    'end'
  ]);
}

function runningConfig(s) { return s.run(['show running-config']); }
function rejections(lines) { return lines.filter(function (l) { return /^%/.test(l); }); }

console.log('');
console.log('A running-config pasted back reproduces itself:');
{
  const a = session(spec(/ASR 1001-X/));
  configureRouting(a);
  const rc = runningConfig(a);

  ok(rc.some(function (l) { return l === '!'; }), 'the printer closes each interface block with the vendor\'s `!` separator');
  ok(!rc.some(function (l) { return l === 'exit'; }), 'and never with `exit`, which no box prints in this file');
  ok(!/undefined/.test(rc.join('\n')), 'and never prints undefined');

  const b = session(spec(/ASR 1001-X/));
  // The whole output, header comment included - which is what "copy the config" means.
  const replayOut = b.run(['enable', 'configure terminal'].concat(rc).concat(['end']));
  ok(rejections(replayOut).length === 0, 'no line is rejected on the way back in',
    JSON.stringify(rejections(replayOut).slice(0, 3)));

  const rc2 = runningConfig(b);
  ok(rc.join('\n') === rc2.join('\n'), 'and the running-config is byte-identical afterwards');

  // The failure this was written for: config landing on the wrong interface.
  ok(b.dev.interfaces.get('Gi0/0/0').ip === '10.1.2.3',
    'the address is on the interface it was configured on',
    String(b.dev.interfaces.get('Gi0/0/0').ip));
  const down = [...b.dev.interfaces.values()].filter(function (i) { return !i.enabled; }).map(function (i) { return i.name; });
  ok(down.length === 1 && down[0] === 'Gi0/0/1', 'and the shutdown is on the interface it was configured on', down.join(','));
  ok(b.dev.config.routes.length === 1, 'the static route survived', String(b.dev.config.routes.length));
  ok(!a.dev.interfaces.get('Gi0').ip, 'nothing was applied to the parent interface instead');
}

console.log('');
console.log('A config copied out before the fix still replays:');
{
  // Every config a user copied before #1230 is block-after-block with no `exit`. If the parser only
  // accepted the corrected shape, this fix would invalidate the very backups people already have.
  const a = session(spec(/ASR 1001-X/));
  configureRouting(a);
  // No `exit` was printed then and no `!` either: blocks were simply back to back.
  const oldShape = runningConfig(a).filter(function (l) { return l !== 'exit' && l !== '!'; });
  ok(oldShape.some(function (l) { return /^interface /.test(l); }), 'the old shape still has interface blocks');

  const b = session(spec(/ASR 1001-X/));
  const replayOut = b.run(['enable', 'configure terminal'].concat(oldShape).concat(['end']));
  ok(rejections(replayOut).length === 0, 'it is accepted without a single complaint',
    JSON.stringify(rejections(replayOut).slice(0, 3)));
  ok(b.dev.interfaces.get('Gi0/0/0').ip === '10.1.2.3', 'with the address on the right interface');
  const down = [...b.dev.interfaces.values()].filter(function (i) { return !i.enabled; }).map(function (i) { return i.name; });
  ok(down.length === 1 && down[0] === 'Gi0/0/1', 'and the shutdown on the right interface', down.join(','));
  ok(b.dev.config.routes.length === 1, 'and the global section after the last block was applied');
}

console.log('');
console.log('Comments are comments, and interface mode switches:');
{
  const s = session(spec(/ASR 1001-X/));
  ok(s.run(['! a comment']).length === 0, 'a comment at the exec prompt prints nothing');
  s.run(['enable', 'configure terminal']);
  ok(s.run(['! PacketForge running-config']).length === 0, 'a comment in config mode prints nothing');
  s.run(['interface Gi0/0/0']);
  ok(s.run(['# hash comment too']).length === 0, 'a hash comment in interface mode prints nothing');

  const switched = s.run(['interface Gi0/0/1']);
  ok(rejections(switched).length === 0, 'a new interface line inside interface mode is not an error',
    JSON.stringify(switched));
  s.run(['shutdown', 'exit', 'end']);
  ok(!s.dev.interfaces.get('Gi0/0/1').enabled, 'and the following command applies to the new interface');
  ok(s.dev.interfaces.get('Gi0/0/0').enabled, 'leaving the previous one alone');

  const bogus = s.run(['enable', 'configure terminal', 'interface nosuchport']);
  ok(rejections(bogus).length === 1, 'an interface that does not exist is still refused', JSON.stringify(bogus));
}

console.log('');
console.log('No model in the catalogue rejects its own running-config:');
{
  // Seed the same shape directly - an address on one port, a route, a description - then print and
  // read back. This is the sweep that found the bug, kept as a guard so it cannot come back.
  const problems = [];
  let checked = 0;
  let seededRoutes = 0;
  for (const s of catalog) {
    let dev;
    try { dev = new Device('d1', s); } catch (e) { continue; }
    const ports = [...dev.interfaces.values()].filter(function (i) { return i.type === 'ethernet' && !i.parent; });
    if (!ports.length) continue;
    ports[0].ip = '10.9.8.7';
    ports[0].mask = '255.255.255.0';
    ports[0].description = 'seeded by the round-trip test';
    dev.config = dev.config || {};
    // A catalogue model string can be longer than a hostname may be, and the printer writes the device's name
    // as the `hostname` line when nobody has renamed it - so for the four models in that state the sweep was
    // asking the console to replay a name a box refuses (`% Hostname must have more than 1 character and must
    // not exceed the maximum 63 character length.`, research/hostname-length-limit.md). The fixture, not the
    // rule, is the impossible part: a real box's default hostname is short ("Switch"), never a 100-character
    // model description. Seed a legal one so the rest of the config is still exercised, and leave the printer
    // question (should an unrenamed device print a `hostname` line at all?) to its own run.
    // The same call for the second name rule: 43 models carry a `+` in the model string - 42 MikroTik
    // (`CCR1009-7G-1C-1S+`) and one Ubiquiti (`U6+`) - and a `+` is not a character a host label holds, so the name the printer
    // writes is one the box now answers with `% Hostname contains one or more illegal characters.`
    // (research/hostname-illegal-characters.md). A model with a space in its name is left alone: the
    // multi-word shape stays silent. The fixture is the impossible part again, not the rule.
    if (dev.name.length > 63 || (/[^A-Za-z0-9_-]/.test(dev.name) && !/\s/.test(dev.name))) {
      dev.config.hostname = 'rt-' + dev.id;
    }
    // Only a box that forwards can hold a route. Seeding one on a media converter was asking this sweep to replay
    // configuration the console refuses (#1387): the fixture, not the printer, was the impossible part.
    if (typeof dev.hasCap === 'function' && dev.hasCap('l3-forward')) {
      dev.config.routes = [{ dest: '0.0.0.0', mask: '0.0.0.0', gw: '10.9.8.1', iface: null }];
    }
    seededRoutes += dev.config.routes && dev.config.routes.length ? 1 : 0;
    if (ports[1]) ports[1].enabled = false;

    const a = new CliSession(dev, null, null);
    const rc = (a.run('show running-config').output || []).map(String).filter(function (l) { return !/^!/.test(l); });
    if (!rc.length) continue;
    checked++;

    let fresh;
    try { fresh = new Device('d2', s); } catch (e) { problems.push(s.vendor + '/' + s.model + ': fresh device threw'); continue; }
    const b = new CliSession(fresh, null, null);
    const out = [];
    for (const c of ['enable', 'configure terminal'].concat(rc).concat(['end'])) {
      const r = b.run(c);
      for (const l of ((r && r.output) || [])) out.push(String(l));
    }
    const bad = rejections(out);
    if (bad.length) { problems.push(s.vendor + '/' + s.model + ': ' + bad[0]); continue; }
    const rc2 = (b.run('show running-config').output || []).map(String).filter(function (l) { return !/^!/.test(l); });
    if (rc.join('\n') !== rc2.join('\n')) {
      let i = 0;
      while (i < rc.length && i < rc2.length && rc[i] === rc2[i]) i++;
      problems.push(s.vendor + '/' + s.model + ': differs at ' + i + ' (' + JSON.stringify(rc[i]) + ' vs ' + JSON.stringify(rc2[i]) + ')');
    }
  }
  ok(checked > 1000, 'the sweep covered the catalogue (' + checked + ' models)');
  // The route round trip is still exercised - on the boxes that can carry one.
  ok(seededRoutes > 100, 'and a route was seeded on every model that can forward (' + seededRoutes + ' of them)',
    String(seededRoutes));
  ok(problems.length === 0, 'every model accepts its own running-config back',
    problems.slice(0, 4).join(' | '));
}

console.log('');
console.log('Nothing configurable is left out of the config (#1232):');
{
  // Replayability alone cannot notice an object that was never printed: a config that omits the whole
  // VLAN table is still perfectly replayable. So configure every family the CLI can set, then look
  // for the values in the text.
  const a = session(spec(/ASR 1001-X/));
  const configured = a.run([
    'configure terminal',
    'vlan 42 omitcheck',
    'ip dhcp pool OMITCHK',
    'network 10.70.0.0 255.255.0.0',
    'range 10.70.0.10 10.70.0.200',
    'default-router 10.70.0.1',
    'dns-server 10.70.0.53',
    'excluded-address 10.70.0.20',
    'lease 0 12 0',
    'host 10.70.0.99 00:11:22:33:44:55',
    'exit',
    'dns zone omitcheck.test',
    'dns add www A 10.1.2.50',
    'dns add @ MX mail.omitcheck.test',
    'interface Gi0/0/0',
    'ip address 10.1.2.3 255.255.255.0',
    'vrrp 42 ip 10.1.2.1',
    'vrrp 42 priority 120',
    'vrrp 42 timers advertise 3',
    'exit',
    'end'
  ]);
  ok(rejections(configured).length === 0, 'the whole battery is accepted', JSON.stringify(rejections(configured).slice(0, 3)));

  const rc = runningConfig(a);
  const text = rc.join('\n');
  for (const [what, needle] of [
    ['the VLAN table', 'vlan 42 omitcheck'],
    ['the DHCP pool', 'ip dhcp pool OMITCHK'],
    ['its range', 'range 10.70.0.10 10.70.0.200'],
    ['its gateway', 'default-router 10.70.0.1'],
    ['its DNS server', 'dns-server 10.70.0.53'],
    ['its excluded address', 'excluded-address 10.70.0.20'],
    ['its lease', 'lease 0 12'],
    ['its reservation', 'host 10.70.0.99 00:11:22:33:44:55'],
    ['the DNS zone', 'dns zone omitcheck.test'],
    ['its A record', 'dns add www A 10.1.2.50'],
    ['its MX record', 'dns add @ MX mail.omitcheck.test'],
    ['the VRRP address', 'vrrp 42 ip 10.1.2.1'],
    ['the VRRP priority', 'vrrp 42 priority 120'],
    ['the VRRP advert interval', 'vrrp 42 timers advertise 3']
  ]) {
    ok(text.indexOf(needle) !== -1, what + ' is printed', needle);
  }

  // …and VRRP is inside the interface block, because that is the only place the parser takes it.
  const vrrpLine = rc.indexOf(' vrrp 42 ip 10.1.2.1');
  const ifaceLine = rc.indexOf('interface GigabitEthernet0/0/0');
  const ifaceExit = rc.indexOf('exit', ifaceLine);
  ok(vrrpLine > ifaceLine && vrrpLine < ifaceExit, 'the VRRP group is inside its interface block');

  const b = session(spec(/ASR 1001-X/));
  const replayOut = b.run(['configure terminal'].concat(rc).concat(['end']));
  ok(rejections(replayOut).length === 0, 'the printed config is accepted back unchanged',
    JSON.stringify(rejections(replayOut).slice(0, 3)));
  ok(runningConfig(b).join('\n') === text, 'and reproduces itself');

  for (const key of ['vlans', 'dhcpPools', 'dnsZones', 'vrrp']) {
    const before = JSON.stringify(a.dev.config[key] === undefined ? null : a.dev.config[key]);
    const after = JSON.stringify(b.dev.config[key] === undefined ? null : b.dev.config[key]);
    ok(before === after, 'the ' + key + ' object survives the round trip', before + ' vs ' + after);
  }

  // A generic statement of the same property, so a future config object cannot be added to the engine
  // and forgotten by the printer without this failing.
  const NOT_PRINTED_ON_PURPOSE = [
    /^config\.dnsZones\[\]\.defaultTtl$/,          // no command takes a zone TTL
    /^config\.dnsZones\[\]\.records\[\]\.ttl$/,    // records inherit it
    /\.preempt$/,                                   // printed only when it is NOT the default
    /\.advertSec$/,                                 // printed only when NOT the default
    /\.allowedVlans$/,                              // 'all' is the default and is not printed
    // A lease is stored in seconds and printed as `lease <days> <hours> <minutes>`, so the number in
    // the state is not the number in the text - the command form is the faithful one.
    /^config\.dhcpPools\[\]\.leaseSec$/
  ];
  const missing = [];
  (function walk(obj, prefix) {
    if (obj === null || obj === undefined) return;
    if (Array.isArray(obj)) { for (const v of obj) walk(v, prefix + '[]'); return; }
    if (typeof obj === 'object') { for (const k of Object.keys(obj)) walk(obj[k], prefix ? prefix + '.' + k : k); return; }
    if (typeof obj !== 'string' && typeof obj !== 'number') return;
    // Ordinary control flow, not an exemption: these fields are deliberately not printed (a zone TTL
    // has no command, a lease is printed in command form, a default is printed only when it differs),
    // and each one is listed with its reason above. Anything else that fails to appear is a real
    // omission, which is what the assertion below is for - see #1232.
    if (NOT_PRINTED_ON_PURPOSE.some(function (re) { return re.test(prefix); })) return;
    // A stored interface name is printed in the vendor's full type word
    // (research/running-config-interface-name.md): `config.vrrp[].interface` holds `Gi0/0/0` and the
    // stanza it belongs to is headed `interface GigabitEthernet0/0/0`, so the value is present in the
    // file under the spelling the file uses.
    const spelled = require('../engine/iface-name').displayName(String(obj));
    if (text.indexOf(String(obj)) === -1 && text.indexOf(spelled) === -1) {
      missing.push(prefix + ' = ' + JSON.stringify(obj));
    }
  })(a.dev.config, 'config');
  ok(missing.length === 0, 'every configured value appears somewhere in the printed config',
    missing.slice(0, 5).join(' | '));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
console.log('');
console.log('The config prints what a port references before the port that references it (#1507):');
{
  // An interface block is allowed to name an object defined elsewhere - `switchport access vlan 10`,
  // `ip access-group 101 in` - and both parsers refuse a name that does not exist yet:
  // `% Access VLAN does not exist. Creating vlan 10` and `% Access list 101 does not exist`. The printer used to write the
  // interface blocks first and the VLAN and ACL tables afterwards, so a saved config did not replay: the
  // ACL binding was rejected outright and the restored port filtered nothing, silently. Replayability of
  // the printed text is the property; here it is the reference that decides where the tables go.
  const a = session(spec(/WS-C3560CX-8PC-S/));
  const configured = a.run([
    'enable', 'configure terminal',
    'hostname SW1',
    'vlan 10 name sales',
    'access-list 101 permit tcp any any eq 443',
    'access-list 101 deny ip any any',
    'interface Gi1/0/9',
    'switchport mode access',
    'switchport access vlan 10',
    'ip access-group 101 in',
    'exit',
    'end'
  ]);
  ok(rejections(configured).length === 0, 'the switch accepts the reference and the objects it names',
    JSON.stringify(rejections(configured).slice(0, 3)));
  const rc = runningConfig(a);
  const text = rc.join('\n');
  const vlanLine = rc.indexOf('vlan 10 sales');
  const bindsVlanLine = rc.indexOf(' switchport access vlan 10');
  ok(vlanLine !== -1 && bindsVlanLine !== -1 && vlanLine < bindsVlanLine,
    'the VLAN is defined above the port that names it', vlanLine + ' vs ' + bindsVlanLine);
  const aclLine = rc.indexOf('access-list 101 permit tcp any any eq 443');
  const bindsAclLine = rc.indexOf(' ip access-group 101 in');
  ok(aclLine !== -1 && bindsAclLine !== -1 && aclLine < bindsAclLine,
    'the access list is defined above the port that binds it', aclLine + ' vs ' + bindsAclLine);

  const b = session(spec(/WS-C3560CX-8PC-S/));
  const replayOut = b.run(['enable', 'configure terminal'].concat(rc).concat(['end']));
  ok(rejections(replayOut).length === 0, 'and nothing in it is rejected on the way back in',
    JSON.stringify(rejections(replayOut).slice(0, 3)));
  ok(JSON.stringify(a.dev.aclBindings) !== '{}' &&
    JSON.stringify(b.dev.aclBindings) === JSON.stringify(a.dev.aclBindings),
    'the ACL binding survives the restore, in and out',
    JSON.stringify(a.dev.aclBindings) + ' vs ' + JSON.stringify(b.dev.aclBindings));
  ok(runningConfig(b).join('\n') === text, 'and the config reproduces itself byte for byte');
}

console.log('');
console.log('A VRRP group whose preemption is off survives the round trip:');
{
  // The printer wrote `  no vrrp <vrid> preempt` for the one state the console could not read back: the
  // interface-mode `no vrrp` branch took the vrid, dropped the rest of the line, and deleted the group. So a
  // config this console printed stopped being the config it had - the virtual gateway went with the paste.
  const a = session(spec(/ASR 1001-X/));
  const configured = a.run([
    'enable', 'configure terminal',
    'interface Gi0/0/0',
    'ip address 10.1.2.3 255.255.255.0',
    'vrrp 42 ip 10.1.2.1',
    'vrrp 42 priority 120',
    'no vrrp 42 preempt',
    'exit', 'end'
  ]);
  ok(rejections(configured).length === 0, 'the group takes the line that turns preemption off',
    JSON.stringify(rejections(configured).slice(0, 3)));
  ok(a.dev.config.vrrp.length === 1 && a.dev.config.vrrp[0].preempt === false,
    'and the group is still configured, with preemption off', JSON.stringify(a.dev.config.vrrp));
  const rc = runningConfig(a);
  const text = rc.join('\n');
  ok(text.indexOf(' no vrrp 42 preempt') !== -1, 'the printer writes the line back');

  const b = session(spec(/ASR 1001-X/));
  const replayOut = b.run(['enable', 'configure terminal'].concat(rc).concat(['end']));
  ok(rejections(replayOut).length === 0, 'and the paste is accepted',
    JSON.stringify(rejections(replayOut).slice(0, 3)));
  ok(b.dev.config.vrrp.length === 1, 'with the group still there', JSON.stringify(b.dev.config.vrrp));
  ok(b.dev.config.vrrp[0] && b.dev.config.vrrp[0].preempt === false && b.dev.config.vrrp[0].priority === 120,
    'preemption still off and the priority intact', JSON.stringify(b.dev.config.vrrp));
  ok(runningConfig(b).join('\n') === text, 'and it reproduces itself');
}

process.exit(failed ? 1 : 0);
