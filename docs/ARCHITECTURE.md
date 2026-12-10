# Architecture

PacketForge is deliberately split so that the **simulation engine**, the
**hardware catalog**, the **server**, and the **UI** are independent layers.

```
┌────────────────────────────┐
│  web/  (vanilla JS + SVG)  │   palette · canvas · inspector · console
└──────────────┬─────────────┘
               │ fetch + WebSocket (JSON)
┌──────────────▼─────────────┐
│  server/  (http + ws)      │   REST API, topology store, live sync
└──────────────┬─────────────┘
               │
┌──────────────▼─────────────┐
│  engine/  (pure JS)        │   Topology → Simulator → events
└──────────────┬─────────────┘
               │ reads
┌──────────────▼─────────────┐
│  devices/  (JSON only)     │   vendor/model/ports/capabilities
└────────────────────────────┘
```

## The engine

Everything is a **frame** (`{srcMac, dstMac, etherType, ip?, arp?, icmp?}`) that
moves between device **interfaces** across **links**. The simulator is an
event-driven work queue: each transmission is one "step", and every decision
emits an event so the UI can replay the packet path.

### Capabilities, not vendors

A `Device` has a list of **capabilities**:

| Capability | Meaning |
|------------|---------|
| `host`     | terminates packets, answers ARP + ICMP |
| `l2-forward` | bridge/switch: MAC learning + flooding |
| `l3-forward` | router: forwards IP between subnets - and only while `ip routing` is on, which is what `Device.isL3()` answers (capability **and** the operator's switch); a Cisco L3 switch leaves the factory with the switch off |
| `cli`      | exposes the management console |
| `dhcp-server` | **live** — `Simulator.computeDhcp()` runs the exchange before the first packet (#1051) |
| `nat`, `http-server` | **live** — `_capabilityRefusal('nat', …)` refuses the `ip nat` commands on a box without the token and `engine/nat.js` translates in the data path; `SERVICE_PORTS` in `engine/flow.js` gives an `http-server` TCP 80 and 443 |
| `dhcp-client`, `firewall`, `wireless` | declared, read by nothing — a port becomes a DHCP client through `ip address dhcp`, not through the token, and neither `firewall` nor `wireless` gates any code (`test/capability-vocabulary.test.js` lists all three as pending) |

The forwarding logic branches on capabilities, never on `vendor` or `model`. The one `vendor` in the engine is
`Device.routingDefault()`, which answers the *factory state* of the `ip routing` switch: a Catalyst leaves the
factory in Layer 2 mode ("the switch is in Layer 2 switching mode and IP routing is disabled") and a router does
not ("Command Default: IP routing is enabled"), so a 3560 and an ASR disagree about a documented platform fact.
That is a default, not a forwarding decision - the forwarding path still asks `isL3()`, which is the capability
**and** whatever the operator has said - and `research/ip-routing-default.md` records the citations and the
platforms whose defaults are still unclaimed.
That's the entire trick that makes **any manufacturer work**: a Huawei router
and a Cisco router differ only by their JSON spec.

### Forwarding decision (`simulator.js`)

1. **MAC learning** — record `srcMac → ingress interface`.
2. Is the destination MAC ours (unicast) or broadcast?
   - **L2 device** → bridge: known unicast → forward out the learned port;
     unknown unicast / broadcast → flood. (An L3-capable switch may also
     terminate frames addressed to its own MAC.)
   - **Host / router / firewall** → only act on frames addressed to us or
     broadcast; routers never flood broadcasts across subnets.
3. **L3 handling** — ARP (request → reply if we own the target IP; reply → cache
   + flush pending packets), or IP (dest = us → ICMP reply; otherwise route).

### Routing (`device.js: routeTo`)

Longest-prefix match over, in order:

1. **Connected** subnets (interfaces with an IP).
2. **Static routes** (`ip route`).
3. **Default gateway** (`ip default-gateway`, used by hosts).

A route yields an egress interface and a next-hop IP; the next-hop MAC is
resolved via the ARP cache or a new ARP request (packets are stashed in a
pending queue until the reply arrives).

### Why it's correct, not canned

- ARP requests actually **flood** the L2 segment and only the owner replies.
- MAC tables are **learned** from real traffic, and stamped with the instant they were learned, so an entry ages out
  after 300 s of silence (`MAC_AGE_MS`). The same aged lookup decides forwarding and reading: an entry the table
  only remembers is not a port a frame may be sent to. An entry with no timestamp — a fixture's, an imported lab's —
  is never aged and reports no age.
- Cross-subnet pings traverse the router with **TTL decrement** and correct
  L2/L3 header handling (source IP is preserved; only the MAC is rewritten).
- Unreachable destinations **time out** because the ARP request is never answered.

## The server

`server/index.js` is a dependency-free Node HTTP server that:

- serves the static frontend from `web/`,
- exposes a JSON REST API (`/api/...`),
- upgrades connections to WebSocket for live multi-client topology sync
  (`server/ws.js` is a minimal, hand-rolled RFC 6455 implementation).

**The socket is on loopback unless an operator asks otherwise.** `PF_HOST` names the address to listen
on; unset it is `127.0.0.1`. The banner prints what `server.address()` reports and whether that is this
machine only or reachable from other hosts - it used to say `localhost` whatever had been bound, while
`listen(PORT)` with no host put the socket on every interface (#1527). The container image sets
`PF_HOST=0.0.0.0`, because a published port has to be reachable from the host. A `PF_HOST` this machine
does not own exits `1` with a message naming that address and the variable, not a stack trace.

Topologies are kept in memory (one "default" topology, plus named ones on
demand). All state is JSON-serializable, which is what makes import/export and
the "New" button trivial.

### What is on the disk

One JSON file per board, in `PF_DATA/topologies/` — by default `data/topologies/` beside the checkout, which is
what `server/index.js` resolves (`path.join(__dirname, '..', 'data')`) and what the `/data/` entry in
`.gitignore` keeps out of the repository; set `PF_DATA` to put the boards somewhere else. This page used to say
`~/.packetforge`, a path nothing in the code has ever written — a server started with no environment at all
creates `data/topologies/` and no home directory of that name. No database, no dependency. Five rules, each of
which a bug taught:

* **a change is saved before the answer is sent.** `broadcast()` is the one place that knows a board changed, and it
  saves synchronously. There is no debounce: on Windows a kill calls `TerminateProcess`, so no signal handler and no
  `exit` listener ever runs, and anything waiting on a timer is gone. A board is a few kilobytes and a human makes
  one change at a time;
* **a write is a temporary file and a rename,** so a crash mid-write cannot leave a half-written board that the next
  boot refuses to parse;
* **a created board is saved when it is acknowledged** — "make a board, name it, come back tomorrow" used to lose it,
  because the board lived in memory until something else happened to it;
* **the file name is injective.** `a b` and `a_b` both sanitise to `a_b.json`, so two boards shared one file: one of
  them silently overwritten on every save and gone at the next boot. When the sanitised form differs from the id, a
  short hash of the id is appended, and the id is written inside the file so the name never has to be reversed;
* **a file that is not a board is left alone, and said so.** `Topology.fromJSON()` is tolerant on purpose (it reads
  old files), but tolerance must not turn a corrupted save into an **empty board**: the operator would open the app
  and their lab would be gone, with nothing to read. The envelope is checked before anything is adopted, and the log
  line names the file.

A board's name is a name, so the path segment is percent-decoded before it is looked up — otherwise a board called
`a b` can be created and then never reached again.

### A saved board is the lab that was saved

`Topology.serialize()` writes each device's ports; `fromJSON()` reads them back. The two have one rule:

**every field of every port survives the round trip, for every model in the catalogue.**

That rule is tested, not assumed (`test/port-roundtrip.test.js`). It was not true: the reader rebuilt each port
from four keys — `{name, type, speed, cage}` — and re-derived the rest, so **322 of 2,015 devices** came back
different:

| lost on reload | ports | what it changed |
|---|---|---|
| `comboWith`, `comboRole` | 84 | a combo cage stopped knowing it was one cage, so two cables went into one physical position |
| `hardware.maxSpeedMbps` | 1,028 | a 115.2 kbps console reloaded as a 1 Gbps port, inventing a speed-downgrade warning |
| `hardware.poeOutDeclared` | 1,499 | a port that declared its own PoE reloaded looking like the engine had guessed |
| `speedMbps` | any port with `speed <mbps>` | the forced line rate, added later and missed (#1405) |

The reader now passes the whole port document through. Physical facts are not re-derived: `derivePortHardware()`
honours what the file states (`cage`, `poeOut`, `speedCaps`, `maxSpeedMbps`, `poeOutDeclared`, `maxRangeM`, …) and
only computes what is missing, which is what a spec needs and what a saved board does not.

Two more facts a port carries had no reader, and they are the two an importer needs (#1521). `interfaces[].mac` was
never written: `fromJSON()` renumbered every port from the locally-administered base, so a document that stated
`00:1b:21:aa:bb:cc` reloaded as an invented `02:00:00:00:00:00`. The per-port `lldp` record was the reverse - written
by every save, read by nobody - so a reopened board's neighbour table came back empty while the file still listed
the neighbours. Both are restored now, and a stated address is *kept* rather than renumbered: uniqueness is held by
skipping addresses a port on the board already holds, so a device added after a load cannot collide with one the
document stated. A document that gives two ports one address keeps it for the first and gives the second a free
one, reported as `E_IFACE_DUPLICATE_MAC`; an address no port can have (broadcast, multicast, all-zero, or a word) is
not adopted at all and is reported as `E_IFACE_BAD_MAC`. A subinterface states no address of its own - it borrows
its parent's - which is why the field is written only for physical ports.

**A sweep over virgin labs cannot see a setting.** The first version of that test round-tripped a lab straight out of
the catalogue, so every field sat at its default and the comparison was default-in, default-out: it agreed with
itself about a file that carried nothing. `speedMbps` walked through that gap — `speed 100` was stored, printed by
`show interfaces` as `100Mb/s (forced)`, written to `show running-config`, and the port document never carried it,
so a saved lab came back at the hardware rate **and the command had gone from the config too**, which is what made
it permanent: nothing would put it back. The sweep now **configures** the port first (forcing the lowest supported
rate on one port of every model in the catalogue) and only then compares, which is the version of the claim the
section title makes.

Two conventions keep the document honest, and both are asserted: a field that is not set is **not written**
(`speedMbps`, like `natRole` and the combo fields, appears only when an operator set it — a board must not grow a
null line on every port in the catalogue), and no field is a *cache*. The untagged VLAN is `nativeVlan` on a trunk
and `accessVlan` on an access port, and `portPvid()` and `classifyEgress()` read it on demand; there is no second
stored value for a save to drop and a reload to restore differently. The old `pvid` field was exactly that, and it
went stale the moment a port moved (`normalizePortConfig` filled it only when it was absent), so the two reports of
one port could disagree without either being wrong about what it read.

### A `show` describes an instant, not a cache

The control planes are **results**: `computeStp()`, `computeVrrp()`, `computeOspf()` and `computeBgp()` each write what
they concluded onto the devices, and each honours `runAtMs`. A `show` command used to print whatever the last
computation happened to leave there, which meant:

* a console with no run behind it reported `(no O routes)` on a lab that was fully converged — the routes only appear
  if something ran the OSPF computation first;
* the answer to the same question depended on **which run happened before it**: `show ip route` at instant 5000 could
  print routes installed by a settled run 20000 ms later.

`CliSession._show()` now refreshes the control planes at the instant the session is standing at, before producing any
output — the same four computations the packet path already runs before it sends anything. Asking does not change the
configuration, and rows keep their distances and their `is directly connected` wording.

### The console over HTTP

`POST /api/topologies/:id/config/:devId` runs the console for a device: `{ commands: [...], atMs? }` in, the printed
lines plus the new state out. Three things it now does that it did not:

* **it shares the board's accounting.** The session used `new Simulator(topo)`, which brings its own flow state, so
  traffic counted by `/flows` was invisible to the console and traffic the console generated was invisible to the
  payload. Measured before the fix: 100 bytes of flow on a host's port and a payload that said `counted: false`. The
  console now prints exactly the counters the payload publishes.
* **it takes an instant.** `atMs` asks the question at that instant — the same `runAtMs` the CLI has always had — and
  the answer echoes `runAtMs` (`null` meaning "once everything has settled") plus `convergence`, like every other
  mutation. It is set on **every** request, not only when supplied, so a session cached by an earlier caller cannot
  pin a later one to an instant it did not ask for.
* **`show spanning-tree` recomputes before it answers.** `dev.stp` is written by whichever simulator computed it
  last; a console asked at 25000 printed the tree from an earlier pass at `Infinity` and called a port that was still
  listening "forwarding".

### Every change answers the same question

The HTTP API has five requests that change what the control plane will do — add a device, remove one, move a cable,
cut one out, and edit a port. Four of them answered with the new state and said nothing about convergence; only
`POST /links/:id/state` reported where the schedule stood. So an operator could ask "is this lab settled?" after
cutting a cable and not after disabling a port, which is the same question about the same board.

All five now answer through `noteChange()`, which attaches `convergence` (the engine's own `getConvergence()`), and
records the instant the caller says they are standing at when the request carries `atMs`. A request that does not name
an instant **leaves the clock alone** — moving it to 0 would claim the board changed before it did, which is a lie in
the other direction. A nonsense or negative `atMs` is ignored rather than recorded.

### The clock

Time in PacketForge is logical, never `Date.now()`. Three fields carry it:

| field | means | who moves it |
|---|---|---|
| `sim.runAtMs` | the instant a question is being asked at (`Infinity` = "once everything has settled") | `setRunTime()` |
| `link.stateSinceMs` | when this cable changed state | `setLinkState()` / `linkDown` / `linkUp` |
| `topo.lastChangeAtMs` | when the board last changed — the instant every convergence schedule is built from | `topo.markChange()` |

`markChange()` was only ever called for a cable, so shutting a port, enabling it, or moving it between VLANs left the
schedule built from an instant before the change. On a board that had already converged, `_stillConverging()`
answered 0 and a packet crossed a port that should have been listening. Every console command that changes the
forwarding decision now calls `_controlPlaneChanged()` → `Simulator.markTopologyChange()`, which records the instant
the operator is standing at. There is **one** answer to "when did the board change"; a second field on the simulator
(`reconvergeFromMs`) used to shadow it and nothing ever set it.

`lastChangeAtMs` is not saved. It is an instant in a run and a run ends: a board reopened tomorrow would build its
schedule from an instant belonging to a session that no longer exists. What is saved is the thing that happened — a
cable is down, and `stateSinceMs` says since when — and the clock is **derived** from the newest cable fault on the
way back in.

In the console, an instant is printed as an instant: `state: down, changed at 1200 ms (3800 ms ago)`. The old wording
(`since 1200 ms`) read as a duration and was wrong by the length of the run so far. With no run instant there is no
age to give, and an instant later than the run instant is marked `(not this run)` rather than given a negative age.

### Throughput: two counts, one shape

`runtime[d].counters` is `flow.counterSnapshot()`: always the same keys, always a copy, and `counted` says whether
anything has ever crossed the device. Two things it is worth knowing before reading it:

* **the device totals count transport payload, the port tallies count every frame.** `packetsOut` on a device is what
  its TCP/UDP flows carried; `ports["1/1/1"].packetsOut` is every frame that left that socket, ARP, LLDP and ICMP
  included. A switch that only forwards therefore has port tallies and zero device packets, which is correct and looks
  wrong until you know it.
* **a missing record is not a zero.** The engine creates a counter record on the first counted packet, so an untouched
  device has none; `counted: false` says so, and the numbers are still zeroes rather than absent fields. The payload
  used to give that device six keys and a busy one eight — `drops` and `ports` simply missing — so a client adding up
  drops read `undefined` on exactly the devices most likely to be idle.

### What the tables say

`show mac address-table`, `show arp` and `show lldp` each grew an honest note: the port an entry was learned on and
whether that port can still carry a frame — `(administratively down)`, `(down: peer shut down)`, `(vlan mismatch)`,
`(gone)`. That note is written once, in `Device.portCarrierNote()`, which reads `ifaceStatus()` (the same rule the
front panel and the console use for a port's state).

`Device.macRows(topo)`, `arpRows(topo)` and `lldpRows(topo, nowMs)` return those rows as data, and both surfaces read them:
the console prints them, and `fullState()` publishes them as `runtime[d].mac`, `runtime[d].arpRows` and
`runtime[d].lldp`. The bare maps `runtime[d].macTable` and `runtime[d].arp` remain, and they are what they are — MAC
to port, address to MAC — because a client that only needs "which port" should not have to read rows. A stale entry
and a live one look identical in the bare map, which is why the rows exist.

One consequence worth knowing: a link state change **flushes** what was learned on that port, so `(down: link down)`
is unreachable in the MAC table by design — the entry is gone, not stale.

`runtime[d].macTable` is published as address -> port even though the table keeps `{ port, atMs }` internally: the
instant is not part of what that map has ever meant. The rows in `runtime[d].mac` carry an `age` per entry for a
client that wants it.

### Where the boxes are

`layout` maps device id to `{x, y}`: where each box sits on the canvas. Three rules, all learned by breaking them:

* **it is copied on the way out.** `serialize()` used to hand out `this.layout` itself, so the document the API, the
  UI and every fixture received *was* the board — move a box in the document and the lab moved.
* **a position belongs to its device.** `removeDevice()` used to leave the position behind; the server remembered
  to delete it and the engine did not, so a removal from any other caller left a box in the file that was not on the
  board.
* **a position is two finite numbers.** The canvas draws `pos.x` straight from the layout, so `{"x": "left"}` put a
  box at NaN with nothing to explain it. On load, a bad entry is dropped and reported (`E_LAYOUT_BAD_ENTRY`), a
  layout that is not a map is refused outright (`E_LAYOUT_MALFORMED` — `[]` is an object, and its positions were
  silently lost at the next save because JSON ignores an array's string keys), and a position naming a device the
  document does not contain is a warning (`E_LAYOUT_UNKNOWN_DEVICE`). Over the API, a bad position is a `400` before
  anything is stored.

And `0` is a coordinate. The API placed a device at `160,160` when asked for `0,0`, because `body.x || 160` treats
zero as missing — the one place on the canvas a box is most likely to be dragged to.

### A cable is restored or explained

Every option `connect()` accepts survives a save and reload (`mediaId`, `speedMbps`, `duplex`, `lengthM`,
`lagId`, `patchCord`, `state`, `stateSinceMs`, `label`, and the legacy `type` string), and `serialize()` hands out
**copies** of the endpoint records — writing to the document you were given must not adjust the board.

`label` is the annotation written on a cable ("via 0-LR-FP1 keystone 2", "USB Ethernet adapter", "DOWN — host
decommissioned"). It is text or nothing: `null`, `''` and an absent field all mean "no label", and an unlabelled
cable writes no `label` key at all, so a lab saved before the field existed reopens unchanged. A value that is not a
string is refused where it is set — `E_BAD_LABEL` from `connect()` / `PATCH /links/:id`, `E_LINK_BAD_LABEL` from the
loader — because a property the live `Link` accepts and `serialize()` drops is a note the user believes is saved.

A cable that cannot be restored is not skipped in silence. `fromJSON()` records one entry per cable in
`loadIssues`, which every state payload carries next to `verdicts`:

| the document says | code |
|---|---|
| two cables share an id (links are kept in a map, so the second used to replace the first) | `E_LINK_DUPLICATE_ID` |
| a `state` that is not `up` / `down` / `blocked` | `E_LINK_BAD_STATE` |
| a `label` that is not a string | `E_LINK_BAD_LABEL` |
| a port cabled to itself | `E_LINK_SELF_LOOP` |
| an end naming a device or port the document does not contain | `E_LINK_ENDPOINT_MISSING` |
| a cable the engine refuses (a port already connected, a cage already occupied) | `E_LINK_NOT_RESTORED`, with the engine's own sentence |

Every one of those is a **warning**, and the sentence names the cable id and the end that failed —
`cable l2 end d1/GigabitEthernet1/0/99 names a port d1 does not have`. The board loads; one cable of it did
not, and the entry says which. `loadIssues` is the list of things a document said that were not adopted, not a list
of reasons to refuse the document.

An access-list entry is read the same way, by `restoreAcls()` in `fromJSON()`. The console refuses `range` and
`neq` as port operators it has no match arm for, so its own parser cannot write one; a hand-edited or foreign
document can, and such an entry used to be adopted as it stood. `show running-config` then printed
`access-list 100 permit tcp any any range 80 443` back as configuration - a line the console itself refuses to
type, the fault the address rule above fixed - while `portMatches()` answered `false` for the operator it had no
arm for, so the permit permitted nothing and not even a counter moved. The entry is dropped and reported as
`E_ACL_ENTRY_NOT_RESTORED`, naming the list, the entry's sequence number and the operator. A list left with no
entries goes with it, and with the `ip access-group` lines that applied it: an empty list prints no
`access-list` line at all, so the binding left behind would print a group reference with no group under it.
No verdict moves, because an entry with no match arm could never match; `test/acl-load-unmodelled-op.test.js`
asserts the door, the report and every field.

The operand is read the same way, one field over. `portMatches()` answers `false` for any value that is not a whole
number in 0-65535, so a document stating `permit tcp any any eq eighty` - a line the console refuses at the prompt
with `% bad port value "eighty"`, which is why nothing here can write one - is the identical fault: printed as a
rule, matching nothing. Such an entry is dropped and reported the same way, naming the value the document spelled;
a port a document writes as a string (`"22"`) is a port and is kept, because that is how a number reads, and an
absent value is refused rather than taken as 0 (`Number(null)` is 0 and 0 is a port). The entries that survive a
drop are numbered by their new position, which is what a box that is saved and reloaded prints - the sequence
numbers are not nvgened, so a reload renumbers from 10 by 10
(`research/acl-restored-entry-numbering.md`); `test/acl-port-value-not-a-port.test.js` asserts the value rule and
the boundaries.

A port name in a link is resolved, not string-matched. `cableProblem()` — the pre-check that runs before
`connect()` — asks the same `ifaceName.resolvePortName()` the console and `connect()` use, so `ether1` on a device
whose port is `eth1`, a name in the wrong case, and a subinterface spelled through its parent's alias are all the
same socket on the way in as they are at the console. It used to ask `interfaces.has()`, an exact map lookup, which
is stricter than the function that would have done the work: a document holding four `ether1`-style cables loaded
with **zero** links and four `E_LINK_ENDPOINT_MISSING` entries claiming the ports did not exist, when the ports
existed and only the spelling differed (the case #39 introduced the resolver for). A name the resolver refuses — a
port the device genuinely does not have — is still refused, with the same code.

The HTTP API has always refused a bad link state (`422 E_BAD_STATE`); the load path accepted anything, so a
hand-edited or corrupted file produced a cable that `isUp()` said was not up and nothing else could explain.

A board written by an older version — without any of the newer keys — still loads, and its hardware is derived the
way it always was.

That tolerance applies to keys a document is **missing**, not to the `format`/`version` stamp a document states.
Every board carries `format: "packetforge-topology", version: 1`, written from one pair of constants
(`DOC_FORMAT`, `DOC_VERSION` in `engine/topology.js`) by both the document and the file envelope that wraps it.
`documentStampProblem()` reads the stamp and is asked by every door — `Topology.fromJSON()`, the saved-file reader,
`POST /load` — so a document that says it is another format, or a version newer than this build reads, is refused
with the format or version it claimed and the one that was expected. Until #1520 the stamp was written in two
hand-copied places and read by nothing, which meant a document claiming version 99 loaded silently: a guard that
looks like a guard and is none. A document with no stamp at all still loads, because that is what every file
written before the check looks like.

### The live-sync socket

`server/ws.js` is a hand-written RFC 6455 server (about 230 lines, no dependencies) used for live multi-client
sync. It speaks one client message, `{"type":"subscribe","topologyId":"default"}`, and answers every message it
receives:

| message | answer |
|---|---|
| a new connection | `{"type":"topology", topologyId:"default", state:{…}}` |
| `subscribe` to a board that exists | that board, with its `verdicts` |
| `subscribe` to a board that does not | `{"type":"error", code:"E_NO_TOPOLOGY", topologyId}` |
| any other `type` | `{"type":"error", code:"E_UNKNOWN_TYPE"}` naming the one that exists |
| anything that is not JSON | `{"type":"error", code:"E_BAD_MESSAGE"}` |

Frames that are not allowed are refused with the code that says which rule broke: an **unmasked** client frame
(RFC 6455 §5.1) or a 64-bit length whose high word is not zero → `1002`; a frame over **1 MiB** → `1009`. A message
from this app is a JSON object naming a board, so the ceiling costs nothing and stops one client from asking the
process to buffer as much as it likes.

**A page from another origin does not get a socket.** A WebSocket handshake is not subject to the same-origin policy, so
before the `101` the upgrade asks `allowOrigin()` (`server/ws.js`, #1527): an absent `Origin` is allowed (curl, a native
client, the test suites), one that names the same host and port as `Host` is allowed, one listed in `PF_ALLOWED_ORIGINS` is
allowed, and anything else - including the literal `null` a sandboxed iframe sends - is answered `403` with a line
naming both headers, before the board is pushed. By the time the handshake is answered it is too late to refuse.

**Board data over HTTP follows the same rule.** Every JSON answer used to carry `Access-Control-Allow-Origin: *`,
which made the socket check a formality: a page that had just been refused an upgrade could call
`fetch('/api/topologies/default')` and read the whole board anyway (#1527, step 3 of
`docs/plans/server-exposure.md`). `sendJSON` now echoes the caller's own `Origin` only when `allowOrigin()` accepts
it, sends no `Access-Control-Allow-Origin` otherwise, and every answer varies by `Origin` so a cache cannot hand one
page's echo to another; the `OPTIONS` preflight is answered by the same rule. `/api/catalog` and `/api/media` keep the
wildcard, because `sendImmutableJSON` serves fixed catalogues of hardware that carry no board and that other origins
read deliberately. `test/server-cors.test.js` asserts all of it against a real server.

**A closed client is a closed client.** An upgraded socket has `allowHalfOpen = true`, so when the peer goes away it
emits `end` and *stops there* — `close` never fires. Removing the client only on `close` would leave a half-open
socket holding the entry for the life of the process; `end` and `error` count as gone too. `broadcast()` then only
ever reaches the living.

### What the static server answers

`web/` is six files served by `serveStatic()`, with four rules:

| request | answer |
|---|---|
| `GET /` or any path with no file extension | `index.html` (a deep link opens the app) |
| `GET /whatever.js` - a file that is not there | `404 text/plain`, never the document |
| `POST` / `PUT` / `DELETE` / `PATCH` | `405` with `Allow: GET, HEAD` |
| `HEAD` | the headers a `GET` would send, and no body - including when the response would have been gzipped |

The second row is the one that mattered: a missing asset used to be answered with `index.html` and a 200, so the
browser's only report was `Uncaught SyntaxError: Unexpected token '<'` in a file the reader could not identify. This
app has no client-side routes, so the fallback was hiding wrong filenames and serving nothing.

Containment is checked as a **path boundary** (`filePath === WEB_DIR || filePath.startsWith(WEB_DIR + path.sep)`),
not as a string prefix: `indexOf(WEB_DIR) === 0` also accepts a sibling directory called `web-backup/`. The URL
parser collapses `..` before the path is joined, which makes the difference unreachable over HTTP today - which is
precisely why the check must not depend on that.

### What a wrong request gets

Every endpoint that takes a body checks its shape before using it, and answers with a sentence and a status a
client can act on:

| request | answer |
|---|---|
| body that does not parse | `400`, "invalid JSON body" |
| body missing a required field | `400 E_BAD_REQUEST`, naming what was expected and what was missing |
| an id that does not exist | `404`, naming the id |
| content the engine refuses (an impossible cable, a bad link state) | `409` / `422` with the engine's own `code` |

Two rules, both learned the hard way:

* **a response never contains the runtime's own words.** A missing body used to be dereferenced straight through
  and came back as `Cannot read properties of undefined (reading 'trim')` — with a `400` on `/config` and a `409`
  on `/links`, because a missing body is apparently a conflict;
* **a rejected request changes nothing.** `POST /load` with `{"format":"x"}` used to replace the live board with an
  empty one and answer `ok: true`: silent data loss from a request that should never have touched anything. The
  document's envelope is now checked first (`format`, `devices`, `links`), and a document with neither `devices`
  nor `links` is refused rather than emptying the board. `Topology.fromJSON()` stays tolerant of what a document
  leaves out — it reads old files — but tolerance belongs to reading, not to replacing, and it does not extend to a
  document that states a `format` or `version` it cannot read.

### A mask the console refuses is refused by every door

The console has been taught, one rule at a time, what an address is (#1411) and what a mask is (#1249). The HTTP
surface edits a port directly — `POST /api/topologies/:name/interfaces/:device/:port` with `{ ip, mask }` — and it was
asking different questions, because it used the *parsers* (`maskToInt()`, a conversion with no opinion) instead of the
rules. Two consequences, both reachable from the inspector:

```
POST {"ip":"10.5.5.1","mask":"255.0.255.0"}  → 200, and the port held a mask that is not a netmask
sw1#show running-config
ip address 10.5.5.1 255.0.255.0              ← a line the console itself refuses to type
sw1#show interfaces Gi0
  ip: 10.5.5.1/8                             ← and every surface read it as /8

POST {"ip":"10.5.5.1","mask":"24"}          → 200, and the port held the *string* "24"
                                             while the console stores "255.255.255.0" for the same command
```

The first is the one that matters: the board contained a configuration that **cannot be replayed from its own
configuration**. So the endpoint now asks `isIp()` and `isContiguousMask()` before it stores anything, refusing with a
sentence and a `code` the client can act on:

| the request says | answer |
|---|---|
| `ip` is not an IPv4 address | `400 E_BAD_ADDRESS`, `ip "300.1.1.1" is not an IPv4 address` |
| `mask` is not a run of ones then zeros | `400 E_BAD_MASK`, `mask "255.0.255.0" is not a netmask: a netmask is a run of ones then zeros (255.255.255.0, or 24)` |
| `ip` given without a mask | `400 E_BAD_MASK` |

A prefix length is accepted and rewritten to the dotted spelling before it is stored, because one intent has one
spelling in state — the console already did this, and the two doors disagreeing meant the same command produced
`"24"` through the API and `"255.255.255.0"` through the console. A refused request changes nothing.

### An address is restored or explained

`Device.hydrate()` copies the port document through, which is right — it is the lab that was saved. But the address on
a port is the one field the engine has rules about, and `POST /load` takes a whole document with no per-field
validation, so a hand-edited or older file could put a mask into state that no door would accept. Now `fromJSON()`
applies the same rule a cable gets: restored or explained, with one entry per port in `loadIssues`.

| the document says | what happens | code |
|---|---|---|
| `mask: "24"` (the old spelling) | rewritten to `255.255.255.0`; the address is kept | — |
| `mask` is not a run of ones then zeros | the port keeps no address | `E_IFACE_BAD_MASK` |
| `ip` is not an IPv4 address | the port keeps no address | `E_IFACE_BAD_ADDRESS` |
| `ip` with no `mask` | the port keeps no address | `E_IFACE_NO_MASK` |

A document holding one bad address loads — the rest of the lab is intact and the port is fixable in place — rather
than being refused wholesale, which is what happened before: the load answered `400 Invalid IPv4 address: 300.1.1.1`
and the board was never replaced. The message names the port and the value.

### A saved lab reopens with its conversations still in it

The flow table lives on the topology — it is runtime state of the board — but
`serialize()` never wrote it and `fromJSON()` never read it. So a lab with an
established TCP flow, saved to disk and reopened, came back with an **empty flow
table**: the reloaded board said nothing was connected while the document said a
conversation existed. One more surface that had the fact and one that did not (#1435).

Now `serialize()` writes `flows` (id, state, hops, counters) with the board, and
`fromJSON()` restores them. A document carrying a flow whose endpoints are **not on
the board** is refused the flow, not the board: it is reported in `loadIssues`
(`E_FLOW_GHOST_ENDPOINT`, naming the flow and the missing endpoints), exactly like a
cable that cannot be restored — and the board still opens. The id allocator is advanced
past any restored `flow-N` so the next flow cannot collide.

`test/flows-survive-save-load.test.js` pins it, 16 checks: the round trip (same id,
same state, same hops), no id collision, ghost endpoints reported and dropped, and an
empty board serializing `flows: []` rather than omitting the key.

### A frame that died named the door that was shut

`_forwardL2()` builds its flood candidates from the ports that can carry a frame, then
filters them — a port the tree blocks, a port outside the VLAN, a port that is the far
member of the port-channel the frame arrived on. When nothing was left it emitted **one
sentence whatever had refused**:

```
no egress ports in VLAN 1
```

On a switch whose only other port the spanning tree had blocked, that sentence is false
twice. The port *is* in VLAN 1, and the same box already answers `show spanning-tree`
with the truth:

```
Fa0/1         alternate     blocking   (traffic dropped)      <- show spanning-tree
Fa0/2 ...     1 drop (no egress ports in VLAN 1)               <- show interfaces, same frame
```

Two surfaces on one box, disagreeing, and the counter is the one an operator acts on: it
says VLAN, so the VLAN gets re-checked, and the VLAN was never the problem. It is also
the sentence `_lastDiscard()` hands to a failed `ping`, so the wrong words reach the
report as well as the counter.

Each refusal now names itself, because the three are three different answers:

```
no egress ports: spanning tree blocks Fa0/1
no egress ports: the only other port is a member of the ingress port-channel
no egress ports in VLAN 10            (kept: where the port really is outside the VLAN, this was always true)
```

Where the reason sits in `_lastDiscard()` did not move. Naming the tree does not make it
a different *kind* of cause — a tree block on a redundant path is not the reason a ping
failed, so ranking it with the port causes would have been a new lie in place of the old
one. The rank slot now matches both wordings (`no egress ports`) instead of only the VLAN
one, so the priority is the same as before the fix.

`test/flood-refusal-reason.test.js` pins it, 24 checks: the blocked port named by both
surfaces on the same box, the frame counted once rather than once per blocked candidate,
the payload filing it under the same sentence as the console, a genuine VLAN refusal
still saying VLAN, the hairpin naming the bundle, and the ranking unchanged.

### A route nobody could use read as installed

`routeNote()` asked which port a route leaves by, and when the answer was *none* it
returned no note at all — so the row was reported as healthy. On a router holding only
`10.0.0.1/24`:

```
r1(config)# ip route 192.168.50.0 255.255.255.0 172.16.9.1
r1> show ip route
S     192.168.50.0/24 [1/0] via 172.16.9.1              <- no caveat: reads as an installed route
r1> ping 192.168.50.5
"no usable egress interface"                             <- the data plane could not use it at all
```

The table already knew how to say a row cannot carry anything — `(not installed: …)`,
`(administratively down (shut down))`, `(gone)` — but the one case where there is
**nowhere to send the packet** said nothing. And `Gateway of last resort is 172.16.9.1`
named a gateway no packet could reach.

The row is still printed, because it *is* configuration and `routeTo()` still finds it —
exactly like a connected route on a shut port — but it now carries the reason:

```
S     192.168.50.0/24 [1/0] via 172.16.9.1  (no interface on the subnet of next hop 172.16.9.1)
S     192.168.50.0/24 [1/0] via 10.0.0.99   (next hop 10.0.0.99 would leave by Gi0/0, which cannot carry: administratively down (shut down))
```

The two shapes are kept apart on purpose: a next hop no interface is on the subnet of is a
**routing** problem, a next hop whose port is shut is a **port** problem, and they send a
reader to different fixes. `egressCandidateFor()` answers the second question — which port
would carry this next hop if it could — because `egressFor()` only looks at ports that are
up, so a shut port's subnet used to read as "no interface at all".

The data plane's drop says the same thing, and names the destination it was routing to
(`no interface on the subnet of next hop 172.16.9.1 (route to 192.168.50.5)`), instead of
the sentence that named neither. `Gateway of last resort` no longer names an unusable
default; when a reachable one sits beside it, that is the one named.

`test/route-next-hop-unreachable.test.js` pins it, 27 checks: the row's note on both
surfaces, the counters filing the loss under the same sentence once, the gateway line
choosing the reachable default, a reachable next hop staying plainly healthy (and failing
as ARP silence, not as a routing problem), the shut-port and missing-port shapes, and the
ranking — an unreachable next hop now outranks silence and outranks a policy denial on a
device the packet never reached, because the frame never left this box.

### A switch that cannot route answered with a router's table

A Catalyst 2960 forwards no IP packets, so it has no routing table to print. The console gave it one anyway,
because every device was answered by the same printer:

```
sw1> show ip route
Codes: C - connected, S - static, O - OSPF, B - BGP
S*    0.0.0.0/0 [254/0] via 10.0.0.1
```

Those two lines are the router's shape twice over: the codes legend belongs to a table, and the `S*` row is the
`ip default-gateway` this box keeps for its own management traffic, dressed as a route. A real box answers with
three lines and no table at all — the gateway, the header of its host/redirect cache, and the line that says
nothing is in it:

```
sw1> show ip route
Default gateway is 10.0.0.1
Host               Gateway           Last Use    Total Uses  Interface
ICMP redirect cache is empty
```

The first line is `Default gateway is not set` when no gateway was configured. The shape follows the routing
capability, not the vendor: a box that forwards keeps the legend and the `Gateway of last resort` sentence.
The evidence is two Cisco configuration guides that verify `ip default-gateway` with `show ip route`, two field
captures of the negative form on a 2960 and a 3560, and the `show ip redirects` command reference for the
header's column widths — `research/show-ip-route-host-table.md` records what is known and what is not.

The host cache under the header is not modelled, so it prints empty in the wording a box with nothing cached
uses; that is the one part of this answer that is a stand-in rather than a measurement.
`test/show-ip-route-host-table.test.js` pins it.

### A blocked port was painted green

Three switches cabled in a triangle, and the tree must shut one port to keep the loop out.
The console said so plainly:

```
s1> show spanning-tree
Interface           Role Sts Cost      Prio.Nbr Type
------------------- ---- --- --------- -------- -------
Fa0/1               Root FWD 4         128.1    P2p
Fa0/2               Altn BLK 4         128.2    P2p
```

(The table prints the device's cells; at the time of the bug it spelled them out as
`alternate  blocking  (traffic dropped)`, and that sentence is still the payload's tooltip wording.)

`Prio.Nbr` is `128.<n>`, the port's place in the chassis port table rather than a number derived from the
name — so `Fa0/2` is `128.2` here — in the nine-wide field the machine-recorded capture gives it
(`research/stp-port-table-prio-nbr-column.md`). This excerpt used to carry a four-cell header from before that
column landed, running `Cost` straight into `Type`; the console has printed five cells since, so the
five-cell header above is the shape `show spanning-tree` answers with on a current build.

The board drew `Fa0/2` exactly like `Fa0/1`: green, patched, healthy. The one rule all
three views ask — `portState()` in `web/faceplate.js` — knew about a shut port, an unplugged
socket, a link-down cable and a shut peer, and nothing about the tree. The state payload did
not carry the tree either, so no view *could* have known. An operator watching the canvas
while traffic died had one screen saying the port was fine and another saying the frames were
being thrown away.

The tree is now published, per bridge and per physical port, from the same computation the
console reads:

```json
"runtime": { "s1": { "stp": {
  "Fa0/1": { "state": "forwarding", "role": "root",       "blocked": false, "text": "forwarding" },
  "Fa0/2": { "state": "blocking",   "role": "alternate",  "blocked": true,  "text": "blocking (traffic dropped)" }
} } }
```

and `portState()` takes it as one more fact, in the same shape as the others:

| facts | verdict | text |
| --- | --- | --- |
| `enabled: false` | `down` | administratively down |
| `cabled: false` | `notconnect` | down (no cable) |
| `blocked: true` | `blocked` | blocking (traffic dropped) |
| `blocked: undefined` | `cabled` | up |

Three decisions worth keeping:

* **`blocked` is its own state, not `down`.** A redundant lab blocks ports by design; painting
  22 ports red on a healthy triangle would report a working tree as a broken board — the same
  trap `notconnect` avoids for empty sockets. It gets amber, which is the panel's "look here"
  colour, and red stays for real alarms.
* **Order matters and is asserted.** A shut port is reported shut even when the tree also
  blocks it; an unplugged socket is reported unplugged. Each fact keeps its own sentence.
* **An unknown tree is not a forwarding tree.** `stpVerdict()` answers `undefined` for a box or
  port the payload never mentioned, and `portState()` treats `undefined` as "nothing to say".
  A view given an older payload stays exactly as it was rather than inventing a verdict.

A port whose frames the tree drops could also be a **member of a bundle** the tree shut, so
the payload marks every physical member the tree blocked, not the logical port name — the
members are what the board draws.

`test/stp-port-state.test.js` pins it, 32 checks: the payload names the one blocked port in a
triangle and its role, the console row prints the device table's `Altn BLK` cells while the payload
keeps the detail view's `blocking (traffic dropped)` sentence, a router publishes no tree at all,
the four facts keep their own verdicts, `undefined` stays unchanged, and the canvas and the
inspector both route through the shared rule (checked statically, so neither can quietly go back
to asking `enabled` on its own).

### "No such port" was the answer to a question about a view

Twelve words that are views under `show interfaces` in IOS — `switchport`, `trunk`, `status`,
`description`, `counters`, `summary`, `capabilities`, `transceiver`, `errdisable`,
`flowcontrol`, `history`, `stats` — all answered the same thing:

```
s1> show interfaces switchport
% No interface switchport on Switch (L2)-s1
```

That is the sentence a mistyped port name gets, and it is the wrong lesson: the port is fine,
the **view** is not here. An operator who typed a command they know from IOS was told a socket
did not exist, so the next thing they check is the port name — which was never wrong. Worst of
all, `show interfaces ?` — how a reader asks what may go in that position — answered
`% No interface ? on Switch (L2)-s1`.

A word that is a keyword is now reported as one, and the refusal points at the command that
does answer the question:

```
s1> show interfaces switchport
% `switchport` is a view, not a port: this console has no `show interfaces switchport`.
  A port's own switchport line is in `show interfaces <port>`; VLAN membership is in `show vlan brief`.
```

The table holds a thirteenth entry beside those twelve: `brief`. It is there from the other side —
`show ip interface brief` is a view of its own, so the bare `interface` alias must not be rewritten into
`show interfaces brief` — and `show interfaces brief` answers with the same keyword sentence, naming the
command that does answer the question.

Three rules the fix keeps:

* **The port table is asked first.** A device with a port genuinely called `status` still prints
  that port; the keyword table is consulted only after the name resolves to nothing.
* **Every command the advice names is run by the test.** Advice that does not run is another way
  of wasting the reader's time, so `show vlan brief`, `show version` and `show lldp neighbors`
  are executed and required to answer, not merely mentioned.
* **A near-miss on a real port is still a missing port.** `show interfaces Fa0/9x` keeps the
  `% No interface …` sentence: only the view words in that table take the new path, and `?`/`help` get
  a usage line instead of an error.

`test/show-interfaces-view-keywords.test.js` pins it, 97 checks: for each of the twelve words the
answer names it as a view, never as a missing port; the offered commands are executed; a bogus
port and a real port answer exactly as before; `?` and `help` print usage; case does not matter;
the words live in one named table and the console asks it; and the keyword check is after the
port lookup in the source, so a port named like a keyword still wins. The remaining 26 checks are the
port-first spelling — `show interfaces <port> counters` — held to that same table.

### A reopened lab announced nothing

```
sw> show lldp neighbors                          after the save, reopened and asked again
Device ID           Local Intf     Hold-time  Capability      Port ID
Router-r1           Fa0/1          120        R               Gi0/0
PC-p1               Fa0/3          120        S               eth0

Total entries displayed: 2
```

Before the fix the same view printed `(none - no LLDP has been heard on any port)` for every port, with both
cables in the document.

Neighbour rows are not stored state — they are *announced*. The board announces when a cable is plugged
(`refreshNeighbours()`, the call the UI makes after `addLink`), and a load is that same event: every cable in the
document is being added right now. `Topology.fromJSON()` marked nothing, so the simulator built on a reopened lab never
announced, and every port claimed its far end had never been heard from with the cables all in place — which is the
#1457 symptom (a list that blinded both ends of a cable) arriving by a different road.

Now `Topology.fromJSON()` marks the board it built (`loadedFromDocument`), and the `Simulator` constructor announces
once for such a board: PoE budgets, LLDP to the far end, router advertisements — the same three things a cable being
plugged does. A board built in code is untouched and still announces nothing until something asks it to, so nothing
about a fresh lab changed.

Two things this deliberately does **not** invent:

* **the MAC table is not restored** — an entry is learned from a frame, so a reopened board holds exactly the table a
  live board holds after the same announcement, and a board that has announced nothing holds none. The test asserts
  that equality rather than a fixed list;
* **counters stay a fresh run** — they belong to a run, not to a lab, and the announcement is counted on the wire the
  way #1457 settled it.

Save → load → save is byte-identical: the announcement touches the run's counters, and the document carries neither the
announcement nor the neighbours.

`test/neighbours-on-load.test.js` pins it, 27 checks (#1521 added the reopened-board cases, taking it from 20);
reverting the two engine halves it covers — `Topology.fromJSON()`'s neighbour hydration and the announce-on-load in
the `Simulator` constructor — fails 12. Neighbours green: `lldp` 27,
`show-lldp` 24, `lldp-across-trunk` 32, `flows-survive-save-load` 16, `spec-survives-load` 32,
`dhcp-leases-survive-save` 32, `state-payload-complete` 16, `examples-generated` 21, `counters-agreement` 32,
`interface-counters`, `link-state` 69, `stp-port-state` 32, `counter-payload`, `poe` 21, `poe-agreement`,
`poe-inference`, `config-roundtrip` 47, `pon-splitter` 33.

### A saved lab forgot who was holding which address

```
save a lab where two hosts hold DHCP leases, reopen it

p> nothing. `show ip dhcp binding` on the server:
   % no leases: nothing has asked this server for an address yet
```

The leases live on the topology (`topo.dhcpStates`, aliased by the simulator) — which is exactly the state the
document is meant to carry. `Topology.serialize()` wrote the **flows** for that reason (#1435) and never wrote the
**leases**, so a server that had answered two hosts re-opened claiming nobody had ever asked, and handed the same
addresses out again as if they were new.

The same shape of mistake sat in the view. A lease's state is a fact about time, and `dhcp.leaseTable()` only states it
when it is asked at an instant; without one, rows carry no `state` at all. The summary then subtracted the lapsed count
from the total and called the remainder *active* — a claim about time the engine had explicitly declined to make:

```
10.0.0.100  02:00:00:00:02:00  LAN  -
2 active binding(s); the lease clock runs from the instant the lease was granted
```

Now:

* **the document carries the leases**, under `dhcp: { <deviceId>: { leases: [...] } }`, written only when a device
  holds one — so a board without a DHCP server produces byte-identical documents and the checked-in examples are
  untouched. The codec lives in `engine/dhcp.js` (`leaseStateToJSON` / `leaseStateFromJSON`), because that module owns
  the lease state's shape: two Maps that JSON cannot write become one list of leases, and come back as two Maps rebuilt
  from that one list, so a document can never restore a MAC map and an address map that disagree. An entry naming a
  device that is not on the board is skipped, and one address keeps one holder — the rule the running server applies;
* **without a clock the view states no lease state**: the column reads `no clock` and the summary counts bindings, not
  states — `2 binding(s); no clock is set, so none is lapsed or active yet - the expiry is counted from the instant each
  lease was granted`. With a clock the same rows read `60s` and `lapsed (address free)` again, exactly as before.

`test/dhcp-leases-survive-save.test.js` pins it, 32 checks; reverting `engine/` fails 12. Neighbours green: `dhcp` 134,
`dhcp-bindings` 67, `dhcp-pool-undo` 53, `state-payload-complete` 16, `flows-survive-save-load` 16,
`spec-survives-load` 32, `examples-generated` 21.

### A config that claimed lines nobody typed

```
p> show running-config
! PacketForge running-config
hostname PC-p
ipv6 gateway fe80::ff:fe00:100                            <- arrived in a router advertisement
interface eth0
  ipv6 address 2001:db8:1::ff:fe00:200/64                  <- formed by the host from that advertisement
  ipv6 address autoconfig                                  <- the only line anyone typed
exit
```

`show running-config` answers "what did I configure". It printed three IPv6 facts, one of which was configuration. The
address formed by SLAAC is stored where a typed address is stored (`config.ip6[name]`, tagged `autoconfig: true`), and
the default gateway learned from an advertisement is stored in `config.gateway6`. Both were printed as if typed, so a
port that had *asked* for autoconfiguration also claimed a pinned address — and a config copied from it would have
handed another host this one's EUI-64 address as a static address.

In the other direction, `show interfaces` said nothing about IPv6 at all: the address a host had just been pinged on was
readable only in `show ipv6 nd`, and the **link-local** every RS and NS is sent from — derived from the MAC, so absent
from every config by construction — was readable nowhere.

The rule is one sentence: **the config reports what was configured; the views report what is true.**

* `show running-config` prints `ipv6 address <addr>/<prefix>` only when the address was typed, and `ipv6 gateway` only
  when the gateway was typed. A learned address is still described by the `ipv6 address autoconfig` line that produced
  it; a learned gateway is described by `show ipv6 nd`;
* `show interfaces` reports the address the port holds — `ipv6: 2001:db8:1::10/64`, or
  `ipv6: 2001:db8:1::ff:fe00:200/64 (autoconfig)` for a formed one, or
  `ipv6: autoconfig, no address yet (waiting for a router advertisement)` for the failure mode — followed by the
  link-local. A port with no IPv6 prints no line, so every IPv4 lab prints exactly what it printed before;
* `show ipv6 nd` names the default gateway's provenance: `(learned from a router advertisement)` or `(configured)`;
* **configuration outranks a dynamic protocol.** A gateway somebody typed is no longer replaced by the next
  advertisement — otherwise `ipv6 gateway` was a knob that silently un-set itself. Typing one takes ownership back
  (`gateway6Learned = false`), and the flag travels in the saved document, so a reopened lab does not start printing a
  learned gateway as configuration.

`test/ipv6-provenance.test.js` pins it, 33 checks; reverting `engine/` fails 16. Neighbours green: `ipv6` 235,
`ipv6-slaac` 165, `ipv6-wire` 33, `ping-ipv6` 41, `config-roundtrip` 47, `config-completeness` 59,
`state-payload-complete` 16, `examples-generated` 21, `flows-survive-save-load` 16, `show-interfaces-port` 47,
`show-interfaces-view-keywords` 97, `spec-survives-load` 32.

### The address that was read as a name

```
p> ping 2001:db8:1::1
% Could not resolve "2001:db8:1::1": SERVFAIL - no device in this lab hosts a DNS zone, or no listed server answered
% Nothing was sent. Check the zone on none, or the name servers this device asks.
```

An IPv6 lab could be addressed, routed, announced - and not pinged. The address check in front of the resolver was
IPv4-only (`net.ipToInt`), so every literal IPv6 address fell through to the name path and came back as a DNS failure
about a "name" that is an address. Meanwhile `Simulator.ping6()` has been in the engine all along: it sends ICMPv6 echo
requests, runs neighbour discovery, and models the same latency as IPv4. The console simply could not reach it.

A literal IPv6 address is an address, not a name. The console now recognises one (`ipv6.parseIpv6`), never offers it to
the resolver, and prints the report both families share:

```
p> ping 2001:db8:1::1
Type escape sequence to abort.
Sending 5, 100-byte ICMP Echos to 2001:db8:1::1, timeout is 2 seconds:
!!!!!
Success rate is 100 percent (5/5), round-trip min/avg/max = 0.103/0.103/0.103 ms
```

* **one report, two families.** The marks line and the success rate come from a single helper, so `ping 10.0.0.1`
  and `ping 2001:db8:1::1` cannot drift into two different-looking answers - and neither grows a per-echo sentence,
  because a box prints one character per echo and then the rate (`research/ping-report-shape.md`);
* **the count and the instant mean the same thing.** `ping <v6> 2`, `ping <v6> 0` (refused) and
  `ping <v6> 2 at 60000` behave exactly as their IPv4 counterparts - including at a mid-convergence instant, where both
  families give the same answer, and the session is left at the instant it arrived with;
* **a malformed literal is refused as an address**, with the reason: `% Invalid IPv6 address: 2001:db8:::1 (':' runs
  longer than '::' are invalid)`. It is never handed to DNS;
* **nothing IPv4 changed**, name resolution included: `ping nosuchname.lab` still resolves through the lab's servers
  and still explains SERVFAIL.

`test/ping-ipv6.test.js` pins it, 41 checks; reverting `engine/cli.js` fails 30. The help row for `ping` now says
"IPv4 or IPv6".

A limitation this does not change, and does not hide: the engine answers nothing for a device's **own** address over
either family (`ping 10.0.0.10` from that host also times out), so `ping <v6-self>` behaves exactly like its IPv4
counterpart rather than pretending to be loopback.

### The address two boxes answered for

```
two hosts in one VLAN, both configured 10.0.0.10

r1> ping 10.0.0.10 4
!!!!
Success rate is 100 percent (4/4), round-trip min/avg/max = 0.103/0.103/0.103 ms

r1> show ip arp
Protocol  Address          Age (min)  Hardware Addr     Type    Interface
Internet  10.0.0.10        -          0200.0000.0300    ARPA    Gi0/0/1
```

Nothing in that output is a lie and nothing in it is the whole truth. Two boxes hold the address; the table shows one
of them, with the confidence of a row that has no competitor. The next ping may go to the other, because the binding
is whatever reply arrived last — which is why this reads as "the lab is flaky" rather than "the lab has a duplicate
address", and why it survives a save, a reload and a fresh run.

The ARP table is keyed by address alone, so `Device.learnArp()` overwrote the first answer with the second and the
fact went nowhere. The router is the only place both answers exist, so that is where it is written down:

* **`Device.noteArpConflict()`** records an address answered by a second hardware address, keeping both MACs and the
  port they were heard on. It records nothing when the answer comes from the same MAC (a neighbour refreshing its
  entry is the ordinary case) and nothing when the second answer arrives on a *different* port — two subnets may
  legitimately reuse an address, and inventing a conflict out of that would be its own defect;
* **the binding itself is unchanged.** The table still holds the most recent answer, because that is what the engine
  acts on. The note is added beside it, never instead of it;
* **`show ip arp` says it in a sentence**, under the table it contradicts:

  ```
  10.0.0.10 is claimed by 2 hardware addresses on Gi0/0/1: 0200.0000.0200   , 0200.0000.0300   
    this row shows the one that answered last; traffic to 10.0.0.10 goes to whichever answers next
  ```

  The second line is the part an operator cannot infer from the first: a contested address is not a curiosity, it is
  traffic that moves;
* **the clash travels with the row** (`arpRows()` carries `conflict`), so a panel reading the same data cannot
  present the address as settled, and an `arp-conflict` event goes on the wire for the packet view.

Deliberately not done: the two hosts themselves stay quiet. A real stack detects a duplicate address from the other
box's ARP claim and logs it (`%IP-4-DUPADDR`), and modelling that is a new protocol behaviour rather than a view
telling the truth about data it already had — so it is left for a decision, not smuggled in here.

`test/arp-conflict.test.js` pins it, 26 checks; reverting `engine/` fails 10. Neighbours green: `show-arp` 36,
`arp-ageing` 31, `runtime-agreement` 10, `show-argument-refusal` 97, `show-ip-spellings` 70, `dhcp-bindings` 67,
`lldp` 27, `vrrp` 94, `ping-ipv6` 41.

### The log named a mechanism instead of saying what happened

The event log is the panel whose job is to explain what happened to a frame. It renders every simulation event
through one switch, and any type that switch did not know fell through to `default: return e.type` — so the row read
`flow-refused`, or `vrrp`, or `tap`. Not an error, not a blank: a row that names a mechanism instead of saying what
happened, in the one place a learner goes to find out.

Seventeen of the fifty-four event types the engine emits were in that state, including one added the day before the
gap was found. The cause is structural, not clerical: nothing connected the engine's event vocabulary to the legend,
so a new `_emit({ type: … })` was silently a new bare token in the log.

What holds it now:

* **every emitted type has a sentence**, with the numbers and addresses the event actually carries — a flow names
  both ends and its number, a VRRP election names the winner and the priority, a NAT refusal names the translation
  that failed;
* **a case may only read fields its event carries.** A sentence written against a remembered payload prints
  `undefined` in the panel meant to explain things, so the test reads each emit site's field list from the engine's
  own source and compares it with what the legend case touches. It found one while being written (`flow-reset` read
  `e.proto`, which that event does not carry — a reset is TCP by definition);
* **failures are coloured as failures.** A duplicate address, a NAT drop, a refused tap injection and a refused flow
  join the existing drop class rather than passing as ordinary chatter;
* **`test/event-legend.test.js` enumerates the vocabulary from `engine/`**, not from a hand-written list: every
  `_emit({ type: … })` and `events.push({ type: … })` must have a case, no case may outlive the event it describes,
  no type may be described twice, and every real emit-site payload must render as a sentence. 18 checks; reverting
  `web/app.js` fails 10 and names all seventeen.

The general rule, worth stating once: **a view may not display a token it cannot explain.** If the engine can emit
it, the panel says what it means — and the connection between the two is a test, not a habit.

### A reopened lab forgot what its hardware was made of

```
s1# (the run drawn on the board)
% OLT/gpon0/1 <-> PON Splitter 1:32/uplink: downstream at 1490 nm Path loss 31.3 dB
  exceeds the B+ budget of 28 dB by 3.3 dB. splitting costs 17.5 dB, fibre costs 13.2 dB

save, reopen, sweep the board
-> no errors, no warnings about the budget: the cable is simply there
```

A document states a device's identity, its ports and its configuration. `Topology.fromJSON` rebuilt the device
**spec** - the physical facts it was built from - from a hand-picked handful of keys (vendor, model, label, category,
capabilities, interfaces), and dropped everything else. Two rules died with it:

* the optical budget reads `spec.splitRatio` and `spec.ponClass`. A 1:32 splitter came back splitting nothing, so the
  path lost its 17.5 dB and a 60 km run the console refuses to draw sat in a reopened lab as a clean board;
* `isPassiveTap()` reads `spec.passive`. A passive tap came back as a box that learns MAC addresses, because the file
  no longer said what it was.

The fix is one rule: **a document states the spec facts the rules read.** `Device.serialize()` writes the spec minus
the keys the document already carries elsewhere (`interfaces` is saved port by port; `description`, `notes` and
`sourceUrl` are catalogue prose that does not belong in a lab), and `fromJSON` merges that record underneath the
document's own identity and ports. Documents written before this rule still open: they simply have no ratio to read.

After the change the same 60 km document reports

```
E_OPTICAL_BUDGET  OLT/gpon0/1 <-> Passive optical splitter 1:32/uplink: downstream at 1490 nm
                  Path loss 31.3 dB exceeds the B+ budget of 28 dB by 3.3 dB. splitting costs 17.5 dB,
                  fibre costs 13.2 dB
```

- the identical sentence the connect door refuses with, because it is the same check reading the same facts;
- and a *new* 60 km run drawn on the reopened board is refused again - the door was only ever open because the ratio
  had been forgotten.

`test/spec-survives-load.test.js` pins it, 32 checks; reverting `engine/device.js` and `engine/topology.js` fails 14.
A board's file is the lab, so it has to carry what the lab is made of.

### The list that blinded both ends of a cable

```
s1(config-if)# switchport trunk allowed vlan 10
s1# show lldp neighbors
  (none - no LLDP has been heard on any port)
Total entries displayed: 0

s1# show interfaces Fa0/1
  peer: s2/Fa0/1                        <- the cable is up and knows its neighbour
  switchport: trunk · native 1 · allowed 10
  1 drop (VLAN 1 not allowed on egress) <- a VLAN nobody mentioned
```

Trimming a trunk to the VLAN it is meant to carry is routine. It emptied both ends' neighbour tables, because the
announcement went out through the **egress VLAN filter** in `_emitFrame`: the LLDPDU was classified into the port's
native VLAN, the allowed list did not contain it, and the frame was refused — leaving a drop counter on a healthy port
that blamed VLAN 1 for something no VLAN had done.

LLDP is a link protocol, not customer traffic. It goes untagged to the nearest-bridge multicast group, and the allowed
list decides which switched frames the link carries, not whether its two ends may describe themselves to each other.
`_emitFrame` now recognises a link-scoped frame and sends it untagged **without** consulting the allowed list:

* the exemption is **LLDP only**. A customer frame in VLAN 1 out the same trunk is still refused with the same
  `VLAN 1 not allowed on egress`, and never reaches the wire — the test asserts both, frame for frame;
* the announcement is *counted*, so `show interfaces` reports `1 packets output` rather than a drop;
* nothing else moves: a shut port still announces nothing, a neighbour that is already known is annotated
  `down: peer shut down` rather than forgotten, access ports in any VLAN still advertise, and a default trunk behaves
  exactly as before.

The rule this keeps: a counter must name the thing that actually happened. "VLAN 1 not allowed on egress" was a true
sentence about a frame that should never have been offered to that filter in the first place.

`test/lldp-across-trunk.test.js` pins it, 32 checks; reverting `engine/simulator.js` fails 16.

### A verb eaten by a join, and the token nobody typed

```
s1(config-if)# switchport trunk allowed vlan add 30
% cannot parse VLAN token "add30"
```

The branch glued the tokens after `switchport trunk allowed vlan` together with no separator — deliberate, so that
`10, 20` and `40 - 42` typed with spaces still parsed — and that join also ate the verbs IOS puts in front of a list to
edit the one already there. The refusal quoted a token nobody had typed, and the only way to add a VLAN was to retype
the whole list from memory: exactly the mistake `add`/`remove` exist to prevent.

Editing a trunk's allowed list is an existing mechanism with an existing command; `add` and `remove` are that command's
other two forms. The verb is now read from the **token list** before anything is glued, and only the list is joined:

```
s1(config-if)# switchport trunk allowed vlan 10,20
s1(config-if)# switchport trunk allowed vlan add 30
Trunk on Fa0/1 allows VLANs 10,20,30 (added 30)
s1(config-if)# switchport trunk allowed vlan remove 10
Trunk on Fa0/1 allows VLANs 20,30 (removed 10)
```

Four decisions worth keeping:

* **An edit that changes nothing says so.** `add 10` when 10 is already allowed prints `already allows VLANs 10: the list
  is unchanged (10,20)`, and `remove 99` when 99 was never allowed is refused with the list it left alone. A silent
  success on a no-op teaches an operator that the command worked when nothing moved.
* **An empty list is a state, not a footgun.** Removing the last VLAN leaves a trunk carrying nothing, which is
  what `switchport trunk allowed vlan none` asks for and what a box stores; the subtraction reaches the same state
  and commits it rather than refusing it (`research/trunk-allowed-remove-everything.md`). `add 30` on an all-trunk
  is already true and says so. The empty list is the command's own word for it and is accepted
  (`research/trunk-allowed-vlan-none.md`).
* **`remove 10` on a trunk that allows all is the device's arithmetic, not an error.** It used to be refused because
  the remainder is 4,090 ids — "a line no operator would type and no diff would survive". That was a fact about this
  console's *printing*, not about the command: a switch prints an allowed list with runs folded into ranges, so the same
  configuration is one short line, and a Catalyst accepts the removal on a default trunk
  (`research/trunk-allowed-remove-from-all.md`). `switchport trunk allowed vlan remove 10` now answers
  `Trunk on Fa0/1 allows VLANs 1-9,11-4094 (removed 10)`, the backup writes that same line, and
  `show interfaces` says `allowed 1-9,11-4094` — a sentence and a backup that are now shaped like the box's.
* **A word is named as a word.** `banana` prints `% Unrecognized "banana": this console takes a list (10,20), a range
  (10-20), "all", "none", "add <list>", "except <list>" or "remove <list>"` — not a glued token. A genuinely malformed numeric
  list still gets the library's own message. (`except 20` was the example here until `except` became a form of the
  command: it inverts the named list over 1-4094 instead of editing the port's own, `research/trunk-allowed-except.md`.)
* **Everything that worked is untouched.** `10, 20` with spaces, `40 - 42` ranges, `all`, `no switchport trunk allowed
  vlan`, and the bare command's `% Incomplete command` all behave exactly as before.

After every edit the engine state, `show running-config` and `show interfaces <port>` are compared against each other,
and the line the config prints is typed back in to prove it is a no-op. `show vlan brief` is deliberately **not** one of
them: it is a view of the VLAN database, not of a trunk's allowed list. A VLAN the list names but nobody created has no
row, and a trunk appears in no row even when the VLAN does exist, so the test asserts that absence instead of agreement
(#1638, `research/vlan-brief-trunk-ports.md`).

A list that long is classified once per frame per port, so the parser is not allowed in the data plane either:
`normalizePortConfig()` copies an array that is already sorted, unique and assignable instead of re-parsing it, and
`vlanListIncludes()` keeps the membership set per array. The test's loose cost bound (2,000 frames, well under three
seconds) fails if that ever regresses.

`test/trunk-allowed-add-remove.test.js` pins the verbs, 58 checks; `test/trunk-allowed-remove-from-all.test.js` pins the
removal from the default list, the empty list a subtraction of the last VLANs reaches, and the shape it is printed
in: 55 checks, three of them on what a *pair* of ids prints as (`157,158` stays two ids; only a run of three or more
folds, #2414).

### The request that was answered with nothing

A pool of two addresses, three clients asking:

```
r1> show ip dhcp binding
Bindings from all pools not associated with VRF:
IP address      Client identifier / MAC       Pool              Expires in
10.20.0.10      02:00:00:00:02:00             LAN               -
10.20.0.11      02:00:00:00:03:00             LAN               -
2 active binding(s)…

r1> show ip dhcp pool
  Leased addresses               : 2
  Current index        IP address range                     Leased/Excluded/Total
  0.0.0.0              10.20.0.1 - 10.20.0.254              2 / 252 / 254

c> show interfaces eth0
  ip:  unassigned (dhcp)
```

Three views, each individually true, collectively useless. The binding table listed only the successes, so it looked
complete. `Leased addresses : 2` is what a pool that handed out two addresses says, and what a pool whose two
leases came and went also said. And `unassigned` is what a host with DHCP
switched off says. The one fact an operator needs — a client asked and was answered with silence, for a stated reason —
was in the event log the whole time, because the exchange has recorded every failure since it was written:

```
{"type":"dhcp","phase":"failed","reason":"pool-exhausted","dev":"r1","pool":"LAN",
 "detail":"pool LAN has no address left to offer"}
```

The three views now read that log, so there is exactly one sentence and three places it appears:

| view | before | now |
| --- | --- | --- |
| `show ip dhcp binding` (server) | only successes | `1 request(s) refused: pool LAN has no address left to offer (02:…:04:00, step 0)` |
| — and with no leases at all | `no leases: nothing has asked this server for an address yet` | `no leases: 1 request(s) were refused, none granted` — because "nothing has asked" stops being true the moment something asks |
| `show ip dhcp pool` (server) | `Leased addresses : 2`, index `0.0.0.0` | plus `% 1 request(s) refused: pool LAN has no address left to offer` |
| `show interfaces eth0` (client) | `ip: unassigned (dhcp)` | plus `dhcp: 1 request(s), no address - pool LAN has no address left to offer (from ISR 4331 branch router-r1) (step 0)` |

Two decisions worth keeping:

* **No new state.** Every surface reads the run's own event log, so no counter can disagree with the log and a lab
  restored from a file cannot lose the fact. It is the same source `dhcpBindings()` and `_lastDiscard()` already use.
* **The client line names the server.** A client cannot know why a server stayed silent; a lab can. The line says
  whose sentence it is (`from <server>`) rather than putting the server's private reasoning in the client's mouth.

`test/dhcp-refusal-visible.test.js` pins it, 33 checks: the refused request is counted once and named in all three
views; all three carry the engine's sentence verbatim, and the log holds exactly one such event; the exhausted pool's
next index reads `0.0.0.0`, which capacity alone did not say; the two clients that did get leases have no line to
explain; a pool that does not cover the subnet is refused with no lease to hide behind, and says so instead of
"nothing has asked"; and a lab where everybody got an address keeps every old answer word for word, including the
server nobody has asked.

### A reason read on one console described another box

```
a> show ip route
Gateway of last resort is 10.1.1.1 to network 0.0.0.0
S*    0.0.0.0/0 [254/0] via 10.1.1.1

a> ping 10.9.9.9
no route to 10.9.9.9                    <- printed on the host that HAS a route
```

The host sent to its gateway, the gateway had no route, and the gateway recorded the drop itself:

```
{"type":"drop","reason":"no route to 10.9.9.9","dev":"r1"}
```

`ping` handed the reader the drop's own words, and a reason is read on the console of whoever asked. So
the sentence was a claim about `a` — sitting three lines under `a`'s own default route. The event knew
who dropped it all along; the sentence did not.

A reason now names the box that recorded it **when that box is not the one the reader is at**:

| where the reader is | reason |
| --- | --- |
| `a`, whose gateway dropped it | `no route to 10.9.9.9 (dropped by r1)` |
| `a`, which itself has no route | `no route to 10.9.9.9` — no suffix: this *is* a statement about `a` |
| `r1`'s own counters | `device-wide 1 drop (no route to 10.9.9.9)` — a box does not name itself |
| `a`, whose frame a far switch refused | `switchport mismatch: … (dropped by s2)` |

The same words come out of both doors that report a dead path — `ping` and the flow open
(`E_NO_ROUTE`) — because both read their answer from the same event log and now pass it through the
same `_sayWhoDropped()`. Silent about a remote drop is not a neutral choice: it is a claim about the
local device, and it was false.

The suffix never moves the ranking of causes: with both a shut port at the source and an unreachable
gateway, the local shut port still wins and the gateway is not blamed for a frame that never left.

`test/reason-names-the-box.test.js` pins it, 19 checks: the host names its default gateway — it has no
routing table to print — and is still not blamed; the gateway it sent to has no default of its own;
the gateway names itself nowhere in its own counters; a source with no route gets a bare reason; a far
switch is named exactly once; the flow door uses the same sentence; a successful run invents no reason;
and the ranking is unchanged.

### The answer that names a port nobody asked about

```
s1> show interfaces counters errors
% No interface counters errors on Switch (L2)-s1          <- claims a port is missing
s1> show interfaces counters
% `counters` is a view, not a port: …                     <- the *same* question, answered properly
```

The view-keyword table was keyed on the whole phrase, so `counters` was a view and `counters errors` —
the same question with the word a reader adds after it — fell through into the port lookup and came
back as a missing port. The same held for `status detail`, `switchport brief`, `summary detail` and
every other view word with anything after it. A reader is told to go looking for a typo in a port
name they never typed.

The phrase is now looked up whole, then by its first word, and quoted back verbatim so the reader
sees exactly which phrase was not a port. The port table is still consulted **first** (the source
order is asserted), so a device with a port genuinely called `status` keeps its port.

The other half of the same defect, one word away:

```
s1> show port-channel summary
% Invalid show command: port-channel summary
s1> show etherchannel summary                            <- the same table, other name
Group  Port-channel  Protocol    Ports
------+-------------+-----------+-----------------------------------------------
1      Po1(SU)         LACP      Fa0/1(P) Fa0/2(P)
```

`show port-channel` is how most of the world spells this table, and the console knew the word from
its own `channel-group` line. It is now the same door, not a second table, so the two spellings
cannot disagree — and a refusal underneath names **the command the reader typed**, not the one it was
rewritten into: being answered about `show etherchannel` after typing `show port-channel` reads as a
non sequitur.

`test/show-view-phrase.test.js` pins both, 50 checks: six view words with six different tails are
each reported as views, never as missing ports, quoting the typed phrase; the bare word and the
phrase point at the same place; a typo, a near-miss port and a real port all answer exactly as
before; the port lookup precedes the keyword lookup in the source; `show port-channel`,
`show port-channel summary` and `show port-channel brief` print *exactly* what their etherchannel
counterparts print on a lab with a live bundle; a channel-group number after either spelling keeps
that one group's row instead of being refused, while a word that is neither a group nor a view is
refused by the name the reader typed, advice included; a device with no bundle answers both
spellings with the device's own empty table — the key, two zeros, the header and the rule, with no
`% ` error line in it; and all thirteen view words are still views.

### The view word after the port

```
s1# show interfaces Fa0/1 counters
% No interface Fa0/1 counters on Switch (L2)-s1          <- the port is right there
s1# show interfaces Fa0/1 counters
% `show interfaces Fa0/1 counters` is a view of Fa0/1, not a port name: this console has no
  `show interfaces Fa0/1 counters`. `show interfaces Fa0/1` prints that port's packet and byte
  counters; `show interfaces` prints them for every port.                   <- the corrected answer
```

`show interfaces [<port>] switchport` and `show interfaces [<port>] counters` are both IOS forms, so the
port-first spelling is the keyword form with a port named. The keyword half was fixed (#1443/#1449) and the
port half was not: the name lookup consumed the whole line, so `Fa0/1 counters` became a port name that
does not exist and the answer was the sentence a typo gets — one word after the door that had just been
made honest.

The prefix is now resolved by the same table `interface Fa0/1` uses, and only a tail the view table knows
(or the `?` key) is read as a view, so `show interfaces Fa0/99 counters` and `show interfaces Fa0/1
nonsense` still answer as missing ports. The whole phrase is still looked up as a port **first**, so a
device with a port genuinely called `counters` keeps it. The advice reuses the keyword form's sentence
with the port substituted, and where that sentence names no port (four entries do not), the answer ends
on the port's own block, so the command it prints is the one for the socket the operator asked about.

`test/show-interfaces-view-keywords.test.js` pins it, 97 checks: five tails are reported as views of the
named port and name that port's own command; the command they point at runs and prints the counters;
`?` after a port is a usage line, not a port called `Fa0/1 ?`; an absent port and an unknown tail keep
the port sentence; and all thirteen view words still answer the keyword form.

### The spellings IOS taught, on a console that has the views under other names

```
s1> show ip arp
% Invalid show command: ip arp
s1> show arp                                     <- the view was here the whole time
Protocol  Address          Age (min)  Hardware Addr     Type    Interface
Internet  10.7.0.2         -          0200.0000.0200    ARPA    eth0
```

Thirty years of IOS put `show ip arp`, `show ip interface`, `show ip access-lists` and `show ip vrrp` in operators'
fingers, and every one of them was refused on a console that has each view under another name. `show ip` alone and
`show ip ?` were refused too, so there was no way to find out from the console what `show ip` can be followed by.

The console answers them now, and the way it does is the point:

| spelling | what happens |
| --- | --- |
| `show ip arp`, `show ip access-lists`, `show ip vrrp` | **rewritten** to `show arp`, `show access-lists`, `show vrrp` — same door, so the two spellings cannot drift apart |
| `show ip interface` (bare) | rewritten to `show interfaces` |
| `show ip interface brief` | **not** rewritten: it is a view of its own and keeps its own door |
| `show ip interface <port> brief` | **rewritten** to `show ip interface brief <port>`: the vendor syntax is port-then-keyword, and the brief door answers one port (research/show-ip-interface-brief-port-form.md) |
| `show ip arp <address>` | rewritten with its argument, so the reader gets the useful refusal that says the whole cache is listed |
| `show ip protocols`, `show ip traffic` | no equivalent here, so the refusal names the commands that do answer the question |
| `show ip`, `show ip ?` | the list of what `show ip` can be followed by, ending at `help` |
| `show ip route <prefix>`, `show ip ospf neighbor`, `show ip nat translations`, `show ip dhcp binding`, `show ip bgp summary` | untouched: longer forms already have their own doors |

Three decisions worth keeping:

* **An alias, not a second implementation.** `show ip arp` and `show arp` print the same rows because they are the same
  code, so one cannot be fixed without the other. A parallel implementation would drift within a week.
* **Only the bare form is rewritten.** The obvious way to write this — map `interface` to `interfaces` wherever it
  appears — swallows `show ip interface brief` into `show interfaces brief`, which is not a view at all. The alias is
  keyed on arity for that reason, and the test reverts the guard to prove it.
* **A refusal names a command.** "Invalid" is the one thing a reader already knows. Where no equivalent exists the
  sentence names the commands that answer the question, and the test executes every one of them.

`show interfaces brief` had the same problem from the other side and joins the view-keyword table: `% \`brief\` is a
view, not a port: … \`show ip interface brief\` is the one-line-per-port view`.

`test/show-ip-spellings.test.js` pins it, 70 checks: every alias prints *exactly* what its target prints (compared
row for row, on a switch and on a router, with a resolved ARP row so an empty answer cannot pass); arguments are carried
through; `show ip interface brief` still differs from `show ip interface`; the six longer forms keep their own doors;
each pointer refusal is parsed for the commands it names and those commands are run; `show ip` and `show ip ?` list every
word the tables hold, and every word they promise is a command; `show interfaces brief` is a view that names a command
that answers; the redirect is checked to run before the first branch of `_show`; and `show arp` itself is unchanged.

### One cable, two answers about which VLAN a frame is in

Two switches joined by trunks whose native VLANs differ. Every check the board makes passes: the
medium is right, the speeds match, both ports are up, the distance is fine, `validateTopology()`
says `ok` with no warnings. And the traffic dies:

```
s2> show interfaces Fa0/1
  status: up, protocol: up
  1 drop (no egress ports in VLAN 10)          <- "no members in VLAN 10" on a box where the real
                                                  problem is the other end of this cable
s2> ping 10.9.0.2
"no ARP reply from 10.9.0.2"                   <- an inference, standing in for the recorded cause
```

`framesCompatible()` in `engine/vlan.js` has been the rule for *"do these two ports file a frame
the same way"* since the LAG rules landed, and its only caller was its own test. The two ends of a
trunk are exactly the pair it describes, so it is asked now — in the two places that can say
something:

| surface | before | now |
| --- | --- | --- |
| cable inspector (`validateTopology`) | no issues | `W_SWITCHPORT_MISMATCH` warning naming both numbers |
| the drop's reason | `no egress ports in VLAN 10` | `switchport mismatch: native VLAN 1 against native VLAN 10 on a trunk - the untagged frame was filed under VLAN 10 here, but s1 Fa0/1 sent it as VLAN 1, …` |
| `ping` | `no ARP reply from 10.9.0.2` | the recorded cause, because a mismatch is a fact and a missing reply is a conclusion |

Four decisions worth keeping:

* **A warning, not an error.** A trunk carrying no untagged traffic may legitimately disagree about
  the native VLAN. The cable is accepted; it says so. Refusing the cable would refuse a lab someone
  may be building on purpose.
* **One sentence, written order-independently.** `mismatchReason()` sorts the two numbers, so the
  cable inspector and the drop cannot describe the same cable with the digits the other way round —
  which is exactly what the first cut of this did, and what its own test caught.
* **The mismatch outranks "no ARP reply".** `_lastDiscard()` puts `switchport mismatch` above the ARP
  inference: a trunk that files frames differently is a recorded drop with one fix, while a missing
  reply is the conclusion drawn from it.
* **Only switchport pairs are checked.** A cable between two routed ports has no VLAN opinion and
  raises nothing.

`test/switchport-mismatch.test.js` pins it, 26 checks: the warning names both native VLANs and stays
a warning; matching trunks, matching access ports and routed cables raise nothing; access-VLAN,
trunk-against-access and allowed-list differences are each named (smallest first, so the phrasing is
canonical); the shared phrase appears verbatim in both the cable warning and the ping; the dropping
box counts exactly one drop under that sentence and says which end filed the frame under which
number; and a matching trunk is untouched.

### One state read shows both halves of one fact

`GET /api/topologies/:id` carries the board and each device's runtime tables. Two
runtime facts were missing from it:

- the **DHCP leases** — a client could read the board and see `a` holding `10.91.0.10`
  but not `r1`'s binding for the same address. The two halves of one lease, only one
  published. `/flows` had the flow table; `show ip dhcp binding` had the leases; the
  board payload had neither (#1433).
- the **flow table** — a flow opened and then a state read said nothing about it.

Now the payload carries `flows` (every conversation, with its `hops`) and
`runtime[id].dhcpLeases` (the same rows `show ip dhcp binding` prints, from the same
call). Because the lease state and the flow state live on the **topology**, not on a
request (#1427, #1429), two clients reading the same board read the same facts — and a
removal is visible in the same payload: delete the switch a flow crossed and the state
read shows the flow `reset`, with the reason, exactly as the delete's own answer did.

`test/state-payload-complete.test.js` pins it, 16 checks, against a real server.
### The reason a ping failed is the earliest cause, not the last

`ping` reports why nothing came back by reading the run's discard events **from the
end backwards**, so the reason it printed was the *last* discard — and the last one is
usually the least true. With the uplink shut and the ARP cache still warm:

```
replies: [{ success: false, reason: "peer port shut (r1 Gi0/0/0)" }]   <- correct: the wire is shut
```

but with a destination nobody owns (so the ARP request itself was dropped at the
shut port):

```
replies: [{ success: false, reason: "no ARP reply from 10.91.0.99" }]   <- the wire was shut, not silent
```

The end-of-run sweep that reports unanswered ARPs always lands *last* in the log,
so it always won — blaming silence for a frame that never left. And the reply only
searched the events *after* the ping started, so a shut port noticed earlier in the
run was invisible to it.

Now the whole run is searched, and the causes are **ranked**: a port or wire that
cannot carry the frame (`peer port shut`, `link administratively down`) first,
silence (`no ARP reply from X`) next, policy (`ACL … denied`, VLAN, NAT) last —
so a policy denial still outranks silence, and a shut port outranks both. The reply
also restores itself: `no shutdown` makes the same ping answer again, no stale
state.

`test/ping-reason-first-cause.test.js` pins all of it, 10 checks.
### One question, one answer: a lease is a fact about the lab

A DHCP lease used to be stored as a property of a *run*: `this._dhcpStates` was rebuilt
for every `Simulator`, and the server builds a fresh `Simulator` for every request. So the
client and its server were always in different requests. Measured against a live server,
with `r1 -- sw -- a/b` and both PCs on `ip address dhcp`:

```
request 1 (a pings)          -> a holds 10.91.0.10
request 2 (the board is read) -> a eth0 ip: 10.91.0.10     <- the client's half says yes
request 3 (r1 is asked)      -> "% no leases: nothing has asked this server for an address yet"
                                "In use: 0 of 41 address(es)"   <- the server's half says no
```

Two answers to one question, in one payload. And because every request started with an
empty allocator, the next client was handed the address the first already held — a conflict
the lab created and could not report. Inside one run the allocator also never honoured an
existing lease, so the clients traded addresses on every exchange (`.10 -> .12 -> .11`
across three runs) and no run could hold still.

So: lease state lives on the **topology** (`topo.dhcpStates`), exactly like the flow table.

- `show ip dhcp binding` in a later request sees the leases the earlier ones granted;
- `handleDiscover()` offers a client **the address it already holds** before the next free
  one, so a renewal keeps the address and two clients never trade;
- `/reset` clears the leases *and* the addresses they produced, together — clearing one
  without the other is the original contradiction. A typed address is configuration and
  stays; a DHCP-assigned one is runtime and goes;
- a deleted server device forgets its lease table (`Simulator.forgetDhcpState`), so a
  re-created id does not inherit the dead one's bindings;
- `leaseTable()` rows always carry their `pool`, and `show ip dhcp pool` counts a lease by
  membership in the pool, so `Leased addresses` is a fact and not `0 of 41` while two leases stand —
  and never prints `undefined` for a pool that cannot serve yet.

`test/dhcp-lease-one-answer.test.js` pins all of it, 24 checks, against a real server — including the
`Leased/Excluded/Total` row (`2 / 213 / 254`) and the index of the address it would offer next.
### A conversation cannot outlive its path

The flow table belongs to the topology, and nothing told it when the topology changed. With
`r1 -- sw -- h1` and one established TCP conversation:

```
DELETE /links/l1      ->  200, and flow-1 is still `established` across a board with no cable
DELETE /devices/sw    ->  200, and flow-1 is still `established` on a two-device board with no links
create a new `sw`     ->  the brand-new switch reports packetsIn 5, packetsOut 5, ports {1: 6/5, 2: 5/6}
```

The first two are a board and a description of the board that disagree — a state no packet
could produce, which nothing would ever correct. The third is worse than stale: a new device
inheriting a dead device's tally, so "is this switch passing traffic?" answers yes for a box
created a second ago.

What makes this checkable is that a flow already knows the answer. Every established flow
records `rec.hops` — the devices its own handshake crossed, read out of the events the
timeline already shows a person, collapsed from the there-and-back trail to the path and
with both endpoints on it. So removal asks a fact rather than guessing:

- a hop that is gone → `reset`, reason naming the device;
- two consecutive hops that are no longer cabled → `reset`, reason naming the pair and the cable;
- a flow whose path is untouched → **left strictly alone**, state, bytes and tally, because a
  lab that healed should not lose its conversation.

`DELETE /devices/:id` and `DELETE /links/:id` both report what they ended
(`resetFlows: [{id, reason}]`), and a device that is deleted takes its counters with it
(`flow.forgetDevice`), which is why a re-created id starts uncounted. A flow that is already
reset is never swept twice: one failure, reported once.

`test/flows-follow-the-board.test.js` pins all of it, 21 checks — including the two that keep
the rule from being over-eager: an unrelated device removal ends nothing, and a reset flow is
not reported again.
### A door refuses all of a body, or applies all of it

`POST /api/topologies/:name/interfaces/:device/:port` writes four things — the
address, `enabled`, `description` and the cage's role. It used to write them as it
went, in that order, and answer `400` the moment one was refused:

```
{"ip":"10.9.9.9","mask":"255.255.255.0","role":"bogus"}   ->  400, and the address is stored
```

The caller is told the change failed while half of it happened. After that the board and
the sentence about the board disagree, and a person who reads "refused", reloads, and
finds a configured port has no way to know which of the two to believe. #1413 promised
this door "changes nothing on refusal"; that held only when the refused field happened to
come first.

Now every field is checked before any is written, and a refusal reports **every** problem
in one response (`{ code, error, problems: [{code, error}, ...] }`), so a client that sent
three bad fields learns about three. The address and its mask are one field: an address
that is not an address is refused before the mask is asked about.

Two doors in the same handler were asking the wrong question:

- `!!body.enabled` meant `{"enabled": "false"}` — a string JSON clients really do send —
  set the port **enabled** and answered `200`, the opposite of the request with an `ok`.
  It is a boolean or a refusal now, and the refusal quotes what it was given.
- `description` accepted any type; it is a string or a refusal.
- and a role refusal said `1 cannot be bogus`, which reads as a count. It says
  `port 1 cannot be bogus`.

`test/interface-door-atomicity.test.js` pins it: nine refused bodies, each compared
against a byte-identical snapshot of the port's configuration, plus five accepted bodies
that must actually change it — because a door that refuses everything would pass the first
half.
### A position is a place, not just a number

Two doors set a device's position: `POST /api/topologies/:name/layout` (the drag, and
the tidy-up button) and `Topology.fromJSON()` when a document is loaded. Both asked
for `{ x, y }` with two **finite** numbers, and the endpoint kept its own copy of that
sentence inline while the engine asked `isPosition()`.

`1e308` is finite and it is not a place. `fitView()` takes the board's width as the
largest x minus the smallest; for two such positions that is `Infinity`, zoom clamps to
its 0.25 floor, `translate()` is handed `-1e308`, and the canvas draws nothing — with
"Fit to view" computing the same arithmetic, so the board cannot be recovered from the
UI at all. The lab is not lost; it just cannot be seen, which for a person is the same
thing.

The rule now lives in one place, `engine/topology.js`:

- `WORLD_LIMIT = 1e6` — pixel positions within a million of the origin. Generous on
  purpose: a person drags across a canvas, and the biggest lab the catalogue can build
  spans tens of thousands. It exists so the framing arithmetic stays finite.
- `isPosition(p)` — two finite numbers inside that world; `positionProblem(p)` — why
  something is not, in words, so a refusal and the rule cannot disagree.
- Both doors ask it. A bad entry is refused with `E_BAD_POSITION` and the reason, and
  **nothing is stored**; on load the entry is dropped and reported as
  `E_LAYOUT_BAD_ENTRY` ("outside the canvas - x and y are pixel positions within
  1000000 of the origin"), so the board still opens.
- `positions` that is not a map is `400` rather than `200 {ok:true}` that changed
  nothing; an id that is not on the board comes back in `ignored`, because a client a
  moment behind a delete should not be lied to.
- `web/canvas.js` `fitView()` checks its own result: if the centre of what it measured
  does not land inside the viewport, the framing failed and the default view is the
  honest answer. That covers documents written before the limit existed.

`test/layout-positions.test.js` walks one table of shapes through both doors and
requires them to answer identically, then loads the real `web/canvas.js` in a stub DOM
and asserts the property the limit exists for: every position the doors accept is one
`fitView()` can frame.

### Port names in URLs

A port name is not one path segment: `1/1/1`, `Fa0/1`, `Gi0/0/2`. `POST /api/topologies/:name/interfaces/:device/:port`
therefore takes **the rest of the path** as the name, and decodes it, so both of these reach the same port:

```
POST /api/topologies/default/interfaces/d1/1/1/5
POST /api/topologies/default/interfaces/d1/1%2F1%2F5
```

Until it did, the plain form split into extra segments and answered `404 unknown endpoint`, and the encoded form
answered `404 interface not found` - which meant the inspector's shutdown toggle did nothing at all on every port
named that way, and that is most of the catalogue. The control was rendered, wired, and inert; nothing in the
tests noticed because the tests drove the engine, not the URL.

### Ping, and what a destination is

`POST /api/topologies/:name/ping` — `{ src, dst, count?, atMs? }`. `count` is a whole number from 1 to 50 (the
default is 5, the repeat count an IOS-style box prompts with - `PING_COUNT_DEFAULT` in `engine/simulator.js:33`);
anything else is a `400` with `code: "E_BAD_COUNT"`, because a count is a loop bound and one request asking for a
billion echoes is hours of engine time. The engine clamps as a backstop, and its own answer carries both
`count` (what was sent) and `requestedCount` (what was asked for, `null` when nothing was asked) - but
**this endpoint relays `count` only**, so the clamp cannot be seen over HTTP: a count outside 1 to 50 is
refused above and never reaches the engine, and the answer a caller gets is `count`, `success`, `step`,
`dns`, `runAtMs`, `counters`, `runtime`, `events` and `replies`, with no `requestedCount` among them.
Relaying it beside `count` is the endpoint's to add; until it does, a client that needs both numbers asks
`Simulator.ping()` itself.

`atMs` is the instant to ask at, in milliseconds, and it is the same question the console spells
`ping <address> at <ms>`: it is how a lab that is still converging can be asked "will this work in five seconds?".
A value that is not a time at or after 0 is a `400` with `code: "E_BAD_INSTANT"`. The answer reports `runAtMs`
— the instant it was actually given at — so an answer can never be mistaken for one about a different moment.

The ping runs on `simForFlows(topo)`, like the console: one board, one accounting. Its frames are counted in the
port tallies `/flows` reports, so a ping sent over HTTP and a ping typed into the console are visible in the same
place. (The device totals in `counters` are *flow* accounting — transport payload — so ICMP deliberately does not
move them; the port tallies are *interface* accounting and count every frame.)

`dst` is an **address or a hostname**; a name is
resolved through the lab's DNS servers before a single packet is sent, and the resolver's verdict rides back in the
answer:

```json
{ "events": [...], "replies": [{ "success": false, "reason": "dns-nxdomain" }],
  "success": false, "dns": { "ok": false, "status": "NXDOMAIN", "serverIp": "10.0.0.1" }, "runtime": ... }
```

`dns` is `null` when the destination was an address. A name that did not resolve is **not** 0% packet loss —
nothing was sent — so a client that only looked at `replies` would report the wrong thing; the `dns-noerror`-style
reason on the reply says which. A destination that is not a destination at all is a `400`:

```
POST /api/topologies/default/ping  {"src":"d1","dst":"10.0.0.999"}
400 {"code":"E_BAD_DESTINATION","error":"dst "10.0.0.999" is not an IPv4 address (four octets, each 0-255)"}
```

Until #1377 that string reached the engine, which threw, and the answer was a 500 — a mistyped octet presented as a
server fault. The same question is asked in three places, so it is asked once per surface and checked against the
others: `engine/cli.js` `_ping()` for the console, the endpoint above, and `web/app.js` `pingTargetProblem()` for
the inspector's Simulate tab (`test/ping-surface.test.js` compares them).

### Transport flows

A ping proves a path carries one packet; a flow proves it carries a conversation.
`engine/flow.js` is the data model (header arithmetic, an MSS derived from the
path MTU, a small TCP state machine, and what each device listens on) and
`Simulator.openFlow()` drives it through the same forwarding path a ping uses, so
every SYN and every segment can be ACL-denied, NAT-translated or left unpowered.

- `POST /api/topologies/:name/flows` — `{ proto, srcDevice, dstDevice, srcPort, dstPort, bytes }`.
  `201` with `{ flow, mss, mtu, segments, events, counters, runtime }`; `400` with
  `{ code, reason }` when the flow could not open (`E_NO_ROUTE`, `E_ACL_DENY`,
  `E_POE`, `E_REFUSED`, `E_UNREACHABLE`, ...).
- `GET /api/topologies/:name/flows` — `{ flows, counters }`.
- `GET /api/topologies/:name/flows/:id` — one flow.
- `DELETE /api/topologies/:name/flows/:id` — four-way close (FIN, FIN-ACK, ACK).

Per-device `bytesIn/bytesOut/packetsIn/packetsOut` ride along in
`state.runtime[deviceId].counters`, so throughput can be drawn without a second
call. The flow table belongs to the topology and dies with it (`/reset` clears it
too).

### The same lab replays identically

Nothing in `engine/` reads a clock or rolls a die. Time is the simulator's own
`step`, identities are derived from names and ports, and a lease, a DNS cache
entry, an ARP entry or a NAT translation expires at a step count rather than a
timestamp. That is what makes a failure reproducible: the same document, driven
through the same sequence of commands, produces the same board - and therefore
the same payload - every time.

Three modules say so in a comment (`engine/flow.js`, `engine/nat.js`,
`engine/dhcp.js`) and `test/replay-identical.test.js` enforces it two ways:

- **statically** - no `Math.random(`, `Date.now(`, `new Date(`,
  `performance.now(`, `crypto.randomUUID(` or `process.hrtime` anywhere in
  `engine/*.js`, comments and strings excluded (the scanner is itself checked
  against a source that does contain one, so it cannot quietly stop working);
- **behaviourally** - the same lab built twice in one process, and again after a
  real wall-clock second, fingerprints the same (every `show` output plus
  `serialize()`); the same document driven through two independent servers with
  the same commands yields a **byte-identical** state payload; and reading one
  server's board a second later changes nothing, which is what would fail first
  if a clock-derived field were ever added to `fullState()`.

The fingerprint is also fed three *different* labs and required to tell them
apart - a different VLAN, a different address, one cable fewer - because a guard
that hashes nothing agrees with itself forever. And the payload being compared
has to be one traffic crossed: two empty boards are byte-identical too.

If a new mechanism genuinely needs wall-clock time, it belongs on the server
side of the socket (a request log, `Last-Modified`), not in engine state: a
payload that changes when nothing happened is a payload a client cannot use.

## The UI

`web/` is vanilla JavaScript + SVG with **no build step** — load it and it works.

- `canvas.js` — SVG rendering, pan/zoom, drag-to-move, port cabling, packet
  animation. Geometry is computed in a first pass so links can attach to ports.
- `app.js` — state, REST client, palette, inspector (device/config/console/
  simulate), context menus, keyboard shortcuts, WebSocket sync.

### An action that fails says so

`web/app.js` reports nearly every failure: `api()` records the failed call (so it
reaches a bug report) and rethrows, and the caller puts the reason in a toast, a hint
or the status bar. One did not:

```js
PFCanvas.on.move = async function (id, x, y) {
  topo.layout[id] = { x, y };
  try { await api('POST', '.../layout', ...) } catch (e) {}   // the drag was a save, and the save was lost
};
```

Drag a device while the position is refused (or the server is not there) and the box
stays where it was dropped: the canvas shows a lab that is not the lab on disk, and the
next reload - or another tab's next broadcast - moves it back with no explanation.

Now: the position is put back and the reason is shown. And the rule is pinned -
`test/ui-action-failures.test.js` scans `web/*.js` and requires every `catch` whose try
block calls `api()` to reach the user (`toast`, `setStatus`, `setLinkHint`,
`recordError`, writing into the page, or a rethrow), **or** to carry
`/* silent-ok: <reason> */`, which is a sentence a reviewer has to read. `console.error`
alone does not count: the person who clicked does not read the console, which was the
finding of #20.

The same sweep fixed one more silence: the palette's "someone asked for this" markers
were **emptied** when the forge was slow (`openRequests = []`), which is not "unchanged";
they are kept now.

### One source of position

The canvas keeps one table of where each socket is in world coordinates
(`portPos`, filled by `computeGeo()` during `render()`), and three things read it:
the cables that are drawn, hit testing, and the packet animation. Anything that
moves a box must keep that table true, or the picture and the behaviour drift
apart:

- **A packet travels socket to socket.** `animateEvents()` resolves each `frame`
  event's `fromIface`/`toIface` through `socketPoint()` — the same coordinates the
  cable is drawn along. Animating device centre to device centre (what it used to
  do) drew a dot that crossed empty canvas while the cable ran somewhere else, and
  after a drag it matched neither position (#1228).
- **A drag moves the cables with the box.** `dragPreview()` shifts the stored
  endpoints of the cables attached to the dragged device by the same delta, so a
  chassis cannot slide out from under its own cables during a drag.
- **A drag is redrawn on release.** `on.move()` persists the layout; the canvas
  then calls `render()` so the socket table and the drawing agree before the next
  ping, hit test or click.
- **`ensureGeoCurrent()` is the safety net**, run before an animation: if the
  layout has moved since the last render, geometry is recomputed and the cables
  redrawn rather than animating to a stale socket.

A device with no `layout` entry is drawn at a default position, and everything
that needs its coordinates takes them from that same drawing — no component
invents a position of its own.


## Adding a feature

The seams are deliberate. To add a new **protocol** (e.g. DHCP or TCP), extend
the simulator's `_tryProcessL3`/`_handleLocalIp` and add a CLI command. To add a
new **device**, drop a JSON file in `devices/`. To add a new **UI panel**, touch
`web/`. Each layer changes independently.

### The command that knew why and said "timed out"

`ping` is the first command anyone types in a lab, and it is the one that most often fails — an address not yet set, a
cable not yet made, a VLAN not yet allowed. `Simulator.ping()` has recorded a reason for every lost echo since #1431
ranked the causes by earliness, so the answer carried `no route to 10.0.0.99`, `no ARP reply from 10.91.0.10`,
`peer port shut (R1 Gi0/0/0)`, `ACL 101 denied (in)`. The console printed one line per echo and dropped the reason:

```
Type escape sequence to abort.
Sending 1, 100-byte ICMP Echos to 10.91.0.99, timeout is 2 seconds:
.
Success rate is 0 percent (0/1)
Request timed out (seq 0)                        <- the whole answer
```

The mechanism and the view disagreed about what the answer was, and the view won because it is the one a person reads.
This is the third instance of one species on this project: the packet log printed `flow-close` where it could have
said which flow ended (#1475), `show ip arp` printed one confident row where two boxes had answered (#1473), and now
`ping` printed a timeout where it could have said why. In each case nothing was *missing* from the model — the loss
was in the translation layer, and it degraded silently, because a plausible sentence hides a missing one.

**The fix is a sentence, and it had to be the right sentence.** `pingLossSentence()` in
`engine/simulator.js` counts the lost echoes by the reason the engine already recorded and hands them to
`dropsSentence()` — the phrasing `show interfaces` has used for port losses since #1417, lifted out of `cli.js` and
into the engine so both callers reach one function rather than two copies:

```
% Echoes lost: 4 drops (peer port shut (R1 Gi0/0/0) x4)
```

Longest reason first, `xN` for repeats, reasons past the third counted rather than hidden, and a reason that carries
its own brackets (`ACL 101 denied (in)`) quoted — because a reason printed inside the summary's brackets either nests
for a reader or closes the list early for a parser, which is the bug #1417 fixed one layer up.

Three deliberate silences, each of which is a rule rather than an omission:

* **converging is not loss** — a path that is still settling gets `% Still converging: stp on s1 (ready at 30000 ms)`
  and never a loss line, or a zero percent, that says packets were lost when none were sent (#1383);
* **no reason, no sentence** — a failure the engine could not attribute prints nothing beyond the timeout line.
  Inventing a cause to look complete is the defect, not the fix;
* **one line per command, not per echo** — four failed echoes are one statement about the path, so the count lives in
  the sentence instead of being repeated four times.

The browser's Simulate dialog computes the same sentence with a mirror of the rule, and
`test/ping-loss-reason.test.js` asks both surfaces the same ten cases — including a bracketed reason, five distinct
reasons, a success mixed with a loss, a converging path and a reasonless failure — and fails if the strings differ by
one character. A percentage says how much was lost; only the engine can say why, so the two are drawn together and
tested together.

The consolation of this species is that its fix is small: the fact was already computed and already correct. What it
needs is a surface willing to print it, and a test that notices when it stops.

### The fifth field the save path dropped, and the rate that said zero

Serial WAN links arrived with a rule the engine enforces at cabling time: exactly one end of a V.35 pair supplies the
clock, and a link with none or with two is refused. The clock itself was stored on the interface object and nowhere
else — not in the saved document, not in `show running-config` — so the guarantee the engine had just been given came
apart on the next load:

```
before saving:  clock 64000   validation clean      ping 100%   link runs at 0.064 Mbps
the document:   { name, type, speed, ip, mask, ... }   <- no clockRateBps
after reopen:   clock undefined   E_SERIAL_NO_CLOCK   link invalid, traffic stops
```

That is the fifth time this exact species has appeared in the save path — `spec` (#1459), DHCP leases (#1465), LLDP
neighbours (#1467), `speedMbps` and `maxRangeM` (#1405, #1321) — and each time the shape was the same: a per-port or
per-device fact added to the live object, and the serializer left alone because nothing in the test suite round-tripped
that particular field. The fix is four lines (`if (i.clockRateBps) doc.clockRateBps = i.clockRateBps;`, the matching
restore guarded against a document that says `-64000` or `"fast"`, and one line in the config writer), and the test is
a document round trip rather than an assertion about the field, because it is the round trip that was missing.

The same port also printed two number-shaped falsehoods, and they had one cause. `formatSpeedMbps()` rounded to whole
megabits:

```
speed: 2Mb/s (auto), link runs at 0Mb/s, duplex: full      <- a 1.544 Mbps port, a 64 kbps line
```

`2M` for a T1 and `0M` for a line that answers a ping are worse than no number: a reader who trusts the second one
concludes the link is dead. Rates under a megabit are now spoken in kilobits — `64K`, `115.2K`, `9.6K` — which is how
the people who use a serial line say it anyway, and the port block names the clock and the role it implies:
`link runs at 64Kb/s, DCE, clock rate 64000`.

Both halves are one lesson, which is why they were fixed in one change: **a fact the engine enforces must be a fact
the save carries and the console shows**, or the guarantee exists only until the page is reloaded. `show interfaces`
is the view that reads it back, so `test/serial-clock-survives-save.test.js` asserts the reopened block character for
character, not just the internal field.
