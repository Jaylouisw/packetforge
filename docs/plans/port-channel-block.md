# Plan: the bundle is named in three tables, described in none, and its own name is refused by the filter that prints it

Status: forward plan, no code. Measured on `5669b144`, 2026-12-10, two `C2960X-24TS-L` joined by two cables
(`channel-group 1 mode active` at both ends) with a `Raspberry Pi 5` behind the second switch, driven through
`CliSession`. Closes **no** open issue: the queue holds #2217 (satisfied by merged #2218, closable on its
evidence), #2202 (`acl-neq-and-range.md`) and #2119 (Jay's deletion-policy decision). Step 1 is a repair and
needs nobody: it makes a name the console prints a name it accepts. **Step 2 needs Jay's approval** - it prints a
hardware address and counters that `docs/CLI.md` currently refuses to print - and step 3 needs Jay on one
ordering question research could not answer. Boundaries: `lag-min-links.md` owns `interface Port-channelN` as a
*configurable* interface and `min-links`; `etherchannel-member-suspension.md` owns the members' letters in the
summary; `show-interfaces-status.md` owns the one-row-per-port table;
`research/stp-port-table-prio-nbr-column.md` settled the bundle's `-` in `Prio.Nbr` and
`research/port-channel-path-cost.md` its STP cost, so neither is re-opened here.

## What exists today

| fact | evidence |
|---|---|
| three views name the bundle | `Port-channel1 ... up up` in the brief table (`engine/cli.js:9278-9283`, `test/brief-port-channel-row.test.js`); `Po1(SU)` in the summary (`:10155-10185`); `Po1` in the MAC table's `Ports` column (`research/mac-table-port-channel-name.md`, landed); `Po1` in the STP port table |
| the block is refused in one careful sentence | `:10504-10510`; measured `% Port-channel1 is an EtherChannel bundle: this console has no block for one.` then the pointer at `show etherchannel summary` |
| and the docs defend that refusal | `docs/CLI.md:1569-1580`: "no block is invented for a bundle, because a box's own block carries a hardware address, a status and counters that this model keeps on the members, not on the bundle" |
| the sentence is reached only when the whole tail *is* the name | the bundle test sits after `INTERFACES_VIEW_KEYWORDS` and after `viewAfterPort()` fails (`:10506`), and `viewAfterPort()` (`:1113-1118`) requires `dev.interfaces.get(name)` |
| so a tail after the name falls to the typo sentence | measured `show interfaces Port-channel1 counters` -> `% No interface Port-channel1 counters on Catalyst 2960X-24TS-L-sw1`, the spelling a mistyped socket gets |
| the MAC filter resolves through the port table only | `:10388` (`ifaceName.resolvePortName`, `engine/iface-name.js:229`) has no bundle arm, so `show mac address-table interface Po1` answers `% No interface Po1 on ...` under a table whose `Ports` column says `Po1` |
| the block is one inline loop, field by field | `:10531-10588` - header `name (type, speed), MAC`, `status`, `ip`, `peer`, rate, switchport, counters, drops; a bundle reuses it rather than a second renderer |
| the bundle's status predicate already exists | `_lagMemberStates()` `:8514`, used by the brief row at `:9280-9282`: `up` only when a member is really in it |
| the bundle's rate is settled by the vendor | five sources in `research/port-channel-path-cost.md`, one sentence: "the bandwidth of the Port-channel interface is automatically updated to the sum of bandwidths of the active member interfaces" |
| counters are kept per member and nowhere else | `Simulator.portCounters()` `engine/simulator.js:1322`, keyed by `devId` plus port name; a bundle has no key |
| the bundle has no address, and its members have different ones | measured `02:00:00:00:00:00` and `02:00:00:00:00:01`; the block's `MAC` cell is a decision, not a lookup |
| the refusals are pinned by tests | `test/port-channel-name-refusal.test.js:72` (the bundle sentence, six spellings), `test/mac-table-port-channel-name.test.js`; `docs/CLI.md:40` is the `show interfaces` row |

Measured, this lab:

```
s1#show etherchannel summary
1      Po1(SU)         LACP      Gi1/0/1(P) Gi1/0/2(P)
s1#show ip interface brief
Port-channel1          unassigned      YES unset  up                    up
s1#show spanning-tree
Po1                 Desg FWD 3         -        P2p
s1#show mac address-table
   1    0200.0000.0100    DYNAMIC     -       Po1
s1#show interfaces Port-channel1
% Port-channel1 is an EtherChannel bundle: this console has no block for one. `show etherchannel summary` lists it.
s1#show interfaces Port-channel1 counters
% No interface Port-channel1 counters on Catalyst 2960X-24TS-L-sw1
s1#show mac address-table interface Po1
% No interface Po1 on Catalyst 2960X-24TS-L-sw1
s1#show interfaces                  <- 28 blocks, every one a physical port
s1#show running-config interface Port-channel1
% show running-config does not take "interface Port-channel1": ... - use `show interfaces Port-channel1` for one port's state
```

The last two lines are the loop: `show running-config` sends the reader to `show interfaces Port-channel1`,
which sends them to `show etherchannel summary`, which is where they started.

## What is missing, ranked

1. **The name is not a name in the port-name door.** `Po1` is printed by two tables and refused by the filter
   that reads the same column, and every `show interfaces <name> <view>` tail the console has a sentence for
   falls back to "no interface". This is the defect that needs no decision.
2. **The block.** Three views describe the bundle; the view an operator opens to ask "what is this interface"
   answers with a refusal, and the docs' three reasons (address, status, counters) now have one answer each -
   the status already exists, the rate is the vendor's sum, and the address is the only open question.
3. **The bare listing.** `show interfaces` prints 28 blocks and never the one interface an operator addresses.

Left out on purpose, not weak: `show etherchannel port-channel <n>` (`:613-637` records the six views and says
this console has one; the counters it prints become readable only once item 2 exists), `interface
Port-channelN` (`lag-min-links.md` step 4), `show interfaces Port-channel1 trunk` (`interfaces-trunk-view.md`),
the STP `Prio.Nbr` cell (`-` is research's answer, not a gap) and the `(connected)` suffix
(`research/port-channel-show-interfaces.md` items 5-6: generation-dependent, no capture decides it).

## Steps

**1. A bundle is a name the console accepts - S, no approval.** Add one resolver beside `bundleIdFromName()`
(`engine/lag.ts:228`), returning the spelling the asking view prints (`Po1` for the MAC table per
`research/mac-table-port-channel-name.md`, `Port-channel1` for a block), and use it at three call sites: the MAC
filter's `resolvePortName` line (`:10388`), so `only` is what `r.port` holds; `viewAfterPort()` (`:1113`), so a
tail after a bundle name splits and the compound sentence names the bundle rather than the whole typed string;
and the `show interfaces` tail (`:10461`), ahead of the `% No interface` line at `:10516`. No new output and no
new sentence: `show interfaces Port-channel1 counters` becomes the sentence `show interfaces Gi1/0/1 switchport`
already gets.

**2. `show interfaces Port-channel<N>` prints the block - M, needs Jay's approval.** Build it in the existing
loop (`:10531-10588`) from the bundle record, not a second renderer: header `Port-channel1 (etherchannel, 2G)`;
`MAC` from the lowest-numbered **live** member (the one decision -
`research/port-channel-show-interfaces.md` item 10 has no capture, and a box derives the bundle's address from
its first member); `status`/`protocol` from `_lagMemberStates().live`, the brief row's predicate, so the two
views cannot disagree; **no `ip:` and no `peer:` line** - this model builds no Layer 3 bundle and a bundle has no
cable - replaced by one `members:` line in the summary's shortened spelling; the rate as the sum of the live
members; counters as the sum of the live members' `portCounters()`, drops summed the same way. Summing is the
decision to state in the receipt: a frame is counted on the member it hashed to, so the sum counts each frame
once.

**3. The bundle in the bare listing - S, needs Jay on the position.** IOS orders by interface type, which puts
`Port-channel` after the physical blocks and before `Vlan`; `research/port-channel-show-interfaces.md` item 8
records that no capture proves it, so this step is a decision, not a repair. It reuses step 2's block verbatim,
and `orderWithChildren()` (`:10529`) must leave members and their subinterfaces where they are.

**4. Docs and tests - S.** `docs/CLI.md`: rewrite the decision paragraph at `:1569-1580` into what the block now
says and which field came from where; the `show interfaces` row (`:40`); the MAC-filter paragraph; `_help()`
(`:11142`). New `test/port-channel-block.test.js`; rewrite, do not delete,
`test/port-channel-name-refusal.test.js:72-78` (the bare name now prints a block; the six spellings still reach
one interface) and add the filter case to `test/mac-table-port-channel-name.test.js`.

## Risks

- **Double counting.** A frame crosses one member; the bundle's counters are the members' sum *and nothing
  else* - a bundle that also counted its own egress would print twice what the members show.
- **Two answers to "is it up".** The block, the brief row and the summary's `(SU)`/`(SD)` must all come from
  `_lagMemberStates().live`; a second predicate is how one bundle starts reading `down` in one table.
- **The rate cell has two meanings.** A socket with a cable prints its negotiated rate (and `auto`); a bundle's
  is a sum of active members. The block must not print `auto` for a bundle.
- **A bundle nobody joined.** `dev.config.lags` holds a group before any member carries it; the block then says
  `down`, and `members:` must not print configured-but-standalone ports as if they were carrying.
- **`Po1` vs `Port-channel1`.** Each view spells the type word its own way (`:9282` comment); step 1 returns the
  spelling of the cell it will be compared with, not one spelling for both.

## Test strategy

Step 1: the four spellings filter the MAC table to the same rows and the same `Total ... for this criterion`;
filtering by a member still returns those rows; `show interfaces <bundle> counters|switchport|description` names
the port and the view, never "No interface"; a group nobody configured still refuses; the physical blocks are
byte-for-byte untouched. Step 2: a live two-member bundle; one member suspended (`s`) - whether it counts in
`members:` and in the sum; all members shut -> `down, protocol: down`; a group with no member joined; three
spellings; and after one ping the block's counters equal the sum of the members' own. Step 3: the block count and
order of the listing, with a bundle and with none. Then `npm test` (the two suites above are the ones that must be
edited) and `npm run check:citations`.

## Left out

`show etherchannel detail|port|port-channel|protocol` (five of six views; `:613` is the census and
`show-etherchannel-group-summary.md` the form that landed), `interface Port-channelN` and `min-links`
(`lag-min-links.md`), a bundle's own stanza in `show running-config` (it has no config - `channel-group` lives on
the members, `:10792-10840`), `show interfaces status` and `show interfaces trunk` (their own plans), and any
forwarding change: nothing here moves a frame, changes a hash or touches an election.
