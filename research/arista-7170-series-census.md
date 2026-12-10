# Arista 7170 — four models across two datasheets, and the port numbers the Q&A prints

Read 2026-12-10, one increment after the 7060X5's 400G pair. The catalogue held no 7170 at all. The
family is two shelves, not one: the 7170 data sheet names three models (`7170-64C`, `7170-32C`,
`7170-32CD`) and a *separate* 7170B data sheet names a fourth (`7170B-64C`), a second-generation
Tofino2 box with the same 64-cage panel and a deeper pipeline. All four are modelled.

Sources

- 7170 Series Data Sheet, 03-0041-20, June 28 2024:
  <https://www.arista.com/assets/data/pdf/Datasheets/7170-Datasheet.pdf>
- 7170B Series Data Sheet, 03-0056-12, June 28 2024:
  <https://www.arista.com/assets/data/pdf/Datasheets/7170B-Datasheet.pdf>
- 7170B Series Quick Look, 11-0033-01, Dec 10 2021:
  <https://www.arista.com/assets/data/pdf/Datasheets/7170B-Quick-Look.pdf>
- 7170 Series Q&A, 04-0030-05, May 29 2020:
  <https://www.arista.com/assets/data/pdf/Datasheets/7170-QA.pdf> — the port-mode table in "How many
  ports does each of the switches have?"
- Arista white paper, *7170 Multi-function Programmable Networking*:
  <https://www.arista.com/assets/data/pdf/Whitepapers/7170_White_Paper.pdf> (Table 1, and the
  7170B-64C breakout paragraph)
- EOS naming convention, stated by an Arista maintainer:
  <https://github.com/aristanetworks/sonic/issues/78>
- DCS-7170-64C SONiC port definition (the SFP+ pair as `Ethernet65` / `Ethernet66`):
  <https://github.com/aristanetworks/sonic/issues/75>

Fetching note: `arista.com` served the 7170 PDF on the first `curl` (1.24 MB, 8 pages) and answered the
7170B and Q&A PDFs with the 3 KB "Client Challenge" page instead; the extraction tool got the 7170B
sheet and the Q&A on a retry. The Q&A text below is therefore read from the rendered text layer, which
keeps the port-mode table intact.

The 7170 family page no longer exists: `https://www.arista.com/en/products/7170-series` and its
`/specifications` child both redirect to `/products`, and the 7170 is not in that index any more (the
line is end-of-sale). A search-engine index still quotes the retired comparison table
(`7170B-64C | 7170-64C | 7170-32C | 7170-32CD`, "64 x 100G QSFP 2 x 10G SFP+" for the first two,
"32 x 100G QSFP 2 x 10G SFP+" for the pair). It agrees with the PDFs, and the specs cite the PDFs.

## 1. The spread

| Model | Ports (data sheet) | RU | Throughput | Bpps | Latency | Buffer | Typical / max power | In catalogue |
|---|---|---|---|---|---|---|---|---|
| 7170-64C | 64x QSFP100 + 2x SFP+ | 2RU | 12.8 Tbps | 4.8 | 800 ns | 22 MB | 271 W / 571 W | yes |
| 7170-32C | 32x QSFP100 + 2x SFP+ | 1RU | 6.4 Tbps | 2.4 | 800 ns | 20 MB | 221 W / 490 W | yes |
| 7170-32CD | 32x QSFP100 + 2x SFP+ | 1RU | 6.4 Tbps | 2.4 | 800 ns | 20 MB | 221 W / 490 W | yes |
| 7170B-64C | 64x QSFP100 + 2x SFP+ | 2RU | 6.4 (12.8) Tbps | 3.2 | 1 us | 64 MB | 772 W / 980 W | yes |

Maxima rows, as printed:

| | Max 100G | 50G | 40G | 25G | 10G | 1G |
|---|---|---|---|---|---|---|
| 7170-64C | 64 | 128 | 64 | 256 | 258 | 2 |
| 7170-32C / 32CD | 32 | 64 | 32 | 128 | 130 | 2 |
| 7170B-64C | 64 | 128 | 64 | **128** | 130 | 2 |

The 258 / 130 / 130 rows are 4x25G-and-4x10G breakout lanes plus the SFP+ pair. The 7170B's 25G row is
the odd one and is explained below.

## 2. The 7170B is a different shelf, not a column

Its data sheet is 03-0056-12 with its own order codes (`DCS-7170B-64C-F`, `DCS-7170B-64C#`), its own
PSUs (`PWR-2411-AC` / `-DC`, 2400 W, against the 7170's 745/747 W AC and 1900 W DC), its own minimum
EOS (4.29.1 against 4.20.5FX / 4.21.0F / 4.21.3F) and a different ASIC generation (80 pipeline stages
against 24 on the 64C). Running it under `7170-64C` would have been wrong on every one of those rows.

Two things in that sheet are worth recording rather than smoothing:

- **It says "Draft Data Sheet" in the running footer** while the front page prints a document number
  and the June 2024 date. Modelled anyway: the sheet is complete (specifications, optics, ordering
  codes), the draft word is a label, and every field the catalogue stores is printed.
- **The Ports cell says `2x SFP`, the prose says `2 SFP+`.** Model overview: "Two integrated SFP+ ports
  provide support for additional lower speed 1/10G interfaces"; the Quick Look says "64-Port QSFP100
  and 2 SFP+". Stored as `sfp+`, because `SFP` in that one cell is shorthand and the same sheet
  contradicts it twice in the other direction.

## 3. Port names — the Q&A prints the numbers, EOS supplies the form

The 7170 Q&A has the table the 7060X/7260X Q&A also has, and it is the one document that prints port
numbers for this family:

> **Platform** — 10G, 25G, 40G, 50G, 100G Mode — 1/10G Mode
> **7170-32C** — Ports 1 – 32 — Ports 33 – 34
> **7170-32CD** — Ports 1 – 32 — Ports 33 – 34
> **7170-64C** — Ports 1 – 64 — Ports 65 – 66

So the SFP+ pair is numbered straight after the cages on all three, and the form is EOS's:

1. Arista states the rule in aristanetworks/sonic#78: "`EthernetX` for ports with only 1 lane (e.g SFP,
   RJ45), `EthernetX/Y` for ports with multiple lanes (e.g QSFP, OSFP)".
2. aristanetworks/sonic#75 carries the DCS-7170-64C `PORT` table entry for both SFP+ ports with
   `"alias": "Ethernet65"` / `"alias": "Ethernet66"` and `"index": "65"` / `"66"` — the pair is flat,
   and it is numbered 65/66 exactly as the Q&A says.
3. The port_config entry for the same platform writes the cages as `Ethernet1/1` … `Ethernet64/1`.

Files: cages `Ethernet1/1`-`Ethernet64/1` (or `-32/1`), pair flat `Ethernet65`/`66` (or `Ethernet33`/`34`).
Breakout lanes (`Ethernet1/2`-`/4`) are not ports here, as everywhere else in the catalogue: one cage is
one cable.

**The one derived name** is the 7170B's pair. No 7170B document prints port numbers — the sheet, the
Quick Look and the white paper all say "64 QSFP ports" and "2 SFP+ ports" and stop there. The 65/66 in
`7170b-64c.json` is carried over from the 64C's printed table, on the same 64-cage panel, and the spec's
notes say so.

## 4. The 7170B's 25G row is 128, and that is not a typo

The 7170-64C prints 256 (= 4 per cage). The 7170B prints 128, and the white paper says why: "Half of the
QSFP ports can be configured for breakout to 4 x 10/25G" — the other half break out 2-way. The data
sheet's prose agrees: "up to 128 10/25G ports when using breakouts". A flat `speedCaps` cannot say
"4-lane on half the cages", so every cage accepts 25G and the per-port limit is recorded in the notes
rather than invented into the array.

## 5. Numbers on the sheet that are not read per port

- **Throughput.** The 7170-64C's cell prints `12.8 Tbps` flat; the 7170B's prints `6.4 Tbps
  (12.8 Tbps)`; the 32C/32CD print `6.4 Tbps`. 64 cages at 100G is 6.4 Tbps each direction, so the
  three are the same measurement written three ways. The 64C's description says "12.8 Tbps full duplex",
  the 7170B's quotes the sheet's own parenthetical, and neither is turned into a different number.
- **1G on the SFP+ pair.** The maxima row prints 2 for all four models, and the Q&A names "10GbE SFP+
  and 1GbE SFP transceivers". Nothing in either sheet claims 100Mb on a 7170 SFP+, so `speedCaps` are
  `[1000, 10000]` — narrower than the 7260CX3 pair, whose Q&A does print a 100Mb SFP option. This is the
  one place the two Arista families deliberately differ.
- **MACsec on the 7170B.** "All QSFP Ports", footnote 1 ("Subject to support in EOS and pipeline
  profile installed"), and ordering carries `LIC-FIX-3-MACSEC`. No schema field models a per-port crypto
  set, so it lives in the description and the notes.
- **The "E" footnote.** All four columns in both sheets carry `E - Product is subject to an End of Sale
  notice`. Modelled anyway: the boxes are in the field, and the footnote is about ordering.

## 6. What the specs deliberately do not claim

- The 10/100/1000 management port, the RS-232 RJ-45 console and the USB port — every Arista spec in the
  catalogue omits them for the same reason (they are not fabric data ports).
- SSD sizes, DRAM options and pipeline stage counts: stored in notes/description where they separate two
  SKUs (32C vs 32CD), never as port attributes.
- 50G on the 7170B's cages: the maxima row prints 128 and the optics table lists `50GBASE-CR2`, so 50G
  is in `speedCaps`; the per-cage lane use is the same 2-way breakout the count implies.
