# Arista 7800R3 — five frames, one card, and the arithmetic that picks it

Read 2026-12-09, the run that added the 7800R3 series to the catalogue. Source: **7800R3 Series Data
Center Switch Router**, Data Sheet, Arista Networks, 26 pages:
<https://www.arista.com/assets/data/pdf/Datasheets/7800R3-Data-Sheet.pdf>. Fetched with a
browser-shaped `curl` (the site's bot filter answers a plain fetch with a 3,038-byte
`<title>Client Challenge</title>` page, the same obstacle the 7280R3 run recorded), read with
`pdftotext -layout`, then re-read page by page with `pdfplumber` where the line-card tables lose
register.

## 1. The chassis table prints five columns, and only five

"7800R3 Series | Technical Specifications", Chassis table. The first half prints DCS-7816L,
DCS-7816 and DCS-7812; the continuation on the same page prints DCS-7808 and DCS-7804.

| row | DCS-7804 | DCS-7808 | DCS-7812 | DCS-7816 | DCS-7816L |
|---|---|---|---|---|---|
| Supervisor slots | 2 | 2 | 2 | 2 | 2 |
| Line card slots | 4 | 8 | 12 | 16 | 16 |
| Fabric Module slots | 6 | 6 | 6 | 12 | 6 |
| Power Supply Slots (max budget) | 8 (24 KW) | 12 (36 KW) | 18 (54 KW) | 24 (72 KW) | 24 (72 KW) |
| Rack Units | 10 | 16 | 32 | 32 | 32 |
| Weight chassis / full | 163 / 448 lbs | 222 / 717 lbs | 355 / 1,082 lbs | 640 / 1,580 lbs | 483 / 1,523 lbs |
| Max 50G Density | 1,152 | 2,304 | 3,456 | 4,608 | 4,608 |
| Max 100G Density | 576 | 1,152 | 1,728 | 2,304 | 2,304 |
| Max 400G Density | 144 | 288 | 432 | 576 | 576 |
| Max throughput / PPS | 115 Tbps / 24 Bpps | 230 / 48 | 345 / 72 | 460 / 96 | 460 / 96 |
| Max power consumption | 9,121 W | 19,698 W | 27,984 W | 39,264 W | 37,914 W |

The ordering table names each frame in its spare list - `DCS-7804R3-FM` "for 7804R3 Chassis,
required for fabric slots 1-6", and the same for 7808 (`1-6`), 7812 (`1-6`), 7816 (`1-12`) and
7816L (`1-6`) - which reproduces the Fabric Module slots row independently of the chassis table.

The bundle names that make a product of these columns are in the same ordering table:
`DCS-7804R3-BND`, `DCS-7808R3-BND`, `DCS-7812R3-BND`, `DCS-7816R3-BND`, `DCS-7816LR3-BND`.
One caution for anyone reading that table with `pdftotext -layout`: the product-number column and the
description column are offset by one row for part of the page (`DCS-7812R3-BND` appears beside
"Arista 7808R Chassis bundle"), so the descriptions there are not quotable. The chassis table and the
fabric-module spare list are, and they agree.

## 2. The card: 7800R3-36D, 36 QSFP-DD, and the row that rules out its A-variant

"7800R3 Series | Line Card Technical", 7800R3-36D column (page 13): Ports "36x QSFP-DD"; Max 10G 288;
Max 25G 288; Max 40G (using QSFP+) 36; Max 50G 288; Max 100G 144; Max 400G 36; Max Total Interfaces
288; Throughput (FDX) 14.4 Tbps (28.8 Tbps); Port Buffer 24 GB; Weight 22 lbs (10 kg);
Typical (Max) Power 825 W (1136 W); "Chassis Support  DCS-7816L, DCS-7816, DCS-7812, DCS-7808,
DCS-7804" - the card's own support row lists all five frames. Ordering: `DCS-7800R3-36D-LC`,
"7800R3 Series 36 port 400GbE QSFP-DD wire speed line card".

slots x 36 cages reproduces every density row in every column:

| frame | cages | 400G (= cages) | 100G (= cages x 4) | 50G (= cages x 8) |
|---|---|---|---|---|
| 7804R3 | 144 | 144 ✓ | 576 ✓ | 1,152 ✓ |
| 7808R3 | 288 | 288 ✓ | 1,152 ✓ | 2,304 ✓ |
| 7812R3 | 432 | 432 ✓ | 1,728 ✓ | 3,456 ✓ |
| 7816R3 / 7816LR3 | 576 | 576 ✓ | 2,304 ✓ | 4,608 ✓ |

The A-variant does **not**: 7800R3A-36D and 7800R3AK-36DM print Max 25G 232 and Max 50G 232 per card
where the 36D prints 288, and 16 x 232 = 3,712, which is none of the columns' 4,608. So the build the
chassis maxima are computed from is the plain 7800R3-36D, and that is the one the five specs state.
(200G is not a chassis column at all; it is a module rate a QSFP-DD cage presents, which is why it is
on the port ladder and 10G/25G/50G - channel counts - are not.)

## 3. Two frames, one port list: 7816R3 and 7816LR3

The 7816L differs from the 7816 in fabric modules (6 instead of 12), depth (55.6" instead of 55.3"),
weight and max power, and in nothing else the chassis table prints: both columns read 16 line cards and
the same 4,608 / 2,304 / 576 densities. The sheet says so itself in the System Overview - "7816R and
7816LR are 16-slot 32RU chassis that support up to 16 line cards" - and in the 36D card's "Chassis
Support" row, which lists both. Two catalogue entries with one interface list is therefore the
datasheet's own statement, not a copy-paste: a lab that orders the LR bundle holds a box whose cages
are those 576 QSFP-DD sockets.

## 4. The one figure the sheet disagrees with itself about

Page 4 calls the 7812R chassis **23RU**; the chassis table prints Rack Units **32** for DCS-7812. The
spec follows the table (32) and records the prose figure in `notes`; nothing in the port census
depends on it, so no port, cage or speed was guessed either way. This is the same class of internal
contradiction the 7280CR3-36S run had to arbitrate with a second document - here there is no second
document, so the conflict is stated rather than resolved by preference.

## 5. What was written this run

Five specs, all stating the same card build, all sourced to the one data sheet:

| spec | label | ports |
|---|---|---|
| `devices/arista/7804r3.json` | `7804R3 (4x 36D)` | 144 |
| `devices/arista/7808r3.json` | `7808R3 (8x 36D)` | 288 |
| `devices/arista/7812r3.json` | `7812R3 (12x 36D)` | 432 |
| `devices/arista/7816r3.json` | `7816R3 (16x 36D)` | 576 |
| `devices/arista/7816lr3.json` | `7816LR3 (16x 36D)` | 576 |

`test/arista-7800r3-chassis-family.test.js` pins the census: slot-by-slot names, the qsfpdd cage on
every port, the 400G/200G/100G/40G ladder, the label complement, the aliases (bundle code and chassis
SKU), and the notes carrying the table, the card part number and the density rows. 117 assertions.

## 6. Why 7500R3 is *not* a second family, and what is still unmodelled

**7500R3** (DCS-7504R3/7508R3/7512R3 bundles) was read on this run and then deliberately left out: its
data sheet's chassis table is printed under the **same** `DCS-7512N / DCS-7508N / DCS-7504N` columns
as the 7500R already in the catalogue ("7800R3"-style ordering names, identical N frames). The R3 is a
fabric-and-card build of a chassis the catalogue already holds with a 36CQ build
(`research/arista-7500r-chassis-census.md`). Adding `7504r3.json` would put the same box in the palette
twice, which is the "same box declared twice" the catalogue hygiene gate exists to stop; the honest
route, if somebody wants the 400G build, is a second stated build on the existing entries, which is a
schema decision rather than a spec.

Still unmodelled on this platform:

- **7800R3-36P / 7800R3A-36P / 7800R3AK-36PM** - 36 x **OSFP**. Blocked exactly as `7280PR3-24` and
  `7280CR3-32P4` are (`research/arista-7280r3-series-census.md` §6): `engine/media.js` has no `osfp`
  cage, and calling it QSFP-DD would let a module enter a socket it cannot enter.
- **7800R3-48CQ / -48CQM / -48CQ2 / -48CQMS** (48 x QSFP100 100G, 4.8 Tbps, 8 GB buffer) and
  **7800R3K-72Y** (72 x SFP25, 32 of them 50G, 2.6 Tbps, 4 GB). Both are ordinary cages the engine
  knows; each frame would state a 48CQ or 72Y build instead of 36D, and the column maxima would need
  re-deriving per card. Left for a run that wants those builds.
- **7800R3A** cards generally: their per-card 232 cap means no chassis column is computed from them,
  so a build of A-cards would have to state the build itself rather than borrow the column maxima.
