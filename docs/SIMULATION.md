# What the simulator actually does

An honest capability matrix for the PacketForge **engine**: what is modelled,
what is a documented approximation, and what is simply not there.

This page is written from `engine/*.js`. It is deliberately not written from
[README.md](../README.md). Where the two disagree, believe this page — [§11](#11-where-the-other-docs-overstate-the-code)
lists the disagreements so they can be fixed in the marketing rather than
discovered in a lab.

Read it before you design a lab around a feature, and before you claim a feature
in a commit message.

---

## How to read this page

| Tag | Meaning |
|-----|---------|
| **Modelled** | The behaviour is produced by a real code path. If you configure it, packets behave accordingly. |
| **Approximate** | Something is modelled, but a constant, a rule or a tie-break is a simplification. The code says which. |
| **Absent** | There is no code path. Configuring it usually succeeds and then does nothing. |
| **Unknown** | The code does not answer the question. Said out loud instead of guessed. |

Every claim carries a `file:line` citation. Citations also name the symbol,
because line numbers drift as the engine grows — if a number is stale, the
symbol will still find it.

Two conventions used throughout:

- **A "run"** is one call to `Simulator.ping()`, `openFlow()` or `pingScion()`.
  State that lives on a `Device` survives between runs; state that lives on the
  `Simulator` does not. `Simulator.reset()` (`engine/simulator.js:202`) rewinds
  a run, not the network.
- **A "step"** is one frame handed to one port. It is a hop count, not a
  duration — see [§8](#8-time-what-rtt-means-and-what-it-does-not).

---

## 1. The engine loop

Everything else on this page depends on how a run is sequenced, so it comes
first.

**Modelled**

- A frame is a plain object (`{dstMac, srcMac, etherType, ip, icmp, arp, l4, flow}`),
  built by `ethFrame()` at `engine/simulator.js:176`.
- Transmissions go on a FIFO array and `_run()` drains it synchronously, one
  `step++` per delivery (`engine/simulator.js:3656-3658`). The loop waits on nothing —
  no wall-clock timer, no coroutine, no concurrency: a run is a single-threaded drain
  that ends when the queue is empty. Simulated time is a separate axis, and this page
  uses it: the schedule below, the port states in §2.4, and the ageing in the
  *Approximate* list.
- Guard rails are loop detectors, not physics: `maxSteps = 8000`
  (`engine/simulator.js:244`) and a 100 000-iteration runaway guard
  (`engine/simulator.js:3655`). Exceeding either emits a `limit` event.
- Before the first packet, a run recomputes the world **once**, and which steps it
  runs is the entry point's own. `ping()` runs eight, in this order: spanning tree,
  PoE, the VRRP election, the DHCP pull, LLDP, router advertisements, OSPF, BGP
  (`engine/simulator.js:711-727`). The election comes before the pull because a host
  that takes its gateway from DHCP should pull the address something already answers
  for; both come before the announcements because a host with no address cannot be
  asked anything. `traceroute()` and `openFlow()` run the six without those two
  (`engine/simulator.js:861-866`, `engine/simulator.js:4629-4634`).
  `ping6()` runs five, without LLDP (`engine/simulator.js:2915-2921`).
  `pingScion()` runs PoE and the SCION paths alone
  (`engine/simulator.js:3268-3269`). That recompute is the *converged* answer, and it is no longer the only
  one: `Simulator.setRunTime(ms)` (`engine/simulator.js:495`) asks the same question at an instant, so at
  0 ms a port that will forward is still Listening and an OSPF route is still withheld — the timers in
  `engine/convergence.js` decide when each process is done. `Infinity` (the default) is the old
  "everything has finished" answer, and a cable change re-bases the schedule at the instant it moved, so a
  run does reconverge. See [CONVERGENCE.md](CONVERGENCE.md) and [LINK-STATE.md](LINK-STATE.md).
- Layer decisions are gated by `hasCap()`, through the predicates that name each
  token — `isL2()`, `isL3()`, `isHost()` (`engine/device.js:734-786`), with `isL3()`
  also requiring `ip routing` to be on — and the only capabilities the forwarding path
  actually consults are `l2-forward`, `l3-forward` and `host`
  (`engine/simulator.js:3981-3991`).

The pointers above were read off this tree (`97da585c`), and they had slid before: `_run()`'s loop
was cited at 3105-3112, then at 3158-3169, then at 3232-3241, and 3232-3241 is now the interface-counter comment
and an `_enqueue()` call - a reader following it learned how a frame is queued, not where a run is bounded. A
fourth pass re-measured every range in this section: `device.js`'s predicate block sits at 708-760 (quoted at
703-755 for `6d5c37c7`, itself 22 lines below the 681-733 that named it before), the forwarding gate at
3575-3585 (29 lines below 3546-3556), and the `openFlow()` and `ping6()` ranges had each stopped one line short
of the `computeBgp()` that closes them (4222-4228 and 2524-2531). `npm run check:citations` cannot catch this
class: it judges a citation only when the sentence names exactly one function and one line, and a bare range or
a bare number names no function to check it against. Each number above was read off the definition it belongs
to; the rest of this page's citations were not re-measured in the same pass.

A seventh pass, at `b1c892c3`, found this section's `engine/simulator.js` numbers fifteen lines short: #1771 gave
`resolveName()` a record-type argument and the comment explaining why an AAAA query may not fall back to
`answers[0]`, fifteen lines above the drain loop, so each coordinate below that function moved by exactly
fifteen. `_run()`'s drain 3571-3577 -> 3586-3592, the 100 000-iteration guard 3573 -> 3588, `ping()`'s eight
662-678 -> 677-693, `traceroute()` and `openFlow()`'s six 812-817 and 4547-4552 -> 827-832 and 4562-4567,
`ping6()`'s five 2849-2855 -> 2864-2870, `pingScion()`'s pair 3186-3187 -> 3201-3202, `setRunTime()` 446 -> 461
and the forwarding gate 3899-3909 -> 3914-3924. The `engine/device.js`, `engine/media.js` and `engine/flow.js`
cells needed nothing - #1771 did not touch those files, and each number still sits on the line it names.

An eighth pass, at `b13e7c6e`, re-measured the same block and found its cells had drifted by four
different amounts, because each was last read at a different tree. `ethFrame()` is at 176, not 142,
and `setRunTime()` at 495, not 461; `ping()`'s eight and `traceroute()`'s six are 34 lines on
(677-693 -> 711-727, 827-832 -> 861-866), `ping6()`'s five 51 (2864-2870 -> 2915-2921), and
`openFlow()`'s six, `pingScion()`'s pair and the forwarding gate 67 (4562-4567 -> 4629-4634,
3201-3202 -> 3268-3269, 3914-3924 -> 3981-3991); the `_run()` drain was 17 short (3639-3641 ->
3656-3658, the 100 000-iteration guard 3638 -> 3655). Two of the old ranges no longer describe their
own sentence at all - 677-693 is `_converged()` and `_stillConverging()`, and 3914-3924 is the LLDP
neighbour record - so a reader following either learned about code the sentence never mentions.
`engine/device.js`'s 734-786 still holds `isHost()`, `isL2()` and `isL3()`.

One number had gone stale on its own: the `dhcp-server` gate the Approximate list names is `engine/cli.js:2698`,
the line in `ip dhcp pool` that refuses a box without the capability. It read `2186` in the pass that wrote this
note, `2306` at `ba6c4582` (#1986 then put a further 62 lines above it) and `2368` when #1989 re-read this page
off `4d4cf59f`; three inserts above it on 8 December - #1995 (+17), #2019 (+20) and #2039 (+12) - moved it to
`2417`. The number an even earlier pass certified, `2038`, is the access-VLAN carrier push in switchport
configuration.

**Approximate**

- Device state (MAC tables, ARP cache, ND cache, PoE power state) lives on the
  `Device`, inside the `Topology`, so it persists across runs — which is what a
  real box does. Two of those tables age against the instant a question is asked:
  a MAC entry after 300 s of silence (`MAC_AGE_MS`) and an ARP entry after 4 h
  (`ARP_AGE_MS`). The rest do not: no ND reachable-time, no DHCP lease expiry by
  wall clock. An entry that nothing dated — written by a fixture — never ages.
  See §3.2 and [CLI.md](CLI.md#what-the-mac-table-remembers-and-for-how-long).
- The capability list at `engine/device.js:151-160` advertises more than the
  layer predicates consume: `isL2()`, `isL3()` and `isHost()` read `l2-forward`,
  `l3-forward` and `host` and nothing else. Three of its tokens have no reader
  anywhere under `engine/` today — `dhcp-client`, `firewall` and `wireless` — the
  pending list `test/capability-vocabulary.test.js` holds to exactly three, and
  the same three [`DEVICE_SCHEMA.md`](DEVICE_SCHEMA.md#capabilities) names. This
  bullet used to call six of them unread: the fourth pass re-measured the ranges
  on this page and took the vocabulary on trust, so the writers that landed since
  left it stale. `poe-pse` and `poe-pd` are read by the PoE predicates in
  `engine/media.js:1159` and `engine/media.js:1177`, and `dhcp-server` by the data
  path's listener table (`engine/flow.js:84` - a `dhcp-server` terminates UDP/67)
  and by the DHCP-server gate in `engine/cli.js:2698`. A token nothing reads is
  still what the guard forbids, so the three are pending decisions rather than
  behaviour. VLANs, LAGs and STP apply to any `l2-forward` device whether or not it
  claims them, which is why `vlan`, `lacp` and `stp` are no longer in the
  vocabulary at all (#1526) — the datasheet fact stays in the spec, but nothing
  advertises it as behaviour. See
  [DEVICE_SCHEMA.md](DEVICE_SCHEMA.md#capabilities), [§2](#2-ethernet-and-l2) and
  [§5.1](#51-dhcp--in-the-data-path-since-1051).

**Absent**

- Concurrency. Two flows, two pings and an OSPF reconvergence never interleave;
  each run owns the simulator until it finishes.
- Any notion of a device CPU. Control-plane work takes the seconds its own timers name — STP’s two
  forward delays, OSPF’s hello plus SPF hold, the DHCP exchange ([CONVERGENCE.md](CONVERGENCE.md)) — but
  nothing ever *competes*: one process cannot starve another, so an OSPF flood cannot cause a CPU spike and
  a BGP flap cannot drop packets.

---

## 2. Ethernet and L2

### 2.1 MAC learning and flooding

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Source MAC is learned on ingress, into a table **scoped to the frame's VLAN**. | `engine/simulator.js:3831` (`learnMac()` on the way in), `engine/device.js:987` (`learnMac()`, one table per VLAN) |
| **Modelled** | Known unicast → one egress port. Unknown unicast, broadcast and multicast → flood within the VLAN only. | `engine/simulator.js:4023-4165` (`_forwardL2()`) |
| **Modelled** | A flood never returns out of the ingress port, and never out of the LAG it arrived on. | `engine/simulator.js:4029` (the ingress port is not a candidate), `engine/simulator.js:4184` (`_egressRefusal()` answers `bundle`) |
| **Modelled** | A learned entry pointing back at the ingress port is dropped with `loop`, rather than forwarded. | `engine/simulator.js:4048` |
| **Approximate** | Learning happens before the ACL and the STP egress checks, so a frame that is then dropped still taught the switch a MAC. Real hardware does the same; worth knowing when reading a table after a denied flow. | `engine/simulator.js:3831` (learning) before `3838` (the inbound ACL) and `4074` (the egress filter, whose first refusal is the spanning tree's) |
| **Approximate** | Multicast is treated as broadcast: no IGMP snooping, no per-group filtering. This is deliberate — IPv6 neighbour discovery would never arrive otherwise. | `engine/simulator.js:3869` (`isMulticastMac()` folded into `flood`) |
| **Modelled** | A dynamically learned entry ages out after **300 s** of silence (`MAC_AGE_MS`), and the aged lookup is what the data path uses, not just what the report prints: an entry the table only remembers is not a port a frame may be sent to. The `Age` column in `show mac address-table` is that silence, refreshed by traffic, not a lifetime. | `engine/device.js:6` (`MAC_AGE_MS`), `macLookup()` and `ageMacs()` |
| **Absent** | MAC move detection, per-port MAC limits, port security, storm control, error counters, CRC/FCS errors, collisions. | — |

Every number in that table was re-read off the tree as it stood at `d1ad8f93`, because all six had slid into the BGP block: `1734`
and `1792` were route-installation lines, `1842` a "neighbour is not on a connected subnet" refusal, `1895-2020`
the session walk, and `1955-1970` the `bgp` event's payload - so a reader following any of them learned how a prefix
is installed, not how a frame is learned. `engine/device.js:331`, cited for the VLAN-scoped table, is
`addSubinterface()`; the table is `learnMac()` at 961. Only the learning-and-flooding rows are re-measured here; the
rest of this page's citations were not, in that pass.

They moved again after it: five commits to `engine/simulator.js` landed between that pass and this one
(#2427, #2437, #2489, #2483, #2504), and every number in the six rows had slipped - `learnMac()`
3413 -> 3442, `_forwardL2()` 3605 -> 3634, the ingress skip 3611 -> 3640, `_egressRefusal()` 3766
-> 3790, the `loop` drop 3629 -> 3658, the inbound ACL 3420 -> 3449, the egress filter 3657 -> 3686,
and `isMulticastMac()` 3451 -> 3480, with `engine/device.js`'s `learnMac()` at 934 -> 961. The rows
were re-read off this tree again; what each one names is unchanged.

They moved once more, all by the same amount: the two OSPF adjacency changes (#1646, #1652) put 48 lines above the
frame path, so `learnMac()` 3442 -> 3490 (and `engine/device.js`'s at 961 -> 968), `_forwardL2()` 3634 -> 3682, the
ingress skip 3640 -> 3688, `_egressRefusal()`'s `bundle` answer 3790 -> 3843, the `loop` drop 3658 -> 3707, the
inbound ACL 3449 -> 3497, the egress filter 3686 -> 3733, and `isMulticastMac()` 3480 -> 3528. The six rows are
re-read off the tree at `d7cac843`; what each one names is unchanged.

They moved once more, all by the same fifteen: #1771 gave `resolveName()` a record-type argument and the comment
that explains it, and those fifteen lines sit above the frame path. `learnMac()` 3766 -> 3781, `_forwardL2()`
3958-4100 -> 3973-4115, the ingress skip 3964 -> 3979, `_egressRefusal()`'s `bundle` answer 4119 -> 4134, the
`loop` drop 3983 -> 3998, the inbound ACL 3773 -> 3788, the egress filter 4009 -> 4024, `isMulticastMac()`
3804 -> 3819, and the `_emitFrame()` cell §2.2 carries 3486-3562 -> 3501-3577. The six rows are re-read off the
tree at `fd84db5d`; what each one names is unchanged, and `engine/device.js`'s two cells needed nothing because that
file has not moved. The rest of this page's `engine/simulator.js` numbers were not re-measured here: every one of
them below `resolveName()` has moved at least the same fifteen lines, on top of whatever the earlier passes left.

They moved once more, all by the same fifty: #1937 put `poePortCeiling()` at module scope, above the class, and the
comment that justifies it inside `computePoe()`, so `learnMac()` 3781 -> 3831, `_forwardL2()` 3973-4115 -> 4023-4165,
the ingress skip 3979 -> 4029, `_egressRefusal()`'s `bundle` answer 4134 -> 4184, the `loop` drop 3998 -> 4048, the
inbound ACL 3788 -> 3838, the egress filter 4024 -> 4074, and `isMulticastMac()` 3819 -> 3869. `engine/device.js` needed
nothing again - that file has not moved - so its `learnMac()` is still 987. The six rows are re-read off the tree at
`17580368`; what each one names is unchanged. The rest of this page's `engine/simulator.js` numbers were not re-measured
here: everything below the PoE allocator has moved those fifty lines on top of whatever the earlier passes left, so read
every citation below it as a place to start looking for the symbol, not for the line.

### 2.2 VLANs (802.1Q)

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Per-port config: `mode: access\|trunk`, `accessVlan`, `nativeVlan`, `allowedVlans`. | `engine/vlan.js:8-14` |
| **Modelled** | **Access**: egress untagged on `accessVlan`; ingress accepts untagged, drops tagged. | `engine/vlan.js:502-533` (`classifyEgress()`), `engine/vlan.js:537-578` (`classifyIngress()`) |
| **Modelled** | **Trunk**: egress untagged for `nativeVlan`, tagged for every other allowed VLAN; ingress maps untagged → native VLAN, tagged → VID if allowed, else drops. | `engine/vlan.js:502-533` (`classifyEgress()`), `engine/vlan.js:537-578` (`classifyIngress()`) |
| **Modelled** | Frames are really tagged on the wire: `_emitFrame` sets `wireTagged`/`wireVid` from `classifyEgress`, so the event log distinguishes a tagged trunk frame from an untagged access frame. | `engine/simulator.js:3551-3627` (`_emitFrame()`) |
| **Modelled** | MAC tables are per VLAN; VLAN 1 keeps the flat legacy table. Flooding is scoped to the VLAN. A dynamically learned entry ages out after `MAC_AGE_MS` (300 s) of silence, and the same aged lookup decides forwarding: an entry the table only remembers is not a port a frame may be sent to. | `engine/device.js` `learnMac()`, `macLookup()`, `macRows()`; `engine/simulator.js` |
| **Modelled** | VLANs 1–4094; 1002–1005 are rejected as reserved. | `engine/vlan.js:24-25`, `engine/vlan.js:28-33` (`RESERVED_VLANS`) |
| **Approximate** | Router-on-a-stick via subinterfaces works (`Gi0/0.10` creates a tagged logical interface), and `portPvid()` gives an untagged frame the VLAN its port carries untagged - the trunk's `nativeVlan`, or the access VLAN. | `engine/simulator.js:201-207` (`portPvid()`), `engine/device.js:345-380` (`addSubinterface()`), `engine/cli.js:2663-2678` (the `interface <parent>.<n>` door) |
| **Modelled** | The voice VLAN. On an access port `switchport voice vlan <id>` is live: `classifyEgress` sends that VLAN tagged while the access VLAN goes untagged, `classifyIngress` accepts a tagged frame in it and still refuses every other tag, and `show vlan` lists the port under both VLANs. On a trunk the parameter is stored and not consulted - the allowed list is the whole answer - because Cisco's voice VLAN "is only supported on device access ports" ([research/voice-vlan-port-mode.md](../research/voice-vlan-port-mode.md)). `switchportSentence()`, the panel and `show running-config` all agree, and a save restores it. | `engine/vlan.js:classifyEgress`, `classifyIngress` |
| **Absent** | QinQ / 802.1ad, private VLANs, VTP, VLAN pruning negotiation. | — |

The `Where` cells here are the ones the passes above left alone, and most of them had been stale for longer than
the OSPF shift: `classifyEgress()` is defined at `502` and ends at `533`, but the cell cited `483-514` - a range that
opens inside `switchportSentence()` (from `455`) at its staged-trunk sentence and stops nineteen lines into
`classifyEgress()`. `classifyIngress()` is `537-578`, not `518-559`, which closes the egress access branch and stops
nineteen lines into the ingress classifier. `_emitFrame()` is `3551-3627`; the table and this sentence had drifted
apart, one saying `3501-3577` and the other `3210-3286`, and neither named the function. The router-on-a-stick row was wrong in all three cells:
`portPvid()` is `201-207` (the old range took the blank line after it), `addSubinterface()` is `345-380`, and the
`interface Gi0/0.10` door is `engine/cli.js:2663-2678`, where `_configMode` calls `addSubinterface()`. #1937 - a PoE
fix with nothing to do with forwarding - put 50 lines above `_emitFrame()` and 34 above `portPvid()`, so the two do
not carry one delta; re-read off the tree at `61c24c30`, and the `engine/cli.js` door read again at `4d4cf59f`,
where #1986 - `show vrrp`'s nine columns - added 62 lines above it and moved it to `2334-2352` from `2272-2286`.
The behaviour each row describes is unchanged.

### 2.3 Link aggregation (LAG)

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | A LAG is one logical port: frames are hashed onto exactly one member, the event log records which. | `engine/simulator.js:4103-4160` (the `Collapse LAG members` pass inside `_forwardL2()` - `selectMember()` at `4145`), `engine/lag.ts:407` (`selectMember()`) |
| **Modelled** | Hash policies `l2`, `l3`, `l3l4`, deterministic FNV-1a — the same frame always lands on the same member. | `engine/lag.ts:235` (`HASH_POLICIES`), `engine/lag.ts:337` (`fnv1a()`), `engine/lag.ts:372` (`hashFrame()`) |
| **Modelled** | Spanning tree sees one edge per bundle, so it does not block members against each other. | `engine/simulator.js:1004-1024` (`computeStp()` groups members under `_logicalPortName()`, defined at `996`, called at `1021`) |
| **Modelled** | A frame that arrived on a member never leaves by the same group (no hairpin). | `engine/simulator.js:4196-4201` (`_egressRefusal()` answers `bundle` at `4201`) |
| **Approximate** | `mode` (`lacp-active`, `lacp-passive`, `static`) is validated and stored and now decides two things — whether the two ends would negotiate at all, and how wide the group may be (16 members for LACP, 8 for `on`) — but no LACPDU crosses the wire: a passive/passive pair and a one-ended group are answered by rule, not by a protocol. | `engine/lag.ts:488` (`negotiationVerdict()`), `engine/lag.ts:521` (`memberSuspension()`), `engine/lag.ts:260` (`maxMembers()`) |
| **Approximate** | `minLinks` is normalised and validated but never read at runtime: a bundle keeps forwarding at one member, it never shuts down. | `engine/lag.ts:299-301` (`minLinks` normalisation) |
| **Modelled** | A bundle carries **eight active links**; the rest of a LACP group (up to 16 members) are **hot-standby** — chosen in port order, shown `(H)` in `show etherchannel summary`, never hashed onto, and promoted when an active link goes away. A non-negotiating (`mode on`) group holds eight members and refuses a ninth. | `engine/lag.ts:254` (`MAX_ACTIVE_LINKS`), `engine/lag.ts:427` (`carryingMembers()`), `:443` (`activeMembers()`), `:448` (`standbyMembers()`) |
| **Absent** | LACPDUs, negotiation, per-member failure detection beyond `iface.enabled`, load-based member selection, L3/L4 hash entropy from anything but the fields present. | — |

Only the `engine/simulator.js` cells of this table move, and they move by more than one amount. `engine/lag.ts`
has not changed since it became TypeScript (#2504), so its five rows need no re-measurement. The LAG cells were last
read at `f7639dca`, and two later commits that touch nothing in the LAG path pushed them down by 17 lines between
them: #1991 - an OSPF neighbour's `Pri` cell - by 5, and #2076 - a port-channel's spanning-tree cost - by 12. So the
pass is `4103-4160` (`selectMember()` at `4145`, not `4128`) and the `bundle` refusal is `4196-4201`, while
`computeStp()` above them has not moved at all: it is still `1004-1024`. Read each number off the definition it
names (`grep -n 'Collapse LAG members' engine/simulator.js`, `grep -n "return 'bundle'" engine/simulator.js`)
rather than adding a delta to the last pass's figure: the two regions do not move together, so a number certified
at one commit - `4128` was right at `f7639dca` - is two unrelated commits away from naming the member pool instead of
the hash. Re-read off the tree at `079c730d`; the tables below §2.3 were not re-measured in this pass.

### 2.4 Spanning tree (802.1D)

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Root election (lowest bridge ID), root path cost, root/designated/alternate roles, forwarding/blocking states, blocked-port list. | `engine/stp.js:191`, `engine/simulator.js:1004-1143` (`computeStp()`) |
| **Modelled** | Blocked ports drop **both** ingress and egress traffic (`stp-block` events). This is what turns a physical loop into a working topology instead of a storm. | `engine/simulator.js:3787-3790` (ingress gate), `engine/simulator.js:4095` (the `stp-block` event) |
| **Modelled** | Path cost derived from the negotiated link rate by the vendor's **short** path-cost table (10 Mb 100, 100 Mb 19, 1 Gb 4, 10 Gb 2, faster 1), and, for an aggregate, by the vendor's own GEC row for the number of members whose link is up - 4, 3, 2, 2, 2, 2, 2, 1 for one to eight 1 Gb members - which is `Math.round(cost / sqrt(members))`, a fit to those eight published rows rather than a vendor formula ([research/port-channel-path-cost.md](../research/port-channel-path-cost.md)). Two 1 Gb members therefore cost 3, not half of 4. A rate with no row of its own takes the next slower row's cost, so cost never rises with speed. | `engine/stp.js:47` (`costForSpeedMbps()`), `engine/simulator.js:1032`, `engine/simulator.js:1053` |
| **Approximate** | The **election** is the converged result and is computed from the graph: no BPDU is put on the wire, and the hello time is printed rather than counted. The walk to Forwarding *is* timed — a port that will forward spends one forward-delay in Listening and the next in Learning (30 s at the 802.1D defaults), and a bridge that kept its own cable but lost its root pays the old root’s Max Age first (49 s two hops out); `show spanning-tree` prints the state it is in (`LTN`, `LRN`, `FWD`), so a lab asked at 5 s answers that the cable is up and nothing passes. A topology change flushes every bridge’s MAC table, but no TCN frame is sent. | `engine/stp.js:1-17` (the election only), `engine/convergence.js:54` (`stpTimers()`), `engine/convergence.js:186` (`stpMaxAgeHold()`), `engine/convergence.js:442` (`stpPortStateAt()`), `engine/simulator.js:1110-1141` |
| **Approximate** | It runs for **every** `l2-forward` device regardless of whether the spec claims `stp`, and there is no way to disable it — `show spanning-tree` reports the tree, and `no spanning-tree` clears the bridge priority back to the default 32768 rather than turning the tree off. | `engine/simulator.js:1004` (`computeStp()`), `engine/cli.js:1305` (the `no spanning-tree` undo row) |
| **Absent** | RSTP/MSTP/PVST/PVRST, PortFast, BPDU guard/filter, root guard, loop guard, per-VLAN trees. | — |

Every `engine/simulator.js` cell in this table was re-read off `a976e298` (#1937), and all six had moved by one of two
amounts, because that commit put its PoE lines in two places: 34 above `computeStp()` and 50 above the frame path
(`_emitFrame()`). The election and path-cost rows carry the +34, and the two data-path rows the +50. They moved once
more on #2076, which put the GEC table above the cost line and added twelve lines below it, and the two data-path
cells had also been five lines early on the tree they were read from, so those take +17. Read off `faf99198`:
`computeStp()` is `1004-1143`, the link read `1031`, `costForSpeedMbps()` `1032`, the aggregate's GEC row `1053`,
and the forward-delay walk `1110-1141`; the ingress gate is `3787-3790` and the `stp-block` egress event is at
`4095`. The `no spanning-tree` undo row is `engine/cli.js:1305` - `1219` until #1986 added 62 lines
above it, and `1281` until ten more landed above it - and not `1115`, which is a comment inside `resolveMacTableWord()` at `1179`. `engine/stp.js:191` (`runStp()`), `engine/stp.js:47`, `engine/stp.js:1-17` and the three
`engine/convergence.js` cells (`54`, `186`, `442`) held their lines through both shifts.

### 2.5 Passive devices: taps and splitters

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | A **passive tap** (`category: tap` with no capabilities, or `passive: true`) passes frames between its network ports unchanged and duplicates them to monitor ports - a port counts as a monitor when its name begins `mon`/`monitor`, there is no monitor flag in the spec. A frame arriving on a monitor port is refused (`tap-inject-refused`, `simulator.js:3987`) — a tap is not a hub. | `engine/simulator.js:3976-4001`, `engine/device.js:749-754` (`isPassiveTap()`; `isTap()` at `749`) |
| **Modelled** | A **passive splitter** (`category: splitter`) replicates to every other leg, unchanged, in both directions. No learning, no lookup, no VLAN rewrite. | `engine/simulator.js:4003-4013`, `engine/device.js:744` (`isSplitter()`) |
| **Modelled** | Neither can learn: the MAC-learning step explicitly skips them, so a tap cannot be credited with a table it could not hold. | `engine/simulator.js:3882` (`!dev.isSplitter() && !dev.isPassiveTap()`) |
| **Approximate** | SFP-based taps (the active/aggregating kind) are treated as passive if the spec says so; there is no aggregation port, no timestamping, no oversubscription. | — |

### 2.6 Bridge groups

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Ports in the same `bridgeGroup` (e.g. `lan`) are treated as one L3 surface: an address configured on any member answers ARP/ICMP arriving on any other member, and the reply leaves by the port that asked. | `engine/device.js:598-658` (`ownsIpOn()`, the group rule at `639-640`), `engine/simulator.js:4413-4414` (the ARP reply leaves by the port that asked), `engine/simulator.js:4458` (the same for an echo) |
| **Approximate** | A router's LAN sockets also enforce role separation: a LAN address is not reachable from the WAN port. | `engine/device.js:620` |
| **Absent** | **Bridging between bridge-group members.** A frame not addressed to the device is dropped (`not addressed to this device`) — it is not switched to another port in the group. Two PCs on a router's `lan2` and `lan3` cannot talk to each other unless the router routes between subnets, or the device also has `l2-forward`. This surprises people; it is the single most common misreading of the feature. | `engine/simulator.js:4040` |

Both tables were first re-read off the tree at `32112e6d`, and again at `148efcb4`. All four `engine/simulator.js`
cells of §2.5 were stale by the same 389 lines then, and it took nine commits to get there: they were measured
before the OSPF adjacency pair (#1646, #1652), and the frame path grew above the tap by 40, then 8, 15, 150, 66,
34, 11, 15 and 50 - so no single delta recovers them, and a number certified here has to be read off the symbol.
The tap is `3976-4001`, its `tap-inject-refused` emit `3987`, the splitter branch `4003-4013` and the
learning skip `3882`. The three `engine/device.js` cells moved by nineteen when this note was written
(`isSplitter()` `740`, `isTap()` `745`, `isPassiveTap()` `746-750`) and by four more since: `744`, `749`,
`750-754`.
§2.6's cells had not moved together at all: `2036` and `2064` dated from when the reply picked its port inside
`_handleArp` alone, which is now `4413-4414`, with the echo half at `4458`; the group rule is the `if` at `639-640`
inside `ownsIpOn()`, whose body opens at `598`, not at `261`; role separation is `620`, and the `not addressed to
this device` drop `4040`. Each row still names the symbol it named before, and no behaviour described above changed.

They moved once more, all by the same five: #1991 added five lines to the OSPF neighbour row inside
`computeOspf()`, above the frame path - each symbol sat five lines further down than the note first recorded it.
Then #2076 (`faf99198`) put twelve net lines inside `computeStp()`, at `engine/simulator.js:1031`, above every
`engine/simulator.js` cell this section cites, so the cells from §2.5 down moved by twelve again: the numbers
in these tables are read off `148efcb4`, seventeen below the `32112e6d` readings. What each names is unchanged,
and `engine/device.js` still needed nothing - it has not moved, and every `engine/device.js` cell above is this
tree's.

---

## 3. IPv4

### 3.1 Address ownership

Two different questions, and the forwarding path has to ask the first one first:

- **Do I hold this address at all?** A routing device has one IP stack, so any address it
  is configured with is its own whichever port a frame arrives on. `Device.holdsIp()`.
- **Will I serve it on this interface?** Not always: WAN and LAN are separate L3 surfaces, an
  address in VLAN 20 is not answered from a port in VLAN 10, and a subinterface answers for
  its own tag. `Device.ownsIpOn()`.

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | A router serves any of its own addresses on any of its ports. Ping the far-side address of your own gateway and it answers — previously it forwarded the packet, decremented the TTL and died, so the host saw silence while the router held the address. | `engine/device.js` `ownsIpOn`, `holdsIp` |
| **Modelled** | A reply leaves by the port the request arrived on, not the port that owns the address. The second half matters as much as the first: a router that accepts the packet and replies into an uncabled port has answered and still looks dead to the host. A tagged subinterface is the exception and sends the reply tagged. | `engine/simulator.js` `_handleLocalIp` |
| **Modelled** | An echo to an address the box holds is answered by its own stack: the request is never built into a frame, so nothing ARPs for the box's own address and the modelled round trip is the empty path's (`0.000 ms`). RFC 1812 §5.2.3 makes local delivery the rule when the destination "exactly matches one of the router's IP addresses", and §4.3.3.6 requires the echo server to answer it. `holdsIp()` only names an enabled port, so an address on a disabled one still fails the routing way. | `engine/simulator.js` `_sendIcmp`, `_sendIcmp6`; `engine/device.js` `holdsIp` |
| **Modelled** | The interface-scoped rules still outrank stack ownership: WAN/LAN role separation, L2 VLAN isolation, bridge-group membership. | `engine/device.js` |

### 3.2 ARP

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | ARP request floods the VLAN; only the owner replies, out of the port that asked (or the subinterface that owns the address). | `engine/simulator.js:4395-4434` (`_handleArp()`; the frame is offered to `_tryProcessL3()` at `4032`, which dispatches to it at `4048`, and flooded by `_forwardL2()` at `4034`) |
| **Modelled** | Replies populate the cache, and pending packets for that next hop are flushed in order. | `engine/simulator.js:4432` (the `_flushPending()` call; defined at `3564`) |
| **Modelled** | A request for an address nobody owns is simply unanswered, so the ping times out — the correct symptom, arrived at honestly. | — |
| **Modelled** | A reply stamps the entry with the instant it was heard. Past `ARP_AGE_MS` (4 h, the IOS default `arp timeout`) the lookup answers nothing, so the frame is ARP'd for instead of being sent to a neighbour that has moved, and the entry is swept from the cache and from the port it was learned on. Using an entry does not reset its age: a cache hit is not hearing from the neighbour. | `engine/device.js` `arpLookup()`, `ageArps()`, `learnArp()` |
| **Absent** | Gratuitous ARP, proxy ARP (it is *not* one default: on by default on the IOS/IOS XE enterprise families, off on NX-OS and IOS XR, and flipped off on the IE3x00 at 26.2.1 - [research/proxy-arp-default.md](../research/proxy-arp-default.md)), ARP inspection (DAI), static ARP entries, duplicate-address detection. | — |

### 3.3 ICMP

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Echo request → echo reply, with sequence numbers, per-reply success and a computed round trip. | `engine/simulator.js:3466-3503` (`_sendIcmp()`), `engine/simulator.js:4443-4466` (the echo reply in `_handleLocalIp()`), `engine/simulator.js:474` (`_roundTripFor()`) |
| **Modelled** | TTL starts at 64, decrements per router, and an expiry sends **ICMP type 11 (time exceeded, code 0)** back to the sender from the router's address on the ingress side. | `engine/simulator.js` `_forwardL3`, `_icmpErrorTo` |
| **Modelled** | A router with no route to the destination sends **ICMP type 3 (destination unreachable, code 0)** instead of dropping silently. | `engine/simulator.js` `_icmpErrorTo` |
| **Modelled** | An ICMP error is never sent about an ICMP error, and never to a broadcast source — the guard that stops a routing loop becoming a packet storm. | `engine/simulator.js` `_icmpErrorTo` |
| **Modelled** | `traceroute <ip>` from the CLI, and `Simulator.traceroute()`: three probes at each of TTL-1, TTL-2, …; each hop that expires one answers, the destination answers with an echo reply, and every hop prints a round trip per probe in `msec` (the outbound legs are the echo request's and the return legs the reply's — an ICMP error carries the original sequence number but its own id, so the two halves are measured separately); a silent hop prints `*  *  *` with the reason the drop recorded. A probe stopped by a down cable, a shut port, a denying ACL or a VLAN the port is not allowed on — `FINAL_DROP` — ends the walk at that hop instead of repeating the star to the 30-hop ceiling; a hop that is merely silent (no ARP reply yet, a lab still converging) is printed and the walk continues. A probe refused with an ICMP destination-unreachable prints the letter for its code in that probe's column (`!N` network, `!H` host, `!P` protocol, `!U` port, `!A` administratively prohibited, `?` unnamed), one letter per probe, and the refusal stops the trace rather than being reported as a timeout, as a real one does. | `engine/cli.js` `_traceroute`, `engine/simulator.js` `traceroute` / `_traceProbe`, `FINAL_DROP` |
| **Absent** | **Redirect, parameter-problem, source-quench, timestamp**, and ICMP fragmentation-needed for path-MTU discovery. | `engine/net.js` |

### 3.4 Routing and administrative distance

**Modelled** — `Device.routeTo()` (`engine/device.js:1104`), in this order:

1. Connected subnets (AD 0).
2. Static routes from `ip route` (AD 1).
3. BGP-learned routes (eBGP 20, iBGP 200) — the `bgpRoutes` loop, `engine/device.js:1144-1161`.
4. OSPF-learned routes (AD 110) — the `ospfRoutes` loop, `engine/device.js:1163-1178`.
5. A default route handed out by DHCP to a box that routes (AD 254).
6. `ip default-gateway` (AD 254) — only when nothing else matched, and only on a box that does not route:
   the command is scoped to "when IP routing is disabled", so its line stays in `show running-config` while
   `ip routing` is on and steers nothing (`research/ip-default-gateway-when-routing.md`).

Longest prefix always wins; equal-length prefixes are broken by lower
administrative distance. That ordering is the documented Cisco one, and it is
enforced by a single comparator (`better(prefix, ad)` at `engine/device.js:1107`)
rather than by the order the loops run in — so a `/24` static really does lose to
a `/25` connected route regardless of list order.

**Approximate**

- The default gateway is consulted only when **no** route matched, instead of
  competing as a `0.0.0.0/0` route at AD 254. The practical difference shows up
  only if you configure both a default gateway and a `0.0.0.0/0` static route
  with a higher AD than 254.
- No route recursion: a next hop must resolve on a directly connected subnet
  (`Device.egressFor`, `engine/device.js:1278`), so a static route pointing at a
  next hop that is itself only reachable via another route will drop.
- No ECMP. One best route, one egress port.

**Absent**

- Route redistribution in any direction (connected ↔ OSPF ↔ BGP). Each protocol
  originates only its own source of truth: OSPF from configured OSPF
  interfaces, BGP from connected prefixes (`computeBgp()`, `engine/simulator.js:2143`, originating at `2341-2355`).
- Route-maps, distribute-lists, offset-lists, policy routing, VRF, tunnels.
- Fragmentation and reassembly, PMTUD, IP options, jumbo frames.

Both coordinates that name the BGP origination block were re-read off `a976e298`: `computeBgp()` begins at
`engine/simulator.js:2138` there and `// --- originate every connected prefix ---` is `2336`, closing at `2350` - the +34
that #1937 added above `computeStp()` runs under this function too, which is why the block sits 198 lines into it.
#1991's five lines - the point-to-point neighbour's `Pri` flag - landed above this function as well, so on this tree
all three are five further down: `2143`, `2341` and `2355`, still 198 lines into the function. The §9 "Routes
redistribute" row cites the banner and now carries `2341`; the bullet above carries the pair. What both say about
behaviour is unchanged; only the arithmetic.

The rest of this section's coordinates were older still. §3.2 and §3.3 named `engine/simulator.js:2003-2029` and
`2031-2090`, which is the OSPF route installation inside `computeOspf()`: `_handleArp()` is `4395-4434`, and the
echo half of `_handleLocalIp()` is `4443-4466`, with `_sendIcmp()` at `3466-3503` and `_roundTripFor()` at `474`.
All four but `474` were five lower before #1991 (`114cbd2a`) put five lines - the point-to-point neighbour's `Pri`
flag - above the frame path and nothing above `_roundTripFor()`: `4344-4383`, `4392-4415` and `3415-3452` are
`a976e298`'s, the tree those cells were first re-read on, and they held from `a976e298` until `faf99198`, plus
#1991's five. Those five lines sit above every `engine/simulator.js` citation this page makes except that one; then
#2076 (`faf99198`) put twelve more above the frame path - a net +12 inside `computeStp()`, at
`engine/simulator.js:1031` - so a number taken from that file is seventeen short of this tree unless it has been
re-read, and seventeen was the figure then, and §4's still carried their older readings. §3.4 was low by 71 on `engine/device.js` - `routeTo()` `1033` -> `1104`, `better()` `1036` -> `1107`, the `bgpRoutes` loop
`1073-1090` -> `1144-1161`, the `ospfRoutes` loop `1092-1107` -> `1163-1178` and `egressFor()` `1207` -> `1278` - a
shift that is not one commit's: `routeTo()` was already `1097` at `5cfbb406`, where §5.7 was re-measured. Every symbol
named above is the one the row named before, and no behaviour described in §3.2-§3.4 changed; only the arithmetic.

Seventeen stopped being the figure. Two PoE commits landed above the whole of this block without re-reading a cell
outside their own rows: #2179 (`7e5c97b9`) put ten lines in `markTopologyChange()` and #2190 (`81931512`) nine more
there and fifteen in `computePoe()`'s link test - thirty-four, above every `engine/simulator.js` citation from §2.5
down, and nineteen at `computeStp()`. The three `engine/device.js` cells of §2.5-§2.6 moved by four in the same
stretch. §2.5, §2.6, §3.2 and §3.3 have been re-read off the symbols on this tree, so the delta is uniform and no
figure in those cells was reached by adding to the last pass's; §2.3's LAG bullets, §2.4, §4.1 and §4.3 still carry the
older readings.

§4.2 has since been re-read on this tree (`125b46b3`): ten of its `engine/simulator.js` figures were nineteen
short - `_sendRs()` `2646-2662` -> `2665-2681`, `_sendRa()` `2665-2733` -> `2684-2752` (a second cell names the
same range), `_handleRa()` `2761-2861` -> `2780-2880`, the M refusal `2795-2806` -> `2814-2825`, the
manual-address refusal `2808-2816` -> `2827-2835`, the prefix filter `2691-2694` -> `2710-2713`,
`_prefixOnIface()` `2737-2743` -> `2756-2762`, the first-prefix-wins break `2823-2826` -> `2842-2845` and the
lifetime record `2830-2841` -> `2849-2860` - and the `isL3()` forwarding line was thirty-four short,
`4018` -> `4052`.

---

## 4. IPv6

### 4.1 Neighbour discovery

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Every interface has an EUI-64 link-local address derived from its MAC. | `engine/device.js:1222-1224` (`linkLocal6()`), `engine/ipv6.js:384-410` (`eui64FromMac()` 384-401, `linkLocalFromMac()` 403-410) |
| **Modelled** | NS is sent to the solicited-node multicast MAC (`33:33:ff:xx:xx:xx`), not to broadcast. | `engine/simulator.js:2506-2527` (`_sendL3v6()`; the MAC from `_snmMac()` 2485-2490) |
| **Modelled** | NA is returned only by the owner of the target address; receiving an NA fills the cache and flushes the pending queue. | `engine/simulator.js:2565-2600` (`_handleNd()`: the owner's NA 2574-2586, the cache fill and pending flush 2588-2599) |
| **Modelled** | A packet to an unresolved next hop is queued while the NS goes out, exactly like the ARP path. | `engine/simulator.js:2523-2526` (the `pending6` queue) |
| **Absent** | Duplicate address detection (DAD) — a host will happily take an address that another host already holds. Unsolicited NA, router/neighbour unreachability detection, ND table ageing. | — |

### 4.2 SLAAC

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Host sends RS to `ff02::2`; router answers with an RA to `ff02::1`; host splices an EUI-64 identifier onto the advertised prefix. | `engine/simulator.js:2665-2681` (`_sendRs()`), `2684-2752` (`_sendRa()`), `2780-2880` (`_handleRa()`), `engine/ra.js:445-464` (`deriveAddress()`) |
| **Modelled** | The messages are encoded and decoded as real ICMPv6 octets (RFC 4861 §4.2/§4.6), so a layout mistake cannot hide behind a shared object. | `engine/ra.js:312-338` (`encodeRa()`), `354-415` (`parseRa()`) |
| **Modelled** | The M (managed) flag makes the host **refuse** to autoconfigure and say why (addresses come from DHCPv6). A manually configured address is never overwritten. | `engine/simulator.js:2814-2825` (the M refusal), `2827-2835` (a manually configured address is left alone) |
| **Modelled** | A router advertises a prefix only on a link where it holds an address inside that prefix. | `engine/simulator.js:2710-2713` (the filter), `2756-2762` (`_prefixOnIface()`) |
| **Approximate** | IPv6 routing and advertising are on for every `l3-forward` device whose IPv4 `ip routing` is on. The vendor gates both on `ipv6 unicast-routing`, **disabled by default even on routers**, so a factory box neither forwards nor advertises until that line is typed; the global command is not modelled and the capability stands in for it (`research/ipv6-unicast-routing-default.md`). | `engine/simulator.js:2684-2752` (`_sendRa()`), `4052` (forwarding under `isL3()`), `engine/device.js:786-790` (`isL3()`) |
| **Approximate** | One global address per interface: the first autonomous prefix wins, the rest are ignored. Real hosts keep one per prefix. | `engine/simulator.js:2842-2845` |
| **Approximate** | Valid/preferred lifetimes are carried and displayed, never aged. An address never becomes deprecated. | `engine/simulator.js:2849-2860` |
| **Absent** | DHCPv6, DHCPv6-PD, privacy/temporary addresses, stable-privacy IIDs, RDNSS/DNSSL, RA guard. | — |

### 4.3 Hop limit and forwarding

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Hop limit starts at 64, decrements per router, expiry drops the packet. | `engine/simulator.js:2560` (an echo sources at 64), `engine/simulator.js:2886-2889` (the decrement and the drop) |
| **Modelled** | Static IPv6 routes and an IPv6 default gateway, longest prefix wins. | `engine/device.js:1238-1263` (`route6To()`), `engine/cli.js:4816-4848` (`_ipv6Route()`) |
| **Approximate** | IPv6 route selection has **no administrative distance**: connected is installed first and only a strictly longer static prefix displaces it, so there is no OSPFv3/BGP-v6 to rank. | `engine/device.js:1242-1253` |
| **Absent** | ICMPv6 errors (time exceeded, destination unreachable, packet too big), fragmentation, OSPFv3, MP-BGP for IPv6, IPv6 ACLs (see [§5.3](#53-acls)), IPv6 NAT. | — |

Both IPv6 routing cells once pointed at the IPv4 resolver: the tail of `routeTo()` (its DHCP-lease default and its
`ip default-gateway` fallback) and the `no clock` branch in the interface handler stood in for the IPv6 route doors.
The row is about the single comparison `r.prefix > best.prefix` at `engine/device.js:1249`, after the connected loop
at `1242-1246`, inside `route6To()` `1238-1263`; the console door is `_ipv6Route()` `engine/cli.js:4816-4848`. The
`4407-4439` this note used to certify was ahead of its own tree: at `2a7ec6b7` the function is `4345-4377`, and
#1986, an hour later, is what put it at `4407`; the `engine/cli.js` commits since have carried it 104 lines
further, to `4511`, and 75 more to `4586` across five CLI fixes (#2065, #2066, #2079, #2085, #2088).

The rest of §4 was measured at `2a7ec6b7` (#1983) and re-read after #1991 (`114cbd2a`), which put five lines into
`computeOspf()` at 1972. #2076 (`faf99198`) then put twelve more into `computeStp()` at 1031 - both insertions sit
above every `engine/simulator.js` pointer in this section - so each of them was twelve lines short. Read again at
`b5c33625`: the EUI-64 link-local is `linkLocal6()` `engine/device.js:1222-1224` feeding `engine/ipv6.js:384-410`;
`device.js:468` is a VLAN-database comment. Neighbour discovery is `_snmMac()` 2485-2490 and `_sendL3v6()`
2506-2527, which emits the NS to that MAC and parks the packet in `pending6` at 2523-2526; the `_handleNd()` answer
at 2565-2600 - the owner's NA at 2574-2586, the cache fill and pending flush at 2588-2599. SLAAC is `_sendRs()`
2646-2662 (to `ff02::2`), `_sendRa()` 2665-2733 (to `ff02::1`, prefixes filtered by `_prefixOnIface()` at 2693 and
2737-2743), and `_handleRa()` 2761-2861, where the M-flag refusal is 2795-2806, the manual-address refusal
2808-2816, the one-address rule 2823-2826 and the lifetimes 2830-2841; the splice is `engine/ra.js:445-464`. The
octet claim is `encodeRa()` `engine/ra.js:312-338` and `parseRa()` 354-415. An echo sources at hop limit 64 at
`2560`, and `_forwardL3v6()` decrements and drops at 2886-2889. Each row still describes the behaviour it described
before; only the pointers moved. §9's "IPv6 is first-class" row names `engine/device.js:1238-1263`, which is still
`route6To()`.

---

## 5. Control plane

### 5.1 DHCP — **in the data path** (since #1051)

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | A complete DHCPv4 model: pool normalisation, validation, DISCOVER→OFFER, REQUEST→ACK/NAK, renewals, reservations, exclusions, lease expiry — all pure and deterministic. | `engine/dhcp.js` |
| **Wired** | `Simulator.computeDhcp()` runs before the first packet of a run: every interface with `ip address dhcp` sends a DISCOVER into its broadcast domain, a server whose own interface sits in a pool's subnet answers, and the lease is installed on the interface (address, mask, gateway, DNS, lease time). | `engine/simulator.js` `computeDhcp()` |
| **Broadcast domain** | Walked rather than assumed: bridges pass the DISCOVER on, routers stop it, a spanning-tree blocked port passes nothing, and a VLAN boundary is a boundary. | `engine/segment.ts` |
| **In the timeline** | The exchange is an event, so a lab can see the ACK and read the pool it came from. | `{ type: 'dhcp', phase: 'ack', ip, pool, serverIp, leaseSec }` |
| **In the CLI** | `ip dhcp pool <name>` with `network`, `default-router`, `dns-server`, `range`, `excluded-address`, `lease`, `host` (reservation, address and MAC in either order). The pool is validated once, on leaving the sub-mode — a half-typed pool is not an error. | `engine/cli.js` `_dhcpPoolMode()` |
| **Reported** | `show ip dhcp binding [<address\|mac>]` and `show ip dhcp pool [<name>]` read the server's own allocation table (`Simulator.dhcpBindings()` → `dhcp.leaseTable()`), so the console and the engine cannot disagree about who holds an address. Expiry is applied at the instant asked (`expireLeases()`), so a lapsed lease frees its address instead of holding it for the life of the run. | `engine/cli.js` `_showDhcp()`, `engine/simulator.js` `dhcpBindings()` |

The failures are the ones a real server produces, and each is distinguishable:

| Reason | Meaning |
|---|---|
| `no-server` | nothing in this broadcast domain holds a pool |
| `no-pool` | a server is present, but its own address is in none of its pools |
| `pool-exhausted` | every address in range is leased, reserved or excluded |
| `nak` | the server refused to acknowledge the offered address |

A run asked at an instant before the exchange completes (1000 ms by default) leaves the host
unaddressed and the ping reports `converging` — see [CONVERGENCE.md](CONVERGENCE.md).

Also absent: DHCP relay (a DISCOVER does not cross a router — a lab with a central server and a
remote subnet will not work, by design rather than by accident), Option 82, vendor classes, DHCP
snooping, lease expiry during a run (leases are computed at run start, not aged), and any DHCPv6
(which SLAAC's M-flag tells the host to go and use — and which does not exist).

### 5.2 NAT / PAT

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Static one-to-one, dynamic pool, and PAT/overload, in both directions, with ageing in simulated steps. | `engine/nat.js:676`, `engine/nat.js:710` |
| **Modelled** | Wired into the forwarding path: inbound rewrite **before** the local-address test, outbound rewrite **before** the routing decision — the order a real box works in. | `engine/simulator.js:1882`, `engine/simulator.js:1978` |
| **Modelled** | Port forwarding on a static rule. | `engine/nat.js:26-27` |
| **Approximate** | Translation keys on the 5-tuple and a caller-supplied step; there are no real timers, so translations age only if the caller advances `step`. | `engine/nat.js:54` |
| **Modelled** | ICMP is translated too. The guard used to read `frame.l4`, which an ICMP echo does not have, so a ping crossed a NAT router untouched and the first test anybody runs reported the model as broken. The packet view now comes from `frame.icmp` when there is no `l4`, and only the address is rewritten (an echo is identified by its id, not a port). | `engine/simulator.js:_natPacket` |
| **Modelled in the CLI** | `ip nat pool`, `ip nat inside source static … [tcp\|udp <port>]`, `ip nat inside source list <spec> pool <name> [overload]`, `ip nat inside source list <spec> interface <if> [overload]`, and the `no` forms. Rules are validated by `nat.js`'s own `validateRule()`, so the console and the data path cannot disagree about what a rule means. `show ip nat rules`, `show ip nat translations` and `show ip nat statistics` report from the engine's own table. | `engine/cli.js:_natConfig` |
| **Modelled** | Inside and outside are per-port facts (`ip nat inside` / `ip nat outside`), and a translation only happens across that boundary. Before they existed the "out" half of the translation ran before the route lookup, so a rule for a private range also rewrote traffic between two hosts on the private side. A board with no port declared keeps the older "any port" behaviour, and `show ip nat statistics` names which rule is in force. | `engine/simulator.js:_natMayTranslate`, `engine/cli.js:_setNatRole` |
| **Modelled** | Translations age out after their protocol's idle timeout (ICMP 60 s, UDP 300 s, TCP 86400 s, other 86400 s, and a UDP entry to the DNS ALG port 53 - a port-translated entry - 60 s), overridable in `config.nat.timeouts`. `expireTranslations()` existed from the start and nothing called it, so a dynamic or PAT entry was in force for the life of the run: a two-address pool stayed exhausted by connections that had ended, and the translation table listed entries past their timeout. | `engine/simulator.js:_natTableOf`, `engine/nat.js:expireTranslations` |
| **Absent** | ALGs (FTP/SIP/H.323), NAT64/NPTv6, hairpinning, twice-NAT, ICMP error translation. | — |

### 5.3 ACLs

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Standard (1–99, 1300–1999) and extended (100–199, 2000–2699) lists, wildcard masks, `host`/`any`, `eq`/`gt`/`lt`, service names; the four IOS operand forms it cannot express (`neq`, `range`, a source-side operand, the noncontiguous-port list) are refused by name. | `engine/acl.js:9-25` |
| **Modelled** | First match wins; falling off the end is the **implicit deny**, marked `implicit: true` so a tool can say why. | `engine/acl.js:572-580` |
| **Modelled** | Bound per interface and direction (`ip access-group`), evaluated inbound after learning — on the port and, where one is bound, on the VLAN interface the frame lands on — and outbound on the interface the frame leaves by: the subinterface when a list is bound there, the physical port it rides otherwise (#1517). | `engine/cli.js:6023-6132` (`_accessGroup()`), `engine/simulator.js:3357-3377` (`_aclCheck()`), `engine/simulator.js:3586-3587` (out) and `engine/simulator.js:3838` and `:3886-3888` (in: the port, then the VLAN interface) |
| **Modelled** | Per-rule match counters: each evaluation tallies the line that matched, and the implicit deny separately, so `show access-lists` can name the rule that is doing the denying. A rule that matched nothing prints no count, and a list never tested says so rather than showing zeros (#1267). The implicit deny's own tally is never printed, because a box counts explicit denies only (research/acl-implicit-deny-counter.md). | `engine/simulator.js:3379-3408` (`_countAclHit()`), `engine/cli.js:9185-9252` |
| **Approximate** | Extended rules can match protocol and ports, but only the fields the engine carries: src/dst IP, protocol, src/dst port. No flags, no ICMP type/code, no TOS, no fragments. | `engine/simulator.js:3363-3367` |
| **Approximate** | ACLs are **IPv4-only**: anything that is not `0x0800` with an `ip` header passes untouched, including all ARP and all IPv6. | `engine/simulator.js:3360` |
| **Absent** | Any state. No `established`, no reflexive ACLs, no CBAC/zone-based policy, no connection table consultation — each packet is judged alone. No logging, no time-ranges, no IPv6 ACLs, no VTY/SNMP ACLs. | — |
| **Absent** | The `firewall` capability does nothing. 64 firewall models are catalogued, and 753 of the 2,585 device specs declare the capability; the engine never reads it. A firewall is a router with ACLs you configure by hand. | `engine/device.js:158-167` |

### 5.3b Link state — **in the data path** (since #1057)

`Link` has carried `state: 'up' | 'down' | 'blocked'` since the physical layer was built, and until
now nothing in the engine read it. A cable marked down still carried every frame, still cost what it
cost in the spanning tree, and was still walked by the DHCP segment search: the field was
decoration, and a lab could show a cut link passing traffic.

| Verdict | Behaviour | Where |
|---|---|---|
| **Enforced** | A frame crossing a down link is dropped with `reason: 'link down'` and the link id. | `Simulator._run()` dequeue |
| **In the tree** | A port whose cable is down is not a bridge port, so a redundant topology heals around the failure. | `Simulator.computeStp()` |
| **In the segment walk** | DHCP will not offer a lease across a cut cable. | `engine/segment.ts` |
| **Flushed** | A topology change empties every bridge MAC table — a stale entry is how a real network black-holes. | `Simulator.setLinkState()` |
| **Re-based** | The convergence schedule restarts from the instant of the change. | `engine/convergence.js` `fromMs` |
| **In the drawing** | A down cable is dashed and red, and carries `data-link-state` for anything that wants to know. | `web/canvas.js` |

Not modelled: degraded links (no CRC errors, no flapping), autonegotiation on recovery, interface
self-test failures, and RSTP fast convergence. See [LINK-STATE.md](LINK-STATE.md).

### 5.4 VRRP — **in the data path** (since #1052)

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Group maths, master/backup election by priority then highest interface address, address-owner priority 255, virtual MAC formation, advertisement/skew/master-down arithmetic. | `engine/vrrp.js` |
| **Wired** | `Simulator.computeVrrp()` elects once per (broadcast domain, vrid) before the first packet. The winner claims the group's addresses and `ownsIpOn()` serves them, so ARP and ICMP for the VIP are answered locally instead of being forwarded and dying at TTL 1. | `engine/simulator.js` |
| **Virtual MAC on the wire** | The master answers ARP for the VIP with `00:00:5E:00:01:<vrid>`, not its own, and accepts frames addressed to that MAC although no port owns it. Without both halves a host resolves the gateway and still cannot reach it. | `Device.macForIp()`, `Simulator._processFrame()` (the `dev.vrrpClaims` match) |
| **Gratuitous ARP on takeover** | The new master announces every virtual address in a broadcast ARP, which re-points the switches' MAC tables. Not decoration: without it the old master's port keeps receiving the traffic and black-holes it. | `Simulator._sendGratuitousArp()` |
| **Failover** | A master whose interface goes down relinquishes (it is no longer a candidate), and the backup takes the VIP with the same virtual MAC — the host never relearns. | `test/vrrp-in-path.test.js` |
| **In the CLI** | `vrrp <vrid> ip <address>`, `priority`, `preempt` (always on - see [CLI.md](CLI.md#vrrp-first-hop-redundancy)), `advertise`, plus `show vrrp` reporting Master/Backup/Init, the elected master's address, the group address, the master-down interval in milliseconds and the `Own`/`Pre` marks a box prints (the virtual MAC is the detail view's cell, and this console prints the address on the group's `show arp` row instead). A group belongs to an interface, so the command is refused outside one, and the virtual address must be in that interface's subnet — a gateway address is only a gateway for its own wire (#1245). The election applies the same rule, so a restored group that could not be served is reported as `Init` rather than `Backup`. | `engine/cli.js` `engine/simulator.js` |

Absent: VRRPv3, IPv6 virtual addresses, authentication beyond storing the text, and any detection of
lost advertisements — a master is displaced only by losing its interface, never by going quiet.
HSRP and GLBP do not exist.

### 5.5 OSPF

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Adjacency graph from live links, Dijkstra SPF, code `O` routes installed at AD 110, next hop resolved to a directly connected neighbour. | `engine/simulator.js:1947` (`ospfLib.buildGraph()` over the live OSPF edges), `engine/simulator.js:2017` (`ospfLib.spf()`; the next hop is `info.path[1]` at `2032`), `engine/ospf.js:36` (`OSPF_ADMIN_DISTANCE` 110; `routeTo()` applies its own `110` literal at `engine/device.js:1167`) |
| **Modelled** | Areas: one area per link, an interface area overrides the router area (the ABR pattern), and a link is only usable when both ends agree on the area. | `engine/ospf.js:10-21` (the header's simplification list), `engine/ospf.js:378-379` (`if (ia.area !== ib.area) return null;`), `engine/ospf.js:294` (`normalizeIface()`: an interface area overrides the router's) |
| **Modelled** | Per-interface cost overrides, and interface cost otherwise derived from link rate against a 100 Mbps reference. | `engine/simulator.js:1512` (`_ospfCost()`), `engine/simulator.js:1586` (the configured override), `engine/ospf.js:129-140` (`costForSpeed()`, 100 Mbps reference) |
| **Approximate** | No protocol state at all: no hellos, no dead timer, no LSAs, no adjacency FSM. The role beside a neighbour in `show ip ospf neighbour` is derived rather than elected, but it is derived for the **segment**: every OSPF speaker reachable through the L2 fabric takes part (`segmentOf()`, the walk DHCP uses), so three routers on one access switch elect one DR and one BDR (highest configured priority, then highest router ID, RFC 2328 9.4), the routers that are neither read `FULL/DR` and `FULL/BDR` beside their neighbours and `2WAY/DROTHER` beside each other, and a serial port — point-to-point, where nobody stands — reads `FULL/ -`. `ip ospf priority <0-255>` is modelled and printed in both views; a port at 0 is ineligible and the other end takes the DR alone, and with both ends at 0 there is no DR — a real pair stops at `2WAY/DROTHER`, so the link is refused rather than printed as FULL. The election does not preempt, as [CLI.md](CLI.md#reading-ospf) says of the same cell: the two seats are read back from the previous pass - held on the topology, per router port (`engine/topology.js:212`) - rather than voted fresh, so a router handed a higher priority while its segment is up joins as a DROTHER and an incumbent DR keeps the seat until it withdraws (its port fails, leaves the segment, or drops to priority 0), and then the incumbent BDR takes it ahead of any higher-priority newcomer with only the empty BDR seat voted on (#1741, [research/ospf-dr-election-is-not-preemptive.md](../research/ospf-dr-election-is-not-preemptive.md)). No Hello carries those declarations, so that memory stands in for them: `/reset` clears the seats and the next pass elects from scratch, and a lab loaded from a file carries none. There is no wait timer. The SPT is recomputed from scratch at the instant the question is asked at, and what it computes is not in the table until the timers have run: hello (10 s) plus the DBD/LSDB exchange plus the SPF hold is 16 s on the defaults, and until then `show ip ospf` reads `routes withheld: still converging` and a ping to a route it would have installed answers `Still converging: ospf on … (ready at 16000 ms)` instead of counting five lost echoes. The countdown beside a neighbour is recomputed from the instant asked about, not run: no hello is ever lost and no dead interval ever expires. | `engine/ospf.js:1-9`, `engine/simulator.js` `computeOspf()` |
| **Approximate** | Link metric is a fixed 10 in the simulator's link list; per-interface costs enter through the graph builder. | `engine/simulator.js:1941` (`cost: 10` on every edge handed to `buildGraph()`), `engine/ospf.js:387` (a link whose endpoints carry no cost falls back to `DEFAULT_COST`) |
| **Absent** | Area types (stub/NSSA), virtual links, ABR/ASBR route leaking, authentication, graceful restart, OSPFv3, redistribution. | — |

Three OSPF defects were found here — [#42, #43, #44](#10-fixed-defects-kept-visible) — and all three are
**fixed**; a lab saved before the fix may still route differently, which is why [§10](#10-fixed-defects-kept-visible) keeps them.

Every number in those four cells but `engine/ospf.js:10-21` pointed at other work, and three of them at
blank lines. `engine/simulator.js` 397-493 is `resolveName()`'s NODATA search and the comment above
`_roundTripFor()` - DNS, not OSPF; `352` is the resolver's `candidates.push()`, `380` the blank line after that
loop, `441` the blank line inside the `_roundTripFor()` comment. `engine/ospf.js:467` is one line of
`adjacencyIndex()`, `363` the blank line under the `// graph building` banner at 361: following either taught a
reader how the index sorts its lists, not how an area mismatch refuses a link (`378-379`) or how an interface area
overrides the router's (`294`). Read as `engine/ospf.js` the first row's range does land on `buildGraph()` at 397,
which is probably where the filename came from - but its second number points into `adjacencyIndex()`.

None of them was ever right on this file's history: `computeOspf()` begins at 1409 in `a976e298` and at 1134 in
`a6d2104e`, the commit that added `engine/simulator.js` here, so no tree put it near 400. What the rows claim is
unchanged and still modelled - `buildGraph()` at 1947, `spf()` at 2017, AD 110 hard-coded in `routeTo()`,
the per-interface cost override at 1586 and the fixed `cost: 10` the simulator hands every edge at 1941.

### 5.6 BGP

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | A session forms only when **both** sides list the other as a neighbour with a matching remote-as **and** the walk the state machine describes can be made: a route out and a route back, a port that is up at each end, and no `E_POE` on the box that would open it. Half a peering is not a peering, and a peering over a down link is not one either; each refusal is named in `show ip bgp summary`. | `engine/simulator.js:2188-2309` |
| **Modelled** | Advertisement runs to convergence in rounds (max 12) before the first packet, originating every connected prefix. | `engine/simulator.js:2398-2451` |
| **Modelled** | Split horizon: a route is never advertised back to the peer it was learned from (the `e.from` check, and the iBGP-to-iBGP suppression beside it). | `engine/simulator.js:2407-2413` |
| **Modelled** | Best path: weight, local-preference, locally originated, shortest AS path, lowest origin, lowest MED, eBGP over iBGP, lowest router ID — in that order. | `engine/bgp.js:526-559` |
| **Modelled** | AS-path loop prevention including AS_SET members; 4-byte ASNs; eBGP prepend, iBGP no-prepend. | `engine/bgp.js:310-319` (`pathIsLoopFree()`, AS_SET members flattened by `asSegments()` at `engine/bgp.js:290-304`), called at `engine/simulator.js:2414`; `engine/bgp.js:53-54` (`AS_MAX` 4294967295) read by `parseAs()` at `engine/bgp.js:84-96`; `engine/bgp.js:646` (`advertise()` prepends `localAs` only on an eBGP session) |
| **Modelled** | Administrative distance 20 for eBGP, 200 for iBGP, installed into the routing table. | `engine/simulator.js:2425` |
| **Approximate** | MED is compared only between paths learned from the same neighbouring AS - `neighbourAs()` reads the leftmost AS of the AS_PATH, and `medComparable()` skips the comparison only when both paths name one and the two differ, as RFC 4271 9.1.2.2(c) requires. `bgp always-compare-med` and `bgp deterministic-med` are not modelled, and `bestPath()` sorts rather than eliminating, which only matters with three or more candidates. | `engine/bgp.js:18-20`, `engine/bgp.js:488-509` |
| **Approximate** | The FSM is walked once, at establishment, and never after it: `establishSession()` feeds `idle→connect→opensent→openconfirm→established` one step at a time, calling the caller's probe before each, so a session that cannot open stops in the state it died in (a `connect` means TCP never opened, which is a different fault from an OPEN that was refused) and reports that state in `show ip bgp summary`. The `active` state sits in the table and nothing enters it. What is not modelled is time: hold and keepalive timers are validated and carried, never expire, and an established session never drops. | `engine/bgp.js:14-21`, `engine/bgp.js:222-266`, `engine/bgp.js:683-722` |
| **Approximate** | Next hop is rewritten to the advertising router's address on every advertisement, which is right for eBGP and wrong for an iBGP relay — see defect #41. | `engine/simulator.js:2415-2418` |
| **Absent** | Route reflectors, confederations, peer groups/templates, AFI/SAFI negotiation, IPv6 unicast, communities, route-maps, prefix-lists, `next-hop-self`, dampening, graceful restart. | — |
| **Absent in the CLI** | `router bgp`, `neighbor … remote-as`, `router-id` only. | `engine/cli.js:2816-2819` (`router bgp`), `engine/cli.js:4921-5014` (`_bgp()`), `engine/cli.js:4958-4978` (`as`) and `engine/cli.js:4994-5011` (`neighbor ... remote-as`) |

Every pointer in the three rows above was re-read off this tree, and all nine had rotted. The five
`engine/simulator.js` numbers were right at `29713ba8`, where `computeBgp()` began at 1765: the ~380 lines that
landed above it since (#1771's `resolveName()` preamble among them) pushed `computeBgp()` to 2143 and left every
one of those numbers inside `computeOspf()`, which this tree runs from 1558 to 2089 - `1810` in the segment
election's union-find, `1989-2040` across the 2-Way neighbour list and the `spf()` install at 2017, and
`1998`/`2009`/`2016` on the neighbour dedupe, the `adjacent` flag and `ospfConverged`. A reader following any of
them learned how OSPF builds a route, not how BGP advertises one. `2135` is the last comment line above
`_bgpReachable()` (`engine/simulator.js:2136`), the reachability floor the session walk consults.

The four `engine/cli.js` cells rotted the same way. An earlier pass replaced `2212`/`3830`/`3867`/`3893-3903` with
2273, 4015, 4052 and 4077 - and the row was left carrying a third set, `2292-2336`/`4066-4159`/`4103-4123`/
`4139-4156`, which agreed with neither. At `4d4cf59f` the `router bgp` door is `2455`, `_bgp()` opens at `4442`,
its `as` branch at `4479` and its `neighbor ... remote-as` branch at `4515`, and the row said those four for a
while. Read again at `f7ff775e` they were `2472`/`4459`/`4496`/`4526` - seventeen lines further down, because
the `ipv6` default-gateway clear and the `no ipv6` branches sit ahead of the door. They have moved much further
since: at `ba9fd73c` the door is `2816-2819`, `_bgp()` is `4890-4983`, its `as` branch `4927-4947` and its
`neighbor ... remote-as` branch `4963-4980` - 344 lines on at the door and 431 inside `_bgp()`, 437 at the
`neighbor` branch because six lines landed between it and the `as` branch - and the row carries that set. The
`engine/simulator.js` cells above are 31 short for the same reason, the growth that carried `_bgpReachable()`
from `2105` to `2136`, and read `2398-2451`/`2407-2413`/`2414`/`2415-2418`/`2425`. The numbers rot because both
files grow above them: a pointer that has slipped fifty lines lands in the next handler and reads as confidently
as a right one, so grep the branch name before trusting the number.

The AS-path row above carried a tenth stale cell, and it failed differently: `engine/bgp.js:503` is
`medComparable()`, the MED tie-break the row above it already cites at 488-509, so a reader following it
learned how MED comparability is decided, not how a loop is rejected. Its three facts sit in
`pathIsLoopFree()` (310-319, reached from `engine/simulator.js:2414`), in `AS_MAX` (53-54, which is why
`parseAs()` at 84-96 takes a 4-byte AS) and in `advertise()` (646, the eBGP-only prepend).

The six `engine/simulator.js` cells had slipped the other way, and by a wider margin: 39 lines, from the session
walk that landed inside `computeBgp()` - the named refusals, the two-way reachability probe and the
`establishSession()` call, none of which the old `2149-2270` included. Read off `f7ff775e`, the sessions block
opens at 2188 and its loop at 2214; the advertisement rounds are 2367-2420; the split-horizon check is 2376, the
loop-free call 2383, the next hop 2384-2387 and the distance 2394. The FSM row was wrong in the other
direction, and not about a number: it said the machine is never fed, and `computeBgp()` has fed it since #41 -
a peering over a down link, or with a route in one direction only, now dies in `connect` and says so. What the
row should have called approximate is the clock, not the machine.

`docs/BGP-POLICY.md` is a **design document**, not a description of the code:
its tables read "Today … This design changes it to" (`docs/BGP-POLICY.md:39-50`)
and route-maps/communities are §8 and §5 of a proposal. None of that policy
layer exists in `engine/bgp.js` today.

### 5.7 DNS

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Authoritative zones with A, AAAA, CNAME, MX, NS, PTR, SOA, TXT, SRV; relative/absolute name rules; CNAME chains to depth 8; NXDOMAIN distinguished from empty-NOERROR. | `engine/dns.js:40` (the nine record types), `engine/dns.js:49` (the CNAME depth), `engine/dns.js:342` (`resolve()`) |
| **Modelled** | `ping <hostname>` resolves through the lab's DNS servers before a single packet is sent. The failure is named for what actually happened: `dns-nxdomain` (the name is not in the zone), `dns-nodata` (the name exists, the type does not — NOERROR with an empty answer), `dns-servfail` (no device in the lab hosts a zone). `openFlow()` does **not** resolve a name: it takes a destination device or an address, and `POST /flows` refuses a body without a `dstDevice`, so a flow never carries a hostname to look up. | `resolveName()` at `engine/simulator.js:338`, called at `engine/simulator.js:755` before the first frame; the three statuses at `engine/simulator.js:403-417`, and `openFlow()` at `engine/simulator.js:4647` |
| **Approximate** | Server selection is a shortcut: the client's configured `dnsServers`, or — when it lists none — **any** device in the lab that hosts a matching zone. There is no recursive walk from root to TLD, no delegation, no forwarder. | `engine/simulator.js:338-353` |
| **Reported** | `show ip dns [zone [<name>]]` prints the zones this device answers for, record by record, with each record's TTL; a zone the server would refuse to answer for says `NOT answered: <reason>` instead of appearing live. `ping <name>` prints the translation and the server that answered, and refuses before sending when the resolver failed — naming `NXDOMAIN`, `NODATA` or `SERVFAIL`, which have different causes. | `engine/cli.js` `_showDns()`, `_ping()` |
| **Absent** | Recursion to a real resolver, DNSSEC, zone transfers, EDNS(0), negative caching, DNS over TCP. A resolver is only a listener on port 53 for flow purposes (`engine/flow.js:316`). | — |

§5.7’s coordinates were read off `d562d4b7` (#1623) and were right on that tree, and they have moved
twice since. Read again at `ba6c4582` and they were `resolveName()` at `engine/simulator.js:338`, the call
that runs before the first packet at 736, `openFlow()` at `engine/simulator.js:4596` and, where a cell used to
carry 4207, a `_lastDiscard()` comment; the three DNS statuses landed on 403 (`SERVFAIL`), 408 (`NODATA`) and
416-417 (`NXDOMAIN`), and server selection read `dnsServers` at 342 before
the `for` over the topology at 345-353.

Read again at `cf5355ec`: `openFlow()` is at `engine/simulator.js:4647` and the call that resolves a name
before the first packet is at 755 — 51 and 19 lines below where they sat at `ba6c4582`, the difference being
what the four commits that moved `openFlow()` (#1991, #2076, #2179, #2190) added above it after
adding only 19 above the resolver. 4207, which a cell used to carry, is today the `macLookup()` in the switch
path, not a comment about a discard; `resolveName()`, the three statuses and `dnsServers` had not moved.

§9’s evidence column had the plain fifteen-line version of the same drift: #1758 read those numbers off
`5cfbb406`, where `_run()` is 3568-3578, the IPv6 permit and the tally note in `_aclCheck()` are 3295-3309,
the multicast flood is 3803-3805, and `listensOn()`/`resetPacket()` are 4846-4857. At
`ba6c4582` they were 3633-3643, 3357-3377 with the permit at 3360, 3869-3870 and 4911-4922, and the two
`openFlow()` cells were 4596. The column has been read again at `cf5355ec`, and the four commits that raised
`openFlow()` from 4596 to 4647 (#1991, #2076, #2179, #2190) took every one of them with it: `_run()` is
3684-3698, `_aclCheck()` 3408-3428 with the permit at 3411, the multicast flood 3920-3921,
`listensOn()`/`resetPacket()` 4962-4973 and both `openFlow()` cells 4647, with the two `countPacket()`
calls at 3675 and 3872. Three of those cells had stopped naming their symbol at all rather than merely
pointing early: the 8 000-step guard is `maxSteps` at 244 (210 is a port-cost comment), the MPLS/VXLAN grep
matches are `engine/cli.js:8514-8519` (they were `8478-8483` at `cf5355ec`, `7688-7693` at `4d4cf59f` and
`7612-7617` at `ba6c4582`, and the cell had once printed that range backwards, `6665-6634`), and the
`show interfaces` counters are `countPacket()` at `engine/flow.js:467`, called from 3675 and 3872 (354 is
`createFlowState()`). The same fault ran through §1’s `step++` and §5.3’s `_aclCheck()`,
`_countAclHit()` and `show access-lists` cells; those were brought to `ba6c4582` in an earlier pass and
every one of them has slid again since, so read them as a place to find the symbol rather than a line.

### 5.8 SCION

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | ISD-AS identifiers, core-AS rule (hex id ending `:0`), UP/CORE/DOWN path segments, beaconing from core ASes over real adjacencies, path composition enforced by allowed shapes, selection by hop count or by latency. | `engine/scion.js:777`, `engine/scion.js:563`, `engine/scion.js:654` |
| **Modelled** | Deterministic: no clocks, no randomness, every list sorted, so the same topology always selects the same path. | `engine/scion.js:24-28` |
| **Approximate** | Path latency is the sum of per-segment `latencyMs`, defaulting to **1 ms per hop** when a segment states nothing. It is not measured from the links. | `engine/scion.js:55`, `engine/scion.js:415`, `engine/scion.js:534` |
| **Absent — important** | `pingScion()` walks the AS list and emits `scion-hop` events; **it does not put IP frames on the wire**, does not consult the routing table, and does not model the SCION header on real hardware. It answers "is there a beaconed path, and which one wins", not "does a packet traverse it". | `engine/simulator.js:3198-3268` `pingScion()`, `engine/scion.js:5-18` |
| **Absent** | Trust roots and certificates, DRKey, beacon service/store persistence, path revocation, peering vs. provider/customer policy, hidden paths. | — |

### 5.9 LLDP

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | One LLDPDU per cabled port at the start of each run; the receiver stores a neighbour record keyed by port. | `engine/simulator.js:2987-3000` (`announceLldp()`, called from the run, `ping` and `openFlow()` setup), `engine/simulator.js:3835-3846` (the receive path terminates it and records the neighbour) |
| **Modelled** | Terminated at the nearest bridge and **never flooded**, so the simulator cannot invent neighbours two switches away. | `engine/simulator.js:3539-3562`, `engine/lldp.js:10-12` |
| **Approximate** | No transmit timer: one announcement per run, not every 30 s. The record carries its TTL (120 s by default) and the device notes the instant it was heard (`lldpSeenAt`, runtime state, not part of the record a save writes), and `lldpRows(topo, nowMs)` drops it once that TTL has lapsed at the instant the session asks at, so a neighbour that stops announcing does age out; but nothing re-announces between runs, so a live neighbour is only as fresh as the last run that announced it, and a record heard with no clock is never aged. A received TTL of 0 drops the entry immediately. | `engine/lldp.js:15`, `engine/device.js` `lldpRows()` |
| **Absent** | LLDP-MED, DCBX, CDP, per-TLV config, shutdown-on-neighbour. | — |

---

## 6. Physical layer

### 6.1 Cages, media and mating

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | 28 cages and 90 media across ten families (copper, `fiber`, `fibre-channel`, dac, coax, dsl, powerline, serial, console, wireless). Count them with `node -e "console.log(Object.keys(require('./engine/media').MEDIA).length)"`, and the same line with `CAGE_MEDIA` for the cages. | `engine/media.js:75`, `engine/media.js:549` |
| **Modelled** | Port hardware is derived from a terse spec (`{name, type, speed}` → cage, media, speed caps, PoE in/out). | `engine/media.js:958-1137` `derivePortHardware()` |
| **Modelled** | An unrecognised cage is reported as unknown — no silent fallback to RJ45 and no fake media set. | `engine/media.js:1002-1013` (the `known` verdict in `derivePortHardware()`) |
| **Modelled** | The three-test mating rule: cages mate → shared medium → common speed. | `engine/media.js:1397` `canMate()`, whose three gates are `cagesMate()` `engine/media.js:518`, `commonMedia()` `engine/media.js:1252` and `negotiateSpeed()` `engine/media.js:1306` |
| **Modelled** | Combo RJ45/SFP ports expose the union of both halves; QSFP-DD accepts QSFP28/QSFP+ modules and negotiates down. | `engine/media.js:570-575` `CAGE_MEDIA.combo`, `engine/media.js:637-641` `CAGE_MEDIA.qsfpdd` |
| **Modelled** | Preferred medium when several are valid: fiber/DAC over copper SFP, then highest speed. | `engine/media.js:1537-1575` `preferredMedia()` |

### 6.2 Speed negotiation and downshift

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Wired links run at the highest **common** rate, then clamped to what the chosen medium can carry. | `engine/media.js:1332-1338` `negotiateSpeed()`, `engine/validation.js:732-740` |
| **Modelled** | A 10G SFP+ cabled to a 1G SFP negotiates 1000BASE-X at 1 Gbps — correct, because the cage accepts a 1G optic. | `engine/media.js:589-593` (the SFP+ medium list), `engine/media.js:739` (its rate ladder) |
| **Modelled** | `W_SPEED_DOWNGRADE` warns when the link runs below **either** port's maximum — both ends (two 10G cages with a 1G module), or one end against a slower peer (10G RJ45 into 1G RJ45 negotiates 1000). A link running at an installed module's own rate is exempt, because the part was chosen. | `engine/validation.js:904-949` |
| **Modelled** | `E_NO_COMMON_SPEED` blocks a pair with no shared rate. | `engine/media.js:1509-1515` `canMate()` (the `if (speed === null)` refusal) |
| **Approximate** | A radio association deliberately does **not** require an exact match: the client takes the best rate both sides and the band can sustain. | `engine/media.js:1315-1331` `negotiateSpeed()` |
| **Modelled** | A port's rate and duplex are pinnable from the console — `speed auto\|<mbps>` (`speed 100`, `speed 1G`; a rate the catalogue ladder has not got is refused, naming what the port does support) and `duplex auto\|full\|half` — and the write goes back through the same mating rule, so a forced rate no peer shares takes the link down instead of being ignored. `W_DUPLEX_MISMATCH` becomes reachable once one end is forced to half. | `engine/cli.js:4044-4069` (the dispatch branches), `engine/cli.js:5330-5417` `_speed()`, `engine/cli.js:5437-5476` `_duplex()`; the link is re-judged by `engine/topology.js:507-538` `renegotiate()` |
| **Absent** | Autonegotiation as a process (no FLP bursts, no parallel detection), half-duplex collisions, duplex mismatch as anything but a warning. | `engine/validation.js:891-902` |

The three `engine/cli.js` cells in the rate/duplex row had failed in two different ways. The dispatch cell,
`3524-3549`, was right at `ba6c4582` and #1986 pushed it 61 lines; the two handler cells were never right: at that
tree `4586` is `no ip ospf cost`'s "is this cost mine, or the one OSPF derived?" comment and `4693` is the area-id
check below it, both inside `_ipOspf()` (from 4571), so a reader following them learned how an OSPF interface is
configured instead of how a rate is forced. At `4d4cf59f` the branches are `3585-3613`, `_speed()` is `4851-4938`
and `_duplex()` is `4958-4997`; the symbols are the ones the row named before and no behaviour changed. Those were
right at that tree and are not any more: 29 `engine/cli.js` commits have landed since, the last of them #2218, and
each pushed the cells down - the branches to `3829-3854`, `_speed()` to `5115`, `_duplex()` to `5222`. The row above
carries the numbers read off `origin/main` today, and `test/doc-citation-pairs.test.js` now pins them: the two
backtick-paired cells are judged by `scripts/check-doc-citations.js` on every run, and the console branch is
required to hold the `speed`/`duplex` dispatch lines themselves.

### 6.3 PoE

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Per-port PSE/PD wattage, derived from the spec or inferred (802.3af 15.4 W out / 12.95 W in defaults). The inference reads the port's own name first, then the device's model and label - and a label that denies PoE ("... no PoE") is a denial, not a claim: the three EnGenius non-PoE rows (ECS1528, ECS2512, ECS5512) source nothing, as the vendor's model-comparison table prints "PoE Capable Ports: -" and "Total PoE Budget: -" for each ([EnGenius model comparison](https://www.engeniustech.com/eu/products/network-switches/ecs2512fp/)). | `engine/media.js:1139-1172` `isPoePse()` |
| **Modelled** | Device-level budget, read from the spec or parsed out of the model string (`"… PoE+ 370W"`). | `engine/device.js:218-230` (spec, research, unknown, then the name), `engine/media.js:1579-1585` `parsePoeBudget()` |
| **Modelled** | Budget is allocated before the run; a port that cannot be funded marks its peer `poeUnpowered`, and that device then neither transmits nor receives (`poe-deny` events both ways). | `engine/simulator.js:3072-3166` `computePoe()` (the denial is emitted at `3152`), the transmit gate in `_emitFrame()` `engine/simulator.js:3605-3611`, the receive gate in `_processFrame()` `engine/simulator.js:3911-3917` |
| **Modelled** | Power follows the port's administrative state at the instant it moves. A PSE port shut at the console stops supplying in the same answer, its powered device drops out of the allocation, and the device summary stops billing for it; `no shutdown` restores both. A real PSE detects a powered device only while the port is in the no-shutdown state (Catalyst 2960-X 15.2(7)E, *Configuring Power over Ethernet*), and the vendor's own example of a shut PoE port reads `Gi1/0/1 auto off ... 0.0` beside the note "The Gi1/0/1 port is shutdown" ([research/poe-power-follows-shutdown.md](../research/poe-power-follows-shutdown.md)). What the table still prints for such a port is this console's reason cell (`auto off -  administratively down`) rather than the capture's `0.0` / `n/a`, the choice [research/show-power-inline-columns.md](../research/show-power-inline-columns.md) records. | `engine/simulator.js:556-578` `markTopologyChange()` (the `computePoe()` call the console's `shutdown` and `no shutdown` reach), `engine/simulator.js:3072-3166` `computePoe()` |
| **Modelled** | Power follows the **cable** too, at the instant it moves. A `link down` port supplies nothing: the allocation skips it, `show power inline` reads `auto off - link down` for that port, and the device summary stops charging for it; `link up` powers the device again. A PSE holds a port powered only while the powered device keeps presenting its maintain power signature, and the vendor names the link as one of the ways that signature is lost: "If Cisco detection is used, a Cisco PoE switch generally removes PoE from a port if the switch port detects loss of Ethernet link", PoE being "typically removed within 500 milliseconds after the switch no longer detects a power signature", with `%ILPOWER-5-IEEE_DISCONNECT: ... PD removed` emitted as the line protocol goes down ([research/poe-link-down.md](../research/poe-link-down.md)). The test is the *link's* state, not the far end's: a powered device whose own port is closed still draws, because the power pairs are not the data pairs. | `engine/simulator.js` `computePoe()` (the `link.state === 'down'` test), `engine/simulator.js` `setLinkState()` (the recompute), `engine/cli.js` `_showPowerInline()` (the reason cell) |
| **Modelled** | Cable-time check: `E_POE_BUDGET` refuses a link that would over-subscribe the PSE; `W_POE_DRAW` warns about a powered device on a port that cannot supply power. | `engine/validation.js:823-841`, `engine/validation.js:973-987` |
| **Modelled** | Allocation order is **port order** - numeric, not string order - so the ports left dark are the highest-numbered ones. That is the one ordering Cisco states (power is granted "in ascending order of the port numbers" and denied "in descending order of the port numbers", [research/poe-allocation-order.md](../research/poe-allocation-order.md)). Budgets are accounted in milliwatts, so a budget exactly equal to the draw of N ports funds all N. | `engine/simulator.js` `computePoe()`, `engine/iface-name.js` `comparePortNames()` |
| **Absent** | PoE class negotiation and classification, 802.3bt Type 3/4 class levels, power priority/critical ports, per-port current limits, power budgeting over time, inrush. | — |

The `engine/simulator.js` cells in this table had drifted, and not by one amount. `computePoe()` opened at
`3036` when this note was written (`e9a4bc14`), so the old `2711-2775` opened 325 lines early, inside the IPv6
router-advertisement `_emitFrame()` call, and the denial the row describes was at `3101`, not `2760`. The gates
were a line short at the end as well: the transmit gate in `_emitFrame()` was `3554-3560` and the receive gate
in `_processFrame()` was `3860-3866`, not the `3554-3559` and `3860-3865` this note used to print. `computeOspf()`
grew above the class after that, and then the PoE work did: #2179 put a `computePoe()` call in
`markTopologyChange()` and #2185 put the `link down` test inside `computePoe()` and a second call in
`setLinkState()`. Today `computePoe()` opens at `3072`, its denial is at `3152`, and the two gates are at
`3605-3611` and `3911-3917` - which, again, is where they were on the day this line was written, not a rule.
Read each off its symbol (`grep -n 'computePoe()' engine/simulator.js`), never off the previous figure plus a
delta. The `engine/media.js`, `engine/device.js` and `engine/validation.js` cells in the same table held their
lines.

### 6.4 Optical budget and PON splitters

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | A PON link is budgeted in **both** directions — 1490 nm downstream, 1310 nm upstream — because upstream is lossier and usually what fails. | `engine/validation.js:621-666`, `engine/optical.js:49-60` |
| **Modelled** | Splitter insertion loss per ratio (worst case across the catalogue), fibre attenuation per wavelength, connector pairs, splices, declared patch-cord loss, PON class (B+, C+, N1, N2 …). | `engine/optical.js:28-45`, `engine/optical.js:76-84`, `engine/optical.js:99` |
| **Modelled** | `E_OPTICAL_BUDGET` blocks the cable with a breakdown naming the element that ate the budget; `W_OPTICAL_HEADROOM` warns under 3 dB of spare. | `engine/validation.js:653`, `engine/validation.js:658-664` |
| **Approximate** | Budget maths only. Once the cable exists, the link is perfect: no bit errors, no FEC, no dispersion penalty, no aging, no dirty connectors. | — |
| **Absent** | Dispersion/OSNR limits, FEC latency, GPON framing and T-CONTs, upstream time-slot arbitration (the splitter replicates, it does not schedule), per-vendor optic budgets (a 1G LX and a 10G LR are both "standard reach"). | — |

### 6.5 Ferrule polish refusals

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Six ferrule shapes with polish and angle: SC/UPC flat, SC/APC 8°, LC/UPC, LC/APC, MPO/UPC, bare LC → UPC. | `engine/media.js:250-257` |
| **Modelled** | Same shape, different polish → refused with `E_POLISH_MISMATCH` and a message that explains the ~3 dB cost and the risk of chipping the endface. | `engine/media.js:262-265`, `engine/media.js:754-763` |
| **Modelled** | The one legal way across a polish boundary is a declared **hybrid cord**, which is charged its insertion loss and flagged `W_HYBRID_CORD`. | `engine/media.js:691-706`, `engine/validation.js:138` |

### 6.6 Cable length

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Length is a property of the lead (`Link.lengthM`), not a maximum reach; null means "not stated". | `engine/link.ts:137`, `engine/link.ts:169` |
| **Modelled** | `W_DISTANCE` fires only when a length **and** a medium reach are both known. An unstated length produces no warning rather than an invented one. | `engine/validation.js:870-879` (the check), `engine/validation.js:157` (its code entry) |
| **Modelled** | `W_COPPER_LONGRUN` at 90 m for the horizontal-run limit. | `engine/validation.js:881-889` (the check), `engine/validation.js:207` (`COPPER_RUN_LIMIT_M = 90`), `engine/validation.js:173` (its code entry) |
| **Approximate** | Length affects **latency only** ([§8](#8-time-what-rtt-means-and-what-it-does-not)). An over-length cable still passes every packet perfectly — the warning is the entire model of the failure. | — |
| **Absent** | Attenuation, link-loss budgets for copper, bend radius, cable damage, intermittent faults. | — |

### 6.7 The cable matrix

Every cage pair has an **expected verdict** in a table that is treated as the
specification, not as a snapshot of the engine — a divergence fails the test and
names the pair, and each accepted pair must also produce a real link with a
sane medium and rate (`test/cable-matrix.test.js:1-30`).

That is the strongest correctness claim in the repo, and it is worth knowing
that it covers **cages and speeds**, not "this cable will carry traffic".

---

## 7. Wireless

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | Five radio media: 2.4 GHz, 5 GHz, 6 GHz (Wi-Fi 6E), 6 GHz (Wi-Fi 7), 60 GHz (802.11ad). | `engine/media.js:272-276` (the `MEDIA` wireless block: `wireless-2.4` through `wireless-60`) |
| **Modelled** | A radio's band set follows its **generation**, which follows its rate (n/ac/ax/be), unless the spec states bands explicitly. A Wi-Fi 5 radio is 2.4+5. | `engine/media.js:921-925` (`WIRELESS_GENERATIONS`), `engine/media.js:938-943` (`generationBands()`), `engine/media.js:945-948` (`wirelessBands()` - an explicit `bands`/`band` wins first) |
| **Modelled** | 60 GHz is a different radio, not a faster one: it is selected from the model text (`60 GHz`, `802.11ad`, `WiGig`), never from a high rate. | `engine/media.js:950-955` (`wirelessBands()`, the model-text test at `:953`) |
| **Modelled** | Association = the best shared band caps the rate, so a 2.5 Gbps phone on a 574 Mbps 2.4 GHz radio associates at 574 instead of refusing. | `engine/media.js:1315-1331` `negotiateSpeed()` |
| **Modelled** | A radio can never be cabled to a wired port (`E_WIRELESS_TO_WIRED`), and an antenna port is not a cable at all. | `engine/media.js:1397` (`canMate()`), `:1401-1404` (the antenna check), `engine/media.js:709` (`CAGE_MEDIA.antenna` - a radio carries bands, not a cable) |
| **Approximate** | "Wireless" is a link type with an antenna cage. There is no shared medium: two clients on one AP do not contend, do not share airtime, and cannot hear each other. | — |
| **Absent** | SSID, BSSID, beacons, association/auth frames, WPA/PSK/802.1X, channels and width, interference, RSSI, rate adaptation, retries, roaming, mesh, band steering, hidden SSID, MU-MIMO/OFDMA. `grep -rin "ssid\|rssi\|interference\|wpa-" engine/` returns nothing; every `channel` match is LAG vocabulary (`channel-group`, `etherchannel`, `port-channel`) or `Fibre Channel`. | — |

A wireless "cable" in PacketForge is an Ethernet link with a different cage.
That is enough to teach cabling and VLANs over a radio, and not enough to teach
anything about 802.11.

---

## 8. Time: what "rtt" means and what it does not

| Verdict | Behaviour | Where |
|---|---|---|
| **Modelled** | A round trip is **computed** from the path the exchange actually walked. Every `frame` event between request and reply names the port it left; that port's link supplies the medium, the length and the line rate. | `engine/simulator.js:180-208` |
| **Modelled** | propagation = `length / (velocity factor × c)`, with per-family velocity factors (copper 0.66, fibre 0.68, coax 0.77, DAC 0.70, wireless 1.0, DSL 0.66, powerline 0.60). | `engine/latency.js:70-79`, `engine/latency.js:157` |
| **Modelled** | serialisation = `bits / line rate`, with the frame measured from destination MAC to FCS, plus 4 bytes per VLAN tag. | `engine/latency.js:165`, `engine/latency.js:186-194` |
| **Approximate** | A per-hop store-and-forward term of **50 µs** is charged on every crossing but the last. This is a single constant for every device in the model — switch, router, firewall — and is labelled as an approximation in the source, not derived from hardware. | `engine/latency.js:86-98`, `engine/latency.js:174` |
| **Modelled** | Round trip = forward + reverse, each summed over its own legs; both directions are charged, because the frame is serialised at every port twice. | `engine/latency.js:296-318`, `engine/simulator.js:204` |
| **Modelled** | An unstated length costs 0 m and reports `lengthKnown: false`; an unstated rate costs 0 s. The model refuses to invent a distance. | `engine/latency.js:100-106`, `engine/latency.js:132-136`, `engine/simulator.js:279` |
| **Absent** | Queueing delay, jitter, host ICMP processing, NIC interrupts, kernel wakeups, ARP resolution time, optical dispersion and FEC. All four are named as deliberately excluded at `engine/latency.js:22-31`. | — |

Three consequences a lab author needs:

1. **There are no wall-clock timers anywhere in the engine.** `grep -n "setTimeout\|setInterval\|Date.now" engine/*.js` finds only comments. The delay is a
   number computed at the end of a run that already happened
   (`engine/latency.js:32-34`). Nothing sleeps, nothing interleaves, and a run
   takes the same wall-clock time whether the path is 1 m or 40 km.
2. **`hops` is not a duration.** `replies[].hops` is still the queue-step count
   (`engine/simulator.js:837`); `replies[].rtt` is the computed round trip in
   milliseconds, with `rttUs` alongside.
3. **RTT is a floor, not a prediction.** With queueing excluded, the number is
   what an idle network would deliver. A lab that "proves" a latency SLA is
   proving arithmetic.

---

## 9. What this is not

Blunt list. Each line is a thing someone reasonably assumes, and what is
actually true.

| Assumption | Reality | Where |
|---|---|---|
| "It's a TCP/IP stack." | There is a tiny TCP model — three-way handshake, MSS from path MTU, cumulative ACKs, four-way close — and nothing else: no congestion window, no retransmission timer, no SACK, no TIME_WAIT, no window scaling, no ICMP port-unreachable for stray UDP. | `engine/flow.js:19-24`, `engine/simulator.js:4647` (`openFlow()`) |
| "Traffic starts connections." | Only an explicit API call does. `openFlow()` is invoked by the server on `POST /flows`; no packet ever triggers a connection on its own. | `engine/simulator.js:4647` (`openFlow()`), `server/index.js:1311` |
| "Services respond." | A capability only registers **listeners** — `http-server` means "ports 80 and 443 answer SYN" (`engine/flow.js:82-85`). There is no HTTP request, no TLS handshake, no SSH banner, no FTP, no SMTP. A closed port answers RST, which is the whole application layer. | `engine/simulator.js:4962-4973` (`listensOn()` decides, `resetPacket()` answers) |
| "Congestion happens." | Nothing is ever dropped because of load. There are no queues, no buffers, no contention, no tail drop, no AQM. A link at 100 % of its rate behaves exactly like an idle one. | — |
| "Loss happens." | Nothing is lost except by an explicit rule: VLAN, ACL, STP, PoE, TTL, no route, NAT failure. A cable 10× over its reach still delivers every packet. | — |
| "There are real timers." | Nothing sleeps, nothing interleaves, no thread runs against another — but simulated time is real to the model. A MAC entry ages out after 300 s and an ARP entry after 4 h, measured against the instant a question asks (`MAC_AGE_MS`, `ARP_AGE_MS`); STP, OSPF, the DHCP exchange and the VRRP election finish on a schedule rather than at t=0. See [§8](#8-time-what-rtt-means-and-what-it-does-not) and the convergence section at the end. | `engine/device.js:6`, `engine/device.js:12`, `engine/convergence.js:318` (`buildSchedule()`) |
| "It's a stateful firewall." | ACLs are per-packet, stateless, IPv4-only. The `firewall` capability is inert. | `engine/simulator.js:3408-3428` (every IPv4 frame through `evaluate()`, and an IPv6 frame returns `permit` before a list is read), `engine/acl.js:611` (`evaluate()`), `test/capability-vocabulary.test.js:45` |
| "Routes redistribute." | They do not. Connected → OSPF and connected → BGP only; no OSPF→BGP, no BGP→OSPF, no static→anything. | `engine/simulator.js:2053-2070` (OSPF installs nothing the connected route already covers), `engine/simulator.js:2371-2373` (BGP originates every connected prefix) |
| "MPLS / VXLAN / GRE / IPsec / LISP / SRv6." | None of them. `grep -rni "mpls\|vxlan" engine/` finds three comment lines in `engine/cli.js:8514-8519` (BGP research notes) and no code. | — |
| "DAI, DHCP snooping, IP Source Guard, RA guard." | None. ARP and ND are trusted completely. | — |
| "IPv6 is first-class." | ND and SLAAC are good; ACLs, NAT, routing protocols and first-hop redundancy are IPv4-only or absent. | `engine/device.js:1238-1263` (`route6To()`: on-link, static, default, and no protocol), `engine/simulator.js:3411` (an ACL is not consulted for an IPv6 frame) |
| "HA exists." | VRRP is in the data path (#1052), so a virtual gateway fails over. Still absent: HSRP/GLBP, BFD, LACP failure detection, graceful restart, and detection of a master that goes quiet rather than down. | `engine/simulator.js` `computeVrrp()` |
| "Multicast is routed." | Multicast floods like broadcast inside a VLAN and is never routed between subnets. No IGMP, no PIM. | `engine/simulator.js:3920-3921` (`isMulticastMac()` folded into `flood`) |
| "QoS exists." | No marking, no queues, no shaping, no policing, no CoS/DSCP anywhere. | — |
| "Counters show errors." | `show interfaces` counters are bytes/packets in and out. No CRC, no runts, no giants, no collisions, no drops-by-reason beyond the event log. | `engine/flow.js:467` (`countPacket()`), `engine/simulator.js:3675` and `:3872` (out and in) |
| "A device can be overwhelmed." | There is nothing to overwhelm. Control-plane work now takes the seconds its own timers name — STP 30 s (49 s after an indirect failure), OSPF 16 s to its first route, the DHCP exchange 1 s — but nothing ever competes for a resource: one process cannot starve another, LLDP and RAs cost no steps, BGP’s one advertisement round is still untimed, and 8 000 steps is a loop guard rather than a capacity limit. | `engine/convergence.js:318` (`buildSchedule()`), `engine/simulator.js:244` (`maxSteps`) |
| "A hop is a time." | A step is a frame handed to a port. Latency is computed separately. | `engine/simulator.js:3684-3698` (`_run()`: one queued frame per step), `engine/latency.js` |
| "Config is validated." | Each module validates its own config when asked to; the engine will happily run an inconsistent topology and show you whatever the graph produces. | `engine/validation.js:1-24` |

And a short list of things that exist on the model but are **never read** —
i.e. configuring them is decoration:

- `minLinks` on a LAG (`engine/lag.ts:39`) — normalised and stored, and no verdict consults
  it: a bundle's health is the members that can carry, not this threshold.
- Capabilities `firewall`, `wireless` and `dhcp-client` (`engine/device.js:158-168`). Everything
  else in that vocabulary has a reader: `nat`, `dhcp-server`, `l3-forward` and `l2-forward`
  through `_capabilityRefusal()`, `http-server` through the listener table in
  `engine/flow.js`. The tokens `vlan`/`lacp`/`stp` used to be listed here and are no longer
  capabilities at all (#1526).

Five fields have left this list, each when the code started reading them — and each of them
changed what a lab does, which is why the pointer is here rather than in a changelog:

| Field | What reads it now |
|---|---|
| `Link.state` | a frame crossing a down cable is dropped with `reason: 'link down'` and the link id (`engine/simulator.js:3661`), and the switch logic in `engine/segment.ts` will not carry a frame over one ([LINK-STATE.md](LINK-STATE.md)) |
| LAG `mode` | `negotiationVerdict()` through `memberSuspension()`: two `passive` ends never form a bundle, and neither does a far end in no channel group at all (`test/lacp-passive-both-ends.test.js` + `test/lacp-one-sided-group.test.js`, 54 assertions) |
| `voiceVlan` | `classifyEgress()` and `classifyIngress()` carry it on an access port as one tagged VLAN beside the untagged access VLAN, and ignore it on a trunk (`engine/vlan.js`, #1368) |
| `iface.dhcp` | `Simulator.computeDhcp()` collects every port carrying the flag as a client and applies the lease it is given (`engine/simulator.js:1274`) |
| RA valid/preferred lifetimes | written into the prefix information option the router advertises (`engine/ra.js:283-284`), and read back out of it on arrival |

---

## 10. Fixed defects, kept visible

Five control-plane defects were found by reading the code rather than by tripping
over them, and they are **fixed**. They stay listed because each one changed how a
lab behaves, and a topology saved before the fix may not route the way its author
expected:

| Issue | What used to happen | Now |
|---|---|---|
| **#41** | BGP re-advertised an iBGP-learned route to another iBGP peer, rewriting the next hop to the relayer — traffic that a real iBGP mesh without a route reflector would never carry. | A route is not sent back to the peer it came from, and learned routes are not relayed to other iBGP peers. |
| **#42** | OSPF installed a route for a router's **own** connected network at transit cost, so a code `O` entry could shadow the `C` entry. | Connected networks are excluded from OSPF installation; the connected route is the route. |
| **#43** | A passive OSPF interface was dropped from the graph entirely, so its prefix disappeared instead of being advertised as a stub. | The prefix is advertised; only the adjacency is suppressed. |
| **#44** | When a network was reachable from several routers, the **more expensive** advertisement won, by device-id order. | Cheapest cost wins; a genuine tie breaks on the lower advertising router id, so the result is deterministic. |
| **#54** | NAT's flow key omitted the inside source port, so two sockets from one host behind PAT collided on a single translation. | The key includes the inside port; each socket gets its own global port. |

Two more were found the same way and fixed in the same pass:

| Issue | What used to happen | Now |
|---|---|---|
| **#240** | An OSPF adjacency formed from the cable alone, so two routers addressed in different subnets installed routes via a next hop on no connected subnet — traffic black-holed. | Both ends must share subnet **and** mask; a mismatch forms no adjacency. |
| **#241** | Every DNS failure returned NXDOMAIN — a missing A record, a missing name, and a lab with no DNS server all looked identical. | `dns-nodata` (NOERROR, empty), `dns-nxdomain`, `dns-servfail` are reported separately. |

The mechanism this page relies on: a defect found while writing a suite is pinned
as a `DOCUMENTS BUG` assertion, so the suite stays green while the bug is live and
**fails the moment somebody fixes it** — the fix cannot land without flipping the
assertion to the correct behaviour. As of this revision no such assertion remains;
if one reappears, it names a live defect.
---

## 11. Where the other docs overstate the code

Found while writing this page. None of these are fixed here; they are recorded
so the next reader does not have to rediscover them.

| Document | Says | Reality |
|---|---|---|
| `README.md`, Features → "Real simulation, not canned animation" | "MAC learning, flooding, ARP, longest-prefix routing, default gateways, TTL decrement and ICMP echo/reply" | Accurate — and that is the whole list. It is a statement of scope, not an understatement. |
| `README.md`, Features → "Physically accurate" | "impossible cables are refused, not drawn" | Accurate and well tested; just remember [§6.6](#66-cable-length) — length is otherwise cosmetic. |
| `docs/ARCHITECTURE.md:61-71` | Routing order: connected, static, default gateway | Right, and incomplete: eBGP (20), OSPF (110) and iBGP (200) sit between static and the default gateway (`engine/device.js`, `routeTo` and `routeDistance`). |
| `docs/ARCHITECTURE.md`, Throughput: two counts, one shape | Flow API and counters | Accurate. |
| `docs/BGP-POLICY.md` | A full policy design — local-pref, MED, communities, route-maps | A design document. Only the decision-order subset in `engine/bgp.js` exists. |

Six rows have left this table since it was written. Two were the README's counts, which now match the
tree — **90** media types across **ten** families and **28** connector cages, and **2,585 models across
258 vendors** in 25 categories:

```bash
node -e "const m=require('./engine/media');const f=new Set(Object.values(m.MEDIA).map(x=>x.family).filter(Boolean));console.log('media',Object.keys(m.MEDIA).length,'cages',Object.keys(m.CAGES).length,'families',f.size)"
node -e "const {loadCatalog}=require('./devices/registry');const s=loadCatalog('./devices').filter(x=>!x.error);console.log('models',s.length,'vendors',new Set(s.map(x=>x.vendor)).size,'categories',new Set(s.map(x=>x.category)).size)"
node -e "const {loadCatalog}=require('./devices/registry');const s=loadCatalog('./devices').filter(x=>!x.error);const has=(x,c)=>(x.capabilities||[]).includes(c);console.log('non-bridges',s.filter(x=>!has(x,'l2-forward')).length,'firewall-capable',s.filter(x=>has(x,'firewall')).length,'firewall-category',s.filter(x=>x.category==='firewall').length)"
```

That last line re-derives the three counts the two documents state in prose: the models that are not bridges
— `1,044`, in the spanning-tree section of `docs/CLI.md` — and the firewall figures in §5.3 above, `64`
catalogued and `753` declaring the capability. All three held while the catalogue grew from 2,380
to 2,391: the eleven that landed were Aruba 2530 switches (#2067), every one a bridge and none of them
declaring `firewall`, so only the denominator moved.

Citing a line number into a README was the wrong shape for that claim as well as the wrong numbers: the
figures move, the command does not. The third row called `ip address dhcp` "(reserved)" — the port becomes
a DHCP client, a static address is displaced and named, and `show running-config` prints the method rather
than the lease, so `docs/CLI.md` documents it with the one-method rule instead.

The fourth said `docs/CLI.md` documented `show`, `interface`, `ip address`, `ip route`, `ping` and IPv6 ND,
and none of the commands behind `access-list`, `ip access-group`, `switchport`, `channel-group`,
`router bgp`/`neighbor`, `ospf`, `dns` or `scion` — that the CLI reference was behind the CLI. All nine
families are in the reference now (its "What the config contains" table gives the printed form of each),
and the gap is no longer invisible: `test/help-completeness.test.js` fails when a mechanism it enumerates
is missing from `help` or from `docs/CLI.md` (nineteen mechanisms today — the guard prints the count it
ran), and
`test/docs-show-commands.test.js` types every `show` form the page prints.

The fifth was the capability table this page was quoting. It called `nat`, `firewall`, `wireless` and
`http-server` "reserved for future protocol support", and listed `dhcp-client` beside `dhcp-server` as
live. `nat` and `http-server` each have a reader in `engine/` — the `ip nat` commands are refused
without the token, and an `http-server` answers on TCP 80 and 443 — while `dhcp-client` has none: a port
becomes a client through `ip address dhcp`, which is a flag on the port, not the capability. The table
now separates the tokens something reads from the three that are only declared, the same three
`test/capability-vocabulary.test.js` lists as pending.

The sixth was `docs/ROADMAP.md`, which listed DHCP, DNS, VLANs, STP, OSPF, ACLs and wireless as unchecked
TODOs and NAT as the only thing that had shipped. Its engine section now states each subsystem's real state -
**Modelled**, **Partial** or **Absent** - with the file behind it and the section of this page that describes
it, so a stale promise and a stale apology cannot both be true again: a row that flips cites a file here.

---

## 12. Things this page cannot tell you

Places where the code does not answer the question, stated rather than guessed:

- Whether a LAG below `minLinks` was meant to shut the bundle or merely stop
  forwarding.
- Whether RA valid/preferred lifetimes were meant to age during a run (they are
  stored and displayed; nothing decrements them).
- Whether the `firewall` capability was meant to imply default-deny. Today a
  device with `firewall` and no bound ACL permits everything.

`Link.state` sat at the head of this list until the engine started reading it: the entry said nothing consulted
the field and no comment said what `'down'` should do. `_deliver()` now stops a frame at a cable whose state is
not up, with `reason: 'link down'` and the link id, and `engine/segment.ts` refuses to carry one across it - so
the question is answered by the code rather than left open (see the five-field table in §9 and
[LINK-STATE.md](LINK-STATE.md)).

If you are relying on one of these, the honest move is to check the code at the
commit you are running, not this page and not the README.

---

## Checking a claim yourself

The engine is dependency-free, so every claim above is one command away:

```bash
node -e "const m=require('./engine/media'); console.log(Object.keys(m.MEDIA).length, Object.keys(m.CAGES).length)"
node -e "const {Simulator,Topology}=require('./engine'); /* build a two-host lab, ping, inspect replies[0].delay */"
grep -n "computeDhcp()" engine/simulator.js   # DHCP is in the data path (#1051)
grep -n "computeVrrp()" engine/simulator.js   # so is VRRP (#1052)
grep -rn "setTimeout\|setInterval\|Date.now" engine/*.js   # comments only: nothing sleeps on the wall clock
npm test                                 # the suites that pin the behaviour above
```

## Convergence is timed, interleaving is not

Control-plane processes used to finish at t=0, which made "power it on and watch it come up"
impossible to demonstrate. `Simulator.setRunTime(ms)` now asks a question at an instant: processes
that have not finished leave their device in the state the standard puts it in — STP ports
Listening or Learning (and dropping traffic), OSPF without learned routes, no DHCP lease — and a
failed ping reports `converging` with the process and its ready time instead of pretending a packet
was lost.

What is not modelled: real-time interleaving (a question is answered *as of* an instant, computed
from the timers — nothing runs a clock during a run) and hello loss, so no dead interval ever expires.
Re-convergence after a topology change *is* modelled: the schedule is re-based at the instant of the
change, and a bridge that lost the root without losing a port of its own pays the old root’s Max Age
before its ports walk. See [CONVERGENCE.md](CONVERGENCE.md) and [LINK-STATE.md](LINK-STATE.md).
