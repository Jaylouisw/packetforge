'use strict';
// The PowerBeam 5AC Gen 2 is the last non-MikroTik sheet that spelled `poeIn: true` - a boolean where
// the schema asks for a wattage. The allocator reads a truthy poeIn as one watt, so the Aruba 370 W
// reference PSE was billed 1 W for a 5 GHz radio whose own datasheet prints 8.5 W.
//
// The sheet also had the wrong *kind* of power. Its notes already said "passive PoE on pairs
// 4,5+/7,8-", but the capability list carried no `passive-poe` token and no 802.3af/at either: the
// portal made no statement at all, and the boolean inlet made the radio look like any standard PD.
// The datasheet's own rows (read 2026-12-07 from
// https://dl.ui.com/datasheets/PowerBeam_ac/PowerBeam_AC_Gen2_DS.pdf, and repeated on the quick
// start guide https://dl.ui.com/qsg/PBE-5AC-Gen2/PBE-5AC-Gen2_EN.html) are:
//
//   Max. Power Consumption   8.5W
//   Power Method             Passive PoE (Pairs 4, 5+; 7, 8 Return)
//   Power Supply             24V, 0.5A Gigabit PoE Adapter (Included)
//   Supported Voltage Range  20 to 26VDC
//   Networking Interface     (1) 10/100/1000 Ethernet Port
//
// One Gigabit socket, so `eth0` is the inlet without a port convention. 24 V passive on the spare
// pairs is not 802.3af/at, which is why no 802.3af/802.3at/poe-pd token is added: the radio is powered
// by the injector in the box, and nothing in the sheet claims a standard PSE can feed it.
const path = require('path');
const { Topology, Simulator, CliSession } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK ' + msg); }
  else { failed++; console.error('  XX ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const WATTS = 8.5;
const spec = catalog.filter(function (s) { return s.vendor === 'ubiquiti' && s.model === 'PBE-5AC-Gen2'; })[0];

console.log('== PowerBeam 5AC Gen 2 (PBE-5AC-Gen2): eth0 states ' + WATTS + ' W');
ok(!!spec, 'the sheet is in the catalogue (devices/ubiquiti/pbe-5ac-gen2.json)');

if (spec) {
  const copper = spec.interfaces.filter(function (i) { return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45'; });
  ok(copper.length === 1, 'one copper socket, as the (1) 10/100/1000 row says (' + copper.length + ')');
  ok(copper.length === 1 && copper[0].name === 'eth0', 'it is eth0');
  ok(copper.length === 1 && copper[0].poeIn === WATTS,
    'it draws the printed ceiling, ' + WATTS + ' W (' + JSON.stringify(copper[0] && copper[0].poeIn) + ')');
  ok(copper.length === 1 && typeof copper[0].poeIn === 'number', 'as a number, not true - a boolean is not a wattage');

  ok(spec.capabilities.indexOf('passive-poe') !== -1,
    'passive-poe: the Power Method row is passive 24 V on the spare pairs');
  ok(spec.capabilities.indexOf('802.3af') === -1 && spec.capabilities.indexOf('802.3at') === -1,
    'and no 802.3af/802.3at: a standard PSE cannot feed this inlet');
  ok(spec.capabilities.indexOf('poe-pd') === -1, 'nor poe-pd, which would claim a standards-based powered device');

  ok(String(spec.notes).indexOf('"Max. Power Consumption 8.5W"') !== -1, 'notes quote the draw row');
  ok(String(spec.notes).indexOf('"Power Method Passive PoE (Pairs 4, 5+; 7, 8 Return)"') !== -1,
    'and the power-method row');
  ok(String(spec.notes).indexOf('"Power Supply 24V, 0.5A Gigabit PoE Adapter (Included)"') !== -1,
    'and the adapter row');
}

console.log('');
console.log('== the engine derives the number, not the 802.3af inference');
if (spec) {
  const dev = new Topology().addDevice(spec);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && (h.cage === 'rj45' || h.cage === 'combo'); });
  const live = hw.filter(function (h) { return h.poeIn; });
  ok(live.length === 1 && live[0].poeIn === WATTS,
    'one drawing copper port at ' + WATTS + ' W (' + hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    'no port carries the inferred 12.95 W figure: this is not an 802.3af PD');
  ok(hw.filter(function (h) { return h.poeIn === true; }).length === 0, 'and no port carries a boolean');
}

console.log('');
console.log('== a PSE is billed 8.5 W, and says so');
const pseSpec = catalog.find(function (s) { return s.vendor === 'aruba' && s.model === 'CX 6000 24G CL4 PoE 4SFP 370W'; });
ok(!!pseSpec, 'the Aruba 370 W reference PSE is in the catalogue');
if (pseSpec && spec) {
  const t = new Topology();
  t.addDevice(pseSpec, 'sw1');
  t.addDevice(spec, 'pb1');
  t.connect('pb1', 'eth0', 'sw1', '1/1/1');
  const sim = new Simulator(t);
  sim.computePoe();
  ok(sim.poe[0].used === 8.5, 'the PSE spends 8.5 W on the cable, not 1 W (' + sim.poe[0].used + ' W)');
  const cli = new CliSession(t.getDevice('sw1'), t, sim);
  const table = cli.run('show power inline').output.join('\n');
  ok(table.indexOf('Used:8.5(w)') !== -1, 'show power inline prints the total at one decimal', table);
  ok(/^1\/1\/1\s+auto\s+on\s+8\.5\s/m.test(table), 'and the port row carries 8.5 in the Power column', table);
  // Known gap, pinned so it cannot be mistaken for a claim of this sheet: the allocator has no
  // passive-versus-802.3af rule, so an 802.3af-only PSE still "powers" a passive-only inlet. The
  // datasheet says the radio needs the included 24 V injector; the engine has no field to say no.
  ok(sim.poe[0].ports[0].powered === true,
    'KNOWN GAP: an 802.3af PSE is still shown powering this passive-only inlet');
}

console.log('');
console.log('== the census: no Ubiquiti sheet spells a boolean, and the total only shrinks');
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + '/' + s.model + ' ' + i.name);
  });
});
const ubnt = booleanInlets.filter(function (n) { return /^ubiquiti\//i.test(n); });
ok(ubnt.length === 0, 'no Ubiquiti sheet spells poeIn: true', ubnt.join(','));
// A ratchet, not a rule: 10 sockets still spell the boolean, all MikroTik - the QRT, Sextant and
// SXTsq sheets plus the RB411/RB711 boards, the RB953, the Wire Cube Pro and the L11UG/L23UGSR pair.
ok(booleanInlets.length <= 10,
  'at most 10 sockets still spell poeIn: true, down from 70 (' + booleanInlets.length + ')',
  booleanInlets.length > 10 ? booleanInlets.slice(0, 5).join(', ') : '');

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
