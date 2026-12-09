'use strict';
// No command may swallow a word it did not understand (#1495).
//
// This is the breadth version of #1493, where three handlers answered a neighbouring command's question. Instead
// of waiting to notice one, the sweep below hands every command family a word that does not exist and sorts the
// answers into three classes:
//
//   SILENT    nothing objected - and a typo that changes state with no witness is the worst answer of all. The
//             sweep found two: `channel-group flurbish` created a channel group called "flurbish", put the port in
//             it and answered "Interface Fa0/2 added to channel group flurbish (mode active)"; and
//             `shutdown flurbish` closed the port and never mentioned the word.
//   UNQUOTED  objected without naming the word - acceptable only when the answer is about the *capability* the
//             device lacks (`cannot switch frames: it has no l2-forward capability`) or when it lists the values
//             the command does take (`Usage: duplex auto | full | half`). Both tell the reader what to do instead.
//   QUOTED    named the word back. This is the shortest route from a typo to a correction.
//
// The rule this test enforces: every one of these answers is in UNQUOTED-or-QUOTED, and nothing is silent. A
// refusal is also required to leave the configuration exactly as it was.
const fs = require('fs');
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const catalog = loadCatalog(path.join(__dirname, '..', 'devices'));
const spec = function (m) { return catalog.find(function (x) { return x.model === m; }); };
const WORD = 'flurbish';

function env() {
  const t = new Topology();
  const r = t.addDevice(spec('ISR 4331'), 'r1');
  const sw = t.addDevice(spec('Catalyst2960'), 'sw');
  const ports = function (d) {
    return Array.from(d.interfaces.values()).filter(function (p) { return p.type === 'ethernet'; })
      .map(function (p) { return p.name; });
  };
  return { t: t, r: r, sw: sw, rp: ports(r), sp: ports(sw) };
}
function isPrompt(l) { return /^[A-Za-z0-9][A-Za-z0-9 ._\/-]*[>#]/.test(l); }
function flat(o, p, acc) {
  acc = acc || {};
  Object.keys(o || {}).forEach(function (k) {
    const v = o[k], key = p ? p + '.' + k : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, key, acc);
    else acc[key] = Array.isArray(v) ? JSON.stringify(v) : v;
  });
  return acc;
}
function snapshot(dev) {
  const ports = {};
  dev.interfaces.forEach(function (i, n) { ports[n] = JSON.stringify(i.vlan || null); });
  return JSON.stringify(flat(dev.config, '')) + '|' + JSON.stringify(ports);
}
function attempt(who, cmds) {
  const e = env();
  const dev = who === 'r' ? e.r : e.sw;
  const filled = cmds.map(function (s) {
    return s.replace('{RP1}', e.rp[1]).replace('{SP1}', e.sp[1]).replace('{SP2}', e.sp[2]);
  });
  // A port's switchport settings live on the interface, not in `dev.config`, so a snapshot of the config alone
  // could not see `switchport mode` change: this sweep reported "nothing wrote" for a command whose whole
  // effect was on `iface.vlan.mode`. Both halves are read now.
  const before = snapshot(dev);
  const lines = runCommands(dev, e.t, new Simulator(e.t), ['enable', 'configure terminal'].concat(filled)).lines;
  const after = snapshot(dev);
  const said = lines.filter(function (l) { return !isPrompt(l); });
  const refusals = said.filter(function (l) { return /^\s*%/.test(l); });
  return { said: said, refusals: refusals, changed: before !== after, last: filled[filled.length - 1], dev: dev, e: e };
}
// The two acceptable ways to refuse without quoting the word.
const NAMES_CAPABILITY = /cannot |no [a-z0-9-]+ capability|is not enabled|is only configurable|is not supported/;
const LISTS_ALTERNATIVES = /Usage:|use (active|passive|on)|auto \| full \| half|auto\|full\|half|inside \| outside|inside\|outside/;

const CASES = [
  ['ip', 'r', ['ip ' + WORD]],
  ['ipv6', 'r', ['ipv6 ' + WORD]],
  ['no', 'r', ['no ' + WORD]],
  ['router', 'r', ['router ' + WORD]],
  ['line', 'r', ['line ' + WORD]],
  ['access-list', 'r', ['access-list ' + WORD]],
  ['logging', 'r', ['logging ' + WORD]],
  ['ntp', 'r', ['ntp ' + WORD]],
  ['snmp', 'r', ['snmp ' + WORD]],
  ['banner', 'r', ['banner ' + WORD]],
  ['ip ospf (config)', 'r', ['ip ospf ' + WORD]],
  ['ip nat (config)', 'r', ['ip nat ' + WORD]],
  ['ip dhcp (config)', 'r', ['ip dhcp ' + WORD]],
  ['ip route', 'r', ['ip route ' + WORD]],
  ['ip name-server', 'r', ['ip name-server ' + WORD]],
  // The word after a *valid* `ip address` line, which the sweep had no case for while the handler dropped
  // it: `ip address 10.0.0.1 255.255.255.0 flurbish` set the address and never mentioned the word.
  ['ip address (router)', 'r', ['interface {RP1}', 'ip address 10.0.0.1 255.255.255.0 ' + WORD]],
  ['scion', 'r', ['scion ' + WORD]],
  ['speed', 'r', ['interface {RP1}', 'speed ' + WORD]],
  ['speed (switch)', 's', ['interface {SP1}', 'speed ' + WORD]],
  ['duplex', 'r', ['interface {RP1}', 'duplex ' + WORD]],
  ['duplex (switch)', 's', ['interface {SP1}', 'duplex ' + WORD]],
  ['encapsulation', 'r', ['interface {RP1}', 'encapsulation ' + WORD]],
  ['clock rate', 'r', ['interface {RP1}', 'clock rate ' + WORD]],
  ['vrrp', 'r', ['interface {RP1}', 'vrrp ' + WORD]],
  ['channel-group (switch)', 's', ['interface {SP1}', 'channel-group ' + WORD]],
  ['channel-group (router)', 'r', ['interface {RP1}', 'channel-group ' + WORD]],
  ['switchport (switch)', 's', ['interface {SP1}', 'switchport ' + WORD]],
  ['switchport mode (switch)', 's', ['interface {SP1}', 'switchport mode ' + WORD]],
  ['switchport access vlan (switch)', 's', ['interface {SP1}', 'switchport access vlan ' + WORD]],
  ['switchport (router)', 'r', ['interface {RP1}', 'switchport ' + WORD]],
  ['spanning-tree', 's', ['interface {SP1}', 'spanning-tree ' + WORD]],
  ['power inline', 's', ['interface {SP1}', 'power inline ' + WORD]],
  ['shutdown (switch)', 's', ['interface {SP1}', 'shutdown ' + WORD]],
  ['shutdown (router)', 'r', ['interface {RP1}', 'shutdown ' + WORD]]
];

section('1. Every command family is handed a word that does not exist');
{
  const silent = [], vague = [], wrote = [];
  const quoted = [];
  for (const c of CASES) {
    const r = attempt(c[1], c[2]);
    const text = r.refusals.join(' ');
    if (!r.refusals.length) { silent.push(c[0] + ' -> ' + JSON.stringify(r.said.slice(-1)[0] || '(nothing)')); continue; }
    const named = text.toLowerCase().indexOf(WORD) !== -1;
    if (named) quoted.push(c[0]);
    else if (!NAMES_CAPABILITY.test(text) && !LISTS_ALTERNATIVES.test(text)) vague.push(c[0] + ' -> ' + r.refusals[0]);
    if (r.changed) wrote.push(c[0]);
  }
  ok(CASES.length >= 33, 'the sweep covers the command families (' + CASES.length + ' cases)');
  ok(silent.length === 0, 'no family accepts a word it does not know', silent.join('; '));
  ok(vague.length === 0, 'and every refusal either names the word, names the missing capability, or lists the values it takes', vague.join('; '));
  ok(wrote.length === 0, 'and no refused command wrote configuration', wrote.join(', '));
  ok(quoted.length >= 25, 'most refusals name the word back (' + quoted.length + ' of ' + CASES.length + ')');
}

section('2. The three that used to be silent or misleading, named');
{
  // `channel-group flurbish` created a group called "flurbish" and reported success.
  const lag = attempt('s', ['interface {SP1}', 'channel-group ' + WORD]);
  ok(/Invalid channel group id "flurbish"/.test(lag.refusals.join(' ')), 'a channel group id has to be a number',
    lag.refusals.join(' '));
  ok(!lag.dev.config.lags || !lag.dev.config.lags[WORD], 'and no group called "flurbish" exists',
    JSON.stringify(lag.dev.config.lags || {}));
  ok(lag.dev.interfaces.get(lag.e.sp[1]).enabled !== false, 'the port is untouched');

  // `shutdown flurbish` closed the port and said nothing.
  const shut = attempt('s', ['interface {SP1}', 'shutdown ' + WORD]);
  ok(/takes no argument/.test(shut.refusals.join(' ')), 'a word after `shutdown` is refused', shut.refusals.join(' '));
  ok(shut.dev.interfaces.get(shut.e.sp[1]).enabled === true, 'and the port is left up',
    String(shut.dev.interfaces.get(shut.e.sp[1]).enabled));

  // `ip route flurbish` was reported as a missing argument.
  const route = attempt('r', ['ip route ' + WORD]);
  ok(/Invalid destination "flurbish": not an IPv4 address/.test(route.refusals.join(' ')),
    'one bad word is called a bad destination, not a missing mask', route.refusals.join(' '));
  ok(!/Incomplete/.test(route.refusals.join(' ')), 'and it does not ask for the rest of the line first');
}

section('3. The valid forms still work');
{
  const lag = attempt('s', ['interface {SP1}', 'channel-group 5 mode active']);
  ok(/added to channel group 5/.test(lag.said.join(' ')), '`channel-group 5 mode active` bundles the port');
  ok(lag.dev.config.lags && lag.dev.config.lags['5'], 'and records group 5', JSON.stringify(lag.dev.config.lags));

  const off = attempt('s', ['interface {SP1}', 'shutdown']);
  ok(off.dev.interfaces.get(off.e.sp[1]).enabled === false, '`shutdown` alone still closes the port');
  const on = attempt('s', ['interface {SP1}', 'no shutdown']);
  ok(on.dev.interfaces.get(on.e.sp[1]).enabled === true, '`no shutdown` still opens it');

  const good = attempt('r', ['ip route 10.9.0.0 255.255.255.0 10.0.0.9']);
  ok(/Route added: 10\.9\.0\.0\/24/.test(good.said.join(' ')), 'a valid route is still installed');
  ok(good.dev.config.routes && good.dev.config.routes.length === 1, 'and stored');

  const badMask = attempt('r', ['ip route 192.0.2.0 255.0.255.0 10.1.1.9']);
  ok(/Invalid mask: 255\.0\.255\.0/.test(badMask.refusals.join(' ')), 'a non-contiguous mask is still refused with its reason');
  const short = attempt('r', ['ip route 10.9.0.0']);
  ok(/Incomplete command: ip route/.test(short.refusals.join(' ')), 'and a real missing argument is still called incomplete');

  const mode = attempt('s', ['interface {SP1}', 'channel-group 5 mode flurbish']);
  ok(/Invalid mode: flurbish/.test(mode.refusals.join(' ')), 'an invalid mode is still refused by name (mode was always checked)');
}

section('4. A word after a value the command already has');
{
  // The sweep above hands the *value* position a word that does not exist. This is the other half: a good
  // value, and then a word. `speed` and `duplex` are the pair this run fixed - their syntax lines carry no
  // second word at all except `speed auto [rates]` - and the same measurement on every other interface
  // command that takes a single value is in research/speed-duplex-grammar.md, "what remains".
  // Every row is {label, who, setup, line, class}. `setup` is the mode the line needs, and it runs on its own
  // first, so "nothing was changed" is a statement about the *line* rather than about the pool or the interface
  // the setup created. `class` is one of:
  //
  //   refuse     the line must be refused, and the refusal must quote the word (or `quotes`, for the one row
  //              whose fourth number is the word that was not used).
  //   free-text  the word *is* the value: the line must be accepted and the text stored. These three positions
  //              are the documented exception (`description`, `hostname`, `vlan <id> <name>`). They live in the
  //              same table as the refusals on purpose: an exception has to be written down next to the row it
  //              excuses, so the free-text list cannot grow by someone adding a row and not noticing it is exempt.
  //
  // The rows past `switchport mode` are the doors opened by steps 2, 4, 5 and 6 of docs/plans/word-after-a-value.md.
  const TAIL = [
    { label: 'speed (switch)', who: 's', setup: ['interface {SP1}'], line: 'speed 100 ' + WORD, class: 'refuse' },
    { label: 'duplex (switch)', who: 's', setup: ['interface {SP1}'], line: 'duplex full ' + WORD, class: 'refuse' },
    { label: 'speed (router)', who: 'r', setup: ['interface {RP1}'], line: 'speed 100 ' + WORD, class: 'refuse' },
    { label: 'duplex (router)', who: 'r', setup: ['interface {RP1}'], line: 'duplex full ' + WORD, class: 'refuse' },
    { label: 'no speed (switch)', who: 's', setup: ['interface {SP1}'], line: 'no speed ' + WORD, class: 'refuse' },
    { label: 'no duplex (switch)', who: 's', setup: ['interface {SP1}'], line: 'no duplex ' + WORD, class: 'refuse' },
    // `switchport mode` was the one interface command whose value had never been handed a trailing word: the
    // sweep's case was `switchport mode flurbish`, which the first-word check answers. With a *valid* mode in
    // front, `switchport mode trunk flurbish` made the port a trunk and never mentioned the word.
    { label: 'switchport mode (switch)', who: 's', setup: ['interface {SP1}'], line: 'switchport mode trunk ' + WORD, class: 'refuse' },
    { label: 'no switchport mode (switch)', who: 's', setup: ['interface {SP1}'], line: 'no switchport mode access ' + WORD, class: 'refuse' },
    // Step 5: the one line here that moves an election. The handler read `tokens[2]` and dropped the rest, so a
    // typo chose the root; its undo cleared a priority nobody asked to clear. The second row's baseline has the
    // priority set, which is what makes the old undo's clearing a write against it.
    { label: 'spanning-tree priority (switch)', who: 's', setup: [], line: 'spanning-tree priority 4096 ' + WORD, class: 'refuse' },
    { label: 'no spanning-tree priority (switch)', who: 's', setup: ['spanning-tree priority 4096'], line: 'no spanning-tree priority ' + WORD, class: 'refuse' },
    // Step 4: the id, and the mode past its own keyword.
    { label: 'channel-group id (switch)', who: 's', setup: ['interface {SP1}'], line: 'channel-group 5 ' + WORD, class: 'refuse' },
    { label: 'channel-group mode (switch)', who: 's', setup: ['interface {SP1}'], line: 'channel-group 5 mode active ' + WORD, class: 'refuse' },
    // Step 6: the three positional config doors. Each used to create the object and ignore the word, so the
    // baseline here is the empty config and any write at all is the fault.
    { label: 'ip dhcp pool <name> (router)', who: 'r', setup: [], line: 'ip dhcp pool P1 ' + WORD, class: 'refuse' },
    { label: 'ip nat pool (router)', who: 'r', setup: [], line: 'ip nat pool P1 10.0.0.1 10.0.0.9 netmask 255.255.255.0 ' + WORD, class: 'refuse' },
    { label: 'ip nat inside (router)', who: 'r', setup: ['interface {RP1}'], line: 'ip nat inside ' + WORD, class: 'refuse' },
    { label: 'ip nat outside (router)', who: 'r', setup: ['interface {RP1}'], line: 'ip nat outside ' + WORD, class: 'refuse' },
    // Step 2: the pool sub-mode's seven value lines. `dns-server` and `excluded-address` take lists, so their
    // refusal is a token that failed validation rather than a tail that was dropped, and both name the word.
    { label: 'pool network <mask> (router)', who: 'r', setup: ['ip dhcp pool lan'], line: 'network 10.0.0.0 255.255.255.0 ' + WORD, class: 'refuse' },
    { label: 'pool network /prefix (router)', who: 'r', setup: ['ip dhcp pool lan'], line: 'network 10.0.0.0 /24 ' + WORD, class: 'refuse' },
    { label: 'pool default-router (router)', who: 'r', setup: ['ip dhcp pool lan'], line: 'default-router 10.0.0.1 ' + WORD, class: 'refuse' },
    { label: 'pool dns-server (router)', who: 'r', setup: ['ip dhcp pool lan'], line: 'dns-server 8.8.8.8 ' + WORD, class: 'refuse' },
    { label: 'pool excluded-address (router)', who: 'r', setup: ['ip dhcp pool lan'], line: 'excluded-address 10.0.0.105 ' + WORD, class: 'refuse' },
    { label: 'pool range (router)', who: 'r', setup: ['ip dhcp pool lan'], line: 'range 10.0.0.10 10.0.0.20 ' + WORD, class: 'refuse' },
    { label: 'pool lease <word> (router)', who: 'r', setup: ['ip dhcp pool lan'], line: 'lease 1 ' + WORD, class: 'refuse' },
    // The fourth number is the one `lease` used to filter away; it is quoted back like any other word.
    { label: 'pool lease four numbers (router)', who: 'r', setup: ['ip dhcp pool lan'], line: 'lease 1 2 3 4', class: 'refuse', quotes: '4' },
    { label: 'pool host (router)', who: 'r', setup: ['ip dhcp pool lan'], line: 'host 10.0.0.5 00:11:22:33:44:55 ' + WORD, class: 'refuse' },
    // The free-text positions, each with where its text lands.
    { label: 'description (switch)', who: 's', setup: ['interface {SP1}'], line: 'description uplink ' + WORD, class: 'free-text',
      stored: function (d, e) { return d.interfaces.get(e.sp[1]).description; } },
    { label: 'hostname (router)', who: 'r', setup: [], line: 'hostname ' + WORD, class: 'free-text',
      stored: function (d) { return d.config.hostname; } },
    { label: 'vlan <id> <name> (switch)', who: 's', setup: [], line: 'vlan 20 ' + WORD, class: 'free-text',
      stored: function (d) { return d.config.vlans && d.config.vlans['20'] && d.config.vlans['20'].name; } }
  ];
  const silent = [], wrote = [], notStored = [], refusedText = [];
  const refuseRows = TAIL.filter(function (c) { return c.class === 'refuse'; });
  const freeTextRows = TAIL.filter(function (c) { return c.class === 'free-text'; });
  for (const c of TAIL) {
    // The baseline is the same session with the setup and *not* the line: whatever the setup wrote, the line
    // under test has to add nothing to it.
    const base = attempt(c.who, c.setup);
    const r = attempt(c.who, c.setup.concat([c.line]));
    const text = r.refusals.join(' ');
    if (c.class === 'free-text') {
      if (r.refusals.length) { refusedText.push(c.label + ' -> ' + r.refusals[0]); continue; }
      const got = c.stored(r.dev, r.e);
      if (got === undefined || got === null || String(got).indexOf(WORD) === -1) notStored.push(c.label + ' -> ' + JSON.stringify(got));
      continue;
    }
    if (!r.refusals.length) { silent.push(c.label + ' -> ' + JSON.stringify(r.said.slice(-1)[0] || '(nothing)')); continue; }
    const wanted = c.quotes || WORD;
    if (text.toLowerCase().indexOf(wanted.toLowerCase()) === -1) silent.push(c.label + ' -> ' + r.refusals[0]);
    if (snapshot(r.dev) !== snapshot(base.dev)) wrote.push(c.label);
  }
  ok(refuseRows.length === 25, 'every door opened by docs/plans/word-after-a-value.md steps 2, 4, 5 and 6 is handed a value and then a word (' + refuseRows.length + ' rows)');
  ok(freeTextRows.length === 3, 'and the free-text positions are rows of this table, not an omission (' + freeTextRows.map(function (c) { return c.label; }).join(', ') + ')');
  ok(silent.length === 0, 'no trailing word is swallowed and none is refused without being named', silent.join('; '));
  ok(wrote.length === 0, 'and no refused line wrote configuration', wrote.join(', '));
  ok(refusedText.length === 0, 'a free-text position still accepts its text', refusedText.join('; '));
  ok(notStored.length === 0, 'and stores it as typed', notStored.join('; '));
}

// The page quotes this suite's size - "34 cases ... 28 checks" - and a count written into prose goes stale exactly
// the way the show-form counts on that page did (#2146). So the quote is read back rather than trusted: the numbers
// docs/CLI.md claims are compared with the numbers this run has, and the check doing the reading is counted in the
// number it compares (it is the last check the file runs, so `passed + 1` is the whole tally).
{
  const doc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'CLI.md'), 'utf8');
  const sentence = doc.split(String.fromCharCode(10)).filter(function (l) {
    return l.indexOf('`test/no-command-swallows-a-word.test.js`') !== -1;
  })[0] || '';
  const first = function (re) { const m = sentence.match(re); return m ? Number(m[0].replace(/[^0-9]/g, '')) : NaN; };
  const claimedCases = first(/[0-9]+ cases/);
  const claimedChecks = first(/[0-9]+ checks/);
  const total = passed + 1;
  ok(claimedCases === CASES.length && claimedChecks === total,
    'the size this suite quotes in docs/CLI.md is what this run typed (' + claimedCases + ' cases / ' +
      claimedChecks + ' checks on the page, ' + CASES.length + ' cases / ' + total + ' checks here)',
    'update the sentence in docs/CLI.md, "No command swallows a word"');
}

section('');
if (failed) {
  console.error(passed + ' passed, ' + failed + ' failed');
  process.exit(1);
}
console.log(passed + ' passed, 0 failed');
