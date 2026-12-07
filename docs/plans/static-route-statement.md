# Plan: a static route is one statement, and a tie is not a price

Status: forward plan; **steps 1-3 and 5 have landed** (2026-11-28, 2026-12-06, 2026-12-07 - the change notes at
the end record what shipped). Re-measured on `a91d9b31`, 2026-12-07, one `ISR 4331` (`GigabitEthernet0` 10.0.0.1/24)
driven through `CliSession`.
Closes **#1793** (*"`show ip route` prices a tie: an equal-distance loser is told it lost at a distance it
does not pay"*), which is step 5 and landed in #1798. **#1657** (the duplicate typing) is closed by the shipped refusal.
No step needs Jay's approval: refusing a route that is already configured, naming the reason a row lost, and
removing the one route a `no` line names are what every IOS box does. Boundary with
`docs/plans/default-route-selection.md`: that plan asks *which* route wins and whether the data plane agrees;
this one asks *how many rows exist*, *why a surviving row is marked*, and what a `no` line takes away.

## What exists today

Measured, not inferred. The duplicate half is fixed; the tie half is fixed in #1798, and the transcripts below are
what the console printed before it.

**Store - one statement, one row (landed).** `ip route` keys a line on its prefix, mask, next hop or
interface and *normalised* distance, and refuses a repeat (`engine/cli.js:2539-2561`); `ipv6 route` does the
same on prefix and next hop (`:3924-3932`):

```
r1(config)#ip route 10.9.0.0 255.255.0.0 10.0.0.254
Route added: 10.9.0.0/16 via 10.0.0.254
r1(config)#ip route 10.9.0.0 255.255.0.0 10.0.0.254
Route 10.9.0.0/16 via 10.0.0.254 is already configured: nothing was added
```

**Store - two next hops are two rows (correct).** Both lines are legitimate configuration, because the model
has no ECMP (`docs/SIMULATION.md:372`). One box, measured today:

```
r1(config)#ip route 10.9.0.0 255.255.0.0 10.0.0.254
r1(config)#ip route 10.9.0.0 255.255.0.0 10.0.0.253
r1#show ip route
S   10.9.0.0/16 [1/0] via 10.0.0.254
S   10.9.0.0/16 [1/0] via 10.0.0.253  (not installed: the S route for this prefix has distance 1)
```

Both rows pay distance 1. The second row lost on the tie-break - the table keeps the earlier row, which is
the order `routeTo()` tries them in - and the sentence named a price neither row pays. That was #1793; since
#1798 the loser reads `(not installed: no ECMP - the S route for this prefix is the one the table keeps)`.

**Print.** Both families print one line per stored entry (`engine/cli.js:9419` IPv4, `:9124` IPv6), which is
the property `test/config-roundtrip.test.js:1-9` exists to hold; after the shipped refusal the store holds one
row per statement, so the paste-reproduces-itself property now depends only on the load path below.

**Mark.** `routesTable()` groups rows by `dest/mask` (`engine/device.js:1535-1540`) and keeps the first
strictly-lowest row (`:1541-1555`); every other row gets `shadowedBy` (`:1550`). The sentence is built at
`:1570-1584` and now branches on the comparison: a strictly lower distance keeps
`... has distance <n>`, an equal distance says `no ECMP - the <code> route for this prefix is the one the table
keeps`, and a 255 group keeps `(not installed: a route with administrative distance 255 is never installed)` on
every row - that branch is checked before the tie, so the box is never told it keeps a row it has refused to
install. Before #1798 every loss was priced from `shadowedBy.distance` unconditionally, so an equal-distance
loser was priced at the distance it already carried.

**Remove.** `no ip route` filters every row matching the words that made the route
(`engine/cli.js:2600-2608`) - correct for a stack, and now the safe side for a lab loaded from an old file.
`no ipv6 route <prefix>/<len> [<next-hop>]` is a branch of its own since #1785, and the bare family clear is
reached only by the bare form.

**Load.** `Device` restores the list as a plain slice and a JSON copy (`engine/device.js:1825`, `:1835`;
out at `:1651`, `:1661`), so a lab file written before #1657 carries both identical rows back into the table.
Nothing normalises on load, and the next save rewrites the duplicate.

## What is missing, ranked

1. ~~**The tie sentence prices a loss that price did not decide** (#1793)~~ - landed in #1798
   (`engine/device.js:1570-1584`), with `test/route-selection.test.js` holding the tie, the 255 pair and the
   floating static that must not move.
2. **A route's identity has no single home.** The predicate is inline twice in the command layer
   (`engine/cli.js:2539`, `:3924`) and the load path would need a third reading. Hoist before collapsing.
3. **Old labs keep their duplicates** (`engine/device.js:1825`, `:1835`). The store cannot create one now; a
   file from an earlier engine still brings one back, and a paste of that file doubles it.
4. **No test holds a tie.** `test/route-selection.test.js:118` pins the losing row's shape with a strict
   regex that admits only the price sentence; nothing types two equal-distance next hops, and nothing covers
   the 255 pair above.

## Ordered steps

Each is one PR by one worker. `S` unless marked. Steps 1-3 and 5 landed; the remainder runs 4 then 6 - the load
guard, then the property.

**Landed**

1. **The identity** (2026-11-28, #1657). Shipped as an inline predicate at both doors, not as the proposed
   `Device.sameStaticRoute`: `engine/cli.js:2539` compares prefix, mask, next hop or interface and normalised
   distance; `:3924` compares prefix and next hop. Step 4 has to reconcile that.
2. **The IPv4 door** (#1657). A repeat answers `... is already configured: nothing was added`
   (`engine/cli.js:2551-2560`) and pushes nothing.
3. **The IPv6 door and its undo** (2026-12-06, #1785). The same refusal (`:3924-3932`), plus
   `no ipv6 route <prefix>/<len> [<nh>]` and `no ipv6 gateway` as branches of their own.

**5. S - the sentence. Landed in #1798 (closes #1793).** In `routesTable()` (`engine/device.js:1570-1584`) it added the shape
`(not installed: no ECMP - the <code> route for this prefix is the one the table keeps)` when
`row.shadowedBy.distance === row.distance`. `<code>` comes from `row.shadowedBy.code`, not a hard-coded `S` - the row
that beat it is not always a static. Order the branches: a group whose best is 255 keeps the
"never installed" sentence on every row; the tie branch applies only below 255. The lower-distance sentence
and its pins (`test/static-route-distance.test.js:103`, `test/route-selection.test.js:179`) do not move.
The suite went into `test/route-selection.test.js` rather than a new `route-shadow-tie.test.js`: that file
already owns every sentence the mark prints, including the strict regex over them, so a second file would
split one property across two homes. It types two statics to one prefix at the same distance - both rows listed,
exactly one installed, the loser says `no ECMP`, `routeTo()` takes the first row; a 255 pair keeps both
sentences; a distance-1/distance-200 pair still says `has distance 1`. Widen
`test/route-selection.test.js:118` only if one of its lab rows is an equal-distance loser - check first, do
not loosen the regex speculatively. Display only: `routeTo()` already keeps the first row, so no forwarding
test should move.

**4. S/M - old labs.** Hoist the two inline predicates into `Device.sameStaticRoute(a,b)` /
`sameStaticRoute6(a,b)` beside `routeDistance()` (`engine/device.js:1304`) and call them from both doors, so
the restore path cannot read "same route" differently from a typing. Then collapse first-typed-wins where
`config.routes` / `routes6` are restored (`engine/device.js:1825`, `:1835`). No file rewrite: the lab on disk
is left alone and the next save writes one line.

**6. S - the property.** Extend `test/static-route-duplicate.test.js` (or `test/config-roundtrip.test.js`)
with "a running-config pasted twice reproduces it once", and a loaded old lab carrying two identical rows
coming up with one. `test/config-completeness.test.js:209-211` already types the IPv6 no-form; leave it.
Docs: `docs/CLI.md:1677` and `:1681` already carry the refusal examples, so the remaining doc work is the
tie sentence wherever the table's annotations are described.

## Risks and tests

- **255 outranks the tie.** Two statics at 255 are a measured counter-example to the naive branch; a test in
  step 5 must hold it so a later reordering cannot turn "never installed" into "the table keeps it".
- **`no ip route` deletes by filter, not by find-one** (`engine/cli.js:2600`). A stack can no longer be
  created, but a lab loaded before step 4 can still hold one; keeping the filter is the safe side and costs
  nothing once duplicates are impossible.
- **Learned routes are not configuration.** `bgpRoutes` and `ospfRoutes` are recomputed per pass and never
  enter `config.routes`, so any identity helper goes only at the two door sites and the two restore sites -
  never into `routesTable()`'s grouping, or the display layer stops printing what the protocol handed it.
- **The normalised distance is a judgement call.** Folding unset into 1 keeps the printed config's original
  shape (no `1` appears - `engine/cli.js:9419` prints a distance only when one was typed); the refusal
  therefore leaves the file byte-identical.
- **Phrase-pinned tests.** `test/static-route-own-next-hop.test.js:117` requires `Route removed`;
  `test/ip-route-fully-specified.test.js:132-158` pins three `no` forms; `test/static-route-distance.test.js`
  `:103` and `:138` pin both shadow sentences. Step 5 must move none of them.
- **Test strategy:** one new suite for step 5 (`route-shadow-tie`), the duplicate suite extended in step 6,
  and `npm test` + `npm run syntax` before merge.

## Intentionally out of scope

ECMP itself (one best route is a modelled limitation, `docs/SIMULATION.md:372`); `tag`, `name`, `track`,
`permanent`, `dhcp` and VRF on `ip route` (each a syntax decision with no transcript in hand, see
`research/static-route-distance.md`); the three-implementations problem in
`docs/plans/default-route-selection.md`, which this plan deliberately does not re-open; and any dedupe of
OSPF/BGP-learned rows, which are recomputed and must be printed as received.

## Change note, 2026-12-06: step 3's IPv6 undo (#1785)

Landed. `no ipv6 route <prefix>/<len> [<next-hop>]` and `no ipv6 gateway` are branches of their own, ahead of the
bare family clear, and the bare clear is now reached only by the bare form - `no ipv6 frobnicate` meets the
dispatcher's `% Unrecognized config command` instead of wiping the family.

- **What a removal prints.** `IPv6 route 2001:db8:9::/64 via 2001:db8:1::2 removed`, one line per row, as step 3
  wrote it. A prefix with no next hop removes every row for that prefix (the vendor's
  `no ipv6 route ipv6-prefix/prefix-length`), so two rows print two lines and the console never says "cleared"
  about a set it did not clear.
- **What a miss prints.** `% IPv6 route 2001:db8:9::/64 via 2001:db8:1::2 is not configured`, not the step's
  `% Route not found`. That is `_ipv6Route`'s own duplicate sentence mirrored - it answers
  `IPv6 route … is already configured: nothing was added` - so the two halves of one command cannot describe the
  same state in two vocabularies. The IPv4 branch keeps `% Route not found`; its tests pin it, and step 2 does not
  reroute that filter.
- **The bare form's receipt.** It used to answer `IPv6 routes cleared` on a box holding neither a route nor a
  gateway (#1779's rule: a `no` reads before it writes). It now names what went - `IPv6 routes and default
  gateway cleared`, `IPv6 routes cleared`, or `IPv6 default gateway cleared` - and says
  `No IPv6 routes or default gateway are configured, nothing changed` when there was nothing. `no ipv6 gateway`
  is a no-op, not a clear, when no gateway is set.
- **`no ipv6 gateway` no longer clears the routes.** It reached the family clear before this change; the gateway
  is the only thing the line names.
- `test/ipv6-route-undo.test.js` (28 checks): the named removal and the two routes and gateway it must leave
  alone, the prefix-only form over two next hops, the miss and its no-op nature, `no ipv6 gateway`, three
  malformed lines (bad prefix, bad next hop, nothing after `route`), and the bare form's three receipts plus its
  no-op. `test/config-completeness.test.js` already typed `no ipv6 route <prefix> <next-hop>` and passes for the
  right reason now, not because one route and no gateway made the wipe invisible.
- **Docs.** `docs/CLI.md:875` no longer describes the wipe as the design: the table carries both `no` forms, and
  the bare row says it is the whole-family clear.
- **What was left of the plan when this landed:** steps 1 and 2 (the identity predicate and the IPv4 door),
  step 4 (collapse on load) and steps 5 and 6. Steps 1 and 2 landed the next day; the 2026-12-07 note records
  what remains.

## Change note, 2026-12-07: #1793 files the sentence, and the 255 edge appears

- Step 5 is now **#1793** (*"`show ip route` prices a tie"*), with the wording the issue asks for:
  `(not installed: no ECMP - the S route for this prefix is the one the table keeps)`.
- One edge the plan did not carry, measured on `a91d9b31`: two statics at distance 255 already print the
  price sentence on the loser (`... has distance 255`), while a lone 255 route prints the "never installed"
  sentence. A tie branch placed before the 255 branch would claim the table keeps a row it refused to
  install, so step 5 now states the order and asks for a test of it.
- Re-measured the duplicate half: the second identical typing is refused (`... is already configured:
  nothing was added`), and two different next hops at distance 1 still print the false price. The identity
  shipped inline at both doors rather than as `Device.sameStaticRoute`, so step 4 absorbs the hoist.
- `docs/SIMULATION.md` has moved: the "No ECMP" sentence is now line 350, not 297.
- **Still open:** steps 4 and 6. Nothing here changes step 4's size.

## Change note, 2026-12-07: step 5 landed (#1798), and this file is restored

Landed. `routesTable()` (`engine/device.js:1571-1584`) builds the mark from the comparison, in the order the
step-5 paragraph asks for: a strictly lower distance keeps `... has distance <n>`; an equal distance says
`(not installed: no ECMP - the <code> route for this prefix is the one the table keeps)`; a group whose best is
255 keeps the `never installed` sentence on every row. `test/route-selection.test.js` gained seven checks - the
tie, the floating static beside it, and the 255 pair - and `docs/CLI.md` shows the new sentence under "A route
typed twice".

That squash merge also **reverted this file**. #1794 rewrote it (the version above, with the step-5 paragraph and
the 255 edge), my branch was cut before that commit, and the squash applied my small edit to the older text
instead of merging the two: 124 lines of #1794's rewrite were replaced by the pre-#1794 document plus my change
note. This commit puts #1794's text back byte-for-byte and re-applies the change note on top; the only other
edits are the status line, the line numbers my own change moved (`:1571-1584`, the load path at `:1825` /
`:1835`, the printer at `:1651` / `:1661`), and the step marked landed.

- **Why nothing caught it.** The merge was clean to git - the two edits did not overlap in the old file's line
  numbers, so the three-way merge had nothing to conflict about. A plan file is prose: no suite reads it, and
  `scripts/check-doc-citations.js` only judges citations that name a function.
- **What is left of the plan:** step 4 (hoist the two inline predicates, then collapse first-typed-wins on load)
  and step 6 (the paste-once property). Nothing in step 5 changed either one's size.

## Change note, 2026-12-07: the citations land on today's lines, and #1793 is closed

Re-anchored on `252c3027`. Several pointers in the body above had drifted off their statements - `engine/cli.js:8823`
now sits in `show spanning-tree`'s internal table, `:8535` in a spanning-tree comment, and
`engine/device.js:1809` / `:1819` in the mesh parser, so a reader following them landed on code that has nothing to
do with a static route. Each anchor in the body was followed by hand; the ones that moved:

- `engine/cli.js` - the printers are `:9419` (`ip route`) and `:9124` (`ipv6 route`); `no ip route`'s filter is
  `:2600-2608`; #1807's slot parser moved the IPv6 identity check to `:3924-3932`. The IPv4 identity check and
  its refusal are still `:2539-2561`.
- `engine/device.js` - grouping `:1535-1540`, selection and marks `:1541-1555`, the sentence `:1570-1584`; the
  save and restore slices `:1651` / `:1661` and `:1825` / `:1835`; `routeDistance()` `:1304`.
- `docs/SIMULATION.md` - "No ECMP. One best route, one egress port." is line 372 (350 in the note above, which
  measured it before the file grew).
- `docs/CLI.md` - the refusal examples are `:1677` (IPv4) and `:1681` (IPv6).
- `test/route-selection.test.js:179` is the floating static's `has distance 1` pin (the tie block runs `:134-190`).

The numbers inside the earlier change notes are left as they were measured.

#1793 is **closed** as fixed by #1798, re-measured here: two statics to one prefix at distance 1 print `[1/0]` on
both rows and the loser says `no ECMP - the S route for this prefix is the one the table keeps`; three statics
leave both losers with that sentence; a 255 pair keeps `never installed` on both rows; a 1/5 pair still says
`has distance 1`.
