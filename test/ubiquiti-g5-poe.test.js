'use strict';
// The UniFi G5 camera family - seven entries, two ways of getting the watts wrong.
//
// The bullet, dome and Pro spelled `poeIn: 12.95`, the 802.3af Class 3 PD limit - what a PSE may
// offer, not what the camera draws - while their own descriptions already printed 4 W, 5 W and
// 10 W. The Flex, Dome Ultra, Turret Ultra and PTZ spelled no poeIn at all, so
// derivePortHardware() filled every one of them from isPoePd() at the same 12.95 W default: seven
// sockets billed 90.65 W between them.
//
// What Ubiquiti prints, read 2026-12-07 from each model's own tech specs page:
//
//   /unifi/physical-security/uvc-g5-bullet        Max. Power Consumption 4W    Power Method PoE
//   /unifi/physical-security/uvc-g5-dome          Max. Power Consumption 5W    Power Method PoE
//   /unifi/physical-security/uvc-g5-flex          Max. Power Consumption 4W    Power Method PoE
//   /unifi/physical-security/uvc-g5-dome-ultra    Max. Power Consumption 4.2W  Power Method PoE
//   /unifi/physical-security/uvc-g5-turret-ultra  Max. Power Consumption 4W    Power Method PoE
//   /unifi/physical-security/uvc-g5-ptz           Max. Power Consumption 14W   Power Method PoE+
//   /unifi/physical-security/uvc-g5-pro           Max. Power Consumption Device: 10W
//                                                 Device with Enhancer: 12.95W  Power Method PoE
//
// Every page prints "Networking Interface 10/100 MbE RJ45 port". The Pro's 10 W is the
// attachments-free row: the 12.95 W belongs to the optional Vision Enhancer, a separate accessory,
// the same rule the cAP ax and wAP sheets follow.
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
  { model: 'UVC-G5-Bullet', watts: 4, cls: 'PoE', url: 'uvc-g5-bullet' },
  { model: 'UVC-G5-Dome', watts: 5, cls: 'PoE', url: 'uvc-g5-dome' },
  { model: 'UVC-G5-Flex', watts: 4, cls: 'PoE', url: 'uvc-g5-flex' },
  { model: 'UVC-G5-Dome-Ultra', watts: 4.2, cls: 'PoE', url: 'uvc-g5-dome-ultra' },
  { model: 'UVC-G5-Turret-Ultra', watts: 4, cls: 'PoE', url: 'uvc-g5-turret-ultra' },
  { model: 'UVC-G5-PTZ', watts: 14, cls: 'PoE+', url: 'uvc-g5-ptz' },
  { model: 'UVC-G5-Pro', watts: 10, cls: 'PoE', url: 'uvc-g5-pro',
    row: 'Max. Power Consumption Device: 10W' }
];

console.log('The whole G5 family is in the catalogue, one printed 10/100 socket each:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  ok(!!s, c.model + ' is present');
  if (!s) return;
  ok(s.category === 'camera', 'it is a camera (' + s.category + ')');
  const copper = s.interfaces.filter(function (i) {
    return i.type === 'ethernet' && (i.connector || 'rj45') === 'rj45';
  });
  ok(copper.length === 1, 'one copper socket (' + copper.length + ')');
  ok(copper[0] && copper[0].speed === '100M',
    'at 100M, the printed 10/100 MbE RJ45 port (' + (copper[0] || {}).speed + ')');
  ok(s.interfaces.filter(function (i) { return i.poeOut; }).length === 0,
    'and no socket sources power: no G5 camera prints a PoE-out row');
});

console.log('');
console.log('Every inlet states the draw its own sheet prints, not the 802.3af class limit:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const eth = s.interfaces.filter(function (i) { return i.type === 'ethernet'; })[0] || {};
  ok(eth.poeIn === c.watts, c.model + ' draws ' + c.watts + ' W (' + JSON.stringify(eth.poeIn) + ')');
  ok(typeof eth.poeIn === 'number', 'as a number, not true - a boolean is not a wattage');
  ok(eth.poeIn !== CEILING, 'and not the 12.95 W class-3 ceiling');
  ok(s.capabilities.indexOf('poe-pd') !== -1, 'poe-pd is declared (' + s.capabilities.join(',') + ')');
  const row = c.row || ('Max. Power Consumption ' + c.watts + 'W');
  ok(String(s.notes).indexOf(row) !== -1, 'the notes quote the printed "' + row + '" row');
  ok(String(s.notes).indexOf(c.cls) !== -1, 'and the printed "Power Method ' + c.cls + '" row');
  ok(String(s.notes).indexOf('10/100 MbE RJ45 port') !== -1, 'and the port row the speed came from');
  ok(String(s.sourceUrl) === 'https://techspecs.ui.com/unifi/physical-security/' + c.url,
    'sourceUrl is the vendor page it was read from (' + s.sourceUrl + ')');
});

console.log('');
console.log('The Pro states the camera without its optional Vision Enhancer:');
const pro = spec('UVC-G5-Pro');
ok(pro && pro.interfaces[0].poeIn === 10, 'eth0 draws 10 W (' + (pro && pro.interfaces[0].poeIn) + ')');
ok(pro && String(pro.notes).indexOf('Device with Enhancer: 12.95W') !== -1,
  'the notes keep the 12.95 W row the accessory prints, so the 10 W is not read as a dropped figure');

console.log('');
console.log('The engine derives each printed draw on the derived port:');
CASES.forEach(function (c) {
  const s = spec(c.model);
  if (!s) return;
  const dev = new Topology().addDevice(s);
  const hw = [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && h.cage === 'rj45'; });
  ok(hw.length === 1 && hw[0].poeIn === c.watts,
    c.model + ': one drawing copper port at ' + c.watts + ' W (' +
      hw.map(function (h) { return h.poeIn; }).join(',') + ')');
  ok(hw.filter(function (h) { return h.poeIn === CEILING; }).length === 0,
    'no port carries the inferred 12.95 W 802.3af figure any more');
});

console.log('');
console.log('Four low-draw G5s fit a 32 W four-port switch; at the old ceiling only two did:');
const SW = spec('officeconnect-1420-5g-poe-32w');
ok(!!SW, 'HPE OfficeConnect 1420 5G PoE+ 32W is in the catalogue');
if (SW) {
  const FOUR = ['UVC-G5-Turret-Ultra', 'UVC-G5-Flex', 'UVC-G5-Bullet', 'UVC-G5-Dome-Ultra'];
  function wire(specs, label) {
    const t = new Topology();
    const pse = t.addDevice(SW, 'SW1');
    specs.forEach(function (cs, idx) {
      const cam = t.addDevice(cs, label + (idx + 1));
      t.connect(cam.id, 'eth0', pse.id, 'ge' + (idx + 1));
    });
    const sim = new Simulator(t);
    sim.computePoe();
    return sim.poe.filter(function (p) { return p.dev === 'SW1'; })[0];
  }
  const now = wire(FOUR.map(spec), 'N');
  ok(!!now && now.budget === 32, 'the switch budgets 32 W (' + (now && now.budget) + ')');
  ok(now && now.ports.length === 4 && now.ports.every(function (p) { return p.powered; }),
    'all four cameras are powered (' +
      (now ? now.ports.filter(function (p) { return p.powered; }).length : 0) + '/4)');
  ok(now && Math.abs(now.used - 16.2) < 0.001,
    'the switch spends 16.2 W of it (' + (now && now.used) + ')');

  const old = FOUR.map(function (m) {
    const s = JSON.parse(JSON.stringify(spec(m)));
    s.model = s.model + '-CEILING';
    s.interfaces[0].poeIn = CEILING;
    return s;
  });
  const before = wire(old, 'O');
  ok(before && Math.abs(before.used - 25.9) < 0.001,
    'at the old ceiling the same switch funds only two (' + (before && before.used) + ' W used)');
  ok(before && before.ports.filter(function (p) { return !p.powered; }).length === 2,
    'and refuses two of the four ports (' +
      (before ? before.ports.filter(function (p) { return !p.powered; }).length : '?') + ' refused)');
}

console.log('');
console.log('The PTZ needs PoE+: 14 W is past the 12.95 W a Class 3 af link delivers:');
const PTZ = spec('UVC-G5-PTZ');
ok(PTZ && PTZ.interfaces[0].poeIn > CEILING,
  'its 14 W is above the af PD budget (' + (PTZ && PTZ.interfaces[0].poeIn) + ' W)');
ok(PTZ && PTZ.capabilities.indexOf('802.3at') !== -1, 'and the sheet declares 802.3at');
const PRO24 = spec('USW-Pro-24-PoE');
ok(!!PRO24, 'USW-Pro-24-PoE is in the catalogue');
if (PTZ && PRO24) {
  const t = new Topology();
  const pse = t.addDevice(PRO24, 'SW1');
  const cam = t.addDevice(PTZ, 'PTZ');
  const outlet = [...pse.interfaces.values()].filter(function (p) { return p.hardware.poeOut >= 14; })[0];
  ok(!!outlet, 'it has an outlet of at least 14 W');
  if (outlet) {
    t.connect(cam.id, 'eth0', pse.id, outlet.name);
    const sim = new Simulator(t);
    sim.computePoe();
    const row = sim.poe.filter(function (r) { return r.dev === 'SW1'; })[0];
    const pd = row && row.ports.filter(function (x) { return x.pd === cam.id; })[0];
    ok(!!pd && pd.powered, 'the PTZ powers from it');
    ok(!!pd && pd.draw === 14, 'drawing the printed 14 W (' + (pd && pd.draw) + ')');
  }
}

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
