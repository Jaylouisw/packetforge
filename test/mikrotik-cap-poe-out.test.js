'use strict';
// cAP ac, cAP XL ac and cAP LTE12 ax: the vendor names a second socket as the PoE-out port
// and no port on these three sheets could supply power.
//
// Every one of the three quotes its own product page naming the outlet - "PoE-out ports Ether2",
// "PoE out Passive PoE up to 57V" - and every one modelled `eth2` as nothing but a PD socket
// (`poeIn: false`, no `poeOut`). The engine reads ports, not the capability list, so the device
// had no PSE side at all: `show power inline` answered
//
//   % No PoE on cAP ac: no port on this device can supply power
//
// about a board whose page says the opposite, and no downstream device could ever be billed to
// it. Their sibling `devices/mikrotik/capgi-5haxd2haxd.json` (cAP ax) has carried
// `poeOut: true`, `poeOutClass: "passive"` on `eth2` since the same table was read - the three
// sheets below simply never got the same treatment.
const path = require('path');
const { Topology, Simulator, runCommands } = require('../engine');
const { loadCatalog } = require('../devices/registry');

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log('  ok  ' + msg); }
  else { failed++; console.error('  FAIL ' + msg + (detail ? '  [' + detail + ']' : '')); }
}

const catalog = loadCatalog(path.join(__dirname, '..', 'devices')).filter(function (s) { return !s.error; });
function byKey(vendor, model) {
  return catalog.filter(function (s) { return s.vendor === vendor && s.model === model; })[0];
}
function spec(model) { return byKey('mikrotik', model); }
const PSE = 'CX 6000 24G CL4 PoE 4SFP 370W';
const PD = 'RBSXTsqG-5acD';

const ROWS = [
  { file: 'rbcapgi-5acd2nd', model: 'RBcAPGi-5acD2nD', label: 'cAP ac', inlet: 12,
    url: 'https://mikrotik.com/product/cap_ac', total: null },
  { file: 'rbcapgi-5acd2nd-xl', model: 'RBcAPGi-5acD2nD-XL', label: 'cAP XL ac', inlet: 11,
    url: 'https://mikrotik.com/product/cap_xl_ac', total: null },
  { file: 'capgi-5haxd2haxd-eg12-ea', model: 'cAPGi-5HaxD2HaxD&EG12-EA', label: 'cAP LTE12 ax', inlet: 13,
    url: 'https://mikrotik.com/product/cap_lte12_ax', total: 22.8 }
];

ROWS.forEach(function (row) {
  console.log('');
  console.log('== ' + row.label + ' (' + row.model + '): eth2 is the PoE-out socket, and the port says so');

  const s = spec(row.model);
  ok(!!s, row.model + ' is in the catalogue (' + row.file + '.json)');
  if (!s) { return; }

  const eth2 = (s.interfaces || []).filter(function (i) { return i.name === 'eth2'; })[0];
  ok(!!eth2, 'the sheet has an eth2');
  if (!eth2) { return; }
  ok(eth2.poeOut === true, 'eth2 declares poeOut: true (' + JSON.stringify(eth2.poeOut) + ')');
  ok(eth2.poeOutClass === 'passive', 'as a passive PoE outlet (' + JSON.stringify(eth2.poeOutClass) + ')');
  ok(eth2.poeIn === false, 'and it is not a powered device (' + JSON.stringify(eth2.poeIn) + ')');

  console.log('');
  console.log('   No wattage is invented where the page prints none');
  const hw = new Topology().addDevice(s).interfaces.get('eth2').hardware;
  ok(hw.poeOutDeclared === true, 'the port is a declared PSE, not an inferred one');
  ok(hw.poeOut === true && typeof hw.poeOut !== 'number',
    'the port carries no invented watt figure (' + JSON.stringify(hw.poeOut) + ')');
  if (row.total === null) {
    ok(!!s.poe && s.poe.budgetUnknown === true,
      'the sheet marks the output budget unpublishable rather than guessed');
  } else {
    ok(!!s.poe && s.poe.budgetW === row.total,
      'the sheet records the published total output power, ' + row.total + ' W (' +
        JSON.stringify(s.poe && s.poe.budgetW) + ')');
  }

  console.log('');
  console.log('   The console stops denying the socket exists');
  const bare = new Topology();
  const dev = bare.addDevice(s, 'ap');
  dev.name = 'AP1';
  const idle = new Simulator(bare);
  idle.computePoe();
  const text = String(runCommands(dev, bare, idle, ['enable', 'show power inline']).output || '');
  ok(text.indexOf('no port on this device can supply power') === -1,
    'it no longer answers "no port on this device can supply power"');
  ok(/eth2/.test(text), 'and the answer names eth2');
  if (row.total === null) {
    ok(/budget not modelled/i.test(text),
      'saying the ports are reported and the watts are not');
  } else {
    ok(/Available:22\.8\(w\)/.test(text), 'and reports the printed 22.8 W total');
  }

  console.log('');
  console.log('   The inlet is billed once, upstream, at the board figure');
  const t = new Topology();
  const sw = t.addDevice(byKey('aruba', PSE), 'sw1');
  const ap = t.addDevice(s, 'ap1');
  const pd = t.addDevice(byKey('mikrotik', PD), 'pd1');
  t.connect('ap1', 'eth1', 'sw1', '1/1/1');
  t.connect('ap1', 'eth2', 'pd1', 'eth1');
  const sim = new Simulator(t);
  sim.computePoe();
  const swEntry = sim.poe.filter(function (p) { return p.dev === sw.id; })[0];
  ok(!!swEntry && swEntry.used === row.inlet,
    'the upstream PSE spends only the board inlet, ' + row.inlet + ' W (' +
      (swEntry && swEntry.used) + ' W)');
  if (row.total !== null) {
    const apEntry = sim.poe.filter(function (p) { return p.dev === ap.id; })[0];
    ok(!!apEntry && apEntry.budget === row.total,
      'the AP is a PSE with the printed budget (' + (apEntry && apEntry.budget) + ' W)');
    const pdPort = apEntry && apEntry.ports.filter(function (p) { return p.iface === 'eth2'; })[0];
    ok(!!pdPort && pdPort.powered === true && pdPort.draw === 12.95,
      'and it powers the PD on eth2 at its stated draw (' + JSON.stringify(pdPort) + ')');
    ok(pd.poeUnpowered === false, 'so the downstream box is alive');
  } else {
    ok(sim.poe.some(function (p) { return p.dev === ap.id; }) === false,
      'the AP with no published output figure is not billed as a budget');
    ok(pd.poeUnpowered === false,
      'and the downstream box is not declared dead by a budget nobody printed');
  }

  console.log('');
  console.log('   The notes still cite the rows they model');
  ok(s.sourceUrl === row.url, 'the sheet cites its own product page (' + s.sourceUrl + ')');
  ok(String(s.notes).indexOf('"PoE-out ports Ether2"') !== -1, 'notes quote the PoE-out row');
  ok(String(s.notes).indexOf('"PoE out Passive PoE up to 57V"') !== -1, 'and the passive class row');
});

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
