# Arista 7060X and 7260X - four members out of one spread, and a 40G box that cannot do 10G

Read 2026-12-09, the increment after the 7050X3 line closed at eleven SKUs. The catalogue held two
members of this family before today: `7060CX2-32S`, and `7060DX5-64S` (which comes from a different
datasheet, the 7060X5 one, and is not part of this census). The document below names five 1RU/2RU
members, so the other four were added and the CX2 was read again.

Sources

- 7060X and 7260X Series data sheet: <https://www.arista.com/assets/data/pdf/Datasheets/7060X_7260X_DS.pdf>
  (4,897,656 bytes, `%PDF-1.3`, 11 pages, page 7 is the technical-specifications spread)
- 7060X, 7060X2, 7260X and 7260X3 Q&A: <https://www.arista.com/assets/data/pdf/7060X_7260X_QA.pdf>
  (10 pages, 04-0006-01, Nov 20 2017)
- 7060X and 7260X Quick Look: <https://www.arista.com/assets/data/pdf/7060X_7260X_QL.pdf>
  (11-0008-06, Nov 9 2021 - the only one of the three that carries the EOS-support asterisks)
- A DCS-7060SX2-48YC6-R console capture, for the uplink interface name only:
  <https://manuals.plus/m/c9f82fca9b42c2ddd1074dc57d097f0def55ab8075812cd981b0cdcf425e5a5f>

## 1. Reading the spread

Page 7 is a five-column grid, one column per model - `7060CX2-32S` at x~140, `7060SX2-48YC6` at
x~222, `7060CX-32S` at x~316, `7260CX-64` at x~401, `7260QX-64` at x~487. `pdftotext -layout` puts the
row labels out of register with their values again (the `Ports` row lands on the throughput numbers), so
the census was taken from word coordinates (`pdfplumber`, `extract_words`, grouped by `top`).

Two rows are traps worth recording:

- **The parenthetical sub-values shift the number above them.** Rows 3 and 4 of the speed block print
  `128` over `(4x25G)`; the number sits 5 pt *above* its row label, while a column with no parenthetical
  (`7260QX-64`, `0` and `2`) sits exactly on it. Grouping by rounded `top` alone hands the breakout
  arithmetic to the wrong column.
- **`Max 10GbE Ports` for 7260QX-64 is 2.** Not 258, not 256. See section 3 - it is not a typo, and it is
  the single most load-bearing number in this census.

The columns then read:

| | 7060CX2-32S | 7060SX2-48YC6 | 7060CX-32S | 7260CX-64 | 7260QX-64 |
|---|---|---|---|---|---|
| Ports | 32x QSFP100 + 2x SFP+ | 48x SFP25 + 6x QSFP100 | 32x QSFP100 + 2x SFP+ | 64x QSFP100 + 2x SFP+ | 64x QSFP+ + 2x SFP+ |
| Max 100G | 32 | 6 | 32 | 64 | 0 |
| Max 40G | 32 | 6 | 32 | 64 | 64 |
| Max 25G | 128 | 72 | 128 | 256 | 0 |
| Max 10G | 130 | 72 | 130 | 258 | **2** |
| Max 1G | 2 | 48 | 2 | 2 | 2 |
| Throughput | 6.4 Tbps | 3.6 Tbps | 6.4 Tbps | 12.8 Tbps | 5.12 Tbps |
| Buffer | 22 MB | 22 MB | 16 MB | 64 MB | 16 MB |
| DRAM / flash | 8 / 4 GB | 8 / 4 GB | 4 / 4 GB | 8 / 4 GB | 4 / 4 GB |
| Typical / max power | 187 / 333 W | 240 / 385 W | 187 / 333 W | 1672 / 2090 W | 315 / 800 W |
| RU | 1 | 1 | 1 | 2 | 2 |

## 2. Numbering comes from the Q&A, not the datasheet

The datasheet prints only counts. The Q&A's "What port speeds do the 7060X, 7060X2 and 7260X series
support?" table prints the ranges, and every file added today takes its numbering from it:

| Platform | 1/10G mode | 10/25G mode | 40G mode | 100G mode |
|---|---|---|---|---|
| 7060CX2-32S | Ports 33 - 34 | -- | Ports 1 - 32 | Ports 1 - 32 |
| 7060SX2-48YC6 | -- | Ports 1 - 48 | -- | Ports 49-54 |
| 7060CX-32S | Ports 33 - 34 | -- | Ports 1 - 32 | Ports 1 - 32 |
| 7260QX-64 | Ports 65 - 66 | -- | Ports 1 - 64 | -- |
| 7260CX-64 | Ports 65 - 66 | -- | Ports 1 - 64 | Ports 1 - 64 |

So the SFP+ pair is *additional* to the QSFP block in every member, never shared with it, and the QSFP
block always starts at 1. The Q&A states the "additional" part twice more in prose: "Two SFP+ port are in
addition to the 32 x 100GbE", and "The 2 SFP+ interfaces are enabled by default and operate in addition to
other front panel interfaces, without requiring the disabling of other ports."

## 3. 7260QX-64: 40G only, and the column that proves it

The datasheet gives this box `Max 10GbE Ports 2` while the 100G `7260CX-64` beside it gets 258. Two is
the SFP+ pair. Three separate statements corroborate that the 64 QSFP+ cages do not break out:

1. The Q&A model paragraph: "Each QSFP+ interface supports dedicated 40GbE mode."
2. The Q&A's comparison against the box it replaces: "The 7250QX-64 offers the capability for 4x10GbE
   mode on all ports, and has more aggregate packet buffer due to a multi-chip design" - the capability
   is named as the 7250's, in a sentence whose purpose is to say what the 7260 gives up.
3. The Quick Look: `Maximum 10G Ports 2`, and no 25G column at all.

The throughput agrees: 5.12 Tbps is 64 x 40G x 2, not 64 x 4 x 10G. A spec that gave these cages 4x10G
would cable 256 links the switch cannot bring up.

## 4. The one thing the documents disagree about: 25G on the 7060CX-32S

The Q&A says the 7060CX2-32S "provides the same form factor and interface flexibility as the 7060CX-32S
with the addition of full support for the 802.3by IEEE 25GbE standard, and a 40% expanded packet memory
buffer." The Quick Look marks 802.3by compliance with footnote 1 on the CX2-32S and the SX2-48YC6 only.

Both read as "the CX-32S has no 25G". The datasheet's own column says otherwise: `Max 25GbE Ports 128`,
which is exactly 32 cages x 4 lanes. Resolution used by the specs: the CX-32S has the lanes, the CX2 has
the standard (and the 22 MB buffer, and 8 GB of DRAM against 4). The catalogue models 25G on both and
records the tension in `devices/arista/7060cx-32s.json` rather than picking whichever document was read
last. If a lab reports 25G failing to come up on a CX-32S, that note is where to start.

## 5. What is still not modelled

- **7260CX3-64** - the 42 MB single-chip member of the same Q&A, with its own note that QSFP ports break
  out to a system maximum of 128 ports. No datasheet spread in this document covers it end to end.
- **7060X4 / 7060X5 / 7060X6** - `7060DX5-64S` is in the catalogue from the 7060X5 datasheet; the 400G
  members (7060DX4-32, 7060DX4-32S, 7060PX4-32) share a different datasheet and a quickstart guide
  (QS_7060_1RU_Gen3.pdf covers them together with the CX-32S and SX2-48YC6) and were not read here.
- The `-F` / `-R` airflow and `#` configurable-PSU order codes are not separate SKUs in the catalogue:
  they are the same box with a different fan tray part number (FAN-7000 / FAN-7000H / FAN-7002 /
  FAN-7002H), and the datasheet's ordering table gives ports only per model, not per airflow variant.
