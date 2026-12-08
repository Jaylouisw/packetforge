# The 2930M family: six panels, one empty uplink slot each

**Question.** The catalogue carried the whole 2930F family and the 3810M one-slot chassis, but not a
single 2930M - the stackable ArubaOS-Switch box the 3810M is built on top of. What is on each of the
six plain SKUs (JL319A-JL324A), what does the empty module slot change, and what PoE figure does a
buyer actually get when the supplies are ordered separately?

**Verdict: 28 / 28 / 52 / 52 / 52 / 24 socket positions, four of them combo pairs on every panel but
the JL324A; no cage in the slot on any of them; 370 W and 740 W of PoE on a single supply.** The six
specs and `test/aruba-2930m-family.test.js` are in the same change.

## Evidence

| Source | Says |
| --- | --- |
| [HPE Aruba Networking 2930M QuickSpecs, a00004551enw](https://support.hpe.com/hpesc/public/api/document/a00004551enw) rev 28, Technical Specifications p.17 | JL319A: *"20 Autosensing 10/100/1000 ports ... 4 Combo 10/100/1000BASE-T or 100/1000Mbps SFP Ports"*; *"1 Uplink Slot / 1 Stacking Module Slot / 2 Power Supply Slots (power supplies not included)"*; electrical p.18 *"PoE Power(Max Possible) N/A"*. |
| Same, p.18-19 | JL320A: *"20 Autosensing 10/100/1000 ports (... IEEE 802.3at PoE+) ... 4 Combo 10/100/1000BASE-T PoE+ or 100/1000Mbps SFP Ports"*; *"PoE Power (Max Possible) 840 Watts"*; PSU rating *"JL086A PSU (each): 450W / JL087A PSU (each): 810W"*. |
| Same, p.20 | JL321A: *"44 Autosensing 10/100/1000 ports ... 4 Combo ..."*, PoE N/A. |
| Same, p.21-22 | JL322A: *"44 ... PoE+ ... 4 Combo ... PoE+ ..."*; *"PoE Power (Max Possible) 1440 Watts"*; PSU 470 W / 860 W each. |
| Same, p.24-25 | JL323A: *"36 Autosensing 10/100/1000 ports (... PoE+) ... 4 Combo ... PoE+ ... 8 802.3bz 100M, 1/2.5/5GBASE-T and 10GBASE-T copper PoE+ ports"*; *"PoE Power (Max Possible) 1440 Watts"*; PSU 538 W / 941 W each. |
| Same, p.25-26 | JL324A: *"24 Autosensing 100M, 1/2.5/5GBASE-T ports PoE+"* - no combo block, no 1G-only group; *"PoE Power (Max Possible) 840 Watts"*; PSU 554 W / 957 W each. |
| [Aruba 2930M Installation and Getting Started Guide](https://arubanetworking.hpe.com/techdocs/hardware/switches/2930/IGSG/igsg_2930M.pdf), Table 3 | Counts the same panels: JL319A 20 non-PoE RJ-45 + 4 combo SFP; JL320A 20 PoE + 4 combo PoE+SFP; JL321A 44 + 4; JL322A 44 PoE + 4 combo PoE+SFP; JL323A 36 PoE + 4 combo + 8 Smart Rate; JL324A 24 Smart Rate. Footnotes: *"JL323A and R0M67A Smart Rate ports are 1G/2.5/5G/10G"*, *"JL324A and R0M68A Smart Rate ports are 1G/2.5/5G (no 10G support)"*. |
| Same, Power Supplies | *"Aruba X371 12VDC 250W (JL085A) - a 250 watt power supply for the non-PoE switches ... does not provide any PoE power"*; *"X372 54VDC 680W (JL086A) ... offers up to 370 watts of PoE+ power"*; *"X372 54VDC 1050W (JL087A) ... offers up to 740 watts of PoE power"*. |
| Same, uplink modules | *"The 2930M family of switches features a module slot ... available in three possible options: four Smart Rate, four SFP+, or one QSFP+"* - JL078A / JL081A / JL083A, each a separate purchase. |

## The slot ships empty, so nothing is modelled in it

Every SKU lists *"1 Uplink Slot"* and sells the module separately (*"1 Uplink Slot / 1 Stacking
Module Slot / 2 Power Supply Slots (power supplies not included)"*). The 2930M is the family whose
slot takes three different modules, which is exactly the trap the 3810M JL074A fell into: the panel
you own is the panel that ships. So the six specs carry no `A1`-`A4`, and the 40G in the JL323A's
name is a module option, not a port on the box.

## The combo position is one number, two sockets

Aruba's own answer for the JL322A: *"The 4 combo ports ... will allow you to use the ports as either
100/1000Mbps UTP or SFP ... You can not use the two options at the same time"*, and *"you can use
the 4 combo ports for a total of 48 gigabit switch ports (either RJ45 or SFP, but not both at the
same time for a given port number)"*. One number, two sockets: the RJ-45 half keeps the panel number
and the cage is modelled as `<n>-sfp`, the same shape the 2530-8-PoE+ spec already uses. The cage is
a 100/1000 SFP (`speedCaps` 100 and 1000, never 10G) - *"100/1000Mbps SFP Ports"* is what the I/O row
says, and a 10G SFP+ in a combo cage is a purchase this panel refuses.

## PoE: the single-supply figure, again

Both supplies are ordered separately and both slots are empty in the box, so the *"PoE Power (Max
Possible)"* column is a two-supply ceiling: 840 W on JL320A and JL324A, 1440 W on JL322A and JL323A.
The per-supply figures are in the Installation Guide: one 680 W JL086A *"offers up to 370 watts of
PoE+ power"*, one 1050 W JL087A *"offers up to 740 watts of PoE power"*. The specs record 370 W
(JL320A) and 740 W (JL322A, JL323A) - one supply, the conservative figure, the same rule as JL073A,
JL074A, JL428A, JL429A and JL076A.

The JL324A is the one place the rule and the arithmetic disagree: 24 ports at 30 W is 720 W, and
one JL087A is documented at 740 W, which is more than the panel can draw. Recording 740 W would
print a budget the hardware cannot spend; recording 840 W would be the two-supply ceiling. The spec
records **720 W** - the port count times the vendor's 30 W per port - and its note says so.

## The one inferred field

The *counts*, the *speed ladders* and the *PoE classes* are quoted from the QuickSpecs and the
Installation Guide. The *labels* of the ten positions past the copper block (JL323A 37-48, and the
combo pairs 21-24 / 45-48) are the physical continuation of a panel: Aruba prints the panel as a
picture, not as a port table, and no text-extractable document prints `interface 45` for a 2930M.
The combo pairing rests on the vendor sentence quoted above; the 41-48 range on the JL323A rests on
the panel order (36 copper, then the four combo, then eight Smart Rate) and on the 48-socket count.
If a lab ever finds ArubaOS-Switch numbering the Smart Rate group differently, those eight names are
the field to change and nothing else in the spec moves.

## What changed

* `devices/aruba/2930m-24g-1-slot.json` - new, JL319A, 20 copper + 4 combo, no PoE.
* `devices/aruba/2930m-24g-poe-1-slot.json` - new, JL320A, same panel, PoE+, 370 W.
* `devices/aruba/2930m-48g-1-slot.json` - new, JL321A, 44 copper + 4 combo, no PoE.
* `devices/aruba/2930m-48g-poe-1-slot.json` - new, JL322A, same panel, PoE+, 740 W.
* `devices/aruba/2930m-40g-8sr-poe-1-slot.json` - new, JL323A, 36 copper + 4 combo + 8 Smart Rate
  (100M-10G), PoE+, 740 W.
* `devices/aruba/2930m-24sr-poe-1-slot.json` - new, JL324A, 24 Smart Rate (100M-5G, no 10G), 720 W.
* `test/aruba-2930m-family.test.js` - 94 assertions: socket counts, combo pairing both ways, the
  empty slot, both Smart Rate ladders, PoE presence and per-port class, and the CLI accepting
  `speed 2500`/`5000` on the right port and refusing them on the wrong one.

## The two Class 6 SKUs: the same panels, 60 W sockets, still one supply

**Question.** Aruba sells two 2930M models with IEEE 802.3bt Class 6 - R0M67A (40G 8 HPE Smart Rate)
and R0M68A (24 HPE Smart Rate). They stand next to JL323A and JL324A in every table. Is the panel
the same panel, and what does 60 W per port do to the PoE budget when both supplies are still sold
separately?

**Verdict: the same two panels, the same empty slot, every RJ-45 position rated Class 6 at 60 W,
and 740 W of PoE from the one supply the chassis is documented to spend.** R0M67A is 48 RJ-45
positions (36 copper + 4 combo + 8 Smart Rate to 10G), R0M68A is 24 Smart Rate positions
(100M-5G, no 10G), and the two specs plus `test/aruba-2930m-class6.test.js` are in the same change.

## Evidence

| Source | Says |
| --- | --- |
| [QuickSpecs a00004551enw](https://support.hpe.com/hpesc/public/api/document/a00004551enw) rev 28, p.23-24 | R0M67A: *"36 Autosensing 10/100/1000 ports (... PoE Class 6) ... 4 Combo 10/100/1000BASE-T PoE Class 6 or 100/1000Mbps SFP Ports ... 8 802.3bz 100M, 1/2.5/5GBASE-T and 10GBASE-T PoE Class 6 ports"*; *"1 Uplink Slot / 1 Stacking Module Slot / 2 Power Supply Slots (power supplies not included)"*; electrical *"PoE Power (Max Possible) 1440W"*, PSU 495 W / 855 W each, Idle 90 W. |
| Same, p.27-28 | R0M68A: *"24 Autosensing 100M, 1/2.5/5GBASE-T PoE Class 6 ports"*; same slot list; *"PoE Power (Max Possible) 1440W"*, PSU 513 W / 873 W each, Idle 101 W. |
| Same, p.1-2, 8 | *"new models with industry standard IEEE 802.3bt Class 6 that provide up to 60W of PoE per port"*; *"Models with IEEE 802.3bt Class 6 PoE provides up to 60 W per port"*; PTP is not supported on R0M67A / R0M68A. |
| [Aruba 2930M Installation and Getting Started Guide](https://arubanetworking.hpe.com/techdocs/hardware/switches/2930/IGSG/igsg_2930M.pdf), Table 3 | R0M67A: 36 PoE RJ-45 + 4 combo + 8 Smart Rate; R0M68A: 24 Smart Rate. Footnotes: *"JL323A and R0M67A Smart Rate ports are 1G/2.5/5G/10G"*, *"JL324A and R0M68A Smart Rate ports are 1G/2.5/5G (no 10G support)"*, *"10/100/1000Base-T PoE ports are able to support up to 60W of PoE"*. |
| Same, Power Supplies | One JL087A 1050 W PSU *"offers up to 740 watts of PoE power"*; one JL086A 680 W PSU *"offers up to 370 watts of PoE+ power"*. |
| [ArubaOS-Switch 16.11 Management and Configuration Guide, 802.3bt support](https://arubanetworking.hpe.com/techdocs/AOS-S/16.11/MCG/WC/content/wc/802.htm) | *"The 802.3bt support is available only on two switch models of 2930M, R0M67A and R0M68A"*; *"up to 60W PoE per port (up to 1440W PoE total) ... For 1440W PoE, 2x JL087A ... must be installed"*; dual-signature PD support. |

## The panel is the JL323A / JL324A panel

R0M67A carries the JL323A layout socket for socket: ports 1-36 copper, 37-40 the four combo pairs,
41-48 the eight Smart Rate RJ-45s. R0M68A carries the JL324A layout: 24 Smart Rate RJ-45s and
nothing else. What changed is the class behind every socket - the same position that is PoE+ (30 W)
on JL323A/JL324A is Class 6 (60 W) here - so the counts, the combo pairing and the speed ladders
reuse the reasoning already recorded above, and the photos in the Installation Guide show the same
front panels. The QuickSpecs calls the combo RJ-45 half *"PoE Class 6"* explicitly, so all four
combo sockets source 60 W; the SFP half of each still sources nothing.

## PoE: 1440 W is the two-supply ceiling, 740 W is the box

The arithmetic on these two is the loudest in the family, because 60 W per socket multiplies fast:
48 x 60 = 2880 W on R0M67A, 24 x 60 = 1440 W on R0M68A. The QuickSpecs *"PoE Power (Max Possible)"*
column says 1440 W for both, and the configuration guide says exactly what that takes - *"For 1440W
PoE, 2x JL087A ... must be installed"*. One JL087A is documented at 740 W of PoE. Both specs record
**740 W**, the single-supply figure, the same rule the six plain SKUs follow.

R0M68A is the near miss worth naming: 1440 W is *both* the two-supply ceiling and the full port
count at 60 W, so with two supplies the panel and not the PSUs is the limit. It still ships with
none, so 740 W is what the box in the crate can spend.

## What changed

* `devices/aruba/2930m-40g-8sr-poe-class6-1-slot.json` - new, R0M67A, JL323A panel, Class 6 60 W on
  all 48 RJ-45 positions, 802.3bt, 740 W.
* `devices/aruba/2930m-24sr-poe-class6-1-slot.json` - new, R0M68A, JL324A panel, Class 6 60 W on all
  24 positions, 802.3bt, 740 W.
* `test/aruba-2930m-class6.test.js` - socket counts, both Smart Rate ladders, 60 W and the PoE++
  class on every RJ-45, the combo pair, the empty slot, and the CLI speed ladder.
