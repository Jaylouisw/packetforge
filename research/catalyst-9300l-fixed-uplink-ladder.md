# The Catalyst 9300L ladder: fourteen fixed-uplink SKUs, and eight mGig ports nobody places

**Why this file.** The 9300 data sheet counts its own portfolio in one sentence - "19 modular uplink
switch models and 14 fixed uplink switch models" - and the catalogue had all 19 of the first and
none of the second. #2297 closed the base 9300 copper ladder and the 9300X SKUs were already there;
the fixed-uplink 9300L was the whole lower rung missing, so `C9300L-24T-4G` and its thirteen
siblings now exist. This records the census, the four figures that do not behave the way the SKU
letter suggests, and the one hole this run did not paper over.

## The fourteen, as data sheet Table 2 prints them

| SKU | Downlinks | Fixed uplinks | Default PSU | Available PoE | Gbps | Mpps |
| --- | --- | --- | --- | --- | --- | --- |
| C9300L-24T-4G | 24 ports data | 4x 1G | 350 W AC | none | 56 | 41.66 |
| C9300L-24T-4X | 24 ports data | 4x 10G/1G | 350 W AC | none | 128 | 95.23 |
| C9300L-48T-4G | 48 ports data | 4x 1G | 350 W AC | none | 104 | 77.38 |
| C9300L-48T-4X | 48 ports data | 4x 10G/1G | 350 W AC | none | 176 | 130.95 |
| C9300L-24P-4G | 24 ports PoE+ | 4x 1G | 715 W AC | 505 W | 56 | 41.66 |
| C9300L-24P-4X | 24 ports PoE+ | 4x 10G/1G | 715 W AC | 505 W | 128 | 95.23 |
| C9300L-48P-4G | 48 ports PoE+ | 4x 1G | 715 W AC | 505 W | 104 | 77.38 |
| C9300L-48P-4X | 48 ports PoE+ | 4x 10G/1G | 715 W AC | 505 W | 176 | 130.95 |
| C9300L-48PF-4G | 48 ports PoE+ | 4x 1G | 1100 W AC | 890 W | 104 | 77.38 |
| C9300L-48PF-4X | 48 ports PoE+ | 4x 10G/1G | 1100 W AC | 890 W | 176 | 130.95 |
| C9300L-24UXG-4X | 24 UPOE, 8 mGig + 16x 1G | 4x 10G/1G | 1100 W AC | 880 W | 272 | 202.38 |
| C9300L-24UXG-2Q | 24 UPOE, 8 mGig + 16x 1G | 2x 40G QSFP+ | 1100 W AC | 722 W | 352 | 261.90 |
| C9300L-48UXG-4X | 48 UPOE, 12 mGig + 36x 1G | 4x 10G/1G | 1100 W AC | 675 W | 392 | 291.66 |
| C9300L-48UXG-2Q | 48 UPOE, 12 mGig + 36x 1G | 2x 40G QSFP+ | 1100 W AC | 675 W | 472 | 351.19 |

The C9300LM four (`-4Y`, 25G uplinks, PWR-C6 supplies) are a separate family with a footnote of
their own - "C9300LM models use different power supplies" - and stay for another run.

## Four things the SKU name does not tell you

- **`505 W` is not a budget of 505 W by design; it is what one 715 W supply has left.** 24 x 30 W =
  720 W, so the box in the crate lights **16** of 24 ports at 30 W, and the 48P the same 16 of 48.
  Table 13 states the fix in Cisco's own words: a 24-port needs "1 PWR-C1-1100WAC-P or 2
  PWR-C1-715WAC-P", a 48-port needs "2 PWR-C1-1100WAC-P or 1 PWR-C1-1100WAC-P and 1
  PWR-C1-715WAC-P".
- **The `F` buys headroom, not a budget.** The 48PF reads 890 W from its default 1100 W supply while
  the 48P reaches 1440 W (its port ceiling) as soon as an 1100 W unit is fitted as the *second*
  supply. 890 W is 29 ports at 30 W; a second 350 W supply lifts it to 1240 W, a 715 W one to the
  1440 W ceiling.
- **The `-2Q` twin gives up PoE for its uplinks.** 722 W against 880 W on the same single 1100 W
  supply, and 1072 against 1230 W with a 350 W secondary: two 40G QSFP+ cages reserve 158 W more of
  the supply than four SFP+ cages. The capacity columns move the other way (+80 Gbps), so there is
  no free version of this choice.
- **The `-4G` cages are SFP, not SFP+.** The HIG's Table 2 row for the C9300L-48PF-4G says "4x1 GE
  SFP+ fixed uplink ports", which is not a thing - SFP+ is the 10G cage, and the 4G SKUs ship 1G
  cages that take no 10G optic. The data sheet's "4x 1G fixed uplinks" is followed; the typo is
  recorded in that spec's notes rather than copied into its port list.

## The stacking column is a checksum

Every one of the fourteen rows in Table 9 satisfies `stacked = standalone + 320`, and 320 Gbps is
exactly the StackWise-320 fabric in Table 5. That is a cheap way to check a transcription: 48T-4G is
104 and 424, 24UXG-2Q is 352 and 672, and it holds to the last digit. StackWise-320 takes eight
members with C9300L-STACK-KIT or C9300L-STACK-KIT2, and a 9300L stack will not take a C9300 or a
C9300X member at all - the opposite of the 9300/9300X pair, which mix at 480 Gbps. No StackPower
either: Table 1 prints "Cisco StackPower: no" for the 9300L row and the StackPower section says it
"is supported only on the models with a modular uplink stack - C9300 and C9300X SKUs".

## The eight (and twelve) mGig ports are placed nowhere, so they are declared as 1G

The two UXG pairs are the interesting ones. `C9300L-24UXG-4X` is "24 port Cisco UPOE, **8 ports
Multigigabit** (10G/5G/2.5G/1G/100M) + **16 ports 1G** (1G/100M/10M)" and the 48UXG is the 12 + 36
version of the same sentence. Which eight? Which twelve? Every document that carries the SKU gives
the split as a **count**:

| Source | What it says about the split |
| --- | --- |
| Data sheet Table 2 | "8 ports Multigigabit ... + 16 ports 1G", no positions |
| HIG Product Overview Table 2 | "16 10/100/1000 Mbps and 8 Multigigabit", no positions |
| HIG front-panel figure | Figure 4 is the **48P-4X**, not this SKU; the 9300L figure legend names no ranges |
| Architecture white paper Figure 10 + "Highlights" | "16x 10M, 100M or 1G and 8x 100M, 1G, 2.5G, 5G, or 10G", no positions |
| Release notes Table 3 | repeats the data sheet sentence |
| Product page | "8-port 10GBASE-T, 10G/5G/2.5G/1G/100M multigigabit, 16-port 1G" |

So the specs declare all 24 (48) downlinks at 1G with the UPOE every one of them takes, and the
mGig ports are **under-declared instead of placed at a guessed position** - the same treatment
`C9300X-48HXN`'s 8 + 40 split already gets, and the reason the two C9200 PXG SKUs stay out of the
catalogue entirely.

That the eight are real is not in doubt, and the data sheet's own bandwidth column proves it:

- 24UXG-4X: 272 Gbps = 16x1x2 + **8x10x2** + 4x10x2
- 24UXG-2Q: 352 Gbps = 16x1x2 + **8x10x2** + 2x40x2
- 48UXG-4X: 392 Gbps = 36x1x2 + **12x10x2** + 4x10x2
- 48UXG-2Q: 472 Gbps = 36x1x2 + **12x10x2** + 2x40x2

Nothing else closes those four numbers. Unblock: a Cisco port-layout table, or a `show interfaces
status` capture from a shipping 24UXG/48UXG showing which port numbers report 2500/5000/10000.

## One conflict worth naming: "9300L does not support Multigigabit"

The IOS XE 17.13 interface guide's Multigigabit section carries the note *"Cisco Catalyst 9300L
Series Switches do not support Multigigabit Ethernet"*, and the same guide's mGig switch list
includes `C9300L-24UXG-2Q`. Both cannot be true. The note is right about twelve of the fourteen
9300L SKUs - which have no mGig ports at all - and wrong about the two UXG SKUs, which are sold on
having them. Documented rather than resolved: the specs follow the data sheet, the HIG, the white
paper and the orderable part numbers (`C9300L-24UXG-4X-A`/`-E`, whose description reads "8XmGig
(100M/1G/2.5G/5G/10G) + 16x 10M/100M/1G copper").

## The one number that does not close: 30 ports at 60 W

Table 11 credits a 48-port UPOE switch with 2x PWR-C1-1100WAC-P for "Cisco UPOE (60W per port) and
IEEE 802.3bt Type 3 on ... up to 30 ports". Table 4 gives that same pair **1775 W** of available PoE,
and 30 x 60 = 1800 W. The 48UXG is therefore modelled at the printed 1775 W (29 ports at 60 W), with
the one-port gap named in the spec rather than rounded in either direction. Its ladder is 675 W /
1025 W / 1390 W / 1775 W as the second supply goes 350 / 715 / 1100 W - i.e. 11 / 17 / 23 / 29 ports
at 60 W, never 48.

## Sources

- [Catalyst 9300 Series data sheet](https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9300-series-switches/nb-06-cat9300-ser-data-sheet-cte-en.html) (HTML) and [PDF](https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9300-series-switches/nb-06-cat9300-ser-data-sheet-cte-en.pdf) - Table 1 family matrix, Table 2 configurations, Table 4 available PoE, Table 5 stacking, Table 9 bandwidth, Table 11/13 power-supply requirements for a given PoE load.
- [Catalyst 9300 Hardware Installation Guide - Product Overview](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/hardware/install/b_c9300_hig/Product-overview.html) - Table 2 model descriptions, front-panel components, "PoE, PoE+, Cisco UPOE and Cisco UPOE+ Ports" (60 W UPOE, 90 W UPOE+), StackWise-320.
- [Catalyst 9300 Architecture White Paper](https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9300-series-switches/nb-06-cat9300-architecture-cte-en.pdf) - fixed-uplink board breakdown per UXG SKU, Figure 10, two PSU bays, StackWise-320 slots.
- [Catalyst 9300 Interface and Hardware Components Guide, IOS XE 17.13](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-13/configuration_guide/int_hw/b_1713_int_and_hw_9300_cg/configuring_interface_characteristics.html) - fixed uplinks in module 1 (`Fo1/1/1`, `Fo1/1/2`), the mGig note quoted above, 16.12.2 breakout on the -2Q pair.
- [Catalyst 9300/X/L-M installation guide (Meraki)](https://documentation.meraki.com/Switching/Cloud_Management_with_IOS_XE/Install_and_Get_Started/Catalyst_9300%2F%2FX%2F%2FL-M_Series_Installation_Guide) - an independent PoE table for the -M twins: 880 W, 675 W, 890 W, 505 W, and the 24UXG-2Q's 722 W absent because that SKU is not sold in Meraki mode.
