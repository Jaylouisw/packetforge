"use strict";
// The four CX 6200F "4SFP+" rows and the SKU names nobody could search for.
//
// Every other row in the family carries its ordering codes: the 1G-SFP group (S0M81A-S0M85A)
// declares SKU and TAA twin, the 740 W row declares JL728A/JL728B/S0M90A, the 6200M rows carry
// R8Q67A/R8V08A and friends. The four mid-family 4SFP+ rows carried none, and the cost was not
// silence - it was a wrong answer. Their own 1G-SFP siblings describe themselves in prose as
// "the 1G-SFP uplink variant of the JL725A/JL725B panel", so a search for JL725B matched that
// description at rank 5 and returned the 100M/1G SFP box, exactly the one cable the operator
// holding a JL725B was not looking at. S0M86A matched nothing at all.
//
// The names, from HPE's own 6200F "Start Here" guide (Applicable products + regulatory tables):
//
//   JL724A (Aruba-branded)  | JL724B (HPE-branded re-release) | S0M86A (TAA twin)
//   JL725A                  | JL725B                          | S0M87A
//   JL726A                  | JL726B                          | S0M88A
//   JL727A                  | JL727B                          | S0M89A
//
// research/aruba-cx-6200f-4sfp-plus-skus.md holds the evidence and the S0G1xA trap.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { Topology } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  OK   ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}
function section(name) { console.log('\n' + name); }

const QS = 'https://www.hpe.com/us/en/collaterals/collateral.a00059762enw.html';
const SHG = 'https://arubanetworking.hpe.com/techdocs/hardware/switches/6200fm/SHG/6200F/6200F-EN.pdf';
const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function specOf(model) {
  return catalog.filter(function (x) { return x.vendor === 'aruba' && x.model === model; })[0];
}
function ownersOf(sku) {
  const key = String(sku).toLowerCase();
  return catalog.filter(function (s) {
    if (String(s.model || '').toLowerCase() === key) return true;
    return (s.aliases || []).some(function (a) { return String(a).toLowerCase() === key; });
  });
}
const ROWS = [
  { model: 'CX 6200F 24G 4SFP+', a: 'JL724A', b: 'JL724B', taa: 'S0M86A', copper: 24, poe: 0 },
  { model: 'CX 6200F 24G CL4 PoE 4SFP+', a: 'JL725A', b: 'JL725B', taa: 'S0M87A', copper: 24, poe: 370 },
  { model: 'CX 6200F 48G 4SFP+', a: 'JL726A', b: 'JL726B', taa: 'S0M88A', copper: 48, poe: 0 },
  { model: 'CX 6200F 48G CL4 PoE 4SFP+', a: 'JL727A', b: 'JL727B', taa: 'S0M89A', copper: 48, poe: 370 }
];

section('Four rows, each carrying all three of its ordering codes');
ROWS.forEach(function (r) {
  const s = specOf(r.model);
  ok(!!s, r.a + ': ' + r.model + ' is in the catalogue');
  if (!s) return;
  const aliases = s.aliases || [];
  ok(aliases.indexOf(r.a) !== -1, r.a + ': the Aruba-branded SKU is an alias');
  ok(aliases.indexOf(r.b) !== -1, r.b + ': the HPE-branded re-release is an alias of the same panel');
  ok(aliases.indexOf(r.taa) !== -1, r.taa + ': the TAA twin is an alias of the same panel');
  ok(s.sourceUrl === QS, r.a + ': sourceUrl is still the CX 6200 QuickSpecs', s.sourceUrl);
  ok((s.sources || []).indexOf(SHG) !== -1, r.a + ': the sources list the Start Here guide that names the pairs');
  ok((s.sources || []).indexOf(QS) !== -1, r.a + ': and the QuickSpecs');
  ok(String(s.notes || '').indexOf(r.taa) !== -1, r.a + ': the notes quote the SKU the alias comes from');
});

section('The TAA twins belong to the 4SFP+ panels, not to the 4SFP ones');
ROWS.forEach(function (r) {
  ok(ownersOf(r.taa).length === 1, r.taa + ': exactly one catalogue entry claims it', String(ownersOf(r.taa).length));
  const owner = ownersOf(r.taa)[0];
  ok(owner && owner.model === r.model, r.taa + ': and it is ' + r.model, owner && owner.model);
  const sfp = catalog.filter(function (s) {
    return s.vendor === 'aruba' && /4SFP(?!\+)/.test(s.model || '');
  }).filter(function (s) { return (s.aliases || []).indexOf(r.taa) !== -1; });
  ok(sfp.length === 0, r.taa + ': no 4SFP (1G SFP) spec claims it');
});
ok(ownersOf('S0M90A').length === 1 && /4SFP\+/.test(ownersOf('S0M90A')[0].model),
  'S0M90A still lands on the 740 W 4SFP+ row', ownersOf('S0M90A').map(function (s) { return s.model; }).join(', '));

section('The S0G1xA TAA twins stay on the 4SFP spec they were corrected onto');
['S0G13A', 'S0G14A', 'S0G15A', 'S0G16A', 'S0G17A'].forEach(function (sku) {
  const hits = ownersOf(sku);
  ok(hits.length === 1, sku + ': one owner', String(hits.length));
  ok(hits[0] && /4SFP(?!\+)/.test(hits[0].model), sku + ': claimed by a 4SFP (1G SFP) row, not a 4SFP+ row', hits[0] && hits[0].model);
});

section('Identity only: the panels themselves did not move');
ROWS.forEach(function (r) {
  const s = specOf(r.model);
  const t = new Topology();
  const sw = t.addDevice(s, 'SW');
  ok(sw.interfaces.size === r.copper + 4, r.a + ': ' + (r.copper + 4) + ' ports', String(sw.interfaces.size));
  for (let i = 1; i <= r.copper; i++) {
    const p = sw.interfaces.get('1/1/' + i);
    ok(!!p && p.hardware && p.hardware.cage === 'rj45', r.a + ': 1/1/' + i + ' is copper');
  }
  const cages = [];
  for (let i = r.copper + 1; i <= r.copper + 4; i++) cages.push(sw.interfaces.get('1/1/' + i));
  ok(cages.every(function (p) { return p && p.hardware && p.hardware.cage === 'sfp+'; }), r.a + ': four 1/10G SFP+ cages');
  ok(cages.every(function (p) { return JSON.stringify(p.hardware.speedCaps) === '[1000,10000]'; }),
    r.a + ': each cage still declares 1G and 10G', JSON.stringify(cages.map(function (p) { return p.hardware.speedCaps; })));
  if (r.poe) ok(sw.poeBudget === r.poe, r.a + ': PoE budget still ' + r.poe + ' W', String(sw.poeBudget));
  else ok(!sw.poeBudget, r.a + ': still no PoE', String(sw.poeBudget));
});

section('Search: the SKU reaches the box it names (the real search box, in a stub DOM)');
{
  function fakeNode() {
    const base = {
      innerHTML: '', textContent: '', value: '', style: {}, dataset: {},
      classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
      addEventListener: function () {}, removeEventListener: function () {},
      appendChild: function () { return fakeNode(); }, append: function () {},
      setAttribute: function () {}, getAttribute: function () { return null; },
      removeAttribute: function () {}, remove: function () {}, focus: function () {}, click: function () {},
      querySelector: function () { return fakeNode(); }, querySelectorAll: function () { return []; },
      closest: function () { return null; }, parentElement: null, children: []
    };
    return new Proxy(base, {
      get: function (t, k) { return k in t ? t[k] : function () { return fakeNode(); }; },
      set: function (t, k, v) { t[k] = v; return true; }
    });
  }
  const wrap = {
    _html: '', get innerHTML() { return this._html; }, set innerHTML(v) { this._html = v; },
    addEventListener: function () {}, style: {},
    classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
    querySelector: function () { return fakeNode(); }, querySelectorAll: function () { return []; },
    setAttribute: function () {}, getAttribute: function () { return null; }
  };
  const ctx = {
    console: console, setTimeout: setTimeout, clearTimeout: clearTimeout, setInterval: setInterval,
    fetch: function () { return Promise.resolve({ ok: true, json: function () { return Promise.resolve({}); } }); },
    document: { addEventListener: function () {}, querySelector: function () { return wrap; }, querySelectorAll: function () { return []; } },
    window: {},
    PFCanvas: { on: {}, setTopology: function () {}, fitView: function () {}, render: function () {}, setSelected: function () {}, setSelectedLink: function () {}, animateEvents: function () {}, zoomBy: function () {} }
  };
  ctx.window.PFCanvas = ctx.PFCanvas;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8'), ctx, { filename: 'web/app.js' });
  const filterDevices = (ctx.window.__pf || {}).filterDevices;
  ok(typeof filterDevices === 'function', 'the search box exports filterDevices');

  ROWS.forEach(function (r) {
    [r.a, r.b, r.taa].forEach(function (sku) {
      const hits = filterDevices ? filterDevices(sku, catalog, {}) : [];
      ok(hits.length >= 1, sku + ': finds something', String(hits.length));
      ok(hits[0] && hits[0].model === r.model,
        sku + ': finds ' + r.model + ' first, not the sibling that merely mentions it', hits[0] && hits[0].model);
    });
  });
  // The regression this test was written for: a search for the B-revision SKU used to match the
  // 1G-SFP row's description ("the 1G-SFP uplink variant of the JL725A/JL725B panel") and return
  // that box at rank 5, i.e. the wrong uplink group. The row that owns the name must come first.
  const jl725b = filterDevices ? filterDevices('JL725B', catalog, {}) : [];
  const sfpRow = jl725b.filter(function (h) { return /4SFP(?!\+)/.test(h.model || ''); })[0];
  ok(!sfpRow || jl725b.indexOf(sfpRow) > 0, 'the 1G-SFP row no longer outranks the 4SFP+ row for JL725B',
    jl725b.map(function (h) { return h.model; }).join(' | '));
  const s0m88a = filterDevices ? filterDevices('S0M88A', catalog, {}) : [];
  ok(s0m88a.length === 1 && s0m88a[0].model === 'CX 6200F 48G 4SFP+',
    'S0M88A now finds exactly the 48G 4SFP+ row, where it used to find nothing',
    s0m88a.map(function (h) { return h.model; }).join(' | '));
}

console.log(passed + " passed, " + failed + " failed");
if (failed) process.exitCode = 1;
