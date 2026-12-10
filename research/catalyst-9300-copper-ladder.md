# The Catalyst 9300 copper ladder: eleven SKUs, and one data-sheet row printed twice

**Why this file.** The catalogue held three base Catalyst 9300 models (`C9300-24T`, `C9300-48P`,
`C9300-24UX`) picked from the family years apart, so the ladder a buyer actually chooses from -
`24T/48T`, `24P/48P`, `24U/48U/24UB/48UB`, `24UX/24UXB/48UXM/48UN`, `24H/48H` - was two-thirds
absent while the 9200 table next door had been complete since #2295. This records the census that
closed it, and the one place where two Cisco documents do not agree.

## The ladder as data sheet Table 1 prints it

| SKU | Downlinks | PSU default | Available PoE (default) | Gbps | Mpps |
| --- | --- | --- | --- | --- | --- |
| C9300-24T | 24 ports data | 350W AC | none | 208 | 154.76 |
| C9300-48T | 48 ports data | 350W AC | none | 256 | 190.47 |
| C9300-24P | 24 ports PoE+ | 715W AC | 445 W | 208 | 154.76 |
| C9300-48P | 48 ports PoE+ | 715W AC | 437 W | 256 | 190.47 |
| C9300-24U | 24 ports Cisco UPOE | 1100W AC | 830 W | 208 | 154.76 |
| C9300-48U | 48 ports Cisco UPOE | 1100W AC | 822 W | 256 | 190.48 |
| C9300-24UB | 24 ports Cisco UPOE | 1100W AC | 830 W | 208 | 154.76 |
| C9300-48UB | 48 ports Cisco UPOE | 1100W AC | 822 W | 256 | 190.48 |
| C9300-24UX | 24 ports Multigigabit UPOE | 1100W AC | 560 W | 640 | 476.19 |
| C9300-24UXB | 24 ports Multigigabit UPOE | 1100W AC | 560 W | 640 | 476.19 |
| C9300-48UXM | 36x 2.5G + 12x mGig UPOE | 1100W AC | 490 W | 580 | 431.54 |
| C9300-48UN | 48 ports 5G mGig UPOE | 1100W AC | 645 W | 640 | 476.19 |
| C9300-24H | 24 ports UPOE+ (90 W) | 1100W AC | 830 W | 208 | 154.76 |
| C9300-48H | 48 ports UPOE+ (90 W) | 1100W AC | 822 W | 256 | 190.48 |

Three things the SKU name does not tell you:

- **The B suffix buys no port and no watt.** `24UB`/`48UB`/`24UXB` are buffer-and-scale twins of
  `24U`/`48U`/`24UX`: same downlink count, same PoE budget, same switching capacity in Table 9, and
  the HIG's only distinguishing words are "that provide deep buffers and higher scale". Buffer depth
  is not something this catalogue models, so the specs differ in their notes alone.
- **The P and the U are not a wattage ladder over the same port count.** The 24P's default is 445 W
  on a 715 W supply and the 48P's is 437 W on the same supply; the 24U's is 830 W on a 1100 W one.
  An operator who reads "24P = 24 x 30 W = 720 W" gets 445 W out of the box.
- **`C9300-24U` prints a row where a bigger secondary yields less PoE**: `830W 1180W 1152W 1440W*`,
  the 715 W column below the 350 W one. It is the only such row in Table 2; recorded, not "fixed".

## The 48UXM is 36 + 12, and the positions are stated

The data sheet calls it "36 ports 100M/1G/2.5G + 12 ports Multigigabit (10G/5G/2.5G/1G/100M)"
without saying *where*, which is exactly the hole that keeps the 9200 PXG pair out of the catalogue.
The 9300 hardware installation guide closes it: Figure 2, "C9300-48UXM Switch Front Panel", legend
item 5 - **"Ports 1-36 of 100 M/1000 M/2.5 GE and ports 37-48 of 100 M/1000 M/2.5 GE/5 GE/10 GE."**
The architecture white paper says the same split, and Table 9's 580 Gbps only closes as
36x2.5x2 + 12x10x2 + 8x10x2 (downlinks plus the eight fitted uplinks).

The same arithmetic rules on the 48UN: 640 Gbps = 48x5x2 + 8x10x2, so all 48 downlinks are 5G - not
the "12 Multigigabit and 36 2.5 Gbps" its HIG row claims.

## Where the documents disagree: 490 W and 645 W, or 610 W and 490 W

| Source | 48UXM | 48UN |
| --- | --- | --- |
| Data sheet Table 2 (default `PWR-C1-1100WAC-P`) | 490 W (840 W with a 350 W secondary) | 645 W (995 W) |
| HIG Product Overview Table 1 | 610 W | 490 W |
| Meraki 9300-M datasheet, the `-M` twins | 490 W then 840 W | 645 W then 995 W |

The `-M` twins reproduce the data sheet row for row, including the secondary columns, so two
independent documents outvote one. The HIG row is also *self-evidently* transposed: it gives the
48UN the 36+12 port split that belongs to the 48UXM. The specs here carry the data sheet figures and
say so in a note. Unblock for anyone who needs the HIG number settled: a `show power inline` capture
from a shipping 48UXM or 48UN.

## Sources

- [Catalyst 9300 Series data sheet](https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9300-series-switches/nb-06-cat9300-ser-data-sheet-cte-en.html) (HTML) and [PDF](https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9300-series-switches/nb-06-cat9300-ser-data-sheet-cte-en.pdf) - Table 1 configurations, Table 2 available PoE, Table 3 network modules, Table 5 stacking, Table 9 bandwidth.
- [Catalyst 9300 Hardware Installation Guide - Product Overview](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/hardware/install/b_c9300_hig/Product-overview.html) - Table 1 model descriptions, Figure 2 front panel legend, "Multigigabit Ethernet Ports".
- [Catalyst 9300 Architecture White Paper](https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9300-series-switches/nb-06-cat9300-architecture-cte-en.pdf) - per-SKU ASIC and port breakdowns.
- [Catalyst 9300-M datasheet](https://documentation.meraki.com/Switching/Cloud_Management_with_IOS_XE/Product_Information/Overviews_and_Datasheets/Catalyst_9300-M_Datasheet) - independent PoE table for the `-M` twins.
