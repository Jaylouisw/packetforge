# Arista 7280R3 — the fixed series, read column by column

Read 2026-12-09, the run that added the four 7280R3 fixed models the catalogue did not have
(`7280DR3-24`, `7280CR3-32D4`, `7280CR3-96`, `7280TR3-40C6`) and repaired the two it had
(`7280SR3-48YC8`, `7280SR3-40YC6`).

Source: **7280R3 Series Data Center Switch Router**, Data Sheet,
<https://www.arista.com/assets/data/pdf/Datasheets/7280R3-Data-Sheet.pdf> (26 pages). The five
"Model Comparison" pages are 8-15 and the ordering tables are pages 20-26.

## 1. Method: `pdftotext -layout` is not usable on these tables

Every spec page is a two-column spread whose row labels sit in the left margin and whose values
drift down the page. `pdftotext -layout` interleaves the columns so badly that the *port* counts of
one model appear on the *memory* row of the next - the first read of page 8 put "24" on the
"Throughput (FDX)" row and "9.6 (19.2) Tbps" on the "Flash Storage Memory" row. `pdfplumber`'s
`extract_text()` returns each row intact ("Max 100G Ports 1 96 96 96 96"), and every figure below
was read from that, not from the layout dump. This is the same failure the 7500R census hit and the
same remedy; see `research/arista-7500r-chassis-census.md` §1.

## 2. The fixed models, per column

Nine base models in five spec pages. "Cages" is the `Ports` row, which is the only row that
describes hardware; every other row is a channel count (see §3).

| model | page | cages | rate/cage | RU | PSU | fans | min EOS |
|---|---|---|---|---|---|---|---|
| 7280PR3-24 | 8 | 24 x OSFP | 400G | 1 | PWR-1511 | 3 (N+1) FAN-7011H | 4.22.2 |
| 7280DR3-24 | 8 | 24 x QSFP-DD | 400G | 1 | PWR-1511 | 3 (N+1) FAN-7011H | 4.22.2 |
| 7280CR3-32P4 | 9 | 32 x QSFP100 + 4 x OSFP | 100G / 400G | 1 | PWR-1011 | 3 (N+1) FAN-7011H | 4.22.1 |
| 7280CR3-32D4 | 10 | 32 x QSFP100 + 4 x QSFP-DD | 100G / 400G | 1 | PWR-1011 | 3 (N+1) FAN-7011H | 4.22.1 |
| 7280CR3-36S | 11 | 28 x QSFP100 + 6 x QSFP200 + 2 x QSFP-DD | 100G / 200G / 400G | 1 | PWR-1011 | 2 (1+1) FAN-7011M/H-R | 4.26.1 |
| 7280CR3-96 | 12 | 96 x QSFP100 | 100G | 2 | PWR-2411 | 4 (N+1) FAN-7012H | 4.24.0 |
| 7280SR3-48YC8 | 13 | 48 x SFP 1/10/25G + 8 x QSFP100 | 25G / 100G | 1 | PWR-511 | 2 (N+1) FAN-7011M | 4.26.0 |
| 7280SR3-40YC6 | 14 | 40 x SFP 1/10/25G + 6 x QSFP100 | 25G / 100G | 1 | PWR-511 | 2 (N+1) FAN-7011M | 4.27.1 |
| 7280TR3-40C6 | 15 | 40 x 10GBASE-T RJ45 + 6 x QSFP100 | 10G / 100G | 1 | PWR-511 | 2 (N+1) FAN-7011M | 4.30.0 |

The same pages carry the K (large-routes, 64 GB), A (Eight-Core x86) and E/M (SyncE, expanded
memory) columns. Each one prints a port list *identical* to its base model - `7280DR3K-24`,
`7280CR3K-32P4`/`A`, `7280CR3K-32D4`/`A`, `7280CR3K-36S`/`A`, `7280CR3K-96`,
`7280SR3K-48YC8`/`A`, `7280SR3E-40YC6-M` - and differs only in memory, route scale, CPU or SyncE.
Memory and route scale are not fields the catalogue models, so each is carried as an **alias** of
its base spec rather than a second file, the reasoning `devices/arista/720xp-96zc2.json` records for
the 720XP-96ZC2-M-S.

## 3. Cages against channels: what the maxima mean

The rows under `Ports` are uni-dimensional maxima, and footnote 1 on every page says so: *"Maximum
port values are uni-dimensional, may require the use of break-outs and are subject to
transceiver/cable capabilities."* The arithmetic shows which is which:

- 7280DR3-24: 24 cages, "Max 100G 96" = 4 per cage, "Max 25/10G 192" = 8 per cage. 400G is a port,
  100G and 40G are also port rates (Max 40G = 24, one per cage), the rest are breakout channels.
- 7280CR3-32D4: 32 + 4 cages, "Max 100G 48" = 32 + 4x100G per QSFP-DD cage, "Max 40G 36" = 32 +
  one 40G per QSFP-DD cage. That is what licenses `speedCaps: [400000, 100000, 40000]` on the four
  400G cages - all three rates are printed as per-cage maxima, none is inferred from the cage type.
- 7280CR3-96: "Max 100G 96" is the cage count itself, "Max 50G 192" and "Max 25/10G 192" are 2 and
  4 channels per cage, so the cages are 100G/40G only.
- 7280SR3-40YC6: "Max 25/10G 52" is 40 SFP + 2 per QSFP cage, so every SFP cage runs both 10G and
  25G. "Max 1G 36" is *not* 40, so four SFP cages do not do 1G and the sheet does not say which
  four. The spec therefore declares 10G/25G on all forty and 1G on none: understating 36 ports is
  visible and curable, guessing the four is a cable that fails only in the lab.
- 7280TR3-40C6: the only page that splits a copper block explicitly - "10G Only RJ45 Ports 4",
  "1G/10G RJ45 Ports 36". Counts again, no port numbers; the spec numbers 1-36 the rate-agile ones
  and 37-40 the fixed 10G ones, and says in its notes that this is catalogue numbering.

## 4. What was written this run

| spec | status |
|---|---|
| `devices/arista/7280dr3-24.json` | added - 24 QSFP-DD 400G |
| `devices/arista/7280cr3-32d4.json` | added - 32 QSFP28 + 4 QSFP-DD |
| `devices/arista/7280cr3-96.json` | added - 96 QSFP28, 2RU |
| `devices/arista/7280tr3-40c6.json` | added - 40 RJ45 10G + 6 QSFP28 |
| `devices/arista/7280sr3-48yc8.json` | renamed from `7280r3-48yc8.json`, model corrected |
| `devices/arista/7280sr3-40yc6.json` | six cage connectors + SFP rate list + citation |

The 48YC8 file carried `model: "7280R3-48YC8"`, which is a series name and not a SKU; Arista's
ordering table prints `DCS-7280SR3-48YC8-F`. The old string survives as an alias, so search still
finds it. The 40YC6 file had six 100G interfaces with **no connector at all** - the engine inferred
a QSFP28 cage from the 100G rate - and a 25G port template with no `speedCaps`, and no source of
any kind. Both are now read off the tables above.

## 5. 7280CR3-36S: the sheet contradicts itself, so it is not modelled

Page 11 prints the port list as **28 x QSFP100, 6 x QSFP200, 2 x QSFP-DD** (36 cages, three
different cage types). The ordering table for the same box prints **"DCS-7280CR3-36S-F Arista
7280R3, 36x100GbE QSFP/2x400G switch router"** - 36 100G cages *plus* two 400G, which is 38 cages.

Both cannot be true, and the difference is material: 36x100G+2x400G is a different box to
28x100G+6x200G+2x400G, and a spec that picks the wrong one mis-cables a lab without ever failing a
test. The maxima do not settle it either (Max 100G 40 fits 28+2x6 or 36+2x2; Max 40G 36 fits 28+6+2
*and* 36). The Quick Look that would have arbitrated,
<https://www.arista.com/assets/data/pdf/Datasheets/7280R3-Quick-Look.pdf>, did not download on this
run (the response is not a PDF), and the product page's family table prints only the same maxima.

So the model is left out. What would unblock it: the Quick Look's own port list, the 7280R3 Q&A
sheet, or Arista's EOS port table for the CR3-36S - any document that prints the 36 cages by type.

## 6. OSFP is not a cage this catalogue can name: 7280PR3-24 and 7280CR3-32P4 are blocked

`7280PR3-24` is 24 x **OSFP** 400G cages, and `7280CR3-32P4` is 32 x QSFP100 plus 4 x **OSFP**.
OSFP is a real, distinct cage: eight lanes like QSFP-DD, a different shell and a different mating
face, so it is not a QSFP-DD and must not be declared as one.

`engine/media.js` has no OSFP entry in `CAGES` (and no `CAGE_ALIAS` entry pointing at one), and
`scripts/audit-port-types.js` reports a connector the engine does not model rather than guessing.
The alternatives are both wrong: dropping the four OSFP cages from the 32P4 understates a 400G box,
and calling them QSFP-DD lets a QSFP-DD module "mate" a socket it physically cannot enter - the
class of error `docs/CONNECTORS.md` was written to stop.

Modelling either model therefore needs a media change (`osfp` in `CAGES`, its rate set, its mate
list, and `audit-port-types` accepting it), which is not this stream's work. Both are recorded here
with their full columns so the run that adds the cage can write both specs from this note alone:
the PR3-24 is the DR3-24 with OSFP in place of QSFP-DD (same 9.6/19.2 Tbps, 16 GB buffer, 650/1100 W,
PWR-1511, FAN-7011H, EOS 4.22.2), and the 32P4 is the 32D4 with OSFP in place of QSFP-DD (same
4.8/9.6 Tbps, 8 GB buffer, 535/851 W, PWR-1011, EOS 4.22.1).
