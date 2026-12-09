# EX4100 — the 1G branch: port, PoE and power census

Read 2026-12-09. The EX4100 line was entirely absent from the catalogue while
EX2300/EX3400/EX4300 were modelled, so this file covers the seven fixed 1G SKUs
that the HCT product page for `EX4100` names. Two sibling branches are separate
HCT products and separate increments: the multigig `-24MP/-48MP` models (their
PoE tables are Table 33 in the same hardware guide) and the fanless `EX4100-F`
12-port pair.

Sources

- HCT (Pathfinder Hardware Compatibility Tool), EX4100 hardware specifications:
  <https://apps.juniper.net/hct/product/EX4100/hwspecs>
- EX4100 Switch Hardware Guide (PDF, 12 MB): <https://www.juniper.net/documentation/us/en/hardware/ex4100/ex4100.pdf>
  (mirror: <https://networkingdocs.hpe.com/documentation/us/en/hardware/ex4100/ex4100.pdf>)
- EX4100 and EX4100-F Quick Start (PDF): <https://www.juniper.net/documentation/us/en/quick-start/ex4100/ex4100.pdf>
- EX4100 Line of Ethernet Switches Datasheet (Juniper product page):
  <https://www.juniper.net/gb/en/products/switches/ex-series/ex4100-line-of-ethernet-switches-datasheet.html>
- Datasheet text layer (mirror): <https://cdn.blueally.com/networkscreen/datasheets/ex-series/ex4100-line-of-ethernet-switches-datasheet.pdf>

## 1. Which SKUs exist, and what the front panel carries

HCT `EX4100/hwspecs` has exactly seven columns: `EX4100-24P`, `EX4100-24T`,
`EX4100-24T-DC`, `EX4100-48P`, `EX4100-48T`, `EX4100-48T-AFI`,
`EX4100-48T-DC`. The datasheet Table 1 adds the multigig models (`-24MP`,
`-48MP`); no other 1G SKU is published.

Per-model built-in ports (HCT "Built-in Network Ports" plus "Other Port
Configuration"), confirmed by the Quick Start table:

| | 24T / 24P / 24T-DC | 48T / 48P / 48T-AFI / 48T-DC |
|---|---|---|
| RJ-45 10/100/1000BASE-T | 24 (`ge-0/0/0-23`) | 48 (`ge-0/0/0-47`) |
| SFP28 10G/25G, VC ports by default | 4 | 4 |
| SFP+ 1G/10G, MACsec-enabled uplinks | 4 | 4 |
| Console | 2 (RJ-45 + USB Type C) | 2 |
| Management | 1 RJ-45 (`me0`) | 1 |
| USB | 1 Type A | 1 |

"Uplink Port Count" 4 / "Uplink Port Type" SFP+ is the second bank (PIC 2);
the SFP28 bank appears under "Chassis Cluster/High Availability/Virtual Chassis
Port Count" 4 / "Port Type" SFP28, "Count of Devices in Virtual Chassis" 10.

Datasheet, "GbE Port Density per System", closes the arithmetic and settles the
speed of the first bank:

- `EX4100-24P/24T: 32 (24 1GbE host ports + 4 10GbE/25GbE ports + 4 1GbE/10GbE ports)`
- `EX4100-48P/48T: 56 (48 1GbE host ports + 4 10GbE/25GbE ports + 4 1GbE/10GbE ports)`

So the VC bank is 25G-capable on the 24-port chassis too, even though the
hardware guide Table 64 ("CLI Equivalents of Terms") prints "4x10G SFP/SFP+"
for PIC 1 on the 24-port models and "4x10G/4x25G" for the 48-port ones. The
datasheet is followed on speed; Table 64 is followed on numbering.

## 2. Numbering and CLI names

Table 64, "CLI Equivalents of Terms Used in the Documentation for EX4100
Switches": PIC 0 = built-in network ports (0-23 or 0-47), PIC 1 = "SFP28/SFP+
dedicated virtual chassis ports", PIC 2 = "SFP/SFP+ uplink ports". The
hardware guide default configuration (Appendix, "Default Configuration")
spells out every name for each cage, which is how Junos renames a port by
negotiated speed:

- PIC 0: `ge-0/0/0` ... `ge-0/0/47`
- PIC 1: `et-0/1/0-3`, `xe-0/1/0-3`, `ge-0/1/0-3`
- PIC 2: `xe-0/2/0-3`, `ge-0/2/0-3`

The catalogue files the highest-speed name, the convention used for EX3400
(`et-0/1/0-1`) since #1619: `et-` on PIC 1 with speedCaps [1000, 10000, 25000],
`xe-` on PIC 2 with [1000, 10000].

## 3. PoE (only the two `-P` models)

Hardware guide Table 32, "PoE Budget Planning Details of EX4100-24P and
EX4100-48P Switch Models":

| Model | System budget | PoE budget | Total budget | Total PSU power |
|---|---|---|---|---|
| 48P one PSU | 106 W | 740 W | 846 W | 920 W |
| 48P two PSU | 106 W | 1440 W | 1546 W | 1840 W |
| 24P one PSU | 93 W | 740 W | 833 W | 920 W |
| 24P two PSU | 93 W | 1440 W | 1533 W | 1840 W |

HCT carries one number per column: "Power per Port" 30 W, "Maximum PoE Budget"
1440 W, "PoE Supported Port Type" RJ-45, "PoE Supported Port Count" 24 / 48,
"Power Standard" 802.3at. Datasheet: "delivering up to 30 W per port with an
overall total 1440 W of PoE power budget (using two power supplies)" - the
two-supply figure, which is why 1440 W is not the whole story.

The catalogue records the as-shipped single-supply figure (740 W) and notes the
1440 W, the same rule applied to EX4300-48P (925 W of 1440 W) and EX3400-24P
(370 W of 740 W). One PSU ships: the datasheet states "Minimum number of PSUs
required for fully loaded chassis: 1 per switch".

Per-port standard: PoE+ only (802.3af 15.4 W / 802.3at 30 W). 802.3bt and the
90 W ceiling belong to the `-MP` models, the next increment. 740 W carries
24 x 30 W (720 W); 48 x 30 W (1440 W) needs the second supply.

## 4. Power supplies, fans, airflow

| Model | PSU model | PSU slots | Airflow | Fan modules | Noise (max) |
|---|---|---|---|---|---|
| EX4100-24T | JPSU-150-AC-AFO | 2 (1+1) | front-to-back | 2 | 38 dB |
| EX4100-24T-DC | JPSU-150-DC-AFO | 2 (1+1) | front-to-back | 2 | 37.6 dB |
| EX4100-24P | JPSU-920-AC-AFO | 2 (1+1) | front-to-back | 2 | 50.1 dB |
| EX4100-48T | JPSU-150-AC-AFO | 2 (1+1) | front-to-back | 2 | 39.2 dB |
| EX4100-48T-AFI | JPSU-150-AC-AFI | 2 (1+1) | back-to-front | 2 (EX4100-FAN-AFI) | 38.2 dB |
| EX4100-48T-DC | JPSU-150-DC-AFO | 2 (1+1) | front-to-back | 2 | 37.7 dB |
| EX4100-48P | JPSU-920-AC-AFO | 2 (1+1) | front-to-back | 2 | 48.2 dB |

DC supply: 150 W, input -36 to -60 VDC. Chassis 17.36 x 1.72 x 13.78 in
(44.1 x 4.37 x 35 cm), 15.05 in / 38.24 cm deep with a supply fitted; 4.41 kg
(24T, spare) to 4.66 kg (48P, spare) per HCT "Chassis Weight (Spare)".

No per-model power-consumption figure is published by HCT or the hardware guide
outside Table 32 "System budget", so none is claimed in the specs; the 93 W /
106 W rows are recorded in the notes as the system budget Table 32 pairs with
each PoE budget.

## 5. Performance (HCT, "Performance (Routing/Switching)")

| | 24-port | 48-port |
|---|---|---|
| Packet switching unidirectional (64B) | 164 Gbps | 188 Gbps |
| Packet switching bidirectional (64B) | 328 Gbps | 376 Gbps |
| L2/L3 throughput (64B) | 244 Mpps | 279 Mpps |

Identical for every SKU in a port-count group, PoE or not.
