'use strict';
// Which bands does a MikroTik Wi-Fi 6 "HaxD"/"HaxQ" radio actually cover - one, or the generation's whole set?
//
// The sheets in this family state each radio's printed max data rate and nothing else about its band, so
// engine/media.js derives the band set from the rate: 574 Mbit/s is 802.11n's 600 and lands on 2.4 GHz only,
// while 1.1/1.2/2.4 Gbit/s is 802.11ax, and `generationBands()` gives an ax radio the WHOLE 2.4 + 5 + 6 GHz set.
// That is right for a phone, whose single radio really does tune across bands. It is wrong for every board
// here: each one carries two separate radios, one per band, and the vendor specification prints one row per
// band with its own chains, standards and chip - and no 6 GHz row at all. Wi-Fi 6 is a 2.4/5 GHz generation;
// 6 GHz arrived with Wi-Fi 6E and different silicon (QCN-5022/QCN-5052/QCN-6102 are not 6E parts).
//
// What the engine did with the silent sheets, measured 2026-12-07: every 5 GHz radio carried
// ["wireless-2.4","wireless-5","wireless-6"] and the Chateau PRO ax 2.4 GHz radio carried all three too, so a
// 6 GHz-only client associated at 2.4 Gbps to a radio that cannot hear it. The sheets now declare `bands` per
// radio, the field devices/ubiquiti/udr.json already uses for exactly this reason.
//
// Every rate below was read 2026-12-07 from the sheet own `sourceUrl` (the page prints "Wireless 2.4 GHz Max
// data rate" / "Wireless 5 GHz Max data rate" rows); the rows are quoted in each sheet `notes`.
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

// file, model, and the band each radio has, with the vendor rows that say so.
const ROWS = [
  { file: 'c52ig-5haxd2haxd-tc', model: 'C52iG-5HaxD2HaxD-TC', rows: '574 / 1200',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 'capgi-5haxd2haxd', model: 'cAPGi-5HaxD2HaxD', rows: '574 / 1200',
    radios: { wlan1: '2.4', wlan2: '5' } },
  { file: 'capgi-5haxd2haxd-eg12-ea', model: 'cAPGi-5HaxD2HaxD&EG12-EA', rows: '574 / 1200',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 'h53uig-5haxq2haxq', model: 'H53UiG-5HaxQ2HaxQ', rows: '1148 / 2400',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 'l11ug-5haxd', model: 'L11UG-5HaxD', rows: '5 GHz only, 2400',
    radios: { radio0: '5' } },
  { file: 'l11ug-5haxd-nb', model: 'L11UG-5HaxD-NB', rows: '5 GHz only, 2400',
    radios: { radio0: '5' } },
  { file: 'l22ugs-5haxd2haxd-15s', model: 'L22UGS-5HaxD2HaxD-15S', rows: '574 / 2400',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 'l23ugsr-5haxd2haxd', model: 'L23UGSR-5HaxD2HaxD', rows: '574 / 2400',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 'l23ugsr-5haxd2haxd-nm', model: 'L23UGSR-5HaxD2HaxD-NM', rows: '574 / 2400',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 's53ug-5haxd2haxd-tc-eg18-ea', model: 'S53UG+5HaxD2HaxD-TC&EG18-EA', rows: '574 / 1200',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 's53ug-5haxd2haxd-tc-fg621-ea', model: 'S53UG+5HaxD2HaxD-TC&FG621-EA', rows: '574 / 1200',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 's53ug-5haxd2haxd-tc-r11e-lte7', model: 'S53UG+5HaxD2HaxD-TC&R11e-LTE7', rows: '574 / 1200',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 's53ug-5haxd2haxd-tc-rg650e-eu', model: 'S53UG+5HaxD2HaxD-TC&RG650E-EU', rows: '574 / 1200',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 's53ug-m-5haxd2haxd-tc-rg502q-ea', model: 'S53UG+M-5HaxD2HaxD-TC&RG502Q-EA', rows: '574 / 1200',
    radios: { radio0: '2.4', radio1: '5' } },
  { file: 'wapg-5haxd2haxd', model: 'wAPG-5HaxD2HaxD', rows: '574 / 2400',
    radios: { wlan1: '2.4', wlan2: '5' } },
  { file: 'wapgr-5haxd2haxd-r11e-lte7', model: 'wAPGR-5HaxD2HaxD&R11e-LTE7', rows: '574 / 1200',
    radios: { radio0: '2.4', radio1: '5' } }
];

// Wi-Fi radios only: an LTE modem is also `type: wireless` and is a radio cage, but it is a
// `wwan` cage carrying a 3GPP generation, not a band of this AP (issue #129).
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

console.log('Each HaxD/HaxQ radio states the one band its datasheet row prints:');
ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.model + '  (2.4 / 5 GHz max data rate: ' + row.rows + ')');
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

  // The band set of the board as a whole is the set of rows the vendor prints.
  const union = [];
  radios.forEach(function (r) { (r.bands || []).forEach(function (b) { if (union.indexOf(b) === -1) union.push(b); }); });
  const wantUnion = named.map(function (n) { return row.radios[n]; })
    .filter(function (b, i, a) { return a.indexOf(b) === i; }).sort();
  ok(JSON.stringify(union.slice().sort()) === JSON.stringify(wantUnion),
    'the board covers ' + wantUnion.join(' + ') + ' GHz and no more (' + union.join(' + ') + ')');
});

console.log('');
console.log('No radio in the family carries a 6 GHz medium, and none carries a cable:');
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
  ok(checked === 30, 'the family is 16 sheets and 30 radios (' + checked + ' radios)');
  ok(offenders.length === 0, 'none of them claims 6 GHz or 60 GHz' +
    (offenders.length ? ' (' + offenders.slice(0, 4).join(', ') + ')' : ''));
}

console.log('');
console.log('Without the declaration the engine over-claims, which is what this pins:');
{
  // 574 Mbit/s is the 802.11n ceiling, so a 2.4 GHz radio was already right by accident; every
  // 1.1/1.2/2.4 Gbit/s radio was given the whole 802.11ax set, 6 GHz included.
  const axRadios = [];
  ROWS.forEach(function (row) {
    const s = spec(row.model);
    if (!s) { return; }
    Object.keys(row.radios).forEach(function (name) {
      if (row.radios[name] !== '5') { return; }
      axRadios.push({ label: row.model + '/' + name, media: withoutBands(s, name).media });
    });
  });
  ok(axRadios.length === 16, 'every 5 GHz radio in the family is an 802.11ax part (' + axRadios.length + ')');
  const overclaimed = axRadios.filter(function (r) { return r.media.indexOf('wireless-6') !== -1; });
  ok(overclaimed.length === axRadios.length,
    'left to the rate alone, all ' + axRadios.length + ' of them infer 6 GHz as well (' + overclaimed.length + ')');
  const dualBefore = withoutBands(spec('H53UiG-5HaxQ2HaxQ'), 'radio0').media;
  ok(dualBefore.indexOf('wireless-5') !== -1 && dualBefore.indexOf('wireless-6') !== -1,
    'the 2.4 GHz 4x4 radio would have claimed 5 and 6 GHz too (' + dualBefore.join(',') + ')');
}

console.log('');
console.log('A client only associates on a band the radio actually has:');
{
  function client(bands, speed) {
    return {
      vendor: 'test-lab', model: 'haxd-band-client', label: 'band probe client',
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

  // A 5 GHz-only board: 6 GHz and 2.4 GHz clients are both refused.
  const sixToL11 = link('L11UG-5HaxD', 'radio0', ['6']);
  ok(!sixToL11.ok && sixToL11.errors[0].code === 'E_NO_COMMON_MEDIA',
    'a 6 GHz-only client cannot associate to the 5 GHz-only L11UG (' + said(sixToL11) + ')');
  const twoToL11 = link('L11UG-5HaxD', 'radio0', ['2.4']);
  ok(!twoToL11.ok && twoToL11.errors[0].code === 'E_NO_COMMON_MEDIA',
    'a 2.4 GHz-only client cannot associate to it either (' + said(twoToL11) + ')');
  const dualToL11 = link('L11UG-5HaxD', 'radio0', ['2.4', '5', '6'], '2.4G');
  ok(dualToL11.ok && dualToL11.mediaId === 'wireless-5',
    'a tri-band client still associates, on 5 GHz (' + said(dualToL11) + ')');

  // A 2.4 GHz radio on a dual-band board: the 5 GHz-only client is refused, the 2.4 GHz one is not.
  const fiveToTwo = link('L23UGSR-5HaxD2HaxD', 'radio0', ['5']);
  ok(!fiveToTwo.ok && fiveToTwo.errors[0].code === 'E_NO_COMMON_MEDIA',
    'a 5 GHz-only client cannot associate to the 574 Mbit/s 2.4 GHz radio (' + said(fiveToTwo) + ')');
  const twoToTwo = link('L23UGSR-5HaxD2HaxD', 'radio0', ['2.4']);
  ok(twoToTwo.ok && twoToTwo.mediaId === 'wireless-2.4',
    'but a 2.4 GHz-only client can (' + said(twoToTwo) + ')');
  const fiveToFive = link('L23UGSR-5HaxD2HaxD', 'radio1', ['5']);
  ok(fiveToFive.ok && fiveToFive.mediaId === 'wireless-5',
    'and the same client associates to the 5 GHz radio (' + said(fiveToFive) + ')');
  const sixToFive = link('L23UGSR-5HaxD2HaxD', 'radio1', ['6']);
  ok(!sixToFive.ok, 'while a 6 GHz-only client is refused there too (' + said(sixToFive) + ')');

  // The 4x4 2.4 GHz radio on the Chateau PRO ax is the one that used to answer a 6 GHz association.
  const sixToChateau = link('H53UiG-5HaxQ2HaxQ', 'radio0', ['6'], '2.4G');
  ok(!sixToChateau.ok && sixToChateau.errors[0].code === 'E_NO_COMMON_MEDIA',
    'a 6 GHz client no longer associates to the Chateau PRO ax 2.4 GHz radio (' + said(sixToChateau) + ')');
  const twoToChateau = link('H53UiG-5HaxQ2HaxQ', 'radio0', ['2.4'], '2.4G');
  ok(twoToChateau.ok && twoToChateau.mediaId === 'wireless-2.4',
    'and its own 2.4 GHz clients still associate (' + said(twoToChateau) + ')');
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
        vendor: 'test-lab', model: 'haxd-band-peer', label: 'band peer',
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
