# EX4100-F — the fanless and value branch: six SKUs, two chassis shapes, one number that only a KB states

Read 2026-12-09, the second increment on the EX4100 line, after
`juniper-ex4100-1g-branch.md` (#2117, the seven 1G copper SKUs). That note named
the fanless `EX4100-F` pair as a separate HCT product and a separate increment;
HCT in fact lists **six** columns, and the family splits into two chassis shapes,
not one. All six are now in the catalogue as
`devices/juniper/ex4100-f-{12p,12t,24p,24t,48p,48t}.json`.

Sources

- EX4100-F Switch Hardware Guide (PDF, 13 MB):
  <https://www.juniper.net/documentation/us/en/hardware/ex4100-f/ex4100-f.pdf>
  — Table 5 (model split), Tables 6-17 (per-model shipped components and ports),
  Tables 18-21 (chassis, external adaptors, acoustics), Tables 28-30 (power
  supplies and PoE budgets).
- HCT, EX4100-F hardware specifications:
  <https://apps.juniper.net/hct/product/EX4100-F/hwspecs>
- Interfaces User Guide for Switches (PDF):
  <https://www.juniper.net/documentation/us/en/software/junos/interfaces-ethernet-switches/interfaces-ethernet-switches.pdf>
  — Tables 46 (24-port), 47 (48-port), 48 (12-port), and the VCP guidelines
  section that gives the 4x10G default for the whole F branch.
- Juniper KB, "Port designation on EX4100-F-12p":
  <https://supportportal.juniper.net/s/article/Port-designation-on-EX4100-F-12p>

## 1. Two chassis shapes, six SKUs

Hardware guide Table 5 splits the family down the middle: *fanless models using
external power supply adaptors* (`-12P`, `-12T`) and *models with built-in fans
and power supplies* (`-24P`, `-24T`, `-48P`, `-48T`).

| Model | Access | PoE | VC cages | Uplinks | Adapter / PSU | Fans | Depth | Weight | Gbps bi | Mpps | First Junos |
|---|---|---|---|---|---|---|---|---|---|---|---|
| EX4100-F-12P | 12x 1G RJ-45 | 12x 802.3at, 180 W | 4x 10G SFP+ | 2x 1/2.5/5/10G RJ-45 (rear) | 280 W external | none | 9.66 in | 3.0 kg | 144 | 107 | 22.3R1 |
| EX4100-F-12T | 12x 1G RJ-45 | none | 4x 10G SFP+ | 2x 1/2.5/5/10G RJ-45 (rear) | 75 W external | none | 9.66 in | 2.7 kg | 144 | 107 | 22.3R1 |
| EX4100-F-24P | 24x 1G RJ-45 | 24x 802.3at, 370 W | 4x 10G SFP+ | 4x 10G SFP+ | 450 W built-in | 2 | 12.26 in | 4.745 kg | 208 | 154 | 22.2R1 |
| EX4100-F-24T | 24x 1G RJ-45 | none | 4x 10G SFP+ | 4x 10G SFP+ | 65 W built-in | 1 | 10.1 in | 3.52 kg | 208 | 154 | 22.2R1 |
| EX4100-F-48P | 48x 1G RJ-45 | 48x 802.3at, 740 W | 4x 10G SFP+ | 4x 10G SFP+ | 850 W built-in | 2 | 12.26 in | 5.2 kg | 256 | 190 | 22.2R1 |
| EX4100-F-48T | 48x 1G RJ-45 | none | 4x 10G SFP+ | 4x 10G SFP+ | 90 W built-in | 1 | 10.1 in | 3.885 kg | 256 | 190 | 22.2R1 |

Port counts are from Tables 7, 9, 11, 13, 15 and 17 (built-in ports and PoE
ports); HCT's columns agree on every count and add the performance rows
(unidirectional 72 / 72 / 104 / 104 / 128 / 128 Gbps, so bidirectional is exactly
double) and the 64-byte Mpps figures. The arithmetic is a useful cross-check: the
12-port has 12 + 4x10 + 2x10 = 72 Gbps of one-way line rate, the 24-port 104 and
the 48-port 128, and each doubles to the HCT bidirectional number exactly. No
oversubscription anywhere in this family.

Weight and depth are the tell that the P and T models are different boxes, not
one box with a PoE option: the -24P is 12.26 in deep with two fans and a 450 W
supply, the -24T 10.1 in with one fan and 65 W. The 12-port pair is smaller
again - 26.9 cm wide, half a 19-inch rack, so two sit side by side on a shelf.

## 2. The uplinks are not the EX4100's uplinks

The F branch drops the two things that make the non-F EX4100 interesting:

- **PIC 1 is 4x10G SFP+, not 4x25G SFP28.** Hardware guide Table 11: "4
  1GbE/10GbE SFP+ Virtual Chassis ports". The interfaces guide's VCP section
  states it family-wide: "The default speed of VCPs in EX4100-F-48P, EX4100-F-48T,
  EX4100-F-24P, EX4100-F-24T, EX4100-F-12P, and EX4100-F-12T switches is 4x10G.
  You can convert the VCPs ... to network ports that operates at the speed of
  4x10G or 4x1G." 1 Gbps therefore exists only *after* the cages are converted
  to network ports; in VC mode they are fixed 10G. The spec keeps speedCaps
  [1G, 10G] with 10G as the modelled speed, which is what a lab sees on an
  unconfigured switch.
- **No MACsec on PIC 2.** The EX4100's four SFP+ uplinks are MACsec-enabled; the
  F branch never claims it in the hardware guide and HCT has no row for it. That
  is the whole point of the product - a value access switch - so nothing in the
  spec asserts it.

The two populations also sit in different places. On the 24- and 48-port models
both banks are on the front panel (Figures 14, 18, 22 and 26: item 7 "10 GE SFP+ Uplink ports",
item 8 "1/10 GE SFP+ Virtual Chassis ports"), so 8 cages in a row and 24/48
copper ports beside them. On the 12-port models the four VC cages are on the
front and the **two uplinks are on the rear**, and they are copper:
"1/2.5/5/10 GE BASE-T RJ-45 uplink ports" (Figures 6, 7, 10, 11).

## 3. Numbering: ge on PIC 0, xe on PIC 1 and 2 - and one name that only a KB gives

PIC 0 holds the downlinks, PIC 1 the four VC cages, PIC 2 the uplinks, all
numbered from 0 inside the PIC. The hardware guide's default configuration
prints PIC 1 twice, as both `et-0/1/N` and `xe-0/1/N`, and PIC 2 as
`xe-0/2/0-3` - the same "file it under its highest speed name" convention the
EX3400 and EX4100 specs already use.

Interfaces guide Tables 46-48 spell the same thing out per PIC, but the 12-port
uplinks are where the vendor goes quiet on the *prefix*. Table 48 says "PIC 2
Extension module ports (0 and 1) — 2x100 Mbps or 1 Gbps speeds, 2.5 Gbps, 5 Gbps,
and 10 Gbps speed, default 10 Gbps" and stops there: a port number without a
name. A 10G-capable copper port is `mge-` in Junos (the EX4300-48MP and
EX4400-48MP specs both file their multigigabit blocks that way), but inferring it
from a sibling is exactly the kind of guess this stream refuses.

Juniper's own KB "Port designation on EX4100-F-12p" settles it, and settles the
front bank at the same time:

- "PIC 0 <--- 12x ports at 10m/100m/1g" → `ge-0/0/[0-12]` (a typo: twelve ports
  are 0-11)
- "PIC 1 <--- 4x ports at 1g/10g" → `ge-0/1/[0-3]` or `xe-0/1/[0-3]`
- "PIC 2 <--- 2x ports at 1g/2.5g/5g/10g" → `mge-0/2/[0-1]`

So the 12-port pair is modelled `ge-0/0/0-11`, `xe-0/1/0-3`, `mge-0/2/0-1`. The
KB is the only vendor document that pairs a PIC 2 port number with the `mge-`
prefix; without it the two rear ports would have been an empty array, not a
guess.

Two smaller traps in the same tables:

- Tables 46 and 47 label PIC 2 "Extension module ports" on the **-24P/-24T/-48P/
  -48T** rows. That is EX4100 wording carried over: the F series has no
  extension-module slot (the hardware guide's parts list, Table 45, ships no
  module and the front panel labels those four cages "10 GE SFP+ Uplink ports").
  The numbering is right, the noun is wrong.
- Tables 46/47 also list "100 Mbps" among the PIC 2 uplink speeds. An SFP+
  uplink cage with no 100M optic takes 1G or 10G; the 100 Mbps rung belongs to
  a tri-rate copper SFP module, not the cage. The spec records 1G/10G, as the
  hardware guide ("4 10GE SFP+ uplink ports") and HCT ("Uplink Port Type
  SFP+") both say.

## 4. PoE: three budgets, one supply, and a switch that can be powered by its uplinks

Every PoE model is 802.3at, 30 W per port; there is no 802.3bt in this family.
Hardware guide Tables 29 and 30 are the budget authority:

- **-12P**: 180 W on the shipped 280 W adaptor; 240 W with one 90 W PoE++ feed
  into an uplink; **300 W** with two, which is HCT's "Maximum PoE Budget".
  Without the adaptor the switch runs entirely from those two uplinks: 60 W from
  two 90 W feeds, 30 W from two 802.3at feeds.
- **-24P**: 370 W (system 73 W, total 443 W).
- **-48P**: 740 W (system 87 W, total 827 W).

None of the three can fully load its ports (12x30 = 360 > 180/300; 24x30 = 720 >
370; 48x30 = 1440 > 740), and none has a second supply, so unlike the EX4100-24P
there is no 1+1 path to a bigger budget. HCT's "AC Max Power Consumption" is the
same total-budget figure (443 / 827 W), not a PSE ceiling - the trap the EX2300-C
note records.

The -12P's rear uplinks are also **PD inlets**: "On the EX4100-F-12P, these
uplink ports can be used to power the device". A field report on r/Juniper
describes the consequence - a -12P with no adaptor raises "FPC 0 PEM 2 is not
supported/powered" alarms because the chassis expects PoE on both rear ports.
The specs record the capability in prose but claim **no `poeIn`**: a poeIn of
90 W would have the simulator bill 90 W from every PSE the switch is cabled to,
whereas the real inlet draw is the switch's own system budget (73/87 W class),
and the shipped-with-an-adaptor configuration never draws from the uplinks at
all. That is a modelling decision, not a missing fact, so it is recorded here
rather than left as an empty field.

## 5. Power, cooling, noise

Table 21 is per-model and needs no cross-reading, unlike the EX4400 datasheet:

| Model | Supply | Typical | Max |
|---|---|---|---|
| EX4100-F-24T | 65 W AC AFO | — | 35.4 dB(A) |
| EX4100-F-24P | 450 W AC AFO | 40.1 | 45.1 |
| EX4100-F-48T | 90 W AC AFO | — | 37.1 |
| EX4100-F-48P | 850 W AC AFO | 46.2 | 46.5 |

The 12-port models do not appear: they have no fans. HCT's "Acoustic Noise
Level (Max)" reproduces the Max column exactly (35.4 / 45.1 / 37.1 / 46.5), which
is the cross-check the EX4400 MP specs are still missing.

Airflow is front-to-back only (AFO) on all four fan-cooled models; there is no
-AFI, -DC or -S variant in this family, unlike the EX4100 where -AFI/-DC SKUs
exist. The 12-port adaptors are external bricks (280 W: 1.77 x 3.93 x 7.87 in,
1350 g; 75 W: 1.43 x 2.63 x 6.10 in) with a DC inlet on the rear panel, which is
why HCT prints a "DC Max Power Consumption" for those two columns and an "AC Max
Power Consumption" for the rest.

## 6. What this note does not cover

- The 25G SFP28 / 4x SFP+ MACsec arrangement of the non-F EX4100 - that is
  `juniper-ex4100-1g-branch.md`.
- The multigigabit EX4100-24MP/-48MP, still unmodelled and the remaining hole in
  the EX4100 line.
- Console, management and USB ports: modelled as documentation, never as data
  ports, the same rule as every other Juniper switch in the catalogue.
- PoE-in on the -12P as a simulator input (see section 4).
