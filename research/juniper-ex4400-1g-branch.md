# EX4400 — the 1G copper branch: port, PoE and power census

Read 2026-12-09. The EX4400 line was absent from the catalogue while
EX2300/EX3400/EX4100/EX4300 were all modelled, so this file covers the eleven
1G-copper SKUs the HCT product page for `EX4400` names. Deliberately not here:
the two other branches of the same family — the fiber/multigig models
(`EX4400-24X`, `EX4400-48F`, `EX4400-24MP`, `EX4400-48MP`, `EX4400-48MXP`) —
which are a later increment, the same split the EX4100 took between its 1G
branch (#2100) and its `-MP` pair.

Sources

- HCT (Pathfinder Hardware Compatibility Tool), EX4400 hardware specifications:
  <https://apps.juniper.net/hct/product/EX4400/hwspecs>
- EX4400 Switch Hardware Guide (PDF): <https://www.juniper.net/documentation/us/en/hardware/ex4400/ex4400.pdf>
- EX4400 Models and Specifications (HTML, same guide):
  <https://www.juniper.net/documentation/us/en/hardware/ex4400/topics/concept/ex4400-models.html>
- EX4400 Line of Ethernet Switches Datasheet (Juniper product page):
  <https://www.juniper.net/gb/en/products/switches/ex-series/ex4400-line-of-ethernet-switches-datasheet.html>
- Datasheet text layer (mirror): <https://cdn.blueally.com/networkscreen/datasheets/ex-series/ex4400-line-of-ethernet-switches-datasheet.pdf>

## 1. Which SKUs exist

HCT `EX4400/hwspecs` has exactly eleven columns: `EX4400-24T`, `EX4400-24T-AFI`,
`EX4400-24T-DC`, `EX4400-24T-DC-AFI`, `EX4400-24P`, `EX4400-48T`,
`EX4400-48T-AFI`, `EX4400-48T-DC`, `EX4400-48T-DC-AFI`, `EX4400-48P`, and
`EX4400-48XP`. Datasheet Table 1 carries the same eleven plus the fiber and
multigig models, and hardware guide Table 7 sorts them into the vendor's three
families:

| Non-PoE | PoE | Multigigabit |
|---|---|---|
| EX4400-24T, EX4400-24X, EX4400-48T, EX4400-48F | EX4400-24P, EX4400-48P, EX4400-48XP | EX4400-24MP, EX4400-48MP, EX4400-48MXP |

Every model here is 1U, 17.39 in wide, 15.71 in deep without FRUs, with two
power-supply slots (1+1), two hot-swappable fan modules and one
extension-module slot.

## 2. Ports and CLI numbering

Built-in ports per HCT "Built-in Network Ports" and the hardware guide's
per-model "Built-in ports" rows (Tables 9, 12, 21, 24, 27):

| | 24T family | 48T family / 48P / 48XP | 24P |
|---|---|---|---|
| RJ-45 10/100/1000BASE-T | 24 (`ge-0/0/0-23`) | 48 (`ge-0/0/0-47`) | 24 (`ge-0/0/0-23`) |
| 100GbE QSFP28 | 2 | 2 | 2 |
| Console | 2 (RJ-45 + USB Type C) | 2 (48P: 1 RJ-45 + 1 Type C, HCT) | 2 |
| Management | 1 RJ-45 (`me0`) | 1 | 1 |
| USB | 1 Type A | 1 | 1 |

MACsec: HCT prints "RJ-45 Port - MACsec Support? Y" for every column, and the
guide's Benefits section says "MACsec AES-256 encryption capability is supported
on all RJ-45, SFP, and SFP+ network ports". That is a hardware fact with no
capability token in `engine/device.js`, so it lives in `notes`.

Numbering follows hardware guide Table 114, "CLI Equivalents of Terms Used in the
Documentation for EX4400 Switches": PIC 0 is the built-in network ports, PIC 1 is
"QSFP28 ports numbered 0 and 1" (Virtual Chassis ports by default on every model
but the -24X, where they are native front-panel uplinks), and PIC 2 is the
extension-module slot. The guide's Default Configuration prints the PIC 0 names
(`ge-0/0/0` … `ge-0/0/47`) and the PIC 2 names under both speed spellings
(`et-0/2/0-3` for the 4x25G module, `xe-0/2/0-3` for the 4x10G one), which is how
Junos renames a port by negotiated speed. It never prints a PIC 1 name; those
follow from Table 114 (ports 0 and 1) plus the `<type>-<fpc>/<pic>/<port>` form,
with `et-` the 40/100G prefix the same guide uses for `et-0/2/0`. Hence
`et-0/1/0` and `et-0/1/1`.

HCT keeps the two cages under High Availability — "Virtual Chassis Port Count" 2,
"Port Type" QSFP28, "Count of Devices in Virtual Chassis" 10 — and the datasheet
lists them as `100GbE/40GbE Ports (max with module) 2(3)`, so the cages are
modelled 100G with `speedCaps` [40000, 100000] and the description says they are
VC ports by default.

## 3. The extension module is not modelled

The guide, "Extension Modules in EX4400 Switches":

> Extension modules and transceivers are not part of the shipping configuration.
> You must order them separately.

and every model's shipping list reads "We ship the switch preinstalled with one
power supply, two fan modules, one cover for the empty extension module slot, and
one cover for the empty power supply slot." The catalogue therefore models PIC 1
only; PIC 2 is a covered empty slot, named in `notes`, not four invented ports of
a module nobody ordered. This is the opposite call from the EX4300's
`EX-UM-4X4SFP`, and deliberately so: EX4100's SFP+ bank is built in and always
present, while this one is an order option.

## 4. PoE — 24P, 48P, 48XP only

All three are 802.3bt (PoE-bt) at 90 W per port on every RJ-45 port (HCT "Power
per Port" 90 W, "Power Standard" 802.3bt, "PoE Supported Port Count" 24/48/48).
Hardware guide Table 90, "EX4400 AC Power Supply Ratings and PoE Budget in
Watts":

| Model | Shipped PSU | PoE budget, 220 V (1 PSU / 2 PSU) | PoE budget, 110 V (1 PSU / 2 PSU) |
|---|---|---|---|
| EX4400-24P | 1050 W AC | 783 W / 1806 W | 783 W / 1806 W |
| EX4400-48P | 1600 W AC | 1310 W / 2200 W | 773 W / 1796 W |
| EX4400-48XP | 2000 W AC | 1650 W / 3600 W | 724 W / 1748 W |

The as-shipped single-supply 220 V figure is recorded in `poe.budgetW` — the same
rule as EX4300-48P (925 W of 1440 W) and EX4100-48P (740 W of 1440 W). HCT's
"Maximum PoE Budget" column (2160 / 2200 / 3600 W) is the two-supply ceiling with
the biggest PSU each model takes, and is quoted in `notes` rather than in the
budget. The 110 V derate is real and is stated in `notes` too: a 48XP on 110 V
delivers 724 W on one supply, not 1650 W.

24P and 48P cannot take the 2000 W AC supply at all (Table 90 note: "EX4400-24P,
EX4400-24MP, EX4400-48P, and EX4400-48MP are not supported with 2000 W AC PSU").

## 5. Power supply, airflow, weight, noise

Shipped PSU and first Junos release from the hardware guide's per-model "Switch
Models, Shipped Components, and First Junos Release" tables (8, 11, 23, 26 and
the 48P/48XP equivalents); airflow and noise from HCT:

| Model | PSU fitted | Airflow | Weight, no FRUs | Acoustic max |
|---|---|---|---|---|
| EX4400-24T | JPSU-550-C-AC-AFO | front-to-back | 6.5 kg | 41.68 dB |
| EX4400-24T-AFI | JPSU-550-C-AC-AFI | back-to-front | 6.5 kg | 46.03 dB |
| EX4400-24T-DC | JPSU-550-C-DC-AFO | front-to-back | 6.45 kg | 42.54 dB |
| EX4400-24T-DC-AFI | JPSU-550-C-DC-AFI | back-to-front | 6.45 kg | 46.54 dB |
| EX4400-24P | JPSU-1050-C-AC-AFO | front-to-back | 6.9 kg | 44.23 dB |
| EX4400-48T | JPSU-550-C-AC-AFO | front-to-back | 6.71 kg | 42.87 dB |
| EX4400-48T-AFI | JPSU-550-C-AC-AFI | back-to-front | 6.71 kg | 44.64 dB |
| EX4400-48T-DC | JPSU-550-C-DC-AFO | front-to-back | 6.66 kg | 42.73 dB |
| EX4400-48T-DC-AFI | JPSU-550-C-DC-AFI | back-to-front | 6.66 kg | 44.72 dB |
| EX4400-48P | JPSU-1600-C-AC-AFO | front-to-back | 7.22 kg | 44.68 dB |
| EX4400-48XP | JPSU-2000-C-AC-AFO | front-to-back | 5.97 kg | 42.32 dB |

All eleven are first Junos OS 21.1R1 except EX4400-48XP, which is 24.2R1-S1
(Table 23). HCT agrees on the PSU model per column.

## 6. Throughput — and one table that disagrees with itself

Datasheet, "Performance":

- EX4400-24P/24T: 324 Gbps unidirectional / 648 Gbps bidirectional, 482 Mpps
- EX4400-48XP/48T: 348 / 696 Gbps, 517 Mpps
- EX4400-48P: 517 Mpps (listed with 48XP/48T)

HCT "Performance (Routing/Switching)" gives the same split and adds the figure the
datasheet's Gbps list omits: the 48P column reads 348 Gbps / 696 Gbps / 517 Mpps,
identical to 48T. Hardware guide Table 21 (48P) prints "324 Gbps unidirectional,
648 Gbps bidirectional" — the 24-port figure on a 48-port box, against HCT and
against its own datasheet's Mpps row. Two sources beat one, and the arithmetic
prefers them: 48 x 1G + 2 x 100G is 248 Gbps of port bandwidth, so a 324 Gbps
unidirectional ceiling on the 48P would put it below the 48T's 348 Gbps with the
same ports. The 696 Gbps figure is recorded, and Table 21's sentence is named in
`notes` so a reader who finds it knows it was seen.

## 7. What this note does not cover

- `EX4400-24X` (24x 1/10G SFP+, 100G on the front panel), `EX4400-48F` (36x 1G
  SFP + 12x 1G/10G SFP+), `EX4400-24MP`, `EX4400-48MP`, `EX4400-48MXP` — the
  fiber and multigig branches, next increment.
- The spare `-S` chassis (`EX4400-24T-S` etc.): shipped without PSUs or fans, so
  not a shipping configuration.
- Redundant PSUs, fan trays, and the three extension modules as orderable parts.
