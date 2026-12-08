# The ePMP 3000 series inlets: 25, 15 and 15 W, on three different powering methods

**Question.** The catalogue held one of the three boxes on Cambium's ePMP 3000 Series data
sheet. The flagship's inlet spelled `25.5` W - 802.3at Type 2's allotment at the powered
device - while its own description already said "25 W max"; the ePMP 3000L and the
MP 3000 MicroPOP were absent. What does each member draw, and what feeds it?

**Short answer.** 25 W for the 3000, 15 W for the 3000L and 15 W for the MicroPOP - but the
three do not accept the same power at all. The 3000 is an 802.3at PD on a 56 V supply; the
3000L is a 29 V Cambium PoE box whose input range is 14-30 V, so a standard at PSE is
outside its range; the MicroPOP is an 802.3af/802.3at powered device that also ships with a
56 V passive injector. A family-wide number would be wrong twice over - and every one of the
three is `category: "ptp"`, so `isPoePd()` answers yes and a silent inlet is billed 12.95 W,
the 802.3af Class 3 allotment, on two boxes that do not speak 802.3af at all.

**Known, with sources.** Cambium Networks data sheet "ePMP 3000 Series" (PDF text layer read
2026-12-08, HTTP 200, 614,280 B):
<https://www.cambiumnetworks.com/wp-content/uploads/Cambium_Networks_data_sheet_ePMP_3000_Series.pdf>

| Sheet | Ethernet Interfaced | Supported Powering Methods | Power Consumption | Input Voltage |
|---|---|---|---|---|
| `ePMP 3000` | "100/1000 BaseT, rate auto negotiated, 802.3at compliant & Aux SFP port" | "56 V PoE (included), standard 802.3at PoE Supply, or CMM5 with 56 V and 5 pin to 7 pin cross over cable adapter" | "25W Maximum**" | "44V to 59V" |
| `ePMP 3000L` | "100/1000 BaseT, rate auto-negotiated" | "29 V Cambium PoE (included)" | "12W (Up to 15W in extreme cold temperatures when heater is activated.)" | "30 V Nominal (14 V to 30 V Range)" |
| `MP 3000 MicroPOP` | "100/1000 BaseT, rate auto-negotiated" | "802.3af or 802.3at Powered Device; 56 VDC Passive PoE Injector (included)" | "13W (Up to 15W in extreme cold temperatures when heater is activated.)" | "56 V Nominal (input range 41 V to 59 V)" |

The footnote behind the 3000's asterisks: "The maximum power consumption of the Access Point
is the same regardless of whether the optional Smart Beamforming Antenna is equipped or not.
This is because the Beamforming Antenna draws its power during the uplink cycle when the
Access Point power consumption is not at its maximum."

**Why the heater figure is the reservation.** Cambium prints two numbers per 3000L and
MicroPOP: 12 W / 13 W steady, "Up to 15W in extreme cold temperatures when heater is
activated". A PSE port has to reserve for the peak, and the catalogue already budgets the top
of a documented range for exactly this reason - Axis P3275-LVE is sized on its 10 W
heater-and-IR maximum rather than its 3.4 W typical, and DragonWave's Harmony Enhanced on the
60 W top of a printed 43-60 W. So both sheets state 15 W; the steady figures are carried in
the notes and descriptions so nobody has to re-open the PDF to find them.

**Why the 3000's 25.5 W had to go.** 25.5 W is what an 802.3at Type 2 port reserves for its
PD after the channel allowance; it is not a Cambium figure, and the two numbers in the same
file disagreed (description "25 W max", inlet 25.5). The difference is 0.5 W, so no cabling
changes state - what changed is attribution: 25 is a sentence Cambium prints, 25.5 was the
ceiling of the class the port is labelled with. Same shape as the Aruba AP-515, the Hikvision
DS-2DE4A425IW-DE and the PTP 550 fixes already merged.

**Known gap, pinned not claimed away.** The engine has no voltage field and no power-method
field on an inlet. A model that cables the 3000L - a 29 V box with a 14-30 V input range - to
a 15.4 W 802.3af port reports it powered at 15 W. Nothing in `computePoe()` can refuse that,
and the test pins the behaviour rather than claiming the cable works. The MicroPOP prints a
13 W maximum against the 12.95 W an 802.3af Type 1 PD may draw, 0.05 W over the class Cambium
names; the af/at tokens are kept as the vendor's words with that arithmetic recorded beside
them.

**Changed.** `devices/cambium/epmp-3000.json` (inlet 25.5 -> 25 W, capabilities gain `poe-pd`
and `802.3at`, radio declares the 5 GHz band); new `devices/cambium/epmp-3000l.json` and
`devices/cambium/mp-3000-micropop.json`.
`test/cambium-epmp-3000-family-power.test.js` pins the three sheets socket by socket, the
family total (55 W, not three class-3 guesses at 36.85 W) and the billing on an 802.3at 30 W
port and on a 15.4 W 802.3af port.
