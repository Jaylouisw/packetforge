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

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
