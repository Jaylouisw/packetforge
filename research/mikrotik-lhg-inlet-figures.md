# The LHG inlets: three pages print a wattage the sheets never carried

**Question.** `RBLHG-2nD`, `RBLHG-2nD-XL` and `RBLHGG-5HPacD-XL` each have one passive-PoE
inlet whose product page prints "Max power consumption", and none of the three sheets stated
`poeIn`. What does the box draw, and what was the simulator billing?

**Short answer.** 5 W, 5 W and 8 W. Before this change all three were billed **12.95 W** - the
802.3af class-0 ceiling - because `isPoePd()` in `engine/media.js` answers yes for every
`category: "ptp"` board, so a silent socket is not a free socket: `derivePortHardware()` fills it
with the guess. A 370 W PSE powering one of each read 38.85 W used for 18 W of radios.

**Known, with sources.** Read 2026-12-07 from each sheet's own `sourceUrl`; the quoted rows are in
the sheet `notes` and in `test/mikrotik-lhg-inlet-figures.test.js`:

| Sheet | Page | Powering rows | Port rows |
|---|---|---|---|
| `RBLHG-2nD` | <https://mikrotik.com/product/lhg_2> | "Number of DC inputs 1 (PoE-IN)", "Max power consumption 5 W", "PoE in Passive PoE", "PoE in input Voltage 10-30 V" | "10/100 Ethernet ports 1" |
| `RBLHG-2nD-XL` | <https://mikrotik.com/product/lhg_xl_2> | the same four rows, 5 W | "10/100 Ethernet ports 1" |
| `RBLHGG-5HPacD-XL` | <https://mikrotik.com/product/lhg_xl_5_ac> | "Number of DC inputs 1 (PoE-IN)", "Max power consumption 8 W", "PoE in Passive PoE", "PoE in input Voltage 10-30 V" | "10/100/1000 Ethernet ports 1" |

Two facts fix the shape of the entry. **A 10-30 V inlet is passive PoE**, so the sheet carries
`passive-poe` and `poe-pd` and must not claim `802.3af`/`802.3at` (48 V is outside the printed
input range). **No page prints a PoE-out row**, so no sheet gets a `poeOut` - these are CPEs, not
injectors. The 2.4 GHz pair is the same QCA9533 board behind an 18 dBi and a 21 dBi grid, which is
why the pages print one wattage for both.

**Changed.** `eth1` on the three sheets now states `poeIn` (5, 5, 8) and each sheet gains the
`poe-pd` capability beside the `passive-poe` it already had; the notes quote the rows above.
`test/mikrotik-lhg-inlet-figures.test.js` (86 checks) pins the printed digits, the derived single
drawing port, the absence of the 12.95 W guess, the PSE billing (18 W for one of each, against the
38.85 W the guess charged), and the unchanged figures of the rest of the family.

**Inferred, not captured.** The wattage is `Max power consumption`, the same row the cAP ax and the
LHG 5 family sheets use; MikroTik does not print a separate "typical" figure. Whether a 10-30 V
inlet also negotiates 802.3af is not modelled at all: `Simulator.computePoe()` bills watts and
never looks at the PSE's standard, so a passive-only PD on an 802.3af port is powered here. That is
a separate question with its own evidence need.

**Unresolved.**

1. `RBLHGG-5HPacD2HPnD-XL` (LHG XL 52 ac, <https://mikrotik.com/product/lhg_xl_52_ac>) still bills
   the 12.95 W guess. Its page prints "Max power consumption 18 W", "Max power consumption without
   attachments 16 W", "PoE in 802.3af/at", "PoE in input Voltage 12-57 V" - a real class-negotiating
   PD, so the figure and the capability tokens are a second decision (16 W or 18 W, and whether the
   sheet should name `802.3af`/`802.3at`), not this one.
2. The 60 GHz CPEs (`RBLHG-60ad`, `RBLHGG-60ad`) and the LTE gateways (`LHGGM&EG18-EA`,
   `LHGR&R11e-LTE*`, `LHGGR&R11e-LTE*`) are still silent inlets billed 12.95 W; their pages were
   not read in this run.
3. `RBLHGG-5HPacD-XL` keeps a model string its page does not use (the page's product code is
   `RBLHGG-5acD-XL`). Duplicate-model decision; see `research/mikrotik-lhg-radio-bands.md`.
