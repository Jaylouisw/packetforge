'use strict';
// simulator.js -- event-driven packet simulation.
//
// Layers: physical (media/speed, already modelled on the Link), L2 (802.1Q VLANs,
// MAC learning per VLAN, flooding within a VLAN, LAG egress selection, 802.1D
// spanning-tree blocking), and L3 (ARP, IPv4 longest-prefix routing, ICMP).
const net = require('./net');
const vlanLib = require('./vlan');
const lagLib = require('./lag.ts');
const stpLib = require('./stp');
const aclLib = require('./acl');
const ospfLib = require('./ospf');
const dnsLib = require('./dns');
const bgpLib = require('./bgp');
const lldp = require('./lldp');
const ipv6Lib = require('./ipv6');
const raLib = require('./ra');
const scionLib = require('./scion');
const natLib = require('./nat');
const flowLib = require('./flow');
const latencyLib = require('./latency');
const convergenceLib = require('./convergence');
const dhcpLib = require('./dhcp');
const ifaceName = require('./iface-name');

// How many echoes one ping may ask for. The default is what a box sends when you type `ping <address>`, and the
// ceiling is what keeps a single call bounded; `PING_COUNT_DEFAULT` and `PING_COUNT_MAX` are the whole rule.
//
// Five, because that is the repeat count an IOS-style box prompts with (`Repeat count [5]:`) and sends when nobody
// overrides it: `Sending 5, 100-byte ICMP Echos to 192.168.7.27, timeout is 2 seconds:` - Cisco's `ping` command
// reference lists "Repeat count [5]: Number of ping packets that will be sent to the destination address. Default: 5"
// (research/ping-default-repeat-count.md). This console sent four and printed "Sending 4" in its own header, so every
// transcript compared against a real box was one echo short.
const PING_COUNT_DEFAULT = 5;
const PING_COUNT_MAX = 50;

// Discard reasons that mean a traceroute probe was *stopped*, not merely unanswered: the frame
// reached a port or a wire that could not carry it, so probing further along the path would only
// repeat the same answer. `no ARP reply from` is deliberately absent - that is a conclusion drawn
// from silence, and a lab that is still converging can resolve it on the next probe (#1516).
const FINAL_DROP = /^(peer port shut|link administratively down|link down|no egress ports|ACL |VLAN not allowed)/;

// "The path is not up yet" is not packet loss, and three surfaces had three ways of saying it: the console printed
// the sentence, the browser drew `Success rate 0%` as if every echo had been lost, and the instant printed with it
// came from the command rather than from the answer. One sentence, written here, used by the console and mirrored
// in the browser (#1383).
// IOS's default OSPF network type on a serial line is point-to-point, which elects no DR and no
// BDR - the neighbour table prints `FULL/ -` where a broadcast segment prints `FULL/DR`. The port
// hardware is the honest test: a spec that never states `type: serial` still infers the family from
// the port name, so `hardware.family` and the type are checked rather than the name here.
function isSerialPort(iface) {
  if (!iface) return false;
  const hw = iface.hardware || {};
  return String(hw.family || '') === 'serial' || String(iface.type || '') === 'serial';
}

// A PSE socket's own ceiling, in watts.
//
// `poeOut` states what the socket's class lets it source - 15.4 on an 802.3af port, 30 on 802.3at, 60 or 90 on
// 802.3bt - and a port cannot hand a powered device more than that, whatever the device's inlet says it draws.
// The allocator used to bill the inlet's figure unconditionally, so a 21 W 802.3at access point on a 15.4 W
// 802.3af socket (a UniFi U7 Pro on a UDM-SE Port 3, both at their vendor's printed maxima) was booked 21 W of a
// port that can only source 15.4 W: a promise the hardware cannot keep, and 5.6 W of budget spent on nothing.
//
// What a real 802.3af PSE does with a Class 4 (802.3at) device is not refuse it. Cisco states the allocation the
// PSE books: "The initial allocation for Class 0, Class 3, and Class 4 powered devices is 15.4 W" and, for a
// port where two-event classification is enabled, 30 W - the class bucket, not the device's draw
// (Cisco Catalyst 9300 17.15/17.18 and Catalyst 3750-X PoE configuration guides;
// research/poe-port-class-ceiling.md). So the port powers the device
// and books its own class maximum; this model keeps its printed-draw policy inside that ceiling.
//
// Two kinds of port have no ceiling to enforce. `poeOut: true` says "this socket sources power" without stating a
// wattage, and `poeOutDeclared: false` marks a port whose 15.4 W the engine itself inferred for a PSE switch that
// never printed a per-port figure - a guess is not a hardware limit, and enforcing it turned every templated
// 802.3at switch (the Aruba CX 6000 CL4 PoE among them) into an 802.3af one that could not fund a 21 W AP.
//
// The ceiling is enforced below 60 W: Type 1 ports (15.4 W), Type 2 ports (30 W) and the vendor figures between
// them (25.5, 32, 34.2, 36 W), which is the range the Cisco sources describe - the class-0/3/4 bucket and its
// 15.4 W initial allocation. At 60 W and above the rule would be a guess about 802.3bt's class/type
// compatibility (may a Type 3 PSE power a Class 8 PD at 60 W? the standard's mutual-identification rules, not a
// Cisco guide, answer that), and this project does not invent behaviour it cannot cite. So a 60 or 90 W port
// keeps the plain printed-draw bill, and the existing "90 W requested, 60 W left" refusal on a 60 W outlet
// stands (test/uacc-lr-endpoint-poe-out.test.js pins it).
function poePortCeiling(iface) {
  if (!iface || !iface.hardware || iface.hardware.poeOutDeclared !== true) return null;
  const w = iface.poeOut;
  if (typeof w !== 'number' || !isFinite(w) || w <= 0 || w >= 60) return null;
  return w;
}

function pingConvergenceSentence(replies) {
  const conv = (replies || []).filter(function (r) { return r && r.reason === 'converging'; });
  if (!conv.length) return null;
  const who = [];
  for (const r of conv) {
    for (const p of (r.pending || [])) {
      const label = String(p.process || 'a process') + ' on ' + String(p.device || 'a device');
      if (who.indexOf(label) < 0) who.push(label);
    }
  }
  const until = conv
    .map(function (r) { return r.convergingUntilMs; })
    .filter(function (x) { return typeof x === 'number' && isFinite(x); });
  const ready = until.length ? Math.max.apply(null, until) : null;
  return 'Still converging' + (who.length ? ': ' + who.join(', ') : '') +
    (ready !== null ? ' (ready at ' + ready + ' ms)' : '');
}

// "N drops (reasons)" — the phrasing `show interfaces` already used for a port's losses, lifted into one place so a
// ping can use the same words for the same fact (#1485).
//
// Reasons are prose and some carry brackets of their own (`ACL 101 denied (in)`), which printed inside the summary's
// own brackets close the list early for a parser and nest for a reader. A reason that brings its own brackets is
// quoted instead, so the bracketed list stays one level deep either way (#1417).
function dropsSentence(drops, limit) {
  if (!drops || !drops.total) return '';
  const max = limit || 3;
  const pairs = Object.keys(drops.byReason || {})
    .map(function (why) { return [why, drops.byReason[why]]; })
    .sort(function (a, b) { return (b[1] - a[1]) || a[0].localeCompare(b[0]); });
  const shown = pairs.slice(0, max).map(function (p) {
    const why = /[()"]/.test(p[0]) ? '"' + p[0].replace(/"/g, "'") + '"' : p[0];
    return why + (p[1] > 1 ? ' x' + p[1] : '');
  });
  const rest = pairs.length - shown.length;
  return drops.total + (drops.total === 1 ? ' drop' : ' drops') +
    (shown.length ? ' (' + shown.join(', ') + (rest > 0 ? ', and ' + rest + ' more reason' + (rest === 1 ? '' : 's') : '') + ')' : '');
}

// Why an echo never came back, in the engine's own words.
//
// The exchange has recorded a reason for every lost echo since it was written - `no route to 10.0.0.1`, `link down`,
// `ACL 101 denied (in)`, `STP blocking` - and the console printed `Request timed out (seq 0)` and threw it away, so
// the most-used command in the lab answered "something went wrong" to the question "what went wrong". A converging
// path is not loss and is not counted here; it has its own sentence (#1383).
function pingLossSentence(replies) {
  const byReason = {};
  let total = 0;
  for (const r of (replies || [])) {
    if (!r || r.success) continue;
    const why = (typeof r.reason === 'string') ? r.reason.trim() : '';
    if (!why || why === 'converging') continue;
    total++;
    byReason[why] = (byReason[why] || 0) + 1;
  }
  if (!total) return null;
  return 'Echoes lost: ' + dropsSentence({ total: total, byReason: byReason });
}
const vrrpLib = require('./vrrp');
const segmentLib = require('./segment.ts');
const mediaModel = require('./media');

// Two routers advertise the same OSPF network; when the SPF cost ties, the
// lower advertising router id wins, so the installed table never depends on
// the order the topology happened to be walked in (#44).
function compareAdvId(a, b) {
  const x = (a === undefined || a === null) ? '' : String(a);
  const y = (b === undefined || b === null) ? '' : String(b);
  if (x === y) return 0;
  if (net.isIp(x) && net.isIp(y)) {
    try {
      const xi = net.ipToInt(x);
      const yi = net.ipToInt(y);
      if (xi !== yi) return xi < yi ? -1 : 1;
    } catch (err) { /* not a plain IPv4 router id: fall through */ }
  }
  return x < y ? -1 : 1;
}

// --- frame builders ---
// `opts` carries the two fields that are not part of an L2/L3 header but are part
// of this frame on this wire: the transport header (l4) and the simulator-only tag
// that says which flow the packet belongs to. The tag never crosses a socket in
// the real world; here it is what lets the return path be attributed to the
// connection that started it, through NAT, without guessing from a 4-tuple.
function ethFrame(dstMac, srcMac, etherType, ip, icmp, arp, opts) {
  const o = opts || {};
  return {
    dstMac: dstMac, srcMac: srcMac, etherType: etherType,
    ip: ip || null, icmp: icmp || null, arp: arp || null,
    l4: o.l4 || null, flow: o.flow || null,
    vid: 1, wireTagged: false, wireVid: null
  };
}

function arpRequest(senderMac, senderIp, targetIp) {
  return ethFrame(
    net.BROADCAST_MAC, senderMac, net.ETH_ARP, null, null,
    { op: 'request', senderMac: senderMac, senderIp: senderIp, targetMac: net.ZERO_MAC, targetIp: targetIp }
  );
}

function arpReply(request, senderMac, senderIp) {
  return ethFrame(
    request.arp.senderMac, senderMac, net.ETH_ARP, null, null,
    { op: 'reply', senderMac: senderMac, senderIp: senderIp, targetMac: request.arp.senderMac, targetIp: request.arp.senderIp }
  );
}

// The untagged/native VLAN a port belongs to before ingress classification.
function portPvid(iface) {
  if (!iface) return 1;
  if (iface.encapVid) return Number(iface.encapVid);   // router subinterface
  if (!iface.vlan) return 1;
  if (iface.vlan.mode === 'trunk') return Number(iface.vlan.nativeVlan) || 1;
  return Number(iface.vlan.accessVlan) || 1;
}

// STP path cost: `costForSpeedMbps()` in engine/stp.js, and nowhere else. This file kept a second table beside
// the one in `portCost()`, and they disagreed - no row for 100 Mb/s (a Fast Ethernet cable cost the 10 Mb/s
// figure, 200,000) and 400 for a 40 Gb/s port where the published table says 500 - so a port could cost one
// thing in the election and another in the report. One table now, short path-cost method (100 / 19 / 4 / 2 / 1
// as the link gets faster), because that is the method the switch defaults to: research/stp-path-cost.md.
//
// The blank-line count here is load-bearing: docs/SIMULATION.md cites this file by line number, and a
// net line shift silently repoints sixty-six of them.

class Simulator {
  constructor(topology, opts) {
    this.topo = topology;
    // Flows outlive a run. The server builds a fresh Simulator for every HTTP
    // request but hands it the same table, so a flow opened in one request is
    // still there to be listed, closed or counted in the next.
    const o = opts || {};
    // Which instant questions are asked at. Infinity = fully converged, the behaviour every
    // existing lab and test relies on. See setRunTime().
    this.runAtMs = Infinity;
    this.flowState = o.flowState || flowLib.createFlowState();
    this.reset();
  }

  // Flows and interface counters, as a Map plus per-device tallies.
  get flows() { return this.flowState.flows; }
  get counters() { return this.flowState.counters; }

  reset() {
    this.events = [];
    // The result of the last VRRP election, per candidate port (#1241). The election decided which
    // router answers for the virtual address; `show vrrp` used to print the reporting device's own name
    // in the Master column whatever the election said, so a backup router claimed to be the master.
    this.vrrpByDevice = new Map();
    this.queue = [];          // pending transmissions: {devId, iface, frame}
    this.step = 0;
    this.maxSteps = 8000;
    // NB: runAtMs is deliberately NOT reset here. reset() rewinds a run, and the instant the
    // question is asked at is a property of the question, not of the run - ping() calls reset()
    // first, so resetting it here would silently make every run "converged" again.
    this.icmpReplies = [];    // {dst, id, seq, step}
    this.icmpErrors = [];     // {dst, from, errorType, code, seq, step}
    this.icmp6Replies = [];   // {dst, id, seq, step}  (ICMPv6 echo replies)
    this.scion = null;        // last computed SCION beaconing state
    this._icmpId = 0x1000;
    this._ipId = 0x4000;      // IPv4 identification for transport packets
    this._stpDirty = true;
    this.stpResult = null;
    // The election the last cable change is measured against (#1731). Kept beside the change it belongs
    // to: a bridge that merely *lost the path* to the root keeps the old root's BPDU for Max Age, and only
    // the election from before the change can say whose BPDU that was.
    this._lastLinkChange = null;
    // Lease state per server device, held on the **topology**, not on this run (#1429).
    //
    // It used to be rebuilt for every run, on the reasoning that a lease is a property of a run. Two things were wrong
    // with that. The server builds a fresh simulator for every request, and a client and its server are always in
    // different requests, so `show ip dhcp binding` could never show a lease: the board said client `h1` held
    // 10.90.0.10 from `r1` while `r1` said "nothing has asked this server for an address yet" - two answers to one
    // question, in one payload. And because every request started with an empty allocator, a second client served in a
    // later request was handed the address the first one already holds - a conflict the lab created and could not
    // report.
    //
    // A lease is a fact about the lab, like the address the client is holding: it belongs with the topology, it survives
    // the request, and `/reset` clears it together with the addresses it produced.
    this._dhcpStates = this.topo
      ? (this.topo.dhcpStates || (this.topo.dhcpStates = new Map()))
      : new Map();
    this.dhcpLeases = [];
    // reset() rewinds a run, not the connection table: a ping must not tear down
    // somebody's TCP session.
    if (!this.flowState) this.flowState = flowLib.createFlowState();
    // A topology that came out of a document is being wired up right now, so the board announces the way it does when
    // a cable is plugged: PoE budgets, LLDP to the far end, and the router advertisements. A reopened lab used to say
    // nobody had been heard on any port while every cable was in place, until the first ping or the next cable (#1467).
    // Once per board, not once per simulator: the flag is spent by the first simulator built on a loaded document.
    if (this.topo && this.topo.pendingAnnouncement) {
      this.topo.pendingAnnouncement = false;
      this.refreshNeighbours();
    }
  }

  _emit(ev) {
    // Every packet that goes nowhere passes through here, which makes this the one place that can count
    // them all: a discard site added later is tallied by construction rather than by whoever remembers
    // (#1257). Before this, `show interfaces` reported what crossed a port and nothing about what was
    // thrown away on it - and an ACL-deny, the commonest discard of all, emitted no `drop` event at all,
    // so a denied ping left the port looking idle.
    const discard = this._discardReason(ev);
    if (discard) {
      const devId = (ev.dev && typeof ev.dev === 'object') ? ev.dev.id : ev.dev;
      if (devId) flowLib.countDrop(this.flowState, devId, ev.iface || null, discard);
    }
    ev.step = this.step;
    this.events.push(ev);
    return ev;
  }

  // Which events mean "this frame was discarded", and why, in one table.
  //
  // By event type where the type can only mean that, and by an explicit `discard: true` where the same
  // type is also emitted for something narrower - `stp-block` fires once per blocked candidate port while
  // a frame is being flooded, and counting each of those would report one lost frame three times.
  _discardReason(ev) {
    if (!ev) return null;
    if (ev.discard === true) return ev.reason ? String(ev.reason) : 'discarded';
    switch (ev.type) {
      case 'drop': return ev.reason ? String(ev.reason) : 'unspecified';
      case 'acl-deny': return 'ACL ' + (ev.acl || '?') + ' denied (' + (ev.dir || 'in') + ')';
      case 'vlan-drop': return ev.reason ? String(ev.reason) : 'VLAN not allowed on egress';
      case 'nat-drop': return ev.reason ? String(ev.reason) : 'NAT could not translate the packet';
      default: return null;
    }
  }

  // ---------------------------------------------------------------------
  // DNS resolution
  // ---------------------------------------------------------------------

  // Resolve a hostname to an address of ONE family using the devices in the topology.
  // A device answers for zones it hosts (config.dnsZones); a client asks the
  // servers in config.dnsServers, or any server in the lab when it lists none
  // (small labs would otherwise need explicit resolver configuration).
  //
  // `family` is the record type the caller wants. The default is 'A', because every
  // caller before `ping ipv6 <name>` asked for an IPv4 address; 'AAAA' (or the word the
  // keyword spells, 'ipv6', or the version '6') is the query a box sends when it is
  // asked to resolve a name for ICMPv6 (Cisco IOS IPv6 Command Reference, `ping ipv6`:
  // the target is "the address or hostname of the IPv6 host", and the command
  // "attempts to resolve hostnames into IPv6 addresses before trying to resolve them
  // into IPv4 addresses"). Research: research/ping-ipv6-name-lookup.md.
  resolveName(src, qname, family) {
    const asked = /^(aaaa|ipv6|6)$/i.test(String(family === undefined || family === null ? '' : family))
      ? 'AAAA' : 'A';
    const client = src || null;
    const wanted = (client && client.config && client.config.dnsServers) || [];
    const candidates = [];

    for (const dev of this.topo.devices.values()) {
      const zones = (dev.config && dev.config.dnsZones) || [];
      if (!zones.length) continue;
      const ips = [];
      for (const i of dev.interfaces.values()) { if (i.enabled && i.ip) ips.push(i.ip); }
      const listed = ips.some(function (ip) { return wanted.indexOf(ip) !== -1; });
      if (wanted.length && !listed) continue;
      candidates.push({ dev: dev, zones: zones, ips: ips });
    }

    for (const c of candidates) {
      for (const zone of c.zones) {
        const res = dnsLib.resolve(zone, qname, asked);
        const answers = (res && res.answers) || [];
        if (!answers.length) continue;
        // The terminal record must be of the type that was asked for. A CNAME chain
        // carries its CNAMEs in `answers` too, so falling back to `answers[0]` would hand
        // the caller a NAME where an address belongs - and for an AAAA query the chain
        // routinely ends at a name that holds only an A, which is NODATA, not an answer.
        const a = answers.filter(function (x) {
          return String(x.type || '').toUpperCase() === asked;
        })[0];
        const addr = a && (a.value || a.address || a.data);
        if (addr) {
          // The device name is a label ("ISR 4331 branch router-r1"); a console that prints it where a real box
          // prints the answering server's address is inventing a format. Carry the id and the address the query
          // reached, so the caller can print either without guessing (#1375).
          const answered = c.ips[0] || null;
          return {
            ok: true, address: addr, status: 'OK', server: c.dev.name,
            serverId: c.dev.id, serverIp: answered, rcode: res.rcode, answers: answers, qtype: asked
          };
        }
      }
    }

    // Three different failures used to leave here as NXDOMAIN, which taught the
    // wrong lesson: "the A record is missing" and "the name does not exist" have
    // different causes and different fixes, and a resolver that answers
    // NOERROR-with-nothing is the whole reason NODATA is a distinct outcome (#241).
    let sawName = false;
    let sawZone = false;
    let server = candidates.length ? candidates[0].dev.name : null;

    for (const c of candidates) {
      for (const zone of c.zones) {
        const res = dnsLib.resolve(zone, qname, asked);
        if (!res) continue;
        sawZone = true;
        // The name exists in this zone (whatever the type), there is just no record of
        // the type that was asked for.
        if (res.rcode !== dnsLib.RCODE.NXDOMAIN) sawName = true;
      }
    }

    if (!candidates.length) {
      // No device in the lab hosts any zone: that is a server failure, not a
      // statement about the name.
      return { ok: false, rcode: dnsLib.RCODE.SERVFAIL, status: 'SERVFAIL', server: null, answers: [], qtype: asked };
    }
    if (sawName) {
      // NOERROR, zero answers: the name resolves, the type does not exist.
      return {
        ok: false, rcode: dnsLib.RCODE.NOERROR, status: 'NODATA', server: server,
        serverId: candidates.length ? candidates[0].dev.id : null,
        serverIp: candidates.length ? (candidates[0].ips[0] || null) : null,
        answers: [], qtype: asked
      };
    }
    return {
      ok: false,
      rcode: dnsLib.RCODE.NXDOMAIN,
      status: sawZone ? 'NXDOMAIN' : 'SERVFAIL',
      server: server,
      serverId: candidates.length ? candidates[0].dev.id : null,
      serverIp: candidates.length ? (candidates[0].ips[0] || null) : null,
      answers: [], qtype: asked
    };
  }

  // ---------------------------------------------------------------------
  // Latency (engine/latency.js)
  // ---------------------------------------------------------------------
  //
  // The simulator advances in queue steps, not in seconds: one step is "one frame
  // handed to one port", which is a hop count wearing the name of a time. A ping
  // answered on the first pass therefore reported rtt === hops, and a 40 km fibre
  // span came back in exactly the same time as a 1 m patch lead. The number a
  // ping is actually asked for -- the first thing anyone looks at -- is the delay,
  // so it is computed from the path the exchange really walked: every `frame`
  // event between the request and the reply names the port the frame left, and
  // that port's link carries the medium, the length and the line rate.
  //
  // The model itself lives in engine/latency.js and is pure. Nothing here adds a
  // timer or changes how many steps a run takes: the delay is a number computed
  // at the end of the run that already happened.

  // One direction of an echo exchange, as latency legs. A leg is one link
  // crossing, and every crossing but the last is entered by a device that must
  // receive the whole frame, decide, and transmit it again -- one store-and-
  // forward hop. The last crossing is entered by the host that answers, whose own
  // ICMP processing is explicitly not modelled.
  _echoLegs(events, icmpType, id, seq, bits) {
    const legs = [];
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type !== 'frame' || !e.frame || !e.frame.icmp) continue;
      const icmp = e.frame.icmp;
      // `id` null means "any id": an ICMP error quotes the sequence number of the datagram it is about, but
      // carries its own freshly stamped id, so a time-exceeded leg can only be found by type and sequence.
      if (icmp.type !== icmpType || icmp.seq !== seq) continue;
      if (id !== null && icmp.id !== id) continue;
      const link = this._linkAt(e.from, e.fromIface);
      const mediaId = link ? link.mediaId : null;
      const media = mediaId ? mediaModel.mediaById(mediaId) : null;
      legs.push({
        mediaId: mediaId,
        lengthM: link ? link.lengthM : null,
        speedMbps: (link && link.speedMbps) || (media && media.speedMbps) || null,
        bits: bits,
        hops: 0
      });
    }
    for (let i = 0; i < legs.length - 1; i++) legs[i].hops = 1;
    return legs;
  }

  // Out and back for one exchange: every link is crossed twice, so the round trip
  // is the sum of both directions, not one of them.
  _roundTripFor(events, reqType, replyType, id, seq, bits) {
    const forward = this._echoLegs(events, reqType, id, seq, bits);
    const reverse = this._echoLegs(events, replyType, id, seq, bits);
    return latencyLib.roundTripDetail(forward, reverse);
  }

  // ---------------------------------------------------------------------
  // Run instant (engine/convergence.js)
  // ---------------------------------------------------------------------
  //
  // Every control plane used to finish at t=0, because finish is the only thing it could do:
  // computeStp() blocked its ports and computeOspf() installed its routes before the first packet
  // was sent. That is the converged answer, always. A lab cannot show "power it on and watch it
  // come up" if coming up is instantaneous.
  //
  // `runAtMs` says which instant the question is being asked at. Infinity (the default) means
  // "once everything has converged", which is the behaviour every existing lab and test relies on.
  // A finite value leaves the processes that have not finished yet in the state they would really
  // be in: STP ports Listening or Learning (so they drop traffic), OSPF without its learned routes,
  // VRRP not yet owning the VIP.

  setRunTime(atMs) {
    const n = Number(atMs);
    this.runAtMs = Number.isFinite(n) && n >= 0 ? n : Infinity;
    return this.runAtMs;
  }

  // The schedule of when each process finishes, as data.
  getConvergence() {
    // Rebuilt on every call. It is a pure walk over the device list, and a cache here would be one
    // more thing that can disagree with the topology it describes.
    //
    // After a link change the same timers run again, from the instant of the change: that is what
    // re-convergence is. Without the offset, a lab that broke a cable would report the network as
    // converged because it converged once, hours ago, before the cable was pulled.
    // One truth, on the topology: `markChange()` is what records that the board changed and when. A second field
    // on the simulator used to shadow it (`reconvergeFromMs`), nothing ever set it, and having two answers for one
    // instant is how a schedule ends up built from the wrong one (#1331).
    // The election goes with it: a non-root's ports are paced by the root's timers (#1722), and only the
    // election can say which box that is. When no election has run there is no root to quote, so the schedule
    // reads each device's own configuration - the same fallback `show spanning-tree` makes for its header.
    const fromMs = this.topo.lastChangeAtMs || 0;
    // The election from *before* the change, when this schedule is the one that change produced. A bridge
    // whose own cable stayed up and whose path to the root did not (`stpMaxAgeHold`) holds the old root's
    // BPDU for Max Age; measuring that against the post-change election would credit it to a root it has
    // not heard yet. Any other instant has no such history, and the schedule is built without it.
    const lc = this._lastLinkChange;
    const sameChange = !!(lc && Number(lc.atMs) === Number(fromMs));
    return convergenceLib.buildSchedule(this.topo, {
      fromMs: fromMs,
      stp: this.stpResult,
      stpBefore: sameChange ? lc.stpBefore : null,
      touched: sameChange ? lc.touched : null
    });
  }

  // ---------------------------------------------------------------------
  // Link state (what happens when a cable is pulled)
  // ---------------------------------------------------------------------

  /**
   * setLinkState(linkId, 'up' | 'down', { atMs })
   *
   * Marks a cable up or down *without removing it*, which is the case a lab needs: the port still
   * exists, the cable is still plugged in at both ends, and nothing gets through.
   *
   * A change does three things beyond flipping the flag, all of them what real gear does:
   *   - the spanning tree is rebuilt, so a redundant topology heals around the failure;
   *   - every bridge's MAC table is flushed (a topology change notification), so frames are not
   *     unicast into the port that used to lead somewhere;
   *   - the convergence schedule is re-based at `atMs`, so the seconds after the change are the
   *     seconds during which nothing works.
   */
  /**
   * A configuration change is a topology change.
   *
   * The clock only moved when a cable changed state, so shutting a port - which makes STP run its timers again on
   * every port behind it - left the schedule built from an instant before the change. On a board that had already
   * converged, `_stillConverging()` then answered 0 and a ping crossed a port that should have been listening
   * (#1331). Called by the console on shutdown / no shutdown / switchport, with the instant the operator is
   * standing at.
   */
  markTopologyChange(atMs) {
    const t = (atMs === undefined || atMs === null)
      ? (Number.isFinite(this.runAtMs) ? this.runAtMs : 0)
      : Number(atMs);
    this.topo.markChange(Number.isFinite(t) && t >= 0 ? t : 0);
    this._stpDirty = true;
    this.stpResult = null;
    // `shutdown` on a local port is a direct failure at the box that typed it: its stored BPDU is discarded
    // on the spot, so there is no Max Age wait to carry over. Clearing the record keeps a cable change at
    // the same instant from being read as the reason for it (#1731).
    this._lastLinkChange = null;
    // ...and the power a port was supplying goes with it, at the same instant. A PSE detects and powers a device
    // only while the port is in the no-shutdown state (Catalyst 2960-X 15.2(7)E, Configuring Power over Ethernet), and
    // the vendor's own worked example of a shut PoE port reads `Gi1/0/1 auto off ... 0.0` beside the note
    // "The Gi1/0/1 port is shutdown, and policing is not configured" (Catalyst 3850 16.9 command reference,
    // `show power inline`). The allocation walk already answers that: `computePoe()` iterates `activeInterfaces()`,
    // so a shut port is not in it. But it only ran at the start of a run, so a `shutdown` typed at the console left
    // `show power inline` printing the allocation of the last run - the shut port still `on` at 13.0 W, and the
    // device summary still billing for it, until something else happened to re-run. Recomputing here is the list
    // of effects a cable change has, one entry longer (research/poe-power-follows-shutdown.md).
    this.computePoe();
    return this.topo.lastChangeAtMs;
  }

  setLinkState(linkId, state, opts) {
    const o = opts || {};
    const link = this.topo.getLink(linkId);
    if (!link) return { ok: false, code: 'E_NO_LINK', linkId: linkId };
    if (state !== 'up' && state !== 'down') {
      return { ok: false, code: 'E_BAD_STATE', detail: 'state must be up or down' };
    }

    // A change with no instant named happened at the instant the question is being asked at. `Number(o.atMs) || 0`
    // meant `link down L1` typed in a console sitting at t=60000 recorded the pull at t=0 and then answered
    // "Network converges again at 30000 ms" - half a minute before the moment it was asked about - while
    // `markTopologyChange()` two methods up already used the operator's instant for exactly this reason (#1385).
    // A settled board (Infinity) has no instant, and 0 is where a board's clock starts.
    let atMs;
    if (o.atMs === undefined || o.atMs === null) {
      atMs = Number.isFinite(this.runAtMs) ? this.runAtMs : 0;
    } else {
      const asked = Number(o.atMs);
      if (!Number.isFinite(asked) || asked < 0) {
        return {
          ok: false, code: 'E_BAD_INSTANT', linkId: linkId,
          detail: 'atMs must be a time in milliseconds, at or after 0 (got ' + JSON.stringify(o.atMs) + ')'
        };
      }
      atMs = asked;
    }
    const before = link.state;
    if (o.force !== true && before === state) {
      return { ok: true, linkId: linkId, changed: false, state: state, atMs: atMs };
    }
    // The election as it stands *before* the cable moves (#1731). A non-root that loses its path to the
    // root without losing a port of its own keeps running the old root's timers until that root's BPDU
    // ages out, and only the pre-change election can name that root and its Max Age.
    let stpBefore = this.stpResult;
    if (!stpBefore) {
      // Nothing has asked for the tree yet. Build it against the links as they still are; a lab that
      // cannot span (a half-built board) simply has no history to measure.
      try { this.computeStp(); stpBefore = this.stpResult; } catch (e) { stpBefore = null; }
    }
    link.state = state;

    // Topology change: MAC tables age out instantly in the model, and the tree is rebuilt.
    for (const dev of this.topo.devices.values()) {
      // A topology change notification flushes the forwarding tables. Keeping them would unicast
      // frames into the port that used to lead somewhere, which is the single most common way a
      // real network black-holes after a link failure.
      if (dev.macTable && typeof dev.macTable.clear === 'function') dev.macTable.clear();
      if (dev.macTables && typeof dev.macTables.forEach === 'function') {
        dev.macTables.forEach(function (m) { if (m && typeof m.clear === 'function') m.clear(); });
      }
    }
    // The change is recorded *before* the tree is rebuilt, not after. The rebuild asks the schedule what
    // instant it is recovering from, and the schedule reads both `topo.lastChangeAtMs` and this record:
    // written afterwards, the ports were re-stated against the *previous* change (or t=0), so a port that
    // had just come out of Blocking read Forwarding at the instant the cable moved (#1731).
    this._lastLinkChange = {
      atMs: atMs,
      linkId: linkId,
      // Both ends of the cable that moved. Those two boxes had a port go down, which is the direct
      // failure the model already got right; every other box lost the root, if it did, indirectly.
      touched: [link.a.deviceId, link.b.deviceId],
      stpBefore: stpBefore
    };
    link.stateSinceMs = atMs;
    // The network remembers: a later Simulator on this topology still knows when the cable moved.
    if (typeof this.topo.markChange === 'function') this.topo.markChange(atMs);
    this._stpDirty = true;
    this.recomputeStp();

    // ...and the power the cable was carrying goes and comes back with it, in the same answer. The allocation is
    // a function of the link states - `computePoe()` is the one place that rule lives - so a pulled cable left
    // `show power inline` printing `auto on 13.0 PDA` for a socket that had nothing on it, and the device summary
    // still billing for those watts, until some later command happened to re-run the budget. A real PSE removes
    // PoE within 500 ms of losing the power signature the link carries (Cisco, *Troubleshooting Power over
    // Ethernet*, Catalyst 3750 - research/poe-link-down.md); this model has no clock finer than the instant the
    // operator is standing at, so the answer moves now.
    this.computePoe();

    // How long until this change has finished being absorbed: the schedule's own answer, not the factory's.
    // A tree whose root runs a 4 s forward delay is forwarding again 8 s after the cable moved, and a reply of
    // +30 s here would contradict both the schedule and the header that prints the root's timers (#1722). A
    // link between two boxes that run no bridge has no STP step to wait for, so the old default stands there.
    const sched = this.getConvergence();
    const stpAt = (sched.byProcess && sched.byProcess.stp !== undefined) ? sched.byProcess.stp
      : atMs + convergenceLib.stpTimers({}).forwardAtMs;
    return {
      ok: true, linkId: linkId, changed: true, state: state, atMs: atMs,
      // How long until this change has finished being absorbed.
      reconvergeAtMs: stpAt,
      affects: [link.a.deviceId, link.b.deviceId]
    };
  }

  // The tree is a function of the link states, so it is thrown away and rebuilt rather than
  // patched. Anything that reads stp right after a change sees the network as it is now.
  recomputeStp() {
    // `dev.isBridge` does not exist on any Device: this test was `!undefined`, so the loop below skipped every
    // device and the clear never ran. It was harmless - `computeStp()` replaces each bridge's `stp` object outright
    // - but a reset that cannot run is not a reset (#1399). `isL2()` is the predicate the rebuild itself uses.
    for (const dev of this.topo.devices.values()) {
      if (typeof dev.isL2 === 'function' && !dev.isL2()) continue;
      if (dev.stp) dev.stp.blocked = new Set();
      if (dev.portStates) dev.portStates = new Map();
    }
    this._stpDirty = true;
    try {
      this.computeStp();
    } catch (e) {
      // A half-built topology can legitimately fail to span; the next run rebuilds it.
      this._stpDirty = true;
    }
    return true;
  }

  linkDown(linkId, opts) { return this.setLinkState(linkId, 'down', opts); }
  linkUp(linkId, opts) { return this.setLinkState(linkId, 'up', opts); }

  // Has this process on this device finished by the run instant?
  _converged(process, dev) {
    if (this.runAtMs === Infinity) return true;
    const sched = this.getConvergence();
    const t = convergenceLib.readyAt(sched, process, dev.id);
    return t === null ? true : t <= this.runAtMs;
  }

  // Processes still running at the run instant, earliest first - the honest reason a packet
  // went nowhere.
  _stillConverging() {
    if (this.runAtMs === Infinity) return [];
    const sched = this.getConvergence();
    return convergenceLib.at(sched, this.runAtMs).pending;
  }

  // --- public: run a ping from srcDeviceId to dstIp ---
  ping(srcId, dstIp, opts) {
    opts = opts || {};
    // A count is a loop bound, so an unbounded one is an unbounded amount of work: one request asking for 1e9
    // echoes is roughly 4,600 seconds of engine time and a response nobody can hold. The engine keeps itself
    // bounded and says what it did, rather than trusting every caller to have thought about it (#1379). The
    // surfaces refuse the value with a message; this is the backstop that makes "refuse" optional instead of
    // load-bearing.
    const requested = (opts.count === undefined || opts.count === null || opts.count === '')
      ? null : Number(opts.count);
    const usable = requested !== null && Number.isFinite(requested) && requested >= 1;
    const count = usable ? Math.min(PING_COUNT_MAX, Math.floor(requested)) : PING_COUNT_DEFAULT;
    // Ask the question at an instant, if the caller named one. setRunTime() is the assignment;
    // this is the convenience form, so `ping(a, b, { atMs: 5000 })` cannot quietly be ignored.
    if (opts.atMs !== undefined) this.setRunTime(opts.atMs);
    this.reset();
    // Recompute spanning tree before the run so blocked ports are honoured.
    this.computeStp();
    // Resolve PoE power before the run: an unpowered device must not transmit.
    this.computePoe();
    // Elect the virtual gateways first: a host that pulls a gateway from DHCP should be pulling the
    // address something actually answers for.
    this.computeVrrp();
    // Let hosts pull addresses before anything is asked of them.
    this.computeDhcp();
    // Announce ourselves on every cabled port, the way real gear does on link-up.
    this.announceLldp();
    // Then let the routers hand out IPv6 prefixes, so a host configured for
    // autoconfiguration has an address before anyone asks it to send a packet.
    this.announceRa();
    // Recompute OSPF so learned routes are present before the first packet.
    this.computeOspf();
    // Recompute BGP so learned routes are present before the first packet.
    this.computeBgp();
    const src = this.topo.getDevice(srcId);
    if (!src) throw new Error('Unknown device: ' + srcId);

    // A hostname destination is resolved through the lab's DNS servers before
    // a single packet is sent, exactly like a real host would.
    let target = dstIp;
    let dnsResult = null;
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(String(dstIp))) {
      dnsResult = this.resolveName(src, String(dstIp));
      this._emit({
        type: 'dns', qname: String(dstIp), ok: !!dnsResult.ok,
        address: dnsResult.address || null, server: dnsResult.server || null,
        rcode: dnsResult.rcode, status: dnsResult.status || null
      });
      if (!dnsResult.ok) {
        return {
          events: this.events,
          // Name the failure the resolver actually reported, so a NODATA does not
          // present itself in the timeline as a missing domain (#241).
          replies: [{ seq: 0, success: false,
            reason: 'dns-' + String(dnsResult.status || 'nxdomain').toLowerCase() }],
          step: this.step, success: false, resolved: null, dns: dnsResult
        };
      }
      target = dnsResult.address;
    }

    const id = this._icmpId++;
    const replies = [];
    // How many bits an echo frame puts on the wire. Serialisation time is a
    // function of it, so it is computed once for the whole run.
    const bits = latencyLib.pingFrameBits(opts.payloadSize);
    for (let seq = 0; seq < count; seq++) {
      const startStep = this.step;
      const evStart = this.events.length;
      this._emit({ type: 'ping', src: srcId, dst: target, seq: seq });
      this._sendIcmp(src, target, { type: net.ICMP_ECHO_REQUEST, code: 0, id: id, seq: seq });
      this._run();
      const got = this.icmpReplies.filter(function (r) {
        return r.dst === srcId && r.id === id && r.seq === seq;
      })[0];
      // Time the frame actually spent: propagation in the medium of every link
      // crossed, twice (out and back), serialisation at every port twice, and
      // store-and-forward at every device in between. `hops` stays what it always
      // was -- the queue-step count -- so callers that use it are unaffected.
      const delay = got
        ? this._roundTripFor(this.events.slice(evStart), net.ICMP_ECHO_REQUEST, net.ICMP_ECHO_REPLY, id, seq, bits)
        : null;
      // A run asked at an instant before everything has converged deserves the reason, not just
      // silence: "no reply" and "the spanning tree is still learning" look identical otherwise.
      const pending = got ? [] : this._stillConverging();
      // "No reply" and "nothing was listening" are different, and a run that failed on an unanswered ARP
      // used to report neither: the reply carried `reason: null` while the real answer - nobody answered
      // the ARP for that address - sat in the event log it had just thrown away.
      // The slice starts at the `ping` event, but the run may have emitted discards *before* it (a protocol
      // announcement from an earlier step, a shut port noticed on the way in). Those belong to this run too, so
      // the whole event log is searched, not just the slice (#1431).
      const lost = got ? null : this._lastDiscard(this.events, srcId);
      // An echo can fail because an *error* came back rather than because nothing did: a router on the path with
      // no route for the destination answers with ICMP destination-unreachable (type 3), and a box marks that
      // probe `U` - "." is the timeout character and nothing else (Cisco doc 12778, "Possible Output Characters
      // From the Ping Facility": `U` = "A destination unreachable error PDU was received").
      //
      // The error was already recorded here, per seq, by the ICMP path (`_handleIcmp`, `this.icmpErrors`); no
      // caller ever read it back, so a `ping` that drew an unreachable and a `ping` into silence produced the
      // same reply object and therefore the same `.` on the console. Reading it back is the whole fix: the
      // reply says an error arrived, who sent it and what code it carried, and the view spells the mark.
      // research/ping-unreachable-letter.md.
      const err = got ? null : (this.icmpErrors.filter(function (e) {
        return e.dst === srcId && e.seq === seq && e.step >= startStep;
      })[0] || null);
      // Only type 3 is the `U`. A type-11 (time exceeded) can only happen to an echo caught in a forwarding loop,
      // and the old chart gives that its own mark (`&`, "packet lifetime exceeded") which no modern capture in
      // hand confirms - so it is left unmapped rather than relabelled as an unreachable.
      const unreachable = !!(err && err.errorType === net.ICMP_DEST_UNREACH);
      replies.push({
        seq: seq,
        success: !!got,
        // A destination-unreachable is not a drop the engine failed to explain: it is an answer, and one the
        // reader has to be able to tell from silence. `reason` stays the loss sentence (which names the box that
        // recorded the drop), and the four fields below are the ICMP error that came back.
        unreachable: unreachable,
        unreachableFrom: unreachable ? err.from : null,
        errorType: unreachable ? err.errorType : null,
        errorCode: unreachable ? err.code : null,
        reason: got ? null : (pending.length ? 'converging' : (lost || null)),
        pending: pending.map(function (e) {
          return { process: e.process, device: e.device.name, readyAtMs: e.readyAtMs };
        }),
        convergingUntilMs: pending.length ? pending[0].readyAtMs : null,
        hops: got ? (got.step - startStep) : null,
        rtt: delay ? delay.totalMs : null,
        rttUs: delay ? delay.totalUs : null,
        lengthKnown: delay ? delay.lengthKnown : null,
        delay: delay
      });
    }
    // `count` is what was actually sent, and `requestedCount` is what the caller asked for (null when it asked
    // for nothing). A caller that sent 5000 and got 50 back can see the difference instead of guessing.
    return {
      events: this.events, replies: replies, step: this.step,
      success: replies.some(function (r) { return r.success; }),
      resolved: target, dns: dnsResult,
      count: count, requestedCount: usable ? Math.floor(requested) : null,
      // The instant this answer is about, from the simulator that produced it - not from the command that asked.
      // `null` means no particular instant (the lab is settled), which is a different statement from t=0.
      runAtMs: Number.isFinite(this.runAtMs) ? this.runAtMs : null
    };
  }

  // Traceroute: the same echo frame, aimed at one hop at a time.
  //
  // Each probe carries a TTL of n, so the nth router on the path expires it and answers
  // with ICMP time-exceeded - which only exists because _forwardL3 now sends it. The probe
  // that reaches the destination comes back as an ordinary echo reply. A probe that produces
  // neither is reported as '*', the way the real command prints a silent hop.
  //
  // Three probes per hop, not one (#1755). A Cisco-style `traceroute` sends `Probe count [3]` probes at every
  // TTL and prints a figure for each - `1 172.16.12.2 4 msec 4 msec 4 msec` - so a hop line is the address
  // followed by three results. This command used to send one probe and print one hop, which meant a trace
  // carried no time at all: the one number a trace exists to produce was the one the answer left out, while
  // `ping`, running on the same latency model, printed it. Each probe is timed here from the frames it really
  // put on the wire (`_traceProbe`), so the three figures are three measurements, not one figure copied.
  // A deterministic model gives the same path delay to three identical probes, so in a settled lab the three
  // figures agree to the last digit; that is stated in the docs rather than dressed up with invented jitter.
  traceroute(srcId, dstIp, opts) {
    opts = opts || {};
    // 30 is the vendor default and 255 the top of the range a `traceroute` hop cap may take (CBS 250/350:
    // `ttl max-ttl ... (Range: 1-255)`; ASR 5000: `maxttl` "an integer from 1 through 255"), so the console's
    // own cap and this clamp cannot disagree about what `max 255` means (research/traceroute-hop-cap.md).
    const maxHops = Math.min(Math.max(parseInt(opts.maxHops, 10) || 30, 1), 255);
    const probeCount = Math.min(Math.max(parseInt(opts.probes, 10) || 3, 1), 10);
    this.reset();
    this.computeStp();
    this.computePoe();
    this.announceLldp();
    this.announceRa();
    this.computeOspf();
    this.computeBgp();

    const src = this.topo.getDevice(srcId);
    if (!src) throw new Error('Unknown device: ' + srcId);
    const target = String(dstIp);
    const bits = latencyLib.pingFrameBits();
    const hops = [];
    let reached = false;

    for (let ttl = 1; ttl <= maxHops; ttl++) {
      const probes = [];
      for (let p = 0; p < probeCount; p++) probes.push(this._traceProbe(src, srcId, target, ttl, bits));
      const answered = probes.filter(function (p) { return p.reached; })[0];
      const errProbe = probes.filter(function (p) { return p.errorType; })[0];
      const silent = probes.filter(function (p) { return !p.reached && !p.errorType; })[0] || {};
      if (answered) {
        hops.push({
          ttl: ttl, address: target, dev: null, reached: true, reason: 'echo-reply',
          rttMs: answered.rttMs, probes: probes
        });
        reached = true;
        break;
      }
      if (errProbe) {
        hops.push({
          ttl: ttl, address: errProbe.address, dev: null, reached: false,
          reason: errProbe.errorType === net.ICMP_TIME_EXCEEDED ? 'time-exceeded' : 'unreachable',
          errorType: errProbe.errorType, code: errProbe.code,
          rttMs: errProbe.rttMs, probes: probes
        });
        if (errProbe.errorType === net.ICMP_DEST_UNREACH) break;
        continue;
      }
      hops.push({
        ttl: ttl, address: null, dev: null, reached: false, reason: 'no-reply',
        dropped: silent.dropped || null, probes: probes
      });
      // A recorded drop is final for this path: the probe never crossed that link, so a larger TTL
      // cannot take a different road. Stop where the wire stopped instead of printing the same
      // star twenty-eight more times.
      if (silent.dropped && FINAL_DROP.test(silent.dropped)) break;
      if (!silent.sent) break;
    }

    return { events: this.events, hops: hops, step: this.step, success: reached, target: target };
  }

  // One traceroute probe at one TTL, and what came back for it.
  //
  // Nothing came back, and that is two different statements the engine can tell apart: the probe was
  // *dropped* for a reason it recorded (a cable that is down, a port that is shut, an ACL that refused it),
  // or it walked off into silence. Reporting both as thirty identical stars hides a pulled cable behind the
  // same output as a firewall that eats probes - and the trace is the evidence an operator pastes into a
  // ticket, so it must not say less than the `ping` running beside it (#1516).
  _traceProbe(src, srcId, target, ttl, bits) {
    const id = this._icmpId++;
    const evStart = this.events.length;
    const errStart = this.icmpErrors.length;
    this._emit({ type: 'traceroute-probe', src: srcId, dst: target, ttl: ttl });
    this._sendIcmp(src, target, { type: net.ICMP_ECHO_REQUEST, code: 0, id: id, seq: ttl }, ttl);
    this._run();
    const win = this.events.slice(evStart);

    const replied = this.icmpReplies.filter(function (r) {
      return r.dst === srcId && r.id === id && r.seq === ttl;
    })[0];
    if (replied) {
      const detail = this._roundTripFor(win, net.ICMP_ECHO_REQUEST, net.ICMP_ECHO_REPLY, id, ttl, bits);
      return {
        answered: true, reached: true, address: target,
        rttMs: detail ? detail.totalMs : null, sent: true, dropped: null
      };
    }

    const errors = this.icmpErrors.slice(errStart).filter(function (e) {
      return e.dst === srcId && e.seq === ttl;
    });
    const err = errors[0];
    if (err) {
      // An ICMP error is a different frame, so the two halves of the round trip are measured separately: the
      // outbound legs are the echo request's, and the return legs are the error's own. An error quotes the
      // original sequence number but carries a fresh id (`_icmpErrorTo` stamps one), which is why the id is
      // not part of the return-leg match - a match on id there would find no leg and report no time.
      const forward = this._echoLegs(win, net.ICMP_ECHO_REQUEST, id, ttl, bits);
      const reverse = this._echoLegs(win, err.errorType, null, ttl, bits);
      const detail = latencyLib.roundTripDetail(forward, reverse);
      return {
        answered: true, reached: false, address: err.from,
        errorType: err.errorType, code: err.code,
        rttMs: detail ? detail.totalMs : null, sent: true, dropped: null
      };
    }

    // A probe that was stopped by a wire or a port outranks a conclusion drawn from the silence
    // that followed it: `_lastDiscard` ranks "no ARP reply from X" above an unranked "link down",
    // which is the right reading for a ping but hides the cause from a trace. So the structural
    // causes are looked for first here, and only then does the ranking decide.
    let hard = null;
    for (let i = 0; i < win.length; i++) {
      const cause = this._discardReason(win[i]);
      if (cause && FINAL_DROP.test(String(cause))) { hard = { why: String(cause), ev: win[i] }; break; }
    }
    const why = hard ? this._sayWhoDropped(hard.why, hard.ev, srcId) : this._lastDiscard(win, srcId);
    const sent = win.some(function (e) { return e.type === 'forward'; });
    return {
      answered: false, reached: false, address: null, rttMs: null,
      errorType: null, sent: sent, dropped: why || null
    };
  }

  // ---------------------------------------------------------------------
  // Spanning tree (802.1D)
  // ---------------------------------------------------------------------

  // The link attached to (devId, iface), or null.
  _linkAt(devId, ifaceName) {
    for (const l of this.topo.links.values()) {
      const e = l.endpoint(devId, ifaceName);
      if (e) return l;
    }
    return null;
  }

  // Logical port name for a physical port: LAG members collapse into one port.
  //
  // A member whose two ends never negotiated is not in the bundle, so the spanning tree has to see the ordinary
  // port it has become: the hardware puts an unnegotiated member into an independent state and it "continues to
  // carry data traffic as would any other single link" (Cisco, Configuring EtherChannels). Grouping it under
  // `lag-N` while the data plane sends its frames as itself is two answers to one question - and it hides the
  // loop the two parallel links make, so the tree would block neither of them (#fidelity: LACP passive/passive).
  _logicalPortName(dev, ifaceName) {
    const lag = dev.lagFor ? dev.lagFor(ifaceName) : null;
    if (!lag) return ifaceName;
    if (lagLib.memberSuspension(dev, ifaceName, this.topo)) return ifaceName;
    return 'lag-' + lag.id;
  }

  // Build the STP graph and mark blocking ports on each device.
  computeStp() {
    const bridges = [];
    for (const dev of this.topo.devices.values()) {
      if (!dev.isL2()) continue;

      // Group physical ports into logical ports (one per LAG).
      const groups = {};
      for (const iface of dev.interfaces.values()) {
        if (!iface.peer) continue;
        // A port that cannot carry a frame is not a port as far as the spanning tree is concerned - that is
        // precisely how a redundant topology heals itself when a link fails.
        //
        // This asked only whether the *cable* was up, so a port someone shut, and a port whose far end
        // someone shut, stayed in the tree as usable edges. The tree then went on blocking the port that
        // would have healed the ring: a four-switch ring with one port shut left a whole switch with no path
        // to the rest of the network, while pulling the same cable healed it (#1274).
        if (dev.ifaceStatus(iface, this.topo).status !== 'up') continue;
        const key = this._logicalPortName(dev, iface.name);
        if (!groups[key]) groups[key] = [];
        groups[key].push(iface);
      }

      const ports = [];
      for (const key of Object.keys(groups)) {
        const members = groups[key];
        const first = members[0];
        const peerDev = this.topo.getDevice(first.peer.deviceId);
        const link = this._linkAt(dev.id, first.name);
        let cost = stpLib.costForSpeedMbps(link ? link.speedMbps : null);
        // Members are counted only while their own link is up, which is what the vendor means by the sum of
        // the *active* member interfaces (a member whose port is shut, or whose far end is shut, is not
        // contributing bandwidth).
        //
        // The number is the vendor's own row for the member count, read off the short-method GEC table:
        //
        //   members of 1 Gb   1    2    3    4    5    6    7    8
        //   short Cost        4    3    2    2    2    2    2    1
        //   long Cost     20000 10000 6666 5000 4000 3333 2857 2500
        //
        // Two sources give it. The table itself is the one Cisco's community answer prints for
        // `N x 1 Gbps` (community.cisco.com/t5/switching/etherchannel-and-stp/m-p/1543217, whose long column
        // matches the 10,000 a 9600 prints for a two-member bundle in doc 221588), and a live capture on IOS XE
        // 17.18.2 prints `Po1 ... FWD 3` for two 1 Gb members and 1 for eight (pinglabz.com/etherchannel-
        // spanning-tree). So two members cost one less than a single member (4 -> 3), not half: this line used
        // to divide by the member count, printing 2 for a two-member bundle and 1 for three - numbers no box
        // prints - because the division was the only arithmetic in hand. The divisor that reproduces every row
        // above is sqrt(members); it is a fit to the eight published rows, not a vendor formula, so the figure
        // it produces for a bundle of faster members is derived rather than quoted. research/port-channel-
        // path-cost.md carries the table, both captures and what is still open.
        if (members.length > 1) cost = Math.round(cost / Math.sqrt(members.length));
        ports.push({
          name: key,
          cost: cost,
          to: (peerDev && peerDev.isL2())
            ? { bridge: peerDev.id, port: this._logicalPortName(peerDev, first.peer.iface) }
            : null
        });
      }

      // The bridge ID's address is the lowest MAC on the box, which is a property of the device rather than of
      // any one port. Device.lowestInterfaceMac() owns the rule so the header block can print the same address
      // when no simulation has run (#1713).
      const mac = dev.lowestInterfaceMac();

      bridges.push({
        key: dev.id,
        // Not `|| default`: 0 is a legal bridge priority and the best one there is, so truthiness
        // turned "this box must be root" into "this box must not" (#1364).
        priority: (dev.config && dev.config.stpPriority !== null && dev.config.stpPriority !== undefined)
          ? dev.config.stpPriority
          : stpLib.STP_DEFAULT_PRIORITY,
        mac: mac || '00:00:00:00:00:00',
        ports: ports
      });
    }

    const res = stpLib.runStp({ bridges: bridges });
    this.stpResult = res;

    // Reset, then apply decisions back onto physical ports.
    for (const dev of this.topo.devices.values()) {
      if (!dev.isL2()) continue;
      dev.stp = { blocked: new Set(), states: {}, roles: {}, costs: {} };
    }
    for (const bridgeKey of Object.keys(res.ports || {})) {
      const dev = this.topo.getDevice(bridgeKey);
      if (!dev || !dev.stp) continue;
      const portMap = res.ports[bridgeKey];
      for (const logicalName of Object.keys(portMap)) {
        const info = portMap[logicalName];
        dev.stp.states[logicalName] = info.state;
        dev.stp.roles[logicalName] = info.role;
        // The cost the election charged this logical port, kept for `show spanning-tree`: the table's
        // `Cost` cell and the path the tree chose are one number, read from one place.
        dev.stp.costs[logicalName] = info.cost;
        if (info.state === 'blocking') {
          // mark every physical member of this logical port as blocked
          for (const iface of dev.interfaces.values()) {
            if (this._logicalPortName(dev, iface.name) === logicalName) {
              dev.stp.blocked.add(iface.name);
            }
          }
        }
      }
    }

    // A port that is *destined* to forward is not forwarding yet: it is somewhere between
    // Listening and Learning, and it drops traffic in both. This is the whole point of asking a
    // question at an instant - the cable is green, the switch is up, and nothing passes.
    if (this.runAtMs !== Infinity) {
      // One schedule for the whole loop: it is where the *instant* each box finishes lives, and a port's
      // state cannot be counted without it (#1731).
      const sched = this.getConvergence();
      for (const dev of this.topo.devices.values()) {
        if (!dev.isL2() || !dev.stp) continue;
        const entry = sched.entries.filter(function (e) {
          return e.process === 'stp' && e.deviceId === dev.id;
        })[0] || null;
        if (!entry || entry.readyAtMs <= this.runAtMs) continue;
        for (const logicalName of Object.keys(dev.stp.states || {})) {
          const steady = dev.stp.states[logicalName];
          if (steady === 'blocking') continue;
          // Paced by the timers in force, which on a non-root are the root's (#1722), from the instant the
          // schedule was re-based - the change, plus any Max Age this box waited out first (#1731). The
          // steady-state answer above came from the same election, so the two halves cannot disagree.
          const now = convergenceLib.stpPortStateAt(dev, true, this.runAtMs,
            convergenceLib.stpTimersInForce(dev, convergenceLib.stpRootOf(this.topo, res, dev)), entry);
          dev.stp.states[logicalName] = now;
          if (!convergenceLib.stpForwardsIn(now)) {
            for (const iface of dev.interfaces.values()) {
              if (this._logicalPortName(dev, iface.name) === logicalName) {
                dev.stp.blocked.add(iface.name);
              }
            }
          }
        }
      }
    }
    this._stpDirty = false;
    return res;
  }

  // ---------------------------------------------------------------------
  // VRRP (engine/vrrp.js)
  // ---------------------------------------------------------------------
  //
  // The election was implemented and never called: a lab could configure a virtual gateway and no
  // device would answer for it, so every host pointing at the VIP black-holed and the failure looked
  // like a routing mistake. This runs the election over each L2 segment before the first packet,
  // hands the winner its group's addresses, and lets ownsIpOn() serve them.
  //
  // Candidates are the routers in the same broadcast domain with the same vrid - a VRRP peer that
  // cannot hear you is not a peer - and the winner answers ARP with the group's virtual MAC, which
  // is what makes a failover invisible to the hosts.

  computeVrrp() {
    const events = [];
    // One pass = one answer. Re-running the election must not leave the previous verdicts behind, or a
    // router that lost mastership would keep its old record and go on claiming it (#1241).
    this.vrrpByDevice = new Map();
    for (const dev of this.topo.devices.values()) dev.clearVrrp();

    // Group the candidates by (segment, vrid): peers are whoever shares a broadcast domain.
    const elections = new Map();
    for (const dev of this.topo.devices.values()) {
      const groups = Array.isArray(dev.config && dev.config.vrrp) ? dev.config.vrrp : [];
      for (const raw of groups) {
        const g = vrrpLib.normalizeGroup(raw);
        if (!g.ips.length) continue;
        const ifaceName = dev.resolveIface(g.interfaceName || '') || dev.interfaces.get(g.interfaceName);
        if (!ifaceName) continue;
        if (ifaceName.enabled === false || !ifaceName.ip) continue;

        // A virtual address that is not in the interface's own subnet cannot be a gateway for that wire:
        // the hosts it is meant for would not consider it local. The CLI refuses to configure one, and a
        // group restored from a file written before that check does not take part either (#1245).
        const usableIps = ifaceName.mask
          ? g.ips.filter(function (ip) { return net.sameSubnet(ip, ifaceName.ip, ifaceName.mask); })
          : [];
        if (!usableIps.length) continue;
        const group = Object.assign({}, g, { ips: usableIps });

        // The set of routers that can hear each other on this interface.
        const segment = segmentLib.segmentOf(this.topo, dev, ifaceName.name);
        // A VRRP peer is a device that can hold an L3 address in this domain. There is no
        // isRouter() on Device - the capability is isL3(), and a bridged L3 switch can hold a
        // virtual gateway too.
        const peerIds = segment
          .filter(function (e) { return e.device && e.device.isL3 && e.device.isL3(); })
          .map(function (e) { return e.device.id; });
        peerIds.push(dev.id);
        const key = peerIds.slice().sort().join('|') + '#vrid' + g.vrid;

        if (!elections.has(key)) {
          elections.set(key, { vrid: g.vrid, group: group, peerIds: peerIds, candidates: [] });
        }
        const e = elections.get(key);
        if (!e.candidates.some(function (c) { return c.id === dev.id; })) {
          e.candidates.push({
            id: dev.id, dev: dev, iface: ifaceName,
            priority: g.priority, ip: ifaceName.ip,
            // A group on a down interface relinquishes mastership - that is the failover every
            // lab is built to demonstrate.
            up: ifaceName.enabled !== false && !!(ifaceName.ip)
          });
        }
      }
    }

    for (const e of elections.values()) {
      // Only routers that actually belong to the segment and run this vrid can win it.
      const voters = e.candidates.filter(function (c) { return e.peerIds.indexOf(c.id) !== -1; });
      if (!voters.length) continue;

      const res = vrrpLib.electMaster(voters.map(function (c) {
        return { id: c.id, priority: c.priority, ip: c.ip, up: c.up };
      }), e.group);

      const master = voters.filter(function (c) { return c.id === res.masterId; })[0];
      if (!master) continue;

      // A master whose own group has not finished converging does not own the VIP yet.
      const owning = this._converged('vrrp', master.dev);
      if (owning) {
        master.dev.claimVrrp({
          vrid: e.vrid, iface: master.iface.name,
          ips: e.group.ips, mac: vrrpLib.virtualMac(e.vrid)
        });
        // A gratuitous ARP per virtual address, and it is not decoration: a switch's MAC table
        // still points the virtual MAC at the *old* master's port, so without this every frame for
        // the gateway is unicast into a box that no longer owns it and black-holes. This is exactly
        // why real VRRP masters send one on takeover.
        for (const vip of e.group.ips) {
          this._sendGratuitousArp(master.dev, master.iface, vip, vrrpLib.virtualMac(e.vrid));
          events.push({
            type: 'garp', dev: master.dev.id, devName: master.dev.name, iface: master.iface.name,
            ip: vip, mac: vrrpLib.virtualMac(e.vrid), vrid: e.vrid
          });
        }
      }

      // Record the verdict once per candidate port, so any router in the group can answer "who is the
      // master, and has it got the address yet?" without re-running the election.
      //
      // The priority quoted here is the one the group voted with, which is the election's own number:
      // an address owner runs at 255 whatever it is configured with, so `priority` is the effective
      // value and `configured` keeps the typed one beside it (#1727).
      const eff = new Map(res.candidates.map(function (c) { return [c.id, c]; }));
      const candidates = voters.map(function (c) {
        const e = eff.get(c.id) || { priority: c.priority, configured: c.priority, owner: false };
        return { id: c.id, name: c.dev.name || c.id, priority: e.priority,
          configured: e.configured, owner: e.owner, up: c.up };
      });
      for (const c of voters) {
        const list = this.vrrpByDevice.get(c.id) || [];
        list.push({
          vrid: e.vrid,
          iface: c.iface.name,
          segment: e.peerIds.slice(),
          ips: e.group.ips.slice(),
          masterId: master.dev.id,
          masterName: master.dev.name || master.dev.id,
          masterIface: master.iface.name,
          // The address, because that is what `show vrrp` is for: the master's own interface address is
          // the thing a fault report quotes, and it fits a column.
          masterIp: master.iface.ip || null,
          // The master's priority as the group counts it: 255 when it owns the virtual address.
          masterPriority: (eff.get(master.dev.id) || { priority: master.priority }).priority,
          owning: owning,
          mac: vrrpLib.virtualMac(e.vrid),
          candidates: candidates,
          reason: res.reason
        });
        this.vrrpByDevice.set(c.id, list);
      }

      events.push({
        type: 'vrrp', vrid: e.vrid, ips: e.group.ips.slice(),
        master: master.dev.id, masterName: master.dev.name, iface: master.iface.name,
        priority: (eff.get(master.dev.id) || { priority: master.priority }).priority,
        reason: res.reason,
        backups: voters.filter(function (c) { return c.id !== master.dev.id; })
          .map(function (c) { return c.dev.name; }),
        mac: vrrpLib.virtualMac(e.vrid),
        owning: owning
      });
    }

    for (const ev of events) this._emit(ev);
    return events;
  }

  // What has crossed one port of one device, or null when counters are not available at all. The
  // difference matters: "not measured" and "measured zero" are different answers (#1251).
  // What a device threw away, by reason - the other half of "what crossed this port".
  dropsFor(devId) {
    return flowLib.dropsFor(this.flowState, devId);
  }

  portCounters(devId, port) {
    if (!this.flowState) return null;
    return flowLib.portCounters(this.flowState, devId, port);
  }

  // The VRRP verdicts that involve this device: one entry per configured group on a port that took part
  // in an election. Empty means either no group is configured or no election has run.
  vrrpFor(devId) {
    return (this.vrrpByDevice && this.vrrpByDevice.get(devId)) || [];
  }

  // A gratuitous ARP: a broadcast *request* whose sender address is the address being announced,
  // so every switch relearns the MAC on the new port and every host replaces a stale cache entry.
  _sendGratuitousArp(dev, iface, ip, mac) {
    if (!iface || iface.enabled === false) return null;
    const frame = arpRequest(mac, ip, ip);
    this._sendFromOwnIp(dev, iface, frame, portPvid(iface));
    return frame;
  }

  // ---------------------------------------------------------------------
  // DHCP (engine/dhcp.js, engine/segment.js)
  // ---------------------------------------------------------------------
  //
  // The library modelled the exchange completely and nothing called it: `ip address dhcp` set a
  // flag, no DISCOVER was ever sent, and the host stayed unaddressed for the life of the lab. This
  // is the caller.
  //
  // A DISCOVER is a broadcast, so the servers are whatever sits in the same broadcast domain and
  // holds a pool covering its own interface subnet. The exchange runs before the first packet the
  // user asked for, which is when a real host would have done it too.

  computeDhcp() {
    const events = [];
    for (const dev of this.topo.devices.values()) {
      // Which interfaces are asking?
      const clients = [];
      for (const iface of dev.interfaces.values()) {
        if (iface.dhcp && iface.enabled !== false) clients.push(iface);
      }
      if (!clients.length) continue;

      // A run asked at an instant before the exchange finished leaves the host unaddressed, which
      // is exactly what a real host is at that moment - and the ping path reports it as converging
      // rather than as a broken lab.
      if (!this._converged('dhcp', dev)) continue;

      for (const clientIface of clients) {
        const segment = segmentLib.segmentOf(this.topo, dev, clientIface.name);
        const servers = segment.filter(function (e) {
          return e.device && e.device !== dev && e.device.config &&
            Array.isArray(e.device.config.dhcpPools) && e.device.config.dhcpPools.length &&
            e.iface.ip;
        });

        const result = this._runDhcpExchange(dev, clientIface, servers);
        events.push(result.event);
        if (result.lease) {
          clientIface.ip = result.lease.ip;
          clientIface.mask = result.lease.mask;
          clientIface.dhcpLease = result.lease;
          if (result.lease.gateway) {
            // A box that routes installs the lease's router as a default *route* at distance 254; a host or an
            // L2 switch has no routing table, so the same number is its default gateway. One lease, two
            // mechanisms - `ip default-gateway` and a DHCP-installed default are different things.
            if (dev.isL3()) {
              dev.dhcpGateway = result.lease.gateway;
            } else if (!dev.config.defaultGateway) {
              dev.config.defaultGateway = result.lease.gateway;
            }
          }
          this.dhcpLeases.push(result.lease);
        } else if (dev.dhcpGateway && clientIface.dhcpLease === undefined) {
          // No lease this run means no router from one either; a stale default route would outlive the
          // address that came with it.
          dev.dhcpGateway = null;
        }
      }
    }
    for (const e of events) this._emit(e);
    return events;
  }

  // Leases are counted in seconds (dhcp.js STEP_SECONDS), while a run is asked at an instant in milliseconds.
  // One conversion, in one place, so a lease granted at t=5000 ms is not stamped as if it were granted at 0.
  _dhcpNowSec() {
    return Number.isFinite(this.runAtMs) ? Math.floor(this.runAtMs / 1000) : null;
  }

  // A deleted server takes its lease table with it, the same way a deleted device takes its counters (#1427, #1429):
  // otherwise a device created later with the same id inherits the dead one's bindings.
  static forgetDhcpState(topo, devId) {
    if (!topo || !topo.dhcpStates) return false;
    if (!topo.dhcpStates.has(devId)) return false;
    topo.dhcpStates.delete(devId);
    return true;
  }

  // The server's own binding table, as a plain sorted array. The exchange has always recorded leases and nothing
  // could ever read them (#1373).
  dhcpBindings(devId) {
    const state = this._dhcpStates && this._dhcpStates.get(devId);
    if (!state) return [];
    const nowSec = this._dhcpNowSec();
    return dhcpLib.leaseTable(state, nowSec === null ? undefined : nowSec);
  }

  // One client, one interface, one DISCOVER -> OFFER -> REQUEST -> ACK.
  _runDhcpExchange(client, clientIface, servers) {
    const mac = clientIface.mac || (client.macAddress || '00:00:00:00:00:00');
    const base = {
      type: 'dhcp', client: client.id, clientName: client.name,
      iface: clientIface.name, mac: mac
    };

    if (!servers.length) {
      return {
        lease: null,
        event: Object.assign({}, base, {
          phase: 'failed', reason: 'no-server',
          detail: 'no DHCP server in this broadcast domain'
        })
      };
    }

    // A server answers only for a pool that covers the subnet its own interface is in. The first
    // match wins, in device order, so a run is deterministic.
    let chosen = null;
    for (const s of servers) {
      for (const rawPool of s.device.config.dhcpPools) {
        const pool = dhcpLib.normalizePool(rawPool);
        const check = dhcpLib.validatePool(pool);
        if (!check.ok) continue;
        // The question is "is this server's interface inside the pool's subnet", not "could this
        // address be handed out" - the gateway is deliberately not allocatable, and asking
        // ipInPool() would reject every correctly configured router.
        if (net.ipInSubnet(s.iface.ip, pool.network, pool.mask)) {
          chosen = { server: s, pool: pool };
          break;
        }
      }
      if (chosen) break;
    }

    if (!chosen) {
      return {
        lease: null,
        event: Object.assign({}, base, {
          phase: 'failed', reason: 'no-pool',
          server: servers[0].device.id, serverName: servers[0].device.name,
          detail: 'the address of ' + servers[0].iface.ip + ' is in none of the server pools'
        })
      };
    }

    const serverDev = chosen.server.device;
    if (!this._dhcpStates.has(serverDev.id)) {
      this._dhcpStates.set(serverDev.id, dhcpLib.createLeaseState());
    }
    const state = this._dhcpStates.get(serverDev.id);

    // A lease that has lapsed frees its address. Nothing ever called expireLeases(), so an expired binding held
    // its address for the life of the process and a pool could be exhausted by clients that were long gone.
    const nowSec = this._dhcpNowSec();
    if (nowSec !== null) dhcpLib.expireLeases(state, nowSec);
    const leaseStep = nowSec === null ? this.step : nowSec;

    const offer = dhcpLib.handleDiscover(chosen.pool, state, { mac: mac, step: leaseStep });
    if (!offer) {
      return {
        lease: null,
        event: Object.assign({}, base, {
          phase: 'failed', reason: 'pool-exhausted',
          server: serverDev.id, serverName: serverDev.name, pool: chosen.pool.name,
          detail: 'pool ' + chosen.pool.name + ' has no address left to offer'
        })
      };
    }

    const ack = dhcpLib.handleRequest(chosen.pool, state, {
      mac: mac, requestedIp: offer.ip, step: leaseStep
    });
    if (!ack || ack.type !== dhcpLib.DHCP_MESSAGE_TYPES.ACK) {
      return {
        lease: null,
        event: Object.assign({}, base, {
          phase: 'failed', reason: 'nak',
          server: serverDev.id, serverName: serverDev.name, pool: chosen.pool.name,
          detail: 'the server refused to acknowledge ' + offer.ip
        })
      };
    }

    // normalizePool() already resolved the lease to seconds; taking it from there keeps the
    // configured value instead of quietly reporting the library default. `Number('infinite')` is NaN, so the
    // unlimited lease is asked for in the one place that knows what the word means - and the answer is the value
    // the handshake carries, 0xffffffff (#fidelity: lease infinite).
    const leaseSec = dhcpLib.leaseSeconds(chosen.pool);
    return {
      lease: {
        ip: ack.ip, mask: chosen.pool.mask,
        gateway: chosen.pool.gateway || null,
        dns: (chosen.pool.dns || []).slice(),
        server: chosen.server.iface.ip, pool: chosen.pool.name,
        leaseSec: leaseSec, client: client.id, iface: clientIface.name, mac: mac
      },
      event: Object.assign({}, base, {
        phase: 'ack', ok: true, ip: ack.ip, mask: chosen.pool.mask,
        server: serverDev.id, serverName: serverDev.name,
        serverIp: chosen.server.iface.ip, pool: chosen.pool.name,
        gateway: chosen.pool.gateway || null, leaseSec: leaseSec
      })
    };
  }

  // ---------------------------------------------------------------------
  // OSPF route installation
  // ---------------------------------------------------------------------

  // Default OSPF interface cost from the link rate. The arithmetic lives in ospf.costForSpeed() so the
  // console, the SPF and a unit test all divide by the same reference bandwidth (100 Mbps, IOS's default).
  _ospfCost(iface) {
    return ospfLib.costForSpeed(iface && iface.speed);
  }

  // Every unordered pair of OSPF-speaking ports that can hear each other's Hellos.
  //
  // A Hello is a multicast that goes everywhere in its broadcast domain and stops at a router, which
  // is exactly the walk `segmentOf()` performs for DHCP (`engine/segment.ts`): it crosses bridges,
  // honours the VLAN a port is in, and passes nothing on a link that is down or a port the spanning
  // tree is holding in a non-forwarding state. Asking it per OSPF interface therefore gives the real
  // neighbour set of a *segment*, not of a cable - and a segment of two routers joined by one cable
  // answers with the same single pair the old per-link walk did, so nothing about a two-router lab
  // changed.
  //
  // The list is deduplicated by the pair, because a segment is walked once from each end: from r1
  // the walk sees r2 and r3, and from r2 it sees r1 and r3, and r1/r2 must be offered to the checks
  // once or the model would hold two adjacencies between one pair of ports.
  _ospfSegmentPairs(byId) {
    const pairs = [];
    const seen = new Set();
    for (const devId of Object.keys(byId)) {
      const entry = byId[devId];
      const dev = entry.dev;
      for (const i of dev.interfaces.values()) {
        if (!i.enabled || !i.ip || !i.mask) continue;
        if (entry.entry.interfaces.every(function (x) { return x.name !== i.name; })) continue;
        const ends = segmentLib.segmentOf(this.topo, dev, i.name);
        for (const ep of ends) {
          if (!ep || !ep.device || !ep.iface) continue;
          const peerEntry = byId[ep.device.id];
          if (!peerEntry || peerEntry.dev.id === dev.id) continue;
          const pi = ep.iface;
          if (pi.enabled === false || !pi.ip || !pi.mask) continue;
          const a = dev.id + '/' + i.name, b = peerEntry.dev.id + '/' + pi.name;
          const key = a < b ? a + '|' + b : b + '|' + a;
          if (seen.has(key)) continue;
          seen.add(key);
          pairs.push({ aId: dev.id, aIface: i.name, bId: peerEntry.dev.id, bIface: pi.name });
        }
      }
    }
    return pairs;
  }

  // Run OSPF over the live topology and install the resulting routes on each
  // router as dev.ospfRoutes, which Device.routeTo() consults.
  computeOspf() {
    const routers = [];
    const byId = Object.create(null);

    for (const dev of this.topo.devices.values()) {
      dev.ospfRoutes = [];
      // What the neighbours and the interfaces looked like when SPF ran. OSPF could be configured and could
      // compute routes, and the console could not answer "who are my neighbours" or "what cost is on this
      // port" at all - the engine's own conclusions were reachable only through `show ip route` (#1371).
      dev.ospfNeighbors = [];
      dev.ospfInterfaces = [];
      // A link both ends address that still produced no adjacency: which port, which neighbour, and the
      // field that disagreed. Without this the console could only say "nothing on the other end runs
      // OSPF" about a box that does - the engine knew the link was refused and threw the reason away.
      dev.ospfRejected = [];
      dev.ospfConverged = false; dev.ospfEvaluated = true;   // the process ran here (#2196)
      const cfg = dev.config && dev.config.ospf;
      if (!cfg || !cfg.routerId) continue;

      const ifaces = [];
      for (const i of dev.interfaces.values()) {
        if (!i.enabled || !i.ip || !i.mask) continue;
        let ov = null;
        for (const x of (cfg.interfaces || [])) { if (x.name === i.name) { ov = x; break; } }
        ifaces.push({
          name: i.name,
          ip: i.ip,
          mask: i.mask,
          cost: (ov && ov.cost) || this._ospfCost(i),
          // Whether that number was typed or derived from the link rate: "cost 10" and "cost 10 because the
          // wire is 100 Mbps" are the same route and a different story.
          costSource: (ov && ov.cost) ? 'configured' : 'derived',
          area: (ov && ov.area !== undefined) ? ov.area : (cfg.areaId || 0),
          // The Hello's Router Priority field, which decides the DR election on a broadcast segment.
          // IOS's default is 1 and the range is 0-255, with 0 meaning "not eligible to become the
          // designated router or backup designated router" (Cisco IOS IP Routing: OSPF Command
          // Reference, `ip ospf priority`); RFC 2328 9.4 discards priority-0 routers before the
          // election for the same reason. Stored per interface, where IOS configures it.
          priority: (ov && typeof ov.priority === 'number') ? ov.priority : 1,
          // A passive interface suppresses hellos, not its prefix: it forms no
          // adjacency but still appears in the router LSA as a stub (#43).
          passive: !!(ov && ov.passive)
        });
      }
      if (!ifaces.length) continue;

      // The interface view is published here, not later: a router with no OSPF peer at all still has
      // interfaces in the process, and reporting "nothing has been evaluated" about a box with two OSPF ports
      // would be a lie the console had no way to correct (#1371).
      dev.ospfInterfaces = ifaces.map(function (x) {
        return {
          name: x.name, ip: x.ip, mask: x.mask, area: x.area,
          cost: x.cost, costSource: x.costSource || 'derived',
          priority: x.priority, passive: x.passive, adjacent: false
        };
      });
      dev.ospfConverged = this._converged('ospf', dev);
      const entry = { id: dev.id, routerId: cfg.routerId, areaId: cfg.areaId || 0, interfaces: ifaces };
      routers.push(entry);
      byId[dev.id] = { dev: dev, entry: entry };
    }

    if (routers.length < 2) { this.ospfResult = null; return null; }

    // Adjacencies: one **segment** at a time, not one cable at a time.
    //
    // This loop used to walk `topo.links`, so two routers were neighbours only when a cable joined
    // the two of them. A broadcast segment is not a cable: three routers on one access switch are on
    // one wire as far as OSPF is concerned, and `segmentOf()` already knew it - it is the walk DHCP
    // uses to find a server across a bridge, honouring VLANs and the spanning tree's blocked ports.
    // So the pairs below are the OSPF-speaking ports that share a segment, whether a cable or a
    // switch joins them. A lab whose routers sit behind a switch - the commonest OSPF lab there is -
    // answered `nothing on the other end of an OSPF interface is running OSPF` about two boxes one
    // broadcast domain apart, and `show ip ospf neighbor` was empty on both.
    const links = [];
    const accepted = [];
    const twoWay = [];
    const pairs = this._ospfSegmentPairs(byId);
    for (const p of pairs) {
      const a = byId[p.aId];
      const b = byId[p.bId];
      if (!a || !b) continue;
      const ai = a.entry.interfaces.filter(function (x) { return x.name === p.aIface; })[0];
      const bi = b.entry.interfaces.filter(function (x) { return x.name === p.bIface; })[0];
      if (!ai || !bi) continue;
      if (ai.passive || bi.passive) continue;   // passive: no hello, no adjacency (#43)
      // Hellos cross a wire, so an adjacency needs a wire that can carry them: a pulled cable, a link that is
      // down, or a shut far port forms no neighbour. This asked `enabled` (via `ifaces` above) and nothing
      // else, so two routers went on being adjacent across an unplugged cable and `show ip route` went on
      // offering an `O` route whose next hop answered nothing (#1271). BGP had the same defect (#1269).
      const aIf = a.dev.interfaces.get(p.aIface);
      const bIf = b.dev.interfaces.get(p.bIface);
      if (!aIf || !bIf) continue;
      if (a.dev.ifaceStatus(aIf, this.topo).status !== 'up') continue;
      if (b.dev.ifaceStatus(bIf, this.topo).status !== 'up') continue;
      // The pair's network type is decided here rather than at the DR election below, because it decides
      // which field of the Hello is checked at all: a serial line's OSPF network type is point-to-point,
      // and RFC 2328 10.5 carves the mask check out for exactly that case - "Next, the values of the
      // Network Mask, HelloInterval, and RouterDeadInterval fields in the received Hello packet must be
      // checked ... However, there is one exception to the above rule: on point-to-point networks and on
      // virtual links, the Network Mask in the received Hello Packet should be ignored." A Cisco box
      // follows the RFC: two IOS routers with /24 on one end of a serial link and /30 on the other form
      // a FULL adjacency (research/ospf-p2p-mask-ignore.md carries the capture and the vendor pages).
      const p2p = isSerialPort(aIf) || isSerialPort(bIf);
      // What each box records when the link is refused, so `show ip ospf neighbor <port>` can name the
      // field that disagreed instead of blaming a router that is running OSPF perfectly well. Both ends
      // keep the record - each box knows its own port and the same neighbour - and the two records are
      // mirrored, so `own` is the box that is reading and `peer` is the far end.
      const endA = { dev: a.dev, iface: p.aIface, peerIface: p.bIface, peer: b.dev.id,
        ip: ai.ip, mask: ai.mask, peerIp: bi.ip, peerMask: bi.mask };
      const endB = { dev: b.dev, iface: p.bIface, peerIface: p.aIface, peer: a.dev.id,
        ip: bi.ip, mask: bi.mask, peerIp: ai.ip, peerMask: ai.mask };
      // `network` is the network type whose comparison refused the link (`broadcast` or `p2p`), because a
      // `subnet` refusal comes from two different rules - the broadcast subnet check and the point-to-point
      // reachability check - and the console cannot word the refusal without knowing which one ran. It said
      // "the mask itself is ignored on a point-to-point link" about an Ethernet segment because the record
      // did not carry the type (#1652).
      const refuseLink = function (reason, network, extra) {
        [endA, endB].forEach(function (end) {
          const rec = { reason: reason, network: network, iface: end.iface, peerIface: end.peerIface,
            peer: end.peer, peerAddress: end.peerIp, ownIp: end.ip, ownMask: end.mask,
            peerIp: end.peerIp, peerMask: end.peerMask };
          if (extra && extra.own) Object.assign(rec, extra.own);
          if (extra && extra.peer) Object.assign(rec, extra.peer);
          end.dev.ospfRejected.push(rec);
        });
      };
      // Both ends of a **broadcast** link must address the same subnet with the same mask. Without this
      // the adjacency forms on the strength of a cable alone, and the route installed behind it points at
      // a next hop that is on no connected subnet -- so it never resolves and the traffic is black-holed.
      // A misconfigured router is exactly what the subnet check exists to catch (#240).
      //
      // On a **point-to-point** link the mask is not compared: the Hello's Network Mask is ignored there,
      // so /24 against /30 is an adjacency on the hardware. What still has to hold is reachability - the
      // peer's address must fall inside this port's own interface network, and this port's address inside
      // the peer's ("the neighbors still have to be on a common subnet, i.e. from the viewpoint of one
      // router, the second router's IP address must fall within the interface network of the first
      // router" - Cisco Community, "OSPF & Point-to-Point links", Peter Paluch, 2012). The comparison is
      // made per direction with each end's own mask, so a /24 wire whose far end is a /30 still resolves
      // both ways while two addresses on genuinely different subnets still do not form a neighbour.
      if (!p2p) {
        if (String(ai.mask) !== String(bi.mask)) { refuseLink('mask', 'broadcast'); continue; }
        if (net.networkOf(ai.ip, ai.mask) !== net.networkOf(bi.ip, bi.mask)) {
          refuseLink('subnet', 'broadcast');
          continue;
        }
      } else if (net.networkOf(bi.ip, ai.mask) !== net.networkOf(ai.ip, ai.mask) ||
                 net.networkOf(ai.ip, bi.mask) !== net.networkOf(bi.ip, bi.mask)) {
        refuseLink('subnet', 'p2p');
        continue;
      }
      // A Hello carries its sender's HelloInterval and RouterDeadInterval, and the receiving port checks
      // both against its own: "the values of the Network Mask, HelloInterval, and RouterDeadInterval
      // fields in the received Hello packet must be checked against the values configured for the
      // receiving interface. Any mismatch causes processing to stop and the packet to be dropped"
      // (RFC 2328 10.5). Two ends running different intervals therefore never leave Down - the only
      // trace a real box leaves is `OSPF: Mismatched hello parameters from <nbr> / Dead R 40 C 60,
      // Hello R 10 C 15` under `debug ip ospf hello` - yet this model formed the adjacency and installed
      // routes across it, because the timers arrive as two independent per-device settings and nothing
      // compared them. The two interval pairs are compared as the pair they are sent as: equal hello and
      // unequal dead is still a mismatch (the C/R pair above).
      const tA = convergenceLib.ospfTimers(a.dev);
      const tB = convergenceLib.ospfTimers(b.dev);
      if (tA.helloSec !== tB.helloSec || tA.deadSec !== tB.deadSec) {
        a.dev.ospfRejected.push({
          reason: 'timers', iface: p.aIface, peerIface: p.bIface, peer: b.dev.id, peerAddress: bi.ip,
          helloSec: tA.helloSec, deadSec: tA.deadSec, peerHellSec: tB.helloSec, peerDeadSec: tB.deadSec
        });
        b.dev.ospfRejected.push({
          reason: 'timers', iface: p.bIface, peerIface: p.aIface, peer: a.dev.id, peerAddress: ai.ip,
          helloSec: tB.helloSec, deadSec: tB.deadSec, peerHellSec: tA.helloSec, peerDeadSec: tA.deadSec
        });
        continue;
      }
      // Areas are compared where the adjacency is built (`ospf.buildGraph`), which drops the link with no
      // record of why for exactly the same reason. The outcome is unchanged here - same-area endpoints
      // only - but the refusal is recorded so the console can name the disagreement instead of blaming a
      // box that is running OSPF perfectly well in another area.
      // The wire field is 32 bits, so the comparison is the value, not the text: a router configured
      // `area 0.0.0.1` and one configured `area 1` put the same number in their Hellos and do become
      // adjacent. Comparing the strings said they disagreed (#1843), and because the console used to store
      // every dotted area as 0, the same string compare then made two *different* areas look identical.
      if (ospfLib.areaOf(ai.area) !== ospfLib.areaOf(bi.area)) {
        a.dev.ospfRejected.push({
          reason: 'area', iface: p.aIface, peerIface: p.bIface, peer: b.dev.id, peerAddress: bi.ip,
          area: ai.area, peerArea: bi.area
        });
        b.dev.ospfRejected.push({
          reason: 'area', iface: p.bIface, peerIface: p.aIface, peer: a.dev.id, peerAddress: ai.ip,
          area: bi.area, peerArea: ai.area
        });
        continue;
      }
      // The half of the State cell the console prints after the slash: which role the *neighbour*
      // holds on this segment. A broadcast segment elects a DR and a BDR - highest interface
      // priority first, then highest router ID (Cisco's `ip ospf priority` usage guidelines: "the
      // one with the higher router priority takes precedence. If there is a tie, the router with the
      // higher router ID takes precedence"; RFC 2328 9.4). A port at priority 0 is ineligible for
      // both roles, so it stays DROTHER; with one eligible speaker there is no second candidate and
      // therefore no BDR (RFC 2328 9.4 - the BDR election discards the router that just became DR,
      // and an empty list elects neither). A serial line's default OSPF network type is
      // point-to-point, where no election runs at all and the real box prints `FULL/ -`
      // (research/show-ospf-neighbor-state.md). `p2p` was decided above, with the Hello checks it governs.
      // Neither end may stand for election. RFC 2328 9.4 discards every priority-0 router before the
      // election, so with both ends at 0 no DR and no BDR exist on the segment; 7.3 and 10.4 then leave
      // two DROTHERs synchronising with the DR/BDR and not with each other, which is why a real pair
      // sits in 2WAY forever and installs no OSPF routes. The box still lists the neighbour -
      // `2WAY/DROTHER` - but this model has no two-way state, so the link is refused and the console
      // names the reason rather than printing a `FULL` the hardware cannot produce.
      if (!p2p && ai.priority === 0 && bi.priority === 0) {
        a.dev.ospfRejected.push({
          reason: 'priority', iface: p.aIface, peerIface: p.bIface, peer: b.dev.id, peerAddress: bi.ip,
          priority: 0, peerPriority: 0
        });
        b.dev.ospfRejected.push({
          reason: 'priority', iface: p.bIface, peerIface: p.aIface, peer: a.dev.id, peerAddress: ai.ip,
          priority: 0, peerPriority: 0
        });
        continue;
      }
      // The pair is adjacent, but the roles it prints are decided per *segment* once every pair on
      // that segment has been checked - see the block under this loop.
      accepted.push({
        aId: p.aId, aIface: p.aIface, bId: p.bId, bIface: p.bIface,
        aKey: p.aId + '/' + p.aIface, bKey: p.bId + '/' + p.bIface,
        p2p: p2p
      });
    }

    // ------------------------------------------------------------------
    // Who is DR, and which pairs reach FULL
    //
    // RFC 2328 7.3 and 7.4, word for word: "The Designated Router becomes adjacent to all other
    // routers on the network", and "The Backup Designated Router is also adjacent to all routers on
    // the network". Every other pair on a broadcast segment is two DROTHERs, and those stop at
    // 2-Way: "routers that are neither a DR nor a BDR - called DROTHERs by OSPF - never reach a full
    // state because they do not do database exchange with each other. As a result, the show ip ospf
    // neighbor command on these routers list some neighbors, permanently, in a state of 2-way"
    // (Cisco Learning Network, "DROther routers stay in a 2-way state? Or no?", a transcript of
    // three routers on a 2960: the BDR's table reads `2.2.2.2 1 FULL/DR` and `3.3.3.3 1
    // FULL/DROTHER`, while a DROTHER lists the other DROTHER as `2WAY/DROTHER`).
    //
    // So the election belongs to the segment, not to a cable. Elected pairwise - which is what this
    // model did while an adjacency was a cable - a segment of three routers produced *two* DRs: a
    // table no box can print, and one that would have told an operator the DR/BDR pair was simply
    // not modelled.
    //
    // The rule inside the election is unchanged, and stays stated where it was: highest Router
    // Priority first, then highest Router ID (Cisco's `ip ospf priority` usage guidelines, "the one
    // with the higher router priority takes precedence. If there is a tie, the router with the
    // higher router ID takes precedence"; RFC 2328 9.4), with the device id as the stable last
    // resort for two routers that carry the same ID.
    const segRoot = Object.create(null);
    const segFind = function (k) {
      if (segRoot[k] === undefined) { segRoot[k] = k; return k; }
      let r = k;
      while (segRoot[r] !== r) r = segRoot[r];
      while (segRoot[k] !== r) { const next = segRoot[k]; segRoot[k] = r; k = next; }
      return r;
    };
    const roleOf = Object.create(null);
    const prioOf = Object.create(null);
    const ridOf = Object.create(null);
    const devOf = Object.create(null);
    for (const acc of accepted) {
      if (acc.p2p) continue;             // a serial line is point-to-point: no election, role `-`
      const ra = segFind(acc.aKey), rb = segFind(acc.bKey);
      if (ra !== rb) segRoot[rb] = ra;
    }
    for (const acc of accepted) {
      if (acc.p2p) continue;
      const ends = [{ key: acc.aKey, id: acc.aId, iface: acc.aIface },
                    { key: acc.bKey, id: acc.bId, iface: acc.bIface }];
      for (const end of ends) {
        if (devOf[end.key] !== undefined) continue;
        const entry = byId[end.id];
        const i = entry.entry.interfaces.filter(function (x) { return x.name === end.iface; })[0];
        devOf[end.key] = end.id;
        prioOf[end.key] = i ? i.priority : 1;
        ridOf[end.key] = entry.entry.routerId;
      }
    }
    const bySegment = Object.create(null);
    for (const key of Object.keys(devOf)) {
      const r = segFind(key);
      if (!bySegment[r]) bySegment[r] = [];
      bySegment[r].push(key);
    }
    // Who held the two roles at the previous election, per router port. The election below is not a
    // fresh vote every time: see the block comment under it.
    const heldBefore = (this.topo && this.topo.ospfRoles) || null;
    const heldBy = function (k) {
      if (!heldBefore) return null;
      const r = heldBefore.get(k);
      return (r === 'DR' || r === 'BDR') ? r : null;
    };
    const after = Object.create(null);

    for (const root of Object.keys(bySegment)) {
      const members = bySegment[root];
      // Priority 0 is "ineligible", so those routers are discarded before the sort rather than
      // losing it on the last comparison.
      const eligible = members.filter(function (k) { return prioOf[k] > 0; });
      eligible.sort(function (x, y) {
        if (prioOf[x] !== prioOf[y]) return prioOf[y] - prioOf[x];
        const nx = net.ipToInt(ridOf[x]), ny = net.ipToInt(ridOf[y]);
        if (nx !== ny) return ny - nx;
        return String(devOf[x]) < String(devOf[y]) ? -1 : 1;
      });
      // ------------------------------------------------------------------
      // The election does not preempt
      //
      // "OSPF DR and BDR elections are not pre-emptive. If a new router with a higher priority is
      // added to the network after the DR election, the newly added router does not take over the DR
      // or the BDR role because those roles have already been assigned" (Cisco, Scaling Networks
      // v6.0, ch. 10, "DR/BDR Election Process"). The router that is already DR keeps declaring
      // itself DR in its Hellos, and RFC 2328 9.4 runs the election over exactly those declarations:
      // "If one or more of the routers have declared themselves Designated Router ... the one having
      // highest Router Priority is declared to be Designated Router". A newcomer has declared
      // nothing, so it accepts what it hears whatever its own priority.
      //
      // The previous pass's answer stands in for those declarations - this model has no Hellos to
      // carry them - and the two seats are read back as incumbents. Two consequences the same slide
      // states, and one this block has to get right:
      //   * "If the DR fails, the BDR is automatically promoted to DR even if another DROTHER with a
      //     higher priority or router ID is added to the network after the initial DR/BDR election" -
      //     so the incumbent BDR is the *first* candidate for a vacant DR seat, ahead of the ranking;
      //   * "after a BDR is promoted to DR, a new BDR election occurs and the DROTHER with the higher
      //     priority or router ID is elected as the new BDR" - so the seniority applies to the seat,
      //     not to the router: a promoted BDR leaves its own seat open to the ranking;
      //   * and a router that has withdrawn - its priority is now 0, or its port has left the segment
      //     - is no incumbent at all. "When you change the existing DR priority to zero then that
      //     router withdraws as DR and the current BDR immediately (and automatically) becomes the new
      //     DR" (Cisco Community, "Reselection of DR (OSPF)", td-p/4803100). That is why the test is
      //     membership of `eligible` and not a memory of the role alone.
      //
      // So the vote is only held where a seat is actually vacant: the ranking fills an empty DR seat
      // when no incumbent DR is standing, and an empty BDR seat when no incumbent BDR is standing.
      // A brand-new segment has no incumbents and is elected exactly as before - highest Router
      // Priority, then highest Router ID - which is what every capture of a first election shows.
      // `eligible` is in rank order, so when two segments that each had a DR are joined into one (a
      // cable between two switches) the higher-priority of the two incumbents keeps the seat and the
      // other drops to DROTHER - which is what two DRs hearing each other do.
      const incumbent = function (role) {
        for (const k of eligible) {
          if (heldBy(k) === role) return k;
        }
        return null;
      };
      const wasDr = incumbent('DR');
      const wasBdr = incumbent('BDR');
      const dr = wasDr || wasBdr || eligible[0] || null;
      const bdr = (wasBdr && wasBdr !== dr) ? wasBdr
        : (eligible.filter(function (k) { return k !== dr; })[0] || null);
      for (const k of members) roleOf[k] = 'DROTHER';
      if (dr) roleOf[dr] = 'DR';
      if (bdr) roleOf[bdr] = 'BDR';
    }
    // Note the two roles this pass handed out, so the next pass has an incumbent to respect. Only the
    // two seats are kept: a DROTHER has no seniority, and rebuilding the map from this pass is what
    // drops a router whose port has left the segment.
    for (const k of Object.keys(roleOf)) {
      if (roleOf[k] === 'DR' || roleOf[k] === 'BDR') after[k] = roleOf[k];
    }
    if (this.topo) {
      if (!this.topo.ospfRoles) this.topo.ospfRoles = new Map();
      this.topo.ospfRoles.clear();
      for (const k of Object.keys(after)) this.topo.ospfRoles.set(k, after[k]);
    }

    for (const acc of accepted) {
      const aRole = acc.p2p ? '-' : roleOf[acc.aKey];
      const bRole = acc.p2p ? '-' : roleOf[acc.bKey];
      // Two DROTHERs hear each other and stop there. The adjacency is real and a box lists it -
      // `2WAY/DROTHER` - but no LSA crosses it, so it is not an edge of the shortest-path tree and
      // must not become one here.
      if (!acc.p2p && aRole === 'DROTHER' && bRole === 'DROTHER') {
        twoWay.push({ aId: acc.aId, aIface: acc.aIface, bId: acc.bId, bIface: acc.bIface });
        continue;
      }
      links.push({
        a: { router: acc.aId, iface: acc.aIface },
        b: { router: acc.bId, iface: acc.bIface },
        cost: 10,
        aRole: aRole,
        bRole: bRole
      });
    }

    const graph = ospfLib.buildGraph(routers, links);
    const result = Object.create(null);

    for (const r of routers) {
      // Directly connected peers, so a next hop can be turned into a real IP.
      const nbr = Object.create(null);
      for (const l of links) {
        if (l.a.router === r.id) {
          const peer = byId[l.b.router].entry.interfaces.filter(function (x) { return x.name === l.b.iface; })[0];
          if (peer) nbr[l.b.router] = { ip: peer.ip, iface: l.a.iface, role: l.bRole, priority: peer.priority };
        } else if (l.b.router === r.id) {
          const peer = byId[l.a.router].entry.interfaces.filter(function (x) { return x.name === l.a.iface; })[0];
          if (peer) nbr[l.a.router] = { ip: peer.ip, iface: l.b.iface, role: l.aRole, priority: peer.priority };
        }
      }

      // The adjacency the SPT was built on, in the words the console will print.
      const ospfDevR = byId[r.id].dev;
      const nbList = Object.keys(nbr).map(function (peerId) {
        return {
          routerId: byId[peerId].entry.routerId,
          address: nbr[peerId].ip,
          iface: nbr[peerId].iface,
          // The neighbour's OSPF interface priority, which its Hello carries (RFC 2328 A.3.2). It is the
          // value configured on the *far* port (`ip ospf priority`), defaulting to IOS's 1, and it is the
          // same number the election above compares - one source, so the `Pri` cell cannot disagree with
          // the `State` cell beside it.
          priority: nbr[peerId].priority,
          // Whether this row is a point-to-point adjacency - the case where the role slot is `-`. On such a
          // link IOS prints `0` in the Pri column whatever the far port's Hello carried, because no
          // election runs there; the flag rides on the row so the console does not have to re-derive it
          // from the spelling of the State cell (research/ospf-p2p-neighbor-pri.md).
          p2p: nbr[peerId].role === '-',
          // `full` is what the row claims and what the route table is allowed to use: a 2-Way row
          // below is a real neighbour that carries no LSA.
          full: true,
          state: 'FULL/' + (nbr[peerId].role === '-' ? ' -' : nbr[peerId].role)
        };
      });
      // The other kind of neighbour a box lists: two DROTHERs on one segment. They hear each
      // other's Hellos and never exchange a database, so the row reads `2WAY/DROTHER` and it is the
      // *normal* state on a segment with three or more routers - not a fault (RFC 2328 7.3/7.4,
      // research/ospf-segment-adjacency.md).
      for (const tw of twoWay) {
        let peerId = null, ownIface = null;
        if (tw.aId === r.id) { peerId = tw.bId; ownIface = tw.aIface; }
        else if (tw.bId === r.id) { peerId = tw.aId; ownIface = tw.bIface; }
        if (!peerId || nbr[peerId]) continue;
        const peerIfaceName = (tw.aId === r.id) ? tw.bIface : tw.aIface;
        const peerIface = byId[peerId].entry.interfaces.filter(function (x) {
          return x.name === peerIfaceName;
        })[0];
        if (!peerIface) continue;
        nbList.push({
          routerId: byId[peerId].entry.routerId,
          address: peerIface.ip,
          iface: ownIface,
          priority: peerIface.priority,
          full: false,
          state: '2WAY/DROTHER'
        });
      }
      ospfDevR.ospfNeighbors = nbList;
      for (const row of (ospfDevR.ospfInterfaces || [])) {
        // A 2-Way neighbour is not an adjacency: a box counts its adjacent neighbours, not its
        // neighbours (`show ip ospf interface` says "Nbrs F/C", full/2-Way).
        row.adjacent = nbList.some(function (n) { return n.iface === row.name && n.full !== false; });
      }
      ospfDevR.ospfConverged = this._converged('ospf', ospfDevR);

      const spt = ospfLib.spf(graph, r.id);
      const routes = [];
      const seen = Object.create(null);      // network key -> index into routes
      const advOf = Object.create(null);     // network key -> advertising router id

      // Networks this router is directly connected to are code C already, so no
      // OSPF route is installed for them -- the connected route is the route.
      // This is the rule routesFromSpt() already applies in engine/ospf.js (#42).
      const ownNets = Object.create(null);
      for (const ri of r.interfaces) {
        ownNets[net.intToIp(net.networkOf(ri.ip, ri.mask)) + '/' + ri.mask] = 1;
      }

      for (const [destId, info] of spt.entries()) {
        if (destId === r.id) continue;
        const hopId = (info.path && info.path.length > 1) ? info.path[1] : info.nextHopRouterId;
        const hop = nbr[hopId];
        const dest = byId[destId];
        if (!hop || !dest) continue;         // not reachable over a real adjacency
        for (const di of dest.entry.interfaces) {
          const netAddr = net.intToIp(net.networkOf(di.ip, di.mask));
          const key = netAddr + '/' + di.mask;
          if (ownNets[key]) continue;        // the connected route is the route (#42)
          // The route's metric is the distance to the router advertising the network
          // plus that link's own cost (RFC 2328 §16.1, second stage) - the second number
          // in `[110/n]`. The distance alone undercounts by the destination link,
          // which is why `show ip route` printed a metric of 0 before it had one.
          // A loopback is advertised with cost 0 (RFC 2328 §12.4.1), so only a real network link adds
          // its interface cost to the distance.
          const stub = (net.prefixOf(di.mask) === 32) ? 0
            : ((di.cost === null || di.cost === undefined) ? ospfLib.DEFAULT_COST : Number(di.cost));
          const cand = {
            dest: netAddr,
            mask: di.mask,
            nextHop: hop.ip,
            iface: hop.iface,
            cost: info.cost + stub,
            learnedFrom: hopId
          };
          // One entry per destination, and the cheapest advertisement wins. The
          // first one used to be kept, so the cost of a network advertised by
          // two routers depended on the order the SPT produced -- effectively on
          // device id order. A genuine tie goes to the lower advertising router
          // id, so the table is deterministic (#44).
          const idx = seen[key];
          if (idx === undefined) {
            seen[key] = routes.length;
            advOf[key] = dest.routerId;
            routes.push(cand);
            continue;
          }
          const prev = routes[idx];
          if (cand.cost < prev.cost ||
            (cand.cost === prev.cost && compareAdvId(dest.routerId, advOf[key]) < 0)) {
            routes[idx] = cand;
            advOf[key] = dest.routerId;
          }
        }
      }

      // Routes land when the adjacency has finished and SPF has run, not with the cable.
      const ospfDev = byId[r.id].dev;
      if (this._converged('ospf', ospfDev)) {
        ospfDev.ospfRoutes = routes;
      } else {
        ospfDev.ospfRoutes = [];
      }
      result[r.id] = routes;
    }

    this.ospfResult = result;
    return result;
  }

  // ---------------------------------------------------------------------
  // BGP route installation
  // ---------------------------------------------------------------------

  // Build BGP sessions from configuration, run advertisement to convergence,
  // and install the best path per prefix as dev.bgpRoutes.
  //
  // A session only forms when BOTH sides are configured: each must list the
  // other's address as a neighbour with a matching remote-as. That is real BGP
  // behaviour, and it is what makes "half a peering is not a peering" testable.
  // Can `dev` open a TCP connection to `peerIp`? Only the parts of the question that can be
  // answered without walking the path: a route, an egress that is up, and a source address.
  // ACLs on intermediate hops are not consulted yet, so a session this calls reachable may
  // still be dropped in the data path - it is a floor, not a promise.
  _bgpReachable(dev, peerIp) {
    if (!dev) return { ok: false, code: 'E_PEER_NOT_FOUND', reason: 'no device' };
    if (dev.poeUnpowered) {
      return { ok: false, code: 'E_POE', reason: 'no PoE power available - ' + dev.name + ' was not powered' };
    }
    const route = dev.routeTo(peerIp);
    if (!route) return { ok: false, code: 'E_NO_ROUTE_TO_PEER', reason: 'no route to ' + peerIp + ' on ' + dev.name };
    const egress = route.iface ? dev.interfaces.get(route.iface) : dev.egressFor(route.via);
    if (!egress || !egress.enabled) {
      return { ok: false, code: 'E_IFACE_DOWN', reason: 'egress interface for ' + peerIp + ' is down on ' + dev.name };
    }
    // A TCP session to the peer needs a port that can carry a frame, not merely a port nobody shut. This
    // asked `enabled` and nothing else, so a session across an unplugged cable went on calling itself
    // Established and went on installing the prefixes it had learned over it - a route whose next hop could
    // not be reached, printed by `show ip route` as a `B` row and by `show ip bgp` as a live session (#1269).
    const linkState = dev.ifaceStatus(egress, this.topo);
    if (linkState.status !== 'up') {
      if (linkState.status === 'administratively down') {
        return {
          ok: false, code: 'E_IFACE_DOWN',
          reason: 'egress interface for ' + peerIp + ' is down on ' + dev.name
        };
      }
      // Not the same fault: nobody shut this port, the wire cannot pass a frame. Naming it "down on the
      // router" sends the operator to the wrong config.
      return {
        ok: false,
        code: 'E_LINK_DOWN',
        reason: 'egress ' + egress.name + ' cannot carry a frame (' +
          (linkState.reason || linkState.status) + ')'
      };
    }
    if (!egress.ip) {
      return { ok: false, code: 'E_NO_SOURCE_IP', reason: 'no source address on ' + egress.name + ' of ' + dev.name };
    }
    return { ok: true, code: null, reason: null, egress: egress.name, srcIp: egress.ip };
  }

  computeBgp() {
    const speakers = [];

    for (const dev of this.topo.devices.values()) {
      dev.bgpRoutes = [];
      const cfg = dev.config && dev.config.bgp;
      if (!cfg || !cfg.as) continue;

      // Usable addresses - these originate prefixes and can be a session's source. A shut
      // port must not advertise its subnet, so it is excluded here.
      const addrs = [];
      // Configured addresses - these are what a `neighbor` line can sit on, whether or not the
      // port is up. Keeping only the usable list made a shut interface look like an
      // unconfigured one: the neighbour then "was not on a connected subnet" and the session
      // was reported as a configuration error instead of a link that is down.
      const configured = [];
      for (const i of dev.interfaces.values()) {
        if (!i.ip || !i.mask) continue;
        configured.push({ ip: i.ip, mask: i.mask, iface: i.name, up: !!i.enabled });
        if (!i.enabled) continue;
        addrs.push({ ip: i.ip, mask: i.mask, iface: i.name });
      }
      if (!configured.length) continue;

      // The identifier the box elects when no `bgp router-id` was typed: the highest address on a
      // loopback, else the highest address on a port (research/bgp-router-id-selection.md). It used to be
      // `addrs[0].ip` - the first address the interface table yielded - so the ID shown by `show ip bgp`
      // was a fact about catalogue order and a 192.168.1.1 port lost to a 10.0.0.1 port on the same box.
      const electedId = bgpLib.deriveRouterId(Array.from(dev.interfaces.values()));

      speakers.push({
        dev: dev,
        as: Number(cfg.as),
        routerId: cfg.routerId || electedId || (addrs[0] && addrs[0].ip) || configured[0].ip,
        addrs: addrs,
        configured: configured,
        neighbors: (cfg.neighbors || []).slice(),
        adj: [],
        cands: Object.create(null),   // prefix -> [candidates]
        best: Object.create(null)     // prefix -> current best candidate
      });
    }

    if (speakers.length < 2) { this.bgpResult = null; this.bgpSessions = 0; return null; }

    // --- sessions: both ends must agree, AND the peer must be reachable ---
    //
    // Config agreement is necessary and nowhere near sufficient. Until now this loop simply
    // `continue`d past every mismatch, so a session existed because two configs said so: a
    // peering over a down link, or with a route in one direction only, came up in the lab and
    // would never come up on a bench. Each refusal is now named, and the RFC state machine is
    // actually walked instead of being declared.
    const self = this;
    this.bgpSessionList = [];
    function refuse(a, nb, code, reason, extra) {
      const rec = {
        local: a.dev.name, localAs: a.as, peerIp: nb.address,
        remoteAs: Number(nb.remoteAs) || null,
        state: 'idle', established: false, session: null,
        code: code, reason: reason
      };
      if (extra) Object.assign(rec, extra);
      self.bgpSessionList.push(rec);
      self._emit({
        type: 'bgp-session', dev: a.dev.name, peerIp: nb.address, state: 'idle',
        established: false, code: code, reason: reason,
        summary: 'BGP ' + a.dev.name + ' -> ' + nb.address + ': ' + reason
      });
      return rec;
    }

    for (const a of speakers) {
      for (const nb of a.neighbors) {
        let local = null;
        for (const x of a.configured) {
          if (net.sameSubnet(nb.address, x.ip, x.mask)) { local = x; break; }
        }
        if (!local) {
          // A neighbour address that is not on any configured subnet cannot be opened: BGP
          // rides on TCP, TCP needs a next hop, and there is none.
          refuse(a, nb, 'E_PEER_NOT_ON_SUBNET',
            'neighbour ' + nb.address + ' is not on a connected subnet of ' + a.dev.name);
          continue;
        }
        // The address is configured, the port is down. Say that, rather than blaming the
        // configuration for a cable or an admin shutdown.
        if (local.up === false) {
          refuse(a, nb, 'E_IFACE_DOWN',
            local.iface + ' is administratively down on ' + a.dev.name,
            { localIp: local.ip, diedIn: 'connect' });
          continue;
        }

        let b = null;
        for (const s of speakers) {
          if (s === a) continue;
          for (const y of s.configured) { if (y.ip === nb.address) { b = s; break; } }
          if (b) break;
        }
        if (!b) {
          refuse(a, nb, 'E_PEER_NOT_FOUND',
            'no BGP speaker holds ' + nb.address, { localIp: local.ip });
          continue;
        }
        if (Number(nb.remoteAs) !== b.as) {
          refuse(a, nb, 'E_REMOTE_AS_MISMATCH',
            'remote-as ' + nb.remoteAs + ' but ' + b.dev.name + ' is AS' + b.as,
            { localIp: local.ip, peer: b.dev.name });
          continue;
        }

        let back = null;
        for (const n of b.neighbors) { if (n.address === local.ip) { back = n; break; } }
        if (!back) {
          refuse(a, nb, 'E_PEER_NOT_CONFIGURED',
            b.dev.name + ' has no neighbour ' + local.ip,
            { localIp: local.ip, peer: b.dev.name });
          continue;
        }
        if (Number(back.remoteAs) !== a.as) {
          refuse(a, nb, 'E_REMOTE_AS_MISMATCH',
            b.dev.name + ' expects AS' + back.remoteAs + ' for ' + local.ip + ', we are AS' + a.as,
            { localIp: local.ip, peer: b.dev.name });
          continue;
        }

        // The two-way reachability a TCP session needs. A route out and none back is the
        // half-configured lab that looks fine in a config diff and never comes up.
        const peerEnd = (b.configured || []).filter(function (y) { return y.ip === nb.address; })[0];
        const out = this._bgpReachable(a.dev, nb.address);
        const rev = (peerEnd && peerEnd.up === false)
          ? { ok: false, code: 'E_IFACE_DOWN', reason: peerEnd.iface + ' is down on ' + b.dev.name }
          : this._bgpReachable(b.dev, local.ip);
        const walk = bgpLib.establishSession({
          localAs: a.as, remoteAs: b.as,
          probe: function (step) {
            // TCP is where reachability decides it; OPEN and KEEPALIVE cannot succeed if the
            // socket never opened, so they inherit the verdict rather than inventing one.
            if (step.event === 'manual-start' && out.code === 'E_POE') return out;
            if (step.event === 'tcp-connected') return out.ok ? rev : out;
            return { ok: true };
          }
        });

        if (!walk.established) {
          refuse(a, nb, walk.code, walk.reason || 'session did not establish',
            { localIp: local.ip, peer: b.dev.name, diedIn: walk.diedIn, events: walk.events });
          continue;
        }

        const adj = {
          peer: b,
          peerIp: nb.address,
          localIp: local.ip,
          iface: local.iface,
          type: bgpLib.sessionType(a.as, b.as),
          state: walk.state
        };
        a.adj.push(adj);
        this.bgpSessionList.push({
          local: a.dev.name, localAs: a.as, peer: b.dev.name, peerIp: nb.address,
          remoteAs: b.as, state: 'established', established: true,
          session: adj.type, localIp: local.ip, iface: local.iface,
          code: null, reason: null, events: walk.events
        });
      }
    }

    // The per-neighbour state a technician would read off the box. Installed on the device
    // rather than kept only on the simulator, because `show ip bgp summary` is a question
    // about one router and the CLI should not have to reach into the simulator to answer it.
    for (const s of speakers) {
      // The identifier the box actually elected, not the one a config left blank. Showing
      // 0.0.0.0 in `show ip bgp summary` would be a small lie in a command whose whole job
      // is telling a technician the truth about a session.
      s.dev.bgpRouterId = s.routerId || null;
      s.dev.bgpNeighbors = (this.bgpSessionList || [])
        .filter(function (r) { return r.local === s.dev.name; })
        .map(function (r) {
          return {
            address: r.peerIp, remoteAs: r.remoteAs, session: r.session,
            state: r.state, established: r.established, code: r.code, reason: r.reason,
            received: 0
          };
        });
    }

    // One event per established session, so the log shows the peering.
    for (const a of speakers) {
      for (const adj of a.adj) {
        if (a.dev.id > adj.peer.dev.id) continue;
        this._emit({
          type: 'bgp', dev: a.dev.name, peer: adj.peer.dev.name,
          session: adj.type, localAs: a.as, remoteAs: adj.peer.as
        });
      }
    }

    // --- originate every connected prefix ---
    for (const s of speakers) {
      for (const x of s.addrs) {
        const netAddr = net.intToIp(net.networkOf(x.ip, x.mask));
        const key = netAddr + '/' + net.prefixOf(x.mask);
        // A locally originated path is settled by step 3 of the decision process, so it only carries its
        // identifiers for completeness: this box's own BGP ID, and no peer address to compare.
        s.cands[key] = [{
          dest: netAddr, mask: x.mask, asPath: [], origin: bgpLib.BGP_ORIGIN.IGP,
          localPreference: bgpLib.DEFAULT_LOCAL_PREF, med: 0, weight: 0,
          nextHop: null, ad: 0, from: 'local', iface: x.iface,
          routerId: s.routerId, fromIp: null
        }];
      }
    }

    function computeBest(s) {
      const out = Object.create(null);
      for (const key of Object.keys(s.cands)) {
        const winner = bgpLib.bestPath(s.cands[key]);
        if (winner) out[key] = winner;
      }
      return out;
    }
    for (const s of speakers) s.best = computeBest(s);

    // --- advertise until the tables stop changing ---
    const MAX_ROUNDS = 12;
    let rounds = 0;
    for (; rounds < MAX_ROUNDS; rounds++) {
      const updates = [];
      for (const a of speakers) {
        for (const adj of a.adj) {
          for (const key of Object.keys(a.best)) {
            const e = a.best[key];
            if (e.from === adj.peer.dev.id) continue;     // never advertise a route back
            // iBGP split horizon: a route learned from an iBGP peer is not
            // re-advertised to another iBGP peer. Inside one AS the next hop is
            // left alone, so a relayed route would also be unreachable; real
            // BGP solves both with a route reflector or a full mesh (#41).
            if (adj.type === 'ibgp' && e.session === 'ibgp') continue;
            const asPath = adj.type === 'ebgp' ? [a.as].concat(e.asPath) : e.asPath.slice();
            if (!bgpLib.pathIsLoopFree(asPath, adj.peer.as)) continue;
            // eBGP rewrites the next hop to this router's address on the session.
            // iBGP carries the original next hop through unchanged; only a
            // locally originated prefix points at this router itself (#41).
            const nextHop = adj.type === 'ebgp' ? adj.localIp : (e.nextHop || adj.localIp);
            updates.push({
              to: adj.peer,
              cand: {
                dest: e.dest, mask: e.mask, asPath: asPath,
                origin: e.origin, localPreference: e.localPreference, med: e.med,
                weight: 0, nextHop: nextHop,
                ad: adj.type === 'ebgp' ? 20 : 200,
                from: a.dev.id, session: adj.type,
                // The two identifiers the decision process ends on, carried with the advertisement
                // because the receiver cannot derive either: the *sender's* BGP ID (RFC 4271 9.1.2.2 f,
                // Cisco best-path step 11) and the address this receiver has in its own `neighbor` line
                // (9.1.2.2 g, step 13). Without them a tie between two peers fell through comparePaths to
                // 0 and was decided by whatever order the peers happened to be walked in.
                routerId: a.routerId, fromIp: adj.localIp
              }
            });
          }
        }
      }

      let changed = false;
      for (const u of updates) {
        const key = u.cand.dest + '/' + u.cand.mask;
        if (!u.to.cands[key]) { u.to.cands[key] = []; changed = true; }
        const list = u.to.cands[key];
        let idx = -1;
        for (let i = 0; i < list.length; i++) { if (list[i].from === u.cand.from) { idx = i; break; } }
        if (idx === -1) { list.push(u.cand); changed = true; }
        else if (bgpLib.comparePaths(u.cand, list[idx]) < 0) { list[idx] = u.cand; changed = true; }
      }
      if (!changed) break;
      for (const s of speakers) s.best = computeBest(s);
    }

    // --- install ---
    const result = Object.create(null);
    let sessions = 0;
    for (const s of speakers) {
      sessions += s.adj.length;
      // How many prefixes this router received from each neighbour, counted now that the
      // advertisement rounds have settled. A box's `State/PfxRcd` cell carries this number
      // while the session is established - the cell is never the word "Established"
      // (research/show-ip-bgp-summary-state-cell.md) - and it is counted from the candidate
      // lists rather than from the installed table, because a prefix a peer sent and a better
      // path from another peer won is still a prefix it sent.
      const receivedByPeer = Object.create(null);
      for (const key of Object.keys(s.cands || {})) {
        for (const cand of s.cands[key]) {
          if (!cand || !cand.fromIp) continue;
          receivedByPeer[cand.fromIp] = (receivedByPeer[cand.fromIp] || 0) + 1;
        }
      }
      for (const nb of (s.dev.bgpNeighbors || [])) nb.received = receivedByPeer[nb.address] || 0;
      const routes = [];
      for (const key of Object.keys(s.best)) {
        const e = s.best[key];
        if (e.from === 'local') continue;               // connected already covers it
        if (!e.nextHop) continue;
        let iface = null;
        for (const x of s.addrs) {
          if (net.sameSubnet(e.nextHop, x.ip, x.mask)) { iface = x.iface; break; }
        }
        routes.push({
          dest: e.dest, mask: e.mask, nextHop: e.nextHop, iface: iface,
          ad: e.ad, asPath: e.asPath.slice(),
          peerAs: e.asPath.length ? e.asPath[0] : null,
          session: e.session
        });
      }
      s.dev.bgpRoutes = routes;
      result[s.dev.id] = routes;
    }

    this.bgpResult = result;
    this.bgpSessions = Math.floor(sessions / 2);   // sessions were counted once per direction
    this.bgpRounds = rounds;
    return result;
  }

  // ---------------------------------------------------------------------
  // IPv6: neighbour discovery and ICMPv6 echo
  // ---------------------------------------------------------------------

  // Solicited-node multicast MAC: 33:33:ff followed by the low 24 bits of the
  // target address. This is what a real host sends an NS to.
  _snmMac(ip6) {
    const b = ipv6Lib.ipv6ToBigInt(ip6);
    if (b === null) return null;
    const hex = (b & 0xFFFFFFn).toString(16).padStart(6, '0');
    return '33:33:ff:' + hex.slice(0, 2) + ':' + hex.slice(2, 4) + ':' + hex.slice(4, 6);
  }

  _ndTable(dev) {
    if (!dev.nd) dev.nd = new Map();
    return dev.nd;
  }

  // The address a device sources packets from on a given interface.
  _srcAddr6(dev, iface) {
    for (const e of dev.ip6Addrs()) {
      if (e.name === iface.name) return e.addr;
    }
    return dev.linkLocal6(iface);
  }

  // Send an IPv6 packet, resolving the next hop with neighbour discovery.
  _sendL3v6(dev, egress, nextHop6, ip6, icmp6, vid) {
    const v = (vid === undefined || vid === null) ? portPvid(egress) : vid;
    const mac = this._ndTable(dev).get(nextHop6);
    if (mac) {
      this._emit({ type: 'forward', dev: dev.id, iface: egress.name, nextHop: nextHop6, mac: mac, via: 'nd-cache', vlan: v });
      this._emitFrame(dev, egress, ethFrame(mac, egress.mac, net.ETH_IPV6, ip6, icmp6, null), v);
      return;
    }
    const snm = this._snmMac(nextHop6);
    this._emit({ type: 'nd-request', dev: dev.id, iface: egress.name, target: nextHop6, mac: snm, vlan: v });
    this._emitFrame(dev, egress, {
      dstMac: snm,
      srcMac: egress.mac,
      etherType: net.ETH_ND,
      nd: { type: 'ns', target: nextHop6, srcIp6: this._srcAddr6(dev, egress) }
    }, v);

    if (!dev.pending6) dev.pending6 = new Map();
    let list = dev.pending6.get(nextHop6);
    if (!list) { list = []; dev.pending6.set(nextHop6, list); }
    list.push({ egress: egress.name, ip: ip6, icmp: icmp6, vid: v });
  }

  _sendIcmp6(src, dstIp6, icmp6) {
    // The same rule in the other address family: an echo to one of this box's IPv6 addresses (a configured
    // one or the EUI-64 link-local it formed for itself) is answered by its own stack, off the wire.
    const mine6 = typeof src.interfaceWithIp6 === 'function' ? src.interfaceWithIp6(dstIp6) : null;
    if (mine6) {
      const vid6 = portPvid(mine6);
      this._emit({ type: 'icmp6-echo', dev: src.id, iface: mine6.name, from: dstIp6, seq: icmp6.seq, vlan: vid6 });
      this.icmp6Replies.push({ dst: src.id, id: icmp6.id, seq: icmp6.seq, step: this.step });
      this._emit({ type: 'icmp6-received', dev: src.id, from: dstIp6, seq: icmp6.seq, vlan: vid6 });
      return;
    }
    let route = src.route6To(dstIp6);
    // A link-local destination has no prefix in the routing table; it is
    // reachable on whichever interface owns a link-local address.
    if (!route && ipv6Lib.isLinkLocal(dstIp6)) {
      const ifaces = src.activeInterfaces();
      if (ifaces.length) {
        route = { iface: ifaces[0].name, via: dstIp6, type: 'link-local', prefix: 64 };
      }
    }
    if (!route) {
      this._emit({ type: 'drop', reason: 'no IPv6 route to ' + dstIp6, dev: src.id });
      return;
    }
    const egress = route.iface ? src.interfaces.get(route.iface) : src.egressFor6(route.via);
    if (!egress || !egress.enabled) {
      this._emit({ type: 'drop', reason: 'IPv6 egress interface down', dev: src.id });
      return;
    }
    const ip6 = {
      src: this._srcAddr6(src, egress), dst: dstIp6,
      hopLimit: 64, nextHeader: 58, id: icmp6.id
    };
    this._sendL3v6(src, egress, route.via, ip6, icmp6, portPvid(egress));
  }

  _handleNd(dev, frame, inIface) {
    const nd = frame.nd;
    const vid = frame.vid || 1;

    // Router solicitation and advertisement are neighbour-discovery messages
    // too (RFC 4861 §4), and they are the ones that hand out addresses.
    if (nd.type === 'rs') { this._handleRs(dev, frame, inIface); return; }
    if (nd.type === 'ra') { this._handleRa(dev, frame, inIface); return; }

    if (nd.type === 'ns') {
      const iface = dev.interfaceWithIp6(nd.target);
      if (!iface) return;                       // not our address: stay silent
      this._ndTable(dev).set(nd.srcIp6, frame.srcMac);
      this._emit({ type: 'nd-advert', dev: dev.id, iface: iface.name, target: nd.target, mac: iface.mac, vlan: vid });
      this._emitFrame(dev, iface, {
        dstMac: frame.srcMac,
        srcMac: iface.mac,
        etherType: net.ETH_ND,
        nd: { type: 'na', target: nd.target, targetMac: iface.mac, srcIp6: this._srcAddr6(dev, iface) }
      }, vid);
      return;
    }

    if (nd.type === 'na') {
      this._ndTable(dev).set(nd.target, nd.targetMac);
      this._emit({ type: 'nd-cache', dev: dev.id, addr: nd.target, mac: nd.targetMac, vlan: vid });
      const list = (dev.pending6 && dev.pending6.get(nd.target)) || [];
      if (dev.pending6) dev.pending6.delete(nd.target);
      for (const item of list) {
        const egress = dev.interfaces.get(item.egress);
        if (!egress) continue;
        this._emit({ type: 'forward', dev: dev.id, iface: egress.name, nextHop: nd.target, mac: nd.targetMac, via: 'nd-resolved', vlan: item.vid });
        this._emitFrame(dev, egress, ethFrame(nd.targetMac, egress.mac, net.ETH_IPV6, item.ip, item.icmp, null), item.vid);
      }
    }
  }

  // ---------------------------------------------------------------------
  // IPv6 stateless address autoconfiguration (SLAAC)
  //
  // A host that has been told 'ipv6 address autoconfig' has no address at all
  // until a router gives it one. That is the point of the feature: the address
  // must come off the wire, not out of the configuration, or the lab proves
  // nothing about how IPv6 is deployed.
  // ---------------------------------------------------------------------

  // One exchange: routers advertise, hosts that are waiting solicit, routers
  // answer. A real network repeats the unsolicited advertisement every few
  // minutes and a host solicits at boot; one pass at the start of a run is
  // enough here, and it has to happen before the first packet, otherwise the
  // host would be asked to send from an address it does not have yet.
  announceRa() {
    for (const dev of this.topo.devices.values()) {
      // A device that cannot forward has no prefix to give away; skip it before
      // even looking at the configuration.
      if (!dev.isL3()) continue;
      const cfg = raLib.normalizeConfig(dev.config.ra);
      if (!cfg.enabled) continue;
      for (const iface of dev.activeInterfaces()) {
        if (iface.parent) continue;              // subinterfaces are not ports
        if (!iface.peer) continue;               // nothing plugged in: nobody to tell
        this._sendRa(dev, iface, { solicited: false });
      }
    }

    // Then the hosts that are still waiting ask, which is what puts a
    // solicitation on the timeline instead of making the address appear by magic.
    for (const dev of this.topo.devices.values()) {
      for (const iface of dev.activeInterfaces()) {
        if (iface.parent || !iface.peer || !iface.autoconfig) continue;
        this._sendRs(dev, iface);
      }
    }

    this._run();
    return this;
  }

  // Router solicitation to all routers (ff02::2). Sent from the link-local
  // address, because until the router answers that is the only address this
  // interface has.
  _sendRs(dev, iface, opts) {
    const o = opts || {};
    const vid = (o.vid === undefined || o.vid === null) ? portPvid(iface) : o.vid;
    const msg = raLib.buildRs({ srcMac: iface.mac });
    this._emit({
      type: 'rs-send', dev: dev.id, iface: iface.name,
      dst: raLib.ALL_ROUTERS, mac: raLib.ALL_ROUTERS_MAC,
      from: dev.linkLocal6(iface), vlan: vid
    });
    this._emitFrame(dev, iface, {
      dstMac: raLib.ALL_ROUTERS_MAC,
      srcMac: iface.mac,
      etherType: net.ETH_ND,
      nd: { type: 'rs', srcIp6: dev.linkLocal6(iface), rs: msg }
    }, vid);
    return 1;
  }

  // Router advertisement to all nodes (ff02::1).
  _sendRa(dev, iface, opts) {
    const o = opts || {};
    // A prefix is a promise to route the traffic addressed inside it. A bridge
    // that advertises one is lying: the hosts would send it packets it can only
    // flood. The CLI refuses to configure it too, but config files and imported
    // labs exist, so the forwarding path is the line that matters.
    if (!dev.hasCap('l3-forward')) return 0;

    const cfg = raLib.normalizeConfig(dev.config.ra);
    if (!cfg.enabled) return 0;
    // suppress-ra silences the periodic advertisement, not the router: a host
    // that asks still gets an answer, which is exactly what the command means on
    // real gear. A router that never answers is a router with RAs switched off.
    if (cfg.suppress && o.solicited !== true) return 0;
    // A port that carries no IPv6 address is not running IPv6 - a router with
    // `ipv6 unicast-routing` does not advertise on a legacy IPv4 port, and
    // `linkLocal6()` will happily invent a link-local for any MAC, so this is the
    // only thing standing between "advertising is the default" and an RA leaving
    // a port that has no IPv6 configuration at all.
    const carries6 = dev.ip6Addrs().some(function (e) { return e.name === iface.name; });
    if (!carries6) return 0;

    // A router advertises a prefix on the link it is attached to, not on every
    // port it happens to own. Sending the aa::/64 down the bb link would hand
    // every host on that wire an address on the wrong subnet - the kind of
    // silent mistake that looks like "IPv6 does not work" for an hour.
    const onLink = [];
    for (const p of cfg.prefixes) {
      if (this._prefixOnIface(dev, iface, p)) onLink.push(p);
    }

    // ...and the prefix the interface gets for free from its own address. A
    // router with `ipv6 address 2001:db8:1::1/64` advertises 2001:db8:1::/64
    // without an `ipv6 nd prefix` line, which is what makes a host on the wire
    // autoconfigure; the console's `show ipv6 nd` reads the same helper, so the
    // report and the wire cannot disagree (research/ipv6-ra-advertises-interface-prefix.md).
    const automatic = raLib.addressPrefixes(dev.ip6Addrs().filter(function (e) {
      return e.name === iface.name;
    }));
    const prefixes = raLib.mergePrefixes(automatic, onLink);

    const msg = raLib.buildRa({
      m: cfg.m, o: cfg.o,
      curHopLimit: cfg.curHopLimit,
      routerLifetime: cfg.routerLifetime,
      reachableTime: cfg.reachableTime,
      retransTimer: cfg.retransTimer,
      prefixes: prefixes,
      srcMac: iface.mac
    });

    const vid = (o.vid === undefined || o.vid === null) ? portPvid(iface) : o.vid;
    this._emit({
      type: 'ra-send', dev: dev.id, iface: iface.name,
      dst: raLib.ALL_NODES, mac: raLib.ALL_NODES_MAC,
      from: dev.linkLocal6(iface),
      m: msg.m, o: msg.o, routerLifetime: msg.routerLifetime,
      prefixes: msg.prefixes.map(function (p) { return p.prefix + '/' + p.prefixLen; }),
      solicited: o.solicited === true,
      vlan: vid
    });
    this._emitFrame(dev, iface, {
      dstMac: raLib.ALL_NODES_MAC,
      srcMac: iface.mac,
      etherType: net.ETH_ND,
      nd: { type: 'ra', srcIp6: dev.linkLocal6(iface), ra: msg }
    }, vid);
    return 1;
  }

  // Does this interface hold an address inside the prefix? A router only has a
  // right to advertise a prefix it is actually attached to.
  _prefixOnIface(dev, iface, pio) {
    for (const e of dev.ip6Addrs()) {
      if (e.name !== iface.name) continue;
      if (ipv6Lib.prefixContains6(pio.prefix + '/' + pio.prefixLen, e.addr)) return true;
    }
    return false;
  }

  _handleRs(dev, frame, inIface) {
    if (!dev.hasCap('l3-forward')) return;       // nothing to advertise, and no right to
    const cfg = raLib.normalizeConfig(dev.config.ra);
    if (!cfg.enabled) return;
    const iface = dev.resolveIface(inIface);
    if (!iface) return;
    this._emit({
      type: 'rs-recv', dev: dev.id, iface: iface.name,
      from: (frame.nd && frame.nd.srcIp6) || null, mac: frame.srcMac,
      vlan: frame.vid || 1
    });
    // The answer leaves the interface the question arrived on: a router with
    // eight ports has eight different links and only one of them asked.
    this._sendRa(dev, iface, { solicited: true, vid: frame.vid || null });
  }

  _handleRa(dev, frame, inIface) {
    const iface = dev.resolveIface(inIface);
    if (!iface) return;
    // Only an interface that was told to autoconfigure reacts. A host given an
    // address by hand must not have it rewritten by a router it never asked,
    // and a switch that terminates the flooded all-nodes frame has no use for it.
    if (!iface.autoconfig) return;

    // Decode the wire encoding instead of reading the sender's object: what
    // arrives is ICMPv6 type 134 octets, and a mistake in that layout is
    // supposed to be visible here rather than hidden behind a shared structure.
    const decoded = raLib.parseRa(raLib.encodeRa(frame.nd.ra));
    if (!decoded.valid) {
      this._emit({
        type: 'drop', dev: dev.id, iface: iface.name,
        reason: 'malformed router advertisement: ' + decoded.error.message
      });
      return;
    }
    const ra = decoded.ra;
    const vid = frame.vid || 1;
    const router = (frame.nd && frame.nd.srcIp6) || null;

    this._emit({
      type: 'ra-recv', dev: dev.id, iface: iface.name, from: router, mac: frame.srcMac,
      m: ra.m, o: ra.o, routerLifetime: ra.routerLifetime,
      prefixes: ra.prefixes.map(function (p) { return p.prefix + '/' + p.prefixLen; }),
      vlan: vid
    });

    // RFC 4861 §6.3.4: the source link-layer address option seeds the neighbour
    // cache, so the first packet to the router needs no solicitation of its own.
    if (router) this._ndTable(dev).set(router, frame.srcMac);

    if (ra.m) {
      // M=1 means "this network hands out addresses with DHCPv6". A host that
      // autoconfigured anyway would hold an address the network does not manage,
      // so refusing is the correct behaviour - and it is reported, because a
      // host that silently stays unaddressed is a lab bug that takes an hour to
      // find.
      this._emit({
        type: 'slaac-refused', dev: dev.id, iface: iface.name, from: router, flag: 'm',
        reason: 'router set the M (managed) flag: addresses on this network come from DHCPv6, so stateless autoconfiguration must not run'
      });
      return;
    }

    const existing = (dev.config.ip6 || {})[iface.name];
    if (existing && !existing.autoconfig) {
      this._emit({
        type: 'slaac-refused', dev: dev.id, iface: iface.name, from: router, flag: 'manual',
        reason: 'interface already carries the manually configured address ' + existing.addr +
          '; autoconfiguration will not overwrite it'
      });
      return;
    }

    const installed = [];
    for (const pio of ra.prefixes) {
      // A=0 means on-link only: the prefix tells the host who is reachable
      // directly, but it must not invent an address inside it.
      if (!raLib.canAutoconfigure(pio)) continue;
      // One global address per interface in this model. A real host would keep one
      // address per advertised prefix; taking the first autonomous prefix is
      // honest about the limit instead of letting the last option win by accident.
      if (installed.length) break;
      const addr = raLib.deriveAddress(pio.prefix, pio.prefixLen, iface.mac);
      if (!addr) continue;

      dev.config.ip6[iface.name] = {
        addr: addr, prefix: pio.prefixLen, autoconfig: true,
        validLifetime: pio.validLifetime, preferredLifetime: pio.preferredLifetime,
        from: router
      };
      installed.push(addr);
      this._emit({
        type: 'slaac-address', dev: dev.id, iface: iface.name, addr: addr,
        prefix: pio.prefixLen, prefixSource: pio.prefix + '/' + pio.prefixLen,
        router: router, validLifetime: pio.validLifetime,
        preferredLifetime: pio.preferredLifetime, vlan: vid
      });
    }

    // Router lifetime 0 means "do not use me as a default router" - a router
    // being drained says exactly that, and honouring it is the difference
    // between a graceful shutdown and a black hole.
    // Configuration outranks a dynamic protocol: a gateway somebody typed is not replaced by the next
    // advertisement, which would make `ipv6 gateway` a knob that silently un-sets itself.
    const gatewayIsTyped = !!dev.config.gateway6 && !dev.config.gateway6Learned;
    if (ra.routerLifetime > 0 && router && !gatewayIsTyped) {
      dev.config.gateway6 = router;
      // Learned, not typed. `show running-config` is "what you configured", and this line was not configured by
      // anyone - it arrived in a router advertisement and will change when the advertisement changes (#1463).
      dev.config.gateway6Learned = true;
      // fe80:: is on-link on every interface, so a link-local next hop only
      // means something together with the port it was heard on. Without this
      // the default route exists but has no egress to send by.
      dev.config.gateway6Iface = iface.name;
    }
    return installed;
  }

  _handleLocalIp6(dev, frame, inIface) {
    const icmp = frame.icmp;
    if (!icmp) return;
    const vid = frame.vid || 1;

    if (icmp.type === ipv6Lib.ICMPV6_TYPES.ECHO_REQUEST) {
      const iface = dev.interfaceWithIp6(frame.ip.dst);
      if (!iface) {
        this._emit({ type: 'drop', reason: 'echo for unknown local IPv6', dev: dev.id });
        return;
      }
      this._emit({ type: 'icmp6-echo', dev: dev.id, iface: iface.name, from: frame.ip.src, seq: icmp.seq, vlan: vid });
      const replyIp = { src: frame.ip.dst, dst: frame.ip.src, hopLimit: 64, nextHeader: 58, id: icmp.id };
      const replyIcmp = { type: ipv6Lib.ICMPV6_TYPES.ECHO_REPLY, code: 0, id: icmp.id, seq: icmp.seq };
      this._emit({ type: 'icmp6-reply', dev: dev.id, iface: iface.name, to: frame.ip.src, seq: icmp.seq, vlan: vid });
      this._emitFrame(dev, iface, ethFrame(frame.srcMac, iface.mac, net.ETH_IPV6, replyIp, replyIcmp, null), vid);
    } else if (icmp.type === ipv6Lib.ICMPV6_TYPES.ECHO_REPLY) {
      this.icmp6Replies.push({ dst: dev.id, id: icmp.id, seq: icmp.seq, step: this.step });
      this._emit({ type: 'icmp6-received', dev: dev.id, from: frame.ip.src, seq: icmp.seq, vlan: vid });
    }
  }

  _forwardL3v6(dev, frame, inIface) {
    frame.ip.hopLimit -= 1;
    if (frame.ip.hopLimit <= 0) {
      this._emit({ type: 'drop', reason: 'hop limit exceeded', dev: dev.id });
      return;
    }
    const route = dev.route6To(frame.ip.dst);
    if (!route) {
      this._emit({ type: 'drop', reason: 'no IPv6 route to ' + frame.ip.dst, dev: dev.id });
      return;
    }
    const egress = route.iface ? dev.interfaces.get(route.iface) : dev.egressFor6(route.via);
    if (!egress || !egress.enabled) {
      this._emit({ type: 'drop', reason: 'no usable IPv6 egress interface', dev: dev.id });
      return;
    }
    this._emit({ type: 'route6', dev: dev.id, dst: frame.ip.dst, via: route.via, iface: egress.name, hopLimit: frame.ip.hopLimit });
    const newIp = {
      src: frame.ip.src, dst: frame.ip.dst,
      hopLimit: frame.ip.hopLimit, nextHeader: 58, id: frame.ip.id
    };
    this._sendL3v6(dev, egress, route.via, newIp, frame.icmp, portPvid(egress));
  }

  // --- public: IPv6 ping ---
  ping6(srcId, dstIp6, opts) {
    opts = opts || {};
    // The same default as the IPv4 echo - one box, one repeat count (research/ping-default-repeat-count.md).
    const count = opts.count || PING_COUNT_DEFAULT;
    this.reset();
    this.computeStp();
    this.computePoe();
    // SLAAC first: a host with 'ipv6 address autoconfig' and no router answer
    // would otherwise be asked to send from an address it has never had.
    this.announceRa();
    this.computeOspf();
    this.computeBgp();

    const src = this.topo.getDevice(srcId);
    if (!src) throw new Error('Unknown device: ' + srcId);

    const id = this._icmpId++;
    const replies = [];
    const bits = latencyLib.pingFrameBits(opts.payloadSize);
    for (let seq = 0; seq < count; seq++) {
      const startStep = this.step;
      const evStart = this.events.length;
      this._emit({ type: 'ping6', src: srcId, dst: dstIp6, seq: seq });
      this._sendIcmp6(src, dstIp6, {
        type: ipv6Lib.ICMPV6_TYPES.ECHO_REQUEST, code: 0, id: id, seq: seq
      });
      this._run();
      const got = this.icmp6Replies.filter(function (r) {
        return r.dst === srcId && r.id === id && r.seq === seq;
      })[0];
      // Same delay model as IPv4: an echo reply over IPv6 crosses the same
      // physical links, and 40 km of glass does not care which header is on the
      // frame. Only the ICMP version differs.
      const delay = got
        ? this._roundTripFor(this.events.slice(evStart), ipv6Lib.ICMPV6_TYPES.ECHO_REQUEST,
          ipv6Lib.ICMPV6_TYPES.ECHO_REPLY, id, seq, bits)
        : null;
      replies.push({
        seq: seq,
        success: !!got,
        hops: got ? (got.step - startStep) : null,
        rtt: delay ? delay.totalMs : null,
        rttUs: delay ? delay.totalUs : null,
        lengthKnown: delay ? delay.lengthKnown : null,
        delay: delay
      });
    }
    return {
      events: this.events, replies: replies, step: this.step,
      success: replies.some(function (r) { return r.success; })
    };
  }

  // ---------------------------------------------------------------------
  // SCION: path-aware networking over the AS topology
  // ---------------------------------------------------------------------

  // Devices that belong to an ISD-AS, sorted by canonical id.
  scionMembers() {
    const out = [];
    for (const dev of this.topo.devices.values()) {
      const raw = dev.config.scionAs;
      if (!raw) continue;
      const p = scionLib.parseIsdAs(raw);
      if (!p.valid) continue;
      out.push({ dev: dev, id: scionLib.formatIsdAs(p.isd, p.asHex) });
    }
    out.sort(function (a, b) { return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0); });
    return out;
  }

  _scionDevice(asId) {
    for (const m of this.scionMembers()) {
      if (m.id === asId) return m.dev;
    }
    return null;
  }

  _resolveScionAs(dst) {
    if (!dst) return null;
    const dev = this.topo.getDevice(dst);
    if (dev && dev.config.scionAs) return dev.config.scionAs;
    const p = scionLib.parseIsdAs(dst);
    if (p.valid) return scionLib.formatIsdAs(p.isd, p.asHex);
    return String(dst);
  }

  _linkBetween(aId, bId) {
    for (const l of this.topo.links.values()) {
      if ((l.a.deviceId === aId && l.b.deviceId === bId) ||
          (l.a.deviceId === bId && l.b.deviceId === aId)) return l;
    }
    return null;
  }

  // The link plugged into a specific port, if any.
  _linkOnPort(deviceId, ifaceName) {
    for (const l of this.topo.links.values()) {
      if (l.a.deviceId === deviceId && l.a.iface === ifaceName) return l;
      if (l.b.deviceId === deviceId && l.b.iface === ifaceName) return l;
    }
    return null;
  }

  // ---------------------------------------------------------------------
  // PoE power budgeting
  // ---------------------------------------------------------------------
  // A PSE has a finite budget. Powered devices are served in port order until
  // the budget runs out; the ones that miss out never power up, which is what
  // a real switch does rather than silently over-subscribing.
  // Populate the neighbour tables without running a simulation. Used when the
  // topology changes (a cable is added or removed) so the UI can show what is on the
  // other end straight away, instead of leaving the tables empty until something is
  // pinged.
  refreshNeighbours() {
    this.computePoe();
    this.announceLldp();
    // The same argument applies to IPv6: a host that was just plugged into a
    // router advertising a prefix should have an address before anyone asks it
    // a question, not only after the next ping.
    this.announceRa();
    this._run();
    return this;
  }

  // Send an LLDPDU out of every active, cabled port. Real devices do this on a
  // timer; here it runs at the start of a simulation so the neighbour tables are
  // populated before anyone asks a question about them.
  announceLldp() {
    for (const dev of this.topo.devices.values()) {
      if (!dev.lldp) continue;
      for (const iface of dev.activeInterfaces()) {
        if (!iface.peer) continue;                 // nothing plugged in
        if (iface.parent) continue;                // subinterfaces are not ports
        try {
          this._emitFrame(dev, iface, lldp.buildFrame(dev, iface));
        } catch (e) {
          // A port that cannot transmit right now simply does not announce.
        }
      }
    }
  }

  computePoe() {
    this.poe = [];

    for (const dev of this.topo.devices.values()) dev.poeUnpowered = false;

    for (const dev of this.topo.devices.values()) {
      if (!dev.poeBudget) continue;

      // Power is accounted in whole milliwatts, the unit a real budget is counted in. Watts cannot hold the
      // fractions a device draws: five 12.95 W phones sum to 64.74999999999999 W, so a 64.75 W budget funded
      // four of them and refused the fifth it exactly covers. What is REPORTED below stays in watts, because
      // that is the unit `show power inline` prints and the panel shows.
      let remaining = Math.round(dev.poeBudget * 1000);
      const ports = [];
      // Port order, not name order: `sort()` on the names serves 1/1/10, 1/1/11, 1/1/12 before 1/1/2, which is
      // how a 24-port PSE came to power its tens and leave its twos dark. A real box serves ports by port
      // number - the only ordering Cisco states for power allocation and the one the comment above always
      // claimed (research/poe-allocation-order.md). `comparePortNames` is also what keeps `show` output and
      // this allocation in the same order.
      const names = dev.activeInterfaces()
        .filter(function (i) { return i.poeOut; })
        .map(function (i) { return i.name; })
        .sort(ifaceName.comparePortNames);

      for (const name of names) {
        const link = this._linkOnPort(dev.id, name);
        if (!link) continue;
        // A cable that is down carries no current loop, so the socket supplies nothing and books nothing. A PSE
        // holds a port powered only while the powered device keeps presenting its maintain power signature, and
        // the vendor names the link itself as one of the ways that signature is lost: "If Cisco detection is
        // used, a Cisco PoE switch generally removes PoE from a port if the switch port detects loss of Ethernet
        // link", and a port whose DC current sits under the threshold for "300 to 400 milliseconds" has its
        // power removed, PoE being "typically removed within 500 milliseconds after the switch no longer detects
        // a power signature" (Cisco, *Troubleshooting Power over Ethernet*, Catalyst 3750). A field capture of a
        // pulled cable reads `Gi0/27 auto off 0.0 n/a n/a 15.4` beside `%ILPOWER-5-IEEE_DISCONNECT: ... PD
        // removed` (research/poe-link-down.md).
        //
        // The *link's* state, not the far end's: `_linkOnPort()` hands back the cable whether or not it carries
        // anything, and a powered device whose own port is administratively closed still draws, because the power
        // pairs are not the data pairs. Only the two words `link down` reach this test - a link that never stated
        // a state is a cable that is there, and it keeps the watts it always had.
        if (link.state === 'down') continue;
        const other = (link.a.deviceId === dev.id)
          ? { id: link.b.deviceId, iface: link.b.iface }
          : { id: link.a.deviceId, iface: link.a.iface };
        const peer = this.topo.getDevice(other.id);
        const peerIface = peer && peer.interfaces.get(other.iface);
        if (!peerIface || !peerIface.poeIn) continue;   // not a powered device

        // What the device asks for, and what this socket can actually give it. The allocation is the smaller
        // of the two: a port's class is a hardware fact, and the PD's inlet does not widen it.
        const requested = peerIface.poeIn;
        const ceiling = poePortCeiling(dev.interfaces.get(name));
        const capped = ceiling !== null && requested > ceiling;
        const draw = capped ? ceiling : requested;
        // The budget test is made against what the device ASKED for, not against the capped allocation: a box
        // denies a port when the power it must reserve exceeds what is left, and the ask is the honest upper
        // bound on that reserve. The booking that follows is the smaller, capped figure.
        const need = Math.round(requested * 1000);
        if (remaining >= need) {
          remaining -= Math.round(draw * 1000);
          // `requested` is kept beside the allocation so the state payload can say "asked 21 W, given 15.4 W"
          // without recomputing the ceiling. It is absent when nothing was capped.
          const powered = { iface: name, pd: other.id, draw: draw, powered: true };
          if (capped) powered.requested = requested;
          ports.push(powered);
        } else {
          // One sentence, kept on the port entry as well as in the event: `show power inline` and the timeline
          // both report why a powered device got nothing, and two renderings of one reason drift (the panel
          // already had its own count of denials with no reason at all).
          const left = remaining / 1000;
          // The figure the device asked for, not the capped booking: the sentence is the arithmetic that refused
          // the port, and 32 W is what did not fit a 26 W jack.
          const reason = 'PSE budget exhausted: ' + requested + ' W requested, ' + left + ' W left';
          // A refused port allocates nothing, so the entry keeps the figure that did not fit rather than a
          // ceiling it never booked.
          ports.push({ iface: name, pd: other.id, draw: requested, powered: false,
            remaining: left, reason: reason });
          peer.poeUnpowered = true;
          this._emit({
            type: 'poe-deny', dev: dev.id, iface: name, pd: other.id,
            draw: requested, remaining: left, reason: reason
          });
        }
      }

      this.poe.push({
        dev: dev.id,
        budget: dev.poeBudget,
        used: (Math.round(dev.poeBudget * 1000) - remaining) / 1000,
        ports: ports
      });
    }

    return this.poe;
  }

  // Core-to-core segments: chains across adjacent core ASes.
  _scionCoreSegments(cores, neighbours) {
    const adj = new Map();
    for (const c of cores) adj.set(c, []);
    for (const pair of neighbours) {
      if (scionLib.isCore(pair[0]) && scionLib.isCore(pair[1])) {
        adj.get(pair[0]).push(pair[1]);
        adj.get(pair[1]).push(pair[0]);
      }
    }
    const out = [];
    for (const from of cores) {
      const parent = new Map();
      const seen = new Set([from]);
      let frontier = [from];
      while (frontier.length) {
        const next = [];
        for (const node of frontier) {
          for (const nb of (adj.get(node) || [])) {
            if (seen.has(nb)) continue;
            seen.add(nb);
            parent.set(nb, node);
            next.push(nb);
          }
        }
        frontier = next;
      }
      for (const to of cores) {
        if (to === from || !seen.has(to)) continue;
        const chain = [to];
        let cur = to;
        while (parent.has(cur)) { cur = parent.get(cur); chain.push(cur); }
        chain.reverse();
        out.push({ type: scionLib.PATH_TYPES.CORE, from: from, to: to, hops: chain });
      }
    }
    return out;
  }

  // Run beaconing over the real peering graph and keep the segment set.
  computeScion() {
    const members = this.scionMembers();

    // AS adjacency is the physical topology: a link between two SCION-enabled
    // devices is a peering between their ASes.
    const neighbours = [];
    for (const link of this.topo.links.values()) {
      const a = this.topo.getDevice(link.a.deviceId);
      const b = this.topo.getDevice(link.b.deviceId);
      if (!a || !b || !a.config.scionAs || !b.config.scionAs) continue;
      const pa = scionLib.parseIsdAs(a.config.scionAs);
      const pb = scionLib.parseIsdAs(b.config.scionAs);
      if (!pa.valid || !pb.valid) continue;
      const ia = scionLib.formatIsdAs(pa.isd, pa.asHex);
      const ib = scionLib.formatIsdAs(pb.isd, pb.asHex);
      if (ia === ib) continue;               // same AS: internal, not a peering
      neighbours.push([ia, ib]);
    }

    const cores = members.filter(function (m) { return scionLib.isCore(m.id); })
      .map(function (m) { return m.id; });

    const segments = scionLib.beaconing(cores, neighbours).map(function (s) {
      return scionLib.createSegment(s);
    });
    const coreSegments = this._scionCoreSegments(cores, neighbours);
    for (const c of coreSegments) segments.push(scionLib.createSegment(c));

    this.scion = {
      members: members,
      cores: cores,
      neighbours: neighbours,
      segments: segments,
      coreSegments: coreSegments
    };
    return this.scion;
  }

  // Every path the beaconed segments can compose between two ASes.
  scionPaths(srcAs, dstAs) {
    const S = this.computeScion();
    const paths = [];
    const failures = [];
    const add = function (segs) {
      const p = scionLib.buildPath(segs);
      if (p.valid) paths.push(p); else failures.push(p);
    };

    const UP = scionLib.PATH_TYPES.UP;
    const DOWN = scionLib.PATH_TYPES.DOWN;
    const ups = S.segments.filter(function (s) { return s.type === UP && s.from === srcAs; });
    const downs = S.segments.filter(function (s) { return s.type === DOWN && s.to === dstAs; });
    const cores = S.coreSegments;

    // non-core -> core -> non-core, with or without a core segment in between
    for (const a of ups) {
      for (const d of downs) {
        if (a.to === d.from) add([a, d]);
        else for (const c of cores) if (c.from === a.to && c.to === d.from) add([a, c, d]);
      }
    }
    // core source
    if (scionLib.isCore(srcAs)) {
      for (const d of downs) {
        if (d.from === srcAs) add([d]);
        else for (const c of cores) if (c.from === srcAs && c.to === d.from) add([c, d]);
      }
    }
    // core destination
    if (scionLib.isCore(dstAs)) {
      for (const a of ups) if (a.to === dstAs) add([a]);
      if (scionLib.isCore(srcAs)) {
        for (const c of cores) if (c.from === srcAs && c.to === dstAs) add([c]);
      }
    }
    return { paths: paths, failures: failures, scion: S };
  }

  selectScionPath(srcAs, dstAs, policy) {
    const r = this.scionPaths(srcAs, dstAs);
    return {
      path: scionLib.selectPath(r.paths, policy),
      candidates: r.paths,
      failures: r.failures,
      scion: r.scion
    };
  }

  // Source-routed SCION packet: the path is carried in the packet, and each
  // hop is an AS. Nothing here consults the IP routing table.
  pingScion(srcId, dst, opts) {
    opts = opts || {};
    this.reset();
    this.computePoe();
    this.computeScion();

    const src = this.topo.getDevice(srcId);
    if (!src) throw new Error('Unknown device: ' + srcId);
    if (!src.config.scionAs) throw new Error(src.name + ' is not a SCION AS');

    const srcAs = src.config.scionAs;
    const dstAs = this._resolveScionAs(dst);
    const sel = this.selectScionPath(srcAs, dstAs, opts.policy);
    const result = {
      srcAs: srcAs, dstAs: dstAs,
      candidates: sel.candidates.length,
      path: sel.path || null
    };

    if (!sel.path) {
      let why = 'no beaconed path reaches ' + dstAs;
      if (sel.failures.length) why = sel.failures[0].error.message + ' [' + sel.failures[0].error.code + ']';
      this._emit({ type: 'scion-drop', src: srcAs, dst: dstAs, reason: why });
      result.success = false;
      result.reason = why;
      result.events = this.events;
      result.step = this.step;
      return result;
    }

    const hops = scionLib.pathHops(sel.path);
    this._emit({
      type: 'scion-path', src: srcAs, dst: dstAs, hops: hops,
      shape: sel.path.segments.map(function (s) { return s.type; }).join('|'),
      latencyMs: scionLib.pathLatency(sel.path)
    });

    let prev = null;
    for (const hop of hops) {
      const dev = this._scionDevice(hop);
      if (!dev) {
        const why = 'no device in the topology belongs to AS ' + hop;
        this._emit({ type: 'scion-drop', src: srcAs, dst: dstAs, reason: why });
        result.success = false; result.reason = why;
        result.events = this.events; result.step = this.step;
        return result;
      }
      if (prev) {
        const link = this._linkBetween(prev.id, dev.id);
        if (!link) {
          const why = 'no physical interconnect between ' + prev.name + ' and ' + dev.name;
          this._emit({ type: 'scion-drop', src: srcAs, dst: dstAs, reason: why });
          result.success = false; result.reason = why;
          result.events = this.events; result.step = this.step;
          return result;
        }
        this._emit({ type: 'scion-hop', from: prev.name, to: dev.name, as: hop, link: link.id });
      } else {
        this._emit({ type: 'scion-hop', from: null, to: dev.name, as: hop, link: null });
      }
      prev = dev;
    }

    this._emit({ type: 'scion-delivered', src: srcAs, dst: dstAs, at: prev ? prev.name : null });
    result.success = true;
    result.hops = hops;
    result.latencyMs = scionLib.pathLatency(sel.path);
    result.events = this.events;
    result.step = this.step;
    return result;
  }

  _isBlocked(dev, ifaceName) {
    return !!(dev.stp && dev.stp.blocked && dev.stp.blocked.has(ifaceName));
  }

  // Evaluate an access list bound to (iface, direction) against a frame.
  // ACLs are IP filters: ARP and other non-IP traffic pass untouched.
  // A transport flow is where extended ACLs earn their keep: `deny tcp any host
  // 10.0.0.5 eq 80` can only ever match a packet that carries a protocol and a
  // port, so the check reads them off the frame instead of calling every packet
  // "ip".
  // Is there a list bound on this interface and direction at all?
  //
  // Asked before evaluating, because "the interface has no policy" and "the policy permitted it" are
  // different answers on a counter: evaluating an unbound interface is a no-op that still costs a
  // lookup, and the callers below need the difference to decide *which* interface to ask.
  _aclBound(dev, ifaceName, dir) {
    const bind = dev && dev.aclBindings && dev.aclBindings[ifaceName];
    return !!(bind && bind[dir] != null);
  }

  // The VLAN interface a frame arriving in `vid` on `ifaceName` is handled by.
  //
  // A subinterface is this console's VLAN interface: `interface Gi0/0.10` plus `encapsulation dot1q 10`
  // is the interface the box terminates and routes VLAN 10 at, so it is the interface an access list
  // for that VLAN belongs to. `ip access-group` accepted a binding there, `running-config` printed it
  // back, and `_aclCheck` was only ever asked about the physical port - so the list was respected by
  // every surface an operator reads and evaluated by nothing. It failed *open*, which is the one
  // direction a policy must never fail (#1517).
  _vlanIfaceName(dev, ifaceName, vid) {
    if (!ifaceName || typeof ifaceName !== 'string') return ifaceName;
    if (!dev || typeof dev.subinterfacesOf !== 'function') return ifaceName;
    const subs = dev.subinterfacesOf(ifaceName) || [];
    const want = Number(vid);
    const sub = subs.filter(function (s) { return Number(s.encapVid) === want; })[0];
    return sub ? sub.name : ifaceName;
  }

  _aclCheck(dev, ifaceName, dir, frame) {
    const bind = dev.aclBindings && dev.aclBindings[ifaceName];
    if (!bind || bind[dir] == null) return { action: 'permit', acl: null };
    if (frame.etherType !== net.ETH_IPV4 || !frame.ip) return { action: 'permit', acl: bind[dir] };
    const list = (dev.config.acls || {})[String(bind[dir])];
    if (!list || !list.length) return { action: 'permit', acl: bind[dir] };
    const pkt = {
      srcIp: frame.ip.src,
      dstIp: frame.ip.dst,
      protocol: frame.icmp ? 'icmp' : (frame.l4 ? String(frame.l4.proto) : 'ip'),
      srcPort: frame.l4 ? frame.l4.srcPort : null,
      dstPort: frame.l4 ? frame.l4.dstPort : null
    };
    const verdict = aclLib.evaluate(list, pkt);
    verdict.acl = bind[dir];
    // Every evaluation is tallied here, in the one place the console's `show access-lists` asks. Both
    // directions and every rule pass through this funnel, so a permit is counted as well as a deny and a
    // call site added later is counted by construction - the same discipline `_emit()` uses for drops.
    this._countAclHit(dev, bind[dir], verdict, list);
    return verdict;
  }

  // Per-rule match counters, so `show access-lists` can say which line is doing the denying.
  //
  // The information was already here and thrown away: `aclLib.evaluate()` returns `matchedIndex`, and the
  // only consumer was a yes/no. So a table that listed rules reported nothing about them, while
  // `show interfaces` said "2 drops (ACL 101 denied (in) x2)" - an operator could see that an ACL was
  // denying and not which line, which is the whole question (#1267).
  _countAclHit(dev, aclId, verdict, list) {
    if (!dev || aclId === null || aclId === undefined) return;
    if (!dev.aclHits) dev.aclHits = {};
    const key = String(aclId);
    if (!dev.aclHits[key]) dev.aclHits[key] = { entries: {}, implicit: 0, total: 0, permitted: 0, denied: 0 };
    const tally = dev.aclHits[key];
    tally.total++;
    if (verdict.action === 'deny') tally.denied++; else tally.permitted++;
    if (verdict.implicit || verdict.matchedIndex === null || verdict.matchedIndex === undefined) {
      // The implicit deny is a real rule that really drops frames; counting it as "no match" would hide
      // the traffic that was thrown away for not matching anything at all.
      tally.implicit++;
      return;
    }
    // Keyed by the rule's own text, not by its position. An index key meant that editing a list credited the
    // old rule's traffic to whichever rule now sat at that index - a table confidently reporting that a rule
    // which has never seen a packet denied forty of them (#1267).
    // `evaluate()` reports the entry itself, because its index counts the *ordered* list and `list` is the
    // array as stored: once a standard list's host entries are moved to the top (engine/acl.js,
    // research/standard-ace-host-order.md), the two orders differ and an index would credit the wrong line.
    const entry = verdict.matchedEntry || (list ? list[verdict.matchedIndex] : null);
    const ruleKey = entry ? String(entry.line || (entry.action + ' ' + (entry.protocol || 'ip')))
      : String(verdict.matchedIndex);
    tally.entries[ruleKey] = (tally.entries[ruleKey] || 0) + 1;
  }

  // ---------------------------------------------------------------------
  // L3 origination
  // ---------------------------------------------------------------------

  _sendIcmp(src, dstIp, icmp, ttlOpt) {
    // An echo to an address this box holds is answered by its own stack: the request is never built into a
    // frame, because a host does not ARP for an address it owns. Asking the wire instead made every device
    // in the lab unable to reach itself - a router could not ping its own interface address, and the console
    // explained the silence with `no ARP reply from 10.0.0.1` about the box it was typed into.
    //
    // The reply carries no link, and the round trip computed from this run's events says exactly that: zero,
    // because the echo crossed no wire. `holdsIp()` only answers for an enabled interface, so an address on
    // an administratively disabled port still goes the routing way and fails there.
    const mine = typeof src.holdsIp === 'function' ? src.holdsIp(dstIp) : null;
    if (mine) {
      const vid = portPvid(mine);
      this._emit({ type: 'icmp-echo', dev: src.id, iface: mine.name, from: dstIp, seq: icmp.seq, vlan: vid });
      this.icmpReplies.push({ dst: src.id, id: icmp.id, seq: icmp.seq, step: this.step });
      this._emit({ type: 'icmp-received', dev: src.id, from: dstIp, seq: icmp.seq, vlan: vid });
      return;
    }
    const route = src.routeTo(dstIp);
    if (!route) {
      this._emit({ type: 'drop', reason: 'no route to ' + dstIp, dev: src.id, summary: 'No route to ' + dstIp });
      return;
    }
    const egress = route.iface ? src.interfaces.get(route.iface) : src.egressFor(route.via);
    if (!egress || !egress.enabled) {
      this._emit({ type: 'drop', reason: 'egress interface down', dev: src.id });
      return;
    }
    if (!egress.ip) {
      this._emit({ type: 'drop', reason: 'no source IP on ' + egress.name, dev: src.id });
      return;
    }
    // A traceroute probe is an echo request with a deliberately small TTL, so the hop that
    // decrements it to zero is the hop that answers. Default 64, the same as before.
    const ttl = (ttlOpt === undefined || ttlOpt === null) ? 64 : ttlOpt;
    const ip = { src: egress.ip, dst: dstIp, ttl: ttl, proto: 1, id: icmp.id };
    const nextHopIp = route.via;
    this._sendL3(src, egress, nextHopIp, ip, icmp);
  }

  // Send a transport packet from `dev` to `dstIp`, reusing the exact same
  // origination checks, ARP resolution and queueing a ping uses. This is the one
  // door every SYN, data segment, ACK and FIN walks through, which is why a flow
  // can be ACL-denied or NAT-translated without the flow code knowing about ACLs
  // or NAT.
  //   opts.l4    -- the TCP/UDP header
  //   opts.flow  -- flow id this packet belongs to (the attribution tag)
  //   opts.srcIp -- reply from the address the peer actually talked to
  // Returns the egress port name, or null when nothing was sent.
  _sendTransport(dev, dstIp, l4, opts) {
    const o = opts || {};
    const route = dev.routeTo(dstIp);
    if (!route) {
      this._emit({ type: 'drop', reason: 'no route to ' + dstIp, dev: dev.id, summary: 'No route to ' + dstIp });
      return null;
    }
    let egress = route.iface ? dev.interfaces.get(route.iface) : dev.egressFor(route.via);
    // A reply must come from the address that was addressed, not from whichever
    // port the routing table happens to pick: this is the same rule ICMP replies
    // follow, and the reason a server on two subnets answers on the right one.
    const own = o.srcIp ? dev.interfaceWithIp(o.srcIp) : null;
    if (own && own.enabled) egress = own;
    if (!egress || !egress.enabled) {
      this._emit({ type: 'drop', reason: 'egress interface down', dev: dev.id });
      return null;
    }
    const srcIp = o.srcIp || egress.ip;
    if (!srcIp) {
      this._emit({ type: 'drop', reason: 'no source IP on ' + egress.name, dev: dev.id });
      return null;
    }
    const ip = {
      src: srcIp, dst: dstIp, ttl: 64,
      proto: flowLib.ipProto(l4.proto), id: this._ipId++
    };
    this._sendL3(dev, egress, route.via, ip, null, undefined, { l4: l4, flow: o.flow || null });
    return egress.name;
  }

  _sendL3(dev, egress, nextHopIp, ip, icmp, vid, opts) {
    const v = (vid === undefined || vid === null) ? portPvid(egress) : vid;
    const o = opts || {};
    // The next hop's hardware address at this instant: an entry the cache only remembers sends you nowhere, so a
    // stale one resolves to nothing and the frame is ARPed for instead (#1397).
    const mac = dev.arpLookup(nextHopIp, this._nowMs());
    if (mac) {
      this._emit({ type: 'forward', dev: dev.id, iface: egress.name, nextHop: nextHopIp, mac: mac, via: 'arp-cache', vlan: v });
      this._sendFromOwnIp(dev, egress, ethFrame(mac, egress.mac, net.ETH_IPV4, ip, icmp, null, o), v);
      return;
    }
    // ARP resolution
    this._emit({ type: 'arp-request', dev: dev.id, iface: egress.name, targetIp: nextHopIp, vlan: v });
    this._sendFromOwnIp(dev, egress, arpRequest(egress.mac, egress.ip, nextHopIp), v);
    // stash the pending packet until the ARP reply arrives
    let list = dev.pending.get(nextHopIp);
    if (!list) { list = []; dev.pending.set(nextHopIp, list); }
    list.push({ egress: egress.name, ip: ip, icmp: icmp, vid: v, l4: o.l4 || null, flow: o.flow || null });
  }

  _flushPending(dev, ip, mac, vid) {
    const list = dev.pending.get(ip);
    if (!list) return;
    dev.pending.delete(ip);
    for (const item of list) {
      const egress = dev.interfaces.get(item.egress);
      if (!egress) continue;
      const v = (vid === undefined || vid === null) ? item.vid : vid;
      this._emit({ type: 'forward', dev: dev.id, iface: egress.name, nextHop: ip, mac: mac, via: 'arp-resolved', vlan: v });
      this._emitFrame(dev, egress, ethFrame(mac, egress.mac, net.ETH_IPV4, item.ip, item.icmp, null,
        { l4: item.l4 || null, flow: item.flow || null }), v);
    }
  }

  // ---------------------------------------------------------------------
  // Transmission / egress tagging
  // ---------------------------------------------------------------------

  // Apply egress VLAN rules to a frame leaving `iface` in `vid`, then queue it.
  // A subinterface has no link of its own: the frame leaves the parent physical
  // port, tagged with the subinterface's VLAN.
  // Send a frame that originates from one of this device's own L3 addresses.
  //
  // On a router that address belongs to a point-to-point-facing port, so sending
  // out that port is right. On a multilayer switch it belongs to a VLAN, not to
  // a cable: the peer may be three ports away, and pinning the reply to the port
  // that happens to hold the address sends it into an empty socket. So for L2
  // devices the reply is handed to the bridge, which unicasts it to whichever
  // port the peer's MAC was learned on.
  _sendFromOwnIp(dev, iface, frame, vid) {
    const v = (vid === undefined || vid === null) ? 1 : vid;
    if (dev.isL2()) {
      this._forwardL2(dev, frame, null, net.isBroadcastMac(frame.dstMac), v);
      return;
    }
    this._emitFrame(dev, iface, frame, v);
  }

  _emitFrame(dev, iface, frame, vid) {
    if (!iface) return;
    // A device that could not get power from its PSE cannot transmit.
    if (dev.poeUnpowered) {
      this._emit({
        type: 'poe-deny', dev: dev.id, iface: iface.name,
        reason: 'no PoE power available - budget exhausted at the PSE'
      });
      return;
    }
    let port = iface;
    let v = (vid === undefined || vid === null) ? portPvid(iface) : vid;
    if (iface.parent) {
      port = dev.interfaces.get(iface.parent);
      if (!port || !port.enabled) {
        this._emit({ type: 'drop', reason: 'parent interface down for ' + iface.name, dev: dev.id, iface: iface.name });
        return;
      }
      v = Number(iface.encapVid) || v;
    }

    // The same inactive port on the way out: an access port whose VLAN was deleted does not forward, so a
    // flood that reached its name has to stop here rather than leave with a VLAN tag nobody backs.
    const goneVlan = typeof dev.inactiveVlan === 'function' ? dev.inactiveVlan(port) : null;
    if (goneVlan !== null) {
      this._emit({ type: 'vlan-drop', dev: dev.id, iface: port.name, vlan: goneVlan,
        reason: 'inactive port: access VLAN ' + goneVlan + ' does not exist' });
      return;
    }

    // Outbound access list is evaluated on the interface the frame leaves by. For a frame leaving a
    // subinterface that is the subinterface - it is the VLAN interface the packet is routed out of - and
    // the physical port it rides is a different question `ip access-group` was also allowed to answer.
    // Only the port was asked, so a list bound to the subinterface out was inert in that direction too
    // (#1517).
    const aclOutName = (iface.parent && this._aclBound(dev, iface.name, 'out')) ? iface.name : port.name;
    const aclOut = this._aclCheck(dev, aclOutName, 'out', frame);
    if (aclOut.action === 'deny') {
      this._emit({
        type: 'acl-deny', dev: dev.id, iface: aclOutName, dir: 'out', acl: aclOut.acl,
        src: frame.ip ? frame.ip.src : null, dst: frame.ip ? frame.ip.dst : null, vlan: v
      });
      return;
    }

    // LLDP is a link protocol, not customer traffic. It goes untagged to the nearest-bridge multicast group and a
    // trunk's allowed-VLAN list does not filter it -- the list decides which switched frames the link carries, not
    // whether the two ends may describe themselves to each other. Running it through the egress filter emptied both
    // ends' neighbour tables the moment someone trimmed a trunk's allowed list, while the cable was up and the
    // protocol was working, and left a drop counter naming a VLAN nobody had mentioned (#1457).
    const linkScoped = lldp.isLldp(frame);
    const egress = linkScoped ? { action: 'untagged', vlan: v } : vlanLib.classifyEgress(port.vlan, v);
    if (egress.action === 'drop') {
      this._emit({ type: 'vlan-drop', dev: dev.id, iface: port.name, vlan: v, reason: 'VLAN ' + v + ' not allowed on egress' });
      return;
    }
    // The egress half of the same predicate: a trunk's allowed list is configuration, so a frame built or
    // still queued in a VLAN the database no longer holds does not leave by it either. Link-scoped frames are
    // exempt above, on the same ground as the allowed list.
    if (!linkScoped && dev.isL2() && port.vlan && port.vlan.mode === 'trunk' && dev.knowsVlan &&
        dev.knowsVlan(v) === false) {
      this._emit({ type: 'vlan-drop', dev: dev.id, iface: port.name, vlan: v,
        reason: 'VLAN ' + v + ' is not in the VLAN database' });
      return;
    }
    const out = Object.assign({}, frame, {
      vid: v,
      wireTagged: egress.action === 'tagged',
      wireVid: egress.action === 'tagged' ? v : null
    });
    // Interface counters. Counted here and not when the packet was built,
    // because a frame that never left the box -- denied by an ACL above, or
    // dropped for want of a VLAN -- is not throughput.
    flowLib.countPacket(this.flowState, dev.id, 'out', flowLib.frameBytes(out), port.name,
      out.l4 ? 'l4' : 'control');
    this._enqueue(dev.id, port.name, out);
  }

  _enqueue(devId, iface, frame) {
    this.queue.push({ devId: devId, iface: iface, frame: frame });
  }

  _run() {
    this.computePoe();
    let guard = 0;
    while (this.queue.length) {
      if (this.step >= this.maxSteps) { this._emit({ type: 'limit', reason: 'max steps reached' }); break; }
      if (++guard > 100000) { this._emit({ type: 'limit', reason: 'runaway loop' }); break; }
      const tx = this.queue.shift();
      this.step++;
      this._deliver(tx);
    }
    // A packet waiting on an ARP reply that never came is a packet that went nowhere, and it used to
    // leave no trace at all: the ping failed, `reason` was null, and no counter moved. Nothing else can
    // resolve these now - the queue is empty - so they are reported as discards rather than left to sit.
    this._sweepPending();
  }

  // The reason a frame was lost, from a slice of the log - what `ping` reports when nothing came back and
  // nothing is still converging (#1431).
  //
  // It is the **earliest** discard that is true, not the last: a frame whose ARP request never left a shut port
  // is dropped as "peer port shut", and then the sweep adds "no ARP reply from X" - but the wire was shut all
  // along, the frame never went anywhere, and the sweep's reason blamed silence for it. The later, more specific
  // sounding reason is the one that lies. So the causes are ranked: a port or wire that cannot carry the frame
  // first, policy (ACL/VLAN/NAT) next, and only then silence.
  _lastDiscard(events, fromId) {
    // The slot `no egress ports` matches both wordings: a refusal by the spanning tree used to be printed as a
    // VLAN refusal, so the rank was written against that wording and one reason could only ever match one of them.
    // The priority is unchanged on purpose - where this reason sits was decided when it was always about VLANs, and
    // naming the tree does not make it a different kind of cause.
    // `switchport mismatch` sits above `no ARP reply from` on purpose (#1445): a trunk whose two ends file untagged
    // frames differently is a recorded drop with one specific fix, while "no ARP reply" is the conclusion drawn from
    // it. Ranking the conclusion first sent an operator looking for a host that never existed.
    const RANK = ['peer port shut', 'link administratively down',
      'no interface on the subnet of next hop', 'switchport mismatch',
      'no ARP reply from', 'no egress ports', 'ACL ', 'VLAN not allowed', 'NAT could not translate'];
    const found = [];
    for (let i = 0; i < (events || []).length; i++) {
      const why = this._discardReason(events[i]);
      if (why) found.push({ why: String(why), ev: events[i] });
    }
    if (!found.length) return null;
    let pick = null;
    for (const pat of RANK) {
      pick = found.filter(function (f) { return f.why.indexOf(pat) !== -1; })[0];
      if (pick) break;
    }
    if (!pick) pick = found[0];
    // A reason is read on the console of whoever asked, and the box that recorded it may be somebody else entirely: a
    // host with a default gateway sends to that gateway, the gateway has no route and drops the frame, and the host's
    // `ping` reported plain `no route to 10.9.9.9` - which reads as a statement about the host, whose `show ip route`
    // shows `S* 0.0.0.0/0` three lines above it. The event knew which box dropped it all along (#1451).
    return this._sayWhoDropped(pick.why, pick.ev, fromId);
  }

  // `reason` plus the box that recorded it, when that box is not the one the reader is standing at. Silence about a
  // remote drop is a claim about the local device.
  _sayWhoDropped(reason, ev, fromId) {
    const who = ev && ev.dev;
    if (!who || !fromId || who === fromId) return reason;
    return reason + ' (dropped by ' + who + ')';
  }

  // Every pending packet whose next hop never answered, reported once with the address it asked for.
  _sweepPending() {
    for (const dev of this.topo.devices.values()) {
      if (!dev.pending || !dev.pending.size) continue;
      for (const [ip, list] of [...dev.pending.entries()]) {
        const what = (list && list.length) ? list.length : 1;
        const port = (list && list[0] && list[0].egress) ? list[0].egress : null;
        this._emit({
          type: 'drop', dev: dev.id, iface: port, discard: true,
          reason: 'no ARP reply from ' + ip + (what > 1 ? ' (' + what + ' packets waiting)' : '')
        });
      }
      dev.pending.clear();
    }
  }

  _deliver(tx) {
    const dev = this.topo.getDevice(tx.devId);
    if (!dev) return;
    const iface = dev.interfaces.get(tx.iface);
    if (!iface) return;
    if (!iface.enabled) {
      this._emit({ type: 'drop', reason: 'link administratively down', dev: dev.id, iface: iface.name });
      return;
    }
    const peer = iface.peer;
    if (!peer) return; // unplugged port (e.g. flood to an empty switch port)
    // A link that is down carries nothing at all. Link.state existed and nothing read it, so a
    // cable marked down kept passing every frame - the field was decoration.
    const crossing = this._linkAt(dev.id, iface.name);
    if (crossing && !crossing.isUp()) {
      this._emit({ type: 'drop', reason: 'link down', dev: dev.id, iface: iface.name, link: crossing.id });
      return;
    }
    const peerDev = this.topo.getDevice(peer.deviceId);
    if (!peerDev) return;
    // A shut port does not *receive* either. This checked the sending port and never the receiving one, so a
    // frame aimed at an administratively-down port was delivered, learned from, and forwarded: in a ring
    // with one shut port the ring never actually broke, frames were replicated around it, a switch learned a
    // host on the port it could not use, and the host's own address ended up in another host's ARP cache -
    // with the far side reported only as `link administratively down` on the *sender*, which nobody reads
    // (#1274).
    const peerIf = peerDev.interfaces.get(peer.iface);
    if (peerIf && !peerIf.enabled) {
      // Counted where the frame was lost from the sender's point of view, and naming the far end: "your
      // frame left Gi0 and the port it was going to is shut" is actionable, "link administratively down"
      // on a port that is up is not.
      this._emit({
        type: 'drop', reason: 'peer port shut (' + peerDev.id + ' ' + peer.iface + ')',
        dev: dev.id, iface: iface.name
      });
      // If this was the ARP request, the packets waiting on it are already accounted for by that discard:
      // reporting them again at sweep time ("no ARP reply from X") would bill one lost ping twice, and the
      // first reason is the true one - the wire was shut, not silent.
      const arp = tx.frame && tx.frame.arp;
      if (arp && arp.op === 'request' && arp.targetIp && dev.pending && dev.pending.has(arp.targetIp)) {
        dev.pending.delete(arp.targetIp);
      }
      return;
    }
    this._emit({
      type: 'frame', from: dev.id, fromIface: iface.name,
      to: peerDev.id, toIface: peer.iface, frame: tx.frame
    });
    this._processFrame(peerDev, tx.frame, peer.iface);
  }

  // ---------------------------------------------------------------------
  // Ingress
  // ---------------------------------------------------------------------

  _processFrame(dev, frame, inIface) {
    const inI = inIface ? dev.interfaces.get(inIface) : null;

    // 1. Spanning tree: a blocking port does not forward (either direction).
    if (inIface && this._isBlocked(dev, inIface)) {
      this._emit({ type: 'stp-block', dev: dev.id, iface: inIface, reason: 'port in STP blocking state', discard: true });
      return;
    }

    // 1b. A port whose access VLAN is no longer in the database is inactive: nothing enters or leaves it until
    // the VLAN is back. `show interfaces` already says `down (inactive)` for it, so a frame it carried would be
    // a console describing a port the data path does not believe in.
    const inGoneVlan = inI && typeof dev.inactiveVlan === 'function' ? dev.inactiveVlan(inI) : null;
    if (inGoneVlan !== null) {
      this._emit({ type: 'drop', dev: dev.id, iface: inIface, reason: 'inactive port: access VLAN ' + inGoneVlan +
        ' does not exist', discard: true });
      return;
    }

    // 2. VLAN ingress classification: resolve the internal VLAN of this frame.
    let vid = frame.vid || 1;
    if (inI) {
      const res = vlanLib.classifyIngress(inI.vlan, {
        tagged: !!frame.wireTagged,
        vid: frame.wireVid
      });
      if (res.action === 'drop') {
        this._emit({ type: 'vlan-drop', dev: dev.id, iface: inIface, vlan: frame.wireVid, reason: res.reason || 'VLAN not allowed on ingress' });
        return;
      }
      vid = res.vlanId;
    }

    // A VLAN the database does not hold carries nothing, however a trunk's allowed list is written. `no vlan
    // 22` leaves `switchport trunk allowed vlan 10-30` exactly as typed - two operators answer the
    // configuration half on Cisco Community ("No, you need to remove it manually from the trunk interface";
    // "only deleting it (\"no vlan 30\") won't make it disappear from the interface's config") - and membership
    // is derived, not stored: a trunk port "can become a member of a VLAN if the VLAN is enabled, if VTP knows
    // of the VLAN, and if the VLAN is in the allowed list" (Catalyst 9300, Configuring VLAN Trunks). Without
    // this, a VLAN deleted while a trunk's list named it kept forwarding, and the frame was learned in a VLAN
    // `show vlan` no longer printed.
    //
    // LLDP is a link protocol, not customer traffic: it is untagged, it does not depend on a VLAN existing,
    // and the same reasoning that keeps the allowed list from filtering it keeps this gate off it too (#1457).
    if (dev.isL2() && dev.knowsVlan && !lldp.isLldp(frame) && dev.knowsVlan(vid) === false) {
      this._emit({ type: 'vlan-drop', dev: dev.id, iface: inIface, vlan: vid,
        reason: 'VLAN ' + vid + ' is not in the VLAN database', discard: true });
      return;
    }

    const f = (frame.vid === vid) ? frame : Object.assign({}, frame, { vid: vid });

    // 2b. Interface counters, ingress side. Counted on arrival, before any of the
    // drop tests below, because that is what a real `show interfaces` counter
    // does: a frame the ACL throws away was still received.
    flowLib.countPacket(this.flowState, dev.id, 'in', flowLib.frameBytes(f), inIface,
      f.l4 ? 'l4' : 'control');

    // 3. MAC learning, scoped to the VLAN.
    // A passive coupler has no table to learn into: it forwards everything both
    // ways regardless of what it has seen before.
    // A passive coupler and a passive tap have no table to learn into: neither can
    // remember what it has seen, so neither may be credited with learning.
    // Learned *at an instant*, so the entry can age. `this.runAtMs` is the question being asked - Infinity on a
    // settled lab, which means no clock and so no ageing (#1395).
    if (inIface && !dev.isSplitter() && !dev.isPassiveTap()) dev.learnMac(vid, f.srcMac, inIface, this._nowMs());

    // 3b. Inbound access list, on the port and on the VLAN interface the frame lands on.
    //
    // Both are real doors and both get asked. The port's list is a port policy; the subinterface's is the
    // policy of the VLAN the box routes, and a frame that arrived tagged for VLAN 10 passes through
    // `Gi0/0.10` on its way in whether or not anyone thinks of it that way (#1517).
    const aclIn = this._aclCheck(dev, inIface, 'in', f);
    if (aclIn.action === 'deny') {
      this._emit({
        type: 'acl-deny', dev: dev.id, iface: inIface, dir: 'in', acl: aclIn.acl,
        src: f.ip ? f.ip.src : null, dst: f.ip ? f.ip.dst : null, vlan: vid
      });
      return;
    }
    const vlanInName = this._vlanIfaceName(dev, inIface, vid);
    if (vlanInName !== inIface && this._aclBound(dev, vlanInName, 'in')) {
      const vlanIn = this._aclCheck(dev, vlanInName, 'in', f);
      if (vlanIn.action === 'deny') {
        this._emit({
          type: 'acl-deny', dev: dev.id, iface: vlanInName, dir: 'in', acl: vlanIn.acl,
          src: f.ip ? f.ip.src : null, dst: f.ip ? f.ip.dst : null, vlan: vid
        });
        return;
      }
    }

    const bcast = net.isBroadcastMac(f.dstMac);
    // A powered device whose PSE budget ran out is dead: it receives nothing.
    if (dev.poeUnpowered) {
      this._emit({
        type: 'poe-deny', dev: dev.id, iface: inIface, vlan: vid,
        reason: 'device is PoE-powered but the PSE budget is exhausted'
      });
      return;
    }
    // Multicast (including the 33:33:xx IPv6 range) must be received and
    // flooded exactly like broadcast, or neighbour discovery never arrives.
    const mcast = net.isMulticastMac(f.dstMac);
    const flood = bcast || mcast;
    // A frame addressed to a group's virtual MAC is addressed to this device when this device is
    // the master of that group. Without this the master answers ARP for the VIP and then drops
    // every packet sent to it - the host resolves the gateway and still cannot reach it.
    let mine = dev.interfaceWithMac(f.dstMac);
    if (!mine && Array.isArray(dev.vrrpClaims) && inIface) {
      const claim = dev.vrrpClaims.filter(function (c) { return c.mac === f.dstMac; })[0];
      if (claim) mine = dev.interfaces.get(claim.iface) || null;
    }

    // LLDP is sent to the nearest-bridge multicast group, which a bridge must NOT
    // forward: the frame carries one hop and dies. Flooding it would invent
    // neighbours two switches away, so terminate it here and record what announced
    // itself. This is the protocol that answers "what is plugged into this port" on
    // real hardware.
    if (lldp.isLldp(f)) {
      if (dev.lldp && inIface) {
        const nb = lldp.neighbourFrom(f, inIface);
        // When it was heard, so the record can be dropped once the TTL it advertised lapses: a neighbour that
        // stops announcing is not a neighbour for ever (`Device.lldpRows()`). A run asked at Infinity has no
        // clock, and writes nothing - the same reading `learnArp()` takes of its own instant.
        const heardAt = this._nowMs();
        if (dev.lldpSeenAt) {
          if (Number.isFinite(heardAt)) dev.lldpSeenAt.set(inIface, heardAt);
          else dev.lldpSeenAt.delete(inIface);
        }
        dev.lldp.set(inIface, nb);
        this._emit({
          type: 'lldp', dev: dev.id, iface: inIface,
          neighbour: nb.systemName, neighbourPort: nb.portId
        });
      }
      return;
    }

    // 4. Bridge / switch: forward at L2. An L3-capable switch also terminates
    //    frames addressed to itself: unicast to one of its MACs (routing and
    //    management) and ARP/ND for its own interface addresses. The last part
    //    used to be missed: an ARP request is a broadcast, so `mine` is always
    //    null and the frame was flooded without ever being offered to the L3
    //    path. The result was that no multilayer switch in the catalogue could
    //    answer for its own IP - it routed traffic for everyone else but its own
    //    management address was dead.
    // 3b. Passive optical splitter: replicate to every other leg, unchanged.
    //     Downstream the OLT's frame reaches every ONT on the branch (which is
    //     why GPON downstream is encrypted); upstream one ONT's frame reaches the
    //     OLT and every sibling, which is why a PON needs time slots. No learning,
    //     no filtering, no VLAN rewrite - a coupler cannot do any of those.
    // 3a. Passive tap: the link keeps working and the monitor gets a copy.
    //
    // These were catalogued as category 'firewall' with no capabilities, which made
    // the engine treat them as a device that drops everything: a tap inserted into a
    // live link silently cut it. That is the one thing a tap must not do. Network
    // ports pass frames through unchanged; monitor ports receive a duplicate, and a
    // frame arriving on a monitor port is discarded, because a tap is not a hub.
    if (dev.isTap() && dev.isPassiveTap()) {
      // inIface arrives as a port object from some callers and as a plain name from
      // others. Testing `port.name` on a string silently read undefined, matched no
      // monitor prefix, and forwarded a frame that came in on a monitor port - so the
      // tap behaved as a hub for exactly the broadcasts (ARP) that matter most.
      const nameOf = function (p) {
        return typeof p === 'string' ? p : String((p && p.name) || '');
      };
      const isMonitor = function (p) { return /^mon(itor)?/i.test(nameOf(p)); };
      const arrivedOn = nameOf(inIface);
      if (isMonitor(arrivedOn)) {
        this._emit({ type: 'tap-inject-refused', dev: dev.id, iface: arrivedOn, vlan: vid,
          reason: 'a frame heard on a monitor port is a copy, and injecting it back would put a copy of the copy on the wire' });
        return;
      }
      let passed = 0, copied = 0;
      for (const port of dev.activeInterfaces()) {
        if (port.name === arrivedOn) continue;
        if (inIface.peer && port.peer === inIface.peer) continue;
        if (isMonitor(port)) { this._emitFrame(dev, port, Object.assign({}, f), vid); copied++; continue; }
        this._emitFrame(dev, port, Object.assign({}, f), vid);
        passed++;
      }
      this._emit({ type: 'tap', dev: dev.id, iface: arrivedOn, through: passed, monitors: copied, vlan: vid });
      return;
    }

    if (dev.isSplitter()) {
      let legs = 0;
      for (const port of dev.activeInterfaces()) {
        if (port.name === inIface.name) continue;
        if (inIface.peer && port.peer === inIface.peer) continue;
        legs++;
        this._emitFrame(dev, port, Object.assign({}, f), vid);
      }
      this._emit({ type: 'split', dev: dev.id, iface: inIface.name, legs: legs, vlan: vid });
      return;
    }

    if (dev.isL2()) {
      const l3 = dev.hasCap('l3-forward');
      const isArp = f.etherType === net.ETH_ARP;
      const isNd = f.etherType === net.ETH_ND;
      // Owning an address is a HOST function, not a routing one. Plenty of
      // hardware bridges user traffic and still has a management stack on the
      // same chip - an ONT, an AP in bridge mode, an unmanaged switch with a
      // management IP. Requiring l3-forward for them meant such a device could
      // never answer ARP for the address printed on its own label, so the whole
      // PON branch was unreachable even though every cable was right.
      const canTerminate = l3 || dev.isHost();
      const forOurIp = !!(f.ip && dev.ownsIpOn(inIface, f.ip.dst));
      if (canTerminate && mine && !flood) {
        if (this._tryProcessL3(dev, f, inIface)) return;
      } else if (canTerminate && (isArp || isNd || forOurIp)) {
        // Offer it locally first - _handleArp only replies when the target
        // address is actually ours - then flood it like any switch would.
        this._tryProcessL3(dev, f, inIface);
      }
      this._forwardL2(dev, f, inIface, flood, vid);
      return;
    }

    // 5. Host / router / firewall: only act on frames addressed to us or group-addressed.
    if (!mine && !flood) {
      this._emit({ type: 'drop', reason: 'not addressed to this device', dev: dev.id, iface: inIface });
      return;
    }

    this._tryProcessL3(dev, f, inIface);
  }

  _tryProcessL3(dev, frame, inIface) {
    if (frame.etherType === net.ETH_ARP) { this._handleArp(dev, frame, inIface); return true; }
    if (frame.etherType === net.ETH_ND) { this._handleNd(dev, frame, inIface); return true; }
    if (frame.etherType === net.ETH_IPV6) {
      if (dev.interfaceWithIp6(frame.ip.dst)) { this._handleLocalIp6(dev, frame, inIface); return true; }
      if (dev.isL3()) { this._forwardL3v6(dev, frame, inIface); return true; }
      this._emit({ type: 'drop', reason: 'IPv6 packet not for us and not routable', dev: dev.id, iface: inIface });
      return true;
    }
    if (frame.etherType === net.ETH_IPV4) {
      // The "in" half of NAT: a packet addressed to a global address is rewritten
      // to the inside local before anyone asks whether the address is ours, which
      // is the order a real NAT box works in -- otherwise the router would
      // swallow its own translation.
      this._natInbound(dev, frame, inIface);
      if (dev.ownsIpOn(inIface, frame.ip.dst)) { this._handleLocalIp(dev, frame, inIface); return true; }
      if (dev.isL3()) { this._forwardL3(dev, frame, inIface); return true; }
      this._emit({ type: 'drop', reason: 'packet not for us and not routable', dev: dev.id, iface: inIface });
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------
  // L2 forwarding (VLAN-scoped, STP-aware, LAG-aware)
  // ---------------------------------------------------------------------

  _forwardL2(dev, frame, inIface, bcast, vid) {
    const candidates = [];

    if (bcast) {
      for (const iface of dev.activeInterfaces()) {
        if (iface.parent) continue;               // subinterfaces are not bridged ports
        if (iface.name === inIface) continue;
        // A flood goes to ports that are up, not to every port nobody shut. An uncabled port, a port whose
        // cable is down and a port whose far end is shut are not candidates: a real switch does not send a
        // broadcast into a dead port, and doing so invented a discard on every such port for every flood -
        // `show interfaces` on a lab with spare ports reported drops with reasons no operator could act on,
        // on ports that were never part of the path (#1273).
        //
        // A member of a port-channel is left to the bundle: whether a member can carry is the LAG rule's
        // decision, made in one place (`engine/lag.js`), and the timeline records what it skipped there.
        const inBundle = dev.lagFor ? dev.lagFor(iface.name) : null;
        if (!inBundle && dev.ifaceStatus(iface, this.topo).status !== 'up') continue;
        candidates.push(iface.name);
      }
    } else {
      // The lookup is at the same instant: an entry the table only remembers is not a port a frame can go to.
      const out = dev.macLookup(vid, frame.dstMac, this._nowMs());
      if (out && out !== inIface) {
        candidates.push(out);
      } else if (out === inIface) {
        this._emit({ type: 'drop', reason: 'loop: egress equals ingress', dev: dev.id, iface: inIface });
        return;
      } else {
        // unknown unicast -> flood within the VLAN
        for (const iface of dev.activeInterfaces()) {
          if (iface.parent) continue;             // subinterfaces are not bridged ports
          if (iface.name !== inIface) candidates.push(iface.name);
        }
      }
    }

    // A frame that arrived on a LAG member never leaves by the same LAG: the
    // whole group is one logical port, so hairpinning it would create a loop.
    const inLag = (dev.lagFor && inIface) ? dev.lagFor(inIface) : null;
    const inLagId = inLag ? inLag.id : null;

    // Filter: blocked ports, ports outside this VLAN, and the ingress LAG.
    //
    // Every refusal is kept with its port, because when nothing is left the frame's fate has to be explained and
    // the three refusals are three different answers. It used to be explained as "no egress ports in VLAN <vid>"
    // whatever had refused, so a frame that died because the only other port was blocked by the spanning tree was
    // reported as a VLAN problem - on a box where `show spanning-tree` already printed the port as `Altn BLK`
    // (`blocking (traffic dropped)` in the detail view), and where the port was in the VLAN all along. The words
    // a counter prints are what an operator acts on, so they have to name the door that was actually shut.
    const usable = [];
    const refused = [];
    for (const name of candidates) {
      const why = this._egressRefusal(dev, name, vid, inLagId);
      if (why) {
        if (why === 'stp') {
          this._emit({ type: 'stp-block', dev: dev.id, iface: name, vlan: vid, reason: 'STP blocking' });
        }
        refused.push({ iface: name, why: why });
        continue;
      }
      usable.push(name);
    }

    // Collapse LAG members: one frame leaves one member of each group.
    const byLag = {};
    const egresses = [];
    for (const name of usable) {
      const lag = dev.lagFor ? dev.lagFor(name) : null;
      // A member whose two ends never negotiated is not in the bundle - and, on the hardware, is not lost
      // either: the port falls back to being an ordinary link ("Incompatible ports are put into an independent
      // state and continue to carry data traffic as would any other single link" - Cisco, Configuring
      // EtherChannels). Treating it as a normal egress port is exactly that, and it is why the spanning tree
      // then sees two parallel links instead of one bundle. Before this a passive/passive pair with two cables
      // hashed traffic across "Po1(SU)" - a bundle no box would have built (#fidelity: LACP passive/passive).
      if (!lag || lagLib.memberSuspension(dev, name, this.topo)) { egresses.push(name); continue; }
      if (!byLag[lag.id]) byLag[lag.id] = [];
      byLag[lag.id].push(name);
    }
    for (const id of Object.keys(byLag)) {
      const cfg = (dev.config.lags && dev.config.lags[id]) || {};
      // The bundle is one logical port, so which member the frame arrived by - or which one the MAC table
      // happens to name - does not decide which member carries it next. The pool is every member of the
      // bundle that may leave in this VLAN, not just the members this particular frame happened to nominate.
      //
      // It used to be the nominated members only, which is invisible while the frames are floods (a flood
      // nominates every member) and wrong the moment the table names a single one: a switch that had learned
      // a MAC on member Fa0/3 kept sending to Fa0/3 after that cable was pulled, while member Fa0/2 sat idle,
      // because the pool was the one dead port and the hash had nothing else to choose from (#1515).
      const pool = ((cfg.members && cfg.members.length ? cfg.members.slice() : byLag[id].slice())
        .filter((name) => this._egressRefusal(dev, name, vid, inLagId) === null))
        .sort();
      const members = pool.length ? pool : byLag[id].slice().sort();
      // A member whose cable is out, whose link is down, or whose far port is shut cannot carry a frame, so
      // it is not a candidate: the hash is taken over the members that can. Before this the hash landed on
      // the dead member for a share of the traffic and dropped it while a healthy member sat idle (#1263).
      const canCarry = (function (self) {
        return function (name) {
          const iface = dev.interfaces.get(name);
          if (!iface) return false;
          return dev.ifaceStatus(iface, self.topo).status === 'up';
        };
      })(this);
      const live = lagLib.eligibleMembers(members, canCarry);
      // With no member able to carry, one is still attempted so the frame is dropped with a reason a counter
      // can print, rather than disappearing into a bundle that looks healthy (#1258).
      const picked = lagLib.selectMember(members, frame, cfg.hashPolicy || 'l2', { canCarry }) ||
        live[0] || members[0];
      egresses.push(picked);
      if (members.length > 1 || live.length !== members.length) {
        this._emit({
          type: 'lag', dev: dev.id, lag: id, members: members, live: live, picked: picked, vlan: vid,
          // Capacity, not cable count: a bundle with ten members and eight active links is running at the
          // eight the hardware can carry, so it is not "degraded" - the other two are hot-standby (the same
          // eight the selection rule in engine/lag.js caps at).
          degraded: live.length < Math.min(members.length, lagLib.MAX_ACTIVE_LINKS),
          // No member can carry: the frame is still attempted on one, so it is dropped with the reason
          // rather than disappearing into a bundle that looks healthy.
          noLiveMember: live.length === 0
        });
      }
    }

    if (!egresses.length) {
      this._emit({
        type: 'drop',
        reason: this._noEgressReason(vid, refused, this._switchportMismatch(dev, frame, inIface)),
        dev: dev.id, iface: inIface, vlan: vid
      });
      return;
    }

    // "Did the switch know where to send it?" is the same question the forwarding decision asked, at the same
    // instant, so it is answered by the same lookup rather than by a second reading of the table (#1395).
    const known = bcast ? null : dev.macLookup(vid, frame.dstMac, this._nowMs());
    for (const e of egresses) {
      this._emit({
        type: 'switch', dev: dev.id, iface: e, vlan: vid,
        action: bcast ? 'flood' : (known ? 'forward' : 'flood')
      });
      const iface = dev.interfaces.get(e);
      this._emitFrame(dev, iface, frame, vid);
    }
  }

  // Why a frame left this device by no port, in one sentence, built from the refusals that were recorded.
  //
  // A port the spanning tree blocks is not a port outside the VLAN, and the two answers send an operator to
  // different places: the VLAN one has them re-checking membership that was never wrong, while the tree one points
  // at the port `show spanning-tree` already prints as `Altn BLK` (detail view: `blocking (traffic dropped)`).
  // So the tree is named first,
  // ahead of a VLAN refusal, because a refusal by the tree holds however the ports are configured.
  // Why this port may not carry a frame out in this VLAN, or null if it may.
  //
  // One predicate, read twice: once over the ports the forwarding decision nominated, and once over every
  // member of a bundle whose members are one logical port (#1515). Two copies would be two chances to drift,
  // and the copy that drifted would be the one deciding whether a LAG member can carry.
  _egressRefusal(dev, name, vid, inLagId) {
    if (this._isBlocked(dev, name)) return 'stp';
    const iface = dev.interfaces.get(name);
    if (!iface) return 'missing';
    const lag = dev.lagFor ? dev.lagFor(name) : null;
    if (inLagId && lag && lag.id === inLagId) return 'bundle';
    // not a member of this VLAN
    if (vlanLib.classifyEgress(iface.vlan, vid).action === 'drop') return 'vlan';
    return null;
  }

  _noEgressReason(vid, refused, mismatch) {
    const list = refused || [];
    const portsFor = function (why) {
      return list.filter(function (r) { return r.why === why; }).map(function (r) { return r.iface; });
    };
    const stp = portsFor('stp');
    if (stp.length) {
      const named = stp.slice(0, 3).join(', ') + (stp.length > 3 ? ' and ' + (stp.length - 3) + ' more' : '');
      return 'no egress ports: spanning tree blocks ' + named;
    }
    if (portsFor('bundle').length && !portsFor('vlan').length) {
      // The one other port is a member of the port-channel the frame arrived on, so leaving by it would be a
      // hairpin. That is not a VLAN fact either.
      return 'no egress ports: the only other port is a member of the ingress port-channel';
    }
    // The two ends of this cable file frames differently, which is why this VLAN has no members here (#1445). Named
    // ahead of the plain VLAN sentence, because "no egress ports in VLAN 10" is true and useless: it sends an operator
    // to look for VLAN 10 members on a box whose real problem is on the other end of one cable. It keeps the
    // "no egress ports" prefix so the ranking in `_lastDiscard()` does not move - this is still a frame that died on
    // the box it had reached.
    if (mismatch) return mismatch;
    return 'no egress ports in VLAN ' + vid;
  }

  // The cable's other end files frames differently, and this frame died of it (#1445), or null.
  //
  // An untagged frame arriving on a trunk is filed under *this* end's native VLAN. If the far end's native VLAN is a
  // different number, the sender filed the same frame under a VLAN this box does not use, so it lands in a VLAN with
  // no members and is dropped. `vlanLib.mismatchReason()` is the same rule the cable inspector warns with, so the
  // counter and the cable cannot describe one misconfiguration two ways.
  _switchportMismatch(dev, frame, inIfaceName) {
    if (!inIfaceName || !frame || frame.wireTagged) return null;
    const port = dev.interfaces.get(inIfaceName);
    if (!port || !port.vlan || port.vlan.mode !== 'trunk') return null;
    const peer = port.peer;
    if (!peer) return null;
    const peerDev = this.topo.getDevice(peer.deviceId);
    const peerPort = peerDev && peerDev.interfaces ? peerDev.interfaces.get(peer.iface) : null;
    if (!peerPort || !peerPort.vlan) return null;
    const why = vlanLib.mismatchReason(port.vlan, peerPort.vlan);
    if (!why) return null;
    const mine = vlanLib.normalizePortConfig(port.vlan);
    const theirs = vlanLib.normalizePortConfig(peerPort.vlan);
    // Said from the box that dropped it, and given its own opening so a failed ping can rank it above the
    // "no ARP reply" inference: this is a recorded cause with one specific fix, while a missing reply is a
    // conclusion drawn from it.
    return 'switchport mismatch: ' + why + ' - the untagged frame was filed under VLAN ' + mine.nativeVlan +
      ' here, but ' + (peerDev.name || peerDev.id) + ' ' + peer.iface + ' sent it as VLAN ' + theirs.nativeVlan +
      ', so it landed in a VLAN nothing on this box carries';

  }

  _forwardL3(dev, frame, inIface) {
    // NAT happens before the routing decision on the way in and after it on the
    // way out; this is the "out" half. A translated packet keeps its identity
    // (the flow tag) but gets a new source address.
    //
    // The "out" half now runs *after* the route lookup, because which port the packet leaves by is half of the
    // question: a translation belongs on the boundary between an inside port and an outside one, and before the
    // roles existed there was no boundary to be on (#1391). Source rewriting does not disturb the lookup - it
    // reads the destination - so moving it here changes nothing else.
    frame.ip.ttl -= 1;
    if (frame.ip.ttl <= 0) {
      // A router that discards a packet for TTL exhaustion must say so: that reply is the
      // entire mechanism a traceroute works on. Dropping it silently made every hop but the
      // last look like a black hole.
      this._emit({ type: 'drop', reason: 'TTL expired', dev: dev.id });
      this._icmpErrorTo(dev, inIface, frame, net.ICMP_TIME_EXCEEDED, 0);
      return;
    }
    const route = dev.routeTo(frame.ip.dst);
    if (!route) {
      this._emit({ type: 'drop', reason: 'no route to ' + frame.ip.dst, dev: dev.id });
      this._icmpErrorTo(dev, inIface, frame, net.ICMP_DEST_UNREACH, 0);
      return;
    }
    const egress = route.iface ? dev.interfaces.get(route.iface) : dev.egressFor(route.via);
    if (!egress) {
      // Two different failures, and the difference is where the reader has to go: a next hop no interface is on
      // the subnet of is a routing problem (the route cannot be used at all, which `show ip route` now says on
      // the same row), while a port that holds the subnet but cannot carry is a port problem. One sentence for
      // both sent an operator looking for a port that was never the issue (#1439).
      const holder = route.iface ? null : dev.egressCandidateFor(route.via);
      this._emit({
        type: 'drop', dev: dev.id,
        reason: holder
          ? 'next hop ' + route.via + ' would leave by ' + holder.name + ', which cannot carry (route to ' + frame.ip.dst + ')'
          : 'no interface on the subnet of next hop ' + route.via + ' (route to ' + frame.ip.dst + ')'
      });
      return;
    }
    if (!egress.enabled || !egress.ip) {
      this._emit({ type: 'drop', reason: 'no usable egress interface', dev: dev.id });
      return;
    }
    if (this._natOutbound(dev, frame, inIface, egress) === 'drop') return;
    const nextHopIp = route.via;
    this._emit({ type: 'route', dev: dev.id, dst: frame.ip.dst, via: nextHopIp, iface: egress.name, ttl: frame.ip.ttl });
    // Plain routing: preserve the original source IP, decrement TTL, rewrite
    // only the L2 header. The frame leaves in the egress port's native VLAN.
    const newIp = { src: frame.ip.src, dst: frame.ip.dst, ttl: frame.ip.ttl, proto: frame.ip.proto, id: frame.ip.id };
    this._sendL3(dev, egress, nextHopIp, newIp, frame.icmp, portPvid(egress),
      { l4: frame.l4 || null, flow: frame.flow || null });
  }

  // Learn a neighbour, and notice when a second box answers for an address we already hold.
  //
  // The ARP table is keyed by address, so without this the second reply silently replaced the first and every
  // packet after it went to whichever box answered last - the same ping passing and failing with nothing
  // changed (#1473). Same port means the same segment, which is what makes it a clash rather than two subnets
  // that happen to reuse an address.
  _learnArp(dev, ip, mac, inIface, vid) {
    if (typeof dev.noteArpConflict === 'function' && ip && mac) {
      const rec = dev.noteArpConflict(ip, mac, inIface);
      if (rec) {
        this._emit({ type: 'arp-conflict', dev: dev.id, iface: inIface, ip: ip, macs: rec.macs.slice(), vlan: vid });
      }
    }
    dev.learnArp(ip, mac, inIface, this._nowMs());
  }

  // Send an ICMP error back to the source of a packet we could not forward.
  //   type 3  destination unreachable (code 0: no route)
  //   type 11 time exceeded (code 0: TTL reached zero in transit)
  // An ICMP error is never sent about an ICMP error - that is how a routing loop turns into
  // a packet storm - and never to a broadcast or multicast source.
  _icmpErrorTo(dev, inIface, frame, type, code) {
    if (!frame || !frame.ip) return false;
    const srcIp = frame.ip.src;
    if (!srcIp) return false;
    if (net.isBroadcastMac(frame.srcMac)) return false;
    if (frame.icmp && (frame.icmp.type === net.ICMP_DEST_UNREACH ||
        frame.icmp.type === net.ICMP_TIME_EXCEEDED)) return false;

    const ingress = dev.resolveIface(inIface) || dev.interfaces.get(inIface);
    if (!ingress || !ingress.ip || ingress.enabled === false) return false;

    const out = dev.routeTo(srcIp);
    if (!out) return false;
    const egress = out.iface ? dev.interfaces.get(out.iface) : dev.egressFor(out.via);
    if (!egress || !egress.ip || egress.enabled === false) return false;

    const ip = { src: ingress.ip, dst: srcIp, ttl: 64, proto: 1, id: this._icmpId++ };
    const icmp = { type: type, code: code, id: ip.id, seq: (frame.icmp && frame.icmp.seq) || 0 };
    this._emit({
      type: 'icmp-error', dev: dev.id, iface: egress.name, to: srcIp, from: ingress.ip,
      errorType: type, code: code,
      reason: type === net.ICMP_TIME_EXCEEDED ? 'time-exceeded' : 'destination-unreachable',
      aboutDst: frame.ip.dst, aboutSeq: icmp.seq
    });
    this._sendL3(dev, egress, out.via, ip, icmp, portPvid(egress), {});
    return true;
  }

  _handleArp(dev, frame, inIface) {
    const arp = frame.arp;
    const vid = frame.vid || 1;
    if (arp.op === 'request') {
      const inIf = dev.resolveIface(inIface);
      // RFC 826: a station updates its table from any ARP it receives, not only from replies.
      // This is what makes a gratuitous ARP work - it is a request, and the whole point is that
      // the hosts who did not ask for it still believe it.
      if (arp.senderIp && arp.senderMac) this._learnArp(dev, arp.senderIp, arp.senderMac, inIface, vid);
      const owner = dev.ownsIpOn(inIf, arp.targetIp);
      if (owner) {
        // Reply out of the port that asked: inside a bridge group every port reaches
        // the same address, and answering on the wrong socket is how a LAN address
        // becomes unreachable from half the switch.
        // Inside a bridge group the group is one switch, so the reply leaves by the
        // port that asked. Otherwise the reply must leave by the interface that owns
        // the address: a router subinterface carries the VLAN tag, and sending the
        // reply out the raw trunk port would strip it.
        const sameGroup = owner.bridgeGroup && inIf && inIf.bridgeGroup === owner.bridgeGroup;
        const replyIface = sameGroup ? inIf : owner;
        if (arp.senderIp) this._learnArp(dev, arp.senderIp, arp.senderMac, inIface, vid);
        // A virtual address is answered with the group's virtual MAC, not the box's own: that is
        // what lets a host keep its cache entry when mastership moves to the other router.
        // The address being defended is the one that was asked for. owner.ip is the interface's own
        // address, which for a virtual gateway is *not* the VIP - answering with it told the host
        // that 10.0.0.254 was at the router's own MAC under the router's own address, so the host
        // cached nothing usable for the gateway and every packet it sent died at that step.
        const claimed = (typeof dev.vrrpClaimFor === 'function') ? dev.vrrpClaimFor(arp.targetIp, replyIface.name) : null;
        const answerIp = claimed ? arp.targetIp : owner.ip;
        const replyMac = (typeof dev.macForIp === 'function' ? dev.macForIp(answerIp, replyIface.name) : null) || replyIface.mac;
        this._emit({ type: 'arp-reply', dev: dev.id, iface: replyIface.name, targetIp: arp.targetIp, mac: replyMac, vlan: vid });
        this._sendFromOwnIp(dev, replyIface, arpReply(frame, replyMac, answerIp), vid);
      }
      // else: ignore (not for us)
    } else if (arp.op === 'reply') {
      this._learnArp(dev, arp.senderIp, arp.senderMac, inIface, vid);
      this._emit({ type: 'arp-cache', dev: dev.id, ip: arp.senderIp, mac: arp.senderMac, vlan: vid });
      this._flushPending(dev, arp.senderIp, arp.senderMac, vid);
    }
  }

  _handleLocalIp(dev, frame, inIface) {
    // A transport packet addressed to one of our addresses is the business of the
    // transport layer, not of ICMP. Same entry point, different protocol.
    if (flowLib.isFlowPacket(frame)) { this._handleTransport(dev, frame, inIface); return; }
    const icmp = frame.icmp;
    if (!icmp) return;
    const vid = frame.vid || 1;
    if (icmp.type === net.ICMP_ECHO_REQUEST) {
      const inIf4 = dev.resolveIface(inIface);
      const owner = dev.ownsIpOn(inIf4, frame.ip.dst);
      if (!owner) {
        this._emit({ type: 'drop', reason: 'echo for unknown local IP', dev: dev.id });
        return;
      }
      // The reply leaves by the port the request arrived on: that is the way back to the
      // sender, and for a router it is the only way a request addressed to a far-side
      // address is ever answered. Replying out the interface that owns the address sent it
      // into a port with no cable at all, which is what "the router holds it but nothing
      // comes back" looked like from the host.
      // A tagged subinterface is the exception: the frame arrives tagged on the parent port
      // and the reply has to leave the same way, so the subinterface sends it.
      const ownerIsTaggedChild = owner.parent && inIf4 && owner.parent === inIf4.name;
      const replyIface = ownerIsTaggedChild ? owner : inIf4;
      this._emit({ type: 'icmp-echo', dev: dev.id, iface: replyIface.name, from: frame.ip.src, seq: icmp.seq, vlan: vid });
      const replyIp = { src: frame.ip.dst, dst: frame.ip.src, ttl: 64, proto: 1, id: icmp.id };
      const replyIcmp = { type: net.ICMP_ECHO_REPLY, code: 0, id: icmp.id, seq: icmp.seq };
      this._emit({ type: 'icmp-reply', dev: dev.id, iface: replyIface.name, to: frame.ip.src, seq: icmp.seq, vlan: vid });
      // An echo to the VIP is answered from the VIP and with the group's virtual MAC, so the reply
      // looks identical whichever router in the group happens to be master.
      const echoMac = (typeof dev.macForIp === 'function' ? dev.macForIp(frame.ip.dst, replyIface.name) : null) || replyIface.mac;
      this._sendFromOwnIp(dev, replyIface, ethFrame(frame.srcMac, echoMac, net.ETH_IPV4, replyIp, replyIcmp, null), vid);
    } else if (icmp.type === net.ICMP_ECHO_REPLY) {
      this.icmpReplies.push({ dst: dev.id, id: icmp.id, seq: icmp.seq, step: this.step });
      this._emit({ type: 'icmp-received', dev: dev.id, from: frame.ip.src, seq: icmp.seq, vlan: vid });
    } else if (icmp.type === net.ICMP_TIME_EXCEEDED || icmp.type === net.ICMP_DEST_UNREACH) {
      // An error coming back is information, not a dropped packet: it names the hop.
      this.icmpErrors.push({
        dst: dev.id, from: frame.ip.src, step: this.step,
        errorType: icmp.type, code: icmp.code, seq: icmp.seq
      });
      this._emit({
        type: icmp.type === net.ICMP_TIME_EXCEEDED ? 'icmp-time-exceeded' : 'icmp-unreachable',
        dev: dev.id, from: frame.ip.src, code: icmp.code, seq: icmp.seq, vlan: vid
      });
    }
  }

  // ---------------------------------------------------------------------
  // Transport flows (engine/flow.js)
  // ---------------------------------------------------------------------
  //
  // A ping proves a path carries one packet. A flow asks whether the path can
  // carry a conversation: three packets before a byte moves, every segment
  // acknowledged, two packets to let go. Nothing here invents a shortcut around
  // the forwarding path -- a SYN is built as an ordinary IPv4 frame and handed to
  // the same _sendL3 / _emitFrame / _deliver / _processFrame chain an echo uses,
  // so it can be ACL-denied at a router, NAT-translated at the edge, or silenced
  // by a PSE that never powered the box.
  //
  // Deliberately NOT modelled, because pretending otherwise would be the lie:
  //   * congestion window / slow start -- segments go out back to back
  //   * RTO and retransmission -- a dropped segment stalls the flow (visible as
  //     bytesDelivered < bytes plus a `stalled` field) instead of being retried
  //   * SACK, window scaling, TIME_WAIT, path-MTU black holes
  //   * IP fragmentation -- the MSS is derived from the path MTU, so no segment
  //     needs to fragment; a path too narrow just yields a smaller MSS
  //   * UDP has no acknowledgement at all in reality; a datagram flow is reported
  //     as opened only when the datagram actually arrived, because a flow nobody
  //     received is not a flow

  // Resolve an API device reference: an id first, then a hostname.
  _deviceRef(ref) {
    if (ref === undefined || ref === null || ref === '') return null;
    const byId = this.topo.getDevice(String(ref));
    if (byId) return byId;
    for (const d of this.topo.devices.values()) {
      if (d.name === ref || d.hostname === ref) return d;
    }
    return null;
  }

  // The device that currently holds an address, or null. Used to follow a path
  // hop by hop (path MTU) and to name the far end of a flow.
  ownerOfIp(ip) {
    if (!ip) return null;
    for (const d of this.topo.devices.values()) {
      if (d.interfaceWithIp(ip)) return d;
    }
    return null;
  }

  // Which of the destination's addresses to send to. Prefer one the source can
  // actually reach: a server with an interface on an unroutable subnet and one on
  // the lab subnet should be reached on the lab subnet.
  _pickDestIp(src, dst) {
    const ips = [];
    for (const i of dst.activeInterfaces()) if (i.ip) ips.push(i.ip);
    if (!ips.length) return null;
    for (const ip of ips) { if (src.routeTo(ip)) return ip; }
    return ips[0];
  }

  // Path MTU: the smallest MTU along the hops an IP packet would walk. This is
  // the honest version of "assume 1500" -- it is 1500 unless a link says
  // otherwise, and a link that says otherwise is the whole reason MSS exists.
  pathMtu(src, dstIp) {
    if (!src || !dstIp) return flowLib.DEFAULT_MTU;
    const destination = this.ownerOfIp(dstIp);
    let dev = src;
    let nextHop = dstIp;
    let mtu = flowLib.DEFAULT_MTU;
    let hops = 0;
    const seen = new Set();
    while (dev && hops++ < 32) {
      if (seen.has(dev.id)) break;
      seen.add(dev.id);
      const route = dev.routeTo(nextHop);
      if (!route) break;
      const egress = route.iface ? dev.interfaces.get(route.iface) : dev.egressFor(route.via);
      if (egress && egress.mtu) mtu = Math.min(mtu, egress.mtu);
      if (route.via === dstIp) break;              // the last hop
      const next = this.ownerOfIp(route.via);
      if (!next || next === destination || next.id === dev.id) break;
      dev = next;
    }
    return mtu;
  }

  // A refusal is a real answer, not a throw: the caller gets the same reason
  // string a ping would have logged, plus a stable code the API can switch on.
  _refuse(code, reason, info) {
    const i = info || {};
    if (i.src) flowLib.counterFor(this.flowState, i.src.id).flowsRefused += 1;
    this._emit({
      type: 'flow-refused', dev: i.src ? i.src.id : null, proto: i.proto || null,
      src: i.srcIp || null, dst: i.dstIp || null,
      srcPort: i.srcPort || null, dstPort: i.dstPort || null,
      code: code, reason: reason
    });
    return {
      ok: false, code: code, reason: reason, flow: null,
      events: this.events, step: this.step
    };
  }

  // Attribute a failed open to what the timeline actually shows. The point of
  // reusing the forwarding path is that the answer is not guessed here: if the
  // SYN was denied there is an acl-deny event, if the box had no power there is a
  // poe-deny event, and if nobody answered there is silence and this says so.
  _flowFailure(rec, from) {
    const evs = this.events.slice(from || 0);
    if (rec && rec.resetBy) {
      return { code: 'E_REFUSED', reason: rec.reason || ('connection refused by ' + rec.resetBy) };
    }
    const deny = evs.filter(function (e) { return e.type === 'acl-deny'; })[0];
    if (deny) {
      return {
        code: 'E_ACL_DENY',
        reason: 'denied by access list ' + deny.acl + ' ' + deny.dir + ' ' + deny.iface + ' on ' + deny.dev
      };
    }
    // A router in the middle with no route for the destination is the same
    // answer ping gives: "no route to X", not "unreachable".
    const noRoute = evs.filter(function (e) {
      return e.type === 'drop' && /^no route to /.test(String(e.reason || ''));
    })[0];
    // Same sentence ping gives, and the same honesty about who said it: the box that had no route is named when it is
    // not the box the reader is standing at (#1451).
    if (noRoute) {
      return { code: 'E_NO_ROUTE', reason: this._sayWhoDropped(noRoute.reason, noRoute, rec && rec.srcDevice) };
    }
    const poe = evs.filter(function (e) { return e.type === 'poe-deny'; })[0];
    if (poe) return { code: 'E_POE', reason: poe.reason || 'no PoE power available' };
    const vlan = evs.filter(function (e) { return e.type === 'vlan-drop'; })[0];
    if (vlan) return { code: 'E_VLAN', reason: vlan.reason || 'VLAN not allowed' };
    const stp = evs.filter(function (e) { return e.type === 'stp-block'; })[0];
    if (stp) return { code: 'E_STP', reason: stp.reason || 'port is blocked by spanning tree' };
    const nat = evs.filter(function (e) { return e.type === 'nat-drop'; })[0];
    if (nat) return { code: nat.code || 'E_NAT', reason: nat.reason || 'NAT could not translate the flow' };
    return { code: 'E_UNREACHABLE', reason: 'no response from ' + rec.dstIp + ':' + rec.dstPort };
  }

  // The devices a flow's own packets crossed, in the order the timeline shows them (#1427).
  //
  // A flow is a promise that two endpoints can exchange packets, and the promise is only good while the path
  // underneath it exists. Nothing recorded that path, so when a device or a cable in the middle was deleted the lab
  // still listed the conversation as `established` - a state no packet could produce. These are the hops the
  // handshake actually took, read out of the same events the timeline shows a person, not a second guess at routing.
  _flowHops(from, srcId, dstId) {
    // The trail runs out and back - a reply crosses the same switches in reverse - so it is collapsed to the first
    // time each device appears, which is the path. The endpoints are then guaranteed to be on it: a device that only
    // answered an ARP and never forwarded is still part of the promise the flow makes.
    const hops = [];
    for (let i = from || 0; i < this.events.length; i++) {
      const e = this.events[i];
      if (!e || !e.dev) continue;
      if (e.type !== 'forward' && e.type !== 'switch' && e.type !== 'arp-request' &&
          e.type !== 'arp-reply' && e.type !== 'flow-open') continue;
      if (!this.topo.getDevice(e.dev)) continue;
      if (hops.indexOf(e.dev) === -1) hops.push(e.dev);
    }
    if (srcId && hops[0] !== srcId) hops.unshift(srcId);
    if (dstId && hops[hops.length - 1] !== dstId) hops.push(dstId);
    return hops;
  }

  // Open a transport flow. Returns { ok, flow, events, step, code?, reason? }.
  //
  // The handshake is not computed by a formula: the SYN, the SYN-ACK and the final
  // ACK each go on the wire and are read back out of the same queue a ping uses.
  // If the SYN-ACK never arrives, the flow never opens.
  openFlow(opts) {
    const o = opts || {};
    const proto = String(o.proto || 'tcp').toLowerCase();
    const src = this._deviceRef(o.srcDevice !== undefined ? o.srcDevice : o.src);
    const dst = this._deviceRef(o.dstDevice !== undefined ? o.dstDevice : o.dst);
    const dstIp = o.dstIp || (dst && src ? this._pickDestIp(src, dst) : null);
    const wantSrcPort = Number.isInteger(Number(o.srcPort)) ? Number(o.srcPort) : null;
    const wantDstPort = Number.isInteger(Number(o.dstPort)) ? Number(o.dstPort) : null;
    const info = {
      proto: proto, src: src, dst: dst, srcIp: null,
      dstIp: dstIp || null, srcPort: wantSrcPort, dstPort: wantDstPort
    };

    // Same setup a ping does, in the same order: spanning tree, PoE, LLDP, RA,
    // then the routing protocols. A flow must see the network a ping sees.
    this.reset();
    this.computeStp();
    this.computePoe();
    this.announceLldp();
    this.announceRa();
    this.computeOspf();
    this.computeBgp();

    if (proto !== flowLib.PROTO.TCP && proto !== flowLib.PROTO.UDP) {
      return this._refuse('E_PROTO', 'proto must be tcp or udp (got ' + String(o.proto) + ')', info);
    }
    if (!src) {
      throw new Error('Unknown source device: ' + (o.srcDevice !== undefined ? o.srcDevice : o.src));
    }
    if (!dst && !dstIp) {
      throw new Error('Unknown destination device: ' + (o.dstDevice !== undefined ? o.dstDevice : o.dst));
    }
    if (!dstIp) return this._refuse('E_NO_ADDRESS', 'destination device has no IP address', info);
    info.dstIp = dstIp;

    // 1. Power. A box the PSE never powered cannot open a connection any more
    //    than it can answer an echo; say so instead of blaming the route.
    if (src.poeUnpowered) {
      return this._refuse('E_POE', 'no PoE power available - ' + src.name + ' was not powered by its PSE', info);
    }
    if (dst && dst !== src && dst.poeUnpowered) {
      return this._refuse('E_POE', 'no PoE power available - ' + dst.name + ' was not powered by its PSE', info);
    }

    // 2. Reachability, with the exact reasons ping logs.
    const route = src.routeTo(dstIp);
    if (!route) return this._refuse('E_NO_ROUTE', 'no route to ' + dstIp, info);
    const egress = route.iface ? src.interfaces.get(route.iface) : src.egressFor(route.via);
    if (!egress || !egress.enabled) return this._refuse('E_IFACE_DOWN', 'egress interface down', info);
    if (!egress.ip) return this._refuse('E_NO_SOURCE_IP', 'no source IP on ' + egress.name, info);
    info.srcIp = egress.ip;

    // 3. Segment maths from the path, not from a constant.
    const mtu = this.pathMtu(src, dstIp);
    const mss = flowLib.mssForMtu(mtu, proto);
    const probe = flowLib.createFlow({
      id: 'probe', proto: proto, srcIp: egress.ip,
      srcPort: wantSrcPort === null ? flowLib.EPHEMERAL_FIRST : wantSrcPort,
      dstIp: dstIp, dstPort: wantDstPort,
      bytes: o.bytes
    });
    info.srcPort = probe.srcPort;
    info.dstPort = probe.dstPort;
    const segments = flowLib.segmentCount(probe.bytes, mss);
    // A flow is a run of packets through a queue, and the run has to fit the step
    // budget or the tail of the transfer would be silently truncated.
    const MAX_SEGMENTS = 512;
    if (segments > MAX_SEGMENTS) {
      return this._refuse('E_FLOW_TOO_LARGE',
        probe.bytes + ' bytes would need ' + segments + ' segments at MSS ' + mss +
        ' (path MTU ' + mtu + '); this simulator caps a flow at ' + MAX_SEGMENTS + ' segments',
        info);
    }

    const id = flowLib.nextFlowId(this.flowState);
    const rec = flowLib.createFlow({
      id: id,
      proto: proto,
      srcIp: egress.ip,
      srcPort: probe.srcPort,
      dstIp: dstIp,
      dstPort: probe.dstPort,
      bytes: probe.bytes,
      srcDevice: src.id,
      dstDevice: dst ? dst.id : (this.ownerOfIp(dstIp) || {}).id || null,
      mss: mss,
      state: flowLib.STATE.CLOSED
    });
    rec.segments = segments;
    rec.mtu = mtu;
    rec.iface = egress.name;
    rec.openedStep = this.step;
    this.flows.set(rec.id, rec);
    flowLib.counterFor(this.flowState, src.id).flowsOpened += 1;

    const startedAt = this.events.length;
    const clientIsn = flowLib.initialSeq(this.flowState.seq * 31 + 7);
    rec.clientIsn = clientIsn;
    rec.nextSeq = clientIsn + 1;

    // 4. UDP: one datagram, no state at all. It counts as opened when it arrives.
    if (proto === flowLib.PROTO.UDP) {
      flowLib.setState(rec, flowLib.STATE.OPEN);
      const l4 = flowLib.udpPacket({ srcPort: rec.srcPort, dstPort: rec.dstPort, bytes: rec.bytes });
      this._emit({
        type: 'flow-open', flow: rec.id, dev: src.id, proto: 'udp', phase: 'datagram',
        src: rec.srcIp, dst: rec.dstIp, srcPort: rec.srcPort, dstPort: rec.dstPort,
        bytes: rec.bytes, length: l4.length
      });
      this._emit({
        type: 'flow-data', flow: rec.id, dev: src.id, proto: 'udp', dir: 'out',
        src: rec.srcIp, dst: rec.dstIp, srcPort: rec.srcPort, dstPort: rec.dstPort,
        bytes: rec.bytes
      });
      rec.packets += 1;
      this._sendTransport(src, rec.dstIp, l4, { flow: rec.id });
      this._run();
      if (!rec.delivered) {
        const why = this._flowFailure(rec, startedAt);
        rec.state = flowLib.STATE.RESET;
        rec.code = why.code;
        rec.reason = why.reason;
        flowLib.counterFor(this.flowState, src.id).flowsRefused += 1;
        // A datagram that never arrived leaves no connection behind: the record
        // is handed back to the caller for its code and reason, but it does not
        // join the list of flows anybody could close.
        this.flows.delete(rec.id);
        return {
          ok: false, code: why.code, reason: why.reason, flow: rec,
          events: this.events, step: this.step
        };
      }
      rec.hops = this._flowHops(startedAt, src.id, rec.dstDevice);
      return { ok: true, flow: rec, events: this.events, step: this.step, mtu: mtu, mss: mss, segments: 0 };
    }

    // 5. TCP three-way handshake, one packet at a time.
    flowLib.setState(rec, flowLib.STATE.SYN_SENT);
    this._emit({
      type: 'flow-open', flow: rec.id, dev: src.id, proto: 'tcp', phase: 'syn', flags: 'SYN',
      src: rec.srcIp, dst: rec.dstIp, srcPort: rec.srcPort, dstPort: rec.dstPort,
      seq: clientIsn, ack: 0, mss: mss
    });
    rec.packets += 1;
    this._sendTransport(src, rec.dstIp, flowLib.synPacket(rec, clientIsn), { flow: rec.id });
    this._run();

    if (!rec.synAcked) {
      const why = this._flowFailure(rec, startedAt);
      rec.state = flowLib.STATE.RESET;
      rec.code = why.code;
      rec.reason = why.reason;
      flowLib.counterFor(this.flowState, src.id).flowsRefused += 1;
      // Nothing was established, so nothing is left to close. The record goes
      // back to the caller; the timeline keeps the refusal.
      this.flows.delete(rec.id);
      return {
        ok: false, code: why.code, reason: why.reason, flow: rec,
        events: this.events, step: this.step
      };
    }

    // The third packet: the client acknowledges the server's ISN. The connection
    // exists from this moment, and only from this moment.
    this._emit({
      type: 'flow-open', flow: rec.id, dev: src.id, proto: 'tcp', phase: 'established', flags: 'ACK',
      src: rec.srcIp, dst: rec.dstIp, srcPort: rec.srcPort, dstPort: rec.dstPort,
      seq: clientIsn + 1, ack: rec.serverIsn + 1
    });
    rec.packets += 1;
    this._sendTransport(src, rec.dstIp,
      flowLib.ackPacket(rec.srcPort, rec.dstPort, clientIsn + 1, rec.serverIsn + 1), { flow: rec.id });
    this._run();
    flowLib.setState(rec, flowLib.STATE.ESTABLISHED);
    // The conversation now has a path, and the path is a fact about the lab (#1427): the devices the handshake
    // actually crossed, in the order the timeline shows them. If any of them, or any cable between two of them, is
    // removed, the promise is gone and the flow layer can say so instead of listing a conversation nothing can carry.
    rec.hops = this._flowHops(startedAt, src.id, rec.dstDevice);

    // 6. The body, in segments that fit the path.
    let seq = clientIsn + 1;
    let sent = 0;
    for (let i = 0; i < segments; i++) {
      const size = Math.min(rec.mss, rec.bytes - sent);
      const l4 = flowLib.dataPacket(rec.srcPort, rec.dstPort, seq, rec.serverIsn + 1, size);
      this._emit({
        type: 'flow-data', flow: rec.id, dev: src.id, proto: 'tcp', dir: 'out',
        src: rec.srcIp, dst: rec.dstIp, srcPort: rec.srcPort, dstPort: rec.dstPort,
        seq: seq, ack: rec.serverIsn + 1, bytes: size,
        segment: i + 1, of: segments, mss: rec.mss
      });
      rec.packets += 1;
      this._sendTransport(src, rec.dstIp, l4, { flow: rec.id });
      this._run();
      seq += size;
      rec.nextSeq = seq;
      sent += size;
      if ((rec.ackedBytes || 0) < sent) {
        // Nothing acknowledged this segment, and there is no retransmission here,
        // so the flow stops where the network stopped carrying it. Saying so beats
        // reporting bytes that never arrived.
        rec.stalled = { segment: i + 1, bytesSent: sent, bytesAcked: rec.ackedBytes || 0 };
        break;
      }
    }

    return {
      ok: true, flow: rec, events: this.events, step: this.step,
      mtu: mtu, mss: mss, segments: segments
    };
  }

  // Close a flow. TCP gets a four-way close (FIN, FIN-ACK, ACK) over the same
  // path; UDP has nothing to close, so the record is simply retired.
  closeFlow(id) {
    const key = String(id);
    const rec = this.flows.get(key);
    if (!rec) {
      return { ok: false, code: 'E_NO_FLOW', reason: 'no such flow: ' + key, events: this.events, step: this.step };
    }
    if (rec.state === flowLib.STATE.CLOSED) {
      return { ok: true, flow: rec, events: this.events, step: this.step, already: true };
    }
    const src = this.topo.getDevice(rec.srcDevice);
    if (!src) {
      rec.state = flowLib.STATE.CLOSED;
      rec.closedStep = this.step;
      return { ok: true, flow: rec, events: this.events, step: this.step, detached: true };
    }
    if (rec.proto === flowLib.PROTO.UDP) {
      this._emit({
        type: 'flow-close', flow: rec.id, dev: src.id, proto: 'udp', phase: 'closed',
        src: rec.srcIp, dst: rec.dstIp, srcPort: rec.srcPort, dstPort: rec.dstPort,
        reason: 'connectionless'
      });
      rec.state = flowLib.STATE.CLOSED;
      rec.closedStep = this.step;
      return { ok: true, flow: rec, events: this.events, step: this.step };
    }

    flowLib.setState(rec, flowLib.STATE.FIN_WAIT);
    const finSeq = rec.nextSeq || (rec.clientIsn + 1 + rec.bytes);
    this._emit({
      type: 'flow-close', flow: rec.id, dev: src.id, proto: 'tcp', phase: 'fin', flags: 'FIN,ACK',
      src: rec.srcIp, dst: rec.dstIp, srcPort: rec.srcPort, dstPort: rec.dstPort,
      seq: finSeq, ack: (rec.serverIsn || 0) + 1
    });
    rec.packets += 1;
    this._sendTransport(src, rec.dstIp,
      flowLib.finPacket(rec.srcPort, rec.dstPort, finSeq, (rec.serverIsn || 0) + 1), { flow: rec.id });
    const before = this.events.length;
    this._run();

    if (rec.state !== flowLib.STATE.CLOSED) {
      // No FIN-ACK came back. The local side closes anyway -- that is what a host
      // does when the peer vanishes -- but the timeline records why.
      const why = this._flowFailure(rec, before);
      rec.teardown = 'fin-timeout';
      rec.code = why.code;
      rec.reason = why.reason;
      this._emit({
        type: 'flow-close', flow: rec.id, dev: src.id, proto: 'tcp', phase: 'closed',
        src: rec.srcIp, dst: rec.dstIp, srcPort: rec.srcPort, dstPort: rec.dstPort,
        reason: why.reason
      });
      rec.state = flowLib.STATE.CLOSED;
    }
    rec.closedStep = this.step;
    return { ok: true, flow: rec, events: this.events, step: this.step };
  }

  // The receiving half of a flow: every TCP and UDP packet addressed to one of
  // this device's addresses lands here, from the same _handleLocalIp that answers
  // echoes. Replies go to the ports the packet was received on, not to the flow's
  // original ones, so a NAT-translated conversation answers where it was asked.
  _handleTransport(dev, frame, inIface) {
    const l4 = frame.l4;
    const rec = frame.flow ? this.flows.get(String(frame.flow)) : null;
    const vid = frame.vid || 1;
    const fromClient = !!(rec && rec.srcDevice === dev.id);
    const bytes = l4.bytes || 0;

    if (l4.proto === flowLib.PROTO.UDP) {
      if (rec) {
        rec.delivered = true;
        rec.bytesDelivered += bytes;
      }
      this._emit({
        type: 'flow-data', flow: rec ? rec.id : null, dev: dev.id, proto: 'udp', dir: 'in',
        src: frame.ip.src, dst: frame.ip.dst, srcPort: l4.srcPort, dstPort: l4.dstPort,
        bytes: bytes, vlan: vid
      });
      return;
    }

    const flags = flowLib.flagString(l4);

    // RST: the far end had nothing to say to us -- no listener, or a stale
    // connection. A refusal is a packet, not an error code invented here.
    if (flowLib.hasFlag(l4, 'RST')) {
      if (rec) {
        rec.resetBy = dev.id;
        rec.reason = rec.reason ||
          ('connection refused: nothing listening on ' + frame.ip.dst + ':' + l4.dstPort);
        flowLib.setState(rec, flowLib.STATE.RESET);
      }
      this._emit({
        type: 'flow-reset', flow: rec ? rec.id : null, dev: dev.id, flags: flags,
        src: frame.ip.src, dst: frame.ip.dst, srcPort: l4.srcPort, dstPort: l4.dstPort, vlan: vid
      });
      return;
    }

    // SYN with no ACK: a client wants to open a socket here.
    if (flowLib.hasFlag(l4, 'SYN') && !flowLib.hasFlag(l4, 'ACK')) {
      if (!flowLib.listensOn(dev, 'tcp', l4.dstPort)) {
        if (rec) {
          rec.reason = 'connection refused: nothing listening on ' + frame.ip.dst + ':' + l4.dstPort;
          rec.packets += 1;
        }
        this._emit({
          type: 'flow-reset', flow: rec ? rec.id : null, dev: dev.id, flags: 'RST,ACK',
          src: frame.ip.dst, dst: frame.ip.src, srcPort: l4.dstPort, dstPort: l4.srcPort,
          reason: 'nothing listening on port ' + l4.dstPort, vlan: vid
        });
        this._sendTransport(dev, frame.ip.src,
          flowLib.resetPacket(l4.dstPort, l4.srcPort, 0, l4.seq + 1),
          { srcIp: frame.ip.dst, flow: rec ? rec.id : null });
        return;
      }
      const serverIsn = flowLib.initialSeq((rec ? Number(String(rec.id).replace(/\D/g, '')) || 1 : 1) + 17);
      if (rec) {
        rec.clientIsn = l4.seq;
        rec.serverIsn = serverIsn;
        rec.mss = l4.mss || rec.mss;
        flowLib.setState(rec, flowLib.STATE.SYN_RECEIVED);
        rec.packets += 1;
      }
      this._emit({
        type: 'flow-open', flow: rec ? rec.id : null, dev: dev.id, proto: 'tcp', phase: 'syn-ack',
        flags: 'SYN,ACK', src: frame.ip.dst, dst: frame.ip.src,
        srcPort: l4.dstPort, dstPort: l4.srcPort,
        seq: serverIsn, ack: l4.seq + 1, mss: rec ? rec.mss : null, vlan: vid
      });
      this._sendTransport(dev, frame.ip.src,
        flowLib.tcpPacket({
          srcPort: l4.dstPort, dstPort: l4.srcPort,
          flags: ['SYN', 'ACK'], seq: serverIsn, ack: l4.seq + 1,
          mss: rec ? rec.mss : null
        }),
        { srcIp: frame.ip.dst, flow: rec ? rec.id : null });
      return;
    }

    // SYN-ACK reaching the client: the server's ISN is now known.
    if (flowLib.hasFlag(l4, 'SYN') && flowLib.hasFlag(l4, 'ACK')) {
      if (rec && fromClient) {
        rec.synAcked = true;
        rec.serverIsn = l4.seq;
        rec.mss = l4.mss || rec.mss;
        flowLib.setState(rec, flowLib.STATE.ESTABLISHED);
      }
      return;
    }

    // FIN from the client: the server goes to close-wait and answers FIN-ACK.
    if (flowLib.hasFlag(l4, 'FIN') && rec && !fromClient) {
      flowLib.setState(rec, flowLib.STATE.CLOSE_WAIT);
      rec.packets += 1;
      this._emit({
        type: 'flow-close', flow: rec.id, dev: dev.id, proto: 'tcp', phase: 'fin-ack',
        flags: 'FIN,ACK', src: frame.ip.dst, dst: frame.ip.src,
        srcPort: l4.dstPort, dstPort: l4.srcPort, vlan: vid
      });
      this._sendTransport(dev, frame.ip.src,
        flowLib.tcpPacket({
          srcPort: l4.dstPort, dstPort: l4.srcPort,
          flags: ['FIN', 'ACK'], seq: (rec.serverIsn || 0) + 1, ack: l4.seq + 1
        }),
        { srcIp: frame.ip.dst, flow: rec.id });
      return;
    }

    // FIN-ACK reaching the client: acknowledge it and let the connection go.
    if (flowLib.hasFlag(l4, 'FIN') && rec && fromClient) {
      rec.packets += 1;
      this._emit({
        type: 'flow-close', flow: rec.id, dev: dev.id, proto: 'tcp', phase: 'ack',
        flags: 'ACK', src: frame.ip.dst, dst: frame.ip.src,
        srcPort: l4.dstPort, dstPort: l4.srcPort, vlan: vid
      });
      this._sendTransport(dev, frame.ip.src,
        flowLib.ackPacket(l4.dstPort, l4.srcPort, l4.ack, l4.seq + 1),
        { srcIp: frame.ip.dst, flow: rec.id });
      rec.state = flowLib.STATE.CLOSED;
      rec.closedStep = this.step;
      return;
    }

    // Data arriving at the server: count it, then acknowledge cumulatively.
    if (bytes > 0) {
      if (!rec) return;
      rec.bytesDelivered += bytes;
      rec.ackedBytes = (l4.seq - (rec.clientIsn + 1)) + bytes;
      this._emit({
        type: 'flow-data', flow: rec.id, dev: dev.id, proto: 'tcp', dir: 'in',
        src: frame.ip.src, dst: frame.ip.dst, srcPort: l4.srcPort, dstPort: l4.dstPort,
        seq: l4.seq, ack: l4.ack, bytes: bytes, vlan: vid
      });
      rec.packets += 1;
      this._sendTransport(dev, frame.ip.src,
        flowLib.ackPacket(l4.dstPort, l4.srcPort, (rec.serverIsn || 0) + 1, l4.seq + bytes),
        { srcIp: frame.ip.dst, flow: rec.id });
      return;
    }

    // A bare ACK. On the server side it is either the third packet of the
    // handshake or a cumulative acknowledgement of data; nothing goes back.
    if (flowLib.hasFlag(l4, 'ACK') && rec && !fromClient) {
      rec.ackedBytes = Math.max(rec.ackedBytes || 0, l4.ack - (rec.clientIsn + 1));
      if (rec.state === flowLib.STATE.SYN_RECEIVED) flowLib.setState(rec, flowLib.STATE.ESTABLISHED);
      else if (rec.state === flowLib.STATE.CLOSE_WAIT) flowLib.setState(rec, flowLib.STATE.CLOSED);
      return;
    }
  }

  // ---------------------------------------------------------------------
  // NAT on the forwarding path
  // ---------------------------------------------------------------------
  //
  // engine/nat.js is a pure library: tables in, verdicts out. It had never been
  // wired to the data path, which meant a lab could configure NAT and watch every
  // packet ignore it. A flow is where that shows up first -- a client behind PAT
  // is only reachable if the translation is applied to the SYN and to every
  // segment after it -- so the hooks live here, at the two points where a real
  // router translates: before routing on the way in, after routing on the way out.

  _isNat(dev) {
    const cfg = dev && dev.config ? (dev.config.nat || null) : null;
    if (cfg && ((cfg.rules && cfg.rules.length) || (cfg.portForwards && cfg.portForwards.length))) return true;
    return !!(dev && dev.config && dev.config.natRules && dev.config.natRules.length);
  }

  // NAT timeouts are seconds (`natLib.DEFAULT_TIMEOUTS`), and entries are stamped with whatever `now` they are
  // handed. `this.step` is a packet count, so passing it here said a translation had been idle for twelve
  // "seconds" when twelve packets had crossed. The instant is the only unit a timeout can be measured in; it is
  // null on a settled lab, which is 0 seconds into the run.
  // The instant a forwarding decision is made at, in milliseconds. Infinity (a settled lab) and null (no clock
  // given) both mean "no ageing", which `Number.isFinite` expresses without a second flag.
  _nowMs() {
    return Number.isFinite(this.runAtMs) ? this.runAtMs : null;
  }

  _natNowSec() {
    return Math.floor((Number.isFinite(this.runAtMs) ? this.runAtMs : 0) / 1000);
  }

  // The table is per device and lives with the device, so translations survive
  // from the SYN to the FIN exactly as they do on real hardware.
  _natTableOf(dev) {
    const cfg = dev.config.nat || {};
    // The rule set is re-read on every lookup. It used to be copied from the config in the same `if` that
    // created the table, so the copy was taken at the first packet that needed translating and then frozen: a
    // rule added afterwards never fired, and one `no ip nat inside source` had removed kept translating while
    // the console printed that it was gone (#2465). A shallow copy of the config's own rule objects - `nat.js`
    // never mutates a rule, and a 1,024-address pool must not be cloned per packet. Translations are left
    // alone: a removed rule stops making new entries, and the entries it made serve out their timeout, which
    // is what a box does.
    const table = dev.natTable || (dev.natTable = natLib.createNatTable());
    table.rules = ((cfg.rules || dev.config.natRules) || []).slice();
    for (const fwd of (cfg.portForwards || [])) table.rules.push(fwd);
    // A static entry is configuration, not state, so an entry whose rule has gone is dropped here rather than
    // left to age (which it never does). Otherwise the box removed the rule and went on reversing outside
    // packets to a host whose replies left unreaddressed (#2465).
    natLib.pruneStaticTranslations(table);
    // A static rule's row is configuration and is listed before any packet crosses it, while a dynamic or PAT
    // row is state and waits for the first packet. This is the other half of the prune above: a rule that is
    // still in the config holds a row from the moment it is read, so `show ip nat translations` on a box that
    // has carried no NAT traffic still shows the half translation a box shows (research/
    // nat-static-row-before-traffic.md, and the Catalyst 9000 guide quoted in `nat.js`).
    natLib.seedStaticTranslations(table, this._natNowSec());
    // Age the table at the instant being asked about. `natLib.expireTranslations()` has existed since the model
    // was written and nothing ever called it, so a dynamic or PAT translation was in force for the life of the
    // run: a two-address pool stayed exhausted by connections that ended minutes ago, and `show ip nat
    // translations` listed entries past their timeout (#1393).
    const removed = natLib.expireTranslations(dev.natTable, cfg.timeouts, this._natNowSec());
    if (removed) this._natExpired = (this._natExpired || 0) + removed;
    return dev.natTable;
  }

  // What NAT is allowed to look at. TCP and UDP carry `l4`; ICMP does not - the engine keeps it in
  // `frame.icmp` - so every ICMP packet used to fall out of `_natOutbound` at the first guard and a ping
  // crossed a NAT router translated or not, whichever the rules said. That is the one test everybody runs.
  _natPacket(frame) {
    if (!frame || !frame.ip) return null;
    if (frame.l4) {
      return {
        srcIp: frame.ip.src, dstIp: frame.ip.dst,
        protocol: frame.l4.proto, srcPort: frame.l4.srcPort, dstPort: frame.l4.dstPort
      };
    }
    if (frame.icmp) {
      // An ICMP echo is identified by its id, not a port; `nat.js` ages it on its own timer and
      // translates the address, so there is nothing to allocate.
      return {
        srcIp: frame.ip.src, dstIp: frame.ip.dst,
        protocol: 'icmp', srcPort: null, dstPort: null
      };
    }
    return null;
  }

  _natProto(frame) {
    if (frame && frame.l4) return frame.l4.proto;
    if (frame && frame.icmp) return 'icmp';
    return null;
  }

  // Inside -> outside. Returns 'translate', 'pass' or 'drop'.
  // Which ports a translation may happen on. A device that declares a side is taken at its word: an outbound
  // translation only starts on an `inside` port and a returning one only arrives on an `outside` port, so a
  // rule for 192.168.10.0/24 stops rewriting traffic from one inside host to another. A device that declares
  // nothing keeps the older behaviour - translate wherever the source matches - because that is what every lab
  // built before the roles existed does, and `show ip nat` says so out loud (#1391).
  _natRoles(dev) {
    const roles = { inside: [], outside: [], any: false };
    if (dev && dev.interfaces && typeof dev.interfaces.forEach === 'function') {
      dev.interfaces.forEach(function (i) {
        if (!i || !i.natRole) return;
        roles.any = true;
        if (roles[i.natRole]) roles[i.natRole].push(i.name);
      });
    }
    return roles;
  }

  // May a translation happen on this ingress port, in this direction? No role declared anywhere means "yes,
  // anywhere" - the only answer the model had before.
  _natMayTranslate(dev, iface, dir) {
    const roles = this._natRoles(dev);
    if (!roles.any) return true;
    const name = typeof iface === 'string' ? iface : (iface && iface.name ? iface.name : null);
    if (!name) return false;
    return roles[dir] ? roles[dir].indexOf(name) !== -1 : false;
  }

  _natOutbound(dev, frame, inIface, egress) {
    if (!this._natMayTranslate(dev, inIface, 'inside')) return 'pass';
    if (egress !== undefined && !this._natMayTranslate(dev, egress, 'outside')) return 'pass';
    const pkt = this._natPacket(frame);
    if (!pkt || !this._isNat(dev)) return 'pass';
    const table = this._natTableOf(dev);
    const res = natLib.translateOutbound(table, pkt, this._natNowSec());
    if (res.action === 'drop') {
      this._emit({
        type: 'nat-drop', dev: dev.id, code: res.reason || 'E_NAT',
        reason: res.message || 'NAT could not translate the packet',
        src: frame.ip.src, dst: frame.ip.dst, flow: frame.flow || null
      });
      return 'drop';
    }
    if (res.action !== 'translate') return 'pass';
    const localIp = frame.ip.src;
    const localPort = frame.l4 ? frame.l4.srcPort : null;
    frame.ip = Object.assign({}, frame.ip, { src: res.pkt.srcIp });
    if (frame.l4) frame.l4 = Object.assign({}, frame.l4, { srcPort: res.pkt.srcPort });
    frame.nat = {
      dir: 'out', type: res.entry ? res.entry.type : null,
      insideLocal: localIp, insideGlobal: res.pkt.srcIp,
      localPort: localPort, globalPort: res.pkt.srcPort
    };
    this._emit({
      type: 'nat-outbound', dev: dev.id, proto: this._natProto(frame),
      insideLocal: localIp, insideGlobal: res.pkt.srcIp,
      localPort: localPort, globalPort: res.pkt ? res.pkt.srcPort : null,
      dst: frame.ip.dst, dstPort: frame.l4 ? frame.l4.dstPort : null, flow: frame.flow || null
    });
    return 'translate';
  }

  // Outside -> inside. Returns true when the packet was rewritten.
  _natInbound(dev, frame, inIface) {
    if (!this._natMayTranslate(dev, inIface, 'outside')) return false;
    const pkt = this._natPacket(frame);
    if (!pkt || !this._isNat(dev)) return false;
    const table = this._natTableOf(dev);
    const res = natLib.translateInbound(table, pkt, this._natNowSec());
    if (!res || res.action !== 'translate') return false;
    const globalIp = frame.ip.dst;
    const globalPort = frame.l4 ? frame.l4.dstPort : null;
    frame.ip = Object.assign({}, frame.ip, { dst: res.pkt.dstIp });
    if (frame.l4) frame.l4 = Object.assign({}, frame.l4, { dstPort: res.pkt.dstPort });
    frame.nat = {
      dir: 'in', type: res.entry ? res.entry.type : null,
      insideGlobal: globalIp, insideLocal: res.pkt.dstIp,
      globalPort: globalPort, localPort: res.pkt.dstPort
    };
    this._emit({
      type: 'nat-inbound', dev: dev.id, proto: this._natProto(frame),
      insideGlobal: globalIp, insideLocal: res.pkt.dstIp,
      globalPort: globalPort, localPort: res.pkt ? res.pkt.dstPort : null,
      src: frame.ip.src, srcPort: frame.l4 ? frame.l4.srcPort : null, flow: frame.flow || null
    });
    return true;
  }
}

module.exports = { Simulator, ethFrame, arpRequest, arpReply, portPvid,
  pingConvergenceSentence, pingLossSentence, dropsSentence, PING_COUNT_DEFAULT, PING_COUNT_MAX };
