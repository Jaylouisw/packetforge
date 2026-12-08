# The Aruba CX 6200F uplinks: do all four SFP+ cages take a 1G module?

**Question (one, narrow).** On the four CX 6200F rows in the catalogue — JL724A, JL725A (24-port) and
JL726A, JL727A (48-port) — the first uplink carried `speedCaps: [1000, 10000]` and the other three carried
`[10000]`. All four uplinks are the same `sfp+` cage at the same nominal `10G`. Does HPE distinguish them,
or is the split a residue of an edit that fixed one port?

**Verdict: settled — HPE does not distinguish them. All four uplinks on all four SKUs are "1/10G SFP
ports".** The three narrow cages per model were widened to `[1000, 10000]`.

## Evidence

| Source | Says |
| --- | --- |
| [HPE Aruba Networking CX 6200 Switch Series QuickSpecs, a00059762enw](https://www.hpe.com/us/en/collaterals/collateral.a00059762enw.html), Technical Specifications, **JL724A** | "Description — **24x ports 10/100/1000BASE-T Ports** / **4x 1/10G SFP ports**" |
| Same, **JL725A** | "Description — 24x ports 10/100/1000BASE-T **Class 4 PoE** Ports, supporting up to 30W per port / **4x 1/10G SFP ports** / Supports PoE Standards IEEE 802.3af, 802.3at" |
| Same, **JL726A** | "Description — **48x ports 10/100/1000BASE-T Ports** / **4x 1/10G SFP ports**" |
| Same, **JL727A** | "Description — 48x ports 10/100/1000BASE-T **Class 4 PoE** Ports, supporting up to 30W per port / **4x 1/10G SFP ports**" |
| [HPE Store, CX 6200F 24G 4SFP+ (JL724A)](https://buy.hpe.com/us/en/networking/switches/fixed-port-l3-managed-ethernet-switches/hpe-aruba-networking-cx-6200f-24g-4sfp-switch/p/jl724a) | "Ports — 24x 10/100/1000BASE-T ports / **4x 1/10G SFP ports**"; the differentiator reads "**4x 10G SFP+ Uplinks**" |

"1/10G" on an SFP+ cage is the claim `CAGE_SPEEDS['sfp+']` already encodes as `[1000, 10000]`
(`engine/media.js`), and the same one the engine uses to offer `1000base-sx` on an SFP+ port. The
QuickSpecs count the group as four ports of one kind, not one port and three others.

## What the catalogue said, and what it does

Before this change, `speed 1000` on the first uplink was accepted and on the others was refused:

```
SW(config)#interface 1/1/25
SW(config-if)#speed 1000
Speed 1G on 1/1/25
SW(config-if)#interface 1/1/26
SW(config-if)#speed 1000
% 1/1/26 does not support 1G - it supports 10G
```

That is the same defect class `test/aruba-2930f-sfp-uplink-speeds.test.js` fixed on the 2930F (#1066):
a fix that patched the one port an audit named and left the identical siblings narrow. Here the 24-port
rows split at 1/1/25 and the 48-port rows at 1/1/49, which is the shape of a per-model patch, not a
vendor distinction.

## What was changed

* `devices/aruba/cx-6200f-24g-4sfp.json` (JL724A): 1/1/26-1/1/28 gain `1000`.
* `devices/aruba/cx-6200f-24g-cl4-poe-4sfp.json` (JL725A): 1/1/26-1/1/28 likewise.
* `devices/aruba/cx-6200f-48g-4sfp.json` (JL726A): 1/1/50-1/1/52 likewise.
* `devices/aruba/cx-6200f-48g-cl4-poe-4sfp.json` (JL727A): 1/1/50-1/1/52 likewise.
* All four specs gain `sourceUrl` (the QuickSpecs) and a `notes` field quoting the row for their own SKU —
  they carried neither, so the uplink group had no recorded source at all.
* `test/aruba-cx-6200f-uplink-speeds.test.js` — 64 assertions (20 of them fail on the pre-fix tree): the four cages per model are SFP+, each
  declares 1G and 10G, each offers a 1000BASE-SX optic, `speed 1000` and `speed 10000` are accepted on
  every one of them, `speed 2500` is still refused with the ladder printed, and the access ports stay
  10/100/1000BASE-T.

Nothing else moved: same port names, same `10G` label, same `sfp+` connector, same port counts, no
capability or PoE change.

## Left open, deliberately

* The **6200M** rows (R8Q67A/R8Q68A and the rest) print "4x 1G/10G SFP ports (2x LRM; 2x LRM/MACSec
  256)". The parenthetical is module support (10GBASE-LRM optics, and MACsec on two cages), not a rate
  split — but no 6200M row is in the catalogue yet, so nothing was asserted about them.
* The **6200F 12G** row (R8Q72A, "12G Class4 PoE 2G/2SFP+ 139W", "2x 1G/10G SFP ports; PHYless") and the
  **740W** JL728A are also absent from the catalogue; this pass did not add devices.
* The **3810M 16SFP+ 2-SLOT** in `devices/aruba/` has the same asymmetry (one cage `[1000, 10000]`, fifteen
  `[10000]`) and is a different chassis family — it is not touched here.
