# EX2300-C — the fanless 12-port branch, added as two models

Read 2026-12-09. Reason: `devices/juniper/` held the six 24/48-port EX2300 SKUs but neither compact model, so
the family's fanless branch — the one the datasheet points silent-deployment requests at — did not exist. This
run adds `EX2300-C-12T` and `EX2300-C-12P` and touches nothing else in the family.

## Sources

- HCT (Pathfinder), EX2300-C family: <https://apps.juniper.net/hct/product/EX2300-C/hwspecs> — Overview, Chassis,
  Built-in Network Ports, Other Port Configuration, Power System, Performance, PoE.
- EX2300 Switch Hardware Guide (PDF): <https://www.juniper.net/documentation/us/en/hardware/ex2300/ex2300.pdf> —
  Table 1 (models), Table 3 (chassis), Table 14 (power consumed), Table 15 (AC electrical), rear-panel section.
- EX2300 datasheet (PDF): <https://juniper.vn/public/cuploads/files/datasheet-juniper-ex2300.pdf>.
- Configuring Junos OS on the EX2300 (uplink naming for the -C):
  <https://networkingdocs.hpe.com/documentation/us/en/hardware/ex2300/topics/topic-map/ex2300-configuring-junos-os.html>

## 1. Ports — twelve copper, two cages, and the -C numbering rule

HCT "Built-in Network Ports" gives RJ-45 Port Count 12 for both models; "Other Port Configuration" gives Uplink
Port Count 2, Uplink Port Type SFP+, plus 2 console (RJ-45 + mini-USB Type B), 1 management (RJ-45) and 1 USB
Type A. The hardware guide states the same in prose: "The compact, fanless EX2300-C switches have 12 RJ-45
network ports" and "EX2300-C switches have two 10-Gigabit Ethernet uplink ports".

Names come from the Junos rule for this chassis, which differs from the rest of the family:

> Uplink ports on EX2300 switches except EX2300-C switches are listed as ge-0/1/0 to ge-0/1/3 and xe-0/1/0 to
> xe-0/1/3. Uplink ports on EX2300-C switches as ge-0/1/0 to ge-0/1/1 and xe-0/1/0 to xe-0/1/1.

So the access ports are `ge-0/0/0-11`, and the two cages are modelled as `xe-0/1/0-1` with speedCaps
`[1000, 10000]` — the same convention the 24/48-port specs use for their four cages, where the 1G identity
`ge-0/1/x` is the same physical port.

## 2. PoE — 124 W, and why the arithmetic matters here

Hardware guide Table 1: `EX2300-C-12P`, "All 12 ports", **124 W** maximum system power available for PoE/PoE+.
Table 14 repeats it: 12 PoE-enabled ports, 24 W consumed when no PoE power is drawn, 124 W maximum PoE/PoE+
available. HCT's PoE block agrees on all four fields: 30 W per port, 124 W budget, 12 PoE ports, 802.3at.

The budget is the binding constraint, not the port count:

| Ports at | Draw | Fits in 124 W? |
|---|---|---|
| 4 x 30 W (at) | 120 W | yes |
| 5 x 30 W (at) | 150 W | no |
| 12 x 15.4 W (af) | 184.8 W | no |
| 8 x 15.4 W (af) | 123.2 W | yes |

Standards: 802.3af and 802.3at only. The datasheet's per-family prose ("a maximum system budget of 740 watts",
"740 W") belongs to the 48-port models; Table 1 of the hardware guide is per-model and gives 124 W here, which is
what the catalogue records. The two uplink cages are not PSE ports (`Uplink ports do not support PoE`).

## 3. Power, chassis, performance

| | EX2300-C-12T | EX2300-C-12P |
|---|---|---|
| Draw (guide T14) | 20 W | 24 W with no PoE |
| HCT "AC max power consumption" | 40 W | 170 W |
| AC input | 100-240 V, 50/60 Hz | same |
| Current | 1 A @100 V / 0.5 A @240 V | 2.5 A @100 V / 1.25 A @240 V |
| Weight | 2.47 kg (HCT) / 2.48 kg (T3) | 3.17 kg |
| Size | 4.37 x 27.9 x 24.0 cm, 18.86 in wide with brackets | same |
| Fans | none — fanless | none |
| Switching | 64 Gbps bidir / 32 Gbps unidir, 47 Mpps | same |
| DRAM | 2 GB | 2 GB |

The two power columns are not the same quantity. Table 14 is *measured consumption*; HCT's "AC Max Power
Consumption" is the supply's ceiling, and for the 12P it lines up with 24 W system + 124 W PoE spent through the
supply (≈170 W input). The specs record Table 14 as the draw and say in `notes`/`fabric.note` what the HCT figure
is, rather than letting either number stand unqualified. A reader asking "how much does this box pull" gets 20 W
or 24 W; a reader asking "what will the breaker see at full PoE" gets 170 W.

## 4. What is modelled, what is an alias, what is left out

Table 1 lists six EX2300-C ordering SKUs: the two chassis (`-12T`, `-12P`), each also as `-VC` (Virtual Chassis
licence pre-installed) and `-TAA` (Trade Agreements Act build). The hardware is identical — same ports, same
124 W budget, same supply — so `-VC` and `-TAA` are `aliases` on the two models, not separate specs. Modelling
them as devices would have produced six entries with two distinct port lists.

Left out deliberately: `EX2300-24T-DC` (Table 1 and Table 14 — 24 Gigabit ports, DC power terminals, 55 W, no
PoE). It is a real SKU of the *other* branch and belongs with the 24-port work, not this one.

Also recorded but not modelled: nothing. There is no module slot, no 40G cage and no 802.3bt option on this
chassis, so the port list is complete at fourteen sockets.
