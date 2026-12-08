'use strict';
// The column a `show ip route` row starts its destination in.
//
// Every row of the table opens with a code and then a run of spaces before the prefix. That run is a padded
// field, not a separator, and it is the same width whatever the code is - so the destination starts in one
// column for `C`, `L`, `S`, `S*`, `O` and `B` alike. This console padded the code to four characters
// (`C` + three spaces, `S*` + two), which is one column left of every IOS 12.4 capture and two left of the
// IOS-XE build whose nine-line legend and `L` rows this table already prints:
//
//   S*    0.0.0.0/0 [1/0] via 10.50.15.1                          <- destination at column 6
//   B     192.168.4.0/24 [200/0] via 192.168.51.1, 01:01:10
//   C        10.50.15.0/25 is directly connected, FastEthernet0/0 <- under a group header: column 9
//         10.0.0.0/8 is variably subnetted, 2 subnets, 2 masks
//       Genie parser, IOS-XE ShowIpRoute goldens (live captures, 13 files)
//       https://github.com/CiscoTestAutomation/genieparser/tree/master/src/genie/libs/parser/iosxe/tests/ShowIpRoute/cli/equal
//
//   S       1.1.1.1 [1/0] via 212.0.0.1                          <- 12.4: grouped row at column 8
//   C    194.0.0.0/16 is directly connected, FastEthernet0/0.100 <- and ungrouped at 5
//       ntc-templates, cisco_ios_show_ip_route.raw (IOS 12.4)
//       https://github.com/networktocode/ntc-templates/blob/master/tests/cisco_ios/show_ip_route/cisco_ios_show_ip_route.raw
//
// Both trains agree the field is a fixed width per build, wide enough for the widest code (four characters)
// plus a space, and that a row under a classful
// group header sits three columns further right. This console prints no group headers, so every row here takes
// the ungrouped column - six, the XE column, which matches the rest of the table (the XE legend, the `L` rows).
// research/show-ip-route-code-field-width.md has the counts and the two columns.
//
// What the test has to be able to tell apart: a table padded per row (`C` + 3, `S*` + 2) that happens to line
// up for one-letter codes, a table padded to a width the longest *printed* code forces, and this one. So it
// measures the destination's index on every row rather than comparing whole rows.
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
const ROUTER = catalog.filter(function (s) { return /ASR 1001-X/.test(s.model); })[0];

// The column the destination starts in: the index of the row's first digit, which is the first character of
// every destination this table can print (`10.1.2.0/24`, `0.0.0.0/0`).
function destColumn(line) { return line.search(/[0-9]/); }
function rows(lines) {
  return lines.filter(function (l) { return /^[A-Z][A-Z* ]{0,3} {2,}\S/.test(l); });
}
function show(dev, cmd) {
  return ((new CliSession(dev, null, null).run(cmd || 'show ip route').output) || []).map(String);
}

console.log('');
console.log('The destination starts in column 6 on every row shape');
{
  const dev = new Device('r1', ROUTER);
  const ports = [...dev.interfaces.values()].filter(function (i) { return i.type === 'ethernet'; });
  ports[0].ip = '10.1.2.3'; ports[0].mask = '255.255.255.0'; ports[0].enabled = true;
  ports[1].ip = '172.16.9.1'; ports[1].mask = '255.255.255.252'; ports[1].enabled = true;
  dev.config.routes.push({ dest: '0.0.0.0', mask: '0.0.0.0', gw: '10.1.2.254', iface: ports[0].name,
    type: 'static', distance: 1, metric: 0 });
  dev.config.routes.push({ dest: '192.168.50.0', mask: '255.255.255.0', gw: '172.16.9.2', iface: ports[1].name,
    type: 'static', distance: 1, metric: 0 });
  const table = rows(show(dev));
  ok(table.length >= 6, 'the table printed the shapes this test needs', String(table.length));
  const bad = table.filter(function (l) { return destColumn(l) !== 6; });
  ok(bad.length === 0, 'no row starts its destination in another column', bad.join(' | '));
  const pick = function (needle) {
    return table.filter(function (l) { return l.indexOf(needle) !== -1; })[0] || '';
  };
  const c = pick('10.1.2.0/24'), l = pick('10.1.2.3/32');
  const s = pick('192.168.50.0/24'), d = pick('0.0.0.0/0');
  ok(c.slice(0, 6) === 'C     ', 'the one-letter code is padded to six, not four',
    JSON.stringify(c.slice(0, 9)));
  ok(l.slice(0, 6) === 'L     ', 'the local-route row the same', JSON.stringify(l.slice(0, 9)));
  ok(s.slice(0, 6) === 'S     ', 'the static row the same', JSON.stringify(s.slice(0, 9)));
  ok(d.slice(0, 6) === 'S*    ', 'the candidate-default code is two characters and still lands in 6',
    JSON.stringify(d.slice(0, 9)));
  ok(d.slice(0, 4) !== 'S* 0', 'the default is not padded as a one-letter code any more',
    JSON.stringify(d.slice(0, 9)));
}

console.log('');
console.log('The field is a pad, not a tab');
{
  const dev = new Device('r1', ROUTER);
  const port = [...dev.interfaces.values()].filter(function (i) { return i.type === 'ethernet'; })[0];
  port.ip = '10.1.2.3'; port.mask = '255.255.255.255'; port.enabled = true;
  const lines = show(dev);
  ok(lines.every(function (l) { return l.indexOf('\t') === -1; }), 'no row contains a tab');
  const c = lines.filter(function (l) { return l.indexOf('10.1.2.3/32') !== -1; })[0] || '';
  ok(c.slice(0, 6) === 'C     ', 'a /32 address is one C row with the same field', c);
}

console.log('');
console.log('The legend above the table did not move with the field');
{
  const dev = new Device('r1', ROUTER);
  const lines = show(dev);
  const legend = lines.filter(function (l) { return /^Codes: L - local/.test(l); });
  ok(legend.length === 1, 'the nine-line legend still opens the answer', String(legend.length));
  const cont = lines.filter(function (l) { return /^\s+D - EIGRP/.test(l); })[0] || '';
  ok(cont.search(/D - EIGRP/) === 7, 'its continuations still start at column 7, under the `L`',
    String(cont.search(/D - EIGRP/)));
  const blank = lines.filter(function (l) { return /^Gateway of last resort/.test(l); })[0] || '';
  ok(blank !== '', 'and the gateway line is still the last thing before the rows', blank);
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
