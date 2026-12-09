# Arista 7500R — the chassis table, and why the 7504R's 144 ports needed a citation

Read 2026-12-09, the run that repaired `devices/arista/7504r.json`. The spec was the file
`docs/DEVICE_SCHEMA.md` ("A port list may be a stated build") and
`docs/plans/stated-configurations.md` cite as *the* precedent for a stated build — "the precedent,
144 ports" — while itself carrying no slot count, no card part number, no table reference, and 144
ports with no cage declared. The catalogue's own rule was therefore illustrated by a file that
broke it, and `audit-port-types.js` saw nothing to complain about because the engine infers a
QSFP28 cage from a port whose speed is 100G.

Source: **7500R Series Data Center Switch Router**, Data Sheet, Copyright 2023 Arista Networks:
<https://www.arista.com/assets/data/pdf/Datasheets/7500RDataSheet.pdf> (8 pages, saved and read
with `pdftotext`; the two tables below were re-read from word coordinates with `pdfplumber`
because the line-card spread's row labels and values lose register in `-layout` output).
Second citation for the frame: 7500R Series Quick Look,
<https://www.arista.com/assets/data/pdf/Datasheets/7500R-Series-QuickLook.pdf>.

## 1. Which column is the 7504R

The sheet's "Chassis" table is printed for the current chassis SKUs — DCS-7516N, DCS-7512N,
DCS-7508N, DCS-7504N — while the System Overview names the R bundles. The ordering table joins
them: *"DCS-7504R-BND-DC  Arista 7504R DC Chassis bundle. Includes 7504N chassis, 4xDC PS, 6 FM-R,
1xSup2"*. So the 7504R frame **is** the 7504N, and its column is the one to read.

| Chassis (7504N column) | value |
|---|---|
| Supervisor slots | 2 |
| Linecard slots | 4 |
| Fabric module slots | 6 |
| Power supply slots | 4 |
| Dimensions / RU | 12.25 x 19 x 31.3" (31.2 x 48.3 x 79.5 cm), 7RU |
| Weight | 76.5 lbs (34.7 kg) chassis, 222 lbs (101 kg) fully loaded |
| Max 10GbE / 25GbE | 576 / 576 ports |
| Max 40GbE / 50GbE / 100GbE | 144 / 288 / 144 ports |
| Max throughput | 38 Tbps / 17.3 Bpps |
| Max power | 5,640 W |

System Overview, same sheet: *"7504R a 4-slot 7 RU chassis that supports up to 4 line cards with
both AC or DC power options"* and *"each provide room for two supervisor modules, four, eight,
twelve or sixteen line card modules, grid redundant power supply modules, and six fabric
modules"*. The 4- and 8-slot frames take any mix of 7500E and 7500R cards; the 7500R2 / R2A / R2AK
"Chassis Support" row lists DCS-7504N and DCS-7504, so R2 cards fit too.

## 2. The card the build states

"7500R Series | Line Card Technical Specifications", 7500R-36CQ column (SKU
`DCS-7500R-36CQ-LC`, "36 port 100GbE QSFP100 wirespeed line card"):

| 7500R-36CQ | value |
|---|---|
| Ports | 36 QSFP100 |
| Max 10GbE | 144 |
| Max 25GbE | 144 |
| Max 40GbE | 36 |
| Max 50GbE | 72 |
| Max 100GbE | 36 |
| Port buffer | 24 GB |
| Forwarding | 4.32 Bpps |
| Power | 713 W typical, 820 W max |
| Weight | 16.1 lbs (7.3 kg) |

4 x 36 = **144**, which is the chassis table's Maximum 100GbE Density for the 4-slot frame and
36 x 16 slots = the series' "up to 576 wire-speed 100GbE ports".

## 3. Why the higher maxima are not ports

144 x 10G, 144 x 25G and 72 x 50G per card are four-, four- and two-channel counts. The sheet says
so directly: *"All line cards supporting 100GbE include built-in support for quad 10GbE or 25GbE,
dual 50GbE or single 40GbE and 100GbE ... Speed changes and breakout modes are enabled
independently of the other ports on the line card."* A cage is therefore a 40G/100G port and the
rest are channelisation modes of that port — the treatment `7050cx3-32s`, `7060cx2-32s` and
`7260cx3-64` already use. 40G is 36, not 72: the card does not split a cage into 2 x 40G.

## 4. What is still unmodelled

- Chassis: **7508R**, **7512R**, **7516R** — added to the catalogue in the run after this note
  was written (see section 5 below, which records the three columns read off the same table).
- Line cards: `7500R-36Q` (36 QSFP+, 96x 10G, 24x 25G, 6x 100G), `7500R-48S2CQ` (48 SFP+ plus 2
  QSFP100), the R2/R2A/R2AK 36CQ pair and `7500R2AK-48YCQ`. Same table, per-card columns.
- Interface names: the sheet prints none, so the spec keeps the `Ethernet<slot>/<port>` form it
  arrived with and asserts nothing about lane-level names.

## 5. The other three frames, added

The same "Chassis" table, read column by column in the next run with pdftotext -layout, from
the "7500R Series | Technical Specifications" page. The ordering table ties each R name to an N
chassis — "DCS-7508R-BND ... Includes 7508N chassis", "DCS-7512R-BND ... Includes 7512N chassis",
"DCS-7516R-BND ... Includes 7516N chassis" — so the R frames are the N columns, exactly as the 7504R
is the 7504N column.

| row | DCS-7508N | DCS-7512N | DCS-7516N |
|---|---|---|---|
| Supervisor slots | 2 | 2 | 2 |
| Linecard slots | 8 | 12 | 16 |
| Fabric module slots | 6 | 6 | 6 |
| Power supply slots | 8 | 12 | 20 |
| Dimensions / RU | 22.75 x 19 x 31.3" (57.8 x 48.3 x 79.5cm) / 13RU | 31.5 x 19 x 33.4" (80.1 x 48.3 x 84.8cm) / 18RU | 50.3 x 19 x 37.1" (128.9 x 48.3 x 94.1cm) / 29RU |
| Weight chassis / full | 95 lbs (43.1 kg) / 400 lbs (182 kg) | 185 lbs (84 kg) / 661 lbs (300 kg) | 295 lbs (134 kg) / 1025 lbs (465 kg) |
| Max 10GbE / 25GbE | 1,152 | 1,728 | 2,304 |
| Max 40GbE / 50GbE / 100GbE | 288 / 576 / 288 | 432 / 864 / 432 | 576 / 1,152 / 576 |
| Max throughput | 75 Tbps / 34.5 Bpps | 115 Tbps / 51 Bpps | 150 Tbps / 69 Bpps |
| Max power | 11,000 W | 16,600 W | 22,000 W |

8, 12 and 16 line cards x 36 cages per 36CQ card = 288, 432 and 576, each of which is also that
column Maximum 100GbE Density — the same arithmetic the 4-slot frame uses. The sheet also states
that the 4 and 8-slot frames take "any combination of the 7500E line cards or the 7500R line cards",
while "The 7500 12 slot and 16 slots systems support any combination of the 7500R Series line cards";
each spec states the 36CQ build and says which of those two sentences governs it.

The line cards still unmodelled are unchanged: 7500R-36Q, 7500R-48S2CQ, the R2/R2A/R2AK 36CQ pair
and 7500R2AK-48YCQ. Every 36CQ card is marked "E" (end of sale) in the ordering table, including
the one the 7504R states — the specs name the SKU because it is the card the sheet prints a census
for, not because it is orderable in 2026.
