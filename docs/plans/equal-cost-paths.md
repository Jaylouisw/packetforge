# Plan: the second equal-cost path is computed nowhere, and only the static table admits it

Status: forward plan, no code. Measured on `569aa9f1`, 2026-12-08, four `ASR 1001-X` in a diamond
(r1-r2-r4, r1-r3-r4, every link `ip ospf cost 10`) driven through `CliSession`. Closes **no** open issue
(#2017 and #1988 are DHCP/word-eating; nothing in the tracker describes this). **Steps 4 and 5 need Jay's
approval** - they add a config key and print a hop the data plane would then use. Boundaries:
`static-route-statement.md` owns how many *static* rows exist and why one is marked;
`default-route-selection.md` owns which *single* route wins and whether the plane agrees - its steps 1-2
rewrite the same `routeTo()` and must land first;
`research/show-ip-route-next-hop-continuation.md` owns the print shapes this plan implements last.

## What exists today

**1. The second path is not computed, in two places.** `spf()` (`engine/ospf.js:511-560`) keeps **one**
record per router - `best` is keyed by router id and a tie is resolved by `compareHops()` (`:482`) rather
than carried. Then `computeOspf()` keeps one entry per prefix (`seen`, `engine/simulator.js:2019-2070`,
the `#44` tie-break by advertising router id). Both links up on the diamond, r1's table:

```
O     192.168.4.0/24 [110/30] via 10.0.12.2, GigabitEthernet0/0/0
```

One row, and **nothing on the box says a second path exists**. Real IOS prints the first hop on the
destination line and the second on a continuation (24 rows in the research note's corpus).

**2. The static table already has that honesty device.** Two equal statics are two rows and the loser is
marked (`engine/device.js:1579-1581`, shipped in `#1798`):

```
S     192.168.4.0/24 [1/0] via 10.0.12.2
S     192.168.4.0/24 [1/0] via 10.0.13.3  (not installed: no ECMP - the S route for this prefix is the one the table keeps)
```

So a lab that *types* two paths is told, and a lab where OSPF *converges* two paths is not. That asymmetry
is the defect this plan starts with.

**3. Failover already works** - `state='down'` on r1-r2 and a recompute prints `via 10.0.13.3`. Nothing
here is about picking a survivor.

**4. Forwarding is one egress.** `routeTo()` (`engine/device.js:1104`) walks connected/static/BGP/OSPF and
`better()` (`:1107-1111`) keeps the first at equal AD, so equal rows would be settled by array order. The
hash the design names already exists: `lag.hashFrame()` (`engine/lag.ts:372`), over `hashTuple`'s `l3l4`
policy = `srcIp + dstIp + srcPort + dstPort` (`:352-367`) - **no protocol**, where
`docs/UPSTREAM-DESIGN.md:358` names `proto` in the tuple. Two flows differing only in protocol share a bucket.

**5. The documents contradict each other.** `docs/SIMULATION.md:370` - "No ECMP. One best route, one egress
port." `docs/UPSTREAM-DESIGN.md:350-360` section 4.3 specifies `multipath: 'primary'|'failover'|'ecmp'` plus
`ecmpHash`, and `:476` lists both in the config schema with its own warning that `serialize()`/`hydrate()`
are white-lists. They are: `engine/device.js:1648-1668` (16 keys) and `:1822-1840`. A grep for `multipath`
in `engine/` returns zero.

## What is missing or weak, ranked

1. The second path never becomes a candidate (SPF parent, then per-prefix install).
2. Nothing marks the loss on an OSPF row, while a static loser is marked - one table, two standards.
3. No per-flow selection, so "two providers, two flows" cannot be shown at all.
4. A design section describes a mode that has never existed and neither document says which is true.
5. `show ip ospf route` is not a subcommand (`engine/cli.js:7799` names three), so a second path has no
   view even once it exists.

## Ordered steps

1. **S - say which document is true (docs only).** `SIMULATION.md:370` gains "and `UPSTREAM-DESIGN.md` 4.3
   describes a `multipath` mode that is not implemented; this plan is where it would land"; 4.3 gains a
   Status line pointing back. Correct the tuple at `:358` (`hashTuple` has no protocol field). No test.
2. **S - let the OSPF table admit the loss.** In `computeOspf()`, when the per-prefix pass discards an
   **equal-cost** candidate, record it (`dev.ospfShadowed = [{dest, mask, nextHop, iface, cost}]`) and have
   `routesTable()` print the sentence the static loser already gets. The `#44` tie-break still decides which
   row is installed; only the bookkeeping is new. Tests: the diamond names 10.0.13.3; a cost-20 path does
   not; `route-selection`, `show-ip-route` goldens and `routes-agreement` unchanged.
3. **M - `routeTo()` grows a candidate list without changing any answer.** `routeCandidates(dst)` returns the
   ordered eligible hops (equal prefix and AD); `routeTo()` returns `candidates[0]`, so the eight call sites
   (`simulator.js:2110, 3437, 3470, 4265, 4332, 4488, 4506, 4646`) are untouched. **Sequence after
   `default-route-selection.md` steps 1-2**; do not land both in the same week. Test: the diamond yields two
   candidates, a distance-5 loser none.
4. **M - needs Jay's approval: `config.multipath` (default `'primary'`) and `ecmpHash`.** Bucket with
   `lag.hashFrame({srcIp, dstIp, srcPort, dstPort}, hashPolicy) % candidates.length`, record the bucket on the
   flow record in `Simulator.flows`, and write both keys into `serialize()`/`hydrate()` **in the same PR** -
   that is design section 5's own trap. Tests: same tuple -> same bucket across two runs; eight tuples reach
   both buckets; `primary` is byte-identical to today; save/reload keeps the key.
5. **S - the continuation line** (rides with 4, approval). Shapes from the research note: inline indent =
   code field + nominal destination field; destination-alone at column 11 when the composed line passes the
   wrap threshold, which the note brackets to 76-78 and this step must pin from a golden, not a guess.

## Risks

* `routeTo()` is hot and topo-less; a candidate list that reorders breaks `routes-agreement.test.js` (the
  panel reads the same rows) before it breaks anything else. Test through `simulator.ping()`.
* The print step can outrun the plane: a continuation line is a claim that traffic *uses* that hop. Step 5
  therefore follows step 4 and never leads it.
* `serialize()` forgetting `multipath` looks like "the UI forgot my setting" - land the whitelist in the same PR.
* Two plans own `routeTo()` for a week each; whoever lands second re-reads this file.

**Left out:** `show ip ospf route` (new view, approval), route tracking / far-end liveness
(`UPSTREAM-DESIGN.md` P4, approval), ECMP across protocols (design section 9 item 11 forbids it),
rehash-on-failure (item 12), and OSPF's own `maximum-paths` (nothing to configure until step 4 exists).
