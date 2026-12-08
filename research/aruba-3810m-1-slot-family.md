# The 3810M one-slot chassis: five panels, one empty slot each

**Question (two, narrow).** The catalogue carried the 3810M 16SFP+ 2-slot (JL075A) and the figures
HPE prints as builds (JL428A, JL429A, JL430A), but not the four plain one-slot SKUs the family is
built on: JL071A, JL072A, JL073A, JL076A. What is on each switched panel, what does the empty module
slot change, and what is the PoE ceiling on the two PoE+ boxes?

**Verdict: 24 / 48 / 24 / 40+8 copper ports, no cages in the slot on any of them, and 370 W of PoE
on a single supply for the two PoE+ chassis.** While settling that, the bare JL074A spec turned out
to carry four cages it does not ship with; that is corrected in the same change.

## Evidence

| Source | Says |
| --- | --- |
| [Aruba 3810M Switch Series QuickSpecs, c04843019](https://support.hpe.com/hpesc/public/api/document/c04843019), Technical Specifications p.20 (JL071A), p.22 (JL072A), p.24 (JL073A), p.26 (JL074A), p.30 (JL076A) | Each block opens with *"Included accessories - 1 Aruba 3810 Switch Fan Tray (JL088A)"*, then *"1 open module slot"* and *"Supports a maximum of 4 SFP+ ports or 1 40GbE ports"* (JL071A, JL073A) or *"or 2 40GbE ports"* (JL072A, JL074A, JL076A), "with optional module". Copper counts: 24, 48, 24, 48, 40 plus *"8 RJ-45 HPE Smart Rate Multi-Gigabit ports (100M, 1/2.5/5GBASE-T and 10GBASE-T)"*. |
| Same document, electrical pages p.21 / p.23 / p.25 / p.27 / p.31 | JL071A and JL072A: *"PoE Power (Max Possible) N/A"* (non-PoE). JL073A: 840 W, Max/Idle 95W/82W, heat 395.56 BTU. JL074A: 1440 W. JL076A: 1440 W, Max/Idle 190W/158W, heat 719.51 BTU. |
| [Aruba 3810M Installation and Getting Started Guide](https://gzhls.at/blob/ldb/7/5/b/d/a34da532b73dac1371b1b20e1b1db4d5ca21.pdf) (mirror), Table 4 Network Ports | Counts the same panels: JL071A 24 non-PoE RJ-45, JL072A 48 non-PoE, JL073A 24 PoE/PoE+, JL074A 48 PoE/PoE+, JL076A 40 PoE/PoE+ plus 8 SmartRate; every SFP+ and 40G column blank. |
| Same guide, Table 10 Switch Module/Support Matrix | *"JL071A ... JL078A Yes / JL079A No / JL083A Yes"*, *"JL072A ... Yes / Yes / Yes"*, *"JL073A ... Yes / No / Yes"*, *"JL074A ... Yes / Yes / Yes"*, *"JL076A ... Yes / Yes / Yes"*; and *"The unsupported modules are mechanically prevented from installing into unsupported slots."* |
| Same guide, Power Supplies | *"Aruba X371 12VDC 250W ... (JL085A) - A 250 watt power supply for the non-PoE switches. This power supply does not provide any PoE power, and is keyed so that it will not fit into the power supply slots of 3810M PoE+ switches."* / *"X372 54VDC 680W ... (JL086A) - ... offers up to 370 watts of PoE+ power"* / *"X372 54VDC 1050W ... (JL087A) - ... offers up to 740 watts of PoE+ power"*. |
| Same guide, PoE+ operation | *"Aruba 3810M 24G PoE+ 1-slot Switch (JL073A), Aruba 3810M 48G PoE+ 1-slot Switch (JL074A) and Aruba 3810M 40G 8 HPE Smart Rate PoE+ 1-slot Switch (JL076A) switches are IEEE 802.3at standard compliant and provide up to 30W per port"*. |
| Same guide, Table 5 Optional Network Connectivity | *"Smart Rate 1/2.5/5/10 Gbps - Smart Rate - Copper (twisted pair) - RJ-45"*, which is the ladder the eight multi-gigabit sockets carry. |

## The slot ships empty, so nothing is modelled in it

The instinct that produced the JL430A spec - read the accessories list, model what is in the box -
applies here in the negative direction: the accessories list is one fan tray, and the module is a
separate purchase. Four SKUs therefore carry no `A1`-`A4`, and the two 40GbE ceilings in the
QuickSpecs are explained by Table 10 rather than contradicted by it: JL071A and JL073A refuse the
2-port JL079A, so their one slot holds one JL078A and the ceiling is "1 40GbE port"; JL072A and
JL076A accept it, and their ceiling is "2". A spec that modelled four JL083A cages on all five would
be offering a purchase the buyer never made - the same defect class as an empty array that should be
non-empty, and just as invisible until someone tries to cable it.

## The JL074A correction

`devices/aruba/3810m-48g-poe-1-slot.json` used to declare 48 copper ports plus `A1`-`A4`. The
JL074A block says *"1 open module slot"* and ships only the fan tray, so those four cages were a
module nobody bought. They are real cages - on the **build** SKUs: JL428A and JL429A are the JL074A
with a JL083A already in the slot (ordering rule p.14, *"std 1 // max 1 ... min 0 / max 0"*), and
both keep their 52-port panels. Removing them from the bare chassis is what makes "48G PoE+ 1-slot"
and "48G PoE+ 4SFP+ 680W" two different switches in the catalogue, which is what they are in a
warehouse.

## PoE: 370 W, the single-supply figure

Both PoE+ chassis have two supply slots and ship with neither filled (*"1 minimum power supply
required (ordered separately)"*). The electrical pages print 840 W (JL073A) and 1440 W (JL076A) as
*"Max Possible"*; the footnote on those pages reads *"Switch + 2 power supplies + one JL083A
Uplink"*, so both figures are two-supply ceilings. For JL073A, 840 W is also more than a pair of
680 W supplies can deliver (2 x 370 W = 740 W), so that ceiling needs two JL087A - the arithmetic
rules out the smaller pair. Consistent with JL074A, JL428A and JL429A, the specs record the single
680 W figure, 370 W, and name the two-supply maximum in the note.

The 840/1440 values were read by word coordinates off the rendered page rather than from the flat
text stream, because the same table interleaves three column groups on the page and, in the
JL428A/JL429A blocks, prints the JL430A numbers verbatim.

## The one inferred field

The eight Smart Rate sockets on the JL076A are modelled as `41`-`48`. Their *count* (8), *speed
ladder* (100M/1G/2.5G/5G/10GBASE-T, no 10M) and *PoE* are quoted from the vendor; the *labels* are
the physical continuation of a 48-socket panel. No text-extractable vendor document prints them -
the *"Ports 1 - 8 support MACSec"* phrase in the I/O row is the 4-port Smart Rate module's sentence
carried over, exactly the way the JL428A/JL429A blocks carry the JL430A power table. If a lab ever
finds ArubaOS-Switch refusing `interface 41` on that model, this label range is the field to fix and
nothing else in the spec moves.

## What changed

* `devices/aruba/3810m-24g-1-slot.json` - new, JL071A, 24 copper ports, no PoE.
* `devices/aruba/3810m-48g-1-slot.json` - new, JL072A, 48 copper ports, no PoE.
* `devices/aruba/3810m-24g-poe-1-slot.json` - new, JL073A, 24 PoE+ ports, `poe.budgetW` 370.
* `devices/aruba/3810m-40g-8sr-poe-1-slot.json` - new, JL076A, 40 PoE+ plus 8 Smart Rate ports,
  `poe.budgetW` 370.
* `devices/aruba/3810m-48g-poe-1-slot.json` - corrected: the bare JL074A is 48 ports, not 52.
* `test/aruba-3810m-1-slot-family.test.js` - 77 assertions: port counts and names, the empty slot,
  both speed ladders, the CLI accepting `speed 100`/`2500`/`5000` on the right ports and refusing
  them on the wrong ones, PoE presence and budget, and the JL428A/JL429A panels staying at 52.

## Left alone

* The uplink modules themselves (JL078A, JL079A, JL081A, JL083A) are not separate catalogue entries;
  a lab that buys one is modelling a build, and the builds HPE sells as SKUs are already there.
* Non-PoE chassis take the JL085A only; a spec for the supply is out of scope for a switch.
* The four new specs declare no per-port `poeOut`, which is the family convention: the `poe` block
  carries the budget and the engine infers the per-port ceiling. That is the same shape as JL074A,
  JL428A, JL429A and JL430A, and it does mean `show power inline` reports the inferred 802.3af
  ceiling rather than 30 W per port. Changing that is an engine/catalogue decision for all five
  at once, not one SKU at a time.
