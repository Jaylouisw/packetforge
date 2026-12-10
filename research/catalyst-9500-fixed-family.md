# The Catalyst 9500 sheet names five models; the catalogue had one, numbered wrong

**Why this file.** The Catalyst 9500 data sheet's Table 3 ("Cisco Catalyst 9500 Series
configurations and port density") lists exactly five fixed 9500 models - C9500-32C,
C9500-32QC, C9500-48Y4C, C9500-24Y4C, C9500-16X - and the catalogue held one of them,
C9500-24Y4C. Worse than missing: the one it held named its four 100G cages Hu1/0/1-4, and
Cisco numbers them 25-28 in the release notes, the HIG's Table 11 and the NetBox device-type
library. A cable placed in Hu1/0/1 on a 24Y4C lands on a 25G cage. This file records the
census of all five, the numbering the documents actually print, and the two figures that are
printed for the wrong build.

## The five, as data sheet Table 3 and HIG Table 1 print them

| SKU | Downlinks | Fixed uplinks | Default/fitted PSU | Gbps | Mpps | BTU/hr | ~W |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C9500-32C | 32x 40/100G QSFP28 | none (all 32 are both) | C9K-PWR-1600WAC-R | 6,400 | 2,000 | 3,631 | 1,064 |
| C9500-32QC | 32x 40G QSFP28, 16 of them 100G | none | C9K-PWR-650WAC-R | 3,200 | 1,000 | 1,815 | 532 |
| C9500-48Y4C | 48x 1/10/25G SFP28 | 4x 40/100G QSFP28 | C9K-PWR-650WAC-R | 3,200 | 1,000 | 1,856 | 544 |
| C9500-24Y4C | 24x 1/10/25G SFP28 | 4x 40/100G QSFP28 | C9K-PWR-650WAC-R | 3,200 | 1,000 | 1,454 | 426 |
| C9500-16X | 16x 1/10G SFP/SFP+ | network module slot | PWR-C4-950WAC-R | 480 | 360 | 941 / 904 | 276 / 265 |

The wattage column is Table 13 read through its own footnote, "1000 BTU/hr = 293 W". For the
16X the two figures are the sheet's two printed rows, "with 10G NM" and "with 40G NM" - there is
no row for the bare chassis, which is why devices/cisco/c9500-16x.json declares no fabric: 480
Gbps is 24x 10G full duplex, and 360 Mpps is 24x 14.88 Mpps at 64-byte frames, so both numbers
describe the box *with* the eight-port network module fitted. The switch ships with a blank
module in that slot (HIG: "The switch can operate without a network module, but a blank module
... is available"), so the spec is the sixteen downlinks.

## The 12Q / 24Q / 40X are not missing, they are end of sale

The data sheet's own revision table carries the line "Removed references to C9500-12Q/24Q/40X as
the switch models are end of sale", December 12, 2024. HIG Table 1 still lists them in the base
PIDs, but no current data sheet row does. They stay out of the catalogue until one of them is
asked for, and HIG Table 1 is where its port list would come from: 12Q is 12x 40G QSFP+, 24Q is
24x 40G QSFP+, 40X is 40x 10G SFP/SFP+ with the same network-module slot as the 16X.

## Port numbering: five different conventions on one data sheet

- **C9500-32C** - Hu1/0/1-32, and every one of them is both a 100G and a 40G port. HIG Table 10:
  "100G native ports 1-32 / 40G native ports 1-32".
- **C9500-32QC** - the 40G faces are Fo1/0/1-32; HIG Table 10 prints "100G native ports 33-48",
  but the 17.16 interface guide's worked example configures 100G on FortyGigabitEthernet1/0/15
  and states the rule in words: "Insert the 100G QSFP28 module only in the odd-numbered ports
  (1 to 31) on the upper row." The spec therefore keeps the 32 Fo names and gives the odd ports
  speedCaps [40000, 100000], the even ones [40000]. 16 x 100G x 2 = 3.2 Tbps is exactly the
  capacity Table 16 prints, which is the arithmetic check that the sixteen are the odd ones.
- **C9500-48Y4C** - Twe1/0/1-48 downlinks, Hu1/0/49-52 uplinks (HIG Table 12, and the release
  notes' own limitation text: "Autonegotiation is not supported on HundredGigabitEthernet1/0/49 to
  HundredGigabitEthernet1/0/52 uplink ports of the C9500-48Y4C models").
- **C9500-24Y4C** - Twe1/0/1-24, Hu1/0/25-28; the same release-notes sentence names 1/0/25 to
  1/0/28 for this SKU. The four uplinks are not a separate module, so they do not restart at 1.
- **C9500-16X** - Te1/0/1-16; the network module's ports are the only ones that would live in
  module 1, and the spec leaves the slot empty rather than inventing their names.

## Breakout is a 32C-only feature, and only on 24 of its 32 ports

HIG, "Support for Breakout Cables": "On Cisco Catalyst 9500 Series High Performance Switches,
breakout cables are supported only on the C9500-32C model." And on the 32C: "Every 4th port ...
does not support breakout due to ASIC limitation. Port numbers 4, 8, 12, 16, 20, 24, 28 and 32 do
not support breakout." That is 24 ports x 4 = 96, which is the "10G port density with breakout
cable: 96" cell Table 3 prints. A broken-out port changes the name shape, not just the count:
Hu1/0/2 becomes Hu1/0/2/1 through Hu1/0/2/4.

## Power: two of the five cannot take a 650 W supply at all

HIG Table 10 and data sheet Table 14 agree, and they split the family three ways: the 32C takes
only the 1600 W AC/DC pair, the 16X only PWR-C4-950WAC-R/950WDC-R, and the three 650 W models
(32QC, 48Y4C, 24Y4C) take C9K-PWR-650WAC-R, C9K-PWR-650WACL-R or C9K-PWR-930WDC-R. The HIG adds
a caution that is a fact about the hardware rather than an installation tip: in Europe a single
C9K-PWR-650WACL-R in a 24Y4C, 48Y4C or 32QC "can result in unpredictable operation", so that
supply is dual-only there.

No member of the family has a PoE row. All five are fibre-only fixed core/aggregation switches,
which is why none of the four new specs declares poe-pse, 802.3af, 802.3at or 802.3bt.

## StackWise Virtual, not stacking

Data sheet Table 1 prints "Cisco StackWise Virtual: Yes (StackWise Virtual Link)" for both the
9500 and 9500X columns, and the revision history records "StackWise Virtual extended to all
Catalyst 9500 platforms" in the March 31, 2018 revision. There is no StackWise cable stacking on
this family - the two chassis are joined by 100G SVL ports, which is why the C9500-48Y4C SD-WAN
Cloud OnRamp guide defaults its SVL pair to Hu1/0/49-Hu1/0/50.

## Sources

- Data sheet (HTML): https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9500-series-switches/nb-06-cat9500-ser-data-sheet-cte-en.html
- Data sheet (PDF, 54 pp.): https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9500-series-switches/nb-06-cat9500-ser-data-sheet-cte-en.pdf
- HIG, Product Overview: https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/hardware/install/b_catalyst_9500_hig/9500_product-overview.html
- HIG (PDF): https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/hardware/install/b_catalyst_9500_hig.pdf
- Interface and Hardware Components Configuration Guide 17.16 (32QC 100G mode): https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/17-16/configuration_guide/int_hw/b_1716_int_and_hw_9500_cg/configuring_interface_characteristics.pdf
- Release notes 17.9, Limitations and Restrictions (uplink numbering): https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/17-9/release_notes/ol-17-9-9500/limitations_and_restrictions.html
