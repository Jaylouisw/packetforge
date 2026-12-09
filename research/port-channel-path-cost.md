# What a port-channel charges the spanning tree: the vendor's GEC table, found

**Question (one, narrow).** When several 1 Gb ports are bundled into one port-channel, what path cost does the
spanning tree charge that bundle on a Cisco-style switch running the **short** method - the method this model
runs and the Catalyst default - and is this engine's figure (a member's cost divided by the member count) one
the vendor could have printed?

**Verdict: the number is a published table, and the engine's division contradicted it.** Cisco's own community
answer prints the GEC row for `N x 1 Gbps` - short `4, 3, 2, 2, 2, 2, 2, 1` for one to eight members - and a
live capture on IOS XE 17.18.2 prints the two ends of it (`Po1 ... FWD 3` for two members, `1` for eight). So
two members cost **3**, not half of a single member's 4, and three or four members cost **2**, not the short
table's floor of 1. The previous version of this note concluded that `3` "cannot be reproduced by any formula in
hand" and left the division in place; with the whole row in hand the division is wrong at every count above one,
and `engine/simulator.js` now divides by `sqrt(members)` - the divisor that reproduces all eight published rows.

## What the sources give

| Source | Gives |
| --- | --- |
| [Cisco Community, "Etherchannel and STP" (m-p/1543217)](https://community.cisco.com/t5/switching/etherchannel-and-stp/m-p/1543217) | The table itself, in a reply carrying Cisco's own numbers: `100-Mbps Ethernet 19 / 200,000`, `GE 4 / 20,000`, **`Two-port GEC 3 / 10,000`**, `Three-port GEC 2 / 6666`, `Four-port GEC 2 / 5000`, `Five-port 2 / 4000`, `Six-port 2 / 3333`, `Seven-port 2 / 2857`, **`Eight-port GEC 1 / 2500`**, `10-GE 2 / 2000` (short / long). The same reply says `spanning-tree pathcost method long` is what puts the right-hand column in force, i.e. the left-hand column is the default. |
| [PingLabz, "EtherChannel and Spanning Tree" (measured on IOL-L2, IOS XE 17.18.2)](https://www.pinglabz.com/etherchannel-spanning-tree/) | `SW1# show spanning-tree interface Port-channel1` gives `VLAN0001 Desg FWD 3 128.97 P2p` and `VLAN0010 Desg FWD 3 128.97 P2p`, with the prose "Notice that the cost is 3 even though each contributing physical link might be a 1 Gbps interface (cost 4 on its own). ... Two 1G links bundled show as cost 3. Eight 1G links bundled show as cost 1." Its sibling page records that this lab's IOL-L2 images default to short ([pinglabz, STP path cost](https://www.pinglabz.com/stp-path-cost-calculation/): `Spanning tree default pathcost method used is short`). |
| [Cisco, doc 221588 (Catalyst 9600, long method)](https://www.cisco.com/c/en/us/support/docs/lan-switching/spanning-tree-protocol-stp-8021d/221588-change-of-etherchannel-member-interface.pdf) | `Po1 Desg FWD 10000 128.3433 P2p` and, after a member moves, `Po2 Desg FWD 20000 128.343 P2p <<< pathcost updated in po2`. Two members cost half of one member's 20,000 in the **long** method - the table's long column at the same row (10,000) - so the two columns above are one table, not two guesses. |
| [Cisco Community, "Cost stp for etherchannel" (td-p/2401310)](https://community.cisco.com/t5/switching/cost-stp-for-etherchannel/td-p/2401310) | The rule the number follows: "The STP cost is computed from the bandwidth, and on EtherChannels, the bandwidth of the Port-channel interface is automatically updated to the sum of bandwidths of the active member interfaces." Its row `N X 1 Gbps | 3 | 10,000` is the two-member row written as though it held for any N; the table above shows it holds at N=2 only. |
| [Catalyst 3750 configuration guide 12.2(52)SE, Configuring EtherChannels](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst3750/software/release/12-2_52_se/configuration/guide/3750scg/swethchl.html) | "A spanning-tree reconvergence is not triggered unless there is a change in the EtherChannel bandwidth" - the tree watches summed bandwidth, which is why only *active* members count. |
| [Catalyst 9500 command reference 17.13, `spanning-tree pathcost method`](http://cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/17-13/command_reference/b_1713_9500_cr/layer_2_3_commands.pdf) | "Command Default: short" - the method this model runs, so the short column is the one that matters here. |

## The row, and the divisor that produces it

| Active 1 Gb members | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Short Cost (published) | 4 | 3 | 2 | 2 | 2 | 2 | 2 | 1 |
| Long Cost (published) | 20000 | 10000 | 6666 | 5000 | 4000 | 3333 | 2857 | 2500 |
| This engine, before | 4 | 2 | 1 | 1 | 1 | 1 | 1 | 1 |
| This engine, now, `round(4/sqrt(n))` | 4 | 3 | 2 | 2 | 2 | 2 | 2 | 1 |

The long column is `round(20000 / n)` (the table truncates 6,667 to 6,666). The short column is not `4 / n`:
it is `4 / sqrt(n)` rounded, which lands on every one of the eight published values, including the two the
capture prints. That is a **fit**, not a vendor formula - no Cisco document states a divisor - which is why this
note records it as a fit rather than pretending otherwise.

## What changed in the engine

`engine/simulator.js`, where the logical port for a bundle is built: the member count is still read from the
members whose *own* link is up (a shut member, or a member whose far end is shut, contributes no bandwidth), but
the divisor is now `Math.sqrt(members.length)` instead of `members.length`. The comment above it carries the
table and both captures.

`test/stp-port-channel-cost.test.js` was rewritten around the published row rather than around the division: it
builds bundles of one to eight 1 Gb members and requires `4,3,2,2,2,2,2,1` exactly, that the direction is
monotone, that exactly one count reaches the floor of 1, and that a three-member bundle with one member shut
still costs what two live members cost. `test/stp-cost-column.test.js`'s bundle row now reads `3` in the printed
table; it read `2`, and its message called that "the pair the vendor capture measures" when the capture says 3.

## What is inferred, and what is still open

* **The divisor.** `sqrt(n)` reproduces the published row and nothing more. A box could be doing a bucket
  lookup instead; eight values cannot tell the two apart, and they do not need to, because every figure this
  model can print for 1 Gb members is a published one.
* **A bundle of faster members.** `round(10G_cost / sqrt(n))` gives 1 for two 10 Gb members. No source in hand
  prints a short-method cost for two 10 Gb members, so that figure is *derived*, and the code comment says so.
  The published table's own 10-GE row (2) is the one-member case and is unaffected.
* **Mixed-speed members.** This model charges the bundle the first member's link speed; the vendor sums
  bandwidths, so a 1 Gb plus a 10 Gb member is 5.5 Gb/s to a box and 10 Gb/s here. Unchanged by this run.
* **The rounding tie.** `sqrt` produces no exact half anywhere in the published row, so `Math.round`'s
  tie-break is untested by evidence.

## What evidence would settle the rest

1. `show spanning-tree` on a switch whose port-channel bundles two **10 Gb** members, short method - does the
   cell read 1 (this model's derivation) or 2?
2. The same on a bundle of one 1 Gb and one 10 Gb member, to see whether the cost follows the summed bandwidth
   (5.5 Gb/s) or the first member's speed.
3. A `show spanning-tree` from a box where a member is `(I)`/stand-alone, to confirm the vendor counts only
   bundled members and not every configured one.
