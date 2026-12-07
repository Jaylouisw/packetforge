# The LHG XL 52 ac draws 16 W, and its own page says that needs 802.3at

**Question.** `RBLHGG-5HPacD2HPnD-XL` (LHG XL 52 ac) is the one LHG with a real
class-negotiating inlet: the page prints "PoE in 802.3af/at", 12-57 V, and two wattage rows,
"Max power consumption 18 W" and "Max power consumption without attachments 16 W". The sheet
declared both 802.3af and 802.3at tokens but named no `poeIn`, so what does the board draw and
what was the simulator billing?

**Short answer.** It draws **16 W**, the base-board row, and the simulator was billing **12.95 W** -
the 802.3af class-0 PD ceiling - because `isPoePd()` in `engine/media.js` answers yes for every
`category: "ptp"` board and `derivePortHardware()` fills a silent copper socket with that guess.
Measured 2026-12-07 on a 370 W Aruba CX 6000: `used: 12.95` for a board printing 16 W. This is the
one member of the LHG family where the guess was **low**, by 3.05 W, rather than high.

**Known, with source.** Read 2026-12-07 from <https://mikrotik.com/product/lhg_xl_52_ac>:

| Row | Value |
|---|---|
| Product code | `RBLHGG-5HPacD2HPnD-XL` |
| Number of DC inputs | 1 (PoE-IN) |
| Max power consumption | 18 W |
| Max power consumption without attachments | 16 W |
| PoE in | 802.3af/at |
| PoE in input Voltage | 12-57 V |
| 10/100/1000 Ethernet ports | 1 |
| SFP ports | 1 |

The marketing paragraph on the same page states "it is 802.3af/at compliant - you can power it with
the smart switches", and the Wi-Fi rows are "Wireless 2.4 GHz Max data rate 300 Mbit/s"
(802.11b/g/n) and "Wireless 5 GHz Max data rate 867 Mbit/s" (802.11a/n/ac).

**Inferred, not captured.**

1. **16 W, not 18 W.** "With attachments" is MikroTik's template for an add-on (a miniPCIe modem,
   a PoE-out PD, a USB device). This box has nowhere to attach one: one copper socket, one SFP cage,
   no PoE-out row, no USB row. So the base-board figure is the whole board. This matches the
   convention already used for `capgi-5haxd2haxd` (11 W of 36 W) and `atlgm-eg18-ea` (8 W, where
   both rows agree). If the 18 W row ever turns out to describe something the sheet models (a
   specific SFP module, say), the drawing socket is where it belongs and not a second port.
2. **Both tokens stay.** The page prints "802.3af/at" and the sheet already carried both, so the
   token set is not this change's business. The arithmetic is: an 802.3af PD may draw 12.95 W and a
   class-4 802.3at PD may draw 25.5 W, so a 16 W board is fundable only from an at port. The
   vendor's "af/at" row therefore reads as "the inlet will accept either PSE", not "12.95 W is
   enough for full power". MikroTik prints no reduced-power figure for an af feed, so the sim has
   no basis for a lower draw on an af port and states the printed 16 W.
3. **Neither row is "typical".** MikroTik prints only maxima; 16 W is the ceiling the allocator
   should plan against, as on every other MikroTik sheet in the catalogue.

**Changed.** `devices/mikrotik/rblhgg-5hpacd2hpnd-xl.json`: `eth1` gains `"poeIn": 16`, and the
notes quote the eight rows above and record why 16 W rather than 18 W and why both class tokens
stay. Capabilities, ports, cage and radios are untouched.
`test/mikrotik-lhg-xl-52-ac-inlet.test.js` (40 checks) pins the printed digits, the single derived
drawing port, the absent 12.95 W, the cold SFP cage, and a 370 W PSE billed 16 W instead of 12.95 W
(the 3.05 W under-bill the guess produced here).

**Unresolved.**

1. **Standard matching is still unmodelled.** `Simulator.computePoe()` bills the declared wattage on
   any port that sources and never reads the PSE's class, so an 802.3af-only port powers this 16 W
   board here. The catalogue has no field that says "this PSE port is af, 15.4 W"; the Aruba CX 6000
   used in the test is a class-4 (802.3at) box, so the test does not exercise the mismatch. Evidence
   needed: a vendor table that states per-port class, plus a decision on whether the sim should deny
   af→at, down-rate, or warn.
2. **The 60 GHz and LTE LHG inlets** (`RBLHG-60ad`, `RBLHGG-60ad`, `LHGGM&EG18-EA`,
   `LHGR&R11e-LTE*`, `LHGGR&R11e-LTE*`) are still silent sockets billed 12.95 W; their pages were
   not read in this run. See `research/mikrotik-lhg-inlet-figures.md`.
3. **3.05 W of headroom, not a standard.** Whether a real 802.3af PSE would refuse, current-limit or
   simply brown out this board is not evidenced by the page, and the simulator does not model
   electrical failure modes.
