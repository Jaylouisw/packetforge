# 50G: the one Ethernet rung the cage table offered and the shelf did not

`CAGE_MEDIA.sfp56` names five media — `50gbase-sr`, `50gbase-lr`, `25gbase-sr`,
`25gbase-lr`, `dac-25g`. Two of them resolved to a catalogue part before this
change, two did not, and the fifth is a cable assembly rather than a module. It is
the only place in the whole cage table where a medium was offered with nothing
behind it: the catalogue's ladder ran 1G, 10G, 25G, 40G, 100G, 200G, 400G and
skipped 50G, because the device that carries it arrived after the 25G rows were
written.

## The census

Eight interfaces in `devices/` sit in an `sfp56` cage, all in one model:

| Model | Ports | Cage | `speedCaps` |
|---|---|---|---|
| MikroTik CRS812-8DS-2DQ-2DDQ | 8 (`SFP56-1` … `SFP56-8`) | `sfp56` | 25000, 50000 |

That model's two QSFP56 and two QSFP-DD ports are not part of this question:
`CAGE_MEDIA.qsfp56` offers `100gbase-sr4`/`lr4` and 200GBASE-DR4/FR4 (both
covered since #2275), and a 50G QSFP56 link is not a media id here at all — 50G
on a QSFP56 cage is two 25G lanes, which is a different module from an SFP56
50G-PAM4 optic and cannot be described as `50gbase-sr`.

## The sweep that found it

The per-rate tests each pin one rung after somebody notices it. This change adds
the class-level version: walk every fibre medium every Ethernet optical cage
offers (`sfp`, `sfp+`, `sfp28`, `sfp56`, `qsfp+`, `qsfp28`, `qsfp56`, `qsfpdd`,
`cfp2`, `xfp`), at seven port rates, and require each distinct cage/media pair to
resolve to a catalogue row with the same standard name and line rate.

**55 distinct pairs. Two unresolved, both in `sfp56`.** Nothing else in the table
is missing a part, so this is the last Ethernet gap of its kind; the FC cages are
excluded from the sweep on purpose (see "Still open" below) and are pinned by
their own block.

## The two modules

Both are Cisco 50GBASE SFP56 modules, from **Cisco 50GBASE SFP56 Modules data
sheet** (C78-2733233-02, updated 2026-09-09):
<https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/transceiver-modules/50gbase-sfp56-modules-ds.html>

| Part | Class | Form factor | λ | Reach | Table 3 row |
|---|---|---|---|---|---|
| SFP-50G-SR-S | 50GBASE-SR | SFP56 (`sfp56`) | 850 nm MMF | 70 m OM3 / 100 m OM4 / 100 m OM5 | 850 / MMF / 50 µm / 2000 (OM3) 70 m, 4700 (OM4) 100 m, 4700 (OM5) 100 m |
| SFP-50G-LR-S | 50GBASE-LR | SFP56 | 1310 nm SMF | 10 km (15 km printed) | 1310 / SMF / G.652 / 10/15 km |

Both are **dual-rate**: the same module runs 25GBASE-SR / 25GBASE-LR at 25G NRZ,
which is why Cisco sells them as 25/50GBASE and why the 25G rows in the
catalogue are not the last word on them. Connectors and cabling, from the same
document: "dual LC/PC connector (SFP-50G-SL, SFP-50G-SR-S, SFP-50G-LR-S and
SFP-50G-ER-I)".

## Two figures that are quoted conservatively, and why

**The LR row says 10 km, not 15 km.** Table 3 prints `10/15 km` for
SFP-50G-LR-S. `engine/media.js` rates `50gbase-lr` at `maxRangeM: 10000`, and
`test/optics-catalogue.test.js` pins a catalogue row's reach to the figure the
link validator enforces. Quoting 15 km would put a reach in the inspector that
the validator refuses at 10.1 km — the same trap the 4G Fibre Channel row
documents (Cisco reaches 380 m on OM3, the validator stops at 150 m). The 15 km
is a media-table question, not a row edit.

**The SR row says 100 m, which is the OM4/OM5 column.** OM3 is 70 m. The media
table carries one number per medium and the catalogue has one row per part, so
the row quotes the medium's figure (100 m) and the note carries the OM3 number.
This is the same shape as 1000BASE-SX (550 m = OM2) and 32GFC-SW (70 m = OM3).

## Parts deliberately left out

- **SFP-50G-SL** — 20/30/30 m on OM3/4/5, a "short link" reach class. There is
  no `50gbase-sl` medium and adding one would change the cage table, which is
  outside a catalogue change.
- **SFP-50G-BXD-I / BXU-I** (BR10, 10 km single strand) and **BX40D-I / BX40U-I**
  (BR40, 40 km) — single-strand BiDi pairs. `engine/media.js` has no 50G BiDi
  medium, so a row would be a part no port can be offered; the 1G and 10G BiDi
  rows exist because those media do.
- **SFP-50G-ER-I** — 40 km duplex SMF, again a reach class with no medium.
- The **SFP-50G-CU*m** copper cables — `dac-50g` is not a medium either.

## Still open

- **DAC/AOC media have no catalogue at all** (`dac-1g`, `dac-10g`,
  `dac-10g-active`, `aoc-10g`, `dac-25g`, `dac-40g`, `dac-100g`). They are cable
  assemblies, not transceivers, so they belong in a different catalogue file or
  in the cable matrix — not in `transceivers.json`. The sweep skips them
  explicitly so this is a recorded decision rather than an oversight.
- **64G and 128G Fibre Channel** stay unnamed for the reasons in
  [fibre-channel-optics-parts.md](fibre-channel-optics-parts.md): `engine/media.js`
  rates `64gfc-sw` at 30 m where Cisco prints 70 m OM3 / 100 m OM4, and lists
  `128gfc-sw` as duplex LC where the only module that implements it is MPO-12.
