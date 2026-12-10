# Plan: the VLAN list the console names, refuses, and already knows how to parse

Status: forward plan, no code. Measured on `07923add`, 2026-12-10, driven through `runCommands` on an
`EKI-7708G-4FI` (a port-bearing switch, so the VLAN doors are live). Closes **no** open issue. Steps 1, 2 and 4
build the vendor's grammar over state that already exists and already behaves per id; step 3 is a refusal this
console has to invent, so it is **needs Jay's approval** on its sentence, and step 4's summary shape is a decision
the same way.

`research/vlan-list-argument.md` settled the grammar and left the capability: a `vlan` argument on a Catalyst is
*"a single VLAN ID, a series of VLAN IDs separated by commas, or a range of VLAN IDs separated by hyphens"*
(Catalyst 9300 17.16 and 9600 17.7, *VLAN Commands*, the `vlan-id` description), and a `no vlan 2-1024` transcript
shows the box acting on each id and printing one `%Default VLAN n may not be deleted.` per protected id
(Oracle SDS installation guide, quoted in `research/default-vlan-refusal-wording.md`). #2269 then made today's
refusal honest instead of false. What is still missing is the acting.

## What exists today

| fact | evidence |
|---|---|
| the two global doors refuse a list in one sentence, before the per-id check | `_vlanListRefusal()` `engine/cli.js:1844-1849`; called `:2185` (`vlan`), `:2386` (`no vlan`) |
| the refusal fires on `/^[0-9]+([-,][0-9]+)+$/` and ignores the rest of the line | `vlan 10-12 extra` measured: same sentence, no mention of `extra` |
| the whole per-id body is inline in the `vlan` branch - id checks, `name` keyword, default VLAN, help key, one-word rule, 32-char limit, held-rename, receipt | `:2145-2241`; `_vlanIdRefusal()` `:1813`; the reserved sentence is `engine/vlan.js:240`, printed by `_vlanRefusal()` `:1890` |
| the `no vlan` body is inline too, with four per-id verdicts and three carriers | `:2346-2472`: `%Default VLAN 1/1002-1005 may not be deleted.`, `does not exist`, staged-reference refusal, trunk/access receipts |
| a list parser already exists, already enforces lesser-first and 1-4094, already expands `10-12,20` | `parseVlanList()` `engine/vlan.js:133`; measured: `20-10` -> "runs backwards: give the lower id first (10-20)", `4090-4095` -> "outside 1-4094" |
| and is already the trunk door's parser, with the media defaults kept | `:5673` `parseVlanList(spec, { keepReserved: true })` |
| typing the ids one per line already produces the receipts a batch would need | measured `vlan 10`/`11`/`12` -> `VLAN 10 created (name: VLAN0010)` x3; `show running-config` -> `vlan 10`,`vlan 11`,`vlan 12` |
| the refusal is pinned by 37 assertions and quoted in the manual | `test/vlan-list-argument.test.js` (145 lines), `docs/CLI.md:1992-2005` |

Measured today: `vlan 10-12`, `vlan 10,20`, `vlan 1-3`, `vlan 1002-1005`, `vlan 20-10` each answer the same one
line ending `nothing was changed`; `no vlan 10,20` the same ending `nothing was removed`; `vlan all` and
`no vlan all` fall through to `% Invalid VLAN id "all"`. Per id, the door already answers well: `vlan 1` ->
"it already exists (name: default)", `vlan 1002` -> the reserved sentence, `vlan 4094` -> created.

## What is missing, ranked

1. **Create from a list** - the door, and the only part an operator hits daily (`vlan 10-20` for a floor).
2. **Remove from a list**, per id, in the vendor's words - a batch delete must not become atomic, because the
   `no vlan 2-1024` transcript is a *partial* application.
3. **A word after the list**, and `name` on a list - `vlan 10-12 name lab` is currently swallowed by the refusal;
   one name belongs to one id in the one-line grammar, and this console has no sub-mode.
4. **Volume** - `vlan 1-4094` is 4,094 ids; per-id receipts would be 4,094 lines.

## Ordered steps

1. **S - `vlan <list>`.** Extract the per-id body of `:2145-2241` into one method (`_createVlan(id, text)`) that
   returns its lines, then let the branch parse the argument with `parseVlanList(spec, { keepReserved: true })` -
   shape only - and run each id through it in ascending order. Per-id policy stays where it is, so
   `vlan 1002-1005` answers the reserved sentence four times rather than one sentence about a list, and
   `vlan 1-3` creates 11 and 12 while 1 answers "already exists". Rewrite `test/vlan-list-argument.test.js`'s
   create half; `vlan 10-12 name lab` keeps today's refusal until step 3. Volume: no cap yet (step 4).
2. **M - `no vlan <list>`.** Same extraction over `:2346-2472` (`_deleteVlan(id)`), then the loop. The four
   protected ids print `%Default VLAN n may not be deleted.` one line each, matching the transcript; the
   staged-reference refusal and the trunk/access receipts stay per id. Absent ids are the one open choice: today's
   `does not exist` per id would print 1,000 lines for `no vlan 2000-3000` on a fresh switch, and a box is silent -
   propose one summary line (`N ids had no VLAN and were left alone`), flagged for Jay in the PR.
3. **S - the tail.** `vlan <list> name <text>` refused: one name is one id's field, and the console cannot apply it
   to a range without inventing a sub-mode. Also refuse a surplus word after the list (`vlan 10-12 extra`), in the
   shape `no switchport voice vlan` already uses (`docs/CLI.md:1967`). **Needs Jay's approval** on both sentences.
4. **S - volume.** Cap the per-id receipts (proposal: 50 lines then `... and N more ids`), the way `list()` at
   `:2450` already truncates a port run. Decide together with step 2's summary. Docs + a change note.

## Risks and tests

- **The per-id extraction is the risk, not the loop.** Every message in `:2145-2472` is pinned by name; move the
  body without editing a string, and let the existing `vlan*.test.js` suites (eleven files) prove the single-id door
  unchanged before any list test is written.
- **Ordering is ascending, not as typed**: `parseVlanList` sorts, so `vlan 20,10` creates 10 then 20. That is this
  console's own receipt order; the box prints nothing. Record it rather than fight it.
- **`all` must not leak in.** `parseVlanList('all')` returns 4,094 ids; `vlan all` is not a vlan form, so the
  branch must reject it before the parser - the one trap the existing parser sets for this door.
- Tests per step: the batch equals the loop (same lines, same order, same config); a protected id inside a range
  does not stop the rest; `show vlan` and `show running-config` round-trip the batch; `no vlan <list>` over a trunk
  carrier prints the stop-carrying receipt once per id; single-id behaviour byte-identical to today.

## Tracker

Nothing here closes an issued item. `#2217` (a VLAN name with a space) was fixed by merged #2218 and can be closed
on that evidence; `#2202` is `acl-neq-and-range.md`'s; `#2119` is a deletion-policy decision for Jay.
