# The two 60 GHz LHG inlets: one letter apart, 4 W passive and 5 W 802.3af

**Question.** `RBLHG-60ad` (LHG Lite60) and `RBLHGG-60ad` (LHG 60G) are the last two 60 GHz
LHG CPEs, and both stated no `poeIn`. What does each draw at its inlet, and what does each
accept there? What was the simulator charging?

**Short answer.** 4 W over passive PoE (12-30 V) for the Lite60, 5 W over 802.3af/at (12-57 V)
for the LHG 60G. Both were billed **12.95 W** - the 802.3af class-0 ceiling - because
`isPoePd()` in `engine/media.js` answers yes for every `category: "ptp"` board and
`derivePortHardware()` fills a silent socket with that guess. On a 370 W PSE the pair asked
25.9 W for 9 W of radios: 8.95 W over on the Lite60, 7.95 W on the 60G.

**Known, with sources.** Read 2026-12-07:

| Sheet | Page | Powering rows | Port row |
|---|---|---|---|
| `RBLHG-60ad` | <https://mikrotik.com/product/lhg_lite60> | "Number of DC inputs 1 (PoE-IN)", "Max power consumption 4 W", "PoE in Passive PoE", "PoE in input Voltage 12-30 V" | "10/100 Ethernet ports 1" |
| `RBLHGG-60ad` | <https://mikrotik.com/product/lhg_60g> | "Number of DC inputs 1 (PoE-IN)", "Max power consumption 5 W", "PoE in 802.3af/at", "PoE in input Voltage 12-57 V" | "10/100/1000 Ethernet ports 1" |
| `RBLHGG-60ad` | <https://cdn.mikrotik.com/web-assets/product_files/LHG_G-60ad_200544.pdf> (vendor brochure) | "PoE in 802.3af/at", "Supported input voltage 12 V - 57 V (802.3af/at and passive PoE)", "Max power consumption 5 W" | "10/100/1000 Ethernet ports 1" |

Three readings settle the shape of the two entries:

1. **The voltage row decides the standard, not the family name.** 12-30 V is passive PoE - 48 V
   sits outside it - so the Lite60 keeps `passive-poe` and gains no `802.3af`/`802.3at` token,
   exactly as the 2.4 GHz and 5 GHz LHG sheets were read. The LHG 60G prints "PoE in
   802.3af/at" on a 12-57 V inlet, so it carries `poe-pd`, `802.3af` and `802.3at`.
2. **The wattage is the printed `Max power consumption` row**, the same row every other LHG
   sheet uses; neither page prints a typical/without-attachments pair, and neither board has a
   PoE-out port or a USB socket that an attachment could add to the figure.
3. **The brochure widens the 60G inlet to "802.3af/at and passive PoE".** The sheet still does
   not carry `passive-poe`: this catalogue's rule for a 12-57 V negotiating inlet is the af/at
   classification (`research/mikrotik-lhg-xl-52-ac-inlet.md`), and there is no token that says
   "both". The wording is quoted in the sheet's `notes` instead of being dropped.

`RBLHGG-60ad` had no `sourceUrl` at all before this run; it now names the page that prints the
rows it declares.

**Changed.** `eth1` on `rblhg-60ad.json` states `poeIn: 4` and the sheet gains `poe-pd` beside
the `passive-poe` it already had; `RBLHGG-60ad.json` gains `sourceUrl`, `poeIn: 5` and the
`poe-pd`/`802.3af`/`802.3at` tokens. `test/mikrotik-lhg-60g-poe-in.test.js` (54 checks) pins the
printed digits and quoted rows, the derived single drawing port per board, the absence of the
12.95 W guess, and the PSE bill: 9 W for the pair where the guess asked 25.9 W.

**Inferred, not captured.** "Passive PoE" on the Lite60 is read from the 12-30 V range, not from
a standards sentence - MikroTik prints no `802.3af` row for it and none is invented. Whether a
dual-mode inlet (the 60G) should be modelled differently from an af/at-only one is not modelled
at all: `Simulator.computePoe()` bills watts and reads neither the PSE's class nor the PD's
standard.

**Unresolved.**

1. The sheet's label is "Wireless Wire nRAY (LHG 60G)", and `devices/mikrotik/wireless-wire-nray.json`
   is a separate entry. The vendor page calls this product "LHG 60G" and sells the paired bundle
   as "Wireless Wire Dish", so the parenthetical is at best a kit name from another product.
   Renaming a label is a duplicate-model/identity decision, not an inlet decision.
2. The LTE LHG gateways (`LHGGM&EG18-EA`, `LHGR&R11e-LTE*`, `LHGGR&R11e-LTE*`) are still silent
   inlets billed 12.95 W; their pages were not read in this run.
3. `computePoe()` still ignores the PSE class, so an af-only port powers a board that its own
   page says needs at.
