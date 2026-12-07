'use strict';
// The wAP LR8 kit - the one wAP sheet the family repair did not reach.
//
// It is not a boolean and not a silent socket: it spelled `poeIn: 12.95`, the 802.3af class ceiling,
// on a board whose own table says "PoE in Yes" at "9 V - 30 V (Passive PoE)" and "Max power
// consumption 7 W". The same sheet had taken the LR8G kit's product page as its `sourceUrl` and the
// LR8G's built-in GPS into its description, and had repeated the class inference as an `802.3af`
// capability. Its single copper port was named `eth0` where the box and the three sibling sheets say
// ether1.
//
// What the vendor prints, read 2026-12-07 from the LoRa brochure (page 3, "wAP LR8/LR9 kit
// specifications", product code RBwAPR-2nD&R11e-LR8) and repeated in the IoT products brochure:
//
//   Product code            RBwAPR-2nD&R11e-LR8
//   10/100 Ethernet ports   1
//   Wireless                Built-in 2.4 GHz 802.11b/g/n, dual-chain
//   PoE in                  Yes
//   Supported input voltage 9 V - 30 V (Passive PoE)
//   Max power consumption   7 W
//
// No GPS row, and the LR8G is the variant whose page advertises the built-in GPS.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const sheet = catalog.filter(function (s) { return s.vendor === 'mikrotik' && s.model === 'wAP LR8 kit'; })[0];

console.log('The sheet names the LR8 kit, not its LR8G sibling:');
ok(!!sheet, 'wAP LR8 kit is in the catalogue');
if (!sheet) { console.log(''); console.log(passed + ' passed, ' + failed + ' failed'); process.exit(1); }
ok(sheet.category === 'iot', 'it is an IoT gateway (' + sheet.category + ')');
ok((sheet.aliases || []).indexOf('RBwAPR-2nD&R11e-LR8') !== -1,
  'the product code the vendor table prints is an alias (' + (sheet.aliases || []).join(',') + ')');
ok(String(sheet.description).indexOf('863-870') !== -1,
  'the description states the card 863-870 MHz band, not a single 868 MHz channel');
ok(String(sheet.description).indexOf('RBwAPR-2nD&R11e-LR8') !== -1, 'and the product code');
ok(/No GPS/i.test(String(sheet.description)),
  'and says it has no GPS, which is the LR8G kit feature, not this kit');

console.log('');
console.log('Its source is the brochure that prints the rows, not the LR8G product page:');
ok(/\.pdf$/i.test(String(sheet.sourceUrl)), 'sourceUrl is a vendor document (' + sheet.sourceUrl + ')');
ok(String(sheet.sourceUrl).indexOf('wap_lr8g') === -1,
  'it no longer cites mikrotik.com/product/wap_lr8g_kit');
ok(/LoRa_200728\.pdf$/i.test(String(sheet.sourceUrl)),
  'it cites the LoRa brochure, whose page 3 prints this kit table');

console.log('');
console.log('Its one copper inlet states the printed ceiling on a passive input:');
const copper = sheet.interfaces.filter(function (i) {
  return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
});
ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
const inlet = copper[0] || {};
ok(inlet.name === 'eth1', 'named eth1, as the box and the LR8G/LR9/LR9G sheets name it (' + inlet.name + ')');
ok(inlet.poeIn === 7, 'it draws the printed 7 W (' + JSON.stringify(inlet.poeIn) + ')');
ok(typeof inlet.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
ok(sheet.capabilities.indexOf('passive-poe') !== -1, 'passive-poe: the vendor row is Passive PoE');
ok(sheet.capabilities.indexOf('802.3af') === -1,
  'no 802.3af token: the LR8 does not negotiate a class (' + sheet.capabilities.join(',') + ')');
ok(sheet.capabilities.indexOf('poe-pd') !== -1, 'poe-pd: it is still a powered device');

console.log('');
console.log('The notes quote the rows they declare:');
[ '"Product code RBwAPR-2nD&R11e-LR8"',
  '"PoE in Yes"',
  '"Supported input voltage 9 V - 30 V (Passive PoE)"',
  '"Max power consumption 7 W"' ].forEach(function (q) {
  ok(String(sheet.notes).indexOf(q) !== -1, 'notes quote ' + q);
});
ok(String(sheet.notes).indexOf('wap_lr8g_kit') !== -1, 'and name the page the wrong data came from');

console.log('');
console.log('The engine derives one drawing port at 7 W and a 2.4 GHz radio:');
const dev = new Topology().addDevice(sheet);
const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
  .filter(function (h) { return h && (h.cage === 'rj45' || h.cage === 'combo'); });
ok(hw.length === 1 && hw[0].poeIn === 7, 'one drawing copper port at 7 W (' +
  hw.map(function (h) { return h.poeIn; }).join(',') + ')');
ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
  'no port carries the inferred 12.95 W 802.3af figure any more');
const radio = dev.interfaces.get('wlan0');
ok(!!radio && radio.hardware.media.length === 1 && radio.hardware.media[0] === 'wireless-2.4',
  'the 300 Mbps 802.11n radio carries 2.4 GHz alone (' +
    (radio ? radio.hardware.media.join(',') : 'no radio') + ')');

console.log('');
console.log('A PSE is billed the stated draw, not the 802.3af ceiling:');
const pseSpec = catalog.filter(function (s) { return s.vendor === 'aruba' && s.model === 'CX 6000 24G CL4 PoE 4SFP 370W'; })[0];
ok(!!pseSpec, 'the Aruba 370 W reference PSE is in the catalogue');
if (pseSpec) {
  const t = new Topology();
  t.addDevice(pseSpec, 'sw1');
  t.addDevice(sheet, 'r1');
  t.connect('r1', 'eth1', 'sw1', '1/1/1');
  const sim = new Simulator(t);
  sim.computePoe();
  const sw = sim.poe.filter(function (p) { return p.dev === 'sw1'; })[0];
  ok(!!sw && sw.used === 7, 'the PSE spends 7 W on the cable (' + (sw && sw.used) + ' W)');
  ok(sw && sw.ports.every(function (p) { return p.draw === 7; }),
    'and the port draws 7 W (' + (sw ? sw.ports.map(function (p) { return p.draw; }).join(',') : '') + ')');
}

// Two kits on the HPE 1420 5G PoE+ (32 W budget): 14 W of sink draw where the old figure asked
// 25.9 W. The allocator bills what the PD draws; the connect-time check is a different sum (the
// PSE port's class), which is why two 15.4 W classes fit a 32 W budget and a third would not.
const hpeSpec = catalog.filter(function (s) { return s.vendor === 'hpe' && s.model === 'officeconnect-1420-5g-poe-32w'; })[0];
if (hpeSpec) {
  const t = new Topology();
  t.addDevice(hpeSpec, 'sw2');
  t.addDevice(sheet, 'k1');
  t.addDevice(sheet, 'k2');
  const ports = [...t.devices.get('sw2').interfaces.values()].filter(function (i) { return i.hardware.poeOut > 0; });
  t.connect('k1', 'eth1', 'sw2', ports[0].name);
  t.connect('k2', 'eth1', 'sw2', ports[1].name);
  const sim = new Simulator(t);
  sim.computePoe();
  const sw = sim.poe.filter(function (p) { return p.dev === 'sw2'; })[0];
  ok(!!sw && sw.used === 14, 'two kits spend 14 W of the 32 W budget (' + (sw && sw.used) + ' W)');
  ok(sw && sw.ports.every(function (p) { return p.powered && p.draw === 7; }),
    'both powered, each billed 7 W (' +
      (sw ? sw.ports.map(function (p) { return p.draw; }).join(',') : '') + ')');
  ok(Math.round(2 * 12.95 * 1000) / 1000 === 25.9, 'the old figure billed 25.9 W for the same pair');
} else {
  ok(false, 'the HPE 1420 5G PoE+ 32W (JH328A) is in the catalogue');
}

console.log('');
console.log('The rest of the LoRa kits agree, so this sheet is not a lone number:');
['RBwAPR-2nD&R11e-LR8G', 'RBwAPR-2nD&R11e-LR9', 'RBwAPR-2nD&R11e-LR9G'].forEach(function (model) {
  const s = catalog.filter(function (d) { return d.vendor === 'mikrotik' && d.model === model; })[0];
  ok(!!s, model + ' is in the catalogue');
  if (!s) { return; }
  const c = s.interfaces.filter(function (i) { return i.type === 'ethernet' && i.poeIn; });
  ok(c.length === 1 && c[0].poeIn === 7, model + ' also draws 7 W on its one inlet (' +
    c.map(function (i) { return i.poeIn; }).join(',') + ')');
});

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
