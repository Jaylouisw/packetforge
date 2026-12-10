# Plan: the console says a board drew nothing, the panel says 25.5 W, and no API client can see either

Status: forward plan, no code. Measured on `54af038a`, 2026-12-09, on one `C2960X-48FPS-L` (`sw1`,
`Gi1/0/2`, 740 W budget) and one `Catalyst 9162I` (25.5 W in), through `Topology`/`Simulator`/`CliSession` and
through `web/app.js` loaded in a `vm` the way `test/poe-agreement.test.js` loads it. Closes **no** open issue -
the queue holds #2119 (branch-deletion hygiene, ready-for-human) and #2185, which is the cable-down allocation
fix already in flight from `rev/1209-1813`; **this plan touches the same panel function and should land after
that fix, not instead of it** (its step 2 deletes the walk #2185 had to patch). No step changes a lab's verdict:
step 1 publishes a result that already exists, steps 2-3 delete two other copies of it, and only the panel's
"nothing has run" answer changes - from an invented number to the console's own word.

## What exists today

| fact | evidence |
|---|---|
| the state payload publishes every modelled table except PoE | `fullState()` `server/index.js:377-425`: `runtime[d]` carries `mac`, `arpRows`, `lldp`, `routes`, `stp`, `counters`, `dhcpLeases`, and the document carries `flows` and `verdicts` - each added with the comment "the same rows the console prints, from the same place" (#1327, #1329, #1429, #1441) |
| and PoE is nowhere in it | measured: `grep -c poe server/index.js` is **0**; the same over `server/*.js` is 0 |
| so the panel re-implements the allocation | `poeSummary()` `web/app.js:2082-2140`, called once per device at `:1700`; it walks ports in order, mirrors the milliwatt accounting, and re-derives the port ceiling at `:2116-2118` (`poeOutDeclared === true && w < 60`) from `poePortCeiling()` `engine/simulator.js:84` |
| the console already reads the engine's answer | `_showPowerInline()` `engine/cli.js:8714` reads `sim.poe` and nothing else - "no second copy of the allocation rule" (`:8708-8713`) |
| the panel measures a run that never happened | measured: with **no `Simulator` ever constructed**, `pf.poeSummary(stateDevice)` returns `{budget: 740, used: 25.5, denied: 0, ports: ['Gi1/0/2 on']}`; the same board's console answers `Not measured (no simulation run): nothing has computed the power budget yet` |
| the guard exists because the mirror drifted once | `test/poe-agreement.test.js:1-18` - "#1293 ... the panel inventing 12.95 W nobody was drawing"; it fabricates its input from `t.serialize()` (`:104`) because no payload carries PoE |
| and the mirror is patched by hand at every fix | #2179 (a shut port keeps its watts) changed `engine/simulator.js` only, because the panel had already grown its own `i.enabled` filter; the in-flight #2185 fix touches `web/app.js` for 6 lines beside 9 in `engine/cli.js` |
| a fourth arithmetic copy exists and is dead | `Device.poeDraw()` `engine/device.js:1094-1101` sums port **ceilings** and returns them under the comment "Total PoE draw currently sourced by this device"; measured: no caller in `engine/`, `server/`, `web/`, `scripts/` or `test/` |

## What is missing, ranked

1. **The panel answers a question nothing asked.** Two surfaces disagree about the same board before a packet
   moves: `Not measured` in the console, `Used: 25.5(w)` in the panel. The project already treats that as a rule
   (`engine/cli.js:8740-8745`, "Not measured and measured zero are different answers").
2. **One rule, two homes, and the drift is paid per fix.** Three of the last four PoE changes had to consider the
   panel separately (#1293's guard, the #2179 filter, #2185's six lines), and nothing fails when the second copy
   is forgotten - which is what #1293 was.
3. **No API client can read PoE at all**, so the mismatch is a payload gap rather than a panel bug: neither the
   panel nor a wiki build nor a script has an honest input.
4. **`poeDraw()` is dead and wrong**: it bills every PSE port's ceiling whether or not anything is plugged in, and
   its name says "draw". Nothing calls it, so nothing has caught it yet.

## Ordered steps

| # | step | size | where |
|---|---|---|---|
| 1 | **Publish the engine's own table.** In `fullState()`, call `sim.computePoe()` once on the simulator it already builds per read (`:380-382`) and put `poe` in `runtime[d]`: the engine's entry verbatim (`budget`, `used`, `ports[]` with `iface`/`pd`/`draw`/`powered`/`reason`/`requested`). A PSE with no modelled budget publishes `null` - the console's "budget not modelled" branch (`engine/cli.js:8753-8758`) is the same fact - and a device with no PSE ports publishes nothing. | S | `server/index.js:377-425` |
| 2 | **The panel becomes a renderer.** `poeSummary(d)` reads `runtime[d].poe` from the state it was handed and returns the shape `deviceHtml()` already consumes (`budget`, `used`, `denied`, `ports[]`), deleting the walk at `:2099-2133` and the ceiling copy at `:2118`. An absent entry makes the panel say `not measured`, the console's word, never `0 W`. | M | `web/app.js:1700-1710`, `:2082-2140` |
| 3 | **Delete `poeDraw()`**, or point it at `sim.poe` if the inspector truly wants a scalar. Deleting is the honest choice while it has no caller. | S | `engine/device.js:1094-1101` |
| 4 | **Retire the second implementation in the guard.** `both()` in `test/poe-agreement.test.js` stops fabricating an input: it renders the payload entry and compares it with the vendor expectations already pinned in `test/show-power-inline.test.js`, over the same case list (budget exhaustion, shut PSE port, non-PD peer, unplugged port, budget sweep, and #2185's cable-down case). One new case: a document with no `runtime` renders `not measured`. | S | `test/poe-agreement.test.js:100-126` |
| 5 | **Document the payload.** One paragraph beside the other runtime keys: what `runtime[d].poe` holds, that it is a run result and is not saved (`serialize()` does not write it), and that `null` means "no budget modelled". | S | `docs/ARCHITECTURE.md:259-290`, `docs/SIMULATION.md` PoE row |

## Risks

* **Payload weight and cost.** One entry per PSE device, 48 ports at the top end; the state read already builds a
  simulator and three row sets per device, so this is the cheapest of them - but step 1 must call `computePoe()`
  once per read, not once per device.
* **A run result in a saved document.** `runtime` is not part of `serialize()`, so a board loaded from a file has
  none: the panel will say `not measured` where it used to invent a number. That is the intended change and it
  needs a CHANGELOG line, because a loaded lab's panel will look emptier.
* **`simForFlows()` (`server/index.js:327-329`) does not compute PoE today**, and a state read can happen on a
  board nothing has run on. Step 1 must call `computePoe()` explicitly rather than depend on a run.
* **The in-flight #2185 fix** patches `poeSummary`; landing this plan first means a conflict in the same twenty
  lines, so sequence after it.

## Test strategy

`test/poe-agreement.test.js` keeps its case list and loses its second implementation; every case then proves the
rendering, and the numbers stay pinned where they already are (`test/show-power-inline.test.js`, one capture per
state). A new case that `poeSummary` answers `not measured` for a document with no `runtime` pins the one
behaviour change. Local gate: `node test/poe-agreement.test.js && node test/show-power-inline.test.js && node
test/ui-render.test.js`; the server suite covers the payload shape.

## Deliberately left out

`power inline auto|never|static [max]` config (a new command, needs Jay's approval); the `Class`/`Max` columns
`show power inline` stops short of (`test/show-power-inline.test.js:92-99` states that seam); `%ILPOWER-*` syslog
lines at a cable pull (`docs/plans/show-logging.md` owns the event log); any change to the allocation rule itself
(`docs/plans/poe-port-ceilings.md`); and the wiki's device pages, which have their own build.
