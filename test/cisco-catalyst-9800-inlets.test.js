'use strict';
// The two Catalyst 9800 controllers are mains-fed appliances, and both sheets are category
// "wireless". engine/media.js isPoePd() answers yes for that category alone (:1174-1180), so
// derivePortHardware() put a 12.95 W 802.3af inlet on every silent copper socket:
//
//   C9800-40-K9     1 socket billed         12.95 W   (Te1/0/1 spelled no connector, so the engine read a 10G ethernet port as copper and made it an 802.3af PD)
//   C9800-L-F-K9    4 sockets, 4 guessed    51.80 W   (a 12 V, 110 W wall adapter)
//
// Cisco's own material (read 2026-12-08):
//   https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9800-series-wireless-controllers/nb-06-cat9800-wirel-cont-data-sheet-ctp-en.html
//     "Interfaces 4x 10G/1x 1G SFP+/SFP", "Power supply AC power with optional redundant AC power",
//     "Maximum power consumption 381W"
//     Table 3: "SP: RJ-45 10/100/1000 management Ethernet port",
//              "RP: RJ-45 10/100/1000 redundancy Ethernet port",
//              "RP: 1 GE SFP port (the only SFPs supported on the RP port are GLC-SX-MMD and GLC-LH-SMD)",
//              "TE0: 1 GE SFP/10 GE SFP+ port 0" ... "TE3"
//   https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9800-series-wireless-controllers/datasheet-c78-742434.html
//     "Power supply 110W, 12V DC, AC/DC adapter",
//     "Maximum power consumption 9800-L-C: 86.9W ... 9800-L-F: 84.5W (assumes 2pc 2.5W SFP and with 4.5W USB load)",
//     Table 3: "9-12 Quad RJ-45 2.5G/1G Multigigabit Ethernet ports", "8 2x 10G/Multigigabit fiber",
//              "3 Service Port (SP) (RJ-45) for out-of-band management"
//     Table 4: "The four data ports can operate in either 2.5 Gigabit Ethernet or 1 Gigabit Ethernet mode."
//
// Neither sheet prints a PoE row of any kind: no "PoE in", no 802.3af/at, no class. The copper
// sockets are data ports on a box that is plugged into the wall, so they state poeIn: false - a
// claim, not a silence. The 9800-40's four traffic ports are fibre cages, which is why the
// connector correction matters as much as the wattage: Gi0/0 is the RJ45 service port and
// TE1/0/1 is an SFP+ like TE1/0/2..4.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog, effectiveInterfaces } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  PASS ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
const c40 = catalog.filter(function (s) { return s.vendor === 'cisco' && s.model === 'C9800-40-K9'; })[0];
const cL = catalog.filter(function (s) { return s.vendor === 'cisco' && s.model === 'C9800-L-F-K9'; })[0];

ok(!!c40, 'the 9800-40 is in the catalogue (devices/cisco/c9800-40-k9.json)');
ok(!!cL, 'the 9800-L-F is in the catalogue (devices/cisco/c9800-l-f-k9.json)');

// ---------------------------------------------------------------- 9800-40
if (c40) {
  const ports = c40.interfaces.filter(function (i) { return i.type === 'ethernet'; });
  ok(ports.length === 5, 'five ethernet sockets: four SFP+ data ports and one RJ45 service port (' + ports.length + ')');

  const sfp = ports.filter(function (i) { return i.connector === 'sfp+'; });
  ok(sfp.length === 4, 'four of them are SFP+ cages (' + sfp.length + ')');
  ok(sfp.every(function (i) { return i.speed === '10G'; }), 'each data port is a 10G port');
  ok(sfp.every(function (i) { return JSON.stringify(i.speedCaps) === '[1000,10000]'; }),
    'and each accepts 1G as well, the "1 GE SFP/10 GE SFP+" row TE0-TE3 print',
    sfp.map(function (i) { return i.name + '=' + JSON.stringify(i.speedCaps); }).join(','));

  const copper = ports.filter(function (i) { return (i.connector || 'rj45') === 'rj45'; });
  ok(copper.length === 1, 'one copper socket, the out-of-band service port (' + copper.length + ')');
  ok(copper.length === 1 && copper[0].name === 'Gi0/0', 'and it is Gi0/0 (' + (copper[0] && copper[0].name) + ')');
  ok(copper.length === 1 && copper[0].speed === '1G',
    'a 1G socket - "SP: RJ-45 10/100/1000 management Ethernet port" (' + (copper[0] && copper[0].speed) + ')');
  ok(copper.length === 1 && copper[0].poeIn === false,
    'it says poeIn: false: the controller takes 90-264 VAC on its PEMs (' + JSON.stringify(copper[0] && copper[0].poeIn) + ')');

  const dev = new Topology().addDevice(c40);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; }).filter(Boolean);
  const drawing = hw.filter(function (h) { return typeof h.poeIn === 'number' && h.poeIn > 0; });
  ok(drawing.length === 0, 'the engine has no socket drawing power on it (' + drawing.length + ')');
  const total = hw.reduce(function (a, h) { return a + (typeof h.poeIn === 'number' ? h.poeIn : 0); }, 0);
  ok(total === 0, 'the whole controller asks for 0 W, not 12.95 W (' + total + ')');
  ok(hw.filter(function (h) { return h.cage === 'rj45'; }).length === 1,
    'and the engine derives exactly one copper port for it');
}

// ---------------------------------------------------------------- 9800-L-F
if (cL) {
  const ports = cL.interfaces.filter(function (i) { return i.type === 'ethernet'; });
  ok(ports.length === 6, 'six data ports: four Multigigabit RJ45 and two SFP+ (' + ports.length + ')');

  const copper = ports.filter(function (i) { return (i.connector || 'rj45') === 'rj45'; });
  ok(copper.length === 4, 'four copper sockets - "Quad RJ-45 2.5G/1G Multigigabit Ethernet ports" (' + copper.length + ')');
  ok(copper.every(function (i) { return /^Gi1\/0\/[1-4]$/.test(i.name); }),
    'named Gi1/0/1-Gi1/0/4, not eth0..eth3',
    copper.map(function (i) { return i.name; }).join(','));
  ok(copper.every(function (i) { return i.speed === '2.5G'; }), 'each is a 2.5G port');
  ok(copper.every(function (i) { return JSON.stringify(i.speedCaps) === '[1000,2500]'; }),
    'and each accepts 1G too: "can operate in either 2.5 Gigabit Ethernet or 1 Gigabit Ethernet mode"',
    copper.map(function (i) { return i.name + '=' + JSON.stringify(i.speedCaps); }).join(','));
  ok(copper.every(function (i) { return i.poeIn === false; }),
    'all four say poeIn: false - the box runs from the C9800-AC-110W adapter',
    copper.filter(function (i) { return i.poeIn !== false; })
      .map(function (i) { return i.name + '=' + JSON.stringify(i.poeIn); }).join(','));

  const sfp = ports.filter(function (i) { return i.connector === 'sfp+'; });
  ok(sfp.length === 2, 'the two uplinks are SFP+ cages - "2x 10G/Multigigabit fiber" (' + sfp.length + ')');
  ok(sfp.every(function (i) { return Array.isArray(i.speedCaps) && i.speedCaps.indexOf(10000) !== -1; }),
    'and they take 10G');

  ok(cL.interfaces.every(function (i) { return i.poeIn !== true; }),
    'no socket spells poeIn: true - that field is watts or false');

  const dev = new Topology().addDevice(cL);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; }).filter(Boolean);
  const total = hw.reduce(function (a, h) { return a + (typeof h.poeIn === 'number' ? h.poeIn : 0); }, 0);
  ok(total === 0, 'the engine bills it 0 W across every socket, not 51.8 W (' + total + ')');
}

// ---------------------------------------------------------------- the cable
if (c40 && cL) {
  const pse = catalog.filter(function (s) { return s.vendor === 'cisco' && s.model === 'C9300-48P'; })[0];
  ok(!!pse, 'the Catalyst 9300-48P reference PSE is in the catalogue');
  if (pse) {
    const psePort = effectiveInterfaces(pse).filter(function (i) { return i.type === 'ethernet' && i.connector !== 'sfp+'; })[0].name;
    const pairs = [[c40, 'Gi0/0', 'ctl40'], [cL, 'Gi1/0/1', 'ctlL']];
    pairs.forEach(function (pair) {
      const t = new Topology();
      t.addDevice(pse, 'sw1');
      t.addDevice(pair[0], pair[2]);
      t.connect(pair[2], pair[1], 'sw1', psePort);
      const s = new Simulator(t);
      s.computePoe();
      ok(s.poe[0].used === 0,
        'a PSE port cabled to ' + pair[0].model + ' ' + pair[1] + ' buys 0 W (' + s.poe[0].used + ' W)');
      const row = s.poe[0].ports.filter(function (p) { return p.iface === psePort; })[0];
      ok(row === undefined || row.powered !== true,
        'and that cable is not a powered port: ' + pair[0].model + ' is not a PD');
    });
  }
}

// ---------------------------------------------------------------- provenance
if (c40 && cL) {
  ok(/^https:\/\/www\.cisco\.com\//.test(String(c40.sourceUrl)),
    'the 9800-40 names a cisco.com datasheet URL (' + c40.sourceUrl + ')');
  ok(/^https:\/\/www\.cisco\.com\//.test(String(cL.sourceUrl)),
    'the 9800-L-F names a cisco.com datasheet URL (' + cL.sourceUrl + ')');
  ok(/381W|381 W/.test(String(c40.notes)), 'the 9800-40 notes quote its 381 W maximum consumption');
  ok(/84\.5W|84\.5 W/.test(String(cL.notes)), 'the 9800-L-F notes quote its 84.5 W maximum consumption');
  ok(/no PoE inlet/i.test(String(c40.description)) && /no PoE inlet/i.test(String(cL.description)),
    'both descriptions say on their face that the box has no PoE inlet');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
