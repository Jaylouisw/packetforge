# Arista 7260X3 - two SKUs, and the interface name the datasheet does not print

Read 2026-12-09, the increment after the 7060X/7260X spread (`research/arista-7060x-7260x-census.md`),
which left `7260CX3-64` as its one named-but-unmodelled member. The 7260X3 data sheet names two
models, `7260CX3-64` and `7260CX3-64E`, and both are now in `devices/arista/`.

Sources

- 7260X3 Series data sheet: <https://www.arista.com/assets/data/pdf/Datasheets/7260X3_Datasheet.pdf>
  (03-0039-20, Jun 24 2025; the technical-specifications spread is the "7260X3 Series | Technical
  Specifications" block, which the text layer puts at pages 6-7)
- 7260X3 Series Quick Look: <https://www.arista.com/assets/data/pdf/Datasheets/7260X3_QuickLook.pdf>
  (11-0021-01, Nov 20 2017 - the older document, and the only one carrying the EOS asterisks)
- 7060X, 7060X2, 7260X and 7260X3 Q&A: <https://www.arista.com/assets/data/pdf/7060X_7260X_QA.pdf>
  (04-0006-01, Nov 20 2017)
- Arista community article, "Consistent logical port assignment on DCS-7260CX3-64":
  <https://arista.my.site.com/AristaCommunity/s/article/Consistent-logical-port-assignment-on-DCS-7260CX3-64>
- Product page: <https://www.arista.com/en/products/7060x-series>

Fetching note for the next run: `curl` against arista.com now returns a 3,038-byte "Client
Challenge" HTML page for every PDF, with or without a browser user-agent, and the challenge is
intermittent per URL - the Quick Look failed once and succeeded on a retry. The extraction tool
(which renders past the challenge) is the working route; `pdftotext` never sees bytes, so word
coordinates are not available and this census is read from the text layer, not from the page grid.

## 1. The spread

| | 7260CX3-64 | 7260CX3-64E |
|---|---|---|
| Ports | 64x QSFP100 **and** 2x SFP+ (one cell, both columns) | same |
| Max 100G / 50G / 40G / 25G / 10G / 1G | 64 / 128 / 64 / 128 / 130 / 2 | same |
| Throughput (FDX) | 6.4 (12.8) Tbps | same |
| Packets/second | 4.2 Bpps | same |
| Latency | 450 ns | same |
| CPU / DRAM / flash | dual-core x86 / 8 GB / 30 GB | same |
| Buffer | 42 MB (dynamic buffer allocation) | same |
| Typical / max power | 314 W / 616 W | 314 W / 927 W |
| PSU / fan tray | PWR-745AC or 1900 AC/DC / FAN-7002 | PWR-1900AC or -DC only / FAN-7002H |
| Minimum EOS | 4.20.1F | 4.23.0 |
| RU / size / weight | 2RU / 19 x 3.5 x 18 in / 34 lb | same |

`Max 1GbE Ports 2 using SFP+ ports` is the datasheet's own qualifier - the 1G count is the pair,
not a cage mode.

## 2. 6.4 or 12.8 Tbps

The datasheet prints `Throughput (FDX) 6.4 (12.8) Tbps`, which reads as 6.4 Tbps in each direction
and 12.8 full duplex. The Quick Look prints `Maximum System Throughput (bps) 12.8Tbps` and the product
page `12.8Tbps`, so the specs use 12.8 and the parenthetical is recorded here. The same document
prints the 7060CX-32S as a flat `6.4 Tbps` for 32 cages, which is 6.4 each way - the two rows are
consistent only if the CX3 row is read as per-direction-plus-duplex.

## 3. The name is `Ethernet1/1`, and three documents say so

The datasheet prints port *numbers* (`Ports 1 - 64`, `Ports 65 - 66` in the Q&A). EOS does not name
them that way:

1. Q&A, on moving cages between speeds: "For 100GbE the master lane is x/1, for 50GbE x/1 and x/3,
   and for 25GbE and 10GbE x/1, x/2, x/3 and x/4", with the worked example
   `7060CX32(config)#interface ethernet 3/1`.
2. The community article: "when Et1/1 is configured for 100G then it will use 1 logical port", the
   pipe table `Et7/1 to Et14/1`, and "1 for CPU or SFP+ ports (Et65, Et66)" - the pair is flat, the
   cages are not.
3. NetBox's DCS-7260CX3-64 DTL lists `Ethernet1/1` .. `Ethernet64/1` then `Ethernet65`/`Ethernet66`
   (community data, not cited in the spec, but it agrees).

So both CX3 files enumerate 66 interfaces rather than using a `portTemplate`: `Ethernet1/1` through
`Ethernet64/1` at 100G on `qsfp28`, then `Ethernet65`/`Ethernet66` at 10G on `sfp+`. Breakout lanes
(`Ethernet1/2`-`/4`) are not ports in this catalogue any more than a 4-lane cage is - one cable, one
port.

**This is a defect in the five files written before it**, and it is not fixed here: `7060cx-32s`,
`7060cx2-32s`, `7260qx-64`, `7260cx-64` and `7060dx5-64s` all name their cages `Ethernet1`..`EthernetN`
from the Q&A's port-number column, which is not a name EOS prints. The `7060sx2-48yc6` note already
states the house rule correctly ("the master-lane suffix ... is EOS's own, not a convention of this
file") and applies it to its six uplinks, so the intent is not in doubt - those five just predate the
evidence. Filed as catalogue issue #2148 rather than swept into this entry, because each needs
its own confirmation that the platform uses the two-level name (a 7050QX/7250QX 40G cage is the
counter-case to check first). [2026-12-09: #2157 renamed the four lane-capable members; `7260qx-64` was the
counter-case and stayed flat - its cages cannot break out, so EOS has no lane to name - on the sonic-mgmt
fanout startup config and cabling record for that hwsku. See `arista-7060x-7260x-census.md` and #2156.]

## 4. The 130-interface ceiling is hardware, and it is per pipe

The datasheet's five maxima (64/128/64/128/130) are not independent: the community article explains
that the 130 logical ports are split into 4 pipes of 34 - 32 for front-panel QSFP ports, one internal
loopback, one for CPU/SFP+ - and each independently running interface (100G = 1 logical port, 2x50G =
2, 4x25G = 4) draws from its pipe's 32. Configure 8x 4x25G in Pipe 2 beside 8x 100G there and the
higher-numbered breakouts go inactive with `%STRATA-4-OUT_OF_LOGICAL_PORTS`. Consequences for the spec:

- The 128x 25G maximum is achievable only as 8 cages broken out in each pipe, and even then the
  article's recommended selection is Pipe1 1-6,15-16 / Pipe0 7-14 / Pipe3 19-26 / Pipe2 17-18,27-32.
- A 56x 100G + 32x 25G mix is the other stated shape. There is no field in `DEVICE_SCHEMA.md` for a
  per-pipe logical-port budget, so the numbers live in `notes`, where a lab that hits the ceiling
  will find them.

## 5. 7260CX3-64 vs -64E

Not a different port count: same 64+2 panel, same throughput, same buffer. The E model adds 4.5 W
optics headroom ("supports the use of 4.5W power rated optics on all ports, when used with AC or DC
1900W power supplies and high speed fans"), a 927 W maximum against 616 W, 1900 W PSUs only, FAN-7002H
trays, and a newer minimum EOS (4.23.0 against 4.20.1F). Both columns carry the same transceiver
footnote 1/2 pair: ports 13, 15, 17, 19, 46, 48, 50, 52 take 5 W optics; every other QSFP port takes
3.5 W on the -64 and 4.5 W on the -64E. That eight-port boost list is the one asymmetry inside the
panel, and it is why the two are separate catalogue entries instead of one entry with a note.

## 6. Still not modelled

- **7060X4** (`7060PX4-32` OSFP, `7060DX4-32` QSFP-DD): the datasheet at
  `https://www.arista.com/assets/data/pdf/Datasheets/7060X4-Datasheet.pdf` (04-0025-22, Jun 24 2025)
  names both, and the product page gives 32x 400G + 2 SFP+, 12.8 Tbps, 130x 10G / 128x 25G / 64x 40G
  / 128x 50G / 128x 100G / 32x 400G, 64 MB buffer, 700 ns. Not read to the technical-specifications
  spread yet, so not modelled: the 400G cage's lane arithmetic and the `Ethernet1/1` naming both need
  the same treatment as section 3, and `7060dx5-64s` in the catalogue is the 7060X5 box, not this one.
- **Order-code airflow variants** (`-F`, `-R`, `#`): same box, different fan tray, as in the 7060X
  census section 5.
