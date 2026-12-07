'use strict';
// A BGP AS is a number the operator types, and a line must use that number or none.
//
// Three doors read it with `parseInt`, which stops at the first character that is not a digit:
//
//   router bgp 65001abc                  -> "BGP enabled, local AS 65001"
//   router bgp 1e5                       -> AS 1        router bgp 65001.7 -> AS 65001
//   neighbor 10.0.0.2 remote-as 65002abc -> "BGP neighbor 10.0.0.2 remote-as 65002"
//   no router bgp 65001xyz               -> "BGP disabled" (the live 65001 process deleted)
//
// Each line was applied, each receipt named a number that was not in the line, and the truncated value was in
// range, so the 1-4294967295 check never saw the typo. The no-form is the worst of the three: one mistyped
// keystroke takes the BGP process, its neighbours and its `router bgp` stanza off the router.
//
// The same three doors answered a short line with a value refusal that quoted a word nobody typed -
// `router bgp` printed `% Invalid AS number "undefined"` and `neighbor 10.0.0.2 remote-as` printed
// `% Invalid remote AS ""` - and dropped a word after the value in silence (`router bgp 65001 junk`).
//
// The rule is the one the VLAN id (#1409), the ACL direction slot (#1207) and the VRRP vrid (#1868) follow: a
// number is digits and nothing else, a missing value is an incomplete command, and a word in a slot the syntax
// does not have is named with nothing applied.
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
const ROUTER = catalog.filter(function (s) { return s.model === 'generic-router'; })[0];

function session() {
  const t = new Topology();
  const dev = t.addDevice(ROUTER, 'r1');
  const cli = new CliSession(dev, t, new Simulator(t));
  const run = function (cmds) {
    const lines = [];
    for (const c of cmds) {
      const r = cli.run(c);
      for (const l of ((r && r.output) || [])) lines.push(String(l));
    }
    return lines;
  };
  run(['enable', 'configure terminal']);
  return { t: t, dev: dev, cli: cli, run: run };
}
function as(dev) { return dev.config.bgp ? dev.config.bgp.as : null; }
function peers(dev) { return (dev.config.bgp && dev.config.bgp.neighbors) || []; }

console.log('A word is not an AS, and no process is created from one:');
{
  for (const typed of ['65001abc', '1e5', '65001.7', '+65001', 'vrid', '65001,']) {
    const s = session();
    const out = s.run(['router bgp ' + typed]);
    ok(/^% /.test(out[0] || ''), 'router bgp ' + typed + ' is refused', out[0]);
    ok((out[0] || '').indexOf('"' + typed + '"') !== -1, 'and the refusal quotes "' + typed + '"', out[0]);
    ok(!s.dev.config.bgp, 'and no BGP process appears', JSON.stringify(s.dev.config.bgp));
  }
  const s = session();
  const zero = s.run(['router bgp 0']);
  ok(zero[0] === '% Invalid AS number "0"', 'AS 0 is still out of range', zero[0]);
  const big = s.run(['router bgp 4294967296']);
  ok(big[0] === '% Invalid AS number "4294967296"', 'and one past the range', big[0]);
  const neg = s.run(['router bgp -1']);
  ok(neg[0] === '% Invalid AS number "-1"', 'and a negative', neg[0]);
  ok(!s.dev.config.bgp, 'with nothing created by any of them');
}

console.log('\nThe no-form no longer deletes a process over a typo:');
{
  const s = session();
  s.run(['router bgp 65001', 'neighbor 10.0.0.2 remote-as 65002']);
  const out = s.run(['no router bgp 65001xyz']);
  ok(out[0] === '% Invalid AS number "65001xyz"', 'no router bgp 65001xyz is refused, quoting the word', out[0]);
  ok(as(s.dev) === 65001, 'the local AS survives', String(as(s.dev)));
  ok(peers(s.dev).length === 1 && peers(s.dev)[0].remoteAs === 65002, 'and so does the neighbour',
    JSON.stringify(peers(s.dev)));
  const cfg = s.run(['show running-config']);
  ok(cfg.some(function (l) { return /^router bgp 65001$/.test(l.trim()); }),
    'and show running-config still prints the process', JSON.stringify(cfg.slice(0, 4)));
  const gone = s.run(['no router bgp 65001']);
  ok(gone[0] === 'BGP disabled' && !s.dev.config.bgp, 'the whole number still deletes it', gone[0]);
}

console.log('\nThe remote AS is read by the same rule:');
{
  const s = session();
  s.run(['router bgp 65001']);
  const bad = s.run(['neighbor 10.0.0.2 remote-as 65002abc']);
  ok(bad[0] === '% Invalid remote AS "65002abc"', 'neighbor ... remote-as 65002abc is refused', bad[0]);
  ok(peers(s.dev).length === 0, 'and no neighbour is stored', JSON.stringify(peers(s.dev)));
  const good = s.run(['neighbor 10.0.0.2 remote-as 65002']);
  ok(good[0] === 'BGP neighbor 10.0.0.2 remote-as 65002', 'a whole number is stored as typed', good[0]);
  ok(peers(s.dev).length === 1 && peers(s.dev)[0].remoteAs === 65002, 'at 65002', JSON.stringify(peers(s.dev)));
  const big = s.run(['neighbor 10.0.0.3 remote-as 4294967296']);
  ok(big[0] === '% Invalid remote AS "4294967296"', 'one past the range is refused', big[0]);
  ok(peers(s.dev).length === 1, 'and creates no peer');
}

console.log('\nA line that stops before its AS is incomplete, not invalid:');
{
  const s = session();
  const out = s.run(['router bgp']);
  ok(out[0] === '% Incomplete command: router bgp <as>', 'router bgp alone names the missing argument', out[0]);
  ok(out.join(' ').indexOf('undefined') === -1, 'and does not quote "undefined"', out.join(' '));
  ok(!s.dev.config.bgp, 'with nothing created');
  s.run(['router bgp 65001']);
  const peer = s.run(['neighbor 10.0.0.2 remote-as']);
  ok(peer[0] === '% Incomplete command: neighbor <ip> remote-as <as>',
    'neighbor <ip> remote-as alone names the missing argument', peer[0]);
  ok(peer.join(' ').indexOf('Invalid remote AS') === -1, 'instead of quoting an empty value', peer.join(' '));
  ok(peers(s.dev).length === 0, 'with no neighbour stored');
}

console.log('\nA word after the value is named, and nothing is applied:');
{
  const s = session();
  const out = s.run(['router bgp 65001 junk']);
  ok(out[0] === '% Unexpected word "junk": router bgp 65001 has no slot for it; nothing was changed',
    'router bgp 65001 junk is refused over the word', out[0]);
  ok(!s.dev.config.bgp, 'and no process is created');
  s.run(['router bgp 65001']);
  const two = s.run(['router bgp 65001 junk more']);
  ok(/^% Unexpected word "junk more"/.test(two[0] || ''), 'every extra word is quoted', two[0]);
  const no = s.run(['no router bgp 65001 junk']);
  ok(no[0] === '% Unexpected word "junk": no router bgp <as> has no slot for it; nothing was changed',
    'no router bgp 65001 junk is refused over the word', no[0]);
  ok(as(s.dev) === 65001, 'and the process is still there', String(as(s.dev)));
  const peer = s.run(['neighbor 10.0.0.2 remote-as 65002 junk']);
  ok(/^% Unexpected word "junk": neighbor 10\.0\.0\.2 remote-as <as> has no slot for it/.test(peer[0] || ''),
    'neighbor ... remote-as 65002 junk is refused over the word', peer[0]);
  ok(peers(s.dev).length === 0, 'and no neighbour is stored');
}

console.log('\nThe whole range still works, and the printed config replays:');
{
  const s = session();
  const top = s.run(['router bgp 4294967295']);
  ok(top[0] === 'BGP enabled, local AS 4294967295', 'the largest AS is accepted', top[0]);
  ok(as(s.dev) === 4294967295, 'and stored as a number', String(as(s.dev)));
  const again = s.run(['router bgp 4294967295']);
  ok(again[0] === 'BGP is already running as 4294967295, so there was nothing to enable',
    'retyping it changes nothing', again[0]);
  const other = s.run(['router bgp 65002']);
  ok(other[0] === 'BGP is already running; AS is 4294967295', 'another AS is still refused as running', other[0]);
  ok(as(s.dev) === 4294967295, 'and the running AS is untouched', String(as(s.dev)));
}

{
  const t = new Topology();
  const dev = t.addDevice(ROUTER, 'r1');
  const cli = new CliSession(dev, t, new Simulator(t));
  for (const c of ['enable', 'configure terminal', 'router bgp 65001', 'neighbor 10.0.0.2 remote-as 65002',
    'neighbor 10.0.0.3 remote-as 65003']) {
    cli.run(c);
  }
  const text = cli.run('show running-config').output.map(String);
  const stanza = text.filter(function (l) { return /^(router bgp| neighbor) /.test(l); });
  ok(stanza.length === 3, 'show running-config prints the process and its two peers', JSON.stringify(stanza));
  const fresh = new Topology();
  const copy = fresh.addDevice(ROUTER, 'r1');
  const replay = new CliSession(copy, fresh, new Simulator(fresh));
  const rejected = [];
  for (const l of ['enable', 'configure terminal'].concat(stanza)) {
    for (const o of ((replay.run(l) || {}).output || [])) if (/^%/.test(String(o))) rejected.push(String(o));
  }
  ok(rejected.length === 0, 'every printed line is accepted back', JSON.stringify(rejected.slice(0, 3)));
  ok(as(copy) === 65001 && peers(copy).length === 2, 'and the replay rebuilds the process and both peers',
    JSON.stringify({ as: as(copy), peers: peers(copy) }));
}

console.log('\n' + (failed ? '\u2717 ' : '\u2713 ') + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
