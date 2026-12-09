'use strict';
// nat.js -- NAT (Network Address Translation) model.
//
// Three flavours, mirroring what `ip nat inside source` can express on a
// router:
//   static  -- fixed one-to-one insideLocal <-> insideGlobal, both directions
//   dynamic -- an inside local takes the first free address of a global pool
//   pat     -- many inside locals overload one global address, told apart by
//              source port (NAT overload)
//
// Everything here is pure data + pure functions: no I/O, no console, no timers.
// A `table` is a plain object the caller owns; translateOutbound() and friends
// mutate the table on purpose (accumulating translations is the whole point)
// but they NEVER mutate the packet they are handed -- every result carries a
// new object. Steps are caller-supplied logical ticks, never Date.now(), so a
// simulation replays identically.
//
// Rule shape (see normalizeRule):
//   { type: 'static'|'dynamic'|'pat',
//     insideLocal:  '192.168.1.10' | '192.168.1.0/24' | 'x-y' | 'any',
//     insideGlobal: '203.0.113.5'  | pool spec (dynamic only),
//     protocol:     'tcp'|'udp'|'icmp'|'any'|number,
//     port:         number|null,
//     acl:          null | address spec(s) | opaque ACL name }
//
// `port` on a static rule pins the translated port (port forwarding) and is
// required by neither direction; a rule without it forwards every port.
//
// `acl` is either an address/subnet allow-list, evaluated here against the
// inside local address, or an opaque ACL name. A name is not something this
// module can evaluate -- the simulator's ACL stage runs before NAT -- so an
// entry that does not parse as an address is ignored rather than denying
// everything.

const net = require('./net');

const NAT_TYPES = {
  STATIC: 'static',
  DYNAMIC: 'dynamic',
  PAT: 'pat'
};

const TYPES = [NAT_TYPES.STATIC, NAT_TYPES.DYNAMIC, NAT_TYPES.PAT];

// PAT allocates source ports upwards from 1024; 0-1023 stays reserved.
const FIRST_PORT = 1024;
const LAST_PORT = 65535;

// How many addresses a pool spec may enumerate, so a typo like
// '10.0.0.0/8' cannot walk four billion hosts.
const MAX_POOL = 1024;

// Default translation ageing, in caller-supplied steps (one step == one second in the simulator).
//
// Cisco's command reference for `ip nat translation (timeout)` gives the defaults per protocol:
//   icmp-timeout 60 s, udp-timeout 300 s, tcp-timeout 86400 s, and the general `timeout` 86400 s
// (https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr/command/ipaddr-cr-book/ipaddr-i4.html).
// The IE9300 configuration guide states the same three headline values in prose - established TCP
// 24 hours, UDP 5 minutes, ICMP 1 minute
// (https://www.cisco.com/c/en/us/td/docs/switches/lan/cisco_ie9300/software/17_7/ip-addressing-config-ie93xx/g-ie93xx-l3-nat/t-config-address-translation-timeouts.html).
// This model used to hold TCP for one hour and everything else for five minutes, which is neither
// value. `default` is the general 24-hour timeout for protocols with no override.
//
// `dns` is the fourth value the same reference publishes (`dns-timeout`, default 60 s), and it is not a
// protocol: it is the timer for a **DNS translation** - a UDP entry in the port-translation table whose
// destination is the DNS ALG's port. The command reference's usage guidelines draw the contrast the model
// needs, in one sentence: "Non-DNS UDP translations time out after 5 minutes, and DNS times out in 1 minute"
// (same page). The ALG is on as soon as NAT is configured - "The DNS ALG feature is enabled as soon as NAT
// is configured on the device", Cisco Security Advisory cisco-sa-alg-dos-hbBS7SZE - so the 1-minute timer is
// the one in force for a query unless someone disables it.
//
// What is deliberately *not* modelled: a DNS flow whose payload is rewritten (this engine translates
// addresses, never DNS records), the TCP side of the ALG (`ip nat service dns tcp`), and a non-default ALG
// port (`ip nat service dns udp port <n>`). research/nat-dns-translation-timeout.md says what would settle
// each one.
// FIN/RST and SYN shortening (60 s) are still not modelled; see research/nat-default-timeouts.md.
const DEFAULT_TIMEOUTS = { icmp: 60, udp: 300, tcp: 86400, dns: 60, default: 86400 };

// The DNS ALG's default port. `ip nat service dns udp` takes a `port port-number` to move it, and this
// console has no `ip nat service`, so 53 is the only value that can be in force here.
const DNS_ALG_PORT = 53;

const PROTO_BY_NUMBER = {
  1: 'icmp', 6: 'tcp', 17: 'udp', 47: 'gre', 50: 'esp', 51: 'ah', 58: 'icmpv6'
};

const KNOWN_PROTOCOLS = [
  'any', 'tcp', 'udp', 'icmp', 'igmp', 'gre', 'esp', 'ah', 'icmpv6'
];

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------

function err(code, message) {
  return { code: code, message: message };
}

function isObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function ipValue(ip) {
  try {
    return net.ipToInt(ip);
  } catch (e) {
    return null;
  }
}

function validIp(ip) {
  return ipValue(ip) !== null;
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  if (!isFinite(n)) return null;
  return n;
}

function portOf(v) {
  const n = numOrNull(v);
  if (n === null) return null;
  return Math.floor(n);
}

function stepOf(step) {
  const n = numOrNull(step);
  return n === null ? 0 : n;
}

function str(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function normalizeProtocol(v) {
  if (v === null || v === undefined || v === '') return 'any';
  if (typeof v === 'number') return PROTO_BY_NUMBER[v] || String(v);
  const s = String(v).trim().toLowerCase();
  if (s === '') return 'any';
  if (s === 'all' || s === 'ip') return 'any';
  if (/^\d+$/.test(s)) return PROTO_BY_NUMBER[Number(s)] || s;
  return s;
}

function protocolMatches(a, b) {
  const x = normalizeProtocol(a);
  const y = normalizeProtocol(b);
  if (x === 'any' || y === 'any') return true;
  return x === y;
}

function hasPorts(proto) {
  const p = normalizeProtocol(proto);
  return p === 'tcp' || p === 'udp';
}

// Parse an address spec into a matcher descriptor.
// kind: 'any' | 'host' | 'subnet' | 'range' | 'invalid'
function parseSpec(spec) {
  const s = str(spec);
  if (s === '' || s.toLowerCase() === 'any') return { kind: 'any', text: 'any' };

  if (s.indexOf('/') !== -1) {
    const parts = s.split('/');
    const ip = parts[0].trim();
    const mask = parts.slice(1).join('/').trim();
    if (!validIp(ip) || mask === '') return { kind: 'invalid', text: s };
    try {
      // Keep the mask as a dotted string: networkOf()/maskToInt() take a mask
      // spec, not a mask integer.
      const dotted = net.intToIp(net.maskToInt(mask));
      return {
        kind: 'subnet',
        ip: ip,
        mask: dotted,
        network: net.networkOf(ip, dotted),
        text: s
      };
    } catch (e) {
      return { kind: 'invalid', text: s };
    }
  }

  if (s.indexOf('-') !== -1) {
    const parts = s.split('-');
    const a = parts[0].trim();
    const b = parts.slice(1).join('-').trim();
    if (!validIp(a) || !validIp(b)) return { kind: 'invalid', text: s };
    const lo = net.ipToInt(a);
    const hi = net.ipToInt(b);
    if (lo > hi) return { kind: 'invalid', text: s };
    return { kind: 'range', lo: lo, hi: hi, text: s };
  }

  if (validIp(s)) return { kind: 'host', ip: s, text: s };
  return { kind: 'invalid', text: s };
}

function specContains(spec, ip) {
  const p = (isObject(spec) && spec.kind) ? spec : parseSpec(spec);
  if (p.kind === 'any') return true;
  if (p.kind === 'host') return p.ip === str(ip);
  if (p.kind === 'subnet') {
    if (!validIp(ip)) return false;
    return net.networkOf(ip, p.mask) === p.network;
  }
  if (p.kind === 'range') {
    const n = ipValue(ip);
    if (n === null) return false;
    return n >= p.lo && n <= p.hi;
  }
  return false;
}

// An allow-list of inside locals. Opaque entries (an ACL name, not an
// address) are skipped: an allow-list with no address at all allows.
function aclAllows(acl, ip) {
  if (acl === null || acl === undefined || acl === '') return true;
  const list = Array.isArray(acl) ? acl : [acl];
  let sawAddress = false;
  for (const entry of list) {
    const spec = parseSpec(entry);
    if (spec.kind === 'invalid') continue;
    sawAddress = true;
    if (specContains(spec, ip)) return true;
  }
  return !sawAddress;
}

// Enumerate the global addresses of a pooling rule (dynamic NAT only).
function poolGlobals(spec) {
  const out = [];
  const parts = str(spec).split(/[,\s]+/);
  for (const part of parts) {
    if (!part) continue;
    const p = parseSpec(part);
    if (p.kind === 'host') out.push(p.ip);
    else if (p.kind === 'range') {
      for (let n = p.lo; n <= p.hi && out.length < MAX_POOL; n++) out.push(net.intToIp(n));
    } else if (p.kind === 'subnet') {
      const prefix = net.prefixOf(p.mask);
      const total = Math.pow(2, 32 - prefix);
      const first = prefix >= 31 ? p.network : p.network + 1;
      const last = prefix >= 31 ? p.network + total - 1 : p.network + total - 2;
      for (let n = first; n <= last && out.length < MAX_POOL; n++) out.push(net.intToIp(n));
    }
  }
  return out;
}

function copyPacket(pkt) {
  const p = isObject(pkt) ? pkt : {};
  return Object.assign({}, p);
}

// ---------------------------------------------------------------------------
// rule normalisation + validation
// ---------------------------------------------------------------------------

// Total function: never throws, and never "fixes" a value that validateRule
// wants to complain about (a bad type stays as the caller's raw string, a bad
// port becomes null). Rules that omit `type` are inferred: host -> host is a
// static one-to-one, anything else is overload.
function normalizeRule(spec) {
  const s = isObject(spec) ? spec : {};

  const rawType = str(s.type).toLowerCase();
  let type = rawType;
  if (!type) {
    const local = parseSpec(s.insideLocal);
    const global = parseSpec(s.insideGlobal);
    type = (local.kind === 'host' && global.kind === 'host')
      ? NAT_TYPES.STATIC
      : NAT_TYPES.PAT;
  }

  let insideLocal = str(s.insideLocal);
  if (!insideLocal && type === NAT_TYPES.PAT) insideLocal = 'any';

  let acl = null;
  if (Array.isArray(s.acl)) {
    acl = s.acl.map(function (v) { return str(v); }).filter(function (v) { return v !== ''; });
    if (!acl.length) acl = null;
  } else if (s.acl !== undefined && s.acl !== null && str(s.acl) !== '') {
    acl = str(s.acl);
  }

  return {
    type: type,
    insideLocal: insideLocal,
    insideGlobal: str(s.insideGlobal),
    protocol: normalizeProtocol(s.protocol),
    port: portOf(s.port),
    acl: acl
  };
}

// Verdict: { ok, errors: [{ code, message }] }. Codes are stable strings the
// CLI and the UI switch on:
//   E_RULE_INVALID, E_RULE_TYPE, E_LOCAL_SPEC, E_LOCAL_NOT_HOST,
//   E_GLOBAL_SPEC, E_GLOBAL_NOT_HOST, E_SAME_ADDRESS, E_PROTOCOL,
//   E_PORT_RANGE, E_PORT_PROTOCOL, E_ACL
function validateRule(rule) {
  const errors = [];

  if (!isObject(rule)) {
    errors.push(err('E_RULE_INVALID', 'A NAT rule must be an object.'));
    return { ok: false, errors: errors };
  }

  const r = normalizeRule(rule);

  if (TYPES.indexOf(r.type) === -1) {
    errors.push(err('E_RULE_TYPE',
      'NAT type "' + str(rule.type) + '" is not one of static, dynamic or pat.'));
  }

  const local = parseSpec(rule.insideLocal);
  if (local.kind === 'invalid') {
    errors.push(err('E_LOCAL_SPEC',
      'insideLocal "' + local.text + '" is not an IPv4 host, subnet, range or any.'));
  } else if (local.kind === 'any' && r.type !== NAT_TYPES.PAT) {
    errors.push(err('E_LOCAL_SPEC',
      'insideLocal is required for a ' + r.type + ' rule (only pat may say any).'));
  } else if (r.type === NAT_TYPES.STATIC && local.kind !== 'host') {
    errors.push(err('E_LOCAL_NOT_HOST',
      'A static rule maps one host: insideLocal "' + local.text + '" must be a single address.'));
  }

  const global = parseSpec(rule.insideGlobal);
  if (global.kind === 'invalid') {
    errors.push(err('E_GLOBAL_SPEC',
      'insideGlobal "' + global.text + '" is not an IPv4 host, subnet, range or any.'));
  } else if (global.kind === 'any') {
    errors.push(err('E_GLOBAL_SPEC', 'insideGlobal is required: a translation needs a global address.'));
  } else if (r.type !== NAT_TYPES.DYNAMIC && global.kind !== 'host') {
    errors.push(err('E_GLOBAL_NOT_HOST',
      'A ' + r.type + ' rule overloads one address: insideGlobal "' + global.text +
      '" must be a single host (pools are for dynamic rules).'));
  }

  if (local.kind === 'host' && global.kind === 'host' && local.ip === global.ip) {
    errors.push(err('E_SAME_ADDRESS',
      'insideLocal and insideGlobal are both ' + local.ip + '; that rule translates nothing.'));
  }

  const proto = normalizeProtocol(rule.protocol);
  if (KNOWN_PROTOCOLS.indexOf(proto) === -1 && !/^\d+$/.test(proto)) {
    errors.push(err('E_PROTOCOL',
      'protocol "' + str(rule.protocol) + '" is not tcp, udp, icmp, any or a protocol number.'));
  }

  const rawPort = rule.port;
  if (rawPort !== undefined && rawPort !== null && rawPort !== '') {
    const n = numOrNull(rawPort);
    if (n === null || Math.floor(n) !== n || n < 1 || n > LAST_PORT) {
      errors.push(err('E_PORT_RANGE',
        'port "' + str(rawPort) + '" must be a whole number from 1 to ' + LAST_PORT + '.'));
    } else if (!hasPorts(proto)) {
      errors.push(err('E_PORT_PROTOCOL',
        'port ' + n + ' needs a port-bearing protocol (tcp or udp), not ' + proto + '.'));
    }
  }

  if (rule.acl !== undefined && rule.acl !== null && !Array.isArray(rule.acl) &&
      typeof rule.acl !== 'string' && typeof rule.acl !== 'number') {
    errors.push(err('E_ACL', 'acl must be a name string, an address or an array of them.'));
  }

  return { ok: errors.length === 0, errors: errors };
}

// ---------------------------------------------------------------------------
// translation table
// ---------------------------------------------------------------------------

function createNatTable() {
  // `counters` is the `Hits:` / `Misses:` pair of `show ip nat statistics`. It lives on the table rather than
  // being summed from the rows because a row that has aged out takes its own `hits` with it, and a box keeps
  // the pair since boot (`clear ip nat statistics` is the only thing that resets it, and this console has no
  // such command). research/nat-hits-misses.md.
  return { rules: [], translations: [], nextPort: FIRST_PORT, counters: { hits: 0, misses: 0 } };
}

function ensureTable(table) {
  const t = isObject(table) ? table : createNatTable();
  if (!Array.isArray(t.rules)) t.rules = [];
  if (!Array.isArray(t.translations)) t.translations = [];
  const p = numOrNull(t.nextPort);
  if (p === null || p < FIRST_PORT || p > LAST_PORT) t.nextPort = FIRST_PORT;
  if (!isObject(t.counters)) t.counters = { hits: 0, misses: 0 };
  if (numOrNull(t.counters.hits) === null) t.counters.hits = 0;
  if (numOrNull(t.counters.misses) === null) t.counters.misses = 0;
  return t;
}

// ---------------------------------------------------------------------------
// `Hits:` / `Misses:`, the pair a box prints under its two interface lines
// ---------------------------------------------------------------------------
//
// Two counters, one line - `Hits: 0  Misses: 0`, two spaces between them, which is how every intact capture
// prints it (12.4T, IOS XE 16/17, the Cat8000 note, Cisco's 221481) and how this console now prints it.
//
//  * A hit is a packet on the inside-to-outside path whose lookup found a translation already in the table.
//  * A miss is a packet on that path that matched a rule and found no entry, so the box had to try to create
//    one - whether or not it managed to.
//
// The words are the 12.4T field list's own: "the number of times the software does a translations table lookup
// and finds an entry" and "the number of times the software does a translations table lookup, fails to find an
// entry, and must try to create one" (Monitoring and Maintaining NAT, IOS 12.4T). The Cat8000 note restates
// them for the datapath - "Hits: the number of packets that matched an existing NAT translation entry",
// "Misses: the number of packets that did not match an existing NAT translation entry at lookup time. In
// dynamic NAT/PAT, this commonly occurs on the first packet of a new flow before the translation is created" -
// so the unit is the packet, not the rule and not the flow.
//
// That the creating packet is a miss rather than a hit is what makes the pair explain a ping, and it is read
// off the one capture whose arithmetic can be checked end to end. Cisco's troubleshooting note pings five
// times through one dynamic rule and reads `Hits: 4  Misses: 1` - four echoes found the entry the first one
// created - and after a second, answered ping of five it reads `Hits: 9  Misses: 1`
// (https://www.cisco.com/c/en/us/support/docs/ip/network-address-translation-nat/221481-8605-13.html). Five
// echoes per ping, five more hits, one miss in all.
//
// Two consequences of that capture this model follows, and they are inferences, not statements a field list
// makes:
//
//  * The return direction is not counted. Those two pings are ten echoes and, once Router 7 can answer, five
//    replies - fifteen translated packets - and the counter moved from 4 to 9: five. Counting the lookup a
//    returning packet makes would read 14. `translateInbound()` therefore touches entries for ageing but
//    counts nothing, and a box here whose only traffic is an outside-initiated session to a static port
//    forward reads `Hits: 0`. No capture was found either way on that shape; the note marks it open.
//  * A static row never misses. A static row is configuration, so the first packet through a static rule
//    finds it - both verification guides capture `Hits: 0  Misses: 0` on a box holding one static rule and no
//    traffic, where a dynamic rule in the same state reads the same pair but has no row at all.

// Count one hit or one miss on the table's cumulative pair. Called from the data path only - the views read
// these numbers, they never move them.
function bumpCounter(table, which) {
  const t = ensureTable(table);
  const c = t.counters;
  c[which] = (numOrNull(c[which]) || 0) + 1;
  return c[which];
}

function statisticsCounters(table) {
  const t = ensureTable(table);
  return { hits: numOrNull(t.counters.hits) || 0, misses: numOrNull(t.counters.misses) || 0 };
}

// The line itself, beside the rule that decides the numbers - the same shape `formatStatisticsTotal()` keeps.
function formatStatisticsCounters(table) {
  const c = statisticsCounters(table);
  return 'Hits: ' + c.hits + '  Misses: ' + c.misses;
}

function ruleShape(raw) {
  return isObject(raw) ? normalizeRule(raw) : normalizeRule({});
}

function nextEntryId(table) {
  let max = 0;
  for (const e of table.translations) {
    if (typeof e.id === 'number' && e.id > max) max = e.id;
  }
  return max + 1;
}

function touch(entry, step) {
  entry.lastStep = step;
  entry.hits = (typeof entry.hits === 'number' ? entry.hits : 0) + 1;
}

// ---------------------------------------------------------------------------
// lookup + ageing
// ---------------------------------------------------------------------------

// Find the translation an inbound packet belongs to. `globalPort` may be null
// (a port-less protocol), in which case the first entry on that global address
// wins; `protocol` limits the match, with 'any' as a wildcard on either side.
function lookupTranslation(table, query) {
  const q = isObject(query) ? query : {};
  const t = isObject(table) ? table : {};
  const list = Array.isArray(t.translations) ? t.translations : [];

  const globalIp = str(q.globalIp);
  if (!globalIp) return null;
  const globalPort = portOf(q.globalPort);
  const proto = normalizeProtocol(q.protocol);

  for (const e of list) {
    if (str(e.insideGlobal) !== globalIp) continue;
    if (!protocolMatches(e.protocol, proto)) continue;
    // An entry with no port translation (static, or dynamic NAT) is keyed by
    // the global address alone, so a port in the query cannot rule it out.
    const ep = (e.globalPort === null || e.globalPort === undefined)
      ? null
      : portOf(e.globalPort);
    if (globalPort !== null && ep !== null && ep !== globalPort) continue;
    return e;
  }
  return null;
}

// Which timer a translation is held to. `dstPort` is optional and names the *kind* of entry, not a second
// protocol: a UDP entry whose destination is the DNS ALG's port is a DNS translation and takes `dns-timeout`.
// The caller decides whether a destination port is meaningful here - on a port-translated entry it is part of
// the key, so it is the entry's own fact; on a simple dynamic entry it is only the first flow's port, and
// passing it would let one packet's destination decide how long an address-sharing entry lives.
function timeoutKind(proto, dstPort) {
  const p = normalizeProtocol(proto);
  if (p === 'udp' && portOf(dstPort) === DNS_ALG_PORT) return 'dns';
  return p;
}

function timeoutFor(timeouts, proto, dstPort) {
  const p = timeoutKind(proto, dstPort);
  const from = function (o) {
    if (!isObject(o)) return null;
    if (typeof o[p] === 'number' && isFinite(o[p])) return o[p];
    if (typeof o.default === 'number' && isFinite(o.default)) return o.default;
    return null;
  };
  const v = from(timeouts);
  if (v !== null) return v;
  if (typeof DEFAULT_TIMEOUTS[p] === 'number') return DEFAULT_TIMEOUTS[p];
  return DEFAULT_TIMEOUTS.default;
}

// Age out dynamic and pat translations that have been idle for their protocol
// timeout. Static rules are configuration, not state, so they never expire.
// Returns how many entries were removed.
function expireTranslations(table, timeouts, step) {
  const t = isObject(table) ? table : null;
  if (!t || !Array.isArray(t.translations)) return 0;
  const now = stepOf(step);
  const keep = [];
  let removed = 0;

  for (const e of t.translations) {
    if (e.type === NAT_TYPES.STATIC) { keep.push(e); continue; }
    // The destination port is read on a port-translated entry only. That is the entry the vendor's sentence
    // is about - "When port translation is configured, each entry contains more information about the traffic
    // that is using the translation" - and it is the only entry whose `dstPort` is part of its identity.
    const limit = timeoutFor(timeouts, e.protocol, e.type === NAT_TYPES.PAT ? e.dstPort : null);
    const last = numOrNull(e.lastStep);
    const idle = now - (last === null ? 0 : last);
    if (isFinite(limit) && idle >= limit) { removed++; continue; }
    keep.push(e);
  }

  t.translations = keep;
  return removed;
}

// ---------------------------------------------------------------------------
// port allocation (PAT)
// ---------------------------------------------------------------------------

function allocPort(table, globalIp, protocol) {
  const proto = normalizeProtocol(protocol);
  const used = {};

  for (const e of table.translations) {
    if (str(e.insideGlobal) !== globalIp) continue;
    if (!protocolMatches(e.protocol, proto)) continue;
    const p = portOf(e.globalPort);
    if (p !== null) used[p] = true;
  }
  // Static port-forwarding rules reserve their global port too.
  for (const raw of table.rules) {
    const r = ruleShape(raw);
    if (r.type !== NAT_TYPES.STATIC) continue;
    if (r.insideGlobal !== globalIp || r.port === null) continue;
    if (!protocolMatches(r.protocol, proto)) continue;
    used[r.port] = true;
  }

  const span = LAST_PORT - FIRST_PORT + 1;
  const start = table.nextPort;
  for (let i = 0; i < span; i++) {
    const port = FIRST_PORT + (((start - FIRST_PORT) + i) % span);
    if (!used[port]) {
      table.nextPort = port >= LAST_PORT ? FIRST_PORT : port + 1;
      return port;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// outbound (inside -> outside)
// ---------------------------------------------------------------------------

function findStaticOutbound(rules, p, proto) {
  let fallback = null;
  for (const raw of rules) {
    const r = ruleShape(raw);
    if (r.type !== NAT_TYPES.STATIC) continue;
    if (r.insideLocal !== str(p.srcIp)) continue;
    if (!protocolMatches(r.protocol, proto)) continue;
    if (!aclAllows(r.acl, p.srcIp)) continue;
    if (r.port === null) {
      if (!fallback) fallback = r;
      continue;
    }
    const sp = portOf(p.srcPort);
    if (sp !== null && sp === r.port) return r;
  }
  return fallback;
}

function findStaticInbound(rules, p, proto) {
  let fallback = null;
  for (const raw of rules) {
    const r = ruleShape(raw);
    if (r.type !== NAT_TYPES.STATIC) continue;
    if (r.insideGlobal !== str(p.dstIp)) continue;
    if (!protocolMatches(r.protocol, proto)) continue;
    if (r.port === null) {
      if (!fallback) fallback = r;
      continue;
    }
    const dp = portOf(p.dstPort);
    if (dp !== null && dp === r.port) return r;
  }
  return fallback;
}

// The row a static rule already holds, or null. Both callers ask this one function - the data path when a
// packet from a static host arrives, and `seedStaticTranslations()` when a view is read - so "this rule has a
// row" cannot mean two things.
function findStaticEntry(table, rule) {
  const pin = rule.port;
  for (const e of table.translations) {
    if (e.type !== NAT_TYPES.STATIC) continue;
    if (e.insideLocal !== rule.insideLocal) continue;
    if (e.insideGlobal !== rule.insideGlobal) continue;
    if (portOf(e.globalPort) !== pin) continue;
    return e;
  }
  return null;
}

// One static row: the translation a static rule describes, and no outside half - a box calls it the half
// translation and prints it `--- 172.16.10.10 192.168.1.100 --- ---`.
function staticEntryFor(table, rule, now) {
  return {
    id: nextEntryId(table),
    type: NAT_TYPES.STATIC,
    protocol: normalizeProtocol(rule.protocol),
    insideLocal: rule.insideLocal,
    insideGlobal: rule.insideGlobal,
    localPort: rule.port,
    globalPort: rule.port,
    dstIp: null,
    dstPort: null,
    createdStep: now,
    lastStep: now,
    hits: 0
  };
}

function recordStatic(table, rule, now) {
  let entry = findStaticEntry(table, rule);
  if (!entry) {
    entry = staticEntryFor(table, rule, now);
    table.translations.push(entry);
  }
  touch(entry, now);
  return entry;
}

// A static translation is configuration, not state: a box builds the row when the rule is entered, and lists it
// before a single packet has crossed. `recordStatic()` only made the row on the first packet, so a box with one
// static rule and no traffic answered `No translations: no packet needing NAT has crossed` and counted zero - a
// claim about traffic where the truth was a rule. Cisco's Catalyst 9000 NAT guide labels that row
// "static NAT translation added as a result of the configuration" and says of its own capture "It is expected
// to see half of a translation with static NAT when there is no active flow translated", with `Hits: 0`
// (https://www.cisco.com/c/en/us/support/docs/switches/catalyst-9300-series-switches/217419-configure-and-verify-nat-on-catalyst-900.html).
// The same guide says the opposite of its dynamic rule - "with dynamic NAT it does not create any entries with
// only the configuration" - so only a static rule is seeded here.
// Returns how many rows were added.
function seedStaticTranslations(table, now) {
  const tbl = ensureTable(table);
  let added = 0;
  for (const raw of tbl.rules) {
    const r = ruleShape(raw);
    if (r.type !== NAT_TYPES.STATIC) continue;
    if (findStaticEntry(tbl, r)) continue;
    tbl.translations.push(staticEntryFor(tbl, r, now));
    added++;
  }
  return added;
}

// The flow a PAT entry is keyed on: the full inside-to-outside 5-tuple
// (protocol, inside address, inside port, destination address, destination
// port) plus the global address the pool picked. Leaving the inside port out
// collapsed every connection from one host to the same destination onto a
// single global port, so replies for the second socket were delivered to the
// first (#54).
function flowKeyOf(insideLocal, srcPort, dstIp, dstPort, proto, insideGlobal) {
  return [proto, str(insideLocal), portOf(srcPort), str(dstIp), portOf(dstPort),
    str(insideGlobal)].join('|');
}

function findPatFlow(table, key) {
  for (const e of table.translations) {
    if (e.type !== NAT_TYPES.PAT) continue;
    if (e.flowKey === key) return e;
  }
  return null;
}

function translatePat(table, rule, p, proto, now) {
  const key = flowKeyOf(p.srcIp, p.srcPort, p.dstIp, p.dstPort, proto, rule.insideGlobal);
  const existing = findPatFlow(table, key);

  if (existing) {
    p.srcIp = existing.insideGlobal;
    p.srcPort = existing.globalPort;
    touch(existing, now);
    bumpCounter(table, 'hits');
    return { action: 'translate', pkt: p, entry: existing };
  }

  // No row for this flow: the lookup missed, and the box goes on to try to build one. The attempt is what the
  // miss counts, so a flow that cannot get a port is still a miss - 12.4T's "fails to find an entry, and must
  // try to create one", and the Cat8000 note's "matches a rule but we are unable to create the translation".
  bumpCounter(table, 'misses');
  const port = allocPort(table, rule.insideGlobal, proto);
  if (port === null) {
    return {
      action: 'drop', pkt: p, entry: null,
      reason: 'E_NAT_PORT_EXHAUSTED',
      message: 'No free port left on ' + rule.insideGlobal + ' for ' + proto + ' overload.'
    };
  }

  const entry = {
    id: nextEntryId(table),
    type: NAT_TYPES.PAT,
    protocol: proto,
    insideLocal: str(p.srcIp),
    insideGlobal: rule.insideGlobal,
    localPort: portOf(p.srcPort),
    globalPort: port,
    dstIp: str(p.dstIp),
    dstPort: portOf(p.dstPort),
    createdStep: now,
    lastStep: now,
    hits: 1,
    flowKey: key
  };
  table.translations.push(entry);

  p.srcIp = entry.insideGlobal;
  p.srcPort = port;
  return { action: 'translate', pkt: p, entry: entry };
}

function globalClaimed(table, globalIp) {
  for (const raw of table.rules) {
    const r = ruleShape(raw);
    if (r.type === NAT_TYPES.STATIC && r.insideGlobal === globalIp) return true;
  }
  for (const e of table.translations) {
    if (e.type === NAT_TYPES.STATIC) continue;
    if (str(e.insideGlobal) === globalIp) return true;
  }
  return false;
}

function findDynamicByLocal(table, insideLocal, pool) {
  for (const e of table.translations) {
    if (e.type !== NAT_TYPES.DYNAMIC) continue;
    if (e.insideLocal !== insideLocal) continue;
    if (pool && pool.indexOf(e.insideGlobal) === -1) continue;
    return e;
  }
  return null;
}

function translateDynamic(table, rule, p, proto, now) {
  const pool = poolGlobals(rule.insideGlobal);
  let entry = findDynamicByLocal(table, str(p.srcIp), pool);

  if (entry) bumpCounter(table, 'hits');
  if (!entry) {
    // The lookup missed and an address is about to be asked for; a pool with none left is still a miss.
    bumpCounter(table, 'misses');
    let global = null;
    for (const g of pool) {
      if (globalClaimed(table, g)) continue;
      global = g;
      break;
    }
    if (global === null) {
      return {
        action: 'drop', pkt: p, entry: null,
        reason: 'E_NAT_POOL_EXHAUSTED',
        message: 'Every address in pool ' + rule.insideGlobal + ' is already translated.'
      };
    }
    entry = {
      id: nextEntryId(table),
      type: NAT_TYPES.DYNAMIC,
      protocol: proto,
      insideLocal: str(p.srcIp),
      insideGlobal: global,
      localPort: portOf(p.srcPort),
      globalPort: null,
      dstIp: str(p.dstIp),
      dstPort: portOf(p.dstPort),
      createdStep: now,
      lastStep: now,
      hits: 1
    };
    table.translations.push(entry);
  } else {
    touch(entry, now);
  }

  p.srcIp = entry.insideGlobal;
  return { action: 'translate', pkt: p, entry: entry };
}

// Rewrite a packet leaving the inside network.
// -> { action: 'translate'|'pass'|'drop', pkt, entry, reason?, message? }
function translateOutbound(table, pkt, step) {
  const tbl = ensureTable(table);
  const p = copyPacket(pkt);
  const now = stepOf(step);
  const proto = normalizeProtocol(p.protocol);

  const srule = findStaticOutbound(tbl.rules, p, proto);
  if (srule) {
    // The row is configuration and was there before this packet, so the lookup found it: a hit, never a miss.
    const entry = recordStatic(tbl, srule, now);
    bumpCounter(tbl, 'hits');
    if (srule.port !== null) p.srcPort = srule.port;
    p.srcIp = srule.insideGlobal;
    return { action: 'translate', pkt: p, entry: entry };
  }

  for (const raw of tbl.rules) {
    const rule = ruleShape(raw);
    if (rule.type !== NAT_TYPES.PAT && rule.type !== NAT_TYPES.DYNAMIC) continue;
    if (!specContains(rule.insideLocal, p.srcIp)) continue;
    if (!protocolMatches(rule.protocol, proto)) continue;
    if (!aclAllows(rule.acl, p.srcIp)) continue;
    if (rule.type === NAT_TYPES.PAT) return translatePat(tbl, rule, p, proto, now);
    return translateDynamic(tbl, rule, p, proto, now);
  }

  return { action: 'pass', pkt: p, entry: null };
}

// ---------------------------------------------------------------------------
// inbound (outside -> inside)
// ---------------------------------------------------------------------------

// Rewrite a packet arriving from the outside. Static rules match on the global
// IP; pat and dynamic translations match on (globalIp, globalPort, protocol)
// and land on the inside local, port included.
function translateInbound(table, pkt, step) {
  const tbl = ensureTable(table);
  const p = copyPacket(pkt);
  const now = stepOf(step);
  const proto = normalizeProtocol(p.protocol);

  const rule = findStaticInbound(tbl.rules, p, proto);
  if (rule) {
    const entry = recordStatic(tbl, rule, now);
    if (rule.port !== null) p.dstPort = rule.port;
    p.dstIp = rule.insideLocal;
    return { action: 'translate', pkt: p, entry: entry };
  }

  const entry = lookupTranslation(tbl, {
    globalIp: p.dstIp,
    globalPort: p.dstPort,
    protocol: proto
  });
  if (entry) {
    p.dstIp = entry.insideLocal;
    if (entry.localPort !== null && entry.localPort !== undefined) {
      p.dstPort = entry.localPort;
    }
    touch(entry, now);
    return { action: 'translate', pkt: p, entry: entry };
  }

  return { action: 'pass', pkt: p, entry: null };
}

// ---------------------------------------------------------------------------
// `show ip nat translations`
// ---------------------------------------------------------------------------

// Five columns and no sixth. Every vendor sample of the plain table ends at `Outside global`; the
// translation's type (static / dynamic / PAT) is not a column of it - IOS prints that only under
// `verbose`, as `flags:` on a continuation line - so the `pat`/`static` word this table used to append
// named nothing a box prints (research/show-ip-nat-translations-columns.md, and the 12.4T / Catalyst 9600
// 17.18 / IOS XE 17.x samples collected there). The distinction stays readable where a box keeps it:
// `show ip nat rules` prints the rule that made the entry, and `show ip nat statistics` counts the rules
// by type.
//
// The protocol cell is **four** characters wide (`Pro ` in the heading, `tcp `, `udp `, `--- ` in a row),
// which is where every intact vendor sample starts the inside-global column. This table started it at 5,
// one column right of all of them. The three address cells keep this console's own 23 columns: the vendor
// documents in hand disagree on their widths (16/15/15 on the Catalyst 9600 command-reference page,
// 19/19/19 in the 12.4T and Catalyst 9000 samples), and no rule that decides between them has been read,
// so only the field boundary every sample agrees on is adopted here.
const PROTO_WIDTH = 4;
const ADDR_WIDTH = 23;

// The column each cell must have reached before the next one is written. A cell that overruns its stop
// (a four-character `icmp` in a four-wide protocol field) pushes nothing: the next cell still starts at its
// own stop, one space past the overrun, which is what a captured Catalyst 9000 row shows - the `icmp` line
// runs one column right, and every address column below it still lines up with the heading. The protocol
// cell of a translation that has no protocol (a portless static entry) reads `---`, as a box prints it.
const COLUMN_STOPS = [PROTO_WIDTH, PROTO_WIDTH + ADDR_WIDTH,
  PROTO_WIDTH + 2 * ADDR_WIDTH, PROTO_WIDTH + 3 * ADDR_WIDTH];

function tableRow(cells) {
  let out = '';
  cells.forEach(function (cell, i) {
    out += str(cell) || '---';
    if (i < cells.length - 1) {
      const stop = COLUMN_STOPS[i];
      out += ' '.repeat(Math.max(1, stop - out.length));
    }
  });
  return out;
}

const TABLE_HEADER = tableRow(['Pro', 'Inside global', 'Inside local', 'Outside local', 'Outside global']);

function fmtAddr(ip, port) {
  const i = str(ip);
  if (!i) return '---';
  const p = portOf(port);
  return p === null ? i : i + ':' + p;
}

function ipIntOrZero(ip) {
  const n = ipValue(ip);
  return n === null ? 0 : n;
}

// One line per translation, in the classic column order. Sorted by global
// address then global port so repeated calls render identically.
function formatTable(table) {
  const t = isObject(table) ? table : {};
  const list = Array.isArray(t.translations) ? t.translations.slice() : [];

  list.sort(function (a, b) {
    const ai = ipIntOrZero(a.insideGlobal);
    const bi = ipIntOrZero(b.insideGlobal);
    if (ai !== bi) return ai - bi;
    const ap = portOf(a.globalPort);
    const bp = portOf(b.globalPort);
    if (ap !== bp) return (ap === null ? -1 : ap) - (bp === null ? -1 : bp);
    const ax = String(a.protocol) + '|' + String(a.insideLocal);
    const bx = String(b.protocol) + '|' + String(b.insideLocal);
    if (ax === bx) return 0;
    return ax < bx ? -1 : 1;
  });

  return list.map(function (e) {
    // A box writes `---` in the protocol column when there is no protocol to name - a portless static
    // entry prints `--- 172.16.68.5 10.10.10.1 --- ---` - so the model's own "no protocol" value (`any`)
    // is spelled the way the box spells it, in this column only.
    const proto = str(e.protocol).toLowerCase() === 'any' ? '---' : e.protocol;
    return tableRow([proto, fmtAddr(e.insideGlobal, e.globalPort),
      fmtAddr(e.insideLocal, e.localPort), fmtAddr(e.dstIp, e.dstPort),
      fmtAddr(e.dstIp, e.dstPort)]);
  });
}

// The counts behind the first line of `show ip nat statistics`:
// `Total active translations: N (S static, D dynamic; E extended)`.
//
// Three numbers, and each is a count of rows in the table, not of rules:
//
// * `N` is the table's size - Cisco's field list calls it "the total number of translations active in the
//   system ... incremented each time a translation is created and decremented each time a translation is
//   cleared or times out" (IOS XE 17.x, Monitoring and Maintaining NAT).
// * `S` / `D` split those rows by kind, and **a PAT row counts as dynamic**, not as a third bucket: the
//   Catalyst 9000 guide's overload sample reads `1 (0 static, 1 dynamic; 1 extended)` for one shared flow, and
//   the Cat8000 troubleshooting note reads `736 static, 28741 dynamic` on a box whose dynamic rules are PAT.
// * `E` counts the rows that carry Layer 4 - a protocol and a port - which is the reading the Cat8000 note
//   spells out ("all dynamic entries are extended translations, meaning they include Layer 4 information such
//   as protocol and port numbers. This is typical for PAT traffic"). Its own table is the proof: three
//   `--- 203.0.113.x 192.0.2.y --- ---` rows and three `icmp ...:0 ...:0` rows, six active,
//   `6 (0 static, 6 dynamic; 3 extended)` - the three address-only rows are the ones not counted.
//
// So the test this model applies is the port: a translation that rewrites a port is extended, and an
// address-only one is not. That is the same line the 12.4T sample draws (`2 (0 static, 2 dynamic; 0
// extended)` for two hosts exchanging packets without overloading), and it is why a portless static rule -
// the half translation a box prints `--- 172.16.10.10 192.168.1.100 --- ---` - reads `0 extended` in both
// verification guides (research/extended-translations-count.md).
function translationCounts(table) {
  const t = isObject(table) ? table : {};
  const list = Array.isArray(t.translations) ? t.translations : [];
  let statics = 0;
  let extended = 0;
  for (const e of list) {
    if (e && e.type === NAT_TYPES.STATIC) statics++;
    if (e && portOf(e.globalPort) !== null) extended++;
  }
  return { total: list.length, static: statics, dynamic: list.length - statics, extended: extended };
}

// The line itself, so the wording lives beside the rule that decides the numbers.
function formatStatisticsTotal(table) {
  const c = translationCounts(table);
  return 'Total active translations: ' + c.total + ' (' + c.static + ' static, ' + c.dynamic +
    ' dynamic; ' + c.extended + ' extended)';
}

// A normalized rule, printed as the command that would create it. Used by `show ip nat rules`,
// `show running-config` and the `no` form - one spelling, so a printed rule always replays.
function formatRuleLine(rule) {
  const r = normalizeRule(rule);
  const head = 'ip nat inside source';
  if (r.type === NAT_TYPES.STATIC) {
    let line = head + ' static ' + str(rule.insideLocal) + ' ' + str(rule.insideGlobal);
    if (r.protocol && r.protocol !== 'any' && r.port !== null && r.port !== undefined) {
      line += ' ' + r.protocol + ' ' + r.port;
    }
    return line;
  }
  const where = rule.iface ? ('interface ' + rule.iface) : ('pool ' + (rule.pool || str(rule.insideGlobal)));
  return head + ' list ' + str(rule.insideLocal) + ' ' + where + (r.type === NAT_TYPES.PAT ? ' overload' : '');
}

// A static translation is not state: it exists because a rule says so, and `expireTranslations()` never ages
// one out - the rule is what keeps it alive. So when the rule goes, the entry goes with it (#2465). Left behind,
// the entry kept reversing packets from outside to a host whose replies now left with their private source
// address, half a translation on every flow, while the console said the rule had been removed. Dynamic and PAT
// entries are state and are left alone: they serve out their timeout.
function pruneStaticTranslations(table) {
  const tbl = ensureTable(table);
  let any = false;
  for (const e of tbl.translations) {
    if (e && e.type === NAT_TYPES.STATIC) { any = true; break; }
  }
  if (!any) return 0;
  const live = new Set();
  for (const raw of tbl.rules) {
    const r = ruleShape(raw);
    if (r.type !== NAT_TYPES.STATIC) continue;
    live.add(staticEntryKey(r.insideLocal, r.insideGlobal, r.port));
  }
  const before = tbl.translations.length;
  tbl.translations = tbl.translations.filter(function (e) {
    if (!e || e.type !== NAT_TYPES.STATIC) return true;
    return live.has(staticEntryKey(e.insideLocal, e.insideGlobal, e.globalPort));
  });
  return before - tbl.translations.length;
}

function staticEntryKey(local, global, port) {
  const p = portOf(port);
  return str(local) + '|' + str(global) + '|' + (p === null ? '' : p);
}

module.exports = {
  NAT_TYPES,
  validateRule,
  normalizeRule,
  createNatTable,
  translateOutbound,
  translateInbound,
  lookupTranslation,
  expireTranslations,
  formatTable,
  DEFAULT_TIMEOUTS,
  TABLE_HEADER,
  // The timeout a translation is held to is part of what the table means, so the console prints it rather
  // than describing it a second time (#1393).
  timeoutFor,
  DNS_ALG_PORT,
  expireTranslations,
  pruneStaticTranslations,
  seedStaticTranslations,
  formatRuleLine,
  // The count a box prints first in `show ip nat statistics`, and the three buckets it splits into
  // (research/extended-translations-count.md).
  translationCounts,
  formatStatisticsTotal,
  // The pair a box prints under those counts - `Hits: 0  Misses: 0` - with the counters that feed it
  // (research/nat-hits-misses.md).
  statisticsCounters,
  formatStatisticsCounters
};
