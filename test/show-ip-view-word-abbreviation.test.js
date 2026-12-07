'use strict';
// The view word after `show ip` is a keyword, and a box shortens it - `sh ip int br` is the most-typed line in
// every pasted session log. This console resolved that word by `===`, so the shortening drew
// `% Invalid show command: ip int br`, the sentence a misspelt view gets.
//
// Resolving it needs the image's *whole* `show ip ?` list, not this console's doors: `show ip i` is `interface`
// under the console's own table and `interface | inspect | igmp | ips | irdp | icmp` on a router, which answers
// `% Ambiguous command: "show ip i"`. The capture is
//   R1#show ip ?   https://wannabelab.blogspot.com/2018/09/port-application-mapping-pam-on-cisco.html
// and research/show-ip-view-word-abbreviation.md carries it row by row. So a prefix one word of the image
// completes is accepted (`int`, `rou`, `ar`, `na`, `dh`, `os`, `bg`), and a prefix two share is refused as
// ambiguous (`i`, `in`, `d`, `a`, `c`, `p`, `tr`).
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
function spec(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }

const top = new Topology();
const sim = new Simulator(top);
function add(model, name) {
  top.addDevice(spec(model), name);
  return top.getDevice(name);
}
const sw = add('generic-switch', 'sw1');
const rtr = add('generic-router', 'r1');

// A fresh session per line, so no earlier answer can shape this one.
function say(dev, line) {
  const s = new CliSession(dev, top, sim);
  const res = s.run(line);
  return ((res && res.output) || []).map(String);
}
function brief(dev, line) { return say(dev, line).join('\n'); }
function same(dev, short, whole) {
  return brief(dev, short) === brief(dev, whole);
}

console.log('');
console.log('a shortened view word prints exactly what the whole one prints:');
{
  ok(same(sw, 'show ip int br', 'show ip interface brief'), '`show ip int br` is `show ip interface brief`');
  ok(same(sw, 'show ip int bri', 'show ip interface brief'), '`bri` completes `brief` as well');
  ok(same(sw, 'show ip int brief', 'show ip interface brief'), '`int brief` is the same line with both words short');
  ok(same(sw, 'sh ip int br', 'show ip interface brief'), 'both words shortened, and the command word too');
  ok(/^Interface\s+IP-Address/.test(brief(sw, 'show ip int br')), 'and the table still has its header');
  ok(same(sw, 'show ip int Fa0/1', 'show ip interface Fa0/1'), 'the port form of `show ip int` is the detail block');
  ok(same(sw, 'show ip int', 'show ip interface'), 'the bare `show ip int` is the bare detail view');
  ok(same(rtr, 'show ip ar', 'show ip arp'), '`show ip ar` is the ARP table');
  ok(same(rtr, 'show ip rou', 'show ip route'), '`show ip rou` is the routing table');
  ok(same(rtr, 'show ip os', 'show ip ospf'), '`show ip os` reaches the OSPF view');
  ok(same(rtr, 'show ip na', 'show ip nat'), '`show ip na` reaches the NAT view');
  ok(same(sw, 'show ip dh', 'show ip dhcp'), '`show ip dh` reaches the DHCP view');
}

console.log('');
console.log('a prefix the image answers with a rival is `% Ambiguous command`, and the rivals are named:');
{
  const i = say(sw, 'show ip i');
  ok(i.length === 1, '`show ip i` prints one line and no table', i.join(' | '));
  ok(/^% Ambiguous command "show ip i": /.test(i[0] || ''), '`show ip i` is refused as ambiguous', i[0]);
  ok(/\binterface\b/.test(i[0] || '') && /\binspect\b/.test(i[0] || ''), 'naming the console door and the image rival', i[0]);
  ok(/\bigmp\b/.test(i[0] || ''), 'and the image other `i` words', i[0]);
  const inLine = say(sw, 'show ip in');
  ok(/^% Ambiguous command "show ip in": inspect \| interface \(type more characters\)$/.test(inLine[0] || ''),
    '`show ip in` is `inspect | interface` - the console table alone would have called it unique', inLine[0]);
  for (const pair of [['show ip d', /ddns \| dfp \| dhcp \| dns \| dns-cache \| drp/],
    ['show ip c', /cache \| cef \| community-list/],
    ['show ip tr', /traffic \| traffic-export/]]) {
    const r = say(sw, pair[0]);
    ok(r.length === 1 && /^% Ambiguous command /.test(r[0]) && pair[1].test(r[0]),
      '`' + pair[0] + '` names its rivals', r.join(' | '));
  }
  const a = say(sw, 'show ip a');
  ok(/^% Ambiguous command "show ip a": access-lists \| accounting \| address \| admission \| aliases \| arp \| as-path-access-list \| auth-proxy/.test(a[0] || ''),
    '`show ip a` lists every `a` word, the console own first by alphabet', a[0]);
  const p = say(sw, 'show ip p');
  ok(/\bpgm\b/.test(p[0] || '') && /\bprotocols\b/.test(p[0] || ''), '`show ip p` is not `protocols` alone', p[0]);
}

console.log('');
console.log('a view the image has and this console does not is named, not called invalid:');
{
  const cef = say(sw, 'show ip cef');
  ok(cef.length === 1 && /^% `show ip cef` is a view on the image this console imitates, not on this console/.test(cef[0]),
    '`show ip cef` says the view is the image own', cef.join(' | '));
  ok(!/Invalid show command/.test(cef[0] || ''), 'and does not call a word the box takes invalid', cef[0]);
  ok(cef[0] === (say(sw, 'show ip ce')[0] || ''), '`show ip ce` reaches the same sentence');
  const add = say(rtr, 'show ip add');
  ok(/`show ip address`/.test(add[0] || ''), '`show ip add` completes to `address`, not to `admission`', add[0]);
}

console.log('');
console.log('nothing else moved:');
{
  const junk = say(sw, 'show ip zzzz');
  ok(junk.length === 1 && junk[0] === '% Invalid show command: ip zzzz', 'a prefix that matches nothing keeps the old sentence', junk[0]);
  const plural = say(sw, 'show ip interfaces brief');
  ok(plural.length === 1 && /^% Invalid show command: ip interfaces/.test(plural[0]),
    '`show ip interfaces brief` is no word of the image and is still invalid', plural[0]);
  ok(/^% `show ip` needs a view/.test(brief(sw, 'show ip ?')), '`show ip ?` still lists the views here');
  ok(same(sw, 'show ip route', 'show ip route'), 'the whole spelling of a view is untouched');
  ok(same(sw, 'show ip arp', 'show ip arp'), 'and so is another one');
  const s = new CliSession(sw, top, sim);
  s.run('enable');
  const before = s.run('show running-config').output.join('\n');
  const res = s.run('show ip int br');
  ok(s.mode === 'enable', '`show ip int br` leaves the mode it was typed at', String(s.mode));
  ok(res.output.length > 1, 'and answers with the table');
  ok(s.run('show running-config').output.join('\n') === before, 'and the configuration is unchanged');
}

console.log('');
console.log('the same line works from config mode behind `do`:');
{
  const s = new CliSession(rtr, top, sim);
  s.run('enable'); s.run('configure terminal');
  const res = s.run('do show ip int br');
  const lines = ((res && res.output) || []).map(String);
  ok(lines.some(function (l) { return /^Interface\s+IP-Address/.test(l); }), '`do show ip int br` prints the brief table', lines.slice(0, 1).join(' | '));
  ok(s.mode === 'config', 'and the mode is left alone', String(s.mode));
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
