# The LHG Lite family: one radio row per band, and the rate that guessed wrong

**Question.** The LHG Lite sheets print one wireless block per band. Which band does each board's
`radio0` (or `radio1`) actually carry, and what did the simulator put there when the sheet said
nothing?

**Short answer.** The seven 5 GHz-only boards carry 5 GHz and nothing else; the dual-band LHG XL 52 ac
carries 2.4 GHz on its 300 Mbit/s radio and 5 GHz on its 867 Mbit/s one; the two LHG 2 boards carry
2.4 GHz. Before this run, `engine/media.js` derived every one of those sets from the port's *rate*
alone (`generationBands()`): 300 Mbit/s -> 802.11n -> **2.4 GHz only**, 867 Mbit/s -> 802.11ac ->
**2.4 + 5**, 1200 Mbit/s -> 802.11ax -> **2.4 + 5 + 6**. So the 802.11a/n boards were on the wrong
band entirely - a 5 GHz-only CPE that could not hear a 5 GHz client - the ac boards carried 2.4 GHz
they do not have, and the ax boards answered a 6 GHz association.

**Known, with sources.** Read 2026-12-07 from each sheet's own `sourceUrl`; the quoted rows are in
the sheet `notes` and in `test/mikrotik-lhg-radio-bands.test.js`:

| Sheet | Product page | Wireless rows printed |
|---|---|---|
| `rblhg-5nd` | <https://mikrotik.com/product/RBLHG-5nD> | "Wireless 5 GHz Max data rate 300 Mbit/s", "Wireless 5 GHz standards 802.11a/n", "Wi-Fi 4" |
| `rblhg-5hpnd` | <https://mikrotik.com/product/RBLHG-5HPnD> | same row; page opens "a compact and light 5GHz 802.11 a/n wireless device" |
| `rblhg-5hpnd-xl` | <https://mikrotik.com/product/RBLHG-5HPnD-XL> | same row; "The LHG XL HP5 is a 5GHz 802.11 a/n wireless device" |
| `RBLHGG-5acD` | <https://mikrotik.com/product/lhg_5_ac> | "Wireless 5 GHz Max data rate 867 Mbit/s", "802.11a/n/ac", "Wi-Fi 5" |
| `RBLHGG-5HPacD-XL` | <https://mikrotik.com/product/lhg_xl_5_ac> | same row, 27 dBi, code **RBLHGG-5acD-XL** |
| `lhg-5axd` | <https://mikrotik.com/product/lhg_5_ax> | "Wireless 5 GHz Max data rate 1200 Mbit/s", "802.11a/n/ac/ax", "QCN-6102", "Wi-Fi 6" |
| `lhg-5axd-xl` | <https://mikrotik.com/product/lhg_5_ax_xl> | same row, 27 dBi |
| `rblhgg-5hpacd2hpnd-xl` | <https://mikrotik.com/product/lhg_xl_52_ac> | "5 GHz ... speed up to 600 Mbps"; "2.4 GHz ... speed up to 260 Mbps" |
| `rblhg-2nd` / `-xl` | <https://mikrotik.com/product/lhg_2>, <https://mikrotik.com/product/lhg_xl_2> | "Wireless 2.4 GHz Max data rate 300 Mbit/s", "802.11b/g/n", "Wi-Fi 4" |

Two facts settle the ambiguous cases. **802.11ac is a 5 GHz-only PHY**, so an `ac` radio is 5 GHz
whatever its rate; that decides the dual-band board's `radio1` (867 Mbit/s ac) and both ac CPEs.
**A page with one band block and no other row** decides the rest: MikroTik prints a row per band,
so silence about 2.4 or 6 GHz is a statement, not a gap.

**Changed.** Ten sheets now declare `bands` on every antenna-cage radio (`["5"]` or `["2.4"]`), and
each `notes` quotes the row that says so. `RBLHGG-5HPacD-XL.json` gained the `sourceUrl` it lacked.
`test/mikrotik-lhg-radio-bands.test.js` (89 checks) pins the declared set, the derived media, the
2.4/5/6 GHz association refusals, the pre-fix inference, and that every radio still has a peer on
its own band.

**Unresolved.**

1. `RBLHGG-5HPacD-XL` keeps a model string its vendor page does not use (the page's product code is
   `RBLHGG-5acD-XL`, and `RBLHGG-5acD.json` already describes the same 8 W board). Whether to merge
   the two entries or rename this one is a duplicate-model decision, not a band decision.
2. ~~That sheet still declares no PoE-in figure~~ - resolved separately: the page's "Max power
   consumption 8 W" and "PoE in Passive PoE" are now on `eth1` (`poeIn: 8`, `poe-pd`,
   `passive-poe`). See `research/mikrotik-lhg-inlet-figures.md`.
3. ~~`RBLHG-2nD` and its XL declare `passive-poe` but no `poeIn` wattage~~ - resolved separately:
   both pages' "Max power consumption 5 W" are now `poeIn: 5` on `eth1`
   (`research/mikrotik-lhg-inlet-figures.md`).
4. The 60 GHz members (`RBLHG-60ad`, `RBLHGG-60ad`) get `wireless-60` from `wirelessBands()` matching
   "60 GHz" in the model/description text, not from a declared band. That is a string heuristic; a
   declared `bands: ["60"]` would be the explicit form.
