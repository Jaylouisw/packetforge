# Plan: a cable's note is validated, saved, restored — and printed by nothing

Status: forward plan, no code. Measured on `eb59e6e6`, 2026-12-08, through `runCommands`/`CliSession` on a
`generic-switch`/`generic-pc` line lab (four devices, three cables, `lengthM: 40` on the middle one). Closes **no**
open issue: the queue holds one (#2052), and `749ab176` fixed it without the auto-close firing. Steps 1-4 finish
surfaces that already exist; step 5 is a guard; step 6 is the only new drawn surface and is **needs Jay's approval**.

Distinct from `docs/plans/link-media-in-console.md`, which prints the medium and the length in `links` and
`show interfaces`. This plan is the *writer* side and the third view (`link state`) — and the one field no view
prints at all. If both land, `link state` must take its field list and its formatter from that plan's helper rather
than growing a second copy of the same table.

## What exists today

| fact | evidence |
|---|---|
| a cable carries a `label`, narrowed by one rule | `labelProblem()` `engine/link.ts:109`, `normaliseLabel()` `:122`, `this.label` `:186` |
| it is written to the document only when set | `if (this.label) out.label = this.label` `engine/link.ts:235` |
| two doors write it, and refuse a non-string with a code | `setLinkLabel()` `engine/topology.js:728`; `PATCH /topologies/:id/links/:linkId` `server/index.js:1023-1050`, `E_BAD_LABEL` |
| the loader restores it, or explains the cable | `label: l.label` `engine/topology.js:910`; `E_LINK_BAD_LABEL` `docs/ARCHITECTURE.md:329` |
| a test pins that it survives a save | `test/link-roundtrip.test.js:158-179` |
| **nothing reads it** | `.label` appears in `engine/cli.js` exactly twice (`:8847`, `:10830`), both `dev.label`; `link.label` and `l.label` appear nowhere in `web/app.js` or `web/canvas.js`; `renderLinkInspector()` (`web/app.js:2370-2466`) shows Type, Media, Rate, Duplex, Length, LAG, State, catalogue parts, endpoints — no Note |
| the console can pull a cable and cannot measure one | `_link()` `engine/cli.js:7162`; `link length l5 400` answers `% Invalid input: link length l5 400 - expected up, down or state` |
| the browser can | length field + **Set** `web/app.js:2397-2410`, `PATCH` `:2452`; engine `setLinkLength()` `engine/topology.js:694` re-runs `validateLink()` |
| `link state` prints four of the cable's facts | measured: `Link l5  SW1:Fa0/1 <-> SW2:Fa0/1` / `  state: up, changed at 0 ms` — `engine/cli.js:7171-7189` |
| a cable keeps thirteen fields | `engine/link.ts:136-196` (`type`, `mediaId`, `speedMbps`, `duplex`, `lengthM`, `lagId`, `patchCord`, `label`, `state`, `stateSinceMs`, plus id and two ends) |
| the word after `at <ms>` is eaten | measured: `link up l5 at 5 flurbish` → `Link l5 is already up.` — `args.indexOf('at')` `engine/cli.js:7198` finds the first `at` and nothing looks past the value |
| the tail sweep has no `link` row | `TAIL` `test/no-command-swallows-a-word.test.js:203-248`, 28 rows, none of them `link` |

Measured block, verbatim:

```
PC-d3#link state l5
Link l5  SW1:Fa0/1 <-> SW2:Fa0/1
  state: up, changed at 0 ms
```

The cable is 40 m of `1000base-t` carrying a ping whose round trip the engine itemises as 0.205 ms
(`replies[0].delay.propagationS` 4.0e-7 s, `serialisationS` 4.9e-6 s), and the console prints none of it.

## What is missing, ranked

1. **The label is a note you can write and cannot read.** #1513's promise was that a cable annotation is "a note such
   as `via 0-LR-FP1 keystone 2` ... part of the lab rather than part of the session". It is part of the lab now — and
   it is still invisible: the canvas draws the cable, the inspector lists its facts, `links` and `link state` print
   its ends, and the three strings the field was built for (`DOWN — host decommissioned`) reach no screen. A field
   with a writer, a validator, a serializer, a loader and a round-trip test, whose only reader is the test that saves
   it, is the failure this repo names elsewhere: the value is kept nowhere a person can see.
2. **The console cannot re-measure a cable, though the browser can.** The engine has re-measured a lead since #31
   (`setLinkLength()`), the API exposes it, and the browser inspector's **Set** button drives it — but the console
   that can pull a cable cannot lengthen one, and answers with the generic `expected up, down or state` sentence,
   which names no slot a second word could fill. A worker with only a console cannot reproduce the 40 km ping
   `docs/plans/example-labs.md:103` wants.
3. **`link state` is the one object view in the console with no physical block.** A port has `show interfaces`
   (`engine/cli.js:10224-10290`), a box has `show version`, a cable has two lines. Medium, length, negotiated rate,
   duplex, LAG, patch cord and label are all held and none is printed — so the answer to "why is this ping 0.2 ms"
   is not in the command named after the cable.
4. **`link <up|down> <id> at <ms>` swallows whatever follows.** `link up l5 at 5 flurbish` cuts nothing, refuses
   nothing and says `Link l5 is already up.` `docs/CLI.md:5260` promises "a word the console does not know is never
   swallowed"; the sweep that enforces it (`test/no-command-swallows-a-word.test.js`) has no `link` row.

## Steps

**1. `link state <id>` prints the cable (S).** Six lines under the existing two, in the order a technician reads
them: `medium: 1000base-t (copper)`, `length: 40 m` or `length: not recorded`, `rate: 1000 Mbps`, `duplex: full`,
`cord: SMSCSX` only when `patchCord` is set, `note: <label>` only when a label is set. Appending after `state:` is
what keeps `test/link-state.test.js:334`, `test/clock.test.js:110`, `test/link-instant.test.js:102` and `:118` green
— all four match substrings, none compares the block. `not recorded` is the engine's own rule
(`lengthKnown:false`, `engine/latency.js:126-130`): an unstated length is unknown, never zero metres.

**2. `link length <id> <metres|none>` (S).** The same door as the browser's **Set**: `none` clears to `null`,
anything else goes to `setLinkLength()`, so a zero, a negative and a non-number are refused with `E_BAD_LENGTH`'s own
sentence, and a run longer than the medium's reach still answers with `W_DISTANCE`'s warning rather than a refusal. A
bare `link length <id>` is `% Incomplete command: link length <linkId> <metres|none>` — the shape the sibling `link`
words took in #2053.

**3. `link label <id> <text...|none>` (S).** The label is the rest of the line, unsplit: a note with spaces is the
whole reason the field exists. `none`, and an empty tail, clear it. Refusals are `setLinkLabel()`'s own
(`E_BAD_LABEL`, `E_NO_LINK`). With step 1 landed this is the pair that turns the field from write-only into readable.

**4. `at` must be the last clause (S).** In `_link()` (`engine/cli.js:7198`), read the instant, then refuse any token
after it: `% Invalid input: link up l5 at 5 flurbish - the instant is the last word`, naming the word, and add the
row to `TAIL` (`test/no-command-swallows-a-word.test.js:203-248`). The existing sentences stay: `% Incomplete
command: link down <linkId> at <ms>` and `% Invalid time: -5`.

**5. One table of a cable's fields, asserted twice (M).** A new `test/cable-facts.test.js` holds the field list and
checks each once in two places: the parsed `link state` block, and the inspector's HTML rendered through the `vm`
stub DOM the UI tests already use (`test/inspector-labels.test.js`, `test/fabric-agreement.test.js`). A field added
to one and not the other fails — the drift steps 1 and 3 would otherwise open between the console and the panel that
already exists.

**6. The note on the canvas, and a Note field in the inspector (M) — needs Jay's approval.** Drawing a cable's text
beside the cable is new surface: a caption competes with the device and port labels the canvas already places
(`web/canvas.js:371-499`). The smaller half — a `Note` row with an input that PATCHes `label` the way the length
field already PATCHes `lengthM` (`web/app.js:2397-2462`) — invents no drawing and could land on its own as an S.

## Risks and tests

- **A label has no length ceiling.** `labelProblem()` (`engine/link.ts:109-119`) accepts any string, so a
  400-character note would wreck a fixed-width block. Print it in full for now — it is the operator's own text — and
  treat a cap as a separate decision: a ceiling belongs in `labelProblem()` with `E_BAD_LABEL`, not in a renderer.
- **No byte-exact sweep is at risk.** `grep -c "link state"` over `test/report-sweep.test.js` and
  `test/replay-identical.test.js` is 0 in both, so new lines below `state:` move nothing in the sweeps.
- **`none` is not `0`.** `isKnownLength(0)` is true (`engine/latency.js:126-130`): a zero-metre lead would be a
  *known* zero, a different claim from "not recorded". `none` must clear to `null`, and `link length l5 0` must keep
  answering `E_BAD_LENGTH`.
- **A label that starts with `none`.** Only a tail that is exactly `none` clears; `link label l1 none of the above`
  is a note, and the word resolver must not read the abbreviation `no` into it.
- New tests: `test/link-length-console.test.js`, `test/cable-facts.test.js`, one `TAIL` row, and two bare-form
  assertions beside `test/empty-value-slot-is-incomplete.test.js:176-190`.

## Left out deliberately

- **`links` gaining Medium and Length columns.** `docs/plans/link-media-in-console.md` owns that table; two workers
  in `_links()` would collide.
- **Printing the ping's itemisation.** `replies[0].delay` carries propagation, serialisation and store-and-forward
  (`engine/simulator.js:951`), and `formatDelayS()` (`engine/latency.js:322`) is used only by tests — but a command
  that explains a round trip is new surface, not a missing reader.
- **A `no link label` form.** `link label <id> none` is the clearing spelling; a second grammar for it is not worth
  a step.
- **The canvas caption in step 6** is the only part of this plan that needs a product decision, and the only part
  that can be dropped without leaving a field unread.
