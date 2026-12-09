# Arista 7050X3 — the ten SKUs, read out of a table whose text layer interleaves

Read 2026-12-09, one increment after the Juniper EX4100 line closed. Until this run the
catalogue held two 7050X3 files, `7050CX3-32S` and `7050SX3-48YC8`, and the second one's
`notes` said in as many words that the other eight members of the series were not modelled.
This note is the census behind adding the other eight.

Sources

- 7050X3 Series datasheet (03-0040-46, Sept 4 2026): <https://www.arista.com/assets/data/pdf/Datasheets/7050X3-Datasheet.pdf>
- 7050X3 Series Q&A: <https://www.arista.com/assets/data/pdf/Datasheets/7050X3-Series-Q%26A.pdf>
- Arista community answer, 7050SX3-96YC8 port numbering:
  <https://arista.my.site.com/AristaCommunity/s/question/0D52I00007ERqK1SAL/7050sx396yc8-port-numbering>

## 1. The ten models

The datasheet's Product Highlights names them and its Technical Specifications spread (pages 8
and 9) fills five columns each:

| Model | Access ports | 40/100G cages | RU |
|---|---|---|---|
| 7050CX3-32S | 32x QSFP100 + 2x SFP+ | 32 | 1 |
| 7050CX3-32C | 32x QSFP100 + 2x SFP+ | 32 | 1 |
| 7050SX3-48YC8 | 48x SFP28 | 8 | 1 |
| 7050SX3-48YC8C | 48x SFP28 | 8 | 1 |
| 7050SX3-48YC12 | 48x SFP28 | 12 | 1 |
| 7050SX3-96YC8 | 96x SFP28 + 2x SFP+ | 8 | 2 |
| 7050SX3-24YC4C | 24x SFP28 | 4 | 1 |
| 7050SX3-48C8 | 48x SFP+ | 8 | 1 |
| 7050SX3-48C8C | 48x SFP+ | 8 | 1 |
| 7050TX3-48C8 | 48x 1/2.5/5/10GBASE-T | 8 | 1 |

Ten model strings, nine shapes: the two `C` builds (48YC8C, 48C8C) print the same Ports cell as
their plain siblings, and the datasheet never says in words what the trailing `C` denotes. What
the columns do differ on is memory and power (16 GB / 32 GB and 119 W / 290 W against 8 GB / 8 GB
and 124 W / 301 W for the YC8 pair; 16 GB / 32 GB and 105 W / 259 W against 8 GB / 8 GB and
106 W / 285 W for the C8 pair), plus a later minimum EOS. They are separately orderable
(DCS-7050SX3-48C8C-F and -R exist as their own SKUs), so they get their own files; the notes say
only what the table prints and claim no meaning for the letter.

## 2. How the table was read

`pdftotext -layout` is useless here. The spread is a five-column grid whose cells wrap to two and
three lines, and the text layer emits each visual line separately, so `-layout` produces rows like
`Max 100GbE Ports 1  32  32  8  8  8` sitting next to `Packets/Second  2 Bpps  2 Bpps  1 Bpps` with
the row labels and values out of register by one or two lines. Reading that output as a table gives
a port count to the wrong model — the failure mode this project calls a guessed array.

The census was taken from word coordinates instead (`pdfplumber`, `extract_words`, grouped by
rounded `top`, sorted by `x0`), which recovers the grid: the model headers sit at x≈161, 256, 339,
416, 502 on page 8 and x≈142, 233, 320, 403, 493 on page 9, and every value can be assigned to the
column whose header it falls under. Worth recording because the same spread also misleads in a
second way: the **ordering-information table has its descriptions shifted by one row** (it prints
`DCS-7050SX3-96YC8-F  Arista 7050X3, 32x100GbE QSFP100 & 2xSFP+ switch`), so part numbers were not
used for any port claim. The descriptions in the catalogue come from the Ports row and the model
overview prose only.

## 3. The 96YC8's SFP+ pair — three documents, one of them disagrees

The 96YC8 is the only member whose Ports cell has a third line: `96x SFP25 / 8x QSFP100 / 2 SFP+`.
Two other facts in the same table corroborate it, and one document contradicts it.

For:

1. The Ports cell itself.
2. The transceiver table's footnote: "100Mb is supported only on 10G SFP+ ports on 7050CX3-32S,
   7050CX3-32C and 7050SX3-96YC8". Naming the 96YC8's *SFP+* ports is only meaningful if it has
   some.
3. Arithmetic. The column prints `Max Total Interfaces 129` and `Max 10GbE Ports 129`. 96 SFP28 plus
   8 QSFP100 at four lanes each is 128; 129 is 128 + **exactly one** more. So the column is counting
   one live SFP+ at a time, not two.

Against: the Q&A document's port-range table prints `7050SX3-96YC8  Ports 1 - 104`, which stops at
the last QSFP cage and knows no SFP+ at all.

The tie-break is Arista's own community answer on 96YC8 port numbering, which gives both the
existence and the numbering:

> 8x 100G QSFP ports (i.e int et 97 to 104 ...) In addition, the system has 2x 1/10G SFP+ ports
> numbered 105 and 106 of which one is always active(106) and the second can be activated by
> disabling an alternate port. These ports are intended mostly for management purposes. So the
> system allows for up to 129 total ports (96 + (8*4) + 1).

129 = 96 + 32 + 1 is the same arithmetic the datasheet column performs, arrived at independently.
The catalogue models both cages as `Ethernet105` and `Ethernet106` — both are physical SFP+ cages on
the faceplate — and the note carries the one-at-a-time rule, because a lab that cables both will
find it.

One number in that column is not used: `Max 1GbE Ports 129`. The SFP28 ports take 1G, so the ceiling
is 96 (97 with the live SFP+); 129 is the 10G figure copied into the wrong row. The spec's notes say
so rather than propagating it.

## 4. What the specs deliberately do not claim

- **Weight for the 24YC4C.** The weight row prints three values (43 lb, 20.3 lb, 21 lb) spread
  across five columns and two of the five are left blank. 43 lb is the 2RU 96YC8 and 20.3 lb is the
  48YC12; the remaining 21 lb cannot be assigned to the 48YC8, the 48YC8C or the 24YC4C with any
  confidence, so the 24YC4C file carries no weight. An absent number is a question.
- **Fan counts.** The hot-swappable-fans row prints `4 (N+1)` and `2 (1+1)` positioned across the
  five columns without repeating per column; only the CX3 pair is unambiguous.
- **Breakout speeds in `speedCaps`.** Every QSFP100 cage in this family breaks out to 4x 25G/10G or
  2x 50G, but the catalogue states the cage's own rates (`[40000, 100000]`) as the 7060CX2-32S and
  the rest of the Arista tree do, and the breakout is described in prose. This is a family
  convention, not a vendor claim.
- **The management port and the console.** One RJ-45 management port, one RS-232 RJ-45 and one USB
  port are listed in the same table for every model; the family's existing two specs do not model
  them, and neither do these.

## 5. The MACsec member, and how it stopped being a guess

`7050CX3M-32S` was left open in the first pass for one reason: the 7050X3 datasheet names it only in the
ordering list and in a "7050CX3M-32S model also available with MACsec encryption support" asterisk, and its
Technical Specifications spread has no column for it. The Q&A printed a port range, but a port list known only
from a Q&A table is one document short of a census.

It is not one document short. Arista publishes a datasheet for this model alone:

- 7050X3 MACsec Data Center Switches: <https://www.arista.com/assets/data/pdf/Datasheets/7050X3-macsec-Datasheet.pdf>

Its Technical Specifications table has a single model column, so there is no spread to misread — but the text
layer still interleaves it, and `pdftotext -layout` reports `Max 100GbE Ports 64`, `Max 50GbE 32`,
`Max 40GbE 128`, `Max 25GbE 129`, `Max 10GbE 2`, `Max 1GbE 129`: each value two or three rows away from its
label. By word coordinates (value cell x=196-226, page 7) the column reads Ports `32x QSFP100` / `2x SFP+`,
100GbE 32, 50GbE 64, 40GbE 32, 25GbE 128, 10GbE 129, 1GbE 2, Total Interfaces 129 — the twin `7050CX3-32S`
numbers exactly. Same lesson as section 2, in a table that looks too small to need the treatment.

Two corroborations, both by coordinates rather than layout: the Q&A speed-mode table's row for this model reads
`Ports 1 - 34 | 1 - 32 | 1 - 32 | 1 - 32` (10G / 25G / 40G / 100G modes), and the architecture whitepaper says
it in words: "Two 1/10G SFP+ ports (33, 34)".

### The lane-sharing rule the twin's spec was missing

The whitepaper's 7050CX3M-32S section and its 7050CX3-32S section carry the identical three bullets:

> SFP+ port 34 is shared with two lanes of QSFP port 32 (32/2 and 32/4)
> By default ports 32/1, 32/3 and 34 are active providing two 10/25 breakouts and one SFP port. (32/2 and 32/4 are disabled)
> Disabling port 34 allows QSFP 32/1-4 to be activated to provide four 10/25 breakouts.

That closes the arithmetic section 3 left implicit. `Max Total Interfaces 129` is 32 QSFP x 4 lanes **+ port 33**;
port 34 does not add a 130th interface, it is traded against lanes 32/2 and 32/4. Both cages are physical and both
go in the catalogue, but a lab that cables 34 and 32/2 together gets one of them, so the rule belongs in the spec's
notes. The `7050CX3-32S` note did not carry it until this run; the `7050CX3-32C` still does not, because the
whitepaper prints the paragraph only for the 32S and the M, and a shared faceplate is not a published claim.

### 100Mb on the M's SFP+ pair

The M datasheet's SFP+ transceiver table ends with `* 100Mb is supported on 10G SFP+ ports only` and its
`Max 1GbE Ports` is 2, so both SFP+ take 100Mb. This does not contradict the family datasheet's footnote
("100Mb is supported only on 10G SFP+ ports on 7050CX3-32S, 7050CX3-32C and 7050SX3-96YC8") — that footnote
enumerates models the document covers, and the family spread does not cover the M. Silence, not disagreement;
the model-specific document governs.

### A citation defect worth recording

Every spec in this family cited the Q&A as `.../7050X3-Series-Q%26A.pdf`. That URL returns **3038 bytes of HTML**
with a 200 status, not the 163 KB PDF. The `%26` was a host-side encoding of `&` that the static host does not
decode. All nine files now cite `.../7050X3-Series-Q&A.pdf`, which returns the PDF (`%PDF-1.3`, 163406 bytes).
The wrong form is indistinguishable from the right one by status code, which is how it survived a run.
