# Plan: `show interfaces status` is refused, and every cell of it is already computed

Status: forward plan, no code. Measured on `986ffaa2`, 2026-12-07, a `CX 6000 24G 4SFP` (28 physical
ports: 24 `rj45`, 4 `sfp`) and an `ISR 4331`, driven through `CliSession`. Closes **no** open issue -
the tracker held zero on 2026-12-07. The view does not exist here, so step 1 **needs Jay's approval**;
the research note already asks for it and says nothing has been planned: "`show interfaces status` is
refused here and stays refused until somebody builds it, and no plan for it exists yet"
(`research/port-status-vocabulary-notconnect-disabled.md:9`). Boundaries:
`docs/plans/show-ip-interface-block.md` owns the `brief` table, `docs/plans/interfaces-trunk-view.md`
the trunk view; this owns the one-row-per-port table, and the three must list the same ports or one of
them is lying.

## What exists today

| fact | evidence |
|---|---|
| the view is refused by name, with advice | `INTERFACES_VIEW_KEYWORDS.status` `engine/cli.js:923`, table `:920`, looked up at `:9098`, refused at `:9100` |
| the port-first spelling is refused by a second path | `viewAfterPort()` `:945`, which answers `show interfaces Fa0/1 status` as "a view of Fa0/1, not a port name" (`#1834`) |
| three tests pin the refusal as the contract | `test/iface-type-prefix.test.js:120`, `test/port-channel-name-refusal.test.js:104`, `test/show-view-phrase.test.js:69` |
| the four status words come from a state machine that already exists | `ifaceStatus()` `engine/device.js:490`, returning `reason` `shut down`, `no cable`, `link down`, `peer shut down`, `peer missing`, `inactive`, `parent … shut down` |
| one of the words is already painted in the UI | `web/faceplate.js:499` returns `state: 'notconnect'` for an empty socket |
| `Duplex` is decided in one function | `_reportedDuplex()` `engine/cli.js:7246`: `up` -> the configured duplex, otherwise `duplexMode` (`auto`) |
| `Speed` is decided in one function | `_linkRateLine()` `:7209`: rated `iface.speed`, forced `iface.speedMbps`, and `link.negotiationFailed` |
| `Vlan` is stored per port, voice and native included | `i.vlan` + `require('./vlan').switchportSentence()` `:7198`; `nativeVlan`/`voiceVlan` are normalised there |
| `Type` is the cage, and "nothing fitted" is representable | `i.hardware.cage` (`rj45`/`sfp`), `i.hardware.media` = what the cage may hold, `mediaDeclared` = the spec named the fitted modules (`#1514`) `engine/device.js:1701` |
| `Name` is the description, and it is stored | `this.description = ''` `engine/device.js:74` |
| the vocabulary and the mapping are already researched | the four-word capture table and "The rules a future `show interfaces status` should print" `research/port-status-vocabulary-notconnect-disabled.md:185` |
| the docs row this view has to join | `docs/CLI.md:40` (the `show interfaces` row of the views table) |

Measured, this box:

```
sw1(config)#interface 1/1/2
sw1(config-if)#description unused
sw1(config-if)#shutdown
sw1(config-if)#interface 1/1/3
sw1(config-if)#description uplink to core
sw1#show interfaces status
% `status` is a view, not a port: this console has no `show interfaces status`. `show interfaces` prints
  every port's status and protocol, one block each.
sw1#show interfaces description
% `description` is a view, not a port: this console has no `show interfaces description`. …
```

The four ports behind it: `1/1/1` `{up, up}`; `1/1/2` `{administratively down, shut down}`; `1/1/3`
`{down, no cable}`, description `uplink to core`; `1/1/25` (an `sfp` cage, nothing fitted) `{down, no
cable}`. Every cell of the refused table is one of those facts.

## What is missing, ranked

1. **The table itself.** Nine facts are computed and no view prints them as a row. The only thing
   pointing at the answer is the refusal, which sends the reader to a block that is deliberately not
   IOS-shaped (`1/1/3 (ethernet, 1G), MAC …`), so the advice is the wrong turn.
2. **`Duplex` and `Speed` cannot reuse `_reportedDuplex()` as it stands.** A box prints `a-full a-1000`
   for a port that auto-negotiated, `auto auto` for one with no link, and `full 1000` for a forced port
   (`research/port-status-vocabulary-notconnect-disabled.md:97-100`). `_reportedDuplex()` drops the `a-`
   because `show interfaces` writes `duplex: full`; the status view has to keep it.
3. **`Type` has three values and one source.** `Not Present` (empty cage) is computable today;
   `unsupported` (non-Cisco optic) cannot occur - the catalogue holds no vendor-mismatched optic - so
   it must be a stated gap, not an invented cell.
4. **`inactive` has no word.** `ifaceStatus()` returns `reason: 'inactive'` for a port whose access
   VLAN was deleted, and the research note has no capture for that row (`:201`). Printing `notconnect`
   would send the operator to check a cable that is fine.
5. **`show interfaces description` is refused by the same table entry**, and it is the second view an
   operator types (`Port Status Protocol Description`). Same fields, one more table.

## Ordered steps

1. **S - the view. Needs Jay's approval.** Dispatch `status` in the `interfaces` branch *before* the
   port lookup (`:9081`), so the table prints `Port Name Status Vlan Duplex Speed Type` for physical
   ports only (`parent === null`, `!isConsoleLine`, the filters that branch already applies). `Status`
   is the research note's mapping: `up` -> `connected`, `shut down` -> `disabled`, every cable reason ->
   `notconnect`. `Name` is `description`; `Vlan` is `switchportSentence`'s own numbers (the access VLAN,
   the comma form when a voice VLAN is in force, a trunk's native VLAN). `Duplex`/`Speed` print
   `auto auto` for now, and steps 2-3 fill them in. New `test/show-interfaces-status.test.js` with the
   four rows above.
2. **S - the two negotiated cells.** A sibling of `_reportedDuplex()` that keeps the `a-` prefix when
   the port is up and `duplexMode === 'auto'`, and prints `auto` when it is not; `Speed` prints
   `a-<Mbps>` from the link's negotiated rate, the forced rate bare, and `auto`. One table, one test per
   cell.
3. **S - the `Type` cell.** `Not Present` when the cage is `sfp`/`qsfp` and no module is fitted
   (`mediaDeclared` false), else the media name a box would print (media.js `mediaById()`), else
   `unsupported` named in a comment as unreachable here, so nobody "fixes" it by inventing an optic.
4. **S - the refusal becomes advice, in one PR.** `status` stays in `INTERFACES_VIEW_KEYWORDS` and its
   sentence changes to "the status table takes no port name: `show interfaces status`". Deleting the
   entry would send `show interfaces Fa0/1 status` back to `% No interface Fa0/1 status` - the typo
   sentence `#1449` and `#1834` removed. The three tests move from "refused" to "answered" -
   `test/show-view-phrase.test.js:69`'s `show interfaces status detail` becomes a surplus-word refusal
   instead of a view refusal. `docs/CLI.md:40` gains the row and the interface-mode section gains the
   `connected`/`notconnect`/`disabled` vocabulary.
5. **S - `show interfaces description`.** `Port Status Protocol Description` from the same walk, once
   the cells exist. Its own PR, because it is a second table's layout.

## Risks and test strategy

- **The refusal is load-bearing in three tests** (`:120`, `:104`, `:69`). They assert a string, not a
  behaviour, so step 4 changes them deliberately - if any of the three still passes untouched, the view
  was dispatched somewhere the port lookup already swallowed.
- **`viewAfterPort()` is the second door** (`:945`). A table reachable as `show interfaces status` and
  refused as `show interfaces <port> status` is the exact defect `#1834` closed; both spellings move in
  step 4.
- **`inactive` must be decided before step 1 lands.** Either a capture settles the cell (`:201`) or the
  table prints `disabled` for it - defensible, nothing forwards - and the choice is written down, not
  guessed.
- **Combo cages print twice here and once on the box.** An `ISR 4331` exposes `Gi0/0/0` and
  `Gi0/0/0-sfp` as two interfaces sharing one cage (`comboWith`/`comboRole`, `engine/device.js:82-88`),
  and this bullet used to claim a real box exposes the pair the same way. It does not: a live
  `C1000-8P-E-2G-L` prints **ten** rows in `show ip interface brief` and **ten** rows in
  `show interface status` for its ten positions, with no `-sfp` name at all, and Cisco's 4000-series
  guide prints one row per `Gi0/0/x` and no `-sfp` name either
  (`research/combo-port-cli-name.md`, "What changed since: the capture arrived"). So a table that
  walks the interface map prints twelve rows where the box prints ten, and step 1's port list has to
  yield **positions**, not keys, or the new view inherits the defect. That same capture also settles
  step 3's empty-cage cell - `Gi1/0/9 ... notconnect 12 auto auto Not Present` - and shows a shut
  port reading `disabled`, a cabled one `connected`, and a trunk's `Vlan` cell reading `trunk`.
- **Subinterfaces are not in this table** but they are in `show interfaces` and in `show ip interface
  brief`. Three views disagreeing about which ports exist is worse than the view being absent, so step
  1 asserts its port list against the brief's.
- **Width.** The vendor header is `Port Name Status Vlan Duplex Speed Type`, with `Name` the only
  elastic column; a 40-character description must not push `Type` off the line. Reuse `pad()`, and pin
  one row byte for byte.
- **Test strategy:** the new suite plus the three edited assertions, `npm test` and `npm run syntax`,
  then a paste-back check that `show interfaces status` and `show interfaces <port>` still agree about a
  shut port and an unplugged one.

## Intentionally out of scope

`show interfaces status err-disabled` and its cause list (no feature in this engine can produce a
`psecure-violation`; the header alone would be a table of zeros), `show interfaces status module`, the
`show interfaces` block rewrite into an IOS-shaped block with the `(notconnect)` parenthetical - the
research note's other half, and a bigger PR than this one - `show interfaces status | include`, CDP or
LLDP in the `Name` column, and changing `show ip interface brief`'s `down` to `notconnect` (the note's
conclusion is that the brief is already right).
