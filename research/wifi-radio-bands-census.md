# Wi-Fi radios and the band set the engine infers

**Question.** A device sheet usually states a radio's rate and nothing about its band. What band set does
the simulator give that radio, how much of the catalogue is affected, and where is the inference wrong?

**Short answer.** `engine/media.js` maps a rate to a Wi-Fi generation and a generation to a band set:
600 Mbit/s -> 802.11n -> 2.4 GHz; 1000 -> 802.11ac -> 2.4 + 5; 2500 -> 802.11ax -> 2.4 + 5 + 6;
everything above -> 802.11be -> 2.4 + 5 + 6 (+ 6 GHz Wi-Fi 7). A sheet that knows better overrides this with
`bands` (or `band`) on the interface. Measured 2026-12-07 after the LHG run below: 53 of the catalogue's 1,131 Wi-Fi radios declare
their bands, so 1,078 take the band set from the *rate alone*, and 315 of those end up with three bands or
more - 110 of them with four.

**Known, with sources.** MikroTik prints one specification block per band and never a 6 GHz block on the
parts in question - e.g. `https://mikrotik.com/product/hap_ax2` ("Wireless 2.4 GHz Max data rate 574 Mbit/s ... 802.11b/g/n/ax ...
QCN-5022", "Wireless 5 GHz Max data rate 1200 Mbit/s ... 802.11a/n/ac/ax ... QCN-5052"),
`https://mikrotik.com/product/l11ug_5haxd` (5 GHz only, 2400 Mbit/s, QCN-6102),
`https://mikrotik.com/product/chateau_pro_ax` (2.4 GHz 1148 Mbit/s 4x4, 5 GHz 2400 Mbit/s 4x4). Wi-Fi 6 is a
2.4/5 GHz generation: 6 GHz entered 802.11ax with Wi-Fi 6E, on different silicon. So a 802.11ax radio is not
automatically a 6 GHz radio, and a board with two radios has one band on each, not two bands on each.

**Fixed in this run.** The sixteen MikroTik boards whose model number carries `HaxD`/`HaxQ` (hAP ax²,
cAP ax, cAP ax LTE12 kit, Chateau PRO ax, L11UG-5HaxD and its NetBox variant, mANTBox ax 15s,
L23UGSR-5HaxD2HaxD and its NetMetal variant, the five Chateau LTE/5G ax kits, wAP ax and the wAP ax LTE7
kit) now declare `bands` per radio: the 574 Mbit/s and 1148 Mbit/s radios are 2.4 GHz, the 1200 Mbit/s and
2400 Mbit/s radios are 5 GHz, and the two single-band boards (L11UG-5HaxD, L11UG-5HaxD-NB) have one 5 GHz
radio each. Before this, all sixteen 5 GHz radios and the Chateau PRO ax 2.4 GHz radio answered a 6 GHz
association at 2400 Mbit/s. Gate: `test/mikrotik-haxd-radio-bands.test.js`.

**Also fixed in this run: the LHG Lite family.** Ten MikroTik LHG sheets now declare their bands per
radio: seven 5 GHz-only CPEs (`RBLHG-5nD`, `RBLHG-5HPnD`, `RBLHG-5HPnD-XL`, `RBLHGG-5acD`,
`RBLHGG-5HPacD-XL`, `LHG-5axD`, `LHG-5axD-XL`), the dual-band `RBLHGG-5HPacD2HPnD-XL` (2.4 on
`radio0`, 5 on `radio1`) and the two 2.4 GHz `RBLHG-2nD` boards. Before it, the 300 Mbit/s 802.11a/n
radios sat on 2.4 GHz - the wrong band, not an extra one - and the ac/ax radios carried bands their
pages never print. See [mikrotik-lhg-radio-bands.md](mikrotik-lhg-radio-bands.md); gate
`test/mikrotik-lhg-radio-bands.test.js`.

**Inferred, not printed.** `devices/mikrotik/wapg-5haxd2haxd.json` had both radios at `1G`, so the sheet
never said which was which; the assignment follows the sibling cAP ax sheet, whose `wlan1` is the 574 Mbit/s
radio and `wlan2` the 1.2 Gbit/s one, and the vendor's two printed rows (574 / 2400) fill in the rates.

**Unresolved.**

1. The remaining 318 radios that carry three bands or more (ubiquiti 76, huawei 22, mikrotik 18, tp-link 17,
   netgear 15, apple 11, peplink 9, teltonika 9, samsung 8, ruckus 7, aruba 6, mimosa 6, ...). Some are
   genuinely tri-band (Wi-Fi 6E access points, Wi-Fi 7 phones); most are not. Settling it needs the same
   per-band row census, model by model, from each vendor's own specification page - one radio at a time.
2. `MEDIA['wireless-5'].speedMbps` is 1000, so a 2400 Mbit/s 5 GHz radio and a 2400 Mbit/s client associate at
   1000 Mbit/s whatever the hardware can do. The band medium is a placeholder ceiling, not a PHY rate, and
   changing it would move every 5 GHz association in the catalogue at once.
3. Same for `wireless-2.4` at 600: the Chateau PRO ax's 4x4 2.4 GHz radio (1148 Mbit/s printed) associates at
   600 because the band says so. Whether a band ceiling should be per-radio rather than per-medium is the
   design question behind both figures.
