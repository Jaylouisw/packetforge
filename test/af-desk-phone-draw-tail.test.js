'use strict';
// The last two class-ceiling desk phones - Grandstream GRP2616 and Fanvil X6U -
// and the third one, Snom D785, which stays at the ceiling because its vendor
// prints no wattage at all.
//
// All three carried `poeIn: 12.95`, the 802.3af class-3 PD allotment. Two of the
// three vendors print what the phone burns:
//
//   Grandstream GRP2616 datasheet, "Power & Green Energy Efficiency"
//     Universal power adapter included: Input:100-240V ; Output: +12V, 1A ;
//     Integrated Power-over-Ethernet(802.3af) IEEE 802.3az Energy-Efficient
//     Ethernet Max power consumption 6.1W(power adapter) or 7.8W(PoE)
//
//   Fanvil X6U datasheet (2024 revision), Physical Specifications
//     Power: DC 5V/2A or Poe
//     Power Consumption (PoE): 1.49~6.88W
//   and the 2023 revision, same table
//     Power dissipation: Stanby: 1.49W, high: 6.88W (POE)
//     Power dissipation: Standby: 0.94W, high: 5.47W  (5 V DC input)
//
//   Snom D785 / D785N datasheet, "Interfaces and connections"
//     Power over Ethernet (PoE)  IEEE 802.3af, class 2/3 (footnote: 2 = D785N,
//                               3 = D785 with Bluetooth)
//     Power adapter  100-240 V AC ... 5 V DC (SELV), 2 A, 10 W
//   No watts anywhere - the 10 W is the PSU rating - and Snom's own PoE page
//   ("Snom Phone - PoE Power Class and Power Consumption Chart") sends the
//   reader to the class, not to a consumption figure.
//
// So the two printed draws replace the ceiling on the inlet, and the Snom keeps
// 12.95 W as an explicit, documented upper bound.
const path = require('path');
const { Topology, Simulator } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(v, m) {
  return catalog.filter(function (s) { return s.vendor === v && s.model === m; })[0];
}

const CASES = [
  { vendor: 'grandstream', model: 'GRP2616', watts: 7.8,
    quote: 'Max power consumption 6.1W(power adapter) or 7.8W(PoE)' },
  { vendor: 'fanvil', model: 'X6U', watts: 6.88,
    quote: 'Power Consumption (PoE): 1.49~6.88W' }
];

console.log('The two phones whose vendor prints a draw are in the catalogue, wired LAN plus a cold PC port:');
CASES.forEach(function (c) {
  const s = spec(c.vendor, c.model);
  ok(!!s, c.model + ' is in the catalogue');
  if (!s) return;
  ok(s.category === 'phone', 'it is a phone (' + s.category + ')');
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; });
  ok(eth.length === 2, 'two copper sockets, network plus PC (' + eth.length + ')');
  ok(eth[0] && eth[0].speed === '1G' && eth[1] && eth[1].speed === '1G',
    'both gigabit (' + eth.map(function (i) { return i.speed; }).join(',') + ')');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and neither socket sources power - the PC port is a passthrough, not a PSE');
});

console.log('');
console.log('Each inlet states the vendor PoE wattage, not the class-3 allotment:');
CASES.forEach(function (c) {
  const s = spec(c.vendor, c.model);
  if (!s) return;
  const wan = s.interfaces[0];
  ok(wan.name === 'wan' && wan.poeIn === c.watts,
    c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(wan.poeIn) + ')');
  ok(typeof wan.poeIn === 'number', 'as a number, not true');
  ok(wan.poeIn !== 12.95, 'and no longer the 12.95 W class-3 PD allotment');
  ok(wan.poeIn < 12.95, 'below the 802.3af class-3 PD ceiling (' + wan.poeIn + ' < 12.95)');
  ok(String(s.notes).indexOf(c.quote) !== -1,
    'the notes quote the vendor row "' + c.quote + '"');
  ok(String(s.notes).indexOf('class-3 PD allotment') !== -1,
    'and name 12.95 W as the allotment it replaced');
  ok(String(s.description).indexOf(String(c.watts) + ' W') !== -1,
    'the description states ' + c.watts + ' W');
  ok(/^https:\/\//.test(String(s.sourceUrl)) && /\.pdf$/i.test(String(s.sourceUrl)),
    'sourceUrl is a datasheet PDF (' + s.sourceUrl + ')');
});

console.log('');
console.log('The Grandstream is the bigger phone on the wire: 7.8 W against the Fanvil 6.88 W');
const g = spec('grandstream', 'GRP2616'), f = spec('fanvil', 'X6U');
ok(g && f && g.interfaces[0].poeIn > f.interfaces[0].poeIn,
  'GRP2616 7.8 W > X6U 6.88 W (' + (g && g.interfaces[0].poeIn) + ' vs ' + (f && f.interfaces[0].poeIn) + ')');
ok(g && Math.abs(g.interfaces[0].poeIn - 7.8) < 0.001,
  'the GRP2616 figure is the datasheet 7.8 W PoE row, not its 6.1 W adapter row');

console.log('');
console.log('The engine derives that draw on the LAN port and leaves the PC port cold:');
CASES.forEach(function (c) {
  const s = spec(c.vendor, c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; });
  const drawing = hw.filter(function (h) { return h && h.poeIn; });
  ok(drawing.length === 1 && drawing[0].poeIn === c.watts,
    c.model + ': one drawing socket at ' + c.watts + ' W (' +
      drawing.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h && h.poeIn === 12.95; }).length === 0,
    'no socket carries the inferred 12.95 W 802.3af figure');
});

function estate(list) {
  const sw = spec('hpe', 'officeconnect-1420-5g-poe-32w');
  const t = new Topology();
  const pse = t.addDevice(sw, 'SW1');
  list.forEach(function (item, n) {
    const ph = t.addDevice(item.spec, 'P' + (n + 1));
    t.connect(ph.id, 'wan', pse.id, 'ge' + (n + 1));
  });
  const sim = new Simulator(t);
  sim.computePoe();
  return sim.poe.filter(function (p) { return p.dev === 'SW1'; })[0];
}

console.log('');
console.log('Four of either phone fit the 32 W four-port PoE switch; at the ceiling only two did:');
CASES.forEach(function (c) {
  const s = spec(c.vendor, c.model);
  const sw = spec('hpe', 'officeconnect-1420-5g-poe-32w');
  ok(!!s && !!sw, c.model + ' and the HPE OfficeConnect 1420 5G PoE+ 32W are both in the catalogue');
  if (!s || !sw) return;

  const four = estate([0, 1, 2, 3].map(function () { return { spec: s }; }));
  const total = Math.round(c.watts * 4 * 1000) / 1000;
  ok(!!four && four.budget === 32, 'the switch budgets 32 W (' + (four && four.budget) + ')');
  ok(four && four.ports.length === 4 && four.ports.every(function (p) { return p.powered; }),
    'all four ' + c.model + ' are powered at ' + c.watts + ' W each (' +
      (four ? four.ports.filter(function (p) { return p.powered; }).length : 0) + '/4)');
  ok(four && Math.abs(four.used - total) < 0.001,
    'the switch spends ' + total + ' W of it (' + (four && four.used) + ')');

  const old = JSON.parse(JSON.stringify(s));
  old.model = c.model + '-CEILING';
  old.interfaces[0].poeIn = 12.95;
  const before = estate([0, 1, 2, 3].map(function () { return { spec: old }; }));
  ok(before && before.ports.filter(function (p) { return p.powered; }).length === 2,
    'billed at the old 12.95 W the same switch funds only two (' +
      (before ? before.ports.filter(function (p) { return p.powered; }).length : '?') + '/4)');
  ok(before && Math.abs(before.used - 25.9) < 0.001,
    'and spends 25.9 W refusing the other two (' + (before && before.used) + ' W used)');
  const denied = before && before.ports.filter(function (p) { return !p.powered; })[0];
  ok(!!denied && Math.abs(denied.remaining - 6.1) < 0.001 && denied.draw === 12.95,
    'each refusal reads "12.95 W requested, 6.1 W left" (' +
      (denied ? 'draw ' + denied.draw + ', left ' + denied.remaining : 'none') + ')');
});

console.log('');
console.log('A reception desk mixing both phones bills 29.36 W, not 51.8 W:');
(function () {
  const sw = spec('hpe', 'officeconnect-1420-5g-poe-32w');
  const gs = spec('grandstream', 'GRP2616'), fn = spec('fanvil', 'X6U');
  if (!sw || !gs || !fn) { ok(false, 'the mixed-estate specs are all present'); return; }
  const mix = estate([{ spec: gs }, { spec: gs }, { spec: fn }, { spec: fn }]);
  ok(mix && mix.ports.length === 4 && mix.ports.every(function (p) { return p.powered; }),
    'two of each all come up on one 32 W switch (' +
      (mix ? mix.ports.filter(function (p) { return p.powered; }).length : 0) + '/4)');
  ok(mix && Math.abs(mix.used - 29.36) < 0.001,
    'the four cost 2 x 7.8 + 2 x 6.88 = 29.36 W (' + (mix && mix.used) + ')');
  ok(mix && Math.abs(mix.budget - mix.used - 2.64) < 0.001,
    'leaving 2.64 W in hand (' + (mix && Math.round((mix.budget - mix.used) * 1000) / 1000) + ')');
  ok(4 * 12.95 > 32, 'at the ceiling the same four would ask for 51.8 W (' + (4 * 12.95) + ')');
})();

console.log('');
console.log('The Snom D785 keeps the class-3 ceiling, and says so out loud:');
(function () {
  const s = spec('snom', 'D785');
  ok(!!s, 'D785 is in the catalogue');
  if (!s) return;
  ok(s.interfaces[0].poeIn === 12.95,
    'its inlet still states the 12.95 W class-3 PD allotment (' + s.interfaces[0].poeIn + ')');
  ok(String(s.notes).indexOf('publishes no wattage') !== -1,
    'the notes say the vendor publishes no wattage');
  ok(String(s.notes).indexOf('class-3 PD allotment') !== -1 && String(s.notes).indexOf('upper bound') !== -1,
    'and label 12.95 W an upper bound rather than a measurement');
  ok(String(s.notes).indexOf('service.snom.com') !== -1,
    'citing the Snom PoE class page');
  ok(String(s.notes).indexOf('10 W') !== -1 && String(s.notes).indexOf('PSU rating') !== -1,
    'and the 10 W adapter row as a PSU rating, not a draw');
  ok(String(s.description).indexOf('12.95') === -1,
    'while the description claims no wattage at all');

  const ceilingPhones = [];
  catalog.forEach(function (d) {
    if (d.category !== 'phone') return;
    if (d.interfaces.some(function (i) { return i.poeIn === 12.95; })) ceilingPhones.push(d.model);
  });
  ok(ceilingPhones.length === 1 && ceilingPhones[0] === 'D785',
    'and it is the only phone left on the ceiling (' + ceilingPhones.join(',') + ')');
})();

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
