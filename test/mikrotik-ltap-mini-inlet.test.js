'use strict';
// The LtAP mini family: one RB912R-2nD board, five SKUs, one silent 100M inlet on each.
//
//   RB912R-2nD-LTm              no modem, miniPCI-e slot open   "Max power consumption 9 W"  -> 12.95 W
//   RB912R-2nD-LTm&R11e-LTE     international LTE kit                      9 W                -> 12.95 W
//   RB912R-2nD-LTm&R11e-4G      4G kit                                     9 W                -> 12.95 W
//   RB912R-2nD-LTm&R11e-LTE-US  US kit, page now "Discontinued"            9 W                -> 12.95 W
//   RB912R-2nD-LTm&EC200A-EU    2024 refresh              page 8 W / manual 9 W               -> 12.95 W
//
// derivePortHardware() (engine/media.js) fills a silent poeIn from the poe-pd capability at 12.95 W, the
// 802.3af Class 3 allotment. This family is the first in the series where the guess is HIGH: 9 W printed
// against 12.95 W filled, so four units booked 51.8 W where they now book 36 W. The CRS310 pair before it
// was low. Both are wrong; only the printed row is right.
//
// Vendor material, all read 2026-12-08:
//   https://mikrotik.com/product/ltap_mini
//     "Max power consumption 9 W"; "Max power consumption without attachments 4 W"; "PoE in 802.3af/at";
//     "PoE in input Voltage 12-57 V"; "Number of DC inputs 3 (DC jack, PoE-IN, MicroUSB)"
//   https://mikrotik.com/product/ltap_mini_lte_kit      "Max power consumption 9 W"
//   https://mikrotik.com/product/ltap_mini_4g_kit       "Max power consumption 9 W"
//   https://mikrotik.com/product/ltap_mini_lte_kit_us   "Max power consumption 9 W" (Discontinued banner)
//   https://mikrotik.com/product/ltap_mini_lte_kit_2024 "Max power consumption 8 W"
//   https://manual.mikrotik.com/hardware/ltap-mini-kit-series/
//     "Ethernet port accepts passive and 802.3af/at Power over Ethernet 8-57 V DC ... The power consumption
//     under maximum load with attachments can reach 9 W."
//   https://cdn.mikrotik.com/web-assets/product_files/ltap_mini_lte_220130.pdf
//     "Max Power consumption 9 W | 4 W" across the modem-kit and bare columns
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
function shown(t, id, sim, cmd) {
  return (new CliSession(t.devices.get(id), t, sim).run(cmd).output || []).map(String);
}
function portEntry(sim, dev, iface) {
  const entry = (sim.poe || []).filter(function (e) { return e.dev === dev; })[0];
  return entry
    ? { entry: entry, port: entry.ports.filter(function (p) { return p.iface === iface; })[0] }
    : { entry: null, port: null };
}

const AF_SW = 'GS110TP';
const AT_SW = 'Instant On 1830 24G 12p Class4 PoE 2SFP 195W (JL813A)';
const BIG_SW = 'EDS-4012-8P-4GS-LVA-T';
const MANUAL = /manual\.mikrotik\.com\/hardware\/ltap-mini-kit-series/;

const ROWS = [
  {
    file: 'rb912r-2nd-ltm.json',
    model: 'RB912R-2nD-LTm',
    printed: 'Max power consumption 9 W',
    page: /mikrotik\.com\/product\/ltap_mini$/,
    why: 'the printed ceiling, not the 4 W without-attachments row - the open slot is the point of this SKU'
  },
  {
    file: 'rb912r-2nd-ltm-r11e-lte.json',
    model: 'RB912R-2nD-LTm&R11e-LTE',
    printed: 'Max power consumption 9 W',
    page: /mikrotik\.com\/product\/ltap_mini_lte_kit$/,
    why: 'modem factory-fitted, so 9 W is the whole box and there is no row to discount it by'
  },
  {
    file: 'rb912r-2nd-ltm-r11e-4g.json',
    model: 'RB912R-2nD-LTm&R11e-4G',
    printed: 'Max power consumption 9 W',
    page: /mikrotik\.com\/product\/ltap_mini_4g_kit$/,
    why: 'the same three printed rows on the 4G kit page'
  },
  {
    file: 'rb912r-2nd-ltm-r11e-lte-us.json',
    model: 'RB912R-2nD-LTm&R11e-LTE-US',
    printed: 'Max power consumption 9 W',
    page: /mikrotik\.com\/product\/ltap_mini_lte_kit_us$/,
    why: 'discontinued, but the specification table is still served and still prints 9 W'
  },
  {
    file: 'rb912r-2nd-ltm-ec200a-eu.json',
    model: 'RB912R-2nD-LTm&EC200A-EU',
    printed: 'Max power consumption 8 W',
    page: /mikrotik\.com\/product\/ltap_mini_lte_kit_2024$/,
    why: 'page prints 8 W, manual 9 W; the higher printed ceiling wins'
  }
];

ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.model + ': one inlet at 9 W (' + row.why + ')');

  const sp = spec(row.model);
  ok(!!sp, row.model + ' is in the catalogue (' + row.file + ')');
  if (!sp) { return; }

  const inlet = sp.interfaces.filter(function (i) { return i.name === 'eth1'; })[0];
  ok(!!inlet && inlet.poeIn === 9, 'eth1 declares poeIn 9 (' + (inlet && inlet.poeIn) + ')');
  ok(!!inlet && typeof inlet.poeIn === 'number',
    'as a number, not true - the allocator bills the figure, and true is 1 W');
  ok(!!inlet && inlet.speed === '100M', 'on the 100M copper port (' + (inlet && inlet.speed) + ')');

  ok(!sp.poe, 'the box sources no power, so it has no poe budget block');
  ok(!inlet || !inlet.poeOut, 'and eth1 is not a source (' + JSON.stringify(inlet && inlet.poeOut) + ')');
  ok((sp.capabilities || []).indexOf('poe-pd') !== -1, 'the box still claims poe-pd - it is a powered device');
  ok((sp.capabilities || []).indexOf('802.3af') !== -1 && (sp.capabilities || []).indexOf('802.3at') !== -1,
    'and still claims af/at, which is what every page prints');

  const flat = String(sp.notes).split(String.fromCharCode(10)).join(' ');
  ok(flat.indexOf(row.printed) !== -1, 'the notes quote the printed row they reason from');
  ok(flat.indexOf('12.95') !== -1, 'and name the class figure that stood there before');
  ok(flat.indexOf('12-57 V') !== -1, 'and the inlet voltage row, so nobody re-derives it');
  ok(MANUAL.test(flat), 'the notes cite the manual the family figure was read off');
  ok(Array.isArray(sp.sources) && sp.sources.some(function (u) { return MANUAL.test(u); }),
    'and the source list carries that URL');
  ok(Array.isArray(sp.sources) && sp.sources.some(function (u) { return row.page.test(u); }),
    'beside the product page the rows were read off');

  const dev = new Topology().addDevice(sp, 'pd');
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; });
  const drawing = hw.filter(function (h) { return h && typeof h.poeIn === 'number' && h.poeIn > 0; });
  ok(drawing.length === 1, 'the engine derives exactly one socket that draws (' + drawing.length + ')');
  ok(drawing.length === 1 && drawing[0].poeIn === 9,
    'at 9 W (' + (drawing[0] && drawing[0].poeIn) + ')');
  ok(hw.every(function (h) { return !h || h.poeIn !== 12.95; }),
    'and no socket on the box is left at the 12.95 W Class 3 guess');

  // Where the CRS310 pair was capped by an af port, this figure fits inside one: the ask is 9 W out of a
  // 15.4 W allotment, so the allocation is whole and no shortfall is recorded against the box.
  {
    const t = new Topology();
    const sw = t.addDevice(spec(AF_SW), 'sw');
    const far = t.addDevice(sp, 'pd');
    t.connect(far.id, 'eth1', sw.id, 'port1');
    const sim = new Simulator(t);
    sim.computePoe();
    const p = portEntry(sim, 'sw', 'port1');
    ok(!!p.port && p.port.powered === true, 'on an 802.3af port it powers');
    ok(!!p.port && p.port.draw === 9,
      'at its own 9 W, uncapped by the 15.4 W allotment (' + (p.port && p.port.draw) + ')');
    ok(!!p.port && p.port.requested === undefined, 'so no shortfall is recorded against it');
    ok(!!p.entry && p.entry.used === 9, 'the PSE books 9 W, not the 12.95 W guess (' + (p.entry && p.entry.used) + ')');
  }

  // On a 30 W Class 4 port the figure is the same and the console prints it.
  {
    const t = new Topology();
    const sw = t.addDevice(spec(AT_SW), 'sw');
    const far = t.addDevice(sp, 'pd');
    t.connect(far.id, 'eth1', sw.id, '1');
    const sim = new Simulator(t);
    sim.computePoe();
    const p = portEntry(sim, 'sw', '1');
    ok(!!p.port && p.port.powered === true, 'on a 30 W 802.3at port it powers');
    ok(!!p.port && p.port.draw === 9, 'at the 9 W it asks for (' + (p.port && p.port.draw) + ')');
    const lines = shown(t, sw.id, sim, 'show power inline');
    const rowLine = lines.filter(function (l) { return l.indexOf('1 ') === 0; })[0] || '';
    const cells = rowLine.trim().split(' ').filter(Boolean);
    ok(cells[0] === '1' && cells[1] === 'auto' && cells[2] === 'on' && Number(cells[3]) === 9,
      'and the console row prints 9.0 where the last row printed 12.95', rowLine);
  }
});

console.log('');
console.log('== The family is one board, and the bookings add up at 9 W');
{
  const specs = ROWS.map(function (r) { return spec(r.model); });
  ok(specs.every(Boolean), 'all five members are modelled');
  // Only the copper census is shared: the LTE SKUs add lte1, the bare board does not, and that is the
  // difference the model names describe, not a port the inlet lives on.
  const shape = function (s) {
    return s.interfaces.filter(function (i) { return i.type === 'ethernet'; })
      .map(function (i) { return i.name + '/' + i.speed + '/' + i.poeIn; }).join(',');
  };
  ok(specs.every(function (s) { return shape(s) === shape(specs[0]); }),
    'the same one copper port, at the same figure, on all five (' + shape(specs[0]) + ')');
  ok(specs.every(function (s) { return s.interfaces[0].poeIn === 9; }),
    'and the same 9 W inlet on every one - this family was safe to settle as a family');

  // The two rows this family must not lose: the 2024 page own 8 W, and the bare board 4 W.
  ok(String(spec('RB912R-2nD-LTm&EC200A-EU').notes).indexOf('8 W') !== -1,
    'the 2024 refresh keeps the 8 W page row in its notes, so the tie-break stays auditable');
  ok(String(spec('RB912R-2nD-LTm').notes).indexOf('4 W') !== -1,
    'the bare board keeps the 4 W without-attachments row, and says why it was not taken');
  ok(spec('RB912R-2nD-LTm').interfaces[0].poeIn !== 4,
    'and that row was not taken as the inlet figure (' + spec('RB912R-2nD-LTm').interfaces[0].poeIn + ')');

  // Four of them on one PSE: the booking is 4 x 9 W, where the fill booked 4 x 12.95 W.
  const t = new Topology();
  const swSpec = spec(BIG_SW);
  const sw = t.addDevice(swSpec, 'sw');
  const ports = swSpec.interfaces.filter(function (i) { return i.poeOut; })
    .slice(0, 4).map(function (i) { return i.name; });
  ok(ports.length === 4, 'the ' + swSpec.model + ' offers four ports to fill (' + ports.join(',') + ')');
  for (let i = 0; i < 4; i++) {
    const d = t.addDevice(spec('RB912R-2nD-LTm'), 'pd' + i);
    t.connect(d.id, 'eth1', sw.id, ports[i]);
  }
  const sim = new Simulator(t);
  sim.computePoe();
  const e = (sim.poe || []).filter(function (x) { return x.dev === 'sw'; })[0];
  ok(!!e && e.used === 36, 'four units book 36 W (' + (e && e.used) + ')');
  ok(!!e && e.used !== 51.8, 'not the 51.8 W the 12.95 W fill booked them at');
  ok(!!e && e.used < e.budget, 'and ' + ((e && e.budget) - (e && e.used)) + ' W of the ' +
    (e && e.budget) + ' W budget is left for the ports behind them');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
