# EX4400 — the fiber branch: 24X and 48F, front-panel QSFP28, and a datasheet table that lost its labels

Read 2026-12-09, the third increment on the EX4400 line, after
`juniper-ex4400-1g-branch.md` (#2103, the eleven 1G-copper SKUs) and
`juniper-ex4400-multigig-branch.md` (#2109, 24MP/48MP plus the 48MXP blocker).
This one covers the two fiber models the datasheet names, `EX4400-24X` and
`EX4400-48F`, which are now in the catalogue as `devices/juniper/ex4400-24x.json`
and `devices/juniper/ex4400-48f.json`.

Sources

- EX4400 Switch Hardware Guide (PDF): <https://www.juniper.net/documentation/us/en/hardware/ex4400/ex4400.pdf>
  — Tables 14-19 (per-model port/throughput/PSU tables), Table 114 (CLI equivalents),
  Table 115 (typical acoustic noise).
- EX4400 Models and Specifications (HTML): <https://www.juniper.net/documentation/us/en/hardware/ex4400/topics/concept/ex4400-models.html>
- EX4400 Datasheet (HTML): <https://www.juniper.net/gb/en/products/switches/ex-series/ex4400-line-of-ethernet-switches-datasheet.html>
- Datasheet text layer (mirror, used for the Mpps list and Table 1):
  <https://cdn.blueally.com/networkscreen/datasheets/ex-series/ex4400-line-of-ethernet-switches-datasheet.pdf>
- Interfaces User Guide for Switches (PDF): <https://www.juniper.net/documentation/us/en/software/junos/interfaces-ethernet-switches/interfaces-ethernet-switches.pdf>
  — Table 28 (naming conventions), Table 37 (48F port speeds), Table 38 (24X port speeds).

## 1. What the two models are

| Model | Access ports | PoE | 10GbE (max with module) | 100G/40G (max with module) | Throughput | Mpps | PSU shipped |
|---|---|---|---|---|---|---|---|
| EX4400-24X | 24x 1G/10G SFP/SFP+ | none | 24 (28) | 2 (3) | 1080 Gbps | 803 | 550 W AC |
| EX4400-48F | 36x 1G SFP + 12x 1G/10G SFP+ | none | 12 (16) | 2 (3) | 696 Gbps | 678 | 550 W AC |

Both are the same 1U chassis as the rest of the line (17.39 in wide, 15.71 in deep
without FRUs, two PSU slots, two fan modules, one extension-module slot), but with
the **550 W** supply rather than the 1050/1600/2000 W units the copper models use —
because neither model is a PSE, so there is no PoE budget anywhere in the table.
Datasheet Table 1 gives both `0` PoE++ ports with `N/A` budgets, and hardware guide
Table 114 describes their built-in ports purely as BASE-X cages. That is why
neither spec carries a `poe` block or the `poe-pse` capability: the 48F is the
fiber sibling of the 48T/48XP, not of the 48P.

Mpps figures are the datasheet's 64-byte list ("EX4400-24X 803 Mpps",
"EX4400-48F 678 Mpps"); Gbps are hardware guide Table 15 (24X) and Table 18 (48F).
The 24X's 1080 Gbps / 803 Mpps pair is identical to the EX4400-24MP's — same
24-port ASIC population, optics instead of copper — and the 48F's 696 Gbps is the
same capacity as the 48XP copper box at 678 vs 517 Mpps, which is what 48 cages
instead of 48 PSEs buys.

## 2. Port numbering: ge- then xe- on the 48F, one block on the 24X

The 24X is the simple one: 24 SFP/SFP+ cages, numbered 0-23, PIC 0, each running
1G or 10G with **10G as the default** (interfaces guide Table 38: "PIC 0 24 (0-23)
fixed ports — 1 GbE, 10 GbE; default 10 GbE"), so the block is `xe-0/0/0-23` under
Table 28's "10-Gigabit Ethernet Interfaces — Prefix is xe-".

The 48F is the interesting one, because one PIC holds two populations that do not
share a prefix:

| PIC 0 | Ports | Speeds | Default | Prefix |
|---|---|---|---|---|
| 36 SFP cages | 0-35 | 100M / 1G | 1G | `ge-0/0/0-35` |
| 12 SFP+ cages | 36-47 | 1G / 10G | 10G | `xe-0/0/36-47` |

Interfaces guide Table 37 gives exactly that split ("36 built-in (SFP) ports
(Numbered 0 through 35) — 100 Mbps/1 Gbps, default 1 Gbps"; "12 built-in (SFP+)
ports (Numbered 36 through 47) — 10 Gbps, 1 Gbps, default 10 Gbps"), and hardware
guide Table 18 agrees in its note: "Ports 0 to 35 - 100Mbps, 1000Mbps Base-X;
Ports 36 to 47 - 1000M, 10G Base-X".

Note where the fast group sits: **36-47, the high end** — the same arrangement the
48MP uses, and the opposite of the EX4300-48MP (where a multigigabit block of
`mge-` ports follows 24 `ge-` ports). Anyone porting a lab from an EX4300-48MP to
an EX4400-48F has to move their uplinks from 24-47 to 36-47.

## 3. One hardware-guide cell oversells the SFP+ group

Table 18's "Built-in ports" line calls ports 36-47
"100/1000/2500/5000/10000BASE-X" — i.e. 2.5G and 5G as well. Three other vendor
statements contradict it:

1. The note in the same table, two lines later: "Ports 36 to 47 - 1000M, 10G Base-X".
2. Interfaces guide Table 37: supported speeds 10 Gbps and 1 Gbps only.
3. Datasheet Table 1: "12-port 1000/10000BASE-X".

The catalogue records 1G/10G and claims nothing above 10G. (The header line looks
copied from the 48MP's multigigabit row, the same way Table 40's "SFP+" label was
copied from the EX4100-48MP — see section 3 of the multigigabit note.)

Two smaller traps in the same table, both carried into the spec's notes rather than
its speedCaps:

- With a **1G SFP-T copper** transceiver, ports 0-35 additionally accept 10 Mbps and
  100 Mbps Base-T ("1G SFP-T speed: Ports 0 to 35 - 10Mbps, 100Mbps, 1000Mbps
  Base-T; Ports 36 to 47 1000Mbps Base-T"). Those rungs belong to the transceiver,
  not to the cage, so they are not in `speedCaps`.
- "For ports 36-47 these optics EX-SFP-1FE-[FX/SX/LX] do not support auto
  negotiation" — a 100BASE-FX/SX/LX optic in a 10G cage is fixed-speed.

The 48F's 1G cages are also where the 10/100/1000BASE-X wording in Table 18's
header comes from: BASE-X at 10 Mbps is not a thing, but a copper SFP-T is.

## 4. The 24X puts its 100G cages on the front panel — and they are not VCPs

Every other EX4400 carries its two QSFP28 cages on the back. The 24X carries them
on the **front**, next to the 24 SFP+ cages (hardware guide Figure 16, items 3 and
9), and the datasheet says so from the other direction: "These ports are located on
the front-panel for EX4400-24X and on the rear-panel for the remaining EX4400
switches."

Two consequences a lab will notice:

- The CLI name is unchanged. Hardware guide Table 114 still lists "PIC 1 — One of
  the following: 2x100G QSFP28 VCP, 2x100G QSFP28 (EX4400-24X)", and interfaces
  guide Table 38 lists "PIC 1 — 2x100G (network ports or virtual chassis ports)".
  So the front cages are `et-0/1/0-1`, **not** `et-0/0/24-25`; PIC 0 stays the 24
  SFP+ ports. The panel position and the PIC number are unrelated on this model.
- They are **not** Virtual Chassis ports as shipped. Same datasheet passage:
  "...configured as Virtual Chassis ports by default (**except for EX4400-24X**)".
  The 24X forms a virtual chassis only over HGoE — "you can configure the QSFP28
  ports as VCPs by using the `request virtual-chassis mode hgoe` CLI command", and
  "a virtual chassis consisting of only EX4400-24X switches ... must use HGoE".
  The spec therefore models the pair as ordinary 100G/40G network ports, which is
  what they are out of the box. Both cages can be split into 4x25G or 4x10G; that
  channelization is not modelled, consistent with the rest of the family.

## 5. Power, weight, noise — and why Table 115 beats the datasheet here

Table 115 of the hardware guide ("Typical Acoustic Noise for EX4400 Switches") is
the clean source the multigigabit note wished it had had:

| Model | One 550 W AC AFO | Two 550 W AC AFO | One 550 W DC AFO | One 550 W VDC |
|---|---|---|---|---|
| EX4400-24X | 42.71 dB(A) | 42.24 | 43.32 | — |
| EX4400-48F | 43.23 dB(A) | 43.35 | 43.71 | 41.86 |

Both specs quote these. The datasheet's Table 5 text layer, by contrast, slides its
row labels one product up — the defect already recorded in section 5 of
`juniper-ex4400-multigig-branch.md`. That is worth restating as an **open question**
rather than a settled fact: Table 115's values for the 24MP (46.11 dB with the
shipped 1050 W supply) and the 48MP (44.16) are several dB below the 47.39/52.41 and
45.56/49.28 pairs the two MP specs currently quote from the datasheet. Either the
datasheet is publishing a full-fan maximum and Table 115 a typical measurement, or
the MP specs inherited scrambled numbers. Nothing in either document says which.
This increment left the MP specs alone (they are not this increment's subject and
the "max" reading is defensible); a follow-up should settle it against HCT's
per-model "Acoustic Noise Level (Max)" column, which for 48P/24P/48XP reproduces
Table 115's two-supply figures exactly (44.68 / 44.23 / 42.32).

Chassis weights without FRUs: 24X 6.7 kg, 48F 6.65 kg (hardware guide Tables 15 and
18). First Junos OS: 21.1R1 for both (Tables 14 and 17).

## 6. What this note does not cover

- The `-AFI` (back-to-front airflow), `-DC` and `-DC-AFI` variants of both models.
  They are the same chassis with the airflow or the supply swapped, so they are not
  modelled separately — the same rule the 1G branch used for the -AFI/-DC SKUs.
- The `-S` spare chassis (`EX4400-24X-S`, `EX4400-48F-S`): shipped without PSUs or
  fans. The 48F-S is the only 48F that accepts the 550 W **VDC** supply ("You must
  not install a mix of AC,DC, and VDC power supplies in the same chassis").
- The extension modules as orderable parts (EX4400-EM-4S / -4Y / -1C). PIC 2 ships
  covered on every model: "Extension modules and transceivers are not part of the
  shipping configuration."
- `EX4400-48MXP`, still blocked on port numbering — see section 6 of
  `juniper-ex4400-multigig-branch.md`. That is now the only EX4400 SKU named by the
  datasheet that is not in the catalogue.
