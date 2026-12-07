# The Poly VVX x50 phones draw 4.4 W and 4.8 W, not the class-0 allotment

Measured 2026-12-07 19:4x UTC for the two Poly desk phones left over from the Yealink sweep
(#1917): `devices/poly/vvx-350.json` spelled `poeIn: 12.95` and `devices/poly/vvx-450.json` spelled
`poeIn: 13`. Same vendor, sibling models, same datasheet sentence ("Built-in auto sensing IEEE 802.3af
Power over Ethernet (Class 0) 13 W (Max)"), two different numbers in the catalogue, and neither is
what the phone draws.

## What Poly prints

Both datasheets carry one power row, and it is the same row:

```
POWER
  Built-in auto sensing IEEE 802.3af Power over Ethernet (Class 0) 13 W (Max)
  External Universal AC/DC Adapter (optional) 5VDC @ 3A (15W)
```

13 W is the adapter sizing - a 5 V 3 A brick is 15 W at 72 % efficiency, so the DC load it is specced
for is ~11 W - not a measurement. The measurement is in Poly's own engineering advisory, EA 184953,
*Power Consumption and Management on Poly Phones* (April 2021, 3725-47162-001), Table 5 "Power
Dissipation and Advertisement for Poly Phones":

| Phone | Idle (minimum) | Call (hands-free, nominal) | Maximum | 802.3af class | CDP advertisement |
|---|---|---|---|---|---|
| VVX 150 | 1.8 W | 2.3 W | 3.6 W | 2 | 3.5 W |
| VVX 250 | 2.2 W | 3.2 W | 4.2 W | 2 | 5.0 W |
| **VVX 350** | **2.5 W** | **3.6 W** | **4.4 W** | **0** | **5.0 W** |
| **VVX 450** | **2.6 W** | **3.7 W** | **4.8 W** | **0** | **5.0 W** |
| VVX EM50 | 2.7 W | N/A | 3.0 W | N/A | 5.0 W |

and the conditions those numbers were taken under, verbatim:

```
Power consumption measured using PoE IEEE802.3af standard powering
  The measurements were taken as average from six IEEE802.3af compliant PoE switches.
```

So the phone is detected as class 0, draws at most 4.4 W (350) / 4.8 W (450), and asks for 5.0 W over
CDP. Three different numbers for three different purposes; the catalogue only has one slot, `poeIn`,
documented as "watts this port draws" (`docs/DEVICE_SCHEMA.md`).

## Verdict

`poeIn` is the measured maximum: **4.4 W** and **4.8 W**. That is the same rule the Yealink fix applied
(the printed draw band, not the detection class), and the same rule the Hikvision ColorVu fix applied
against a printed "max. 7.5 W" beside a "Class 3" row.

The 5.0 W CDP advertisement was the runner-up. It is what the phone *asks a switch for* over LLDP-MED/
CDP, so a PSE that honours LLDP-MED would reserve 5.0 W per phone. Two reasons to keep the draw
instead: the engine's allocator bills `poeIn` as consumption, not as a reservation (`Simulator.
computePoe()` sums it against the budget), and the 5.0 W figure is a round request that rounds *up*
from 4.4/4.8 - modelling it would over-bill by 0.2-0.6 W per phone and reproduce the class-ceiling bug
in miniature. If the allocator ever grows a reservation mode, 5.0 W is the number to put in it.

## What changed

`devices/poly/vvx-350.json` - `wan.poeIn` 12.95 -> 4.4, description and notes rewritten around the
advisory row. `devices/poly/vvx-450.json` - `wan.poeIn` 13 -> 4.8, same. Descriptions no longer quote
13 W as the draw; the notes keep the datasheet sentence (with its source) and add the advisory row,
the class, the 5.0 W advertisement and the measurement conditions. `pc` stays cold on both: it is a
passthrough, and neither sheet lists PoE-out.

`test/poly-vvx-x50-poe-draw.test.js` pins the two figures, the quoted rows, the derived port hardware,
and the budget consequence: on an HPE OfficeConnect 1420 5G PoE+ 32W (four PoE ports, 32 W) four VVX
350s now cost 17.6 W and all four power up, where 12.95 W apiece billed 25.9 W for two and refused the
other two. Four VVX 450s cost 19.2 W the same way, against 26 W for two at the old 13 W.

## Sources

- VVX 350 datasheet, Poly part 2200-48830-025: https://popp.com/wp-content/uploads/2025/07/Poly-VVX-350-Datasheet.pdf
  (read 2026-12-07, HTTP 200 - a reseller-hosted copy of Poly's PDF; see the rot note below).
- VVX 450 datasheet, Poly part 2200-48840-001: `sourceUrl` in `devices/poly/vvx-450.json`.
- EA 184953, April 2021, 3725-47162-001, 17 pages, Table 5: https://products.b-cdn.net/Brochures/1081031866.pdf
  (read 2026-12-07, HTTP 200, 380,881 bytes, text extracted with `pdftotext -table` on page 8).

## What is unresolved

**URL rot on poly.com.** `https://www.poly.com/content/dam/www/products/phones/vvx/vvx-450/datasheet-vvx-450.pdf`
- the `sourceUrl` both Poly entries have carried - now answers HTTP 200 with 597,210 bytes of
`text/html`, an HP soft-404 page, not a PDF. Every `poly.com/content/dam/www/products/phones/vvx/...`
path tried for the 350 did the same, and `h20195.www2.hp.com/v2/GetDocument.aspx?docname=c08705099`
(the HP product copy) returned HTTP 503 on the same read. The `sourceUrl` fields are left alone rather
than pointed at a reseller mirror - that is a catalogue-wide URL decision, not this sheet's - but a
future sweep will find them dead and should replace them with whatever HP's current Poly document
host is, not with `popp.com`.

**The 5.0 W advertisement.** Nothing in the engine models an LLDP-MED power request, so the 5.0 W figure
is recorded only in prose. A PSE that reserves per advertisement would fund 6 phones on 32 W, not 7
(32 / 5.0 = 6.4); a draw-based one funds 7 (32 / 4.4 = 7.3). Which the simulator should do is a
design question about `computePoe()`, not a fact about the phone.

**The other three class-ceiling phones.** `devices/snom/d785.json`, `devices/grandstream/grp2616.json`
and `devices/fanvil/x6u.json` still carry 12.95 W. The Grandstream is the loudest: its own notes quote
"Max power consumption 6.1 W (power adapter) or 7.8 W (PoE)" beside a 12.95 W inlet. Each needs its own
read of its own vendor's power table, which is why they were left for separate runs.
