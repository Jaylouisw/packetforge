# EX4400 — the multigigabit branch: mge- ports, PoE budgets, and one model left out

Read 2026-12-09, one increment after `juniper-ex4400-1g-branch.md` (#2103) modelled
the eleven 1G-copper SKUs. This file covers the multigigabit models the datasheet
and hardware guide name — `EX4400-24MP`, `EX4400-48MP`, `EX4400-48MXP` — of which
the first two are now in the catalogue. The third is deliberately not, for a reason
recorded in section 6.

Sources

- EX4400 Switch Hardware Guide (PDF): <https://www.juniper.net/documentation/us/en/hardware/ex4400/ex4400.pdf>
- EX4400 Models and Specifications (HTML): <https://www.juniper.net/documentation/us/en/hardware/ex4400/topics/concept/ex4400-models.html>
- EX4400 Line of Ethernet Switches Datasheet: <https://www.juniper.net/gb/en/products/switches/ex-series/ex4400-line-of-ethernet-switches-datasheet.html>
- Datasheet text layer (mirror): <https://cdn.blueally.com/networkscreen/datasheets/ex-series/ex4400-line-of-ethernet-switches-datasheet.pdf>
- Interfaces User Guide for Switches (PDF — port speed and naming tables):
  <https://www.juniper.net/documentation/us/en/software/junos/interfaces-ethernet-switches/interfaces-ethernet-switches.pdf>
- EX4400-48MXP product specs page: <https://www.juniper.net/us/en/products/switches/ex-series/ex4400-48mxp-ethernet-switch/specs.html>

## 1. Which SKUs exist, and what "M" means

Hardware guide Table 7 sorts the line into three families; the third is the
multigigabit one, and it has exactly three members: `EX4400-24MP`,
`EX4400-48MP`, `EX4400-48MXP`. (The fiber branch — `EX4400-24X`, `EX4400-48F` —
is still unmodelled and is a separate increment again.)

Note the numbering is *not* the 1G family's: the MP models are not "the 48P with
faster ports". Per the datasheet's Table 1 and the ordering list:

| Model | Access ports | 10GbE ports (max with module) | 100GbE/40GbE (max with module) |
|---|---|---|---|
| EX4400-24MP | 24x 100M/1/2.5/5/10GbE | 24(28) | 2(3) |
| EX4400-48MP | 12x 100M/1/2.5/5/10GbE + 36x 100M/1/2.5GbE | 12(16) | 2(3) |
| EX4400-48MXP | 12x 100M/1/2.5/5/10GbE + 36x 100M/1/2.5GbE | 12(16) | 2(3) |

All three are 1U, 17.39 in wide, 15.71 in deep without FRUs, two PSU slots (1+1),
two hot-swappable fan modules, one extension-module slot — the same chassis as the
1G branch, and the same box with a different port ASIC population.

## 2. Ports, speeds and CLI names — the mge- prefix

This is the part the 1G branch could not have known, and the part a lab notices
first: on EX4400 multigigabit models the access ports are **`mge-`**, not `ge-`.

The Interfaces User Guide's naming table for this family ("Naming Formats for
EX4400-48MP and EX4400-24MP Switches", Table 41 in the current PDF) has one row:

> 100-Mbps, 1-Gbps, 2.5-Gbps, 5-Gbps, and 10-Gbps Interfaces → `mge-0/0/0`,
> `mge-0/0/1`, …

There is no `ge-` row, so every RJ-45 access port on these models is `mge-0/0/N`.
The PoE User Guide agrees from the other direction: its legacy-PD command is
`set poe interface mge-x/y/z legacy-pd` for "EX4400-24MP, EX4400-48MP, and
EX4400-48MXP models", against `ge-` for 24P/48P/48XP. Two commands named in one
paragraph for two port spellings on one product line is as direct as this gets.

Port speed tables (Interfaces User Guide, Table 39 for the 24MP and Table 40 for
the 48MP):

| Model | PIC 0 | Speeds | Default |
|---|---|---|---|
| EX4400-24MP | 24 ports, numbered 0-23 | 10G/5G/2.5G/1G/100M | 10G |
| EX4400-48MP | 36 ports, numbered 0-35 | 2.5G/1G/100M | 2.5G |
| EX4400-48MP | 12 ports, numbered 36-47 | 10G/5G/2.5G/1G/100M | 10G |

So the 48MP's fast group is at the **high** end of PIC 0. That is the opposite of
the EX4300-48MP, where the multigigabit block is `mge-0/0/24-47` after 24 `ge-`
ports with a different prefix. Here the prefix never changes; only the rate ladder
does, and ports 0-35 simply cannot negotiate 5G or 10G.

PIC 1 is the pair of 100GbE QSFP28 cages on the rear panel, numbered 0 and 1, and
PIC 2 is the extension-module slot — the same table the 1G note built `et-0/1/0-1`
from. The 1G branch and these two models therefore agree on the rear cages.

## 3. One table calls the 48MP's 10G group "SFP+", and it is wrong

Table 40 (and the HTML topic it is generated from) reads, for the 48MP:

> 12 built-in **(SFP+)** ports (Numbered 36 through 47) — 10 Gbps / 5 Gbps / 2.5 Gbps / 1 Gbps / 100 Mbps

That cannot be right, on four counts:

1. The hardware guide's own per-model table (Table 33) says `Built-in ports` =
   "100-Mbps/1-Gbps/2.5-Gbps/5-Gbps/10-Gbps **PoE** ports: 12", and "PoE Ports
   (PoE-bt): 48 — delivers upto 90 W per port". An SFP+ cage is not a PSE.
2. The datasheet's ordering line: "EX4400-48MP 12x100M/1/2.5/5/10GbE +
   36x100M/1/2.5GbE ports PoE++".
3. The naming table (Table 41) gives these interfaces the `mge-` prefix, which is
   copper multigigabit; a 10G optical cage would be `xe-`.
4. The EX4100-48MP, whose port-speed table *does* describe "36 RJ45 + 12 SFP+",
   has exactly that shape — the row was copied across families.

Conclusion: 48 copper RJ-45 ports, 12 of which reach 10GBASE-T, all 48 PoE-bt.
The catalogue models all 48 as `mge-0/0/N` with `connector: "rj45"`, which is the
reading every other Juniper document supports.

## 4. PoE — 802.3bt, 90 W a port, three different budgets

Hardware guide Table 90, "EX4400 AC Power Supply Ratings and PoE Budget in Watts"
(rows for the multigigabit models, plus the spares for completeness):

| Model | Shipped PSU | 220 V (1 PSU / 2 PSU) | 110 V (1 PSU / 2 PSU) |
|---|---|---|---|
| EX4400-24MP | 1050 W AC | 753 W / 1776 W | 753 W / 1776 W |
| EX4400-24MP-S | 1600 W AC | 1290 W / 2160 W | 753 W / 1776 W |
| EX4400-48MP | 1600 W AC | 1260 W / 2200 W | 723 W / 1746 W |
| EX4400-48MXP | 2000 W AC | 1650 W / 3600 W | 724 W / 1748 W |

Table 90's note: "EX4400-24P, EX4400-24MP, EX4400-48P, and EX4400-48MP are not
supported with 2000 W AC PSU." The DC table (Table 91) gives the MP spares
2000 W DC at 1680 W / 2160 W (24MP) and 1700 W / 2200 W (48P).

The as-shipped single-supply 220 V figure is recorded in `poe.budgetW`, the same
rule as the 1G branch: 753 W for the 24MP, 1260 W for the 48MP. Both budgets are
small next to the load: 24 x 90 W is 2160 W and 48 x 90 W is 4320 W, so a fully
loaded 24MP needs the second supply and a fully loaded 48MP needs the second
1600 W supply as well. The 48MXP is the only member that can power all 48 ports at
90 W from two supplies (3600 W), and the guide says so explicitly: "up to maximum
value of 90W per port and an average of 75W per port when all 48 ports are loaded
simultaneously using dual PSU at high voltage line".

Every access port on all three models is 802.3bt at 90 W — including the 2.5G-only
ports on the 48MP, which a reader might expect to be the weaker ones.

## 5. Throughput, power, weight, noise

| Model | Throughput (guide) | Mpps | PSU shipped | Weight, no FRUs | Acoustic idle / max |
|---|---|---|---|---|---|
| EX4400-24MP | 540 / 1080 Gbps | 803 | JPSU-1050-C-AC-AFO | 7.07 kg | 47.39 / 52.41 dBA |
| EX4400-48MP | 510 / 1020 Gbps | 758 | JPSU-1600-C-AC-AFO | 7.35 kg | 45.56 / 49.28 dBA |
| EX4400-48MXP | 510 / 1020 Gbps | 758 | JPSU-2000-C-AC-AFO | 7.35 kg | 42.33 / 47.35 dBA |

Mpps from the datasheet's 64-byte list ("EX4400-48MXP/48MP 758 Mpps",
"EX4400-24MP 803 Mpps"); the 48MXP's 1020 Gbps / 758 Mpps are also printed on its
own specs page. Gbps from hardware guide Tables 30/33/36.

The 24MP being *faster* than the 48MP is not a typo: 24 ports that can all run
10GBASE-T are 240 Gbps of access bandwidth, while 12x10G + 36x2.5G is 210. The
24MP also shares the 24X's 803 Mpps, which is the tell that the two are the same
24-port ASIC population with copper instead of optics.

Acoustic figures come from datasheet Table 5, whose PDF text layer slides its
numbers one row up from its labels; they were matched to the products by checking
the four 1G models against HCT's per-model "Acoustic Noise Level (Max)" column
(48P 44.68, 24P 44.23, 48XP 42.32 all land on the right product that way). Treat
these three as ±1 dB.

First Junos OS: 21.1R1 for the 24MP and 48MP (Tables 29 and 32), 24.2R1-S1 for the
48MXP (Table 35) — the 48MXP is the newest member of the family.

## 6. Why EX4400-48MXP is not in the catalogue yet

The 48MXP has the same port mix as the 48MP (12x 10G + 36x 2.5G, 48 PoE-bt
ports, 2x 100G rear cages, 2000 W AC supply) and Juniper publishes all of that.
What Juniper does **not** publish is the numbering: no table in the hardware
guide, the datasheet, the product specs page or the Interfaces User Guide assigns
port numbers to those 48 interfaces. The Interfaces User Guide's naming table is
titled for "EX4400-48MP and EX4400-24MP Switches" and the 48MXP is not in it,
which matters here because the 48MP's own numbering puts the fast group at
36-47 — the opposite of the intuitive layout.

The only table that does number them is NetBox's device-type library, which puts
**12x 5GBASE-T at `mge-0/0/0-11`** and 36x 2.5GBASE-T at `mge-0/0/12-47`: the
fast group at the low end, mirroring the EX4300-48MP's arrangement rather than the
EX4400-48MP's. That is a single non-vendor source, it disagrees with the sibling
model, and the field is one a lab would catch immediately (a 10G port modelled as
a 2.5G port refuses to negotiate). Per the standing rule — an empty array is a
question, a guessed array is a bug — the 48MXP waits for a vendor numbering table
rather than taking NetBox's word for it.

What would unblock it: a Juniper port-speed or naming table that includes
EX4400-48MXP, a `show interfaces` capture from one (the order of `mge-0/0/N` and
their supported speeds), or a Juniper front-panel drawing with numbered ports.
Everything else about the model is already confirmed by two vendor documents.

## 7. What this note does not cover

- `EX4400-24X` (24x 1/10G SFP+), `EX4400-48F` (36x 1G SFP + 12x 1G/10G SFP+) —
  the fiber branch, next increment.
- The `-S` spare chassis (`EX4400-24MP-S`, `EX4400-48MP-S`, `EX4400-48MXP-S`):
  shipped without PSUs or fans, so not a shipping configuration.
- The three extension modules as orderable parts (EX4400-EM-4S / -4Y / -1C); the
  slot ships covered, as on the 1G branch.
