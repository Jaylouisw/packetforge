# NETGEAR M4300 — thirteen models off one hardware table, and the shared cages it will not place

Read 2026-12-10. The catalogue carried the whole M4250 AV line and, since the previous increment, the
whole M4350 line — and not one M4300 model, though the M4300 is the series the SDVoE and AV-over-IP
material is written around. This note is the census behind the thirteen specs added in the same change.

Sources

- M4300 series data sheet, 62 pages (`DS-M4300-6Jan20`): <https://www.downloads.netgear.com/files/GDC/datasheet/en/M4300.pdf>

Page numbers below are the sheet's own printed page numbers (`PAGE 2 of 62` …); they match the PDF page
index. The hardware tables are printed pages 2-4, the per-model "Components and Modules" prose pages
19-26 (which is also where the ordering information and the SKUs live), the per-port class statement
page 9, and the 96X card list page 24.

## 1. The thirteen

| Model | SKU modelled | Fabric | Copper | Fibre | PoE |
|---|---|---|---|---|---|
| M4300-8X8F | XSM4316S | 320 Gbps | 8x 10G-T | 8x SFP+ independent | none |
| M4300-12X12F | XSM4324S | 480 Gbps | 12x 10G-T | 12x SFP+ independent | none |
| M4300-16X | XSM4316PA | 320 Gbps | 16x 100M/1G/2.5G/5G/10G-T | — | PoE+, 199 W (APS299W) |
| M4300-24X | XSM4324CS | 480 Gbps | 24x 10G-T | 4x SFP+ shared, back | none |
| M4300-24XF | XSM4324FS | 480 Gbps | 2x 10G-T shared, back | 24x SFP+ | none |
| M4300-24X24F | XSM4348S | 960 Gbps | 24x 10G-T | 24x SFP+ independent | none |
| M4300-28G | GSM4328S | 128 Gbps | 24x 1G + 2x 10G-T | 2x SFP+ | none |
| M4300-28G-PoE+ | GSM4328PA | 128 Gbps | 24x 1G PoE+ + 2x 10G-T | 2x SFP+ | PoE+, 480 W (APS550W) |
| M4300-48X | XSM4348CS | 960 Gbps | 48x 10G-T | 4x SFP+ shared | none |
| M4300-48XF | XSM4348FS | 960 Gbps | 2x 10G-T shared | 48x SFP+ | none |
| M4300-52G | GSM4352S | 176 Gbps | 48x 1G + 2x 10G-T | 2x SFP+ | none |
| M4300-52G-PoE+ | GSM4352PA | 176 Gbps | 48x 1G PoE+ + 2x 10G-T | 2x SFP+ | PoE+, 480 W (APS550W) |
| M4300-96X | XSM4396K1 (6x APM408F) | 1.92 Tbps chassis | — | 48x SFP+ in this build | none in this build |

## 2. The arithmetic is the check

Every published fabric is exactly twice the sum of its port rates, and twelve of the thirteen balance
to the bit:

- 8X8F and 16X: 16 x 10G doubled = 320 Gbps.
- 12X12F: 24 x 10G doubled = 480 Gbps.
- 24X24F, 48X, 48XF: 48 x 10G doubled = 960 Gbps.
- 28G / 28G-PoE+: 24 x 1G + 4 x 10G = 64 Gbit/s, doubled = 128 Gbps.
- 52G / 52G-PoE+: 48 x 1G + 4 x 10G = 88 Gbit/s, doubled = 176 Gbps.

The pairs that do not balance out of the box are the ones that settle what "shared" means:

- **M4300-24X** prints 480 Gbps and "480Gbps non-blocking fabric across 24 ports", with 24 copper ports
  and "4-port 10GBASE-X (SFP+) (shared, back)". 24 x 10G doubled is 480; adding four more 10G positions
  would be 560 Gbps. So the four cages replace four of the copper ports rather than adding to them.
- **M4300-24XF** is the mirror image: 24 SFP+ and two shared 10GBASE-T sockets, again 480 Gbps across 24
  ports. Same on the 48X (4 shared cages, 48 ports) and 48XF (2 shared sockets, 48 ports).

The specs model those as `fabric.excludes` (`sfp+*` on the copper-first boxes, the two named copper ports
on the fibre-first ones) so the offered total is the 24 or 48 the vendor bills for. **No `comboWith`
pairing is claimed**, because the sheet never prints which positions share a cage: the Hardware at a
Glance table (pp.2-3) says "shared" with no port number, and the "Physical Interfaces" table on page 32
is offset by several rows against its model column, so it cannot be read for the mapping either. A lab
that cables both halves of one position will be allowed to, which is the gap; the answer needs the
installation guide or a chassis in hand, not a guess.

## 3. The 96X is a stated build, not a chassis maximum

The 96X is 12 front slots for 8x10G or 2x40G cards and prints 1.92 Tbps "for 96-port 10G or 24-port 40G
or a combination". That maximum is not a port list — it is what the frame does when it is full, and
`docs/DEVICE_SCHEMA.md` forbids reading a maximum as a build. The one complement the sheet sells as a
part number is the starter kit:

> `XSM4396K1 is the starter kit including 48xSFP+ and 1x600W PSU`
> `APM408F features 8-port 1G/10GBASE-X (fiber SFP+)`

Six APM408F cards at eight cages each is the 48 the kit advertises, so the spec is that build: 48 SFP+
in six slots, six slots empty (an empty slot is not a port), no PoE (fibre cards source none), and the
chassis's 1.92 Tbps declared with a note that this fill offers 480 Gbps of it. `XSM4396K0` is the empty
frame with no PSU and no ports, so it is not modelled. The other cards — APM408C (copper), APM408P
(copper PoE+), APM402XL (2x 40G QSFP+) — are named in the spec's notes so a reader who wants a different
fill knows which spec they are missing rather than assuming this one covers it.

## 4. Two things the family does not share with the M4350

- **No 2.5G/5G on the 10GBASE-T ports.** Every M4300 10G copper column reads "100M; 1G; 10G", while the
  M4350 10G copper ports take 2.5G and 5G as well. The `speedCaps` follow the sheet, so an M4300 10G-T
  port refuses a 2.5G module.
- **10 Mbps and half duplex are missing on half the 1G ports.** Page 9: "1G models (M4300-28G and
  M4300-52G, PoE+ versions included): the 10 Mbps / Half Duplex mode isn't supported on ports 17-24 and
  41-48". The 28G and 52G specs therefore split their 1G run: ports 1-16 (and 25-40 on the 52G) carry 10M
  in `speedCaps`, ports 17-24 (and 41-48) start at 100M.

## 5. PoE, and the SKUs left in the notes

- **M4300-16X**: 199 W with the APS299W (XSM4316PA), 500 W with the APS600W (XSM4316PB). 16 x 30 W = 480 W
  of port ceiling, so 199 W is the supply talking.
- **M4300-28G-PoE+** (GSM4328PA, APS550W): 480 W with one PSU, 480 W with two in RPS mode, 720 W with two
  in EPS mode; with an APS1000W instead, 630 W at 110 V AC and 720 W at 220 V AC. 24 x 30 W = 720 W.
- **M4300-52G-PoE+** (GSM4352PA, APS550W): 480 / 480 / 720 W; with an APS1000W, 591 W at 110 V AC, 860 W
  at 220 V AC, and 1,010 W / 1,440 W with two PSUs in EPS mode at 110 V / 220 V. 48 x 30 W = 1,440 W.

Each PoE model is modelled in its lower-supply SKU, with the higher-supply SKU and its larger budgets in
the `poe.note` rather than in a second file — the two forms differ only in the PSU shipped, so a second
file would catalogue the same port list twice. Page 9 gives the per-port class: "provides up to 30W power
per port using 2 pairs while offering backward compatibility with 802.3af", which is why both 802.3af
and 802.3at are declared on every PoE model.
