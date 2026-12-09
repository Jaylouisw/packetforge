# Arista 7050X4 — eight models on the sheet, five in the catalogue, three waiting on a cage name

Read 2026-12-09, one increment after the 7800R3 chassis family. The catalogue already held every
7050X3 member and the 7060X/7260X fixed boxes, but nothing from the 7050X4 series — the fourth
generation of the 7050X line and the family Arista points at 400G top-of-rack.

Sources

- 7050X4 Series Data Sheet, 03-0057-27, Aug 27 2025:
  <https://www.arista.com/assets/data/pdf/Datasheets/7050X4-Datasheet.pdf> (Model Overview p.2-3,
  Technical Specifications p.8-9, optics p.12, ordering p.14-16)
- 7050X4 Series Quick Look, 11-0029-04, Dec 22 2023:
  <https://www.arista.com/assets/data/pdf/Datasheets/7050X4-Series-Quick-Look.pdf>
- 7050X4 Series Quick Start Guide, Overview and Specifications:
  <https://www.arista.com/en/qsg-7050x4-series/7050x4-series-overview>
- 7050X4 Series product page: <https://www.arista.com/en/products/7050x4-series>
- EOS User Manual, *Referencing Multi-lane Ports*: <https://www.arista.com/en/um-eos/eos-ethernet-ports>

## 1. The eight models

The datasheet's Technical Specifications spread prints eight Ports cells across two pages (three on
p.8, five on p.9). `pdftotext -layout` interleaves them — on p.8 it puts `144` beside
`MACsec enabled ports` and `128 + 2` beside `CPU` — so the table below was taken from the same PDF's
`-table` mode, which keeps each value under its own column header.

| Model | Ports (datasheet p.8-9) | RU | Throughput | Typical / max power | In catalogue |
|---|---|---|---|---|---|
| 7050DX4-32S | 32x QSFP-DD 400G + 2x SFP+ | 1RU | 12.8 (25.6) Tbps | 353 W / 880 W | yes |
| 7050PX4-32S | 32x OSFP 400G + 2x SFP+ | 1RU | 12.8 (25.6) Tbps | 353 W / 880 W | **no** — OSFP cage |
| 7050DX4M-32S | 32x QSFP-DD 400G + 2x SFP+ (MACsec on 16) | 1RU | 12.8 (25.6) Tbps | 423 W / 1208 W | yes |
| 7050SDX4-48D8 | 48x SFP-DD 100G + 8x QSFP-DD 400G | 1RU | 8.0 (16) Tbps | 165 W / 520 W | **no** — SFP-DD cage |
| 7050SPX4-48D8 | 48x DSFP 100G + 8x QSFP-DD 400G | 1RU | 8.0 (16) Tbps | 156 W / 520 W | **no** — DSFP cage |
| 7050CX4-24D8 | 24x QSFP56 200G + 8x QSFP-DD 400G + 2x SFP+ | 1RU | 8.0 (16) Tbps | 226 W / 465 W | yes |
| 7050CX4M-48D8 | 48x QSFP28 100G + 8x QSFP-DD 400G + 2x SFP+ (MACsec on 56) | 2RU | 8.0 (16) Tbps | 390 W / 740 W | yes |
| 7050X4-48Y-4DF | 48x SFP25 25G + 4x QSFP-DD 400G | 1RU | 2.8 (5.6) Tbps | 120 W / 223 W | yes |

The Quick Look (Dec 2023) names seven models and has no 48Y-4DF column; the datasheet (Aug 2025) and
the Quick Start Guide's scope table both list it, so it is the sheet's newer member and the datasheet
wins. Two power rows disagree between the two vendor documents for that model — the Quick Look's
table stops at seven columns, the QSG prints `190 W / 179 W` where the datasheet prints `120 W / 223 W`
— and the spec follows the datasheet, which is both newer and internally consistent with the
`PWR-511-AC` row it sits beside.

## 2. Why only five

The three absent members need a cage the engine has no name for, which is a vocabulary change in
`engine/media.js`, not a catalogue edit:

| Model | Cage | What happens today |
|---|---|---|
| 7050PX4-32S | `osfp` | not in `engine/media.js`'s cage table |
| 7050SDX4-48D8 | `sfpdd` | same |
| 7050SPX4-48D8 | `dsfp` | same |

Measured, not assumed: a throwaway copy of the 32S spec with `qsfpdd` rewritten to `osfp` and run
through the gates produced **32 hard defects**, one per port — `resolved cage "osfp" is not modelled
by the engine ... it presents as RJ45 copper and has no mating rule, so every cable is refused with
"cannot mate RJ45 to RJ45"`. `scripts/audit-port-types.js` gates that as HIGH, so an OSFP spec cannot
land in this stream. This is the same blocker that keeps 7280PR3-24 and 7280CR3-32P4 out of
`devices/arista/` (`research/arista-7280r3-series-census.md`), now with a measurement behind it.

There is a second, independent question for the two D8 models: whether EOS prints an SFP-DD or DSFP
cage as `Ethernet48` or `Ethernet48/1`. Both are two-lane cages that take 100G and 50G modes, so the
EOS rule ("multi-lane ports use `Ethernet <port #>/<lane #>`") points at `/1`, but no Arista document
in hand prints those names and the community NetBox file for the 7050SDX4-48D8 writes them flat.
Adding them would mean choosing one of those on the rule alone, with the port names as the only
unprinted field in the file. They wait for a `show interfaces status` from either box — the same
capture issue #2156 asks for on the 7260QX-64.

## 3. Port names: what is printed, what follows the rule

- **Printed by Arista.** The 32S pair: the EOS 4.31.2F release notes carry "Removing an SFP BASE-T
  transceiver from Ethernet33 or Ethernet34 may cause the forwarding agent to restart", scoped to
  `DCS-7050DX4-32S` and `-F`. Nothing else in this family is printed.
- **Follow the EOS rule.** Every 400G cage is `<port>/1`: multi-lane, and its `/1` is the primary lane
  even when the cage runs as one 400G interface. Every 25G SFP28 access cage on the 48Y-4DF is flat
  `Ethernet<port>`, single-lane, because a 25G SFP cage cannot be subdivided.
- **Derived, and marked as such.** The 24D8's SFP+ pair (`33`/`34`), the CX4M's pair (`57`/`58`) and
  the 48Y-4DF's four uplinks (`49/1`-`52/1`) are placed by panel order: access cages first, then the
  400G group, then the pair — the shape the 32S prints. Each file's notes say which is which.

## 4. Numbers on the sheet that are not read per port

The maxima rows count lanes, not cages, and not consistently:

- `Max 10GbE Ports` prints `128 + 2` on the three 32S columns: 128 breakout lanes plus the pair.
  That is where the pair's 1G comes from; the `+ 2` is the only part of the row read as ports.
- `Max 40GbE Ports` prints `40` for the 24D8 and `64` for the CX4M-48D8, against 32 and 56 physical
  cages; `40` is not even the cage count of either group. So the QSFP28/QSFP56 `speedCaps` follow the
  Model Overview's prose (24D8: 200G/100G; CX4M: 100/50/25/10G) and the rows are recorded in the
  notes rather than read as per-port claims.
- `Max Interfaces` prints `72 + 2` for the two 48-port 100G members and `72` for the SFP-DD/DSFP
  pair — the `+ 2` is again the SFP+ pair, and its presence is part of the evidence that the 24D8 has
  one at all.

The 32S trio's ladder needs none of this: the prose says "a choice of 7 speeds ... 400GbE, 200GbE,
100GbE, 50GbE, 40GbE, 25GbE and 10GbE", and that is what the spec stores.

## 5. Two smaller readings

- **"SFP25".** The 48Y-4DF's access cages are called `SFP25` in the datasheet's Ports cell; the
  product page prints the same 48 ports as "25G SFP28". The spec stores `connector: sfp28` at 25G
  with 1000/10000/25000 accepted, because SFP25 is Arista's rate-name for the SFP28 cage, not a
  different cage.
- **MACsec is a port set, not a port flag.** No schema field models it, so the 16 encrypted cages of
  the DX4M-32S (footnote 5: "ports 1-8 and 25-32") and the 56 of the CX4M-48D8 ("MACsec ports 56",
  every cage on the box) live in the specs' notes. A spec that omitted them would still satisfy the
  simulator; a lab that assumed all 32 of the DX4M's cages were encrypted would be wrong.

## 6. What the specs deliberately do not claim

- The management port, RS-232 RJ-45 console and USB port the table lists for every model — the same
  omission every Arista spec in the catalogue makes.
- Fan counts and weights beyond what the spec rows state per column: the p.9 spread prints `4 (N+1)`
  and `3 (N+1)` fans across five columns without repeating them, and a fan tray is not a port.
- Packet buffer for four of the five: the row prints two values (`82 MB`, `40 MB`) across five
  columns and `-table` mode cannot say which column each belongs to. Only the 32S trio's `132 MB` is
  unambiguous, and only that is stored.
