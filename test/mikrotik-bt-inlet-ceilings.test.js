'use strict';
// Three MikroTik switches whose 802.3bt PoE inlet was billed at the wrong figure - two at the engine's
// 12.95 W guess, one at nothing at all.
//
//   GPERx6 (CSS606)     1 inlet, 150 W of PoE-out stated   ->  0.00 W   (no field at all, and eth1's
//                                                                      poeOut: false blocks the
//                                                                      isPoePd() 12.95 W fill)
//   CRS504-4XQ-IN       1 inlet, no PoE-out, 41 W max      -> 12.95 W   (isPoePd() fill)
//   CRS510-8XS-2XQ-IN   1 inlet, no PoE-out, 45 W max      -> 12.95 W   (isPoePd() fill)
//
// engine/media.js derivePortHardware() fills a silent poeIn from the poe-pd capability at 12.95 W, the
// 802.3af Class 3 allotment. That is a guess, and on these three boxes it is 14-32 W light: an upstream
// 802.3af port could be cabled to a 41 W 100-gigabit switch and report it powered, and the GPERx6 -
// which claims 150 W of output of its own - was booked as a device that asks for nothing.
//
// The rule used here for the inlet figure, in this order:
//   * the vendor's printed maximum consumption, when the box has no PoE-out to pass upstream power
//     through (CRS504 41 W, CRS510 45 W: "The power consumption under maximum load can reach 41 W",
//     "Max power consumption 45 W");
//   * failing that, the PD ceiling of the class the vendor names for the inlet. GPERx6 prints "Max
//     power consumption 160 W" (the DC-terminal case: 150 W of PoE-out plus 3.6 A of DC-out) and no
//     inlet wattage at all, so 51 W is declared: the 802.3bt Type 3 / Class 6 ceiling, which is the
//     class MikroTik names for the same generation of 802.3bt inlet on the CRS510 ("PoE-in input
//     Voltage 43-57 V Passive PoE or 802.3bt Class 6"). Type 4 / Class 8 would be 71.3 W; 51 W is the
//     lower of the two and still four times the 12.95 W the engine would otherwise have filled.
//
// Vendor material, all read 2026-12-08:
//   https://mikrotik.com/product/gperx6
//     "Number of DC inputs 2 (DC jack, PoE-IN)"; "Max power consumption 160 W"; "Max power
//     consumption without attachments 6 W"; "PoE in 802.3 bt"; "PoE in input Voltage 42-57 V";
//     "PoE-out ports Ether2-Ether3"; "Max total out (A) 2.4 A"; "Total output power 150";
//     "Number of 1G Ethernet ports with Reverse PoE (PoE-in) 1"; "... with PoE-out 2"
//   https://manual.mikrotik.com/hardware/gperx6/
//     "1G Ethernet with PoE-IN | One, Ether1 802.3 bt"; "1G Ethernet with PoE-OUT | Passive PoE up to
//     57V (Ether2- Ether3)"; "Number of DC-out ports | 3, DC1-DC3 Max total out 3.6 A"
//   https://cdn.mikrotik.com/web-assets/product_files/CSS606-1G-2Gi-3SOUTGPERx6_251006.pdf
//     "3 Gigabit Ethernet ports with PoE-in (#1) and PoE-out (#2 & #3)"; the same powering rows
//   https://mikrotik.com/product/crs504_4xq_in
//     "Number of DC inputs 3 (DC jack, PoE-IN, 2-pin terminal)"; "Max power consumption 41 W";
//     "Max power consumption without attachments 25 W"; "PoE in 802.3 bt"; "PoE in input Voltage
//     43-57 V"; "10/100 Ethernet ports 1"; "Number of 100G QSFP28 ports 4"
//   https://manual.mikrotik.com/hardware/crs504-4xq-in/
//     "DC jack input Voltage 36-57 V DC. 2-pin terminal input Voltage 36-57 V DC. PoE in input
//     43-57 V DC. The power consumption under maximum load can reach 41 W."
//   https://mikrotik.com/product/crs510_8xs_2xq_in
//     "Max power consumption 45 W"; "Max power consumption without attachments 27 W";
//     "PoE in 802.3 bt"; "PoE in input Voltage 42.5-57 V"; "10/100 Ethernet ports 1"
//   https://manual.mikrotik.com/hardware/crs510-8xs-2xq-in/
//     "PoE-in input Voltage 43-57 V Passive PoE or 802.3bt Class 6"; "Max power consumption 45 W";
//     "Max power consumption without attachments 27 W"
//   https://en.wikipedia.org/wiki/Power_over_Ethernet#Standards_development
//     "Later Type 3 and Type 4 were introduced in IEEE 802.3bt-2018, respectively allowing up to 51 W
//     and up to 71.3 W delivered power" - the PD ceilings the 51 W figure is read off.
const path = require('path');
const { Topology, Simulator, CliSession } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }

// The upstream PSEs: an 802.3bt one whose eight ports are 90 W, and a 30 W (802.3at Class 4) one.
const BT_SW = 'M4250-10G2XF-PoE++ (GSM4212UX)';
const AT_SW = 'Instant On 1830 24G 12p Class4 PoE 2SFP 195W (JL813A)';

function shown(t, id, sim, cmd) {
  return (new CliSession(t.devices.get(id), t, sim).run(cmd).output || []).map(String);
}
function rowFor(lines, name) {
  return lines.filter(function (l) { return l.indexOf(name + ' ') === 0; })[0] || '';
}

const ROWS = [
  {
    file: 'gperx6.json', model: 'GPERx6', watts: 51,
    printed: '160 W', pse: 2,
    vendorNote: /mikrotik\.com\/product\/gperx6/,
    why: 'the 802.3bt Class 6 inlet ceiling, because the vendor prints no inlet wattage and 160 W is the DC-terminal row'
  },
  {
    file: 'crs504-4xq-in.json', model: 'CRS504-4XQ-IN', watts: 41,
    printed: '41 W', pse: 0,
    vendorNote: /mikrotik\.com\/product\/crs504_4xq_in/,
    why: 'the printed maximum consumption under maximum load'
  },
  {
    file: 'crs510-8xs-2xq-in.json', model: 'CRS510-8XS-2XQ-IN', watts: 45,
    printed: '45 W', pse: 0,
    vendorNote: /mikrotik\.com\/product\/crs510_8xs_2xq_in/,
    why: 'the printed maximum consumption, inside the Class 6 allotment the manual names'
  }
];

ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.model + ': one inlet at ' + row.watts + ' W (' + row.why + ')');

  const sp = spec(row.model);
  ok(!!sp, row.model + ' is in the catalogue (' + row.file + ')');
  if (!sp) { return; }

  const copper = sp.interfaces.filter(function (i) { return (i.connector || 'rj45') === 'rj45'; });
  const inlet = copper[0];
  ok(!!inlet && inlet.poeIn === row.watts,
    'its copper socket declares poeIn ' + row.watts + ' (' + (inlet && inlet.poeIn) + ')');
  ok(!!inlet && typeof inlet.poeIn === 'number',
    'as a number, not true - the allocator bills the figure, and true is 1 W');

  const cages = sp.interfaces.filter(function (i) {
    return ['sfp', 'sfp+', 'sfp28', 'qsfp28'].indexOf(i.connector) !== -1;
  });
  ok(cages.length > 0, 'the fibre side is modelled (' + cages.length + ' cages)');
  ok(cages.every(function (i) { return i.poeIn === undefined && i.poeOut === undefined; }),
    'and no cage carries a PoE field - no watts travel down a strand of glass');

  // Every other copper socket is a claim, not a silence for isPoePd() to fill.
  const others = sp.interfaces.filter(function (i) {
    return (i.connector || 'rj45') === 'rj45' && i.name !== inlet.name;
  });
  ok(others.length === row.pse,
    row.pse + ' other copper socket(s) - the PoE-out pair, on the GPERx6 (' + others.length + ')');
  ok(others.every(function (i) { return i.poeIn === false; }),
    'each declares poeIn: false - a claim, not the silence the guess refills',
    others.filter(function (i) { return i.poeIn !== false; })
      .map(function (i) { return i.name + '=' + JSON.stringify(i.poeIn); }).join(','));

  ok(sp.capabilities.indexOf('poe-pd') !== -1, 'the box still claims poe-pd - it is a powered device');
  ok(/^https:\/\/mikrotik\.com\/product\//.test(String(sp.sourceUrl)),
    'the row names its product page (' + sp.sourceUrl + ')');
  ok(row.vendorNote.test(String(sp.notes)), 'the notes cite the page the figure was read off');
  ok(String(sp.notes).indexOf(row.printed) !== -1,
    'the notes quote the printed "' + row.printed + '" row they reason from');
  ok(String(sp.notes).indexOf(String(row.watts) + ' W') !== -1,
    'and the ' + row.watts + ' W they declare');

  const dev = new Topology().addDevice(sp, 'pd');
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; });
  const copperHw = hw.filter(function (h) { return h && ['rj45', 'combo'].indexOf(h.cage) !== -1; });
  const drawing = copperHw.filter(function (h) { return typeof h.poeIn === 'number' && h.poeIn > 0; });
  ok(drawing.length === 1, 'the engine derives exactly one socket that draws (' + drawing.length + ')');
  ok(drawing.length === 1 && drawing[0].poeIn === row.watts,
    'at ' + row.watts + ' W (' + (drawing[0] && drawing[0].poeIn) + ')');
  ok(copperHw.every(function (h) { return h.poeIn !== 12.95; }),
    'and no socket on the box is left at the 12.95 W Class 3 guess any more');

  // On a 90 W 802.3bt port the box is powered at its own figure, and `show power inline` says so.
  {
    const t = new Topology();
    const sw = t.addDevice(spec(BT_SW), 'sw');
    const far = t.addDevice(sp, 'pd');
    t.connect(far.id, inlet.name, sw.id, 'port1');
    const sim = new Simulator(t);
    sim.computePoe();
    const entry = (sim.poe || []).filter(function (e) { return e.dev === 'sw'; })[0];
    const powered = entry ? entry.ports.filter(function (p) { return p.iface === 'port1'; })[0] : null;
    ok(!!powered && powered.powered === true, 'cabled to a 90 W PoE++ port, it powers');
    ok(!!powered && powered.draw === row.watts,
      'the allocation is the ' + row.watts + ' W it asked for (' + (powered && powered.draw) + ')');
    ok(!!entry && entry.used === row.watts,
      'the PSE reports ' + row.watts + ' W used (' + (entry && entry.used) + ')');
    const lines = shown(t, sw.id, sim, 'show power inline');
    ok(lines[0] === 'Available:720.0(w) Used:' + row.watts.toFixed(1) + '(w) Remaining:' + (720 - row.watts).toFixed(1) + '(w)',
      'the summary adds up: ' + lines[0]);
    const rowLine = rowFor(lines, 'port1');
    const m = rowLine.match(/^port1\s+auto\s+on\s+([0-9.]+)\s+/);
    ok(!!m && m[1] === row.watts.toFixed(1), 'and the port row prints the figure in watts', rowLine);
  }

  // On a 30 W Class 4 port the ask does not fit: the port caps the allocation and keeps the ask beside it.
  {
    const t = new Topology();
    const sw = t.addDevice(spec(AT_SW), 'sw');
    const far = t.addDevice(sp, 'pd');
    t.connect(far.id, inlet.name, sw.id, '1');
    const sim = new Simulator(t);
    sim.computePoe();
    const entry = (sim.poe || []).filter(function (e) { return e.dev === 'sw'; })[0];
    const powered = entry ? entry.ports.filter(function (p) { return p.iface === '1'; })[0] : null;
    ok(!!powered && powered.powered === true,
      'on a 30 W 802.3at port it is still powered - a Class 4 port does not refuse a bigger PD');
    ok(!!powered && powered.draw === 30,
      'but the allocation is the port own 30 W (' + (powered && powered.draw) + ')');
    ok(!!powered && powered.requested === row.watts,
      'and the entry keeps the ' + row.watts + ' W ask beside it (' + (powered && powered.requested) + ')');
    const lines = shown(t, sw.id, sim, 'show power inline');
    ok(/^1\s+auto\s+on\s+30\.0\s+/.test(rowFor(lines, '1')),
      'the console row shows 30.0', rowFor(lines, '1'));
  }
});

console.log('');
console.log('== The GPERx6 150 W of PoE-out is the vendor number, and its inlet is smaller');
{
  const sp = spec('GPERx6');
  ok(!!sp.poe && sp.poe.budgetW === 150,
    'the budget is the printed "Total output power 150" (' + (sp.poe && sp.poe.budgetW) + ')');
  ok(/^https:\/\/mikrotik\.com\/product\/gperx6/.test(String(sp.poe && sp.poe.sourceUrl)),
    'and it cites the page (' + (sp.poe && sp.poe.sourceUrl) + ')');
  const inlet = sp.interfaces.filter(function (i) { return i.name === 'eth1'; })[0];
  ok(!!inlet && inlet.poeIn === 51 && inlet.poeOut === false,
    'Ether1 is the inlet and not a source (poeIn 51, poeOut false)');
  const outlets = sp.interfaces.filter(function (i) { return i.poeOut === true; });
  ok(outlets.length === 2 && outlets.every(function (i) { return i.poeIn === false; }),
    'Ether2-Ether3 are the two passive sources, and neither accepts power');
  ok(sp.poe.budgetW > inlet.poeIn,
    'the 150 W outlet ceiling is larger than the 51 W any 802.3bt inlet carries - the DC terminal funds the difference');

  // The box sources 150 W and draws 51 W in the same lab: neither figure is the other.
  const t = new Topology();
  const far = t.addDevice(sp, 'gtw');
  const ap = t.addDevice(spec('TAP100'), 'ap1');
  t.connect(ap.id, 'eth0', far.id, 'eth2');
  const sim = new Simulator(t);
  sim.computePoe();
  const entry = (sim.poe || []).filter(function (e) { return e.dev === 'gtw'; })[0];
  ok(!!entry && entry.budget === 150,
    'the gateway still carries its 150 W budget (' + (entry && entry.budget) + ')');
  ok(!!entry && entry.used > 0,
    'and it supplies the 2 W access point on Ether2 (' + (entry && entry.used) + ')');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
