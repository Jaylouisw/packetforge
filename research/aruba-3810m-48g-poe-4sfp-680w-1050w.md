# The Aruba 3810M 48G PoE+ 4SFP+ builds (JL428A, JL429A): two questions the QuickSpecs answers badly

**Question.** The catalogue had the bare `3810M 48G PoE+ 1-slot` (JL074A) and, after the last sweep,
the `24SFP+ 250W` build (JL430A). Next in the same family are the two 48-port PoE+ builds HPE sells as
the *3810M 48G PoE+ 4SFP+ 680W* (JL428A) and *1050W* (JL429A). Two things were unresolved: does the
included module leave a free slot, and **what is the PoE budget**, given that the QuickSpecs electrical
page prints `N/A` for both while the row above it belongs to a different switch.

**Verdict.** Both are JL074A chassis with the single module slot already full (a JL083A, four cages)
and one X372 supply. The PoE budget is **370 W for JL428A** (one JL086A 680 W) and **740 W for JL429A**
(one JL087A 1050 W) - not from the QuickSpecs table, which is corrupt for these two SKUs, but from the
Installation and Getting Started Guide's Power Supplies section, which states the per-supply figures in
prose.

## Evidence

| Source | Says |
| --- | --- |
| [Aruba 3810M Switch Series QuickSpecs, c04843019](https://support.hpe.com/hpesc/public/api/document/c04843019), Technical Specifications p.32 (JL428A) / p.34 (JL429A) | Included accessories: *"1 Aruba 3810M 48G PoE+ 1-slot Switch (JL074A); 1 Aruba X372 54VDC 680W Power Supply (JL086A)"* (1050W / JL087A on the JL429A page); *"1 Aruba 3810M 4SFP+ Module (JL083A); 1 Aruba 3810 Switch Fan Tray (JL088A)"*. |
| Same document, Configuration Information p.14, Uplink Modules | *"JL428A, JL429A Only System (std 1 // max 1) User Selection (min 0 / max 0) per Chassis"* - one module standard, one maximum, zero more may be ordered. |
| Same document, Supply rule p.15 | *"For JL428A, JL429A, JL430A System (std 1 // max=2) User Selection (min 0 / max=1) per Switch"* - ships one supply of two slots, so a second may be added. |
| [3810M Installation and Getting Started Guide](https://gzhls.at/blob/ldb/7/5/b/d/a34da532b73dac1371b1b20e1b1db4d5ca21.pdf) (mirror of the HPE PDF), "Power Supplies", p.20-21 | *"Aruba X372 54VDC 680W 100-240VAC Power Supply (JL086A)... This power supply offers up to 370 watts of PoE+ power"*; *"Aruba X372 54VDC 1050W 110-240VAC Power Supply (JL087A)... offers up to 740 watts of PoE+ power"*; both *"keyed so that [they do] not fit into the power supply slots of non-PoE+ 3810M switches"*. |
| Same guide, Table 10 *Switch Module/Support Matrix* | The JL074A takes the JL083A (and refuses JL079A); *"The unsupported modules are mechanically prevented from installing into unsupported slots."* |

## The electrical page for these two SKUs is a copy of the JL430A page

Page 33 of the QuickSpecs (JL428A) and page 35 (JL429A) print, byte for byte, the same block:

```
Voltage                  JL085A PSU: 100-127/200-240 VAC
Current                  JL085A PSU (Each): 1A/0.5A
Max/Idle Power Rating    70W/55W
Secondary PSU Adder      10W
Maximum Heat             310.31
PoE Power (Max Possible) N/A
```

That is the JL430A row: JL085A is the **250 W 12 V system supply for the non-PoE fibre boxes**, and 70 W
is a 24-cage SFP+ switch. A 48-port PoE+ chassis with a 680 W (or 1050 W) supply cannot draw 70 W, cannot
dissipate 310 BTU at full PoE load, and cannot have a PoE budget of `N/A` - 48 ports of 802.3at is the
whole point of the SKU. The text layer is not at fault: `pdftotext -layout` and a coordinate-level
extraction (PyMuPDF words, x/y) both put `N/A` in the value column on the `PoE Power (Max Possible)` row,
and the page is identical on both SKUs. So the table is wrong, not merely mis-columned - which is why the
earlier run stopped instead of reading a number out of it.

The per-supply prose in the Installation Guide is the surviving statement of the same fact, and it agrees
with the value already recorded for the bare JL074A (370 W on one 680 W supply, 740 W on one 1050 W, the
1440 W series maximum on two 1050 W supplies). The single-supplied figure is recorded for both builds,
matching the JL074A entry, because that is what the box ships with.

## The slot rule, same shape as JL430A

The I/O paragraph on both pages still reads *"1 open module slot"*, carried over from the bare JL074A
row, and even repeats the two-slot sentence *"Supports a maximum of 4 SFP+ ports or 2 40GbE ports"*.
The ordering rule is decisive: for JL428A/JL429A the uplink selection is *std 1 // max 1*, *min 0 / max 0*
more. One module ships, one is the maximum, so the slot is full - a spec that offered a free slot would
let a lab order a module the hardware refuses. `A1-A4` are modelled, no `B` group, no fifth cage.

## What was changed

* `devices/aruba/3810m-48g-poe-4sfp-680w.json` - new: 48 RJ-45 1G PoE+ ports (1-48) plus `A1-A4` SFP+
  cages at 100M/1G/10G (the JL083A is the *"4-port 100M/1G/10G SFP+ MACsec Module"*), `aliases: ["JL428A"]`,
  `poe.budgetW: 370` with the Install Guide as its `sourceUrl`.
* `devices/aruba/3810m-48g-poe-4sfp-1050w.json` - new: same census, `aliases: ["JL429A"]`,
  `poe.budgetW: 740`.
* `test/aruba-3810m-48g-poe-4sfp.test.js` - 38 assertions across both SKUs: 52 ports, 1-48 contiguous
  copper RJ-45 at 1G, exactly four cages named A1-A4 on the module, no `B` group and no 49th port, the
  100M/1G/10G ladder on the cages, the recorded budget reaching `sw.poeBudget`, and the CLI accepting
  `speed 100` on copper and `speed 10000` on a cage.

## Left alone

* **The JL428A/JL429A electrical pages** - left as published in the source; the spec's `notes` records
  that they are a copy of the JL430A block so the next reader does not "correct" the budget downward to
  `N/A`.
* **JL071A, JL072A, JL073A, JL076A** - the remaining 3810M chassis, each a one-slot fixed panel; they
  need only their own port rows, not a module census.
* **JL074A's own A1-A4** - that spec models the *optional* 4-port 10G module, which is the right shape
  for a bare chassis whose module is chosen at order time; the builds here model the JL083A HPE ships.
