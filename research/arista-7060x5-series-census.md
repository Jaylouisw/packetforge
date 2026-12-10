# Arista 7060X5 — six models on the sheet, two added, three waiting on the 800G rung

Read 2026-12-09, one increment after the 7050X4 fixed boxes. The catalogue already held one member
of this family, `7060DX5-64S`, from an earlier reading of the same PDF; the sheet's other five
columns had never been worked. Two of them land here (the 400G members); three stay out because the
engine has neither an 800G rung nor an OSFP cage — measured, not assumed, below.

Sources

- 7060X5 Series Data Sheet, 03-0059-24, Oct 9 2025 (15 pages):
  <https://www.arista.com/assets/data/pdf/Datasheets/7060X5-Datasheet.pdf> — Model Overview p.2,
  Technical Specifications p.6-7, Ordering Information p.10-15.
- 7060X5 Series Quick Start Guide, DOC-06886-02:
  <https://www.arista.com/assets/data/pdf/qsg/qsg-books/QS_7060X5.pdf> — dimensions, weights, power.
- EOS User Manual, *Referencing Multi-lane Ports*: <https://www.arista.com/en/um-eos/eos-ethernet-ports>

## 1. The six models

The Technical Specifications spread prints three columns on p.6 and three on p.7. `pdftotext` keeps
each column's Ports cell intact, so the table below is read straight off the sheet.

| Model | Ports (datasheet p.6-7) | RU | Throughput | Typical / max power | In catalogue |
|---|---|---|---|---|---|
| 7060DX5-64S | 64x 400G QSFP-DD + 2x SFP+ | 2RU | 25.6 (51.2) Tbps | 489 W / 1716 W | yes (earlier run) |
| 7060DX5-64E | 32x 800G QSFP-DD + 2x SFP+ | 1RU | 25.6 (51.2) Tbps | 548 W / 1247 W | **no** — 800G |
| 7060PX5-64E | 32x 800G OSFP + 2x SFP+ | 1RU | 25.6 (51.2) Tbps | 596 W / 1387 W | **no** — OSFP and 800G |
| 7060DX5-64 | 32x 800G QSFP-DD + 2x SFP+ | 1RU | 25.6 (51.2) Tbps | 548 W / 1247 W | **no** — 800G |
| 7060DX5-32 | 32x 400G QSFP-DD + 1x SFP+ | 1RU | 12.8 (25.6) Tbps | 289 W / 799 W | yes |
| 7060CX5-56D8 | 56x 100G QSFP100 + 8x 400G QSFP-DD + 1x SFP+ | 2RU | 8.8 (17.6) Tbps | 322 W / 818 W | yes |

Both new SKUs are footnoted "E" on the sheet — *subject to an End of Sale announcement*. They are
modelled anyway: the boxes exist in the field, and the footnote is about ordering, not about ports.

## 2. Why the three 800G members stay out

Two separate vocabulary gaps, both in `engine/media.js`:

- **800G has no rung.** `CAGE_SPEEDS.qsfpdd` returns `[40000, 100000, 200000, 400000]`, and the
  media table carries **no 800G medium at all** (`grep -c "800gbase" engine/media.js` → 0). A probe
  through `derivePortHardware` with `{connector:'qsfpdd', speed:'800G', speedCaps:[800000]}` returns
  `maxSpeedMbps: 800000, speedCaps: [800000]` with media filtered down to the 400G members — a port
  that advertises a rate no cable in this project can carry. That is a new speed rung, a new medium
  family and a cable-matrix decision, i.e. an engine change, and this stream does not make those.
- **OSFP is not a cage.** `CAGES` has no `osfp` entry, the same blocker that keeps `7050PX4-32S`,
  `7280PR3-24` and `7280CR3-32P4` out (research/arista-7050x4-series-census.md §2, which measured
  the failure: the cage resolves as RJ45 copper and every cable is refused).

`7060DX5-64E`, `7060DX5-64` and `7060PX5-64E` therefore wait for an 800G rung; the PX5 needs the
OSFP cage as well.

## 3. Port names: nothing printed, everything by the rule

No Arista document in hand prints an interface name for this family. The names follow the EOS rule
that named every other Arista file here — a multi-lane cage is `Ethernet<port>/<lane>`, a single-lane
cage is flat `Ethernet<port>` — applied in the panel order the Ports cell prints:

- `7060DX5-32`: cages 1-32 → `Ethernet1/1`-`Ethernet32/1`; the lone SFP+ is flat `Ethernet33`.
- `7060CX5-56D8`: QSFP100 cages 1-56 → `Ethernet1/1`-`Ethernet56/1`; the 8 QSFP-DD continue at
  `Ethernet57/1`-`Ethernet64/1`; the SFP+ is flat `Ethernet65`.

The single-lane numbers (33, 65) are derived from panel order, not printed — the same derivation the
7050X4 files use for their SFP+ pairs. Each spec's `notes` says which names are derived.

## 4. Maxima rows that are ceilings, not per-port claims

`7060DX5-32`: 200G prints 64 (2 x 32) and 100G prints 128 (4 x 32) — both explained by the cages.
50G, 25G and 10G print 128 each (10G: "128 + 1"), but the Model Overview names only "400GbE, 200GbE
or 100GbE" for this box, so those three are recorded and **not** read as per-port rates.

`7060CX5-56D8`: 100G prints 88 (56 + 4 x 8) and 200G prints 16 (2 x 8) — explained. 50G prints 128
and 10G prints "128 + 1"; neither mode is named for these ports, so both are recorded, not modelled.
The same treatment the 7050CX4-24D8 gives its unexplained 40G row.

## 5. The one place the two vendor documents disagree

For `7060DX5-32` the datasheet prints **289 W / 799 W** (p.7) and the Quick Start Guide's Table 3
prints **289 W / 793 W** for the same `DCS-7060DX5-32`. The spec follows the datasheet: it is the
newer document (Oct 2025) and internally consistent with the `PWR-1511` row beside it. Recorded, not
smoothed — the same call the 7050X4 census made for the 48Y-4DF's two power rows.
