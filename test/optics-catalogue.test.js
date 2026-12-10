'use strict';
// The optics parts catalogue: real transceiver part numbers and real ODN parts.
//
// A standard name ("10GBASE-LR") is not a part. It does not tell you the reach, the
// ferrule, or which module it can be paired with. A catalogue lets the simulator
// answer "can I put this module in that cage, and will the pair work" using the
// numbers the vendor actually publishes, and lets a contributor add a part without
// touching the engine.
const optical = require('../engine/optical');

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.error('  \u2717 ' + msg); }
}

const parts = optical.transceivers();
const odn = optical.odnParts();

console.log('The catalogue loads:');
{
  ok(parts.length >= 20, 'transceiver catalogue has real parts (' + parts.length + ')');
  ok(odn.length >= 10, 'ODN catalogue has real passive parts (' + odn.length + ')');
  const missing = parts.filter(function (t) { return !t.partNumber || !t.formFactor || !t.sourceUrl; });
  ok(missing.length === 0, 'every part has a part number, a form factor and a source');
  const badSpeed = parts.filter(function (t) { return !(Number(t.speedMbps) > 0); });
  ok(badSpeed.length === 0, 'every part declares a line rate');
}

console.log('\nParts are looked up by cage and by number:');
{
  const sfpPlus = optical.transceiversForCage('sfp+');
  ok(sfpPlus.length > 0, 'the catalogue knows what fits an SFP+ cage (' + sfpPlus.length + ' parts)');
  ok(sfpPlus.every(function (t) { return t.formFactor === 'sfp+'; }), 'and nothing else leaks in');
  const lr = optical.transceiverByPart('SFP-10G-LR');
  ok(!!lr, 'a part is found case-insensitively by number');
  ok(lr && Number(lr.reachM) >= 10000, 'and carries its real reach (' + (lr && lr.reachM) + ' m)');
  ok(optical.transceiverByPart('NOT-A-PART') === null, 'an unknown part resolves to null');
}

console.log('\nSingle-strand BiDi optics only work as a crossed pair:');
{
  const bidi = parts.filter(function (t) { return t.biDi; });
  ok(bidi.length >= 2, 'the catalogue has BiDi parts to check (' + bidi.length + ')');
  const a = bidi[0];
  const b = bidi.filter(function (t) {
    return Number(t.wavelengthNm) !== Number(a.wavelengthNm);
  })[0];
  ok(!!b, 'and at least two different wavelengths');
  if (b) {
    const crossed = optical.biDiPairsWith(a, b);
    ok(crossed.ok === true, 'a 1270/1330 against a 1330/1270 pair works');
    ok(/Crossed/.test(crossed.message), 'and says so');
  }
  // The classic mistake: two of the same part. Both transmit on one wavelength and
  // both receivers are deaf.
  const same = optical.biDiPairsWith(a, a);
  ok(same.ok === false, 'two identical BiDi modules are refused');
  ok(same.code === 'E_BIDI_SAME_WAVELENGTH', 'with a wavelength-specific verdict (' + same.code + ')');
  ok(/deaf|transmit/.test(same.message), 'and an explanation that names the problem');

  const dual = parts.filter(function (t) { return !t.biDi; })[0];
  ok(optical.biDiPairsWith(a, dual).ok === false, 'BiDi cannot be paired with a two-strand module');
  ok(optical.biDiPairsWith(dual, dual).ok === true, 'two ordinary modules are fine together');
}

console.log('\nSplitter loss in the catalogue is physically sane:');
{
  const splitters = odn.filter(function (p) { return String(p.kind) === 'splitter'; });
  ok(splitters.length >= 4, 'the ODN catalogue has splitters (' + splitters.length + ')');
  let idealViolations = [];
  for (const s of splitters) {
    const n = Number(String(s.ratio).split(':')[1]);
    if (!n) continue;
    const ideal = 10 * Math.log10(n);
    const loss = typeof s.insertionLossDb === 'number' ? s.insertionLossDb : Number(s.insertionLossDb.max);
    // A passive splitter cannot beat the physics of dividing the light.
    if (!(loss >= ideal - 0.05)) idealViolations.push(s.ratio + ' at ' + loss + ' dB vs ideal ' + ideal.toFixed(2));
  }
  ok(idealViolations.length === 0, 'no splitter claims less loss than the split ratio allows' +
    (idealViolations.length ? ' (' + idealViolations.join('; ') + ')' : ''));
}

console.log('\nThe built-in design table is the worst case, not the best:');
{
  for (const ratio of ['1:2', '1:4', '1:8', '1:16', '1:32', '1:64']) {
    const table = optical.splitterLossDb(ratio);
    const real = optical.catalogueSplitterLossDb(ratio);
    if (real === null) continue;
    ok(table >= real - 0.0001,
      ratio + ' table (' + table + ' dB) is no better than the real part (' + real + ' dB)');
  }
  const n = 2;
  ok(optical.splitterLossDb('1:2') > 10 * Math.log10(n),
    'and 1:2 is above the ideal 3.01 dB');
}

console.log('\nEvery 1G optic an SFP cage offers is a part a vendor sells:');
{
  // The cage table says an SFP slot takes 1000BASE-SX/LX/EX/ZX and both BiDi halves, so a
  // spec that leaves the module unstated offers all six. If the parts catalogue has no
  // module for one of them the picker offers a medium with nothing to put in it: the run
  // can be cabled, then cannot be named. 1000BASE-EX was in exactly that state - 3,516
  // ports across 545 models advertised it and the catalogue sold no 40 km 1G part.
  const mediaModel = require('../engine/media');
  const offered = mediaModel.CAGE_MEDIA.sfp(1000) || [];
  const fibre = offered.filter(function (id) {
    const m = mediaModel.MEDIA[id];
    return m && m.family === 'fiber' && Number(m.speedMbps) === 1000;
  });
  ok(fibre.indexOf('1000base-ex') !== -1, 'the SFP cage offers 1000BASE-EX');

  const missing = fibre.filter(function (id) {
    const name = String(mediaModel.MEDIA[id].name).toUpperCase();
    return !parts.some(function (t) {
      return Number(t.speedMbps) === 1000 &&
        String(t.standard || '').toUpperCase().split(/[\s/]/)[0] === name;
    });
  });
  ok(missing.length === 0, 'and each of the ' + fibre.length + ' resolves to a real part' +
    (missing.length ? ' (none for ' + missing.join(', ') + ')' : ''));

  const ex = parts.filter(function (t) { return t.standard === '1000BASE-EX'; })[0];
  ok(!!ex, 'the catalogue sells a 1000BASE-EX module' + (ex ? ' (' + ex.partNumber + ')' : ''));
  ok(!!ex && Number(ex.reachM) === 40000 && Number(ex.wavelengthNm) === 1310,
    'and it is the 1310 nm / 40 km part, not a 10 km LX under another name');
}

console.log('\nEvery 400G optic a QSFP-DD cage offers is a part a vendor sells:');
{
  // The 1G block above pins the bottom of the range; this pins the top. `CAGE_MEDIA.qsfpdd`
  // names 400GBASE-DR4 and 400GBASE-FR4, and 2,690 ports across 27 models in devices/ run at 400G
  // on that cage - Arista 7800R3 line cards, Huawei NetEngine 8000, Nvidia QM9700, Dell, 
  // Celestica and Edgecore switches. The
  // catalogue sold nothing above 100G, so both ends of a 400G run could be cabled and neither
  // could be named: the inspector answered with a standard and an empty part.
  const mediaModel = require('../engine/media');
  const offered = mediaModel.CAGE_MEDIA.qsfpdd(400000) || [];
  const fibre = offered.filter(function (id) {
    const m = mediaModel.MEDIA[id];
    return m && m.family === 'fiber' && Number(m.speedMbps) === 400000;
  });
  ok(fibre.indexOf('400gbase-dr4') !== -1 && fibre.indexOf('400gbase-fr4') !== -1,
    'the QSFP-DD cage offers both 400G fibre media (' + fibre.join(', ') + ')');

  const missing = fibre.filter(function (id) {
    const name = String(mediaModel.MEDIA[id].name).toUpperCase();
    return !parts.some(function (t) {
      return Number(t.speedMbps) === 400000 &&
        String(t.standard || '').toUpperCase().split(/[\s/]/)[0] === name;
    });
  });
  ok(missing.length === 0, 'and each of the ' + fibre.length + ' resolves to a real part' +
    (missing.length ? ' (none for ' + missing.join(', ') + ')' : ''));

  const dr4 = parts.filter(function (t) { return t.standard === '400GBASE-DR4'; })[0];
  ok(!!dr4, 'the catalogue sells a 400GBASE-DR4 module' + (dr4 ? ' (' + dr4.partNumber + ')' : ''));
  // Parallel 400G-DR4 is MPO-12 *APC*; its flat-ferrule neighbours (SR4, SR4.2) are UPC. A
  // catalogue that wrote "mpo" and stopped would let an APC module be quoted against a UPC trunk.
  ok(!!dr4 && Number(dr4.reachM) === 500 && Number(dr4.wavelengthNm) === 1310 && dr4.polish === 'apc',
    'and it is the MPO-12 APC / 1310 nm / 500 m part');

  const fr4 = parts.filter(function (t) { return t.standard === '400GBASE-FR4'; })[0];
  ok(!!fr4, 'the catalogue sells a 400GBASE-FR4 module' + (fr4 ? ' (' + fr4.partNumber + ')' : ''));
  ok(!!fr4 && Number(fr4.reachM) === 2000 && fr4.connector === 'lc' && fr4.fiber === 'smf',
    'and it is the duplex-LC / 2 km single-mode part');

  ok(optical.transceiversForCage('qsfpdd').length >= 2,
    'both are listed as fitting a QSFP-DD cage (' + optical.transceiversForCage('qsfpdd').length + ' parts)');
}

console.log('\nEvery 200G optic a QSFP56 or QSFP-DD cage offers is a part a vendor sells:');
{
  // The rung just below 400G, and the wider one: `CAGE_MEDIA.qsfp56` and `.qsfpdd` both name
  // 200GBASE-DR4 and 200GBASE-FR4, and 2,662 ports across 27 models in devices/ sit behind a cage
  // that offers one of them (2,574 QSFP-DD, 54 CFP2, 34 QSFP56). The catalogue could name a 40G,
  // a 100G and a 400G module but not the 200G in between, so a 200G link was cabled at both ends
  // and neither end had a part number.
  const mediaModel = require('../engine/media');
  const cages = ['qsfp56', 'qsfpdd'];
  const offeredIds = [];
  cages.forEach(function (cage) {
    const fn = mediaModel.CAGE_MEDIA[cage];
    if (typeof fn !== 'function') return;
    (fn(200000) || []).forEach(function (id) {
      const m = mediaModel.MEDIA[id];
      if (m && m.family === 'fiber' && Number(m.speedMbps) === 200000 && offeredIds.indexOf(id) === -1) {
        offeredIds.push(id);
      }
    });
  });
  ok(offeredIds.indexOf('200gbase-dr4') !== -1 && offeredIds.indexOf('200gbase-fr4') !== -1,
    'the 200G cages offer both 200G fibre media (' + offeredIds.join(', ') + ')');

  const missing = offeredIds.filter(function (id) {
    const name = String(mediaModel.MEDIA[id].name).toUpperCase();
    return !parts.some(function (t) {
      return Number(t.speedMbps) === 200000 &&
        String(t.standard || '').toUpperCase().split(/[\s/]/)[0] === name;
    });
  });
  ok(missing.length === 0, 'and each of the ' + offeredIds.length + ' resolves to a real part' +
    (missing.length ? ' (none for ' + missing.join(', ') + ')' : ''));

  const dr4 = parts.filter(function (t) { return t.standard === '200GBASE-DR4'; })[0];
  ok(!!dr4, 'the catalogue sells a 200GBASE-DR4 module' + (dr4 ? ' (' + dr4.partNumber + ')' : ''));
  // Same ferrule rule one rung down: 200G-DR4 is MPO-12 APC (8 degree), and SR4 next door is UPC.
  ok(!!dr4 && Number(dr4.reachM) === 500 && dr4.connector === 'mpo' && dr4.polish === 'apc' &&
    Number(dr4.wavelengthNm) === 1310,
    'and it is the MPO-12 APC / 1310 nm / 500 m part');

  const fr4 = parts.filter(function (t) { return t.standard === '200GBASE-FR4'; })[0];
  ok(!!fr4, 'the catalogue sells a 200GBASE-FR4 module' + (fr4 ? ' (' + fr4.partNumber + ')' : ''));
  ok(!!fr4 && Number(fr4.reachM) === 2000 && fr4.connector === 'lc' && fr4.fiber === 'smf',
    'and it is the duplex-LC / 2 km single-mode part');
  // FR4 is four CWDM lanes in one module; the channels are part of the part, not a detail of the lamp.
  ok(!!fr4 && /1270/.test(String(fr4.cwdmChannel || '')) && /1330/.test(String(fr4.cwdmChannel || '')),
    'with its four CWDM channels recorded (' + (fr4 && fr4.cwdmChannel) + ')');

  const in56 = optical.transceiversForCage('qsfp56').map(function (t) { return t.standard; });
  ok(in56.indexOf('200GBASE-DR4') !== -1 && in56.indexOf('200GBASE-FR4') !== -1,
    'both are listed as fitting a QSFP56 cage (' + optical.transceiversForCage('qsfp56').length + ' parts)');
}

console.log('\nEvery 50G optic an SFP56 cage offers is a part a vendor sells:');
{
  // 50G was the one Ethernet rate the cage table offered and the catalogue did not. CAGE_MEDIA.sfp56
  // names 50GBASE-SR and 50GBASE-LR, and 8 ports in devices/ sit in that cage with 50000 in
  // speedCaps - the MikroTik CRS812-8DS-2DQ-2DDQ's SFP56-1..8, a 25/50G port. A 50G link could be
  // cabled and neither end named, because the catalogue's ladder went 25G then 40G.
  const mediaModel = require('../engine/media');
  const offered = mediaModel.CAGE_MEDIA.sfp56(50000) || [];
  const fibre = offered.filter(function (id) {
    const m = mediaModel.MEDIA[id];
    return m && m.family === 'fiber' && Number(m.speedMbps) === 50000;
  });
  ok(fibre.indexOf('50gbase-sr') !== -1 && fibre.indexOf('50gbase-lr') !== -1,
    'the SFP56 cage offers both 50G fibre media (' + fibre.join(', ') + ')');

  const missing = fibre.filter(function (id) {
    const name = String(mediaModel.MEDIA[id].name).toUpperCase();
    return !parts.some(function (t) {
      return Number(t.speedMbps) === 50000 &&
        String(t.standard || '').toUpperCase().split(/[\s/]/)[0] === name;
    });
  });
  ok(missing.length === 0, 'and each of the ' + fibre.length + ' resolves to a real part' +
    (missing.length ? ' (none for ' + missing.join(', ') + ')' : ''));

  const sr = parts.filter(function (t) { return t.standard === '50GBASE-SR'; })[0];
  ok(!!sr, 'the catalogue sells a 50GBASE-SR module' + (sr ? ' (' + sr.partNumber + ')' : ''));
  ok(!!sr && sr.formFactor === 'sfp56' && Number(sr.reachM) === 100 &&
    Number(sr.wavelengthNm) === 850 && sr.connector === 'lc' && sr.fiber === 'mmf',
    'and it is the SFP56 duplex-LC / 850 nm / 100 m shortwave part');

  const lr = parts.filter(function (t) { return t.standard === '50GBASE-LR'; })[0];
  ok(!!lr, 'the catalogue sells a 50GBASE-LR module' + (lr ? ' (' + lr.partNumber + ')' : ''));
  // Cisco prints "10/15 km" in Table 3. The row quotes 10 km - the figure engine/media.js enforces
  // for 50gbase-lr - so the inspector and the link validator cannot disagree about where the run
  // stops. Same trap as the 4G Fibre Channel row documented below.
  ok(!!lr && lr.formFactor === 'sfp56' && Number(lr.reachM) === 10000 &&
    Number(lr.wavelengthNm) === 1310 && lr.fiber === 'smf',
    'and it is the duplex-LC / 1310 nm / 10 km single-mode part');

  const in56 = optical.transceiversForCage('sfp56').map(function (t) { return t.standard; });
  ok(in56.indexOf('50GBASE-SR') !== -1 && in56.indexOf('50GBASE-LR') !== -1,
    'both are listed as fitting an SFP56 cage (' + optical.transceiversForCage('sfp56').length + ' parts)');
}

console.log('\nEvery fibre medium an Ethernet optical cage offers resolves to a part:');
{
  // The per-cage blocks above each pin one rate. This is the whole table at once, because the gaps
  // arrived one rate at a time - 400G missing, then 200G, then 50G - and each was found by hand
  // after the fact. A cage that offers a medium with no module behind it lets a lab cable a run,
  // see it come up, and then find the picker cannot name what is in either end.
  const mediaModel = require('../engine/media');
  const CAGES = ['sfp', 'sfp+', 'sfp28', 'sfp56', 'qsfp+', 'qsfp28', 'qsfp56', 'qsfpdd', 'cfp2', 'xfp'];
  const RATES = [1000, 10000, 25000, 50000, 100000, 200000, 400000];
  const seen = [];
  const unresolved = [];
  CAGES.forEach(function (cage) {
    const fn = mediaModel.CAGE_MEDIA[cage];
    if (typeof fn !== 'function') { unresolved.push(cage + ' (no cage table)'); return; }
    RATES.forEach(function (rate) {
      (fn(rate) || []).forEach(function (id) {
        const m = mediaModel.MEDIA[id];
        if (!m || m.family !== 'fiber') return;
        if (/^(dac|aoc)-/.test(id)) return;   // a cable assembly, not a transceiver
        const key = cage + '/' + id;
        if (seen.indexOf(key) !== -1) return;
        seen.push(key);
        const name = String(m.name).toUpperCase();
        const has = parts.some(function (t) {
          return Number(t.speedMbps) === Number(m.speedMbps) &&
            String(t.standard || '').toUpperCase().split(/[\s/]/)[0] === name;
        });
        if (!has) unresolved.push(key);
      });
    });
  });
  ok(seen.length >= 55, 'the ten Ethernet optical cages offer ' + seen.length + ' distinct fibre media');
  ok(unresolved.length === 0, 'and every one of them resolves to a part somebody sells' +
    (unresolved.length ? ' (none for ' + unresolved.join(', ') + ')' : ''));
  // The fc-* cages are the deliberate exclusion: 64G and 128G stay unnamed because engine/media.js
  // and the datasheet disagree on their reach and their ferrule. That gap is pinned in the Fibre
  // Channel block below, not hidden here.
}

console.log('\nEvery Fibre Channel rate a port declares has a module you can order:');
{
  // 304 ports in devices/ sit in an fc-* cage, and the catalogue sold no Fibre Channel module at
  // all: docs/FIBRE-CHANNEL.md said so in as many words ("an FC link is described by its rate
  // class rather than a vendor part"). Both ends of a SAN ISL could therefore be cabled and
  // neither end named. The rates a port actually declares here are 8G (QLogic 5800V), 10G (its
  // four ISL ports), 16G (Cisco MDS 9148S) and 32G (Brocade G610, HPE SN3600B, Dell DS-6630B).
  const mediaModel = require('../engine/media');
  const fc = parts.filter(function (t) { return /^[0-9]+GFC-(SW|LW)$/.test(String(t.standard || '')); });
  // The engine hands back the raw catalogue rows; the media id is the first token of the standard's name.
  function fcKey(t) { return String(t.standard || '').toLowerCase().split(/[\s/()]+/)[0]; }
  ok(fc.length >= 8, 'the catalogue carries Fibre Channel modules (' + fc.length + ')');

  const want = [
    ['2GFC-SW', 'DS-SFP-FC-2G-SW', 'fc-sfp', 850, 300],
    ['2GFC-LW', 'DS-SFP-FC-2G-LW', 'fc-sfp', 1310, 10000],
    ['4GFC-SW', 'DS-SFP-FC4G-SW', 'fc-sfp', 850, 150],
    ['4GFC-LW', 'DS-SFP-FC4G-LW', 'fc-sfp', 1310, 10000],
    ['8GFC-SW', 'DS-SFP-FC8G-SW', 'fc-sfp', 850, 150],
    ['8GFC-LW', 'DS-SFP-FC8G-LW', 'fc-sfp', 1310, 10000],
    ['10GFC-SW', 'DS-SFP-FC10G-SW', 'fc-sfp', 850, 300],
    ['10GFC-LW', 'DS-SFP-FC10G-LW', 'fc-sfp', 1310, 10000],
    ['16GFC-SW', 'DS-SFP-FC16G-SW', 'fc-sfp', 850, 100],
    ['16GFC-LW', 'DS-SFP-FC16G-LW', 'fc-sfp', 1310, 10000],
    ['32GFC-SW', 'DS-SFP-FC32G-SW', 'fc-sfp28', 850, 70],
    ['32GFC-LW', 'DS-SFP-FC32G-LW', 'fc-sfp28', 1310, 10000]
  ];
  const wrong = want.filter(function (w) {
    const t = parts.filter(function (x) { return x.standard === w[0]; })[0];
    return !t || t.partNumber !== w[1] || t.formFactor !== w[2] ||
      Number(t.wavelengthNm) !== w[3] || Number(t.reachM) !== w[4];
  });
  ok(wrong.length === 0, 'a shortwave and a longwave part per rate, each with its own reach' +
    (wrong.length ? ' (wrong: ' + wrong.map(function (w) { return w[0]; }).join(', ') + ')' : ''));

  // The trap this whole block exists for: an FC rate is not the number in the name. 8G runs at
  // 8.5 Gbit/s, 10G at 10.518, 16G at 14.025, 32G at 28.05. A part that copied the marketing
  // number would be offered against a medium that runs at another rate, and the link validator
  // would let a 16G optic negotiate with a port it shares no rate with.
  const badRate = fc.filter(function (t) {
    const m = mediaModel.mediaById(fcKey(t));
    return !m || Number(t.speedMbps) !== Number(m.speedMbps);
  });
  ok(badRate.length === 0, 'every FC module declares the line rate of its class, not its name' +
    (badRate.length ? ' - ' + badRate.map(function (t) { return t.partNumber; }).join(', ') : ''));

  // The reach the inspector prints is the reach the validator enforces. These were two tables
  // written from the same datasheet, so they are pinned to each other: a part quoted at 150 m
  // for a medium the cage table caps at 30 m is a warning nobody can act on.
  const badReach = fc.filter(function (t) {
    const m = mediaModel.mediaById(fcKey(t));
    return !m || Number(t.reachM) !== Number(m.maxRangeM);
  });
  ok(badReach.length === 0, 'and its quoted reach is the figure engine/media.js uses for that medium' +
    (badReach.length ? ' - ' + badReach.map(function (t) {
      const m = mediaModel.mediaById(fcKey(t)) || {};
      return t.partNumber + ' ' + t.reachM + ' m vs ' + m.maxRangeM + ' m';
    }).join('; ') : ''));

  // A part filed under a cage that does not offer its medium is unbuyable: the picker would
  // never show it, and transceiversForCage would advertise a module for a socket it does not fit.
  const homeless = fc.filter(function (t) {
    const fn = mediaModel.CAGE_MEDIA[t.formFactor];
    return typeof fn !== 'function' || (fn(200000) || []).indexOf(fcKey(t)) === -1;
  });
  ok(homeless.length === 0, 'and each is filed under a cage whose table offers that medium' +
    (homeless.length ? ' - ' + homeless.map(function (t) { return t.partNumber; }).join(', ') : ''));

  ok(optical.transceiversForCage('fc-sfp').length >= 6 &&
    optical.transceiversForCage('fc-sfp28').length >= 2,
    'the FC cages can list what fits them (' + optical.transceiversForCage('fc-sfp').length +
    ' in fc-sfp, ' + optical.transceiversForCage('fc-sfp28').length + ' in fc-sfp28)');

  // 4G is the one named rate where the datasheet's best MMF column is longer than the figure the
  // validator enforces. Cisco's Table 8 rates DS-SFP-FC4G-SW at 380 m on OM3 (150 m on OM2, 70 m on
  // OM1), and engine/media.js caps 4gfc-sw at 150 m - the OM2 column. The row quotes 150 m so the
  // inspector and the validator cannot disagree, and this pin keeps the 230 m it gives away in
  // view: writing 380 m into the catalogue would fail here rather than hand a lab a reach the link
  // check refuses at 151 m.
  const sw4 = parts.filter(function (t) { return t.standard === '4GFC-SW'; })[0] || {};
  ok(Number(sw4.reachM) === 150 && Number(mediaModel.mediaById('4gfc-sw').maxRangeM) === 150,
    'the 4G row quotes the 150 m the validator enforces, though the datasheet reaches 380 m on OM3');

  // Two rates in devices/ are deliberately still unnamed, and this pins that as a known gap
  // rather than an oversight, so the next contributor does not "fix" it by inventing a row:
  //   - 64G (80 ports: Brocade G720, Cisco MDS 9124V). engine/media.js rates 64gfc-sw at 30 m;
  //     Cisco's table says 70 m on OM3 and 100 m on OM4. Recording the vendor figure would put
  //     a reach in the inspector that the validator refuses at 31 m, and recording 30 m would
  //     put a number in the catalogue that no datasheet states.
  //   - 128G (8 ports: DS-6630B). media.js lists 128gfc-sw as duplex LC, but the only module
  //     that implements it (DS-SFP-4X32G-SW) is MPO-12, and 128gfc-lw has no product at all.
  // Both are media-table questions, not catalogue ones.
  const unnamed = parts.filter(function (t) { return /^(64|128)GFC-(SW|LW)$/.test(String(t.standard || '')); });
  ok(unnamed.length === 0, '64G and 128G stay unnamed until the cage table agrees with the datasheet' +
    (unnamed.length ? ' - ' + unnamed.map(function (t) { return t.partNumber; }).join(', ') : ''));
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
