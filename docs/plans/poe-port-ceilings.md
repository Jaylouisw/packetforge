# Plan: a PoE budget is spent twice — once in ceilings, once in draws — and never per port

Status: forward plan, no code. Measured on `9d6b3bff`, 2026-12-07 at 21:37Z. Closes **no** open issue —
the tracker holds **0**. Scope: `engine/media.js:1097`/`:1122-1123`, `engine/simulator.js:3014-3046`,
`engine/validation.js:399-430`/`:832-840`, `web/app.js:2092-2124`, `docs/DEVICE_SCHEMA.md:212-213`,
two Ruckus spec files, one new script, two new suites, `package.json:11` (gate last). Steps 2 and 3
**change what a lab reports**, and each is called out.

## What exists today

**Every PSE port declares a ceiling; the allocation never reads one.** 4,104 ports source power across 307
spec files: **2,574 spell a number** in `poeOut` (1,672 at 30 W, 264 at 34.2, 136 at 90, 96 at 25.5, 87 at
60, 40 at 64, 23 at 15.4 …), 1,530 spell `true`, and 202 spell `0`. 3,188 of them carry a class, on 237
files. `computePoe()` filters that field only for truthiness
(`simulator.js:3022`) and then compares the **device** budget (`:3014`) with the **PD's** draw
(`:3036-3038`); the port's own ceiling appears nowhere in the loop. `isPoePse()` even infers an 802.3af
ceiling — `port.poeOut = 15.4` (`media.js:1123`) — that allocation also ignores.

**Four readers of one budget, and they disagree.**

| reader | quantity it spends | verdict |
|---|---|---|
| `validation.js:399-430`, raised at `:832` | sum of **port ceilings** on cabled ports (`total += hw.poeOut`) | `E_POE_BUDGET`, blocks `connect()` |
| `simulator.js:3014-3046` | sum of **PD draws** | denial + `poe-deny` event |
| `web/app.js:2092-2124` | a third copy of the draw loop, without the reason sentence | panel table |
| `Device.poeDraw()` (`device.js:1090-1098`) | sum of ceilings, labelled "total draw" | **no caller** |

Measured on a Netgear GS110TP (8 × 15.4 W ceilings, 46 W budget) with real catalogue parts:

```
3 x Axis A1001 (12.95 W each) on port1-3
  -> connect() throws E_POE_BUDGET: "GS110TP ... 3 powered ports draw 46.2 W of a 46 W budget
     (port1, port2, port3)."   -- loads are 38.85 W, and computePoe() would power all three

1 x Aruba AP-515 (25.5 W) on port1
  -> powered: true, and `show power inline` prints
       port1     auto   on         25.5    PD1        -- a 15.4 W af port delivering 25.5 W
```

One wiring is impossible at cabling time and fine in the simulator; another is fine at both and cannot
exist on hardware. Both come from the same missing row: no per-port ceiling in the one place power is
decided.

**The class is written on 3,188 ports and read by none.** `poeOutClass`: `PoE+` 2,397, `PoE++` 307,
`PoE+++` 269, `passive` 125, `PoE` 90 — plus **34 ports on two Ruckus files** spelling
`"PoE+ (802.3at)"`, which the documented vocabulary does not contain. `grep -rn poeOutClass engine/ web/
server/` returns nothing, and `docs/DEVICE_SCHEMA.md:213` says so in as many words. Row `:212` documents
`poeOut` as "`true` when this port sources power", which 2,574 ports contradict.

**Exposure.** Of 361 declared PD draws, **97 exceed 15.4 W** (96 files) and **27 exceed 25.5 W**. Against
124 af ports, 2,397 at, 307 bt3, 269 bt4 and 125 passive, the ceiling decides whether those devices can
run at all.

## What is missing or weak, ranked

1. **No one ceiling per port.** The class and the numeric `poeOut` are facts in the catalogue; nothing
   resolves them into the number allocation needs.
2. **The cabling check charges ceilings against a whole-box budget** — a false refusal, measured above.
3. **Allocation has no per-port limit** — a false admission, measured above.
4. **The class vocabulary is unvalidated** (34 ports outside it) and the schema contradicts the data.
5. **Two copies of the allocator** (engine, panel), with the denial sentence in only one.

## Ordered steps

| # | step | size | changes answers |
|---|---|---|---|
| 1 | **One ceiling per port.** `media.js`: derive `poeCeilingW` — numeric `poeOut` wins, else the class allotment (PoE 15.4, PoE+ 30, PoE++ 60, PoE+++ 90; `passive` has none) — and `poeStandard`; export `POE_CLASS_WATTS`. Normalise the 34 Ruckus `"PoE+ (802.3at)"` ports. Document both at `DEVICE_SCHEMA.md:212-213`, including that a numeric `poeOut` is a ceiling and `0` means "declared, sources nothing". No verdict moves. New `test/poe-class-vocabulary.test.js`. | S | no |
| 2 | **The cabling check charges the load.** `validation.js:399-430`: sum `poeIn` when a peer is cabled, the ceiling only for a bare port. Keep a `W_POE_PORTS_EXCEED` warning when the ceilings alone exceed the budget, so over-subscription stays visible instead of vanishing. Removes the measured 3-camera refusal. | S | **yes** |
| 3 | **Enforce the ceiling in `computePoe()`.** Before the budget test, refuse `draw > poeCeilingW` with its own reason — `port ceiling: 25.5 W requested, 15.4 W available (PoE)` — and emit the same `poe-deny` event, so `show power inline` and the timeline say one thing. GS110TP + AP-515 flips to refused; the PR body quotes the affected pairs. | M | **yes** |
| 4 | **One allocator.** `web/app.js:2092-2124` stops re-deriving and reads the engine's result (or one exported function both call). `test/poe-agreement.test.js` gains a ceiling-denied case so port, power and reason agree. | S | no |
| 5 | **Census, then gate.** `scripts/audit-poe-class.js`: a ceiling above its class allotment, an out-of-vocabulary class, a PSE port with no ceiling, PD draws above 15.4/25.5. Exported and `require.main`-guarded. `--strict` into `package.json:11` once step 1 leaves zero vocabulary offenders. | S | no |

## Risks

- **Step 2 removes a refusal**, so boards that would not load now do. A box can still be over-subscribed
  on hardware when every port sits at its ceiling; step 2's warning is what keeps that fact visible.
- **Step 3 darkens devices.** Any lab cabling a 25.5 W AP to an af port loses connectivity; the PR must
  quote the pairs, as the Ruckus and Meraki corrections did.
- **One field, three meanings.** `poeOut` holds `true`, a watt ceiling and `0` (202 ports). Step 1 decides
  the reading; a silent choice here is how a ceiling becomes an on/off flag again.
- **`passive` is not a wattage.** 125 ports source a fixed 24/48 V with no negotiation; step 1 must not
  invent a 15.4 W ceiling for them, and step 3 must not apply 802.3 arithmetic to them.

## Test strategy

New `test/poe-class-vocabulary.test.js` (step 1: every catalogue class in the documented set, every PSE
port resolves to a ceiling, the cohort counts) and `test/poe-ceiling.test.js` (step 3: GS110TP × AP-515
refused with the new reason; GS110TP × 3 × A1001 loaded and powered end to end; a PoE+ port taking the
same 25.5 W AP). Regression: `test/poe.test.js`, `test/poe-inference.test.js`,
`test/poe-agreement.test.js`, `test/show-power-inline.test.js`, `test/validation.test.js`,
`test/hardware-invariants.test.js`, then `npm test`. Every PR body quotes
`node scripts/audit-poe-class.js` and the before/after of any lab it changes.

## Issues this would close

None — the tracker is empty. `docs/plans/poe-budget-variants.md` (the budget as a scalar) and
`docs/plans/poe-pd-inference.md` (which socket is an inlet) are the neighbouring plans; neither proposes
a per-port ceiling, and this one does not touch their fields.

## Deliberately left out

**A PD-side standard.** A passive 24 V port feeding an 802.3af camera is powered today and cannot be on
hardware, but no PD row says "802.3af" — `poeIn` is watts only, on 361 declared draws (and `false` on
948 cold sockets). Inventing `poeInClass` is a catalogue-wide data campaign and **needs Jay's approval**, so it is not a step here. Also out of scope: LLDP
802.3at class exchange and `power inline auto` (left out by `poe-budget-variants.md` too); per-port
configuration such as `power inline limit` (new product surface); converting the 1,530 `poeOut: true`
ports to numbers (data, and their class already answers the ceiling); the budget-as-scalar and its
variants, owned by `poe-budget-variants.md`.
