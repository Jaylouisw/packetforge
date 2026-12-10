'use strict';

// How long a dynamically learned MAC survives silence, in milliseconds. 300 s is the usual switch default and the
// number `show mac address-table` implies when it prints an age. Named here because the table's writer, its
// reader and its reporter all have to agree on it (#1395).
const MAC_AGE_MS = 300000;

// How long a dynamic ARP entry survives silence, in milliseconds: 4 hours, which is the IOS default
// (`arp timeout 14400`) and the number the `Age (min)` column is a count of. The comment on `arpRows()` used to
// say the age could not be modelled because "the simulator has steps, not minutes" - that stopped being true
// when convergence gave the model an instant in milliseconds (#1397).
const ARP_AGE_MS = 14400000;

// The TTL an LLDPDU carries when nobody said otherwise: `lldp timer` 30 s times the hold multiplier 4, which is
// 802.1AB's recommended default and the number Cisco's `lldp holdtime` defaults to. Used only for a record that
// arrived without a TTL, so the table can still age it. See `lldpRows()`.
const LLDP_DEFAULT_TTL_S = 120;
// device.js -- Device + Interface model (vendor-agnostic).
const net = require('./net');
const ifaceName = require('./iface-name');
const { resolvePortName, displayName } = ifaceName;
const media = require('./media');
const vlanLib = require('./vlan');

// A console or auxiliary port is a LINE, not an interface.
//
// The catalogue records the boxes' console and aux sockets as ports (`type: "console"`) because the faceplate has
// to draw the connector and the physical layer has to know it is out-of-band - `media.canMate()` already calls it
// one ("a console port is not a data port", and two consoles negotiate a *baud rate*, not a line rate). The
// interface tables did not know: `show ip interface brief` printed `Console unassigned YES unset down down` and
// `show interfaces` gave it a MAC address and a speed, on every one of the 233 models that declare such a port.
//
// A Cisco router's console is a *line*: `show running-config` writes `line con 0` / `line aux 0`, `show line`
// reports it as `0 CTY` beside the aux port's `129 AUX 9600/9600`, and the socket runs at 9600 baud, 8 data bits, 1
// stop bit, no parity. In the one Cisco capture that shows all of it at once (tech note 19065, a 3640), the
// interface tables hold Loopback0, Ethernet0/0 and Serial3/x and nothing for either socket.
// research/console-is-a-line-not-an-interface.md has the captures, and the one caveat: no cisco.com page in hand
// prints `show ip interface brief` on a 2811 itself.
//
// Returned for the three views that list *interfaces* (`show ip interface brief`, `show interfaces`,
// `show running-config`) and for the `interface` door, so the rule is stated once. It is deliberately narrow: the
// port keeps existing in `device.interfaces`, keeps its place on the faceplate and keeps its cable, because a lab
// may cable a console cable to it - it just is not an interface anything can address.
function isConsoleLine(port) {
  if (!port) return false;
  if (String(port.type || '').toLowerCase() === 'console') return true;
  // The same fact in hardware terms, which is the spelling `media.canMate()` uses to decide that a socket is
  // out-of-band: the derived cage is `console`. A spec that omits `type` but names a console connector lands here.
  const hw = port.hardware || {};
  return hw.cage === 'console';
}

class Interface {
  constructor(spec, index, deviceSpec) {
    this.name = spec.name;
    this.type = spec.type || 'ethernet';
    this.speed = spec.speed || '1G';
    this.index = index;
    this.mac = null;          // assigned by Topology

    // Physical hardware: cage, supported media, speed caps, PoE.
    // Derived from the terse spec (name/type/speed) unless the spec overrides.
    this.hardware = media.derivePortHardware(spec, deviceSpec || {});

    // runtime / configurable state
    this.ip = null;           // dotted-quad or null
    this.mask = null;         // dotted-quad mask or null
    this.enabled = true;
    this.dhcp = false;
    // 'ipv6 address autoconfig': this interface asks a router for its address
    // instead of being given one. Separate from `dhcp` because it is a different
    // protocol with a different failure mode (no router = no address, quietly).
    this.autoconfig = false;
    this.description = '';
    this.peer = null;         // { deviceId, iface }

    // Router subinterface (802.1Q router-on-a-stick). A subinterface has no
    // link of its own: it borrows its parent's MAC and carries exactly one VLAN.
    this.parent = spec.parent || null;      // physical interface name
    this.encapVid = spec.encapVid || null;  // 802.1Q VLAN id

    // Combo ports: this interface shares one physical cage position with
    // another. Cabling either half occupies the cage, so the other half cannot
    // be used. Real switches expose the pair as two interfaces exactly like
    // this, and configuring one disables the other.
    this.comboWith = spec.comboWith || null;   // sibling interface name
    this.comboRole = spec.comboRole || null;   // 'rj45' | 'sfp'

    // Port role. Plenty of hardware ships a cage that is either a WAN or a LAN
    // port depending on how you configure it (a consumer router's 10G combo, a
    // firewall's "DMZ or LAN" pair). `dualRole` lists what the port may become and
    // `role` is what it currently is; a port with no dualRole just has a fixed role
    // or none at all.
    this.role = spec.role || null;             // 'wan' | 'lan'
    // Which side of a NAT translation this port is on: 'inside' | 'outside' | null. Set by
    // `ip nat inside` / `ip nat outside` (#1391).
    this.natRole = spec.natRole || null;
    this.dualRole = spec.dualRole || null;     // e.g. ['wan', 'lan']

    // Bridge group: the ports of an internal switch chip all reach the same L3
    // interface. On a consumer router the eight LAN sockets are one switch, so an
    // address configured on "the LAN" answers on every one of them - it is not
    // eight separate addresses. Ports sharing a group name share an address.
    this.bridgeGroup = spec.bridgeGroup || null;   // e.g. 'lan'

    // L2 configuration (802.1Q)
    this.vlan = {
      mode: 'access',         // 'access' | 'trunk'
      // Whether `mode` was chosen with `switchport mode` or is the factory mode. The printer writes
      // `switchport mode access` only for a chosen one; the data plane ignores it
      // (research/running-config-switchport-mode-line.md).
      modeSet: false,
      accessVlan: 1,
      nativeVlan: 1,
      allowedVlans: 'all'     // 'all' | array of VLAN ids
    };
    this.lagId = null;        // LAG (link aggregation) group this port belongs to
    this.duplex = 'full';
    // The *administrative* duplex, which is a different fact from the resolved one above. A box's default
    // is `auto` (Catalyst 2960-X `duplex`, Command Default: "The default is auto for Fast Ethernet and
    // Gigabit Ethernet ports"), and the setting is what it prints for a port with no link - `Auto-duplex`
    // - not the full duplex the link would come up at. `duplex` stays the value the data plane, the LAG
    // member check and the mismatch rule read, so nothing about forwarding changes when this is set.
    // Evidence: research/interface-duplex-when-link-down.md.
    this.duplexMode = 'auto';
    // A rate forced by configuration (`speed 100`), in Mbps, or null for auto-negotiation. The validator
    // has modelled a duplex mismatch since the beginning and nothing could ever set duplex, so the rule
    // was unreachable; both live here now and both are read by validateLink (#1259).
    this.speedMbps = null;
    this.mtu = 1500;
  }

  // Convenience accessors over the derived hardware block.
  get cage() { return this.hardware.cage; }
  get supportedMedia() { return this.hardware.media; }
  get speedCaps() { return this.hardware.speedCaps; }
  get poeOut() { return this.hardware.poeOut; }
  get poeIn() { return this.hardware.poeIn; }

  get status() { return this.enabled ? 'up' : 'admin down'; }

  // A subinterface is virtual: it rides on a parent physical port.
  isSubinterface() { return !!this.parent; }
  get cidr() {
    if (!this.ip || !this.mask) return null;
    return this.ip + '/' + net.prefixOf(this.mask);
  }
}

// A capability is a promise the engine keeps: every token here is read somewhere in `engine/`
// (hasCap, _capabilityRefusal, a capability indexOf, or a SERVICE_PORTS entry). `test/capability-vocabulary.test.js`
// holds that line, so a token cannot be advertised and then honoured by nobody.
//
// `vlan`, `lacp` and `stp` used to sit here, documented as behaviour ("supports 802.1Q") while no code
// read them: VLANs, LAGs and spanning tree run on every `l2-forward` box, so the token was true for 125 specs
// and false for 1,143 that behave identically (#1526). The datasheet facts are still kept in those specs - the
// importer names an unknown token and preserves it (#1522) - they are simply no longer advertised as engine
// behaviour. Gating the features on them instead would have switched VLANs off for almost the whole catalogue.
//
// `dhcp-client`, `firewall` and `wireless` are the remaining documented-but-unread tokens, each waiting on its
// own decision (#1526). They are listed in that test as pending rather than concealed.
const CAPABILITIES = [
  'host',         // end device: terminates packets, responds to ARP/ICMP
  'l2-forward',   // bridge/switch: MAC learning + flooding
  'l3-forward',   // router: IP forwarding between subnets
  'cli',          // exposes a management console
  'dhcp-server', 'dhcp-client', 'nat', 'firewall', 'wireless', 'http-server',
  // physical feature tokens
  'poe-pse',      // can source PoE
  'poe-pd'        // is powered by PoE
];

// The physical facts a device was built from, minus the ones the document already states at the top level.
//
// They are not decoration. The optical budget reads `splitRatio` and `ponClass`, `isPassive()` reads `passive`, and
// the passive layer reads `insertionLossDb`. A device rebuilt from a hand-picked handful of keys came back looking
// like a plain box: a 1:32 splitter loaded as if it split nothing, so the budget rule for a 60 km run went quiet
// instead of refusing it (#1459).
const SPEC_FACTS_KEPT_ELSEWHERE = {
  // Stated at the top level of the document already.
  vendor: true, model: true, label: true, category: true, capabilities: true, color: true, icon: true,
  // Saved port by port, or the template the ports were expanded from - which is the ports.
  interfaces: true, portTemplate: true,
  // Catalogue prose and search aids: not facts about this lab.
  description: true, notes: true, sourceUrl: true, aliases: true,
  // Where the port split came from, as prose about our confidence in a datasheet.
  portSplitNote: true
};

function specFacts(spec) {
  const out = {};
  if (!spec) return out;
  for (const key of Object.keys(spec)) {
    if (SPEC_FACTS_KEPT_ELSEWHERE[key]) continue;
    const value = spec[key];
    if (value === undefined || value === null) continue;
    out[key] = (typeof value === 'object') ? JSON.parse(JSON.stringify(value)) : value;
  }
  return out;
}

class Device {
  constructor(id, spec) {
    this.id = id;
    this.spec = spec;
    this.vendor = spec.vendor || 'generic';
    this.model = spec.model || 'device';
    this.label = spec.label || this.model;
    this.category = spec.category || 'generic';
    this.color = spec.color || '#3f7cff';
    this.icon = spec.icon || this.category;
    this.capabilities = (spec.capabilities || []).slice();
    this.name = spec.name || (this.label + '-' + String(id).slice(-4));
    this.hostname = this.name;

    this.interfaces = new Map();
    (spec.interfaces || []).forEach((ifaceSpec, i) => {
      const iface = new Interface(ifaceSpec, i, spec);
      this.interfaces.set(iface.name, iface);
    });

    // PoE budget on the PSE side, in watts. 0 = does not source PoE.
    // A PoE budget can come from the spec, from research, from the model name,
    // or be explicitly unknown. An explicit "unknown" must NOT fall through to
    // the name parser: 'ES-24-500W' would otherwise be credited with 500 W of
    // PoE when 500 W is only its PSU rating and no budget is published.
    const mediaLib = require('./media');
    let budget, budgetSource;
    if (spec.poeBudget !== undefined && spec.poeBudget !== null) { budget = spec.poeBudget; budgetSource = 'spec'; }
    else if (spec.poe && spec.poe.budgetW !== undefined && spec.poe.budgetW !== null) { budget = spec.poe.budgetW; budgetSource = 'research'; }
    else if (spec.poe && spec.poe.budgetUnknown) { budget = 0; budgetSource = 'unknown'; }
    else { budget = mediaLib.parsePoeBudget(spec.model) || 0; budgetSource = 'name'; }
    this.poeBudget = budget;
    this.poeBudgetSource = budgetSource;

    // runtime forwarding state
    // VLAN 1 keeps the flat legacy table (also used by `show mac address-table`);
    // other VLANs get their own table because VLANs are separate broadcast domains.
    // A dynamic entry is `{ port, atMs }`: where it was seen and when. A bare port name is still accepted
    // everywhere (it means "no timestamp"), because a fixture or an imported lab may write one (#1395).
    this.macTable = new Map();   // mac -> { port, atMs } (VLAN 1)
    this.macTables = new Map();  // vid -> Map(mac -> { port, atMs })
    this.arp = new Map();        // ip -> mac
    // ip -> when the box last heard this neighbour. Kept beside the map rather than inside it so `arp` stays
    // ip -> mac for every reader and fixture that has ever written one (#1397).
    this.arpSeenAt = new Map();
    // Which port a neighbour was learned on (#1253). `show arp` prints an Interface column, and without
    // this the column was a header over nothing: the one field that tells you where to look when a
    // neighbour answers but traffic still dies.
    this.arpPorts = new Map();   // ip -> port name (null when the entry came from somewhere else)
    // LLDP neighbour table: our port name -> what announced itself on it. This is how
    // real hardware answers "what is plugged in here", and it is filled from frames
    // that actually crossed the link rather than from the topology file.
    this.lldp = new Map();
    // Our port name -> when the last LLDPDU on it was heard, in milliseconds. Kept beside the record rather than
    // in it, because the record is what the far end advertised and this is a reading of our own clock: a saved
    // lab must not carry one (`arpSeenAt` is here for the same reason). An entry with no instant is not aged.
    this.lldpSeenAt = new Map();
    this.pending = new Map();    // nextHopIp -> [ {egress, frame} ] awaiting ARP
    // The router a DHCP lease handed this box, when the box routes: it is installed as a default *route* at
    // distance 254, not as `ip default-gateway` (which is inert while routing is on). Transient, like the lease
    // it comes from: nothing typed it, so nothing serializes it.
    this.dhcpGateway = null;

    // When this box was powered on, in milliseconds since the lab's clock started. Runtime only, like the MAC
    // table and the ARP readings above: it describes one run, not the saved lab, so `serialize()` does not write
    // it and a reopened lab has every box on at 0. A bridge runs its own spanning-tree timers until it accepts
    // the root's first configuration BPDU, and this is the one end of that window the model can date (#1731);
    // `stpAdoption()` in engine/convergence.js reads it.
    this.bootedAtMs = 0;

    // STP state, populated by Simulator.computeStp(). `costs` is the path cost each row of
    // `show spanning-tree` charges - the number the election itself uses, so the table cannot print a
    // cost the tree did not charge.
    this.stp = { blocked: new Set(), states: {}, roles: {}, costs: {} };

    // persistent configuration
    this.config = {
      hostname: null,
      // `ip routing` - whether this box forwards between networks at all. `null` is "nobody has said", and the
      // default is asked of `routingDefault()` rather than stored here, because the default is a *platform* fact
      // (a router routes out of the box, a Catalyst switch does not) and storing it would freeze today's answer
      // into every saved lab. research/ip-routing-default.md holds the evidence and the open half.
      ipRouting: null,
      routes: [],                // { dest, mask, gw, iface }
      defaultGateway: null,
      motd: null,
      vlans: {},                 // vid -> { name }
      lags: {},                  // lagId -> { mode, hashPolicy, members: [iface] }
      acls: {},                  // aclNumber -> [ { action, ... } ]
      ospf: null,                // { routerId, areaId, interfaces: [{ name, cost, area, passive }] }
      // VRRP groups, one entry per vrid per interface:
      // { vrid, interface, ips: [], priority, preempt, advertSec }
      vrrp: [],
      dnsServers: [],            // upstream resolvers, by IP
      dnsZones: [],              // zones this device is authoritative for
      bgp: null,                 // { as, routerId, neighbors: [{ address, remoteAs }] }
      ip6: {},                   // ifaceName -> { addr, prefix }   (global IPv6 addresses)
      routes6: [],               // [{ dest, prefix, nextHop, iface }]
      gateway6: null,            // default IPv6 gateway
      // A link-local default gateway only means something together with the
      // interface it was heard on: fe80:: is on-link everywhere, so without this
      // the route resolves to no egress at all. Filled in by an RA.
      gateway6Iface: null,
      // Router advertisement policy: { enabled, suppress, m, o, prefixes[] }.
      // null until the device is told to advertise anything, which is why no
      // existing lab suddenly starts emitting RAs.
      ra: null,
      scionAs: null,
      // Bridge priority for the spanning-tree root election: 0..61440 in 4096 steps, lower wins.
      // `computeStp()` has read this since STP was modelled, and nothing ever wrote it - a switch's
      // bridge priority was fixed at the default and no command could change it (#1364).
      stpPriority: null,
      // { rules: [...], pools: { name: { start, end, netmask } } } - the shape Simulator._natTableOf reads.
      nat: { rules: [], pools: {} }              // SCION ISD-AS membership, e.g. '1-ff00:0:110'
    };
    // Routes learned by OSPF (derived, never persisted)
    this.ospfRoutes = [];
    // Routes learned by BGP (derived, never persisted)
    this.bgpRoutes = [];
    // Per-interface ACL bindings: ifaceName -> { in: aclNumber, out: aclNumber }
    this.aclBindings = {};

    // A budget parsed out of the model name is a guess, and a guess only means
    // something if the device can actually source power. 'AR651W-8P' parses to
    // 651 W but is a router with no PoE-out ports at all, so the guess is
    // discarded. Research-sourced figures are kept even if they look odd - a
    // contradiction there is a data bug for a human to see, not to hide.
    if (this.poeBudgetSource === 'name') {
      let sources = false;
      for (const i of this.interfaces.values()) {
        if (i.hardware && i.hardware.poeOut) { sources = true; break; }
      }
      if (!sources) this.poeBudget = 0;
    }
  }

  interface(name) { return this.interfaces.get(name); }

  // Create (or return) a router subinterface, e.g. Gi0/0.10.
  // The physical parent automatically becomes an 802.1Q trunk.
  // A subinterface's number is a *name*, not a VLAN. On IOS the number after the dot runs 1 to
  // 4294967293, while the VLAN a subinterface terminates is set by `encapsulation dot1q` and runs 1 to
  // 4094 - and the two need not match (research/subinterface-number.md). They were one value here, so a
  // legal `interface Gi0/0.5000` was refused as an out-of-range VLAN. The number still seeds `encapVid`
  // when it *could* be a VLAN id, which keeps the one-line router-on-a-stick form this model has always
  // answered; a number above 4094 seeds nothing, and the port carries no tag until `encapsulation dot1q`
  // is typed (an explicit third argument overrides the seed, including an explicit `null`).
  addSubinterface(parentName, number, encapVid) {
    const parent = this.interfaces.get(parentName);
    if (!parent) throw new Error('Unknown parent interface: ' + parentName);
    const num = Number(number);
    const encap = (encapVid === undefined)
      ? ((num >= 1 && num <= 4094) ? num : null)
      : (encapVid === null ? null : Number(encapVid));
    const name = parentName + '.' + num;
    const existing = this.interfaces.get(name);
    if (existing) return existing;

    const iface = new Interface(
      { name: name, type: 'subinterface', speed: parent.speed, parent: parentName, encapVid: encap },
      this.interfaces.size,
      {}
    );
    // Whether this subinterface is the parent's untagged handler (`encapsulation dot1q <vid> native`). The
    // parent's native VLAN is the value the data plane reads; this flag says which line set it, so the
    // running-config can print the word on the subinterface instead of inventing a `switchport` line on a router
    // port (research/encapsulation-dot1q-native.md).
    iface.encapNative = false;
    iface.mac = parent.mac;          // subinterfaces borrow the physical MAC
    iface.hardware = parent.hardware; // and its media capabilities
    // A subinterface is administratively up unless somebody shuts it: `interface Gi0/0.10` has no
    // `shutdown` line of its own. Copying the parent's flag here froze it at creation, so a subinterface
    // made while the physical port was down read `administratively down` for ever - the parent's later
    // `no shutdown` could not reach a flag that was already set, and a saved config grew a shutdown
    // nobody typed on the subinterface.
    iface.enabled = true;

    const vlanLib = require('./vlan');
    parent.vlan = vlanLib.normalizePortConfig(Object.assign({}, parent.vlan, { mode: 'trunk' }));

    this.interfaces.set(name, iface);
    return iface;
  }

  subinterfacesOf(parentName) {
    return Array.from(this.interfaces.values()).filter(function (i) { return i.parent === parentName; });
  }

  // Learn a neighbour, remembering the port it was heard on. Kept as one entry point so the port cannot be
  // forgotten at one call site and remembered at another.
  learnArp(ip, mac, portName, atMs) {
    if (!ip || !mac) return null;
    this.arp.set(ip, mac);
    let name = null;
    if (portName) {
      const port = this.resolveIface(portName);
      name = port ? port.name : String(portName);
    }
    if (!this.arpPorts) this.arpPorts = new Map();
    this.arpPorts.set(ip, name);
    // When the box last heard from this neighbour, so the entry can age. A caller that does not know the instant
    // writes nothing here, and an entry nothing dated is never aged (#1397).
    if (!this.arpSeenAt) this.arpSeenAt = new Map();
    if (Number.isFinite(atMs)) this.arpSeenAt.set(ip, atMs); else this.arpSeenAt.delete(ip);
    return name;
  }

  // The neighbour's hardware address, at an instant. An entry older than ARP_AGE_MS is not there at all: a host
  // that moved would otherwise be sent frames at an address it no longer answers to. Real behaviour is to ARP
  // again, which is what a null answer causes (#1397).
  arpLookup(ip, nowMs) {
    if (!this.arp) return null;
    const mac = this.arp.get(ip);
    if (mac === undefined || mac === null) return null;
    const at = this.arpSeenAt ? this.arpSeenAt.get(ip) : undefined;
    if (Number.isFinite(at) && Number.isFinite(nowMs) && (nowMs - at) > ARP_AGE_MS) return null;
    return mac;
  }

  // Every neighbour older than the age is gone, from the address and from where and when it was heard.
  ageArps(nowMs) {
    if (!Number.isFinite(nowMs) || !this.arp) return 0;
    let dropped = 0;
    for (const ip of [...this.arp.keys()]) {
      const at = this.arpSeenAt ? this.arpSeenAt.get(ip) : undefined;
      if (Number.isFinite(at) && (nowMs - at) > ARP_AGE_MS) {
        this.arp.delete(ip);
        this.arpSeenAt.delete(ip);
        if (this.arpPorts) this.arpPorts.delete(ip);
        dropped++;
      }
    }
    return dropped;
  }

  activeInterfaces() {
    return Array.from(this.interfaces.values()).filter(function (i) { return i.enabled; });
  }

  // The access VLAN this port is waiting for, or null when it is not waiting for one.
  //
  // `no vlan 22` deletes the VLAN and leaves every access port on it still assigned to 22. The assignment is
  // not what decides whether the port forwards - the database is. Cisco states the rule under "Deleting a
  // VLAN": "When you delete a VLAN, any ports assigned to that VLAN become inactive. They remain associated
  // with the VLAN (and thus inactive) until you assign them to a new VLAN" (Catalyst 9200 Configuration
  // Guide, Configuring VLANs), and `show interfaces` marks such a port `down (inactive)`.
  //
  // Only access ports answer here. A trunk that still lists the VLAN in its allowed list is the trunk half of
  // the same question, and it changes a stored parameter rather than a port state, so it is left alone until
  // the evidence for it is as good as this.
  inactiveVlan(port) {
    const p = typeof port === 'string' ? this.interfaces.get(port) : port;
    // No switchport configuration at all means VLAN 1, which always exists: the common case, answered
    // without building a normalised config for every frame that crosses a lab.
    if (!p || !p.vlan) return null;
    if (p.vlan.mode === 'trunk') return null;
    if (typeof this.isL2 !== 'function' || !this.isL2()) return null;
    const stated = p.vlan.accessVlan;
    const id = Number(stated === undefined || stated === null || stated === '' ? 1 : stated);
    if (!Number.isInteger(id) || vlanLib.vlanIsBuiltIn(id)) return null;
    const named = this.config && this.config.vlans ? this.config.vlans : null;
    return (named && named[id]) ? null : id;
  }

  // Does this box's VLAN database hold this id?
  //
  // VLAN 1 and the four media defaults are always there (`vlanIsBuiltIn`); every other id exists only while it
  // is in `config.vlans`. The data path asks this because trunk membership is *derived*, not stored: a trunk
  // carries a VLAN only while the VLAN exists, is enabled, and is in the allowed list, so deleting the VLAN
  // stops the traffic while leaving the `switchport trunk allowed vlan ...` line exactly as typed. Two
  // operators answer the configuration half on Cisco Community ("No, you need to remove it manually from the
  // trunk interface"; "only deleting it ("no vlan 30") won't make it disappear from the interface's config"),
  // and the Catalyst 9300 trunk guide states the three-part membership test
  // (research/trunk-allowed-vlan-on-vlan-delete.md).
  //
  // A device with no VLAN database at all - a router, a coupler, a passive tap - is not a bridge and is not
  // asked: `null` here means "no opinion", so callers check `=== false` before dropping a frame.
  knowsVlan(id) {
    const vid = Number(id);
    if (!Number.isInteger(vid)) return false;
    if (vlanLib.vlanIsBuiltIn(vid)) return true;
    const named = this.config && this.config.vlans ? this.config.vlans : null;
    if (!named) return null;
    return !!named[vid];
  }

  // Can this port actually carry a frame, and if not, why not (#1237)?
  //
  // The CLI used to answer "is it shut down" and call that the status, so a port with no cable - the
  // commonest reason a lab does not work - reported up/up in the table people paste into bug reports.
  // `topo` is optional on purpose: a device that was never put in a topology has no cables to report
  // on, and inventing "down" for every port of a bare device would be a different lie.
  ifaceStatus(iface, topo) {
    const port = typeof iface === 'string' ? this.interfaces.get(iface) : iface;
    if (!port) return { status: 'down', protocol: 'down', reason: 'no such port' };
    if (!port.enabled) return { status: 'administratively down', protocol: 'down', reason: 'shut down' };
    // A subinterface has no link of its own: it wears its parent's. Cisco states the rule for
    // router-on-a-stick plainly - the subinterface state "cannot be better than the state of the matching
    // physical interface": unplug the cable and the physical port and every subinterface on it go
    // down/down, and `shutdown` on the parent turns the subinterfaces `administratively down` with it
    // (Cisco Press, "VLAN Routing with Router 802.1Q Trunks", Example 17-4). A subinterface's own
    // `shutdown` still wins, and that is the check above. The reason names the parent, because the
    // words "shut down" would accuse the subinterface of a shutdown nobody typed on it.
    // Evidence: research/subinterface-state.md.
    if (port.parent) {
      const parent = this.interfaces.get(port.parent);
      if (!parent) return { status: 'down', protocol: 'down', reason: 'no parent port ' + port.parent };
      const inherited = this.ifaceStatus(parent, topo);
      if (inherited.status === 'up') return { status: 'up', protocol: 'up', reason: null };
      const why = inherited.status === 'administratively down'
        ? 'parent ' + parent.name + ' is shut down'
        : 'parent ' + parent.name + (inherited.reason ? ': ' + inherited.reason : '');
      return { status: inherited.status, protocol: 'down', reason: why };
    }
    // A port whose access VLAN is no longer in the database is inactive whatever the cable says. Asked before
    // the cable tests for the same reason the device reports it that way: the port has nothing to forward in,
    // so a cable cannot make it up.
    if (this.inactiveVlan(port) !== null) return { status: 'down', protocol: 'down', reason: 'inactive' };
    if (!topo) return { status: 'up', protocol: 'up', reason: null };
    // A wireless radio has no cable to miss; its link is the radio.
    if (port.type === 'wireless' || (port.hardware && port.hardware.cage === 'antenna')) {
      return { status: 'up', protocol: 'up', reason: null };
    }
    if (!port.peer) return { status: 'down', protocol: 'down', reason: 'no cable' };
    const peerDev = topo.getDevice ? topo.getDevice(port.peer.deviceId) : null;
    const peerPort = peerDev && peerDev.interfaces.get(port.peer.iface);
    if (!peerDev || !peerPort) return { status: 'down', protocol: 'down', reason: 'peer missing' };
    // A cable can be patched and still be down - `link down` pulls it without deleting it, and the
    // simulator will not carry a frame across it. The ports stay plugged, so this is not "no cable"
    // and reporting the port as up would send the operator hunting for a routing fault (#1238).
    if (topo.linksFor) {
      const devId = this.id;
      const cut = topo.linksFor(devId).filter(function (l) {
        if (!l || l.state !== 'down') return false;
        return (l.a.deviceId === devId && l.a.iface === port.name) ||
               (l.b.deviceId === devId && l.b.iface === port.name);
      })[0];
      if (cut) return { status: 'down', protocol: 'down', reason: 'link down' };
    }
    if (!peerPort.enabled) return { status: 'down', protocol: 'down', reason: 'peer shut down' };
    return { status: 'up', protocol: 'up', reason: null };
  }

  interfaceWithMac(mac) {
    const m = net.normalizeMac(mac);
    for (const iface of this.interfaces.values()) {
      if (iface.mac && net.normalizeMac(iface.mac) === m) return iface;
    }
    return null;
  }

  // The address a spanning-tree election uses as this box's bridge ID: a switch's bridge address is the lowest
  // MAC it holds, not any one port's. Kept here so the election and the report that prints the bridge ID block
  // ask one rule - `show spanning-tree` prints this address in its `Bridge ID` block, and a console with no
  // simulator behind it still has one to print (#1713).
  lowestInterfaceMac() {
    let mac = null;
    for (const iface of this.interfaces.values()) {
      if (iface.mac && (!mac || iface.mac < mac)) mac = iface.mac;
    }
    return mac;
  }

  interfaceWithIp(ip) {
    for (const iface of this.activeInterfaces()) {
      if (iface.ip === ip) return iface;
    }
    return null;
  }

  // Which interface answers for an address, seen from the port a frame arrived on.
  //
  // An address lives on exactly one interface, but an internal switch chip means it
  // is reachable from every port in that bridge group - the eight LAN sockets of a
  // router are one broadcast domain with one router address, not eight. So a reply
  // must leave by the port the request came in on, otherwise a host on lan3 never
  // hears back from an address configured on lan1.
  // Callers pass either an Interface or a port name depending on the layer, so
  // resolve both rather than making every call site remember which it holds.
  // Accepts an Interface, a panel spelling, or a console spelling ("ether1" for "eth1"), because the
  // engine and the CLI must agree on what a port is called (#1247). Exact names are tried first, so this
  // cannot rename anything; a name that matches nothing, or matches two ports, resolves to null rather
  // than a guess.
  resolveIface(x) {
    if (!x) return null;
    if (typeof x === 'object') {
      if (x.name && this.interfaces.has(x.name)) return this.interfaces.get(x.name);
      return null;
    }
    const typed = String(x);
    const exact = this.interfaces.get(typed);
    if (exact) return exact;
    const name = resolvePortName(this, typed);
    return name ? this.interfaces.get(name) || null : null;
  }

  ownsIpOn(incomingIface, ip) {
    const owner = this.interfaceWithIp(ip);
    if (!owner) {
      // Not a configured address - but the group may hold it. A master that does not answer for
      // its own VIP is a router that forwards a packet addressed to itself.
      const claim = this.vrrpClaimFor(ip, incomingIface);
      if (claim) {
        const held = this.interfaces.get(claim.iface);
        if (held) return held;
      }
      return null;
    }
    const inIface = this.resolveIface(incomingIface);
    if (!inIface || owner.name === inIface.name) return owner;

    // Router-on-a-stick: the address lives on a tagged subinterface, and the frames
    // that reach it arrive on that subinterface's parent port.
    if (owner.parent && owner.parent === inIface.name) return owner;

    // WAN and LAN are separate L3 surfaces. A router's LAN address is not reachable
    // from its WAN port - that is what NAT is for - so role separation outranks the
    // VLAN shortcut below.
    if (owner.role && inIface.role && owner.role !== inIface.role) return null;

    // A switch's management address belongs to a VLAN, not to a socket, so any port
    // in that same access VLAN can reach it. Scoped to access ports on both sides:
    // a router subinterface is a tagged logical interface, and answering a tagged
    // frame from an untagged port (or vice versa) would put traffic on the wrong VLAN
    // entirely, which is worse than being unreachable.
    const bothPhysical = !owner.parent && !inIface.parent;
    const ownerAccess = owner.vlan && owner.vlan.mode !== 'trunk';
    const inAccess = inIface.vlan && inIface.vlan.mode !== 'trunk';
    if (bothPhysical && ownerAccess && inAccess &&
        typeof this.isL2 === 'function' && this.isL2()) {
      const ov = Number(owner.vlan && owner.vlan.accessVlan) || 1;
      const iv = Number(inIface.vlan && inIface.vlan.accessVlan) || 1;
      if (ov === iv) return owner;
    }

    // A router's LAN sockets are one switch chip with one address: every port in the
    // group reaches it, and a reply leaves by the port that asked.
    if (owner.bridgeGroup && inIface.bridgeGroup &&
        owner.bridgeGroup === inIface.bridgeGroup) {
      return owner;
    }

    // Nothing above said no, and this is an L3 device: a router has ONE IP stack, so any
    // address it holds is its own whichever port the frame arrives on. Before this rule the
    // function returned null here and the frame was forwarded - so a packet addressed to a
    // router's far-side address was decremented and, at TTL 1, died of time-exceeded instead
    // of being delivered. A host could not ping the other side of its own gateway, and
    // traceroute to a far-side address of the first hop timed out.
    //
    // The checks above still outrank this one, which is what keeps the two cases that are
    // genuinely interface-scoped: WAN/LAN role separation (a LAN address is not served on
    // the WAN port - that is what NAT is for) and L2 isolation on a switch (an address in
    // VLAN 20 is not answered from a port in VLAN 10). A pure switch stays unscoped-L3-free.
    const routes = this.hasCap('route') || this.hasCap('router') || !this.isL2();
    if (routes) return owner;
    return null;
  }


  // ---------------------------------------------------------------------------
  // VRRP ownership
  // ---------------------------------------------------------------------------
  //
  // A virtual address is not configured on an interface, so interfaceWithIp() cannot find it. The
  // master holds it on behalf of the group, and everything that asks "is this address mine?"
  // - ARP, ICMP, the TTL path - has to get the same answer, or a ping to the VIP is forwarded and
  // dies three hops later instead of being answered by the router sitting right there.

  // Called by Simulator.computeVrrp() on the elected master only.
  claimVrrp(claim) {
    if (!Array.isArray(this.vrrpClaims)) this.vrrpClaims = [];
    this.vrrpClaims = this.vrrpClaims.filter(function (c) {
      return !(c.vrid === claim.vrid && c.iface === claim.iface);
    });
    this.vrrpClaims.push({
      vrid: claim.vrid, iface: claim.iface,
      ips: (claim.ips || []).slice(), mac: claim.mac || null
    });
    return this.vrrpClaims;
  }

  clearVrrp() {
    this.vrrpClaims = [];
    return this;
  }

  // The claim covering this address on this interface, or null.
  vrrpClaimFor(ip, ifaceName) {
    const claims = this.vrrpClaims || [];
    const inName = ifaceName ? this.resolveIface(ifaceName) : null;
    const inPort = inName ? inName.name : null;
    for (const c of claims) {
      if (c.ips.indexOf(ip) === -1) continue;
      if (inPort && c.iface !== inPort) {
        // A subinterface's claim is reachable from its parent port, the same rule ownsIpOn() uses.
        const owner = this.interfaces.get(c.iface);
        if (!(owner && owner.parent === inPort)) continue;
      }
      return c;
    }
    return null;
  }

  // The MAC this device puts on the wire when it answers for an address: the group's virtual MAC
  // for a VIP, the interface's own otherwise. A host that caches the wrong one black-holes the
  // moment mastership moves, which is the entire reason VRRP has a virtual MAC.
  macForIp(ip, ifaceName) {
    const claim = this.vrrpClaimFor(ip, ifaceName);
    if (claim && claim.mac) return claim.mac;
    const owner = this.interfaceWithIp(ip);
    return owner ? owner.mac : null;
  }

  // Does this device hold the address at all, on any interface? This is the stack-ownership question, as
  // opposed to ownsIpOn()'s "will I serve it on this interface". Deliverability is the second question;
  // forwarding has to ask the first one first, or it decrements the TTL of a packet that was addressed
  // to the router itself (#1223).
  // Does this device hold the address at all, on any interface? This is the stack-ownership
  // question, as opposed to ownsIpOn()'s "will I serve it on this interface". Deliverability
  // is the second question; forwarding has to ask the first one first, or it decrements the
  // TTL of a packet that was addressed to the router itself.
  holdsIp(ip) {
    return this.interfaceWithIp(ip) || null;
  }

  // The interface that represents a bridge group for configuration purposes: the
  // first member, so "the LAN address" has one obvious home.
  bridgeGroupRep(group) {
    for (const iface of this.interfaces.values()) {
      if (iface.bridgeGroup === group) return iface;
    }
    return null;
  }


  hasCap(c) { return this.capabilities.indexOf(c) !== -1; }
  isHost() { return this.hasCap('host'); }
  isL2() { return this.hasCap('l2-forward'); }
  // A passive optical splitter has no MAC table, no power and no configuration.
  // It is a coupler: whatever arrives on one leg leaves on every other leg, in
  // both directions. Modelling it as a switch would be wrong - a switch learns
  // and filters, a splitter cannot.
  isSplitter() { return String(this.spec.category || '') === 'splitter'; }

  // A tap is a one-way street with a copy: network ports pass the link's traffic
  // through untouched, monitor ports receive a duplicate and can never transmit back.
  // A passive tap has no software stack at all, so it cannot learn, filter or tag.
  isTap() { return String(this.spec.category || '') === 'tap'; }
  isPassiveTap() {
    if (!this.isTap()) return false;
    if (this.spec.passive === true) return true;
    return (this.spec.capabilities || []).length === 0;
  }
  // Does this box route *right now*? Two facts, and IOS keeps them apart: the capability is what the hardware can
  // do (the catalogue's `l3-forward`), and `ip routing` is the switch an operator turns off. A Catalyst 3560-class
  // box is sold with L3 forwarding and still leaves the factory in Layer 2 mode:
  //
  //   "By default, the switch is in Layer 2 switching mode and IP routing is disabled."
  //   - Catalyst 3560 Software Configuration Guide, Configuring IP Unicast Routing
  //     https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst3560/software/release/15-0_2_se/configuration/guide/scg3560/swiprout.html
  //
  // `config.ipRouting` holds only what an operator said (`null` = nothing said); the factory answer is asked of
  // `routingDefault()` below, so a board with no configuration in it cannot carry today's answer as if it were a
  // setting. Everything that used to ask `hasCap('l3-forward')` about forwarding asks this instead, and the four
  // answers - the routing table, the IPv6 router advertisements, the installed-route table and the data path -
  // come from the one place.

  // The state this platform leaves the factory in. Cisco documents it per family and the two families the
  // catalogue models in quantity answer in opposite directions:
  //
  //   router   - `ip routing` command reference, Command Default: "IP routing is enabled."
  //              https://www.cisco.com/c/en/us/td/docs/ios/iproute_pi/command/reference/iri_book/iri_pi1.html
  //   Catalyst - IP Routing Configuration Guide (Catalyst 9300, IOS XE), defaults table: "IP routing | Disabled."
  //              https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/26-x/configuration_guide/rtng/b_26x_rtng_9300_cg/configuring_ip_unicast_routing.html
  //              and the same sentence on the 3560: "the switch is in Layer 2 switching mode and IP routing is
  //              disabled."
  //
  // Only the Cisco L3 switches are flipped: 264 catalogue entries carry `l3-switch`, and the documented default
  // of a C9200 is not evidence for a Huawei S5720. Every other box answers `true`, which is what it answered
  // before the command existed - so this cannot change a device whose vendor never said.
  routingDefault() {
    if (this.vendor === 'cisco' && this.category === 'l3-switch') return false;
    return true;
  }
  ipRoutingEnabled() {
    const said = this.config ? this.config.ipRouting : null;
    return said === undefined || said === null ? this.routingDefault() : !!said;
  }
  isL3() { return this.hasCap('l3-forward') && this.ipRoutingEnabled(); }

  // MAC table for a given VLAN (VLAN 1 keeps the legacy flat map).
  // -- What the tables say ------------------------------------------------------------------------------
  //
  // The console has printed these rows since #1253-#1255: which port a MAC or a neighbour was learned on, and
  // whether that port can still carry a frame. The state payload published the raw maps instead - `mac` ->
  // `"1/1/1"`, `{"10.0.0.2": "02:.."}` - so a client was told an entry existed but not that it was stale, and
  // LLDP was not published at all. Same fault as the Routes table in #1300: the fact is computed in one place
  // (here) and read by every surface, so the sentences cannot drift.

  // "Is this port still somewhere a frame can go, and if not why" - the sentence every table appends to a row
  // whose port can no longer carry. `extra` is an additional reason that outranks the port state (`vlan mismatch`).
  portCarrierNote(port, topo, extra) {
    if (!port) return extra || '(gone)';
    const link = this.ifaceStatus(port, topo);
    // The `extra` reason is about this row (a MAC in a VLAN the port no longer carries), so it outranks the
    // port's own state - including `inactive`, which is also a way for a row to survive its port.
    if (link.status === 'up' || extra) return extra || '';
    // `administratively down` already says who did it; "shut down" after it would be the same fact twice.
    const why = (!link.reason || link.reason === 'shut down' || link.reason === link.status)
      ? link.status : link.status + ': ' + link.reason;
    return '(' + why + ')';
  }

  // `show mac address-table`, as data: every entry, the VLAN it belongs to, the port it points at, and the note
  // explaining why that port cannot be the way to it.
  macRows(topo, nowMs) {
    const vlanLib = require('./vlan');
    const lagLib = require('./lag.ts');
    // The rows are the rows at the instant asked. No instant means no ageing, which is what every caller got
    // before the table had timestamps (#1395).
    if (Number.isFinite(nowMs)) this.ageMacs(nowMs);
    const rows = [];
    const collect = function (vid, table) {
      for (const [mac, where] of table.entries()) {
        const at = (where && typeof where === 'object') ? where.atMs : null;
        rows.push({ vlan: vid, mac: mac, port: (where && typeof where === 'object') ? where.port : where, atMs: at });
      }
    };
    collect(1, this.macTable);
    for (const [vid, table] of (this.macTables || new Map()).entries()) {
      if (Number(vid) === 1) continue;
      collect(vid, table);
    }
    rows.sort(function (a, b) { return (a.vlan - b.vlan) || String(a.mac).localeCompare(String(b.mac)); });
    return rows.map(function (r) {
      const port = (r.port && typeof r.port === 'object') ? r.port : this.resolveIface(r.port);
      const name = port ? port.name : String(r.port);
      // A port that no longer carries this VLAN cannot be the way to a MAC in it, even while the port itself is
      // up: moving a port between VLANs is exactly how that happens (#1255).
      const mismatch = (port && vlanLib.classifyEgress(port.vlan, r.vlan).action === 'drop') ? '(vlan mismatch)' : '';
      // A frame that arrived on a bundle member is remembered against the *port-channel*, not the member. The
      // vendor states the rule for this table in as many words: "The show mac-address-table dynamic command
      // output for an EtherChannel interface changes the port number designation (for example, 5/7) to a port
      // group number (for example, Po80)" (Catalyst 4500 command reference), and a Catalyst 9000 table prints
      // `100 20bb.c05e.5318 DYNAMIC Po1` beside its physical-port rows. This row used to name whichever member
      // carried the frame, which is a fact about one frame and not about where the address is (see
      // research/mac-table-port-channel-name.md).
      //
      // A member that never negotiated is not in the bundle: it forwards as an ordinary port, so it is named as
      // one - the same rule the spanning tree groups ports by (simulator `_logicalPortName`). The physical port
      // stays on the row as `learnedOn`, because `show mac address-table interface <member>` still has to find
      // the entry and the carrier note is about the member, not about the bundle.
      const bundle = (port && typeof this.lagFor === 'function') ? this.lagFor(name) : null;
      const suspended = bundle ? lagLib.memberSuspension(this, name, topo) : null;
      const shown = (bundle && !suspended) ? lagLib.portChannelName(bundle.id) : name;
      // Seconds since the switch heard from this address, or null when nothing recorded when it did.
      const ageSec = (Number.isFinite(r.atMs) && Number.isFinite(nowMs))
        ? Math.max(0, Math.floor((nowMs - r.atMs) / 1000))
        : null;
      return { vlan: r.vlan, mac: r.mac, port: shown, learnedOn: name, age: ageSec,
        note: this.portCarrierNote(port, topo, mismatch) };
    }, this);
  }

  // `show arp`, as data: the neighbour, the port it was learned on, and whether that port still carries.
  arpRows(topo, nowMs) {
    // The rows are the rows at the instant asked. No instant means no ageing, which is what every caller got
    // before the table carried timestamps (#1397).
    if (Number.isFinite(nowMs)) this.ageArps(nowMs);
    const rows = [];
    for (const [ip, mac] of this.arp.entries()) {
      const portName = (this.arpPorts && this.arpPorts.get(ip)) || null;
      let port = '-';
      let note = '';
      if (portName) {
        const iface = this.resolveIface(portName);
        if (!iface) { port = portName; note = '(gone)'; }
        else {
          port = iface.name;
          // The reason travels with the status: "down" alone sends you looking for a cable when the cable is
          // fine and the far port is shut (#1253).
          note = this.portCarrierNote(iface, topo);
        }
      }
      // Minutes since this neighbour was last heard, or null when nothing recorded when it was: a fixture's entry
      // has no age, and inventing one would be worse than saying nothing (#1397).
      const at = this.arpSeenAt ? this.arpSeenAt.get(ip) : undefined;
      const age = (Number.isFinite(at) && Number.isFinite(nowMs)) ? Math.max(0, Math.floor((nowMs - at) / 60000)) : null;
      // A contested address travels with its row rather than in a second command: the table is where an operator
      // reads "who holds 10.0.0.10", and a single binding there is the claim this flag contradicts (#1473).
      const clash = this.arpConflictFor(ip);
      rows.push({ ip: ip, mac: mac, port: port, age: age, note: note, conflict: clash });
    }
    rows.sort(function (a, b) { return String(a.ip).localeCompare(String(b.ip)); });
    return rows;
  }

  // Record that a second hardware address answered for an address already in the table, on the same port.
  //
  // The table is keyed by address alone, so the second reply simply overwrote the first and nothing downstream
  // could tell: pings to that address then pass or fail depending on which box answered last, with no
  // configuration change and no error anywhere (#1473). This is the only place both answers exist, so the fact
  // is written down here. A reply heard on a *different* port is a different segment - two subnets may
  // legitimately reuse an address - so that is not a clash and records nothing.
  noteArpConflict(ip, mac, portName) {
    if (!ip || !mac) return null;
    const held = this.arp ? this.arp.get(ip) : null;
    if (!held || held === mac) return null;
    const priorPort = (this.arpPorts && this.arpPorts.get(ip)) || null;
    let port = portName === undefined || portName === null ? priorPort : String(portName);
    if (priorPort && port && priorPort !== port) return null;
    if (!this.arpConflicts) this.arpConflicts = new Map();
    const rec = this.arpConflicts.get(ip) || { macs: [], port: port || priorPort || null };
    if (rec.macs.indexOf(held) === -1) rec.macs.push(held);
    if (rec.macs.indexOf(mac) === -1) rec.macs.push(mac);
    if (!rec.port) rec.port = port || priorPort || null;
    this.arpConflicts.set(ip, rec);
    return rec;
  }

  arpConflictFor(ip) {
    if (!this.arpConflicts) return null;
    return this.arpConflicts.get(ip) || null;
  }

  // `show lldp`, as data: a neighbour is not "here" because it was once heard.
  //
  // A neighbour survives silence only as long as the TTL it advertised. IEEE 802.1AB's Time To Live TLV is "the
  // number of seconds that the recipient LLDP agent is to regard the information associated with this MSAP
  // identifier to be valid" (8.5.4), and a sender that stops announcing is dropped when it lapses; Cisco's
  // defaults are `lldp timer` 30 s and `lldp holdtime` 120 s, and IOS repeats that advertised number in the
  // `Hold-time` column of `show lldp neighbors` - the time *left*, counted down, is the detail view's
  // `Time remaining` field, which IOS prints instead of a hold time at all (research/lldp-hold-time-column.md).
  // This table had no instant at all, so a neighbour whose port was shut stayed listed for ever -
  // at any instant asked of it, five times its TTL later, it still named a device that had not announced itself
  // since. `nowMs` is the instant the question is asked at; when the caller has no clock, or the entry carries no
  // reception instant, the row is printed unaged rather than aged against a guess, which is the rule
  // `macLookup()` and `arpRows()` already follow (#1395, #1397).
  //
  // A TTL of 0 is 802.1AB's "this MSAP identifier is no longer valid", so that entry is dropped whatever the
  // clock says, and `ttl` is read as advertised rather than defaulted.
  lldpRows(topo, nowMs) {
    const rows = [];
    for (const [portName, nb] of this.lldp.entries()) {
      const seen = this.lldpSeenAt ? this.lldpSeenAt.get(portName) : undefined;
      const at = Number.isFinite(seen) ? seen : null;
      const ttlS = (nb && Number.isFinite(nb.ttl)) ? nb.ttl : LLDP_DEFAULT_TTL_S;
      if (ttlS <= 0) continue;                                    // withdrawn, not "never advertised"
      if (at !== null && Number.isFinite(nowMs) && (nowMs - at) > ttlS * 1000) continue;
      const iface = this.resolveIface(portName);
      rows.push({
        port: iface ? iface.name : portName,
        systemName: (nb && nb.systemName) || '?',
        portId: (nb && nb.portId) || '?',
        mgmtIp: (nb && nb.mgmtIp) || '-',
        // The letters the far end's System Capabilities TLV carried, as `show lldp neighbors` prints them. An
        // empty string is not a missing value: a neighbour that advertised no such TLV prints a blank cell.
        capabilities: (nb && typeof nb.capabilities === 'string') ? nb.capabilities : '',
        // How long the sender said the record is good for, and when it was heard, so a caller with a clock can
        // print what is left of it instead of a constant.
        holdTimeS: ttlS,
        heardAtMs: at,
        note: iface ? this.portCarrierNote(iface, topo) : '(gone)'
      });
    }
    // A neighbour table is read down the Local Intf column, and the box orders that column by the port,
    // not by the spelling: a capture with ten or more ports runs 9, 10, 11 ... (Cisco Nexus 3500 NX-API
    // CLI reference, `show lldp neighbors`, lists Eth1/9, Eth1/10, Eth1/11 ... Eth1/48; the Catalyst 1300
    // CLI guide runs gi1/0/1, gi1/0/2, gi1/0/3; Aruba's `show lldp neighbor` runs GE0/0/1, GE0/0/2).
    // `localeCompare` put `Gi1/0/10` above `Gi1/0/2` - string order, which no box prints and which on a
    // 24-port switch puts the tenth socket before the second. `comparePortNames` is the panel-order
    // comparator the PoE allocator already uses (run by run, numeric runs as numbers).
    //
    // The order is not a claim that every platform sorts: an IOS-XE ASR 920 sample groups its rows by
    // neighbour and prints Te0/2/6 before Te0/2/1, so IOS-XE evidently does not guarantee one. Where the
    // table *is* port-indexed, though, the order is the panel's, and no capture orders it as text.
    // research/show-lldp-neighbor-row-order.md has the captures and the counter-example.
    rows.sort(function (a, b) { return ifaceName.comparePortNames(a.port, b.port); });
    return rows;
  }

  // A learned MAC is not "here" for ever. Real switches age dynamic entries out after a few minutes of silence
  // (300 s is the usual default), and this table never did: `show mac address-table` listed an entry until the
  // port changed VLAN or the lab was reloaded, which is why the row had to carry a (vlan mismatch) note to say it
  // might be stale. The simulator has had an instant in milliseconds since convergence was modelled, so an entry
  // can be stamped with when it was seen and aged against the question being asked (#1395).
  //
  // An entry written without a timestamp - by a fixture, an imported lab, or an older caller - is not aged and
  // reports no age. That is the honest reading: nothing said when it was seen.
  learnMac(vid, mac, port, atMs) {
    if (!mac || !port) return null;
    const table = this.macTableFor(vid);
    const when = Number.isFinite(atMs) ? atMs : null;
    table.set(mac, { port: (port && typeof port === 'object') ? port.name : port, atMs: when });
    return table.get(mac);
  }

  // The port a MAC is reachable by, at an instant. An entry older than MAC_AGE_MS is not there at all - the
  // data plane must not send a frame to a port the table only remembers, or a host that moved would be
  // unreachable while the frame went to where it used to be.
  macLookup(vid, mac, nowMs) {
    const table = this.macTableFor(vid);
    const hit = table.get(mac);
    if (hit === undefined || hit === null) return null;
    const at = (hit && typeof hit === 'object') ? hit.atMs : null;
    const port = (hit && typeof hit === 'object') ? hit.port : hit;
    if (Number.isFinite(at) && Number.isFinite(nowMs) && (nowMs - at) > MAC_AGE_MS) return null;
    return (port && typeof port === 'object') ? port.name : port;
  }

  // Every dynamic entry older than the age is gone. Called by the report so a long run does not carry a table of
  // addresses nobody has spoken from since the first second.
  ageMacs(nowMs) {
    if (!Number.isFinite(nowMs)) return 0;
    let dropped = 0;
    const sweep = function (table) {
      if (!table || typeof table.keys !== 'function') return;
      for (const [mac, where] of [...table.entries()]) {
        const at = (where && typeof where === 'object') ? where.atMs : null;
        if (Number.isFinite(at) && (nowMs - at) > MAC_AGE_MS) { table.delete(mac); dropped++; }
      }
    };
    sweep(this.macTable);
    for (const table of (this.macTables || new Map()).values()) sweep(table);
    return dropped;
  }

  macTableFor(vid) {
    const v = Number(vid) || 1;
    if (v === 1) return this.macTable;
    let m = this.macTables.get(v);
    if (!m) { m = new Map(); this.macTables.set(v, m); }
    return m;
  }

  // Forget every MAC learned on one port, in every VLAN.
  //
  // Two things make a port stop being the way to an address, and both are the same rule: it left the set of
  // ports that carry frames. One is a membership change - a port moved to VLAN 20 cannot still lead to a MAC
  // it learned in VLAN 1, and `show mac address-table` went on listing it indefinitely (#1255). The other is
  // the port going down at all, which the table used to treat as no event whatsoever: an entry learned on a
  // shut port stayed until the 300 s ageing timer expired, and one written on a port after the cable was
  // pulled stayed for ever. A real switch removes the dynamic entries the moment the port goes down rather
  // than waiting out ageing (research/mac-table-link-down-flush.md) - 802.1D's filtering database is told to
  // remove all entries for a Port that leaves the active topology (17.19.7), and Aruba states the observable
  // in one line: a dynamically learned address is removed "if the entry ages out, the link goes down, or the
  // system resets".
  flushMacsOnPort(portName) {
    if (!portName) return 0;
    const name = (function (self, x) {
      const port = self.resolveIface(x);
      return port ? port.name : String(x);
    })(this, portName);
    let dropped = 0;
    const sweep = function (table) {
      if (!table || typeof table.keys !== 'function') return;
      for (const [mac, where] of [...table.entries()]) {
        // An entry is `{ port, atMs }` now; `.name` is tolerated because an interface object is also written
        // here by some callers, and a flush that matched neither would silently drop nothing (#1395).
        const at = (where && typeof where === 'object') ? (where.port || where.name) : where;
        const atName = (at && typeof at === 'object') ? at.name : at;
        if (atName === name) { table.delete(mac); dropped++; }
      }
    };
    sweep(this.macTable);
    for (const table of (this.macTables || new Map()).values()) sweep(table);
    return dropped;
  }

  // Every MAC learned in one VLAN, gone. The VLAN is no longer in the database, so no entry that names it is
  // true, and a table that kept them would point at ports that have nothing to forward in.
  flushMacsOnVlan(vid) {
    const v = Number(vid);
    if (!Number.isInteger(v) || !this.macTables || !this.macTables.has(v)) return 0;
    const dropped = this.macTables.get(v).size;
    this.macTables.delete(v);
    return dropped;
  }

  // The LAG group a port belongs to, or null.
  lagFor(ifaceName) {
    const lags = this.config.lags || {};
    for (const id of Object.keys(lags)) {
      const lag = lags[id] || {};
      if ((lag.members || []).indexOf(ifaceName) !== -1) {
        return { id: id, mode: lag.mode, hashPolicy: lag.hashPolicy, members: lag.members };
      }
    }
    return null;
  }

  // Total PoE draw currently sourced by this device (watts).
  poeDraw() {
    let w = 0;
    for (const iface of this.interfaces.values()) {
      if (!iface.peer) continue;
      if (!iface.poeOut) continue;
      w += iface.poeOut;
    }
    return w;
  }

  // Determine the egress interface + next-hop IP for a destination.
  // Returns { iface, via, type, prefix } or null.
  // Longest prefix wins; equal-length prefixes are broken by administrative
  // distance (connected 0, static 1, eBGP 20, OSPF 110, iBGP 200, default 254).
  routeTo(dstIp) {
    let best = null;

    function better(prefix, ad) {
      if (!best) return true;
      if (prefix !== best.prefix) return prefix > best.prefix;
      return ad < (best.ad === undefined ? 255 : best.ad);
    }

    // 1. connected subnets
    for (const iface of this.activeInterfaces()) {
      if (iface.ip && iface.mask && net.sameSubnet(dstIp, iface.ip, iface.mask)) {
        const prefix = net.prefixOf(iface.mask);
        if (better(prefix, 0)) {
          best = { iface: iface.name, via: dstIp, type: 'connected', prefix: prefix, ad: 0 };
        }
      }
    }

    // 2. static routes
    for (const r of (this.config.routes || [])) {
      if (net.ipInSubnet(dstIp, r.dest, r.mask)) {
        const prefix = net.prefixOf(r.mask);
        const ad = Device.routeDistance({ type: 'static', distance: r.distance });
        // "Routes with a distance value of 255 are not installed in the routing table" (Cisco IOS IP Routing:
        // Protocol-Independent Command Reference, `distance`). A route configured that way is kept - it is in
        // the file and in the table's candidate list - but traffic never goes by it.
        if (ad >= 255) continue;
        if (better(prefix, ad)) {
          best = {
            iface: r.iface || null,
            via: r.gw || dstIp, // on-link if no gateway given
            type: 'static',
            prefix: prefix,
            ad: ad
          };
        }
      }
    }

    // 3. BGP-learned routes (eBGP 20, iBGP 200)
    for (const r of (this.bgpRoutes || [])) {
      if (net.ipInSubnet(dstIp, r.dest, r.mask)) {
        const prefix = net.prefixOf(r.mask);
        const ad = r.ad || 200;
        if (better(prefix, ad)) {
          best = {
            iface: r.iface || null,
            via: r.nextHop || dstIp,
            type: 'bgp',
            prefix: prefix,
            ad: ad,
            asPath: r.asPath,
            peerAs: r.peerAs
          };
        }
      }
    }

    // 4. OSPF-learned routes
    for (const r of (this.ospfRoutes || [])) {
      if (net.ipInSubnet(dstIp, r.dest, r.mask)) {
        const prefix = net.prefixOf(r.mask);
        if (better(prefix, 110)) {
          best = {
            iface: r.iface || null,
            via: r.nextHop || dstIp,
            type: 'ospf',
            prefix: prefix,
            cost: r.cost,
            ad: 110
          };
        }
      }
    }

    // 5. A default handed out by DHCP to a box that routes. This is not `ip default-gateway`: a DHCP client
    // installs the lease's router as a *default route* at administrative distance 254, which a box shows as
    // `S*  0.0.0.0/0 [254/0] via <router>` and which is absent from the running-config because a lease put it
    // there. Kept apart from `config.defaultGateway` (the typed command, inert while routing is on) so a router
    // with `ip address dhcp` still reaches off-subnet hosts.
    if (!best && this.isL3() && this.dhcpGateway) {
      best = { iface: null, via: this.dhcpGateway, type: 'static', prefix: 0, ad: 254 };
    }

    // 6. default gateway (hosts / L2 switches - `ip default-gateway` is scoped to "when IP routing is
    // disabled"; on a routing box it is retained in the configuration and steers nothing, so a destination with
    // no route is unreachable rather than sent to a gateway the box does not use).
    if (!best && this.config.defaultGateway && !this.isL3()) {
      best = { iface: null, via: this.config.defaultGateway, type: 'default', prefix: 0, ad: 254 };
    }

    return best;
  }

  // --- IPv6 -------------------------------------------------------------

  // Global IPv6 addresses configured on this device. `autoconfig` marks the ones
  // that came from a router advertisement rather than from a human, so `show` can
  // tell "the host configured itself" apart from "someone typed this in".
  ip6Addrs() {
    const out = [];
    const map = this.config.ip6 || {};
    for (const name of Object.keys(map)) {
      const iface = this.interfaces.get(name);
      if (!iface || !iface.enabled) continue;
      out.push({
        iface: iface, name: name,
        addr: map[name].addr, prefix: map[name].prefix,
        autoconfig: !!map[name].autoconfig,
        from: map[name].from || null
      });
    }
    return out;
  }

  // Every interface has a link-local address derived from its MAC (EUI-64),
  // exactly as a real IPv6 host does.
  linkLocal6(iface) {
    return require('./ipv6').linkLocalFromMac(iface.mac);
  }

  // Does this device own the given IPv6 address (global or link-local)?
  interfaceWithIp6(addr) {
    for (const e of this.ip6Addrs()) {
      if (e.addr === addr) return e.iface;
    }
    for (const iface of this.activeInterfaces()) {
      if (this.linkLocal6(iface) === addr) return iface;
    }
    return null;
  }

  // IPv6 routing: on-link prefixes, then static routes, then default gateway.
  route6To(dstIp6) {
    const v6 = require('./ipv6');
    let best = null;

    for (const e of this.ip6Addrs()) {
      if (v6.prefixContains6(e.addr + '/' + e.prefix, dstIp6)) {
        best = { iface: e.name, via: dstIp6, type: 'connected', prefix: e.prefix };
      }
    }
    for (const r of (this.config.routes6 || [])) {
      if (v6.prefixContains6(r.dest + '/' + r.prefix, dstIp6)) {
        if (!best || r.prefix > best.prefix) {
          best = { iface: r.iface || null, via: r.nextHop || dstIp6, type: 'static6', prefix: r.prefix };
        }
      }
    }
    if (!best && this.config.gateway6) {
      best = {
        iface: this.config.gateway6Iface || null,
        via: this.config.gateway6,
        type: 'default6',
        prefix: 0
      };
    }
    return best;
  }

  // Egress interface for a next-hop IPv6 address.
  egressFor6(nextHop6) {
    const v6 = require('./ipv6');
    for (const e of this.ip6Addrs()) {
      if (v6.prefixContains6(e.addr + '/' + e.prefix, nextHop6)) return e.iface;
    }
    for (const iface of this.activeInterfaces()) {
      if (this.linkLocal6(iface) === nextHop6) return iface;
    }
    return null;
  }

  // Resolve the concrete egress interface when only a gateway IP is known.
  egressFor(nextHopIp) {
    for (const iface of this.activeInterfaces()) {
      if (iface.ip && iface.mask && net.sameSubnet(nextHopIp, iface.ip, iface.mask)) {
        return iface;
      }
    }
    return null;
  }

  // The port a next hop would leave by if it could, whether or not it can carry anything.
  //
  // `egressFor()` only looks at ports that are up, so a shut port's subnet answers "no interface" - which is a
  // different story from "no interface at all", and the two send a reader to different places (configure the
  // routing, or bring the port up). Asked by the route table and by the forwarding path's drop reason (#1439).
  egressCandidateFor(nextHopIp) {
    for (const iface of this.interfaces.values()) {
      if (iface.ip && iface.mask && net.sameSubnet(nextHopIp, iface.ip, iface.mask)) {
        return iface;
      }
    }
    return null;
  }

  // The administrative distance of a route source, in one place: `show ip route` prints it, its
  // "Gateway of last resort" line sorts by it, and the inspector's table shows it (#1301). Two copies of this
  // would drift the moment a source is added.
  static routeDistance(r) {
    if (!r) return 1;
    if (r.type === 'connected') return 0;
    // The box's own address is a host route at distance 0, the same distance as the connected route it sits
    // beside: Cisco's note on local routes says so in one sentence - "The local routes have the administrative
    // distance of 0. This is the same adminstrative distance as connected routes" - and adds the one thing that
    // does not follow the number: "when you configure redistributed connected under any routing process, the
    // connected routes are redistributed, but the local routes are not"
    // (https://www.cisco.com/c/en/us/support/docs/ip/ip-routing/116264-technote-ios-00.html). Nothing here
    // redistributes, so only the distance is read; research/local-route-in-show-ip-route.md has the rest.
    if (r.type === 'local') return 0;
    // A static route carries the distance it was configured with (`ip route ... <1-255>`), and the vendor's
    // default of 1 when nobody typed one. Reading it from the route rather than returning 1 is what makes a
    // floating static float: two routes to one prefix are compared by this number, so the backup at 200 loses
    // to the primary at 1 and only wins when the primary is gone (research/static-route-distance.md).
    if (r.type === 'static') {
      const ad = Number(r.distance);
      return (Number.isFinite(ad) && ad >= 1 && ad <= 255) ? ad : 1;
    }
    if (r.type === 'ospf') return 110;
    if (r.type === 'bgp') return (r.ad === undefined || r.ad === null) ? 200 : r.ad;
    if (r.type === 'default') return 254;
    return 1;
  }

  // Why a row in the route table cannot carry a packet, in the sentence the console prints - and the same
  // sentence the inspector shows, because a route table that reads healthy while every packet to that prefix is
  // dropped sends the operator looking for a host instead of at the wire (#1271, #1301).
  //
  // Two different faults, deliberately kept apart:
  //   * the egress cannot carry a frame (shut, no cable, peer shut, link down) - the route is unusable;
  //   * an interface-only static has no next hop at all, and works only if the far side proxies ARP for the
  //     destination - that is a caveat, not a fault, so the row stays usable.
  routeNote(row, topo) {
    if (!row) return { note: '', unusable: false };
    const carry = (iface) => {
      if (!iface) return null;
      const link = this.ifaceStatus(iface, topo);
      if (link.status === 'up') return '';
      const why = (!link.reason || link.reason === 'shut down' || link.reason === link.status)
        ? link.status : link.status + ': ' + link.reason;
      return '(' + why + ')';
    };
    // The local route is the address the connected route's subnet holds, so its fate is that port's fate: one
    // cable pulled and the box withdraws both rows.
    if (row.type === 'connected' || row.type === 'local') {
      const iface = row.iface && row.iface !== '-' ? this.interfaces.get(row.iface) : null;
      const why = iface ? carry(iface) : '(gone)';
      return { note: why || '', unusable: !!why };
    }
    if (row.type === 'static' && (row.gw === '-' || row.gw == null)) {
      // No next hop: the packet is ARPed for on the segment. Worth saying, but the row still works where the
      // far side proxies.
      const why = row.iface && row.iface !== '-' ? carry(this.interfaces.get(row.iface)) : '';
      return {
        note: ['(no next hop: ARP for the destination on that segment)', why].filter(Boolean).join('  '),
        unusable: !!why
      };
    }
    const explicit = row.iface && row.iface !== '-';
    const egress = explicit ? this.interfaces.get(row.iface) : this.egressFor(row.gw);
    // A next hop no interface is on the subnet of means there is nowhere to put the packet, however healthy the
    // rest of the box is. This used to fall through to "no problem": `egress` was null, `why` stayed empty, and
    // `S 192.168.50.0/24 [1/0] via 172.16.9.1` read as an installed route on a router holding only 10.0.0.1/24 -
    // while the data plane answered "no usable egress interface" for the same prefix. One table, two verdicts, and
    // the printed one said the route was fine (#1439).
    if (!egress) {
      // The subnet may still be held by a port that cannot carry - `egressFor()` only looks at ports that are up,
      // so a shut port reads as "no interface", which is a different story and points at a different fix.
      const holder = explicit ? null : this.egressCandidateFor(row.gw);
      if (holder) {
        const why = carry(holder);
        return {
          note: '(next hop ' + row.gw + ' would leave by ' + holder.name + ', which cannot carry' +
            (why ? ': ' + why.replace(/^\(/, '').replace(/\)$/, '') : '') + ')',
          unusable: true
        };
      }
      return {
        note: explicit ? '(gone: ' + row.iface + ' is not a port on this device)'
          : '(no interface on the subnet of next hop ' + row.gw + ')',
        unusable: true
      };
    }
    const why = carry(egress);
    return { note: why || '', unusable: !!why };
  }

  // Connected + static routes as display rows, annotated so that every surface prints the same thing about
  // them: the code (`S*` for a candidate default), the distance, and the reason a row cannot be used.
  routesTable(topo) {
    const rows = [];
    for (const iface of this.activeInterfaces()) {
      if (iface.ip && iface.mask) {
        rows.push({
          code: 'C', dest: net.intToIp(net.networkOf(iface.ip, iface.mask)),
          mask: iface.mask, gw: '-', iface: iface.name, type: 'connected'
        });
        // Two rows, not one: the box installs the subnet AND its own address. A router with
        // `ip address 10.1.1.1 255.255.255.252` on Ethernet0/0 prints
        //
        //     C        10.1.1.0/30 is directly connected, Ethernet0/0
        //     L        10.1.1.1/32 is directly connected, Ethernet0/0
        //
        // - the second is a local host route, distance 0, whose only job is to be a receive entry for the
        // address the box owns, so a packet for it is punted to the router instead of being forwarded to a
        // neighbour that happens to advertise a longer prefix. Cisco's note on local host routes states the
        // rule and both rows: "For each IPv4 and IPv6 address, Cisco IOS installs host routes in the respective
        // routing tables" (https://www.cisco.com/c/en/us/support/docs/ip/ip-routing/116264-technote-ios-00.html,
        // IOS 15.0(1)S). This console printed only the connected row, so the address a reader had just typed
        // was missing from the table they were told to check it in, and `ping 10.1.1.1` succeeded with no row
        // that explains why. research/local-route-in-show-ip-route.md records the page and what is open.
        //
        // Not when the mask is already a /32: the same page's next section says an address configured that way
        // "appears in the routing table only as connected (it has the C flag)" - one row, code C, which the
        // loopback case prints today. Two rows for one prefix would be the invented shape.
        // (`prefixOf()` rather than a string compare, so a mask stored as `/32`, `32` or `255.255.255.255` -
        // all three are masks this engine accepts from a spec - reads the same way.)
        if (net.prefixOf(iface.mask) !== 32) {
          rows.push({
            code: 'L', dest: iface.ip, mask: '255.255.255.255',
            gw: '-', iface: iface.name, type: 'local'
          });
        }
      }
    }
    for (const r of (this.config.routes || [])) {
      rows.push({
        code: 'S', dest: r.dest, mask: r.mask,
        gw: r.gw || '-', iface: r.iface || '-', type: 'static',
        // The distance the route was configured with, so `routeDistance()` (and every surface reading it)
        // prices this row the way the data plane does.
        distance: r.distance
      });
    }
    for (const r of (this.ospfRoutes || [])) {
      rows.push({
        code: 'O', dest: r.dest, mask: r.mask,
        gw: r.nextHop || '-', iface: r.iface || '-', type: 'ospf',
        // The metric is the OSPF cost of the path to the network - the number a device prints as the
        // second half of `[110/n]` - not the administrative distance beside it (#fidelity: show ip route).
        metric: Number(r.cost) || 0
      });
    }
    for (const r of (this.bgpRoutes || [])) {
      rows.push({
        code: 'B', dest: r.dest, mask: r.mask,
        gw: r.nextHop || '-', iface: r.iface || '-', type: 'bgp',
        ad: r.ad, asPath: r.asPath
      });
    }
    // `ip default-gateway` is a *host* default, not a route: the vendor's own guide scopes it to "when IP
    // routing is disabled on a device" (Cisco IOS IP Routing: Protocol-Independent Configuration Guide, 16.11,
    // "Default Routes"), and the Catalyst 3750 configuration guide's table lists the feature as "IP default
    // gateway - Disabled" with the step "define a default gateway (router) when IP routing is disabled". On a box
    // that routes, the command is accepted and kept in the running-config, but it installs no route and no packet
    // leaves by it - operators hit this as "ip routing broke my default gateway"
    // (https://community.cisco.com/t5/routing/ip-routing-command-on-a-layer-2-switch/td-p/582837: "While the ip
    // default-gateway will be retained in the configuration the only time that it will be used is when ip routing
    // is disabled"). This console printed `S* 0.0.0.0/0 [254/0] via <gw>` for the command on a routing box - a row
    // no box produces, above the line "Gateway of last resort is not set" that contradicted it. The row appears
    // only while routing is off, where the gateway is what an L2 box or a host forwards by.
    if (this.config.defaultGateway && !this.isL3()) {
      rows.push({ code: 'S', dest: '0.0.0.0', mask: '0.0.0.0', gw: this.config.defaultGateway, iface: '-', type: 'default' });
    }
    // The lease's router, on a box that routes: `S*  0.0.0.0/0 [254/0] via <router>`, the row a DHCP client
    // installs and the reason such a line is missing from the running-config (nothing typed it).
    if (this.isL3() && this.dhcpGateway) {
      rows.push({ code: 'S', dest: '0.0.0.0', mask: '0.0.0.0', gw: this.dhcpGateway, iface: '-', type: 'static', distance: 254 });
    }
    // Annotate in one pass, so a row cannot reach a surface without its verdict. `checked` says whether the
    // verdict could be computed at all: without a topology there is no cable state, and a row that reports
    // "usable" because nobody looked is the guess that produced #1299. Surfaces print `note` and honour
    // `unusable`; a caller that passes no topology gets `checked: false` and should say so rather than imply
    // the route was examined.
    for (const row of rows) {
      // The asterisk is the device's mark for a candidate default, and it belongs to the *prefix*, not to the
      // row's origin: a static route to 0.0.0.0/0 is `S*` on every IOS that prints the legend `* - candidate
      // default`, and so is a default learned by a protocol (`D*EX 0.0.0.0/0`, `O*E2 0.0.0.0/0`). This console
      // keyed the star on the one row it had invented - the configured gateway - so the route an operator
      // actually types, `ip route 0.0.0.0 0.0.0.0 <next hop>`, printed as a plain `S` beside it
      // (research/show-ip-route-candidate-default.md).
      //
      // Every 0.0.0.0/0 row is starred, which is what the legend says: Cisco's own gateway-of-last-resort note
      // lists `S* 0.0.0.0/0` and `S* 192.168.1.0/24` in the same table, so "candidate" is not a one-per-box
      // title and not a mark for the loser. What separates two defaults is what separates any two routes:
      // the distance in the brackets.
      row.candidateDefault = row.dest === '0.0.0.0' && row.mask === '0.0.0.0';
      row.displayCode = row.candidateDefault ? row.code + '*' : row.code;
      // Which rows the device prints as a directly connected NETWORK rather than as a next hop. A connected
      // route is one, and so is a static route whose next hop is only an interface
      // (`ip route <prefix> <mask> <interface>`): IOS says `S 192.168.2.0/24 is directly connected,
      // GigabitEthernet0/1`, with no bracket and no `via`, because "the router considers each of the hosts
      // within the range of the route to be directly connected through that interface" (Cisco IOS IP Routing:
      // Protocol-Independent Command Reference, `ip route`). The flag is computed here, in the one function
      // both surfaces read, so the console and the inspector cannot disagree about which rows take that shape
      // (research/show-ip-route-static-via-interface.md).
      // A local row is the address itself, and the box prints it in the same shape as the connected row above
      // it: `L 10.1.1.1/32 is directly connected, Ethernet0/0` - not with a next hop and a bracket
      // (https://www.cisco.com/c/en/us/support/docs/ip/ip-routing/116264-technote-ios-00.html).
      row.directlyConnected = row.type === 'connected' || row.type === 'local' ||
        (row.type === 'static' && (row.gw === '-' || row.gw == null) &&
          !!row.iface && row.iface !== '-');
      // The interface as the table spells it, and the row is a sentence rather than a cell: every published
      // `show ip route` sample prints the type word out - `... is directly connected, GigabitEthernet0/0`
      // (Cisco doc 16448, IOS 15M), `... via 10.119.254.6, 0:01:00, Ethernet2` (the command reference) - while
      // this console printed the panel's short name (`Fa0/0`, `Gi0/0/0`), a spelling no box writes here. The
      // stored `iface` stays the panel name because it is the key every lookup uses (`routeTo()`, the
      // inspector's port links); only the printed cell is expanded, through the same `displayName()` the
      // `show ip interface brief` row uses. Both surfaces read this field, so the console and the inspector
      // cannot disagree about what the box would print (research/show-ip-route-interface-spelling.md).
      row.ifaceDisplay = (row.iface && row.iface !== '-') ? displayName(row.iface) : null;
      row.distance = Device.routeDistance(row);
      // Every row carries a metric, because the bracket prints one for every row: a static, connected or
      // BGP route is 0 (no protocol here computes a cost for it), an O route carries its OSPF cost.
      if (row.metric === undefined || row.metric === null || !Number.isFinite(Number(row.metric))) row.metric = 0;
      else row.metric = Number(row.metric);
    }

    // One prefix, one installed route (#1407).
    //
    // The table used to print every candidate it held, so a BGP route for a subnet the box is *directly
    // connected to* appeared beside the connected route as an equal:
    //
    //     C   10.0.12.0/24 is directly connected, Gi0
    //     B   10.0.12.0/24 [20/0] via 10.0.12.2  Gi0
    //
    // Two rows for one destination, and only one of them can be installed. `routeTo()` - the thing that
    // actually forwards - has always chosen by longest prefix then lowest distance, so the engine knew the
    // answer and the report did not say it. A received route is not deleted from the table (dropping it would
    // hide what the peer sent); it is marked, with the row that beat it named.
    const groups = new Map();
    for (const row of rows) {
      const key = row.dest + '/' + row.mask;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    for (const group of groups.values()) {
      let best = group[0];
      for (const row of group) {
        // Strictly lower wins; a tie keeps the earlier row, which is the order routeTo() tries them in
        // (connected, static, BGP, OSPF). Nothing here invents a preference the data plane does not have.
        if (row.distance < best.distance) best = row;
      }
      for (const row of group) {
        row.installed = row === best;
        if (row !== best) row.shadowedBy = { code: best.displayCode, distance: best.distance, iface: best.iface };
      }
      // A distance-255 route is never installed, even when it is the only candidate: the vendor's rule for
      // that number is "not installed in the routing table", not "least preferred" (#fidelity: ip route).
      if (best && best.distance >= 255) best.installed = false;
    }

    for (const row of rows) {
      const verdict = this.routeNote(row, topo);
      // Two different facts, kept apart on purpose. `note` means "this row cannot carry a packet" and drives
      // the fault styling; `shadow` means "this row is fine, but another route for the same prefix wins". Folding
      // them into one string made a perfectly healthy candidate default read as a fault, which is what
      // `test/routes-agreement.test.js` caught.
      //
      // The sentence has to name the reason the row is not installed, and a tie has no price to name (#1793).
      // `show ip route` prints `[1/0]` on both rows of a tie, so "has distance 1" about the winner repeats the
      // number the reader is already looking at and explains nothing: the two rows were separated by their
      // order alone, because this model installs one route per prefix and has no ECMP (`docs/SIMULATION.md`,
      // "No ECMP. One best route, one egress port."). Only an *equal* distance takes that branch - a strictly
      // lower distance is a real reason, and its sentence is pinned from two suites.
      let shadow = '';
      if (row.installed === false) {
        if (row.shadowedBy && row.shadowedBy.distance < row.distance) {
          shadow = '(not installed: the ' + row.shadowedBy.code + ' route for this prefix has distance ' +
            row.shadowedBy.distance + ')';
        } else if (row.distance >= 255) {
          // Ahead of the tie branch on purpose: a 255 row is never installed, so "the one the table keeps" about
          // its equal-distance sibling would describe a route the table does not keep either.
          shadow = '(not installed: a route with administrative distance 255 is never installed)';
        } else if (row.shadowedBy) {
          shadow = '(not installed: no ECMP - the ' + row.shadowedBy.code +
            ' route for this prefix is the one the table keeps)';
        }
      }
      row.shadow = shadow;
      row.note = verdict.note;
      row.unusable = verdict.unusable;
      row.checked = !!topo;
    }

    // The order the box prints the table in (#fidelity: show ip route row order).
    //
    // The rows leave this function in the order they were built - every connected/local pair in interface
    // order, then every configured static in the order it was typed, then OSPF, then BGP - so the console
    // grouped the table by CODE. A box does not: it prints the routing table in the order the table holds
    // its network entries, and the code is a letter in front of a row, not a section of the view.
    //
    // Cisco's own answer to "is the default route looked at first or last?" carries the measurement: in
    // 12.4T the display followed the hash table inside each classful network ("C 1.0.1.0, C 1.0.0.0,
    // C 1.0.3.0, C 1.0.2.0 ..."), and "In IOS 15.x ... the routing table is automatically displayed in the
    // increasing order of all network entries", shown with 1.0.0.0/24 ... 1.0.7.0/24, then 172.19.x,
    // 172.20.x, 192.168.0.0/25, 192.168.0.128/25. The same thread states what the order is NOT: it has no
    // bearing on lookup ("the default route ... is always tried as the very last routing table entry").
    // https://community.cisco.com/t5/routing/is-the-default-route-looked-at-first-or-last/td-p/2661554
    //
    // A classful-era capture shows the other half - the code is not a grouping key even when the table is
    // ordered by major network: `S 172.16.1.0 [1/0] via 172.16.2.2` is printed ABOVE the two connected rows
    // for 172.16.2.0 and 172.16.3.0 it sits between by address (US CyberPatriot, "Complex Networks using
    // static routes", R1). And Cisco's gateway-of-last-resort note prints `S* 0.0.0.0/0` as the first row
    // under the gateway sentence on IOS 15M, which is the same rule: 0.0.0.0 is the lowest network entry.
    //
    // Key: the network address as one 32-bit number, then the prefix length for two rows that share an
    // address (10.0.0.0/8 beside 10.0.0.0/16). The trie a box walks prints a parent before its children,
    // so the shorter mask comes first; that half is inferred from the structure rather than read off a
    // capture, and research/show-ip-route-row-order.md records it as the open point. The sort is stable,
    // so two rows for the SAME prefix keep the order the tie-break above just decided.
    const sortKey = function (row) {
      try {
        return { addr: net.ipToInt(row.dest), len: net.prefixOf(row.mask) };
      } catch (e) {
        // A destination that is not a dotted quad cannot be placed on the number line; it goes last rather
        // than turning a view into a thrown error.
        return { addr: Infinity, len: 32 };
      }
    };
    rows.sort(function (a, b) {
      const ka = sortKey(a), kb = sortKey(b);
      if (ka.addr !== kb.addr) return ka.addr < kb.addr ? -1 : 1;
      return ka.len - kb.len;
    });
    return rows;
  }

  serialize() {
    // The interface map below runs in a callback, so the device reference has to be
    // captured: `this` is not the device inside it.
    const self = this;
    const out = {
      id: this.id,
      vendor: this.vendor,
      model: this.model,
      label: this.label,
      category: this.category,
      color: this.color,
      icon: this.icon,
      capabilities: this.capabilities,
      name: this.name,
      poeBudget: this.poeBudget,
      config: {
        hostname: this.config.hostname,
        defaultGateway: this.config.defaultGateway,
        routes: this.config.routes.slice(),
        motd: this.config.motd,
        vlans: Object.assign({}, this.config.vlans),
        lags: JSON.parse(JSON.stringify(this.config.lags)),
        acls: JSON.parse(JSON.stringify(this.config.acls)),
        ospf: this.config.ospf ? JSON.parse(JSON.stringify(this.config.ospf)) : null,
        dnsServers: (this.config.dnsServers || []).slice(),
        dnsZones: JSON.parse(JSON.stringify(this.config.dnsZones || [])),
        bgp: this.config.bgp ? JSON.parse(JSON.stringify(this.config.bgp)) : null,
        ip6: JSON.parse(JSON.stringify(this.config.ip6 || {})),
        routes6: JSON.parse(JSON.stringify(this.config.routes6 || [])),
        gateway6: this.config.gateway6 || null,
        gateway6Iface: this.config.gateway6Iface || null,
        // Provenance travels with the value: a reopened lab whose gateway came from an advertisement must not start
        // printing it as a configured line (#1463).
        gateway6Learned: this.config.gateway6Learned ? true : undefined,
        ra: this.config.ra ? JSON.parse(JSON.stringify(this.config.ra)) : null,
        scionAs: this.config.scionAs || null
      },
      interfaces: Array.from(this.interfaces.values()).map(function (i) {
        // A port is written once and read back as itself, but an unset optional field is not a fact worth a line in
        // every board: `maxRangeM`, `comboWith` and `comboRole` are added below only when they hold something.
        const doc = {
          name: i.name, type: i.type, speed: i.speed,
          // The hardware address. It was the one field of a port the document never carried, so a board that said
          // `00:1b:21:aa:bb:cc` came back with a freshly invented `02:00:...`: an importer could read a real
          // switch's address table and had nowhere to put it (#1521).
          //
          // A subinterface states none: it has no address of its own, it borrows its parent's (`Topology._assignMacs`),
          // and writing the parent's address onto the child would be two ports claiming one. Undefined is dropped by
          // `JSON.stringify`, which is how a port that somehow has no address keeps the document it had.
          mac: i.parent ? undefined : (i.mac || undefined),
          ip: i.ip, mask: i.mask, enabled: i.enabled,
          dhcp: i.dhcp, description: i.description,
          // 'ipv6 address autoconfig' - the interface is waiting for a router
          autoconfig: !!i.autoconfig,
          // physical hardware (so the UI can render cages/media without re-deriving)
          cage: i.hardware.cage,
          media: i.hardware.media,
          speedCaps: i.hardware.speedCaps,
          poeOut: i.hardware.poeOut,
          poeIn: i.hardware.poeIn,
          // The two hardware facts that are *computed* rather than read off the cage, and were therefore the
          // two that did not survive a save: a 115.2 kbps console came back believing it could do 1 Gbps, and
          // 1,499 ports that declared their own PoE came back looking as if the engine had guessed it (#1321).
          maxSpeedMbps: i.hardware.maxSpeedMbps,
          poeOutDeclared: i.hardware.poeOutDeclared,
          // Whether `media` above is the modules fitted in this port or just what its cage could hold (#1514).
          // Written only when the spec named them - the same optional-field rule as the rest of this block -
          // so a document that says nothing about it reads back as the empty slot it describes.
          mediaDeclared: i.hardware.mediaDeclared === true ? true : undefined,
          duplex: i.duplex,
          // Written only when it differs from the default, for the same optional-field reason as the
          // hardware keys above: a fresh port must not grow a key, and a saved `duplex half` must come
          // back half (research/interface-duplex-when-link-down.md).
          duplexMode: (i.duplexMode && i.duplexMode !== 'auto') ? i.duplexMode : undefined,
          vlan: (function () {
            // The voice VLAN is written only when it is set, for the same reason the optional hardware fields
            // above are: a board should not grow a `voiceVlan: null` line on every port in the catalogue. It is
            // written at all because before this a saved lab came back with its voice VLANs gone (#1368).
            const out = {
              mode: i.vlan.mode,
              accessVlan: i.vlan.accessVlan,
              nativeVlan: i.vlan.nativeVlan,
              allowedVlans: i.vlan.allowedVlans
            };
            // Written only when the operator chose the mode, for the same optional-field reason as the voice
            // VLAN below: a lab must come back with the same running-config, and a port at the factory mode
            // must not grow a line in the document that would print one.
            if (i.vlan.modeSet === true) out.modeSet = true;
            if (i.vlan.voiceVlan !== null && i.vlan.voiceVlan !== undefined) {
              out.voiceVlan = i.vlan.voiceVlan;
            }
            return out;
          })(),
          lagId: i.lagId,
          // port role: a dual-purpose cage can be WAN or LAN, and a bridge group
          // tells the UI which ports share one switch chip and therefore one address
          role: i.role || null,
          dualRole: i.dualRole || null,
          bridgeGroup: i.bridgeGroup || null,
          // What announced itself on this port, learned from an LLDP frame that
          // actually crossed the link. null until something is cabled and speaks.
          lldp: self.lldp.get(i.name) || null,
          // router subinterface (null for physical ports)
          parent: i.parent || null,
          encapVid: i.encapVid || null
        };
        // The native word, written only when it is set: a board should not grow `encapNative: false` on every
        // physical port, and a subinterface saved without it must come back tagged.
        if (i.encapNative) doc.encapNative = true;
        // A combo port shares one cage with its sibling: cabling either half occupies it. Without these the pair
        // came back as two independent ports and the "only one half" rule stopped applying (#1321).
        // `ip nat inside` / `ip nat outside`: which side of the translation this port is on. Written only when
        // set, like every other optional port fact - a board should not grow a `natRole: null` line on every
        // port in the catalogue (#1391).
        if (i.natRole) doc.natRole = i.natRole;
        if (i.comboWith) doc.comboWith = i.comboWith;
        if (i.comboRole) doc.comboRole = i.comboRole;
        // The operator's line rate, when it has been forced with `speed <mbps>`. `duplex` is written above
        // unconditionally because it is always a value; this one is optional by the same rule as `natRole` - a
        // port negotiating its own rate should not grow a `speedMbps: null` line - but when it *is* set the save
        // has to carry it. It did not: a lab saved with `speed 100` came back at the hardware rate, and the
        // command had gone from running-config as well, so nothing put it back (#1405).
        if (i.speedMbps) doc.speedMbps = i.speedMbps;
        // Who clocks a serial line. It is the port's whole side of the contract - the link refuses to exist without
        // exactly one end claiming it - and it was stored on the interface object and nowhere else, so a saved
        // serial lab reopened unclocked: the cable became invalid and traffic stopped. Same rule as `speedMbps`
        // above, and the same failure the save path has produced four times now (#1405, #1459, #1465, #1405).
        if (i.clockRateBps) doc.clockRateBps = i.clockRateBps;
        if (i.hardware.maxRangeM !== null && i.hardware.maxRangeM !== undefined) doc.maxRangeM = i.hardware.maxRangeM;
        return doc;
      }),
      // per-interface ACL bindings (acl definitions live in config.acls)
      aclBindings: this.aclBindings || {}
    };

    // Only when there is something in it. A server that forgets its pools on save is broken - the
    // lab silently stops handing out addresses - but a device with no pools should not grow an
    // empty array in every saved topology either.
    if (this.config.dhcpPools && this.config.dhcpPools.length) {
      out.config.dhcpPools = JSON.parse(JSON.stringify(this.config.dhcpPools));
    }
    // Same rule: a router that forgets its virtual gateway on save leaves every host that used it
    // black-holed, but a router with no groups should not grow an empty array.
    if (this.config.vrrp && this.config.vrrp.length) {
      out.config.vrrp = JSON.parse(JSON.stringify(this.config.vrrp));
    }
    // Same rule again, and for the same reason: a switch that never had a bridge priority should not grow a
    // null in every saved board, but one that had it must not lose it - the root election changes on reload.
    // `0` is a legal priority and the best one, so this tests for null rather than falsiness.
    if (this.config.stpPriority !== null && this.config.stpPriority !== undefined) {
      out.config.stpPriority = this.config.stpPriority;
    }
    // The routing switch. Written only when somebody set it, so a board whose boxes were never told anything
    // does not grow a null per device - but a lab saved with `no ip routing` that came back routing would forward
    // packets the operator had turned off, which is the one thing a save must never do.
    if (this.config.ipRouting !== null && this.config.ipRouting !== undefined) {
      out.config.ipRouting = !!this.config.ipRouting;
    }
    // NAT: rules and the pools they name. A reloaded lab that kept its addresses but forgot its translations
    // would send the same packets somewhere else, which is the opposite of a save.
    if (this.config.nat && ((this.config.nat.rules || []).length || Object.keys(this.config.nat.pools || {}).length)) {
      out.config.nat = JSON.parse(JSON.stringify(this.config.nat));
    }
    // The spec facts the rules read, and only when there are any: a plain PC has none, and a board should not grow
    // an empty object on every device for it (#1459).
    const facts = specFacts(this.spec);
    if (Object.keys(facts).length) out.spec = facts;
    return out;
  }

  // A MAC a document states, normalised, or null when it is not an address a port can have.
  //
  // A port's address is a unicast, non-zero 48-bit value. Broadcast and multicast are what frames are *sent to*,
  // never what a port *is*, and 00:00:00:00:00:00 is what a document says when it has nothing to say. None of the
  // three is adopted: a hand-edited file must not be able to make a port answer to an address no frame can reach
  // it at.
  static statedMac(value) {
    if (value === null || value === undefined) return null;
    let n;
    try { n = net.macToInt(value); } catch (e) { return null; }
    if (!Number.isFinite(n) || n <= 0 || n > 0xffffffffffff) return null;
    const text = net.intToMac(n);
    return net.isMulticastMac(text) ? null : text;
  }

  // Apply a previously serialized device body onto this instance.
  static hydrate(id, spec, state) {
    const d = new Device(id, spec);
    if (state) {
      d.name = state.name || d.name;
      if (state.color) d.color = state.color;
      if (state.icon) d.icon = state.icon;
      if (state.poeBudget !== undefined) d.poeBudget = state.poeBudget || 0;
      if (state.config) {
        d.config.hostname = state.config.hostname || null;
        d.config.defaultGateway = state.config.defaultGateway || null;
        d.config.routes = (state.config.routes || []).slice();
        d.config.motd = state.config.motd || null;
        d.config.vlans = Object.assign({}, state.config.vlans || {});
        d.config.lags = JSON.parse(JSON.stringify(state.config.lags || {}));
        d.config.acls = JSON.parse(JSON.stringify(state.config.acls || {}));
        d.config.ospf = state.config.ospf ? JSON.parse(JSON.stringify(state.config.ospf)) : null;
        d.config.dnsServers = (state.config.dnsServers || []).slice();
        d.config.dnsZones = JSON.parse(JSON.stringify(state.config.dnsZones || []));
        d.config.bgp = state.config.bgp ? JSON.parse(JSON.stringify(state.config.bgp)) : null;
        d.config.ip6 = JSON.parse(JSON.stringify(state.config.ip6 || {}));
        d.config.routes6 = JSON.parse(JSON.stringify(state.config.routes6 || []));
        d.config.gateway6 = state.config.gateway6 || null;
        d.config.gateway6Iface = state.config.gateway6Iface || null;
        d.config.gateway6Learned = state.config.gateway6Learned ? true : false;
        d.config.ra = state.config.ra ? JSON.parse(JSON.stringify(state.config.ra)) : null;
        d.config.scionAs = state.config.scionAs || null;
        d.config.stpPriority = (state.config.stpPriority === 0 || state.config.stpPriority)
          ? Number(state.config.stpPriority) : null;
        // `true`/`false` are the only two answers that mean anything; anything else is "the document said
        // nothing", which is the platform default and not a state to adopt.
        d.config.ipRouting = (state.config.ipRouting === true || state.config.ipRouting === false)
          ? state.config.ipRouting : null;
        d.config.nat = state.config.nat
          ? JSON.parse(JSON.stringify(state.config.nat))
          : { rules: [], pools: {} };
        d.config.dhcpPools = (state.config && Array.isArray(state.config.dhcpPools))
          ? JSON.parse(JSON.stringify(state.config.dhcpPools)) : [];
        d.config.vrrp = (state.config && Array.isArray(state.config.vrrp))
          ? JSON.parse(JSON.stringify(state.config.vrrp)) : [];
        d.aclBindings = JSON.parse(JSON.stringify(state.aclBindings || {}));
      }
      if (Array.isArray(state.interfaces)) {
        for (const is of state.interfaces) {
          let iface = d.interfaces.get(is.name);
          if (!iface && is.parent) {
            // Subinterfaces are not part of the device spec: recreate them from the name. A subinterface
            // whose number is above the VLAN range has a name and no tag, so it must come back too -
            // keying the rebuild on `encapVid` dropped it on load (research/subinterface-number.md).
            const sub = /^(.+)\.(\d+)$/.exec(String(is.name || ''));
            if (sub) {
              try {
                iface = d.addSubinterface(is.parent, parseInt(sub[2], 10),
                  is.encapVid === undefined || is.encapVid === null ? null : is.encapVid);
              } catch (e) { iface = null; }
            }
          }
          if (!iface) continue;
          iface.ip = is.ip || null;
          iface.mask = is.mask || null;
          iface.enabled = is.enabled !== false;
          iface.dhcp = !!is.dhcp;
          iface.autoconfig = !!is.autoconfig;
          iface.description = is.description || '';
          // Only when the document says so: a physical port must not come back owning a field no fresh
          // port has, or every catalogue sweep sees one extra key on every port.
          if (is.encapNative) iface.encapNative = true;
          if (is.duplex) iface.duplex = is.duplex;
          if (is.duplexMode) iface.duplexMode = is.duplexMode;
          // The address the document states, which no loader ever read (#1521). Only a unicast address a port can
          // actually have is adopted - `Topology._assignMacs` gives the port a free one otherwise, and `fromJSON`
          // reports what the document said.
          const statedMac = Device.statedMac(is.mac);
          if (statedMac && !is.parent) iface.mac = statedMac;
          // The other half of the same setting. `speed 100` was stored, printed by `show interfaces` as
          // "100Mb/s (forced)" and written to running-config - and the port document never carried it, so a saved
          // lab came back at whatever the hardware negotiates, with the command gone from the config too: nothing
          // put it back (#1405). `duplex` sat one line above and was saved all along.
          const forcedMbps = Number(is.speedMbps);
          if (Number.isFinite(forcedMbps) && forcedMbps > 0) iface.speedMbps = forcedMbps;
          // The other half of a serial link, restored by the same rule: a rate on the port, refused if it is not a
          // number a port could clock, so a hand-edited document cannot invent one.
          const clockBps = Number(is.clockRateBps);
          if (Number.isFinite(clockBps) && clockBps > 0) iface.clockRateBps = Math.round(clockBps);
          if (is.lagId !== undefined) iface.lagId = is.lagId || null;
          if (is.role !== undefined) iface.role = is.role || null;
          if (is.natRole !== undefined) iface.natRole = (is.natRole === 'inside' || is.natRole === 'outside') ? is.natRole : null;
          if (is.dualRole !== undefined) iface.dualRole = is.dualRole || null;
          if (is.bridgeGroup !== undefined) iface.bridgeGroup = is.bridgeGroup || null;
          if (is.vlan && typeof is.vlan === 'object') {
            iface.vlan = {
              mode: is.vlan.mode === 'trunk' ? 'trunk' : 'access',
              // Restored, not re-derived: a mode the operator chose has to go on being printed after a reload.
              modeSet: is.vlan.modeSet === true,
              accessVlan: Number(is.vlan.accessVlan) || 1,
              nativeVlan: Number(is.vlan.nativeVlan) || 1,
              allowedVlans: is.vlan.allowedVlans === undefined ? 'all' : is.vlan.allowedVlans
            };
            // Restored, not re-derived: the reader rebuilt this object from four keys, so a saved voice VLAN
            // came back as a port that had never had one (#1368).
            const voice = Number(is.vlan.voiceVlan);
            if (Number.isInteger(voice) && voice > 0 && voice <= 4094) iface.vlan.voiceVlan = voice;
          }
          // Physical hardware is saved, so it must be restored - not re-derived.
          //
          // `new Device(id, spec)` works hardware out from the spec, and the spec that reaches this
          // point carries little more than the port name and type. Re-deriving threw away three
          // things the document had already decided:
          //
          //   * the order of `speedCaps` (a 2500/1000/100/10 port came back 10/100/1000/2500),
          //   * `poeOut: true` - the spec's way of saying "this port sources power" - which
          //     derivePortHardware reads as a wattage and turned into 15.4 W,
          //   * the same for `poeIn` (12.95 W).
          //
          // The second one was not cosmetic: the PoE budget adds `iface.poeOut`, so a save and reload
          // changed the number the budget check saw. A lab file has to mean the same thing twice.
          if (is.cage !== undefined || Array.isArray(is.media) || Array.isArray(is.speedCaps) ||
              ('poeOut' in is) || ('poeIn' in is)) {
            const derived = iface.hardware || {};
            iface.hardware = Object.assign({}, derived, {
              cage: is.cage !== undefined ? is.cage : derived.cage,
              media: Array.isArray(is.media) ? is.media.slice() : derived.media,
              speedCaps: Array.isArray(is.speedCaps) ? is.speedCaps.slice() : derived.speedCaps,
              poeOut: ('poeOut' in is) ? is.poeOut : derived.poeOut,
              poeIn: ('poeIn' in is) ? is.poeIn : derived.poeIn,
              // A restored port keeps the answer to "is the module list the fitted modules or the cage
              // repertoire", because `media` alone cannot say and the mating rule reads it (#1514).
              mediaDeclared: is.mediaDeclared === true
            });
          }
          // What announced itself on this port. `serialize()` has written this record since LLDP existed and
          // nothing ever read it back, so a document could state a neighbour on a port and the board came up
          // claiming no LLDP had ever been heard there - a field written and read by nothing (#1521).
          //
          // Restored rather than re-announced, because the two are not the same fact. The announcement on load
          // reaches the ports whose far end is still cabled, and that is what makes a reopened board's table
          // match a live board's (#1467). A port whose cable was pulled, or whose far end is silent, hears
          // nothing on load - and a live board keeps the record it heard earlier and marks the entry down
          // rather than deleting it (docs/LINK-STATE.md). Dropping it on load made a saved lab the one place
          // the neighbour history went missing.
          //
          // A record that names nobody is not a neighbour: a hand-edited document must not be able to make a
          // port claim it heard from something with no identity, which is why an empty object is ignored.
          if (is.lldp && typeof is.lldp === 'object' && !Array.isArray(is.lldp) &&
              (is.lldp.chassisId || is.lldp.portId || is.lldp.systemName)) {
            d.lldp.set(iface.name, JSON.parse(JSON.stringify(is.lldp)));
          }
        }
      }
    }
    return d;
  }

  // Take a list off every interface it is applied to, and say where it was.
  //
  // Two doors remove an access list - `no access-list <n>` at the prompt, and the loader when a document's list
  // turns out to hold nothing this console can match (#2219) - and a binding left behind is a configuration line
  // with no list behind it: `ip access-group 100 in` under a port whose list prints nothing at all, which is a
  // group reference the console itself would refuse to type. One method, so neither door can miss a slot or
  // leave an empty `{ }` on the port: the no-form of `ip access-group` already deletes the port's record when its
  // last direction goes, and a removal has to leave the same shape.
  //
  // Answers `['Fa0/1 in', ...]` - the port and the direction, the words the running-config line would have said.
  unbindAcl(number) {
    const num = String(number);
    const cleared = [];
    const binds = this.aclBindings;
    if (!binds || typeof binds !== 'object') return cleared;
    for (const port of Object.keys(binds)) {
      const slot = binds[port];
      if (!slot || typeof slot !== 'object') continue;
      for (const dir of ['in', 'out']) {
        if (slot[dir] == null || String(slot[dir]) !== num) continue;
        delete slot[dir];
        cleared.push(port + ' ' + dir);
      }
      if (!Object.keys(slot).length) delete binds[port];
    }
    return cleared;
  }
}

module.exports = { Device, Interface, CAPABILITIES, MAC_AGE_MS, ARP_AGE_MS, isConsoleLine };
