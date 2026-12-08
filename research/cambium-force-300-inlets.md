# The ePMP Force 300 family: four subscriber modules, one 15 W reservation, no 802.3 class

**Question.** The catalogue held one member of Cambium's ePMP Force 300 Series - the
Force 300-25 - with `poeIn: 12.95` on its only copper socket and a 5 GHz-only radio modelled
without a band. The sheet names four models. What does each draw, what feeds it, and how many
sockets does it have?

**Short answer.** All four are the same platform: one 10/100/1000BASE-T RJ45 carrying data and
30 V passive PoE (14-30 V input), one 2x2 802.11ac Wave 2 radio in 4910-6080 MHz, no SFP, no
PoE output. The consumption row is identical in all four columns: "12W (Up to 15W in extreme
cold temperatures when heater is activated)". The inlet therefore reserves **15 W** - the
heater's reachable top, the same call already made for the ePMP 3000L and MP 3000 MicroPOP,
whose sheets carry this exact sentence - and none of the four carries an 802.3af/at token,
because a 44-57 V standard PSE is outside the printed 14-30 V window. 12.95 W was the 802.3af
Type 1 allotment the engine guessed onto a `category: "ptp"` box, not a Cambium figure.

**Known, with sources.** Cambium Networks data sheet "ePMP Force 300 Series" (PDF text layer
read 2026-12-08, HTTP 200, 1,956,082 B; footer revision 01272026):
<https://www.cambiumnetworks.com/wp-content/uploads/Cambium_Networks_data_sheet_ePMP_Force_300_Series.pdf>

| Sheet | Antenna | Max TX | Environmental | Power Consumption | Input Voltage |
|---|---|---|---|---|---|
| `Force 300-16` | "Panel 16 dBi" | "0 to +29 dBm" | IP55 | "12W (Up to 15W in extreme cold temperatures when heater is activated)" | "30V passive PoE (14-30V DC input)" |
| `Force 300-19R` | "Panel 19 dBi" | "0 to +28 dBm" | IP67 & IP68 | same row | same row |
| `Force 300-25` | "Dish 25 dBi" | "0 to +27 dBm" | IP55 | same row | same row |
| `Force 300 CSM` | "Connectorized", gain "N/A", "2 x 50 ohm, RP-SMA" | "0 to +29 dBm" | IP67 & IP68 | same row | same row |

The shared rows: "Available Models Force 300-16, Force 300-19R, Force 300-25, Force 300 CSM";
"Ethernet Interfaced 10/100/1000 BaseT, compatible with Cambium PoE & standard PoE pinouts";
"Frequency Range Wide band operation 4910-6080 MHz"; "Channel Width MHz 20 | 40 | 80"
("300-19R: 5 | 10 | 20 | 40 | 80"); "Proprietary Physical Layer Air Interface on top of
802.11ac Wave 2 technology (2x2 MIMO/OFDM)"; "Power over Ethernet (PoE) injector and pole
mount hardware included with each SM". The CSM's ordering note: "Force 300 CSM can be
converted to an access point by applying the above license key ... A maximum of 12 SMs can be
connected in this way. The Force 300 CSM does not support GPS Synchronization."

**Why the heater figure is the reservation.** Cambium prints two numbers per model: 12 W
steady and "Up to 15W in extreme cold temperatures when heater is activated". A PSE port has to
reserve for the peak, and this catalogue already budgets the top of a documented range for
exactly this reason (Axis P3275-LVE on its 10 W heater-and-IR maximum; DragonWave's Harmony
Enhanced on the 60 W top of a printed 43-60 W; the ePMP 3000L and MicroPOP on 15 W). So all
four Force 300 sheets state 15 W, and the steady 12 W stays in the descriptions and notes.

**Why 12.95 W had to go, twice over.** 12.95 W is what an 802.3af Type 1 port reserves for its
PD after the channel allowance; it is not a Cambium number. The sheet also names no IEEE class
at all - the only supply row is 30 V passive PoE with a 14-30 V input window - so the port is a
passive-PoE inlet. "Compatible with Cambium PoE & standard PoE pinouts" is a pinout statement:
the 30 V Cambium injector in the box uses the same pairs, but its voltage is not af's 44-57 V,
and the 15 W heater peak is above af's 12.95 W PD allowance besides.

**Why the radio needed a band.** `radio0` was 867 Mbps with no band set. `derivePortHardware()`
takes a rate, infers a generation, and gives that generation its whole band set - so a
4910-6080 MHz-only subscriber module came back carrying 2.4 GHz as well. Every model now states
`bands: ["5"]`, and the engine derives `wireless-5` alone.

**What was measured.** Through `derivePortHardware()` on 2026-12-08, before and after:

| Model | before | after |
|---|---|---|
| `Force 300-25` (the only one in the catalogue) | eth0 12.95 W, radio0 2.4 + 5 GHz | eth0 15 W, radio0 5 GHz |

`Force 300-16`, `Force 300-19R` and `Force 300 CSM` are new sheets under
`devices/cambium/`, each pinned by `test/cambium-force-300-inlets.test.js` against an 802.3at
Class 4 port (15 W billed, port powered) and against a 15.4 W af port (fits at 15 W, and the
model still says powered - the engine has no voltage check, which is the documented gap).

**One deliberate absence.** The 2023 revision of this sheet also listed a `Force 300-19`. The
current revision does not, and its ordering tables no longer carry the SKU, so it is not
modelled here. If a request for it arrives, the 2023 PDF is the source.
