# The last two CX 6200F rows: the 12-port mixed-uplink box and the 740 W 48-port

**Question.** The catalogue holds six of the eight fixed 6200F rows the QuickSpecs prints (JL724A-JL727A
plus the four 6200F rows beside them). Two were still missing and both were left open by name in
`research/aruba-cx-6200m-census.md`: **R8Q72A**, the 12-port model whose uplink group is not four SFP+
cages, and **JL728A**, the 740 W member of the 48-port panel. What is on each one, and how are the ports
numbered?

**Verdict.** R8Q72A is a 16-port panel in three groups - 12 PoE RJ45, then **two plain 1G RJ45**, then
two 1/10G SFP+ cages - and it is the only 6200F whose uplinks are not a homogeneous four-cage group.
JL728A is the JL727A panel (48 CL4 PoE + 4 cages) with a 950 W fixed supply and a 740 W ceiling.
Recorded as `devices/aruba/cx-6200f-12g-cl4-poe-2g-2sfp.json` and
`devices/aruba/cx-6200f-48g-cl4-poe-4sfp-740w.json`.

## The rows

| SKU | Model | Access ports | Extra copper | SFP+ | PoE |
| --- | --- | --- | --- | --- | --- |
| R8Q72A | 6200F 12G Class4 PoE 2G/2SFP+ 139W | 12x 1G CL4 PoE, 30 W each | 2x 1G (no PoE) | 2x 1/10G | 139 W, fixed supply |
| JL728A | 6200F 48G Class4 PoE 4SFP+ 740W | 48x 1G CL4 PoE, 30 W each | - | 4x 1/10G | 740 W, fixed 950 W supply |

TAA / revision twins are aliases, not extra rows: R8V13A (12G TAA), JL728B (740 W current revision),
S0G17A (740 W TAA) and S0M90A (740 W TAA, "4SFP" spelling) all appear in the Install Guide's single
row per panel.

## Evidence

| Source | Says |
| --- | --- |
| [CX 6200 QuickSpecs a00059762enw](https://www.hpe.com/us/en/collaterals/collateral.a00059762enw.html), Configuration | "HPE Aruba Networking CX 6200F 12G Class4 PoE 2G/2SFP+ 139W Switch R8Q72A"; "CX 6200F 48G Class4 PoE 4SFP+ 740W Switch JL728A" |
| [HPE Store R8Q72A](https://buy.hpe.com/us/en/networking/switches/fixed-port-l3-managed-ethernet-switches/hpe-aruba-networking-cx-6200f-12g-class4-poe-2sfp-139w-switch/p/r8q72a) | "Ports 12x 10/100/1000BASE-T Class 4 PoE ports, supporting up to 30W per port / 2x 1/10G SFP ports; PHY-less / 2x 1 GbE ports"; differentiator "12 Gigabit ports 2x 1G Ports + 2x 10G SFP+ Uplinks 139W PoE budget"; "Fixed power supply / Up to 139W of Class 4 PoE Power" |
| [HPE Store JL728A](https://buy.hpe.com/us/en/networking/switches/fixed-port-l3-managed-ethernet-switches/hpe-aruba-networking-cx-6200f-48g-class4-poe-4sfp-740w-switch/p/jl728a) | "48x 10/100/1000BASE-T Class 4 PoE ports / 4x 1/10G SFP ports / Supports PoE standards IEEE 802.3af, 802.3at"; "Fixed power supply (950W) / Up to 740W of Class 4 PoE Power"; "PoE capability 740W" |
| [6200F/M Installation and Getting Started Guide](https://arubanetworking.hpe.com/techdocs/hardware/switches/6200/IGSG/Aruba_6200_IGSG.pdf), Figure 14 / Table 16 | R8Q72A panel labels: "1 12p 1G Base-T Class4 PoE ports", "2 2p 1G Base-T ports", "3 2p 10G SFP+ ports" |
| Same, Table 5 ("Network Ports for 6200F switches") | 48 "(CL4 PoE)" / 4 SFP+ for the JL728A row; the R8Q72A row prints "2 (CL4 PoE)" / 2 |
| [AOS-CX 10.17 VSF Guide](https://arubanetworking.hpe.com/techdocs/AOS-CX/10.17/PDF/vsf.pdf) | "Reserved interfaces for auto-stacking ... 12-port switch models: 13 and 14" and the SKU table row "6200 R8Q72A, R8V13A 13, 14"; numbering is "member/slot/port", slot always 1, port = physical port |

## Trap 1: the guide's own table prints "2 (CL4 PoE)" for the 12-port row

Table 5 of the Install Guide gives R8Q72A a single figure per column and it reads **"2 (CL4 PoE)" / "2"** -
two PoE ports and two cages, on a box whose model name says 12G. That row is wrong, and the same
document contradicts it twice: Figure 14 / Table 16 labels the panel "12p 1G Base-T Class4 PoE ports"
and "2p 1G Base-T ports" as *separate* groups, and the QuickSpecs' own description is "12G Class4 PoE
2G/2SFP+". The store page is the only document that enumerates all three groups in words ("12x ...
Class 4 PoE ... 2x 1/10G SFP ports ... 2x 1 GbE ports"), and 12 + 2 + 2 = 16 is the port count every
other source agrees with. The 12 was modelled; the table row is recorded here so the next reader does
not "fix" the spec down to two ports.

## Trap 2: "2G/2SFP+" is two different port types, not one uplink group

Every other 6200F row ends in four identical SFP+ cages, so it would have been easy to read "2G/2SFP+"
as "2 x 1G/10G SFP+" and stop. The panel is three groups:

```
1/1/1  - 1/1/12   12x 10/100/1000BASE-T, Class 4 PoE, 30 W
1/1/13 - 1/1/14   2x 10/100/1000BASE-T, no PoE
1/1/15 - 1/1/16   2x 1/10G SFP+ ("PHY-less")
```

Two independent facts fix the numbering. AOS-CX numbers a fixed switch `member/slot/port` with slot
always 1 and the port number equal to the physical port, and the panel is drawn in that order (PoE
block, 1G pair, cages) - Figure 14's labels 1/2/3. Then the VSF guide names the reserved auto-stacking
interfaces for "12-port switch models" as **13 and 14**, with the SKU row "6200 R8Q72A, R8V13A 13, 14":
a pair that is neither inside the 12-port PoE block nor in the cages can only be the 2x 1G Base-T pair,
which puts the cages at 15 and 16. The same reserved pair on the 24- and 48-port rows (25/26, 49/50) is
the first two SFP+ cages, i.e. the rule is "the first uplink pair on the panel".

The two plain 1G ports carry `poeOut: 0`, not a missing field: on a switch that claims a PoE capability
the engine infers 15.4 W of 802.3af on every RJ45 that stays silent, which would put a PSE socket where
HPE's own label says "2p 1G Base-T ports" and the store page lists the PoE count as 12.

## The arithmetic

* **R8Q72A, 139 W:** 12 x 15.4 W (Class 3) = 184.8 W of offered load against a 139 W ceiling, so the
  supply, not the ports, is the limit. 12 x 30 W = 360 W is further out of reach. That is the shipped
  configuration, not a transcription error: the 139 W is printed both in the model name and under
  "Power supply".
* **JL728A, 740 W:** 48 x 15.4 W = 739.2 W - every port can hold a Class 3 device at once, which is
  exactly what separates it from JL727A's 370 W. Only the Class 4 ceiling (48 x 30 W = 1440 W) is out
  of reach, the same shape as the 6200M 48-port rows.

## Left open, deliberately

* **Whether the two cages do 2.5G or 100M.** HPE says "1/10G SFP ports", so the spec carries
  `[1000, 10000]` and nothing else. The "PHY-less" note is about the cage being wired straight to the
  ASIC (no retimer/PHY), not about a rate restriction, but no document lists a 2.5G SFP rate here.
* **Per-slot PoE on the 740 W chassis.** It is a fixed 950 W supply, so there is no second figure to
  publish; the 6200M two-supply question does not arise on this row.
* **The 4SFP (non-plus) 6200F rows** (S0M81A-S0M85A and the S0G1xA TAA twins) are 1G SFP uplink
  variants already visible in Table 5; they are a different uplink group again (four 1G SFP cages),
  not aliases of the four SFP+ rows. **Modelled 2026-12-10** - see
  `research/aruba-cx-6200f-1g-sfp-family.md`, which also moved S0G17A off the JL728A alias list: the
  Installation Guide says that SKU has 4p 1G SFP ports, i.e. it is this 1G-SFP panel's TAA twin.
