# The six UISP Wave inlets: 24, 24, 24, 20, 20 and 10 W, and two cages that were missing

**Question.** The 60 GHz UISP Wave family - Wave AP, Wave AP Gen2, Wave AP Micro, Wave Long-Range,
Wave Nano and Wave Pico - all carried `poe-pd` and `passive-poe` and none stated `poeIn` on its
copper socket. What does each draw, what feeds it, and are the ports right?

**Short answer.** 24 W, 24 W, 24 W, 20 W, 20 W and 10 W, all on passive PoE at 44-54 V (22-27 V on
the low range) from the 48 V adapter Ubiquiti ships. Every socket was silently billed **12.95 W** -
the 802.3af Class 3 allotment - because `isPoePd()` in `engine/media.js` answers yes for every
`category: "ptp"` board, and `derivePortHardware()` fills a silent inlet with that guess. The family
also prints two figures, so a family-wide number would have been wrong in one direction or the
other: one figure would have under-reserved the three 24 W APs or over-reserved the Pico by 14 W.

Two of the six were also missing a port. The Wave AP and Wave AP Gen2 print
`(1) 2.5GbE RJ45 port (1) 10G SFP+ port`, and the sheets modelled only the copper socket.

**Known, with sources.** All six tech-spec pages read 2026-12-08, HTTP 200:

| Sheet | Page | Networking Interface | Max. Power Consumption | Supply |
|---|---|---|---|---|
| `Wave-AP` | <https://techspecs.ui.com/uisp/60ghz-wireless/wave-ap> | "(1) 2.5GbE RJ45 port (100/1000/2500) (1) 10G SFP+ port (1/10)" | "24W" | "48V DC, 0.65A 2.5GbE PoE adapter (Included)" |
| `Wave-AP-Gen2` | <https://techspecs.ui.com/uisp/60ghz-wireless/wave-ap-gen2> | "(1) 2.5 GbE RJ45 port (1) 10G SFP+ port" | "24W" | "48V DC, 0.65A 2.5 GbE PoE adapter (Included)" |
| `Wave-AP-Micro` | <https://techspecs.ui.com/uisp/60ghz-wireless/wave-a-p-micro> | "(1) 1/2.5 GbE RJ45 port" | "24W" | "48V DC, 0.65A, 2.5 GbE PoE adapter (Included)" |
| `Wave-LR` | <https://techspecs.ui.com/uisp/60ghz-wireless/wave-lr> | "(1) GbE RJ45 port" | "20W" | "48V DC, 0.65A gigabit PoE adapter (Included)" |
| `Wave-Nano` | <https://techspecs.ui.com/uisp/60ghz-wireless/wave-nano> | "(1) GbE RJ45 port" | "20W" | (page prints no supply row) |
| `Wave-Pico` | <https://techspecs.ui.com/uisp/60ghz-wireless/wave-pico> | "(1) GbE RJ45 port" | "10W" | "48V DC, 0.5A gigabit PoE adapter (Included)" |

Every one of the six prints the same powering rows: "Power Method Passive PoE 4-pairs
(1, 2+; 3, 6-) (4, 5+; 7, 8-) Passive PoE 2-pairs (4, 5+; 7, 8-), for 44-54V DC only" and
"Supported Voltage Range 44-54V DC 22-27V DC". None of the six names 802.3af, 802.3at or 802.3bt
anywhere, and none of them is powered by a standard PSE.

Three readings settle the shape of the six entries:

1. **The wattage is the printed `Max. Power Consumption` row.** No page prints a
   without-attachments pair, and no member of the family sources PoE, so there is nothing an
   attachment could add on top: the row is the inlet figure.
2. **No 802.3 token.** Unlike the MikroTik passive boxes that say "PoE in Passive PoE" beside a
   DC input and still carry `poe-pd`, these six negotiate nothing at all. They keep `poe-pd` and
   `passive-poe` - the catalogue's word for "powered over the cable, non-standard" - and gain no
   `802.3af`/`802.3at`. The 24 W figure is itself above the 15.4 W an 802.3af PSE reserves, so an
   af class claim would have been false as well as unsourced.
3. **The 10G SFP+ port is a port, not a footnote.** The Wave AP and Gen2 rows print it beside the
   2.5G socket; both sheets now model `sfp1` as an `sfp+` cage at 10G/1G with no PoE field.

**Changed.** `eth0` on all six states its printed ceiling (24, 24, 24, 20, 20, 10 W); the Wave AP
also regains the `100M` rung its row parenthesizes as "(100/1000/2500)", while the Gen2 socket
keeps 2.5G/1G because its row prints no rate table. `sfp1` is added to `devices/ubiquiti/wave-ap.json`
and `devices/ubiquiti/wave-ap-gen2.json`. `test/ubiquiti-wave-poe.test.js` pins all six socket by
socket, the cages, and the PSE billing on a 90 W PoE++ port.

**Known gap, pinned not claimed away.** The allocator has no passive-versus-802.3af rule: a
15.4 W 802.3af port is still shown powering a 44-54 V passive inlet, capped at its own 15.4 W with
the larger ask kept beside it (`test/ubiquiti-wave-poe.test.js`; the same gap is recorded for the
PowerBeam in `test/ubiquiti-powerbeam-poe-in.test.js`). That is a property of the engine, not a
claim these sheets make.

**Why the guard in `test/ubiquiti-passive-poe-draw.test.js` had to be narrowed.** That suite flags
any Ubiquiti `poeIn` of exactly 24, 27, 48 or 54 as a possible adapter voltage typed into the watts
slot, which is how R2AC, Wave-MLO5 and UFiber-Loco were caught. Three of these sheets legitimately
print 24 W, so the flag now excuses a value only when the same sheet quotes
"Max. Power Consumption <n>W" in its notes, and asserts that the exemption is spent on exactly
those three sheets. A voltage typo does not arrive with the vendor's wattage sentence beside it.
