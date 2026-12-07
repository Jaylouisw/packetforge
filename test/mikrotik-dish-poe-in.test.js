"use strict";
// Eight MikroTik dish CPEs - DynaDish 5/6, DISC Lite5 and Lite5 ac, LDF 2/5/5 ac and the LDF LTE6
// kit - each name one copper socket and nothing else. Three of them spelled poeIn: true, and five
// spelled no poeIn at all. A boolean is not a wattage: the allocator charges a PSE a literal 1 W for
// it, while a silent socket on a ptp box inherits the 12.95 W 802.3af guess (engine/media.js:1124,
// isPoePd() at :1174). Measured 2026-12-07 with an Aruba 370 W PSE on eth1: 67.75 W of demand across
// the eight dishes - 1 W on each of the booleans and 12.95 W on each of the silent sockets.
//
// Each sheet was read again from its own mikrotik.com product table on 2026-12-07. Every one prints
// "Number of DC inputs 1 (PoE-IN)" - no DC jack - so the method-and-voltage row can mean only the one
// copper socket. The printed ceilings are 9, 10, 6, 7, 7, 6, 8 and 6 W: 59 W for the family.
// Four of the eight pages carry the "Discontinued" badge (DynaDish 5, DynaDish 6, DISC Lite5, DISC
// Lite5 ac); the four LDF pages do not. Two inlets are 802.3af/at (DynaDish 5 at 11-60 V, the LTE6
// kit at 12-57 V); the other six are passive, at 10-28 V, 10-30 V or 12-30 V.

const path = require("path");
const { Topology, Simulator } = require("../engine");
const { loadCatalog } = require("../devices/registry");

let passed = 0, failed = 0;
function ok(cond, msg, detail) {
  if (cond) { passed++; console.log("  OK " + msg); }
  else { failed++; console.error("  XX " + msg + (detail ? "  [" + detail + "]" : "")); }
}

const catalog = loadCatalog(path.join(__dirname, "..", "devices")).filter(function (s) { return !s.error; });

const ROWS = [
  { file: "RBDynaDishG-5HacD", model: "RBDynaDishG-5HacD", label: "DynaDish 5", watts: 9, method: "802.3af/at",
    volts: "11-60 V", discontinued: true, url: "https://mikrotik.com/product/RBDynaDishG-5HacDr3",
    powerRow: "\"Max power consumption 9 W\"", ethRow: "\"10/100/1000 Ethernet ports 1\"" },
  { file: "rbdynadishg-6hnd", model: "RBDynaDishG-6HnD", label: "DynaDish 6", watts: 10, method: "Passive PoE",
    volts: "12-30 V", discontinued: true, url: "https://mikrotik.com/product/dynadish_6",
    powerRow: "\"Max power consumption 10 W\"", ethRow: "\"10/100/1000 Ethernet ports 1\"" },
  { file: "rbdisc-5nd", model: "RBDisc-5nD", label: "DISC Lite5", watts: 6, method: "Passive PoE",
    volts: "10-30 V", discontinued: true, url: "https://mikrotik.com/product/rbdisc_5nd",
    powerRow: "\"Max power consumption 6 W\"", ethRow: "\"10/100 Ethernet ports 1\"" },
  { file: "rbdiscg-5acd", model: "RBDiscG-5acD", label: "DISC Lite5 ac", watts: 7, method: "Passive PoE",
    volts: "10-30 V", discontinued: true, url: "https://mikrotik.com/product/disc_lite5_ac",
    powerRow: "\"Max power consumption 7 W\"", ethRow: "\"10/100/1000 Ethernet ports 1\"" },
  { file: "rbldf-2nd", model: "RBLDF-2nD", label: "LDF 2", watts: 7, method: "Passive PoE",
    volts: "10-28 V", discontinued: false, url: "https://mikrotik.com/product/ldf_2",
    powerRow: "\"Max power consumption 7 W\"", ethRow: "\"10/100 Ethernet ports 1\"" },
  { file: "rbldf-5nd", model: "RBLDF-5nD", label: "LDF 5", watts: 6, method: "Passive PoE",
    volts: "10-30 V", discontinued: false, url: "https://mikrotik.com/product/rbldf_5nd",
    powerRow: "\"Max power consumption 6 W\"", ethRow: "\"10/100 Ethernet ports 1\"" },
  { file: "rbldfg-5acd", model: "RBLDFG-5acD", label: "LDF 5 ac", watts: 8, method: "Passive PoE",
    volts: "10-28 V", discontinued: false, url: "https://mikrotik.com/product/ldf_5_ac",
    powerRow: "\"Max power consumption 8 W\"", ethRow: "\"10/100/1000 Ethernet ports 1\"" },
  { file: "rbldfr-r11e-lte6", model: "RBLDFR&R11e-LTE6", label: "LDF LTE6 kit", watts: 6, method: "802.3af/at",
    volts: "12-57 V", discontinued: false, url: "https://mikrotik.com/product/ldf_lte6_kit",
    powerRow: "\"Max power consumption 6 W\"", ethRow: "\"10/100 Ethernet ports 1\"" }
];
const BEFORE = 67.75;

function spec(model) {
  return catalog.filter(function (s) { return s.vendor === "mikrotik" && s.model === model; })[0];
}
function copperKeys(s) {
  return s.interfaces.filter(function (i) { return i.type === "ethernet" && (i.connector || "rj45") === "rj45"; });
}
function copperHardware(dev) {
  return [...dev.interfaces.values()].map(function (i) { return i.hardware; })
    .filter(function (h) { return h && (h.cage === "rj45" || h.cage === "combo"); });
}

let afterTenths = 0;

ROWS.forEach(function (row) {
  console.log("");
  console.log("== " + row.label + " (" + row.model + "): eth1 states " + row.watts + " W");

  const s = spec(row.model);
  ok(!!s, row.model + " is in the catalogue (" + row.file + ".json)");
  if (!s) { return; }

  ok(s.label === row.label, "the label is the one on the product page (" + s.label + ")");
  const copper = copperKeys(s);
  ok(copper.length === 1, "one copper socket (" + copper.length + ")");
  const inlet = copper.filter(function (i) { return i.poeIn !== undefined && i.poeIn !== false; });
  ok(inlet.length === 1, "and it takes power (" + inlet.length + ")");
  ok(inlet.length === 1 && inlet[0].name === "eth1", "it is eth1");
  ok(inlet.length === 1 && inlet[0].poeIn === row.watts,
    "it draws the printed ceiling, " + row.watts + " W (" + JSON.stringify(inlet[0] && inlet[0].poeIn) + ")");
  ok(inlet.length === 1 && typeof inlet[0].poeIn === "number", "as a number, not true - a boolean is not a wattage");

  ok(s.capabilities.indexOf("poe-pd") !== -1, "poe-pd: the socket is a powered device");
  if (row.method === "Passive PoE") {
    ok(s.capabilities.indexOf("passive-poe") !== -1, "passive-poe: the inlet is not an 802.3af negotiation");
    ok(s.capabilities.indexOf("802.3af") === -1, "and it does not claim 802.3af");
  } else {
    ok(s.capabilities.indexOf("802.3af") !== -1, "802.3af: the inlet negotiates");
    ok(s.capabilities.indexOf("802.3at") !== -1, "802.3at: and takes 2-pair class 4");
    ok(s.capabilities.indexOf("passive-poe") === -1, "it does not also claim passive PoE the table never prints");
  }

  ok(s.sourceUrl === row.url, "the sheet cites its own product page (" + s.sourceUrl + ")");
  ok(String(s.notes).indexOf(row.powerRow) !== -1, "notes quote the power row they declare: " + row.powerRow);
  ok(String(s.notes).indexOf("\"Number of DC inputs 1 (PoE-IN)\"") !== -1, "and the DC input row, which counts one inlet");
  ok(String(s.notes).indexOf("\"PoE in " + row.method + "\"") !== -1, "and the method row");
  ok(String(s.notes).indexOf("\"PoE in input Voltage " + row.volts + "\"") !== -1, "and the voltage row");
  ok(String(s.notes).indexOf(row.ethRow) !== -1, "and the ethernet row that proves one socket: " + row.ethRow);

  ok(/Discontinued\.$/.test(String(s.description)) === row.discontinued,
    row.discontinued ? "the page badge is in the description" : "no Discontinued badge is claimed");

  const dev = new Topology().addDevice(s);
  const hw = copperHardware(dev);
  const live = hw.filter(function (h) { return h.poeIn; });
  ok(live.length === 1 && live[0].poeIn === row.watts,
    "the engine derives one drawing copper port at " + row.watts + " W (" +
      hw.map(function (h) { return h.poeIn; }).join(",") + ")");
  ok(hw.filter(function (h) { return h.poeIn === 12.95; }).length === 0,
    "no port carries the inferred 12.95 W 802.3af figure any more");
  ok(hw.filter(function (h) { return h.poeIn === 1; }).length === 0,
    "and none is billed one watt for a boolean");

  afterTenths += Math.round(row.watts * 10);
});

console.log("");
const after = afterTenths / 10;
console.log("The eight sheets together: " + BEFORE + " W of demand became " + after + " W of stated draw");
ok(afterTenths === 590, "the vendor rows add up to 59 W (" + after + ")");

console.log("");
console.log("A PSE is billed the stated draw, not one watt and not the guess:");
const pseSpec = catalog.find(function (s) { return s.vendor === "aruba" && s.model === "CX 6000 24G CL4 PoE 4SFP 370W"; });
ok(!!pseSpec, "the Aruba 370 W reference PSE is in the catalogue");
if (pseSpec) {
  ROWS.forEach(function (row) {
    const s = spec(row.model);
    if (!s) { return; }
    const t = new Topology();
    t.addDevice(pseSpec, "sw1");
    t.addDevice(s, "r1");
    t.connect("r1", "eth1", "sw1", "1/1/1");
    const sim = new Simulator(t);
    sim.computePoe();
    ok(sim.poe[0].used === row.watts,
      row.model + ": the PSE spends " + row.watts + " W on the cable (" + sim.poe[0].used + " W)");
  });
}

console.log("");
console.log("The family is clean, and the boolean census only shrinks:");
const booleanInlets = [];
catalog.forEach(function (s) {
  (s.interfaces || []).forEach(function (i) {
    if (i.poeIn === true) booleanInlets.push(s.vendor + "/" + s.model + " " + i.name);
  });
});
const familyLeft = booleanInlets.filter(function (n) { return /^mikrotik\/(RBDynaDish|RBDisc|RBLDF)/i.test(n); });
ok(familyLeft.length === 0, "not one DynaDish, DISC or LDF sheet spells poeIn: true", familyLeft.join(","));
// A ratchet, not a rule: 15 sockets still spell the boolean (14 MikroTik - the QRT, Sextant and
// SXTsq sheets plus the RB411/RB711 boards, the RB953, the mAP pair, the Wire Cube Pro, the
// L11UG/L23UGSR pair and the two ATLGM LTE models - and the Ubiquiti PowerBeam).
ok(booleanInlets.length <= 15,
  "at most 15 sockets still spell poeIn: true, down from 70 (" + booleanInlets.length + ")",
  booleanInlets.length > 15 ? booleanInlets.slice(0, 5).join(", ") : "");

console.log("");
console.log(passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
