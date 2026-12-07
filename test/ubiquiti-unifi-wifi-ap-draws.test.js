'use strict';
// Six UniFi Wi-Fi sheets, one inherited number and one silence behind it.
//
// poeIn: 12.95 is the 802.3af Class 3 PD allotment - the ceiling a PSE reserves for a Class 3
// negotiator - and computePoe() bills interface.poeIn straight against the PSE budget. Six
// Ubiquiti access points carried it as a stand-in for their own printed draw, five of them
// because an earlier pass read the class table instead of the power row and one (U6-Mesh-Pro)
// because the sheet's prose already said 9 W while its socket said 12.95 W.
//
// What Ubiquiti prints, read 2026-12-07 (all HTTP 200):
//
//   U6-Pro        13 W   1 GbE, PoE, 44-57 V DC          techspecs + dl.ui.com/ds/u6-pro_ds.pdf
//   U6 Mesh       13 W   1 GbE, PoE, 44-57 V DC          techspecs (datasheet prints 11.4 W)
//   U6-Mesh-Pro    9 W   2 GbE, PoE, 42.5-57 V DC        techspecs (no datasheet published)
//   UAP-FlexHD    10.5 W 1 GbE, 802.3af, 44-57 V DC      techspecs + UniFi_FlexHD_AP_DS.pdf
//   UAP-nanoHD    10.5 W 1 GbE, 802.3af, 44-57 V DC      techspecs + UniFi_nanoHD_AP_DS.pdf
//   UAP-AC-Mesh    8.5 W 1 GbE, 24 V passive or af Alt A techspecs + UniFi_AC_Mesh_DS.pdf
//
// The U6 trio's documents never name 802.3 at all (grep for "802.3" over both PDFs: zero hits),
// and 13 W is above the 12.95 W an 802.3af PD may draw, so those three claim no PoE class.
// The U6-Mesh-Pro's second socket was silent, so derivePortHardware() filled it from isPoePd()
// - category wireless, model matching /u6/ - so the sheet declared 25.9 W of demand on a 9 W box.
// The AC Mesh inlet is the one that takes two different feeds, so it declares both rows.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) { return catalog.filter(function (s) { return s.model === model; })[0]; }

const CEILING = 12.95;
const CASES = [
  { model: 'U6-Pro', watts: 13, jacks: 1, row: 'Max. Power Consumption: 13W',
    docs: ['https://techspecs.ui.com/unifi/wifi/u6-pro', 'https://dl.ui.com/ds/u6-pro_ds.pdf'] },
  { model: 'U6 Mesh', watts: 13, jacks: 1, row: 'Max. Power Consumption: 13W',
    docs: ['https://techspecs.ui.com/unifi/wifi/u6-mesh', 'https://dl.ui.com/ds/u6-mesh_ds.pdf'] },
  { model: 'U6-Mesh-Pro', watts: 9, jacks: 2, row: 'Max. Power Consumption: 9W',
    docs: ['https://techspecs.ui.com/unifi/wifi/u6-mesh-pro'] },
  { model: 'UAP-FlexHD', watts: 10.5, jacks: 1, row: 'Max Power Consumption 10.5W',
    docs: ['https://techspecs.ui.com/unifi/wifi/uap-flexhd', 'UniFi_FlexHD_AP_DS.pdf'] },
  { model: 'UAP-nanoHD', watts: 10.5, jacks: 1, row: 'Maximum Power Consumption 10.5W',
    docs: ['https://techspecs.ui.com/unifi/wifi/uap-nanohd', 'UniFi_nanoHD_AP_DS.pdf'] },
  { model: 'UAP-AC-Mesh', watts: 8.5, jacks: 1, row: 'Maximum Power Consumption 8.5W',
    docs: ['https://techspecs.ui.com/unifi/wifi/uap-ac-mesh', 'UniFi_AC_Mesh_DS.pdf'] }
];

console.log('All six UniFi Wi-Fi sheets are in the catalogue with the sockets Ubiquiti counts:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  ok(!!s, c.model + ' is present');
  if (!s) return;
  ok(s.category === 'wireless', 'it is an access point (' + s.category + ')');
  const copper = s.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === c.jacks, c.jacks + ' RJ45 socket(s) (' + copper.length + ')');
  ok(copper.filter(function (i) { return i.poeIn; }).length === 1, 'exactly one of them is an inlet');
  ok(copper.every(function (i) { return i.poeIn !== undefined; }),
    'no copper socket is left silent for isPoePd() to fill in',
    copper.filter(function (i) { return i.poeIn === undefined; }).map(function (i) { return i.name; }).join(','));
  ok(copper.every(function (i) { return i.poeOut === undefined; }),
    'and none of them sources power: Ubiquiti prints no PoE-out row on any of the six');
});

console.log('');
console.log('Every inlet states the printed max draw, not the 802.3af class allotment:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const eth = s.interfaces.filter(function (i) { return i.name === 'eth0'; })[0] || {};
  ok(eth.poeIn === c.watts, c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(eth.poeIn !== CEILING, 'and not the 12.95 W Class 3 figure');
  ok(String(s.notes).indexOf(c.row) !== -1, 'the notes quote the vendor row (' + c.row + ')');
  c.docs.forEach(function (d) {
    ok(String(s.notes).indexOf(d) !== -1, 'and record where it was read (' + d + ')');
  });
});

console.log('');
console.log('The engine derives the printed draw, and no copper port still holds the guess:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  const drawing = hw.filter(function (h) { return h.poeIn; });
  ok(drawing.length === 1 && drawing[0].poeIn === c.watts,
    c.model + ': one drawing copper port at ' + c.watts + ' W (' +
      drawing.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === CEILING; }).length === 0,
    'no port carries the inherited 12.95 W figure any more');
});

console.log('');
console.log('The U6 trio names no PoE class, because their documents name none:');
['U6-Pro', 'U6 Mesh', 'U6-Mesh-Pro'].forEach(function (m) {
  const s = spec(m);
  if (!s) return;
  ['802.3af', '802.3at', '802.3bt', 'passive-poe'].forEach(function (t) {
    ok(s.capabilities.indexOf(t) === -1, m + ' claims no ' + t + ' (' + s.capabilities.join(',') + ')');
  });
  ok(/no PoE class|nowhere names/.test(String(s.notes)), m + ' says in prose why the class is absent');
});

console.log('');
console.log('The AC Mesh inlet is the two-way one its Power Method row prints:');
const ACM = spec('UAP-AC-Mesh');
if (ACM) {
  ok(ACM.capabilities.indexOf('802.3af') !== -1, 'it still claims 802.3af Alternative A');
  ok(ACM.capabilities.indexOf('passive-poe') !== -1, 'and now claims passive-poe for the 24 V adapter');
  ok(ACM.capabilities.indexOf('poe-pd') !== -1, 'and is still a powered device');
  ok(String(ACM.notes).indexOf('Pairs 4, 5+; 7, 8 Return') !== -1, 'the notes quote the passive pairs');
  ok(String(ACM.notes).indexOf('Pairs 1, 2+; 3, 6 Return') !== -1, 'and the Alternative A pairs');
}

console.log('');
console.log('The other five do not claim passive-poe: none of them ships a 24 V spare-pair feed:');
['U6-Pro', 'U6 Mesh', 'U6-Mesh-Pro', 'UAP-FlexHD', 'UAP-nanoHD'].forEach(function (m) {
  const s = spec(m);
  if (s) ok(s.capabilities.indexOf('passive-poe') === -1, m + ' is a standard-PoE box only');
});

function labWith(pseSpec, pds) {
  const t = new Topology();
  const pse = t.addDevice(pseSpec, 'PSE1');
  const outlets = [...pse.interfaces.values()].filter(function (i) { return i.hardware.poeOut; })
    .map(function (i) { return i.name; });
  ok(outlets.length >= pds.length, 'the source has ' + outlets.length + ' PSE ports for ' + pds.length + ' PEs');
  pds.forEach(function (s, idx) {
    const pd = t.addDevice(s, 'PD' + idx);
    t.connect(pd.id, 'eth0', pse.id, outlets[idx]);
  });
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'PSE1'; })[0];
}
function nOf(name, n) { return new Array(n).fill(name); }
function powered(row) { return row ? row.ports.filter(function (p) { return p.powered; }).length : -1; }
function atCeiling(models) {
  return models.map(function (m, i) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-CEILING' + i;
    s.interfaces.filter(function (x) { return x.name === 'eth0'; })[0].poeIn = CEILING;
    return s;
  });
}

const HPE = catalog.filter(function (s) {
  return s.vendor === 'hpe' && /1420-5g-poe-32w/i.test(String(s.model));
})[0];
ok(!!HPE, 'the 32 W OfficeConnect 1420 is in the catalogue (' + (HPE && HPE.model) + ')');

console.log('');
console.log('Three U6 Mesh Pro fit a 32 W switch; at the 12.95 W ceiling only two did:');
if (HPE) {
  const now = labWith(HPE, nOf('U6-Mesh-Pro', 3).map(spec));
  ok(now && powered(now) === 3, 'all three are powered (' + powered(now) + '/3)');
  ok(now && Math.abs(now.used - 27) < 0.001, 'for 27.0 W (' + (now && now.used) + ')');
  const before = labWith(HPE, atCeiling(nOf('U6-Mesh-Pro', 3)));
  ok(before && powered(before) === 2, 'at 12.95 W apiece only two were (' + powered(before) + '/3)');
  ok(before && Math.abs(before.used - 25.9) < 0.001, 'for 25.9 W of 32 (' + (before && before.used) + ')');
  const denied = before && before.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && /budget exhausted/.test(String(denied.reason)),
    'and the second was refused on budget, not on silence (' + (denied && denied.reason) + ')');
}

console.log('');
console.log('Four AC Mesh fit a 48 W US-8-60W; at the 12.95 W ceiling only three did:');
const US8 = spec('US-8-60W');
ok(!!US8, 'US-8-60W is in the catalogue');
if (US8) {
  const now = labWith(US8, nOf('UAP-AC-Mesh', 4).map(spec));
  ok(now && powered(now) === 4, 'four are powered (' + powered(now) + '/4)');
  ok(now && Math.abs(now.used - 34) < 0.001, 'for 34.0 W (' + (now && now.used) + ')');
  const before = labWith(US8, atCeiling(nOf('UAP-AC-Mesh', 4)));
  ok(before && powered(before) === 3, 'at 12.95 W apiece three were (' + powered(before) + '/4)');
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
