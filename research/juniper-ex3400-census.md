# EX3400 — port, power and PoE census

Read 2026-12-09 for the three SKUs that had no spec (`24T`, `24P`, `48P`) and to
re-check the one that did (`48T`). Reason for the file: the family was one-quarter
modelled, and the quarter that existed was the only one without PoE.

Sources

- HCT (Pathfinder Hardware Compatibility Tool): <https://apps.juniper.net/hct/product/EX3400/hwspecs>
- EX3400 System Overview: <https://www.juniper.net/documentation/us/en/hardware/ex3400/topics/topic-map/ex3400-system-overview.html>
- EX3400 Switch Hardware Guide (PDF): <https://www.juniper.net/documentation/us/en/hardware/ex3400/ex3400.pdf>
- Datasheet (Juniper/HPE page): <https://www.juniper.net/gb/en/products/switches/ex-series/ex3400-ethernet-switch-datasheet.html>
- Datasheet text layer (same document, two mirrors): <https://router-switch.com/media/upload/product-pdf/juniper-ex3400-series-ethernet-switches-datasheet.pdf> and <https://www.barcodesinc.com/media/pdf/Juniper/ex3400.pdf>

## 1. Built-in ports (HCT, "Built-in Network Ports")

| Attribute | 24P | 24T | 24T-DC | 48P | 48T | 48T-AFI | 48T-DC |
|---|---|---|---|---|---|---|---|
| RJ-45 Port Count | 24 | 24 | 24 | 48 | 48 | 48 | 48 |
| Ethernet Port - Macsec Support? | Y | Y | Y | Y | Y | Y | Y |

"Other Port Configuration": Console Port Count 2, type `RJ-45, Mini USB Type B`
(`48T` alone says `RJ-45, Type C`); Management Port Count 1, RJ-45; USB Port Count 1,
Type A; Uplink Port Count 4, Uplink Port Type SFP+.

The two 40G cages are filed under "High Availability" instead of the uplink row:
`Virtual Chassis Port Count 2`, `Virtual Chassis Port Type QSFP+`, "Count of Devices
in Virtual Chassis 10".

Datasheet "GbE Port Density per System":

- `EX3400-24T/EX3400-24P/EX3400-24T-DC: 30 (24 host ports + four 1/10 GbE and two 40GbE uplink ports)`
- `EX3400-48T/EX3400-48T-AFI/EX3400-48P/EX3400-48T-DC: 54 (48 host ports + four 1/10 GbE and two 40GbE uplink ports)`

So every SKU is the same three banks: N x RJ-45, 4 x SFP+, 2 x QSFP+.

## 2. Numbering and CLI names

System Overview, "CLI Equivalents of Terms Used in Documentation for EX3400 Switches":

| PIC | Item | Front/rear |
|---|---|---|
| PIC 0 | `24x 10/100/1000 BASE-T` / `48x 10/100/1000 BASE-T` | front panel RJ-45 |
| PIC 2 | `4x GE SFP+` | front panel |
| PIC 1 | `2x XE QSFP+` | rear panel |

Same page: "Either 24 or 48 RJ-45 ports (labeled 0 through 23 or 0 through 47)", "Four
uplink ports (labeled 0 through 3 on the front panel)", "two 40-Gigabit Ethernet ports
(labeled 0 through 1 on the rear panel)".

=> `ge-0/0/0..`, `xe-0/2/0..3`, `et-0/1/0..1`. The `et-` prefix is what the catalogue
has used since #1619 and what the hardware guide's rear-panel figure shows; Juniper's
own "2x XE QSFP+" cell is a typo (xe is not a 40G interface).

## 3. Performance (HCT, "Performance (Routing/Switching)")

| | 24-port SKUs | 48-port SKUs |
|---|---|---|
| Packet Switching Unidirectional (64B) | 144 Gbps | 168 Gbps |
| Packet Switching Bidirectional (64B) | 288 Gbps | 336 Gbps |
| L2/L3 Throughput (64B) | 214 Mpps | 250 Mpps |
| IPv4 unicast host routes | 36k | 36k |
| IPv4 unicast prefixes (RIB) | 14k | 14k |
| IPv6 unicast host routes | 18k | 18k |
| VLAN IDs | 4096 | 4096 |
| MAC addresses | 32k | 32k |
| Jumbo | 9216 B | 9216 B |

The bidirectional numbers are exactly the port sum (24x1G + 4x10G + 2x40G = 144 Gbps
each way), so no `fabric` key: nothing is being capped. Same reasoning as
`devices/juniper/qfx5120-48ym.json`.

## 4. PoE (this is what the family was missing)

HCT "Power over Ethernet (PoE)":

| | 24P | 24T | 48P | 48T |
|---|---|---|---|---|
| Power per Port | 30 W | - | 30 W | - |
| Maximum PoE Budget | 720 W | - | 1440 W | - |
| PoE Supported Port Type | RJ-45 | - | RJ-45 | - |
| PoE Supported Port Count | 24 | - | 48 | - |
| Power Standard | 802.3at | - | 802.3at | - |

But 720 W / 1440 W are two-supply figures. System Overview model table:

| Model | Access Ports | PSU provided by default | PoE+ on | Max power for PoE/PoE+ |
|---|---|---|---|---|
| EX3400-24P | 24 GbE | JPSU-600-AC-AFO | all 24 ports | 720 W with two 600 W PSUs, 370 W with one |
| EX3400-48P | 48 GbE | JPSU-920-AC-AFO | all 48 ports | 1440 W with two 920 W PSUs, 740 W with one |

Datasheet Table 2 (`PoE+ Power Budget`, `Max. System Power Consumption (W)` - "* Input
power without PoE", `Power Supply Rating (W)`):

| SKU | PoE budget | Max system power | PSU rating |
|---|---|---|---|
| EX3400-24T | 0 | 100 | 150 W |
| EX3400-24T-DC | 0 | 100 | 150 W |
| EX3400-48T | 0 | 120 | 150 W |
| EX3400-48T-AFI | 0 | 120 | 150 W |
| EX3400-24P | 370 W (1 PSU) / 720 W (2) | 110 | 600 W |
| EX3400-48P | 740 W (1 PSU) / 1440 W (2) | 120 | 920 W |

Features text: "The EX3400 supports the 802.3af Class 3 Power over Ethernet (PoE) and
802.3at PoE+ standards"; "While EX3400 switches ship with a single power supply by
default, they can support redundant 600W or 920W power supplies that provide PoE
(15.4W) or PoE+ (30W) power to all ports".

Modelled `budgetW` = the as-shipped single-supply figure (370 / 740), dual-supply
ceilings in `poe.note` - the choice `devices/cisco/c9300-48p.json` makes (437 W on the
default 715 W PSU). No 802.3bt anywhere in the family.

## 5. Layer 3

Datasheet: "Comprehensive Layer 2 functionality with RIP and static routing is
provided" (base image), with OSPF/VRRP/PIM via the enhanced feature licence and
BGP/IS-IS via the advanced licence. Static + RIP in the base image is what justifies
`l3-forward`; the licence gates the protocols, not the ability to route.

## 6. MACsec

HCT marks `Ethernet Port - Macsec Support? Y` on all seven SKUs, and the datasheet
carries an 802.1AE section ("When MACsec is deployed on switch ports, all traffic is
encrypted on the wire but traffic inside the switch is not"). No structured field
exists for it in this catalogue, so it is recorded in `notes` (precedent:
`qfx5120-48ym`).

## 7. Physical and environmental (HCT "Chassis" / "Environmental Specifications")

| | 24T | 24P | 48T | 48P |
|---|---|---|---|---|
| Height / width | 1.72 in / 17.4 in | same | same | same |
| Depth, no FRU / with | 13.78 / 15.05 in | same | same | same |
| Weight (spare) | 4.43 kg | 4.52 kg | 4.64 kg | 4.76 kg |
| Acoustic noise (max) | 36 dB | 37 dB | 35 dB | 46 dB |
| Operating temp | 0-45 C | same | same | same |
| CPU / DRAM | dual-core 1 GHz / 2 GB | same | same | same |
| PSU slots / fan modules | 2 / 2 (`EX3400-FAN-AFO`) | 2 / 2 | 2 / 2 | 2 / 2 |

## 8. Not modelled

DC SKUs (`24T-DC`, `48T-DC`) and the reverse-airflow `48T-AFI`, following the EX2300
files, which record only the front-to-back AC models. Console, management and USB are
not interfaces (docs/DEVICE_SCHEMA.md, "Serial consoles, USB, FXS"). Virtual Chassis
is a mode of the two rear QSFP+ cages, not additional ports.
