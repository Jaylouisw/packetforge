'use strict';
// The CRS310 pair: one board, two cases, both PoE-in, both silent about what they draw.
//
//   CRS310-1G-5S-4S+IN   1 inlet, no PoE-out, "up to 20 W" under max load   -> 12.95 W
//   CRS310-1G-5S-4S+OUT  1 inlet, no PoE-out, "Max power consumption 17 W"  -> 12.95 W
//
// engine/media.js derivePortHardware() fills a silent poeIn from the poe-pd capability at 12.95 W, the
// 802.3af Class 3 allotment. Both boxes say 802.3af/at and print a ceiling above 12.95 W, so the guess is
// not just light - it is the wrong class: a 15.4 W 802.3af PSE port could be cabled to either and report it
// powered, when the vendor needs Type 2 to carry the figure it prints.
//
// The rule, the same one #1990 applied: the vendor's printed maximum consumption, because neither box has
// PoE-out to pass upstream power through. Nothing else draws on the inlet.
//
// Vendor material, all read 2026-12-08:
//   https://manual.mikrotik.com/hardware/crs310-1g-5s-4s-plus-in/
//     "The management port accepts 802.3af/at and passive PoE power input (18-57 V DC). The power
//     consumption of this device under maximum load is up to 20 W."
//   https://cdn.mikrotik.com/web-assets/product_files/CRS310-1G-5S-4SIN_220314.pdf
//     "Number of DC inputs 2 (PoE-in, DC jack)"; "PoE-in input Voltage 18-57 V"; "Max power consumption
//     without attachments 8 W"; "Max power consumption 20 W"
//   https://mikrotik.com/product/crs310_1g_5s_4s_in
//     "Number of 1G Ethernet ports 1"; five 1G SFP; "Number of 10G SFP+ ports 4"
//   https://mikrotik.com/product/netfiber_9
//     "Number of DC inputs 2 (DC jack, PoE-IN)"; "Max power consumption 17 W"; "Max power consumption
//     without attachments 10 W"; "PoE in 802.3af/at"; "PoE in input Voltage 18-57 V"
//   https://manual.mikrotik.com/hardware/netfiber-9/
//     "PoE in 802.3af/at 18 - 57 V DC. The power consumption under maximum load can reach 10 W, with
//     attachments 16.3 W."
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

// An 802.3af PSE (8 x 15.4 W on a 46 W supply), a 30 W Class 4 PSE, and a 90 W PoE++ PSE.
const AF_SW = 'GS110TP';
const AT_SW = 'Instant On 1830 24G 12p Class4 PoE 2SFP 195W (JL813A)';
const BT_SW = 'M4250-10G2XF-PoE++ (GSM4212UX)';

function shown(t, id, sim, cmd) {
  return (new CliSession(t.devices.get(id), t, sim).run(cmd).output || []).map(String);
}
function portEntry(sim, dev, iface) {
  const entry = (sim.poe || []).filter(function (e) { return e.dev === dev; })[0];
  return entry
    ? { entry: entry, port: entry.ports.filter(function (p) { return p.iface === iface; })[0] }
    : { entry: null, port: null };
}

const ROWS = [
  {
    file: 'crs310-1g-5s-4s-in.json',
    model: 'CRS310-1G-5S-4S+IN',
    watts: 20,
    printed: 'up to 20 W',
    manual: /manual\.mikrotik\.com\/hardware\/crs310-1g-5s-4s-plus-in/,
    why: 'the printed maximum consumption under maximum load'
  },
  {
    file: 'crs310-1g-5s-4s-out.json',
    model: 'CRS310-1G-5S-4S+OUT',
    watts: 17,
    printed: 'Max power consumption 17 W',
    manual: /manual\.mikrotik\.com\/hardware\/netfiber-9/,
    why: 'the higher of the two printed ceilings (product page 17 W, manual 16.3 W with attachments)'
  }
];

ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.model + ': one inlet at ' + row.watts + ' W (' + row.why + ')');

  const sp = spec(row.model);
  ok(!!sp, row.model + ' is in the catalogue (' + row.file + ')');
  if (!sp) { return; }

  const inlet = sp.interfaces.filter(function (i) { return i.name === 'eth1'; })[0];
  ok(!!inlet && inlet.poeIn === row.watts,
    'eth1 declares poeIn ' + row.watts + ' (' + (inlet && inlet.poeIn) + ')');
  ok(!!inlet && typeof inlet.poeIn === 'number',
    'as a number, not true - the allocator bills the figure, and true is 1 W');

  const cages = sp.interfaces.filter(function (i) {
    return ['sfp', 'sfp+', 'sfp28', 'qsfp28'].indexOf(i.connector) !== -1;
  });
  ok(cages.length === 9, 'the nine cages are modelled - 5x SFP 1G, 4x SFP+ 10G (' + cages.length + ')');
  ok(cages.every(function (i) { return i.poeIn === undefined && i.poeOut === undefined; }),
    'and no cage carries a PoE field - no watts travel down a strand of glass');

  // The trap this pair hides: "OUT" in CRS310-1G-5S-4S+OUT is the outdoor case, not PoE-out. Neither box
  // sources anything, so neither may grow a budget block.
  ok(!sp.poe, 'the box sources no power, so it has no poe budget block');
  ok(!inlet || !inlet.poeOut, 'and eth1 is not a source (' + JSON.stringify(inlet && inlet.poeOut) + ')');
  ok((sp.capabilities || []).indexOf('poe-pd') !== -1, 'the box still claims poe-pd - it is a powered device');

  const flat = String(sp.notes).split(String.fromCharCode(10)).join(' ');
  ok(flat.indexOf(row.printed) !== -1,
    'the notes quote the printed row they reason from');
  ok(row.manual.test(String(sp.notes)), 'the notes cite the manual the figure was read off');
  ok(Array.isArray(sp.sources) && sp.sources.some(function (u) { return row.manual.test(u); }),
    'and the source list carries that URL');

  const dev = new Topology().addDevice(sp, 'pd');
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; });
  const copperHw = hw.filter(function (h) { return h && ['rj45', 'combo'].indexOf(h.cage) !== -1; });
  const drawing = copperHw.filter(function (h) { return typeof h.poeIn === 'number' && h.poeIn > 0; });
  ok(drawing.length === 1, 'the engine derives exactly one socket that draws (' + drawing.length + ')');
  ok(drawing.length === 1 && drawing[0].poeIn === row.watts,
    'at ' + row.watts + ' W (' + (drawing[0] && drawing[0].poeIn) + ')');
  ok(copperHw.every(function (h) { return h.poeIn !== 12.95; }),
    'and no socket on the box is left at the 12.95 W Class 3 guess any more');

  // On 802.3af the box cannot be carried: the port's 15.4 W is the allocation, the ask stays beside it.
  // Before the fix the box asked 12.95 W and a 15.4 W port looked like a fit.
  {
    const t = new Topology();
    const sw = t.addDevice(spec(AF_SW), 'sw');
    const far = t.addDevice(sp, 'pd');
    t.connect(far.id, 'eth1', sw.id, 'port1');
    const sim = new Simulator(t);
    sim.computePoe();
    const p = portEntry(sim, 'sw', 'port1');
    ok(!!p.port && p.port.powered === true,
      'on an 802.3af port it still comes up (the engine caps, it does not refuse)');
    ok(!!p.port && p.port.draw === 15.4,
      'but the allocation is the port own 15.4 W (' + (p.port && p.port.draw) + ')');
    ok(!!p.port && p.port.requested === row.watts,
      'and the shortfall is on the record: it asks ' + row.watts + ' W (' + (p.port && p.port.requested) + ')');
    ok(!!p.port && p.port.requested > p.port.draw,
      'af is ' + (row.watts - 15.4).toFixed(1) + ' W short of the printed ceiling - the class is 802.3at, not af');
    ok(!!p.entry && p.entry.used === 15.4,
      'the PSE books 15.4 W, not the 12.95 W guess (' + (p.entry && p.entry.used) + ')');
  }

  // On 802.3at Class 4 (30 W) the ask fits and is billed whole.
  {
    const t = new Topology();
    const sw = t.addDevice(spec(AT_SW), 'sw');
    const far = t.addDevice(sp, 'pd');
    t.connect(far.id, 'eth1', sw.id, '1');
    const sim = new Simulator(t);
    sim.computePoe();
    const p = portEntry(sim, 'sw', '1');
    ok(!!p.port && p.port.powered === true, 'on a 30 W 802.3at port it powers');
    ok(!!p.port && p.port.draw === row.watts,
      'at the ' + row.watts + ' W it asks for (' + (p.port && p.port.draw) + ')');
    const lines = shown(t, sw.id, sim, 'show power inline');
    const rowLine = lines.filter(function (l) { return l.indexOf('1 ') === 0; })[0] || '';
    const cells = rowLine.trim().split(' ').filter(Boolean);
    ok(cells[0] === '1' && cells[1] === 'auto' && cells[2] === 'on' && Number(cells[3]) === row.watts,
      'and the console row prints ' + row.watts.toFixed(1), rowLine);
  }

  // On a 90 W PoE++ port it is powered at its own figure and the summary adds up.
  {
    const t = new Topology();
    const sw = t.addDevice(spec(BT_SW), 'sw');
    const far = t.addDevice(sp, 'pd');
    t.connect(far.id, 'eth1', sw.id, 'port1');
    const sim = new Simulator(t);
    sim.computePoe();
    const p = portEntry(sim, 'sw', 'port1');
    ok(!!p.port && p.port.draw === row.watts,
      'cabled to a 90 W PoE++ port the draw is the ' + row.watts + ' W it asked for (' + (p.port && p.port.draw) + ')');
    ok(!!p.entry && p.entry.used === row.watts,
      'the PSE reports ' + row.watts + ' W used (' + (p.entry && p.entry.used) + ')');
  }
});

console.log('');
console.log('== The pair is one board, and only the case and the ceiling differ');
{
  const a = spec('CRS310-1G-5S-4S+IN'), b = spec('CRS310-1G-5S-4S+OUT');
  ok(!!a && !!b, 'both members are modelled');
  const shape = function (s) { return s.interfaces.map(function (i) { return i.name + '/' + i.speed; }).join(','); };
  ok(shape(a) === shape(b), 'same ten ports on both (' + shape(a) + ')');
  ok(a.interfaces[0].poeIn !== b.interfaces[0].poeIn,
    'the ceilings differ - 20 W indoors, 17 W outdoors - so neither was filled by family');
  ok(String(b.label).toLowerCase() === 'netfiber 9', 'the outdoor member keeps its product name (' + b.label + ')');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
