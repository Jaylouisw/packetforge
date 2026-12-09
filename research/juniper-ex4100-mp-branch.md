# EX4100 — the multigigabit branch: `-24MP` and `-48MP`

Read 2026-12-09. The last named hole in the EX4100 line. These two models are a
separate HCT product from the seven 1G SKUs (HCT `EX4100/hwspecs` has seven
columns and none of them is an `-MP`), so the census here comes from the
hardware guide's per-model tables and the datasheet, not from HCT.

Sources

- EX4100 Switch Hardware Guide (PDF): <https://www.juniper.net/documentation/us/en/hardware/ex4100/ex4100.pdf>
  - Table 15/16 (24MP), Table 17/18 (48MP): shipped components, physical
    specifications, built-in ports, PoE ports.
  - Table 33: PoE budget planning for the MP pair.
  - Figures 19-26: front and rear panel callouts.
  - Table 64: CLI equivalents of terms (PIC 0/1/2).
- EX4100 Line of Ethernet Switches Datasheet:
  <https://www.juniper.net/gb/en/products/switches/ex-series/ex4100-line-of-ethernet-switches-datasheet.html>
  (text layer: <https://cdn.blueally.com/networkscreen/datasheets/ex-series/ex4100-line-of-ethernet-switches-datasheet.pdf>)
  Table 1 (SKU matrix), Packet Switching Capacities, L2/L3 Throughput, GbE port density, cooling.
- EX4100 and EX4100-F Quick Start: <https://www.juniper.net/documentation/us/en/quick-start/ex4100/ex4100.pdf>
- Interfaces User Guide for Switches (PDF):
  <https://www.juniper.net/documentation/us/en/software/junos/interfaces-ethernet-switches/interfaces-ethernet-switches.pdf>
  Table 44 (24MP port speeds), Table 45 (48MP port speeds), Table 49 (naming
  formats), Table 51 (EX4100-H-12MP naming, the near-miss).
- Port Speed on EX Series Switches:
  <https://www.juniper.net/documentation/us/en/software/junos/interfaces-ethernet-switches/topics/topic-map/port-speed-ex-switches.html>
- PoE User Guide for EX Series: <https://www.juniper.net/documentation/us/en/software/junos/poe/poe.pdf>

## 1. Port census

| | EX4100-24MP | EX4100-48MP |
|---|---|---|
| multigig access | 8 x 100M/1G/2.5G/5G/10GBASE-T, MACsec | 16 x 100M/1G/2.5GBASE-T, MACsec |
| 1G access | 16 x 10M/100M/1GBASE-T | 32 x 10M/100M/1GBASE-T |
| PoE | 24 PoE++ (90 W) | 48 PoE++ (90 W) |
| SFP28 VC | 4 x 10/25G (`et-0/1/0-3`) | 4 x 10/25G |
| SFP+ uplink | 4 x 1/10G, MACsec (`xe-0/2/0-3`) | 4 x 1/10G, MACsec |
| PSU | 1 x 920 W AC AFO + 1 empty slot | same |
| Fans | 2 | 2 |
| Weight (PSU + fan) | 4.57 kg / 10.06 lb | 4.72 kg / 10.41 lb |
| Noise | 33.0 dB | 33.0 dB |

Datasheet Table 1 agrees and adds the port-density rows: 24MP "32 (8 10GbE host
+ 16 1GbE host + 4 10GbE/25GbE + 4 1GbE/10GbE)", 48MP "56 (16 2.5GbE host + 32
1GbE host + ...)". The 24MP is the only EX4100 with ten-gigabit copper.

## 2. PoE

Table 33, PoE Budget Planning Details of EX4100-24MP and EX4100-48MP:

| Model | System budget | PoE budget | Total | PSU power |
|---|---|---|---|---|
| 48MP one PSU | 140 W | 740 W | 880 W | 920 W |
| 48MP two PSU | 140 W | 1620 W | 1760 W | 1840 W |
| 24MP one PSU | 129 W | 740 W | 869 W | 920 W |
| 24MP two PSU | 129 W | 1620 W | 1749 W | 1840 W |

The spec records the as-shipped 740 W, the same rule applied to EX4100-48P
(740 of 1440) and EX4100-24P (740 of 1440). 90 W per port is 802.3bt Type 4;
the datasheet's software-spec list names "IEEE 802.3bt: 90 W Power over
Ethernet". Unlike the 1G branch, no 30 W ceiling: every access port is PoE++.

## 3. Throughput (datasheet only)

- 24MP: 236 Gbps unidirectional / 472 Gbps bidirectional, 351 Mpps.
- 48MP: 212 / 424 Gbps, 315 Mpps.

The 24MP outruns the 48MP in both, which looks like a typo until the port mix is
added up: 8x10G + 16x1G + 4x25G + 4x10G = 236 Gbps, while 16x2.5G + 32x1G +
4x25G + 4x10G = 212 Gbps. The 24MP spends its silicon on eight 10G copper ports;
the 48MP spends it on port count.

## 4. Interface naming — what is published, and the one inference

Published:

- Hardware guide Table 64: PIC 0 is the built-in network ports, "numbered 0
  through 23 or 0 through 47"; PIC 1 is the four SFP28 dedicated Virtual
  Chassis ports; PIC 2 the four SFP+ uplink ports.
- Interfaces User Guide Table 44: ports 0-7 (24MP) are the multi-rate ports at
  100M/1G/2.5G/5G/10G; ports 8-23 are GigE at 10M/100M/1G. Table 45: ports
  0-15 (48MP) multi-rate at 100M/1G/2.5G, 16-47 GigE.
- PoE User Guide: `set poe interface mge-x/y/z` is scoped to "EX4000-12MP/24MP/
  48MP, EX4100-24MP/48MP, EX4400-24MP, EX4400-48MP, EX4400-48MXP,
  EX5200-24MP/48MP models" — so `mge-` is the prefix on these two models.

Not published: a naming table for the EX4100 MP pair. Interfaces User Guide
Table 49 ("Interface Naming Formats for EX4100 Switches") lists only
`ge-0/0/x`, `et-0/1/x` and `xe-0/2/x`; the `mge-0/0/0-7` + `ge-0/0/8-23` rows
that searches surface belong to Table 51, which is the hardened
**EX4100-H-12MP**.

Inference used, and why it is safe enough to record: the multigig ports take
`mge-0/0/0` to the last multigig index, and the GigE ports continue the same
PIC 0 index. That is the convention Juniper prints for three neighbouring
products — EX4100-H-24MP (`mge-0/0/0-7`, `ge-0/0/8-23`), EX4100-H-12MP
(`mge-0/0/0-3`, `ge-0/0/4-11`) and EX4000-12MP/24MP/48MP (mge first, ge
continuing). Table 44/45 fix which port numbers are which, so only the prefix
is inferred, and the prefix itself is quoted from the PoE User Guide. Both
specs state this in `notes` rather than presenting it as a quoted table.

## 5. What was deliberately not claimed

- No per-model power consumption: the guide publishes only Table 33's system
  budget.
- No MACsec on the sixteen / thirty-two 1G ports: the figure captions and the
  built-in-ports bullet attach "MACsec-enabled" to the multigig group and to the
  SFP+ uplinks only.
- No `poeIn`: unlike EX4100-F-12P, nothing in the guide says these can be
  line-powered.
