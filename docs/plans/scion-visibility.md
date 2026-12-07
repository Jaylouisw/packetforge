# Plan: SCION computes a path set, and no console can print one

Status: forward plan, no code. Measured on `b74d7654`, 2026-12-07, with a probe lab built directly on
`Topology`/`Simulator`/`runCommands` - the topology `test/scion-wire.test.js` already builds (R1, R2, two core
ASes C1/C3 meshed, plus an R9-RA island no core reaches). Closes **no** open issue: the tracker holds **0 open
issues** at 2026-12-07T18:37Z. Steps 1-4 read state the engine already keeps; step 5 adds browser surface and
step 6 is docs. The **door name** in steps 1-3 needs Jay's approval - SCION is not an IOS feature, so `show scion` is
a word this console would invent rather than cite, and `engine/cli.js` treats a `show` word as a promise.

`engine/scion.js` is 913 lines and `Simulator.pingScion()` passes 36 assertions in `test/scion-wire.test.js`,
yet the console's entire SCION vocabulary is **five sites, eleven lines** (the show-word table, one config
setter, its `no` form, one running-config line, one help row). Measured on that lab:

```
show scion                                 -> % Invalid show command: scion
show scion members                         -> % Invalid show command: scion members
show scion paths 1-ff00:0:110 1-ff00:0:120 -> % Invalid show command: scion paths 1-ff00:0:110 1-ff00:0:120
show scion segments                        -> % Invalid show command: scion segments
show ?                                     -> version | interfaces | running-config | vlan | spanning-tree |
                                              etherchannel | lldp | access-lists | vrrp | arp | mac
                                              address-table | power inline        (twelve words, no scion)
ping scion 1-ff00:0:120                    -> % Unrecognized "1-ff00:0:120" (ping <address|name> ...)
scion ping 1-ff00:0:120                    -> % Invalid SCION ISD-AS "ping" (expected e.g. 1-ff00:0:110)
show ip protocols                          -> ... are in `show ip ospf`, `show ip bgp summary` and `show ip route`.
```

The engine underneath is done and deterministic: `computeScion()` on that lab yields **6 members, 2 cores,
10 segments, 2 core segments**, and `scionPaths('1-ff00:0:110','1-ff00:0:120')` yields **4 valid paths, 0
refused**. `scion.describePath()` already prints exactly the body a `show scion paths` would print - and nothing
calls it:

```
SCION path: valid, 2 segments, 3 hops, 4 ms, mtu 1500, underlay UDP/30041
  [0] up   1-ff00:0:110 -> 1-ff00:0:0  (2 hops, 2 ms, mtu 1500)
  [1] down 1-ff00:0:0 -> 1-ff00:0:120  (2 hops, 2 ms, mtu 1500)
  hops: 1-ff00:0:110 -> 1-ff00:0:0 -> 1-ff00:0:120
```

## What exists today

| fact | evidence |
|---|---|
| the path model is complete: ISD-AS parse/canonicalise, core rule, UP/CORE/DOWN segments, beaconing, shape-checked composition, policy selection | `parseIsdAs()` `engine/scion.js:206`, `isCore()` `:249`, `buildPath()` `:563`, `selectPath()` `:654`, `beaconing()` `:777` |
| the composite entry points exist on the simulator | `scionMembers()` `engine/simulator.js:2917`, `computeScion()` `:3108`, `scionPaths()` `:3147`, `selectScionPath()` `:3186`, `pingScion()` `:3198` |
| the computed state is cached and then read by nobody | `this.scion` written `engine/simulator.js:3136`, returned `:3143`; a grep for `.scion` across `engine/`, `server/`, `web/` finds only those two lines plus `selectScionPath()`'s echo |
| a renderer was written for a CLI body that does not exist | `describePath()` `engine/scion.js:852`, under the heading "rendering (the CLI 'show scion paths' body)" `:848-850`; its only caller is `test/scion.test.js:509` |
| refused compositions keep their error code so a view can explain them | `buildPath()`'s internal `fail()` `engine/scion.js:570-577`; the comment at `:567` says so in as many words |
| four more exports have no product caller | `firstHop()` `:633` (no caller at all, not even a test), `parseEndpoint()` `:284`, `formatEndpoint()` `:369`, `segmentHops()` `:502` - tests only |
| the console has the config spelling and nothing else | `engine/cli.js:2340` (`scion <isd-as>`), `:2349` (`no scion`), `:9593` (running-config), `:10074` (help row), the word table `:252`; 11 grep hits in 10,206 lines |
| the browser renders four SCION event types that can never fire | `web/app.js:2714-2718` handles `scion-path`/`scion-hop`/`scion-drop`/`scion-delivered`; the only route that could emit them, `server/index.js:1214-1276`, calls `sim.ping()` at `:1276` |
| `ping` is one EXEC verb that already has a family keyword | `engine/cli.js:209`, and the `ping ip|ipv6` split added for #1759 at `:6195-6230` |
| a `show` view with nothing to report states why | `_showDns()` `engine/cli.js:6709`: `% This device is not a DNS server (no "dns zone" configured)` |
| the refusal helper for a tail a view does not take | `showNoTail()` `engine/cli.js:884` |
| the docs promise the config form only | `docs/CLI.md:367`, `docs/SIMULATION.md:625-632` (§5.8) |
| a doc citation had already drifted, and is now fixed | `docs/SIMULATION.md` §5.8 used to cite `engine/simulator.js:2407` for `pingScion()`; the table cites `:3198-3268` |

## What is missing, ranked

1. **No way to see the beaconing result at all.** `computeScion()` runs on demand, stores six members and ten
   segments, and throws the answer away. The first question after "no path" is "which ASes did you even find",
   and this console cannot answer it.
2. **No way to ask for a path.** `scionPaths()` returns candidates *and* the compositions it refused; both are
   invisible. `describePath()` - the renderer written for this - has no caller outside its unit test.
3. **`pingScion()` is reachable only from tests.** A source-routed packet that crosses three ASes with no IP
   address involved is the feature's whole point, and the only way to run it is `test/scion-wire.test.js:87`.
   The browser is worse off: it has the event renderers and no route that produces the events.
4. **The path query is string-exact while the selector canonicalises.** `scionPaths()` filters segments with
   `s.from === srcAs` and `s.to === dstAs` (`engine/simulator.js:3157-3158`), so measured,
   `scionPaths('01-FF00:0:0110','1-FF00:0:120')` returns **0 paths** where the canonical spelling returns 4 -
   while `selectPath()`'s `avoidAses` does canonicalise (`engine/scion.js:661`). A view that passes the typed
   string straight through would answer "no path" about a path that exists.
5. **`show ip protocols` denies SCION exists.** Its pointer (`engine/cli.js:1029`) names OSPF, BGP and the route
   table; on a box whose only routing protocol is SCION it sends the operator to three views that say nothing.

## Ordered steps

1. **S - `show scion`, and `show scion members`.** Roster from `computeScion().members` (already sorted by
   canonical id, `engine/simulator.js:2926`): one row per AS with the device that holds it, its ISD-AS, core or
   non-core, and its segment count. `show scion members <isd-as>` filters; bare `show scion` is the same table
   with a count line. Zero members prints the sentence, not a header: `% No device on this topology carries a
   "scion <isd-as>" line` (the `_showDns()` shape, `engine/cli.js:6743`). Touch: `SHOW_VIEW_WORDS` `:222-237`,
   a `what === 'scion'` branch beside `:8678`, `_help()` `:10074`, `docs/CLI.md:367`, new
   `test/scion-show.test.js`.
2. **S - `show scion segments [<isd-as>]`.** The beaconed table: type, from, to, hop count, latency, MTU, one
   row per segment, sorted the way `beaconing()` already sorts (`engine/scion.js:838-845`). An AS that holds no
   up-segment gets `no beacon reaches <isd-as>` under its rows - measured, the R9 island produces exactly that
   state (`test/scion-wire.test.js:67`). Same PR as step 1 is acceptable, but keep it a second branch so a
   reviewer can see the roster and the table are read-only.
3. **M - `show scion paths <src> <dst> [avoid <isd-as>] [hops|latency]`.** First caller of `describePath()`:
   print the selected path, then `describePath()` of it, then the refused compositions with their
   `error.code`/`message` (already carried, `engine/scion.js:570-577`). **Canonicalise both arguments** through
   `parseIsdAs()` then `formatIsdAs()` before calling `scionPaths()` - finding 4 is measured, and an
   un-canonicalised view answers "no path" about four real ones. `avoid` maps to `selectPath()`'s `avoidAses`
   (`engine/scion.js:661`), `hops|latency` to `preferLatency` (`:665`). A tail the view does not take goes to
   `showNoTail()` (`engine/cli.js:884`), not to a silent drop (#1403's rule).
4. **S - `ping scion <isd-as|device>` as a form of `ping`, not a new verb.** `ping` is one EXEC word already
   (`engine/cli.js:209`) and its family split (`ip|ipv6`, `:6195-6230`) is the seam: `scion` becomes the third
   family, a target canonicalised like step 3's, and the report is `pingScion()`'s path, hop list and
   delivered/drop reason in the same "Type escape sequence to abort." shape. Measured today it answers
   `% Unrecognized "1-ff00:0:120"`. **Do not** add a config-mode `scion ping`: the branch at `:2342` eats the
   next word as an ISD-AS and answers `% Invalid SCION ISD-AS "ping"`.
5. **M - the browser's Simulate dialog grows the third family (needs Jay's approval: new UI surface).**
   `/topologies/:id/ping` (`server/index.js:1214-1276`) takes `mode: 'scion'` and calls `pingScion()` instead of
   `ping()`; the dialog's family control mirrors the console's `ping ip|ipv6`; `web/app.js:2714-2718` already
   renders all four event types, so no renderer is new. Mirror `test/ping-surface.test.js`'s browser/engine
   agreement so the two spellings of the target rule cannot drift.
6. **S - docs.** `docs/CLI.md:367` gains the three show forms and the ping form; its `show`-forms table is typed
   by `test/docs-show-commands.test.js`, so a row without a handler is a red suite and a handler without a row
   is an untested promise. `docs/SIMULATION.md` §5.8 gains one Modelled row for the views and the `:632`
   citation moves to `:3198`; `engine/cli.js:1029`'s protocols pointer gains `show scion members`.

## Risks and test strategy

* **A view must not disturb the run.** `pingScion()` calls `reset()` and `computePoe()`
  (`engine/simulator.js:3200-3201`); the views must call `computeScion()` / `scionPaths()` only, and the test
  asserts `sim.step` and the flow table are unchanged across a `show scion paths`. A view that cleared the flow
  table would make every later `show ip nat translations` answer differently.
* **Determinism.** `members` is id-sorted (`engine/simulator.js:2926`) and `beaconing()` sorts its output
  (`engine/scion.js:838-845`), so two consecutive `show scion` at one instant must be byte-identical - the rule
  `docs/plans/flow-determinism.md` applies to verdicts. Assert it, because `computeScion()` rebuilds from
  `topo.links` order on every call.
* **Canonicalisation is a correctness test, not a nicety.** Step 3's suite types `01-FF00:0:0110`, the
  canonical id and a device *name*, and requires the same 4 candidates from all three.
* **An empty topology must say so.** `computeScion()` on a bare `Topology` returns five empty arrays
  (measured), which is exactly the shape that produces a header with no rows.
* **Help is pinned in both directions** (`test/help-completeness.test.js`): a dispatch branch without a
  `_help()` line fails. `test/docs-show-commands.test.js` types every row of `docs/CLI.md` at a router and at a
  switch, so a `show scion` on a switch must refuse in a sentence - a switch is not a SCION AS either.
* **No invented metric.** The paths view prints latency and hop count because `selectPath()` ranks by them
  (`engine/scion.js:686-699`); it prints no administrative distance, because SCION has none here.

## Deliberately left out

* **Any new protocol behaviour.** Trust roots, certificates, DRKey, beacon store persistence, revocation,
  peering policy - `docs/SIMULATION.md:633` lists all of them as absent, and none is needed to read the state
  the engine already computes.
* **A `scion` config sub-mode** (`scion policy avoid-as ...`). Today the policy is a per-call argument; making
  it stored state is a data-model change plus a new printer line, and every step above works without it.
* **`show scion endpoint`** over `parseEndpoint()`/`formatEndpoint()` (`engine/scion.js:284,369`). No device
  stores an underlay endpoint, so the view would print a parse of the operator's own argument - a parser demo,
  not an observation. Named here so the dead export is deliberate rather than forgotten.
* **`firstHop()`** (`engine/scion.js:633`) has no caller and no obvious reader; delete it in step 2's PR rather
  than inventing a command to keep it alive.
* **An IPv6 underlay for SCION.** Every hop is modelled as an AS, not an address pair
  (`docs/SIMULATION.md:632`, "Absent - important"); a view that printed addresses would promise a fidelity the
  forwarding path does not have.

## Closes

Nothing. The queue is empty - 0 open issues. The precedents this plan follows are all closed: #1759 (`ping
ip|ipv6` split), #1403 (a `show` tail answered as though it were the whole table), #1491 (a verb the console
accepts and the index does not mention), #1477/#1479 (documented `show` forms typed by a test).
