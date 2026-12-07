'use strict';
// Which band does an LHG Lite radio carry - and what did the engine guess before the sheet said?
//
// Every LHG Lite sheet states one radio row per band, in the vendor's own table. The 5 GHz
// boards print a single "Wireless 5 GHz" block and no 2.4 GHz row at all; the 2.4 GHz boards
// print the mirror image. engine/media.js cannot see that: with no `bands` it derives the set
// from the port's rate, 600 Mbit/s -> 802.11n -> 2.4 GHz, 1000 -> 802.11ac -> 2.4 + 5, 2500 ->
// 802.11ax -> 2.4 + 5 + 6. The first rule is what put a 300 Mbit/s 802.11a/n radio on 2.4 GHz -
// the WRONG band, not merely an extra one - and the second/third added 2.4 (and 6) GHz to boards
// that have never heard those bands.
//
// Read 2026-12-07 from each sheet's own sourceUrl:
//   RBLHG-5nD      "Wireless 5 GHz Max data rate 300 Mbit/s", "802.11a/n", "Wi-Fi 4"
//   RBLHG-5HPnD    same row; page opens "a compact and light 5GHz 802.11 a/n wireless device"
//   RBLHG-5HPnD-XL same row; "The LHG XL HP5 is a 5GHz 802.11 a/n wireless device"
//   RBLHGG-5acD    "Wireless 5 GHz Max data rate 867 Mbit/s", "802.11a/n/ac", "Wi-Fi 5"
//   RBLHGG-5HPacD-XL  same row (page code RBLHGG-5acD-XL, title "LHG XL 5 ac")
//   LHG-5axD / -XL "Wireless 5 GHz Max data rate 1200 Mbit/s", "802.11a/n/ac/ax", "Wi-Fi 6"
//   RBLHGG-5HPacD2HPnD-XL  "5 GHz ... speed up to 600 Mbps", "2.4 GHz ... up to 260 Mbps"
//   RBLHG-2nD / -XL        2.4 GHz only (the contrast: 300 Mbit/s 802.11n, and 2.4 is right there)
//
// 802.11ac is a 5 GHz-only PHY, so an `ac` radio is 5 GHz whatever the rate says.
const path = require('path');
const media = require('../engine/media');
const { Topology } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function spec(model) {
  return catalog.filter(function (s) { return s.vendor === 'mikrotik' && s.model === model; })[0];
}
const ANTENNA = 'antenna';
const MEDIA_FOR = { '2.4': 'wireless-2.4', '5': 'wireless-5' };

// file, model, and the band each radio carries, with the vendor row that says so.
const ROWS = [
  { file: 'rblhg-5nd', model: 'RBLHG-5nD', rows: '5 GHz only, 300 Mbit/s 802.11a/n',
    radios: { radio0: '5' } },
  { file: 'rblhg-5hpnd', model: 'RBLHG-5HPnD', rows: '5 GHz only, 300 Mbit/s 802.11a/n',
    radios: { radio0: '5' } },
  { file: 'rblhg-5hpnd-xl', model: 'RBLHG-5HPnD-XL', rows: '5 GHz only, 300 Mbit/s 802.11a/n',
    radios: { radio0: '5' } },
  { file: 'RBLHGG-5acD', model: 'RBLHGG-5acD', rows: '5 GHz only, 867 Mbit/s 802.11a/n/ac',
    radios: { radio0: '5' } },
  { file: 'RBLHGG-5HPacD-XL', model: 'RBLHGG-5HPacD-XL', rows: '5 GHz only, 867 Mbit/s 802.11a/n/ac',
    radios: { radio0: '5' } },
  { file: 'lhg-5axd', model: 'LHG-5axD', rows: '5 GHz only, 1200 Mbit/s 802.11a/n/ac/ax',
    radios: { radio0: '5' } },
  { file: 'lhg-5axd-xl', model: 'LHG-5axD-XL', rows: '5 GHz only, 1200 Mbit/s 802.11a/n/ac/ax',
    radios: { radio0: '5' } },
  { file: 'rblhgg-5hpacd2hpnd-xl', model: 'RBLHGG-5HPacD2HPnD-XL', rows: '2.4 GHz 300 / 5 GHz 867',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 'rblhg-2nd', model: 'RBLHG-2nD', rows: '2.4 GHz only, 300 Mbit/s 802.11b/g/n',
    radios: { radio0: '2.4' } },
  { file: 'rblhg-2nd-xl', model: 'RBLHG-2nD-XL', rows: '2.4 GHz only, 300 Mbit/s 802.11b/g/n',
    radios: { radio0: '2.4' } }
];

function radiosOf(s) {
  return s.interfaces.filter(function (i) {
    return i.type === 'wireless' && media.derivePortHardware(i, s).cage === 'antenna';
  });
}
function ifaceOf(s, name) {
  return s.interfaces.filter(function (i) { return i.name === name; })[0] || {};
}
function hardwareOf(s, name) {
  return media.derivePortHardware(ifaceOf(s, name), s);
}
// The same port derived from the same sheet with `bands` removed: what the engine inferred from the rate.
function withoutBands(s, name) {
  const iface = JSON.parse(JSON.stringify(ifaceOf(s, name)));
  delete iface.bands;
  delete iface.band;
  const clone = JSON.parse(JSON.stringify(s));
  clone.interfaces = [iface];
  return media.derivePortHardware(iface, clone);
}

let radioCount = 0;

console.log('Each LHG Lite radio states the one band its datasheet row prints:');
ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.model + '  (' + row.rows + ')');
  const s = spec(row.model);
  ok(!!s, row.model + ' is in the catalogue (' + row.file + '.json)');
  if (!s) { return; }
  ok(!!s.sourceUrl, 'the sheet names the page the rows came from (' + s.sourceUrl + ')');

  const radios = radiosOf(s);
  const named = Object.keys(row.radios);
  ok(radios.length === named.length, named.length + ' radio(s) in the sheet (' + radios.length + ')');

  named.forEach(function (name) {
    radioCount++;
    const iface = ifaceOf(s, name);
    const want = MEDIA_FOR[row.radios[name]];
    const hw = hardwareOf(s, name);
    ok(Array.isArray(iface.bands) && iface.bands.length === 1 && iface.bands[0] === row.radios[name],
      name + ' declares the band the datasheet prints (' + JSON.stringify(iface.bands) +
      ', want ["' + row.radios[name] + '"])');
    ok(hw.cage === ANTENNA, name + ' is still a radio cage (' + hw.cage + ')');
    ok(hw.media.length === 1 && hw.media[0] === want,
      name + ' carries exactly ' + want + ' (' + JSON.stringify(hw.media) + ')');
  });

  const union = [];
  radios.forEach(function (r) { (r.bands || []).forEach(function (b) { if (union.indexOf(b) === -1) union.push(b); }); });
  const wantUnion = named.map(function (n) { return row.radios[n]; })
    .filter(function (b, i, a) { return a.indexOf(b) === i; }).sort();
  ok(JSON.stringify(union.slice().sort()) === JSON.stringify(wantUnion),
    'the board covers ' + wantUnion.join(' + ') + ' GHz and no more (' + union.join(' + ') + ')');
});

console.log('');
console.log('No LHG Lite radio carries a 6 GHz medium, and none carries a cable:');
{
  const offenders = [];
  let checked = 0;
  ROWS.forEach(function (row) {
    const s = spec(row.model);
    if (!s) { return; }
    radiosOf(s).forEach(function (r) {
      checked++;
      const hw = hardwareOf(s, r.name);
      const bad = (hw.media || []).filter(function (id) {
        const m = media.MEDIA[id];
        return !m || m.family !== 'wireless' || m.band === '6' || m.band === '60';
      });
      if (bad.length) offenders.push(row.model + '/' + r.name + ' (' + bad.join(',') + ')');
    });
  });
  ok(checked === 11, 'the family is 10 sheets and 11 radios (' + checked + ' radios)');
  ok(offenders.length === 0, 'none of them claims 6 GHz or 60 GHz or a cable' +
    (offenders.length ? ' (' + offenders.slice(0, 4).join(', ') + ')' : ''));
}

console.log('');
console.log('Without the declaration the engine gets the band wrong, which is what this pins:');
{
  // 300 Mbit/s is the 802.11n ceiling, so the three 802.11a/n boards were placed on 2.4 GHz -
  // the wrong band, not merely a missing one.
  const nRadios = ['RBLHG-5nD', 'RBLHG-5HPnD', 'RBLHG-5HPnD-XL'];
  const wrongBand = nRadios.map(function (m) { return withoutBands(spec(m), 'radio0').media; });
  ok(wrongBand.every(function (m) { return m.length === 1 && m[0] === 'wireless-2.4'; }),
    'left to the rate alone, all three 802.11a/n boards sit on 2.4 GHz only (' +
    JSON.stringify(wrongBand[0]) + ')');
  // The 802.11ac pair was given 2.4 + 5.
  const acBefore = withoutBands(spec('RBLHGG-5acD'), 'radio0').media;
  ok(acBefore.indexOf('wireless-2.4') !== -1 && acBefore.indexOf('wireless-5') !== -1,
    'an 867 Mbit/s 802.11ac radio inferred 2.4 + 5 GHz (' + acBefore.join(',') + ')');
  // The 802.11ax pair was given 2.4 + 5 + 6.
  const axBefore = withoutBands(spec('LHG-5axD'), 'radio0').media;
  ok(axBefore.indexOf('wireless-2.4') !== -1 && axBefore.indexOf('wireless-6') !== -1,
    'a 1200 Mbit/s 802.11ax radio inferred 2.4 + 5 + 6 GHz (' + axBefore.join(',') + ')');
  // The dual-band board's 5 GHz radio was given 2.4 as well.
  const dualBefore = withoutBands(spec('RBLHGG-5HPacD2HPnD-XL'), 'radio1').media;
  ok(dualBefore.indexOf('wireless-2.4') !== -1,
    "the dual-band board's 802.11ac radio inferred 2.4 GHz too (" + dualBefore.join(',') + ')');
}

console.log('');
console.log('A client only associates on a band the radio actually has:');
{
  function client(bands, speed) {
    return {
      vendor: 'test-lab', model: 'lhg-band-client', label: 'band probe client',
      category: 'phone', capabilities: ['host', 'wireless'],
      interfaces: [{ name: 'wlan0', type: 'wireless', speed: speed || '1G', bands: bands }]
    };
  }
  function link(apModel, apIf, bands, speed) {
    const t = new Topology();
    const a = t.addDevice(spec(apModel));
    const b = t.addDevice(client(bands, speed));
    return t.validateLink(a.id, apIf, b.id, 'wlan0');
  }
  function said(v) {
    return v.ok ? 'associated on ' + v.mediaId : (v.errors[0] || {}).code;
  }

  const twoToFive = link('RBLHG-5nD', 'radio0', ['2.4']);
  ok(!twoToFive.ok && twoToFive.errors[0].code === 'E_NO_COMMON_MEDIA',
    'a 2.4 GHz-only client cannot associate to the 5 GHz-only LHG 5 (' + said(twoToFive) + ')');
  const sixToFive = link('LHG-5axD', 'radio0', ['6']);
  ok(!sixToFive.ok && sixToFive.errors[0].code === 'E_NO_COMMON_MEDIA',
    'a 6 GHz-only client cannot associate to the LHG 5 ax (' + said(sixToFive) + ')');
  const fiveToFive = link('RBLHG-5nD', 'radio0', ['5']);
  ok(fiveToFive.ok && fiveToFive.mediaId === 'wireless-5',
    'a 5 GHz-only client still associates (' + said(fiveToFive) + ')');
  const triToFive = link('LHG-5axD-XL', 'radio0', ['2.4', '5', '6'], '2.4G');
  ok(triToFive.ok && triToFive.mediaId === 'wireless-5',
    'and a tri-band client meets it on 5 GHz, not on the bands it lacks (' + said(triToFive) + ')');

  // The dual-band board: each radio serves its own band and refuses the other.
  const twoToDual = link('RBLHGG-5HPacD2HPnD-XL', 'radio0', ['2.4']);
  ok(twoToDual.ok && twoToDual.mediaId === 'wireless-2.4',
    "the dual-band board's 300 Mbit/s radio answers 2.4 GHz (" + said(twoToDual) + ')');
  const fiveToDual = link('RBLHGG-5HPacD2HPnD-XL', 'radio1', ['5']);
  ok(fiveToDual.ok && fiveToDual.mediaId === 'wireless-5',
    'and its 867 Mbit/s radio answers 5 GHz (' + said(fiveToDual) + ')');
  const fiveToDualTwo = link('RBLHGG-5HPacD2HPnD-XL', 'radio0', ['5']);
  ok(!fiveToDualTwo.ok && fiveToDualTwo.errors[0].code === 'E_NO_COMMON_MEDIA',
    'a 5 GHz-only client is refused by the 2.4 GHz radio (' + said(fiveToDualTwo) + ')');

  // The 2.4 GHz member of the family keeps its band.
  const twoToLhg2 = link('RBLHG-2nD', 'radio0', ['2.4'], '600M');
  ok(twoToLhg2.ok && twoToLhg2.mediaId === 'wireless-2.4',
    'the 2.4 GHz-only LHG 2nD still answers 2.4 GHz (' + said(twoToLhg2) + ')');
  const fiveToLhg2 = link('RBLHG-2nD', 'radio0', ['5']);
  ok(!fiveToLhg2.ok && fiveToLhg2.errors[0].code === 'E_NO_COMMON_MEDIA',
    'and refuses 5 GHz (' + said(fiveToLhg2) + ')');
}

console.log('');
console.log('Every radio in the family is still reachable by a peer of its own band:');
{
  const orphaned = [];
  ROWS.forEach(function (row) {
    const s = spec(row.model);
    if (!s) { return; }
    Object.keys(row.radios).forEach(function (name) {
      const hw = hardwareOf(s, name);
      const bands = hw.media.map(function (id) { return media.MEDIA[id].band; });
      const peer = {
        vendor: 'test-lab', model: 'lhg-band-peer', label: 'band peer',
        category: 'phone', capabilities: ['host', 'wireless'],
        interfaces: [{ name: 'wlan0', type: 'wireless',
          speed: hw.maxSpeedMbps >= 1000 ? '5G' : '600M', bands: bands }]
      };
      const t = new Topology();
      const a = t.addDevice(s), b = t.addDevice(peer);
      const v = t.validateLink(a.id, name, b.id, 'wlan0');
      if (!v.ok) orphaned.push(row.model + '/' + name + ' (' + (v.errors[0] || {}).code + ')');
    });
  });
  ok(orphaned.length === 0, 'all ' + radioCount + ' radios associate with a client on their own band' +
    (orphaned.length ? ' (' + orphaned.slice(0, 3).join(', ') + ')' : ''));
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
