# Plan: a static route is one statement, and a tie is not a price

Status: forward plan; **steps 1-3 have landed** (2026-11-28, 2026-12-06 - the change notes at the end record
what shipped). Re-measured on `a91d9b31`, 2026-12-07, one `ISR 4331` (`GigabitEthernet0` 10.0.0.1/24) driven
through `CliSession`.
Closes **#1793** (*"`show ip route` prices a tie: an equal-distance loser is told it lost at a distance it
does not pay"*), which is step 5. **#1657** (the duplicate typing) is closed by the shipped refusal.
No step needs Jay's approval: refusing a route that is already configured, naming the reason a row lost, and
removing the one route a `no` line names are what every IOS box does. Boundary with
`docs/plans/default-route-selection.md`: that plan asks *which* route wins and whether the data plane agrees;
this one asks *how many rows exist*, *why a surviving row is marked*, and what a `no` line takes away.

## What exists today

Measured, not inferred. The duplicate half is fixed; the tie half is not.

**Store - one statement, one row (landed).** `ip route` keys a line on its prefix, mask, next hop or
interface and *normalised* distance, and refuses a repeat (`engine/cli.js:2539-2561`); `ipv6 route` does the
same on prefix and next hop (`:3851-3858`):

```
r1(config)#ip route 10.9.0.0 255.255.0.0 10.0.0.254
Route added: 10.9.0.0/16 via 10.0.0.254
r1(config)#ip route 10.9.0.0 255.255.0.0 10.0.0.254
Route 10.9.0.0/16 via 10.0.0.254 is already configured: nothing was added
```

**Store - two next hops are two rows (correct).** Both lines are legitimate configuration, because the model
has no ECMP (`docs/SIMULATION.md:350`). One box, measured today:

```
r1(config)#ip route 10.9.0.0 255.255.0.0 10.0.0.254
r1(config)#ip route 10.9.0.0 255.255.0.0 10.0.0.253
r1#show ip route
S   10.9.0.0/16 [1/0] via 10.0.0.254
S   10.9.0.0/16 [1/0] via 10.0.0.253  (not installed: the S route for this prefix has distance 1)
```

Both rows pay distance 1. The second row lost on the tie-break - the table keeps the earlier row, which is
the order `routeTo()` tries them in - and the sentence names a price neither row pays. That is #1793.

**Print.** Both families print one line per stored entry (`engine/cli.js:8823` IPv4, `:8535` IPv6), which is
the property `test/config-roundtrip.test.js:1-9` exists to hold; after the shipped refusal the store holds one
row per statement, so the paste-reproduces-itself property now depends only on the load path below.

**Mark.** `routesTable()` groups rows by `dest/mask` (`engine/device.js:1534-1541`) and keeps the first
strictly-lowest row (`:1542-1552`); every other row gets `shadowedBy` (`:1550`), then the sentence is built
at `:1563-1568` from `shadowedBy.distance` unconditionally. `row.distance === row.shadowedBy.distance` has
no branch, so the loser is priced at the distance it already has. Adjacent edge, measured: with two statics
at distance 255 the winner prints `(not installed: a route with administrative distance 255 is never
installed)` and the loser prints `... has distance 255` - true, but not the reason, and a tie branch written
first would instead say the box keeps a row it has already refused to install.

**Remove.** `no ip route` filters every row matching the words that made the route
(`engine/cli.js:2593-2605`) - correct for a stack, and now the safe side for a lab loaded from an old file.
`no ipv6 route <prefix>/<len> [<next-hop>]` is a branch of its own since #1785, and the bare family clear is
reached only by the bare form.

**Load.** `Device` restores the list as a plain slice and a JSON copy (`engine/device.js:1809`, `:1819`;
out at `:1635`, `:1645`), so a lab file written before #1657 carries both identical rows back into the table.
Nothing normalises on load, and the next save rewrites the duplicate.

## What is missing, ranked

1. **The tie sentence prices a loss that price did not decide** (#1793, `engine/device.js:1563-1568`). One
   small branch, and the only open issue.
2. **A route's identity has no single home.** The predicate is inline twice in the command layer
   (`engine/cli.js:2539`, `:3851`) and the load path would need a third reading. Hoist before collapsing.
3. **Old labs keep their duplicates** (`engine/device.js:1809`, `:1819`). The store cannot create one now; a
   file from an earlier engine still brings one back, and a paste of that file doubles it.
4. **No test holds a tie.** `test/route-selection.test.js:118` pins the losing row's shape with a strict
   regex that admits only the price sentence; nothing types two equal-distance next hops, and nothing covers
   the 255 pair above.

## Ordered steps

Each is one PR by one worker. `S` unless marked. Steps 1-3 landed; the remainder runs 5, 4, 6 - the open
issue first, then the load guard, then the property.

**Landed**

1. **The identity** (2026-11-28, #1657). Shipped as an inline predicate at both doors, not as the proposed
   `Device.sameStaticRoute`: `engine/cli.js:2539` compares prefix, mask, next hop or interface and normalised
   distance; `:3851` compares prefix and next hop. Step 4 has to reconcile that.
2. **The IPv4 door** (#1657). A repeat answers `... is already configured: nothing was added`
   (`engine/cli.js:2551-2560`) and pushes nothing.
3. **The IPv6 door and its undo** (2026-12-06, #1785). The same refusal (`:3851-3857`), plus
   `no ipv6 route <prefix>/<len> [<nh>]` and `no ipv6 gateway` as branches of their own.

**5. S - the sentence. Closes #1793.** In `routesTable()` (`engine/device.js:1563-1568`) add the shape
`(not installed: no ECMP - the <code> route for this prefix is the one the table keeps)` when
`row.shadowedBy.distance === row.distance`. `<code>` comes from `row.shadowedBy.code`, not a hard-coded `S` - the row
that beat it is not always a static. Order the branches: a group whose best is 255 keeps the
"never installed" sentence on every row; the tie branch applies only below 255. The lower-distance sentence
and its pins (`test/static-route-distance.test.js:103`, `test/route-selection.test.js:138-144`) do not move.
New suite `test/route-shadow-tie.test.js`: two statics to one prefix at the same distance - both rows listed,
exactly one installed, the loser says `no ECMP`, `routeTo()` takes the first row; a 255 pair keeps both
sentences; a distance-1/distance-200 pair still says `has distance 1`. Widen
`test/route-selection.test.js:118` only if one of its lab rows is an equal-distance loser - check first, do
not loosen the regex speculatively. Display only: `routeTo()` already keeps the first row, so no forwarding
test should move.

**4. S/M - old labs.** Hoist the two inline predicates into `Device.sameStaticRoute(a,b)` /
`sameStaticRoute6(a,b)` beside `routeDistance()` (`engine/device.js:1304`) and call them from both doors, so
the restore path cannot read "same route" differently from a typing. Then collapse first-typed-wins where
`config.routes` / `routes6` are restored (`engine/device.js:1809`, `:1819`). No file rewrite: the lab on disk
is left alone and the next save writes one line.

**6. S - the property.** Extend `test/static-route-duplicate.test.js` (or `test/config-roundtrip.test.js`)
with "a running-config pasted twice reproduces it once", and a loaded old lab carrying two identical rows
coming up with one. `test/config-completeness.test.js:209-211` already types the IPv6 no-form; leave it.
Docs: `docs/CLI.md:1641` and `:1645` already carry the refusal examples, so the remaining doc work is the
tie sentence wherever the table's annotations are described.

## Risks and tests

- **255 outranks the tie.** Two statics at 255 are a measured counter-example to the naive branch; a test in
  step 5 must hold it so a later reordering cannot turn "never installed" into "the table keeps it".
- **`no ip route` deletes by filter, not by find-one** (`engine/cli.js:2593`). A stack can no longer be
  created, but a lab loaded before step 4 can still hold one; keeping the filter is the safe side and costs
  nothing once duplicates are impossible.
- **Learned routes are not configuration.** `bgpRoutes` and `ospfRoutes` are recomputed per pass and never
  enter `config.routes`, so any identity helper goes only at the two door sites and the two restore sites -
  never into `routesTable()`'s grouping, or the display layer stops printing what the protocol handed it.
- **The normalised distance is a judgement call.** Folding unset into 1 keeps the printed config's original
  shape (no `1` appears - `engine/cli.js:8823` prints a distance only when one was typed); the refusal
  therefore leaves the file byte-identical.
- **Phrase-pinned tests.** `test/static-route-own-next-hop.test.js:117` requires `Route removed`;
  `test/ip-route-fully-specified.test.js:132-158` pins three `no` forms; `test/static-route-distance.test.js`
  `:103` and `:138` pin both shadow sentences. Step 5 must move none of them.
- **Test strategy:** one new suite for step 5 (`route-shadow-tie`), the duplicate suite extended in step 6,
  and `npm test` + `npm run syntax` before merge.

## Intentionally out of scope

ECMP itself (one best route is a modelled limitation, `docs/SIMULATION.md:350`); `tag`, `name`, `track`,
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
