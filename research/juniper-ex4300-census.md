# EX4300 — the family census, five SKUs added, 48T re-based

Read 2026-12-09. Reason: the EX4300 line was one-tenth modelled (only `EX4300-48T`, and that spec had no
source URL, no L3/VLAN/LACP/STP capabilities and no PoE sibling). This run adds `24T`, `24P`, `48P`, `32F`
and `48MP`, and re-states `48T` from the same sources.

Sources

- HCT (Pathfinder Hardware Compatibility Tool), EX4300 family: <https://apps.juniper.net/hct/product/EX4300/hwspecs>
- EX4300 System Overview: <https://www.juniper.net/documentation/us/en/hardware/ex4300/topics/topic-map/ex4300-system-overview.html>
- EX4300 line datasheet (PDF): <https://www.juniper.net/content/dam/www/assets/datasheets/us/en/switches/ex4300-line-of-ethernet-switches-datasheet.pdf>
- Understanding PoE on EX Series Switches (PoE User Guide), Tables 1, 2 and 18:
  <https://networkingdocs.hpe.com/documentation/us/en/software/junos/poe/topics/concept/poe-overview.html>
- Gigabit Ethernet Interfaces (Junos OS), EX4300-48MP autonegotiation table:
  <https://networkingdocs.hpe.com/documentation/us/en/software/junos/interfaces-ethernet-switches/topics/topic-map/switches-interface-gigabit.html>
- Junos Fusion Provider Edge User Guide, EX4300-32F port map (PIC 0 ports 32-35, PIC 1 0-1, PIC 2 0-7):
  <https://www.juniper.net/documentation/us/en/software/junos/fusion/fusion.pdf>
- Understanding Interfaces (Junos OS), EX4300 PIC rule (PIC 0 built-in, PIC 1 built-in QSFP+ rear, PIC 2 module)

## 1. Built-in ports (HCT, "Built-in Network Ports" + "Other Port Configuration")

| Model | RJ-45 | SFP (100/1000BASE-X) | SFP+ uplink | QSFP+ | PoE ports |
|---|---|---|---|---|---|
| EX4300-24T | 24 | – | – | 4 | 0 |
| EX4300-24P | 24 | – | – | 4 | 24 |
| EX4300-48T / 48P | 48 | – | – | 4 | 0 / 48 |
| EX4300-32F | – | 32 | 4 | 2 | 0 |
| EX4300-48MP | 24 + 24 mGig | – | – | 4 | 48 |

The uplink row ("Uplink Port Count 4 / Type SFP+") is only filled for the 32F, and its four SFP+ ports are the
TOP OF PIC 0, not a second PIC: the Fusion port map reads "EX4300-32F (4 ports on PIC 0, 2 ports on PIC 1 and 8
ports on PIC 2) | 0/32 through 0/35 | 1/0 through 1/1 | 2/0 through 2/7". Hence `ge-0/0/0-31`, `xe-0/0/32-35`,
`et-0/1/0-1`. NetBox's device-type library records the same names.

The four 40G cages are filed under HCT "High Availability" (`Virtual Chassis Port Count 4`, `Port Type QSFP+`)
for the copper chassis and `2` for the 32F — they are built-in rear-panel VCPs, `et-0/1/x`.

## 2. Uplink modules: one option vs two

The copper 24/48-port chassis has exactly one module option, `EX-UM-4X4SFP` (4x 1G/10G SFP/SFP+), in a single
slot = PIC 2 ports 0-3. `EX4300-48T` has been modelled with it fitted since #1398
(`research/juniper-ex-copper-ports.md`), so `24T`, `24P` and `48P` carry it too — same cage, same numbering, and
the datasheet's "10GbE Ports (max. with module)" cell is `0 (4)` for every one of them.

`EX4300-32F` and `EX4300-48MP` get NO module ports. Their slots take two mutually exclusive parts — 32F:
`EX-UM-8X8SFP` (8x 1/10G) or `EX-UM-2QSFP` (2x 40G); 48MP: `EX-UM-4SFPP-MR` (4x 1/10G) or `EX-UM-2QSFP-MR`
(2x 40G, 2x 100G from 19.3R1) — so there is no single fitted state, and on the 48MP a *configuration* choice
(two 100G module ports) disables the four built-in QSFP+. An empty module slot is a question; a guessed module is
a bug.

## 3. PoE: three numbers per SKU, and which one the catalogue takes

PoE User Guide, Table 18 (single supply / two supplies):

| Model | one PSU | two PSUs | PSU | budgetW taken |
|---|---|---|---|---|
| EX4300-24P | 565 W | 720 W | 1x 715 W | 565 |
| EX4300-48P | 925 W | 1440 W | 1x 1100 W | 925 |
| EX4300-48MP | 1030 W | 1700 W | 1x 1400 W | 1030 |

`budgetW` is the single-supply figure because that is what ships (same rule as EX3400-24P/48P, 370 W / 740 W).
The datasheet's Table 1 prints 550 W / 900 W / 1100 W in the same cell and its SKU lines print 565 W / 950 W /
"up to 1100 W PoE++"; the PoE-specific document is followed and the disagreement is recorded in each `poe.note`.

Per port: 30 W / 25.5 W guaranteed on 24P and 48P (802.3at). 48MP: 30 W two-pair, 60 W four-pair (high), 90 W
four-pair ultra-high (PoE-bt Type 4), 802.3af/at/bt — the datasheet's "up to 95 watts" is the only place 95
appears, so `poeOut` is 90.

## 4. Naming on the multigigabit model

Gigabit Ethernet Interfaces, "Autonegotiation and Half-Duplex Support for EX4300-48MP Switches", Table 3:

- PIC 0 ports 0-23 -> `ge`, 1 G / 100 Mbps / 10 Mbps
- PIC 0 ports 24-47 -> `mge`, 10 G / 5 G / 2.5 G / 1 G / 100 Mbps
- PIC 2 ports 0-3 -> `xe` (uplink module)
- PIC 1 -> the four built-in 40G QSFP+ (`et-0/1/0-3`)

So the 48MP is `ge-0/0/0-23` + `mge-0/0/24-47` + `et-0/1/0-3`, 52 network ports.

## 5. What is deliberately not modelled

`EX4300-24T-DC`, `-32F-DC`, `-48T-DC`, `-48T-DC-AFI`, `-48T-AFI`, `-48MP-S` and the `-TAA` parts differ from
the models above only in PSU/fan airflow or in being chassis-only spares; their port census is byte-identical and
the schema carries no PSU or airflow field. Adding them would be four more names for the same faceplate. Same
choice as the EX3400 family (24T, 24P, 48T, 48P only).
