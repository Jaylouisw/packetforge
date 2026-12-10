# NETGEAR M4350 — eighteen SKUs off one hardware table, and the arithmetic that checks it

Read 2026-12-10. The catalogue carried the whole M4250 AV line (thirteen files) and not one M4350
model, so a reader holding a GSM4328 had nothing to select. This note is the census behind the
eighteen specs added in the same change.

Sources

- M4350 series data sheet, 122 pages: <https://www.downloads.netgear.com/files/GDC/M4350/M4350_Datasheet.pdf>
- KB 000066110, "NETGEAR AV and IT Managed Switches M4350 Series": <https://kb.netgear.com/000066110/NETGEAR-AV-and-IT-Managed-Switches-M4350-Series>

Page numbers below are the sheet's own printed page numbers (`PAGE 2` …), not PDF indices; the
hardware tables are printed pages 2, 3 and 4, the PSU/EPS budget tables 5-10, the PSE capacity
table 65, and the per-model budget tables 66-75.

## 1. The eighteen

| Model | SKU | Fabric | Copper | Fibre | PoE class | Budget base → max |
|---|---|---|---|---|---|---|
| M4350-24G4XF | GSM4328 | 128 Gbps | 24x 1G PoE+ | 4x SFP+ | 802.3at, 30 W | 648 → 720 W |
| M4350-48G4XF | GSM4352 | 176 Gbps | 48x 1G PoE+ | 4x SFP+ | 802.3at, 30 W | 236 → 1,440 W |
| M4350-8M2V | MSM4310 | 140 Gbps | 8x 2.5G PoE++ | 2x SFP28 | 802.3bt, 90 W | 119 → 551 W |
| M4350-16M4V | MSM4320 | 280 Gbps | 16x 2.5G PoE++ | 4x SFP28 (card) | 802.3bt, 90 W | 530 → 1,130 W |
| M4350-24M4X4V | MSM4332 | 400 Gbps | 24x 2.5G + 4x 10G-T, all PoE++ | 4x SFP28 | 802.3bt, 90 W | 522 → 2,520 W |
| M4350-44M4X4V | MSM4352 | 500 Gbps | 44x 2.5G + 4x 10G-T, all PoE++ | 4x SFP28 | 802.3bt, 90 W | 194 → 3,314 W |
| M4350-24F4X | MSM4328F | 200 Gbps | 4x 10G-T (combo) | 24x SFP + 4x SFP+ | none | — |
| M4350-8X8F | XSM4316 | 320 Gbps | 8x 10G-T | 8x SFP+ | none | — |
| M4350-12X12F | XSM4324 | 480 Gbps | 12x 10G-T | 12x SFP+ | none | — |
| M4350-24X4V | XSM4328CV | 680 Gbps | 24x 10G-T PoE+ | 4x SFP28 | 802.3at, 30 W | 576 → 720 W |
| M4350-24F4V | XSM4328FV | 680 Gbps | — | 24x SFP+ + 4x SFP28 | none | — |
| M4350-36X4V | XSM4340CV | 920 Gbps | 36x 10G-T PoE++ | 4x SFP28 | 802.3bt, 90 W | 280 → 1,760 W |
| M4350-24X8F8V | XSM4340V | 1.04 Tbps | 24x 10G-T PoE++ | 8x SFP+ + 8x SFP28 | 802.3bt, 90 W | 290 → 1,770 W |
| M4350-32F8V | XSM4340FV | 1.04 Tbps | — | 32x SFP+ + 8x SFP28 | none | — |
| M4350-16V4C | VSM4320C | 1.6 Tbps | — | 16x SFP28 + 4x QSFP28 | none | — |
| M4350-40X4C | XSM4344C | 1.6 Tbps | 40x 10G-T PoE++ | 4x QSFP28 | 802.3bt, 90 W | 196 → 1,676 W |
| M4350-40F4C | XSM4344FC | 1.6 Tbps | — | 40x SFP+ + 4x QSFP28 | none | — |
| M4350-16C | CSM4316 | 3.2 Tbps | — | 16x QSFP28 | none | — |

## 2. The fabric column checks the port list

Every model's published fabric is exactly twice the sum of its port rates (duplex, all ports at
line rate): 24 x 1G + 4 x 10G = 64 Gbit/s, doubled = 128 Gbps for the 24G4XF; 16 x 100G doubled
= 3.2 Tbps for the 16C. Seventeen of the eighteen balance to the bit, which is why the port lists
in this batch can be trusted as censuses rather than as summaries.

The eighteenth is the interesting one. `M4350-24F4X` prints 200 Gbps and its row names *both*
"4 ports 100M;1G;2.5G;5G;10G RJ45 combo with the 4xSFP+" and "4 ports 1G;10G SFP+ combo with the
4x10GBASE-T". 24 x 2.5G + 4 x 10G + 4 x 10G doubled is 280 Gbps, not 200; 24 x 2.5G + 4 x 10G
doubled is 200. So the arithmetic itself says the two halves of a position are alternatives — one
cage, one optic or one patch lead — and the spec models all eight physical positions with
`comboWith`/`comboRole` pairs and puts `sfp+*` in `fabric.excludes` so the offered total is not
billed twice for one cage. That is the same device the Huawei shelves use to keep a line side out
of the client count.

## 3. Two places the KB article and the data sheet disagree, both recorded

- KB 000066110 prints "24 ports PoE++" for the M4350-24G4XF, and "48 ports PoE++" for the 48G4XF.
  The data sheet's PSE capacity table (page 65) puts exactly those two in the **PoE+ (802.3at)**
  column and leaves the Ultra90 column empty; page 2 prices them at 30 W a port - PoE+ is the 30 W 802.3at class - and page 65's own
  footnote defines Ultra90 as the 60/75/90 W class. The data sheet wins, so both are modelled
  30 W `PoE+` and the notes say where the KB article differs. M4350-24X4V is the third 30 W model.
- KB 000066110 heads a column "25GBASE-X QSFP28". There is no such thing, and the data sheet's
  table (pages 2-4) puts those ports in the **25GBASE-X SFP28** column. All 25G cages here are
  `connector: "sfp28"`.

Neither disagreement changes a port count, which is why the specs were written from the data sheet
and the KB article is carried only as corroboration.

## 4. Which ceiling binds, port or supply

Each PoE model was checked against its own port count at the declared class:

| Model | Ports x class | Largest budget printed | Binds |
|---|---|---|---|
| M4350-24G4XF | 24 x 30 W = 720 W | 720 W | neither (equal) |
| M4350-48G4XF | 48 x 30 W = 1,440 W | 1,440 W | neither (equal) |
| M4350-24X4V | 24 x 30 W = 720 W | 720 W | neither (equal) |
| M4350-8M2V | 8 x 90 W = 720 W | 551 W | supply |
| M4350-16M4V | 16 x 90 W = 1,440 W | 1,130 W | supply |
| M4350-24M4X4V | 28 x 90 W = 2,520 W | 2,520 W | port (exactly) |
| M4350-44M4X4V | 48 x 90 W = 4,320 W | 3,314 W | supply |
| M4350-36X4V | 36 x 90 W = 3,240 W | 1,760 W | supply |
| M4350-24X8F8V | 24 x 90 W = 2,160 W | 1,770 W | supply |
| M4350-40X4C | 40 x 90 W = 3,600 W | 1,676 W | supply |

The three 30 W families land exactly on their port maximum because 30 W is the class and the
`up to` column is 24 x 30 or 48 x 30. The 24M4X4V is the only 90 W model where the largest printed
budget is the full port load, so 2,520 W is a port limit reached only at 220 V with two large
modules; every other 90 W model is capped below its own ports and the spec's `poe.note` says so
rather than implying full 90 W on every socket.

## 5. What is not claimed

- **M4350-24F4X port numbering.** The data sheet does not number the four combo positions. They
  are modelled as `port25`-`port28` (RJ45) paired with `sfp+25`-`sfp+28`; the pairing is a
  modelling choice, the count is not.
- **M4350-16M4V card slot.** The four 10G/25G ports come from interface card **APM414V**, which
  page 2 says ships pre-installed; alternatives named on the same page are APM414C (4x 10GBASE-T),
  APM414SD and APM414LD (2x opticalCON QUAD). The spec declares the shipped build - four SFP28
  cages - and names the other cards in `notes`. The card's own port count is not stated per-SKU
  anywhere else in the sheet, so nothing beyond the shipped build is modelled.
- **1G on a subset of cages.** Where page 3/4 prints "1G (ports 9-12 only)" or "(ports 25-28
  only)", the cages are split into two explicit groups so the 1G capability is not declared on a
  port that does not have it. This is why 8X8F, 12X12F, 24F4V, 32F8V and 24X8F8V carry explicit
  interface arrays after their first template.
- **Stacking.** Every model's 25G/100G cages can run in Stacking mode at their own speed only
  (page 2/3/4 footnote **), and page 20 gives 8-switch stacks at the edge. No separate stacking
  port exists on any M4350, so none is modelled.
