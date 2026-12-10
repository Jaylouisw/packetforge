# Catalyst 9200CX: eight compact SKUs, and an uplink bay that renumbers per model

The Catalyst 9200 ladder in `devices/cisco/` was complete for the modular 9200, the fixed 9200L, the 9300s and both
9500 families, and held **zero** of the compact 9200CX models - the only Catalyst 9200 rows a reader could not find.
The data sheet names eight:

| Model | Downlinks | Fixed uplinks | Supply | Gbps / Mpps |
|---|---|---|---|---|
| C9200CX-8P-2X2G | 8x 1G PoE+ | 2x 1G copper + 2x 10G SFP+ | 315 W AC internal | 60 / 44.64 |
| C9200CX-12P-2X2G | 12x 1G PoE+ | 2x 1G copper + 2x 10G SFP+ | 315 W AC internal | 68 / 50.59 |
| C9200CX-8P-2XGH | 8x 1G PoE+ | 2x 1G copper + 2x 10G SFP+ | 315 W HVDC/AC | 60 / 44.64 |
| C9200CX-12P-2XGH | 12x 1G PoE+ | 2x 1G copper + 2x 10G SFP+ | 315 W HVDC/AC | 68 / 50.59 |
| C9200CX-12T-2X2G | 12x 1G data | 2x 1G copper + 2x 10G SFP+ + 1x 1G PD inlet | PoE or 80 W adapter | 70 / 52.08 |
| C9200CX-8UXG-2X | 4x 1G UPoE + 4x mGig UPoE | 2x 10G SFP+ | 315 W AC internal | 128 / 95.23 |
| C9200CX-8UXG-2XH | 4x 1G UPoE + 4x mGig UPoE | 2x 10G SFP+ | 315 W HVDC/AC | 128 / 95.23 |
| C9200CX-8PT-2G | 8x 1G PoE+ | 2x 1G Class 8 PD uplinks | PoE or 80/150 W adapter | 20 / 14.88 |

All eight are in the catalogue after this pass, each with the port list its own row states. Two of the four
mechanically distinct port layouts are traps, and both traps are about *numbering*, not counts.

## 1. The uplink bay renumbers from 1 on every SKU

`2x1G copper + 2x10G SFP+` is four uplinks in a fixed bay, and the obvious model is "1-2 copper, 3-4 SFP+" - which is
what Cisco does on the models that carry both. The migration guide's Table 4 states it:

| | Catalyst 9200CX |
|---|---|
| GE downlink | `GigabitEthernet1/0/1` |
| mGig/10G downlink | `Te1/0/5` |
| GE uplink | `GigabitEthernet1/1/1` |
| 10-GE uplink | `TenGigabitEthernet1/1/3` |

The 12T then puts its PD inlet at **5**, because three uplinks precede it - the white paper says so in as many words:
"Port GigabitEthernet1/1/5 doubles as a copper uplink and 802.3bt Type 3 Class 6 PD port to fully power the switch."

The 8UXG breaks the pattern the other way. It fits **no** copper uplinks, and its two SFP+ are `Te1/1/1`-`2`, not
`Te1/1/3`-`4`: Cisco defect CSCws63399, opened on the 8UXG-2X's uplinks, prints its topology as
`C9500-24Y4C SW1 Twe 1/0/3 ---- Ten 1/1/1 C9200CX-8UXG-2X`, with the second link on `Ten 1/1/2`.

So the same cage has two names depending on the SKU it is soldered to. A spec that hard-codes either
`1/1/3-4` for every model or `1/1/1-2` for every model is wrong on half the family, and the failure mode is a cable
plan that names a socket the box does not have.

## 2. The 8UXG's mGig bank sits at 5-8, and the 1G bank at 1-4

`8 ports UPOE (4 mGig ports up to 10G, 4 ports up to 1G)` never says *which* four - the same hole that keeps the
C9200/C9200L PXG pair out of the catalogue (`research/c9200-modular-family-census.md` section 5). Here it closes
without a capture, because Table 4's `mGig/10G downlink = Te1/0/5` can only describe this model: it is the only
9200CX with mGig downlinks, and the same table's GE-downlink example is port 1 - so 5 is a position, not a typo. The
white paper orders the bank the same way: "4x 10M/100M/1G + 4x 10M/100M/1G/2.5G/5G/10G Ethernet ports".

What would settle it for good: a `show interface status` from an 8UXG, which the catalogue does not have. The HIG's
front-panel legend lists the mGig callout (5) before the 1G one (6), so a reader can talk themselves into the
opposite split; the numbers 5 and 6 are callouts, not ports, and the specs follow Table 4.

## 3. The capacity figures are the port census doubled, and one of them is a census check

Every row in data sheet Table 9 closes on its own ports at wire rate:

- 8P: (8 + 2 x 1G + 2 x 10G) x 2 = **60** Gbps
- 12P: (12 + 2 + 20) x 2 = **68** Gbps
- 12T: (12 + **3** + 20) x 2 = **70** Gbps - the three, not two, is the PD inlet
- 8UXG: (4 x 1G + 4 x 10G + 2 x 10G) x 2 = **128** Gbps
- 8PT: (8 + 2) x 2 = **20** Gbps

The 12T is the useful one: it prints 70 Gbps where its PoE+ twin prints 68, and the 2 Gbps difference is exactly one
more 1G uplink. That is the arithmetic agreeing with the "3x1G" order-code description ("12-port 1G, 2x10G and 3x1G")
and disagreeing with Table 1's shorter "2x1G copper, 1x1G CU PD" - the inlet *is* a data uplink, and the switch
fabric counts it.

Two of the table's forwarding rates are printed in the wrong unit: 8UXG "95.23 Mbps" and 8PT "14.88 Mbps". Both are
Mpps, and the whole column proves it: every CX row is (capacity / 2) at 64-byte frames, the one-direction rate for a
full-duplex switch - 128/2 Gbps is 95.23 Mpps, 20/2 is 14.88, 68/2 is 50.59, 60/2 is 44.64, 70/2 is 52.08. The siblings
in the same table print Mpps. The specs record Mpps and say the data sheet prints Mbps.

## 4. PoE: 240 W on six SKUs, and a ladder on the seventh

240 W is stated twice, identically, for the four PoE+ SKUs and both UPoE SKUs - data sheet Table 4 and installation
guide Table 2. Two consequences the tables do not spell out:

- **12 ports x 30 W is 360 W of socket against a 240 W budget.** A 12P can power eight ports at the class ceiling, not
  twelve. Same shape on the 8UXG: 8 x 60 W = 480 W against 240 W, so four ports at 60 W.
- **The 8PT's 240 W is conditional.** Data sheet Table 4 gives 180 W on the 80 W adapter and 240 W on the 150 W one;
  the white paper's Table 2 is a twelve-row ladder of adapter-plus-PD combinations, topping out at 249.5 W available
  (150 W adapter + two Class 8 PDs) and bottoming at 30 W, which powers the switch and nothing else. The spec carries
  240 W with that ladder in the note rather than `poe.passthrough: true`: the ceiling here is published, so the
  arithmetic should be done rather than suppressed.

The 8PT's data sheet row says the uplinks are "2x 1G copper & UPOE+ uplinks", which reads as though the switch
*sources* 90 W on them. The installation guide calls the same two ports "2x1G Class 8 PD uplink ports", and the white
paper's PD-inputs section settles it: both advertise Class 8 single signature and are "power-limited by the Power
Sourcing Equipment (PSE) host to a maximum of 71.3W". They are inlets. Modelling them as PoE outputs would have put a
90 W PSE on a switch that is powered by one.

## 5. What is left open

- **8PT uplink numbering** (`Gi1/1/1-2`) is the bay rule applied, not a capture. Every other model's numbering is
  documented; a `show ip interface brief` from an 8PT would close it.
- **12T inlet draw**: declared as the 51 W Class 6 IEEE PD maximum from the white paper's conversion table, not as a
  measured system draw. The data sheet's power-consumption table gives the 12T 20.0-25.9 W at 115 VAC, which is the
  honest number for what the box pulls and is quoted in the note.
- **No stacking**: "Stacking not available on C9200CX switches" (data sheet), and Table 5's stacking column is N/A on
  every CX row - so none of the eight declares StackWise, unlike their 9200L neighbours.

## Sources

- [Catalyst 9200 Series data sheet](https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/nb-06-cat9200-ser-data-sheet-cte-en.html) - Table 1 (configurations), Table 4 (available PoE), Table 5 (stacking), Table 9 (bandwidth), power supplies, product numbers, power consumption.
- [Catalyst 9200CX HIG - Product Overview](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9200/hardware/install/b-c9200cx-hig/b-c9200cx-product-overview.html) - Table 1 model descriptions, per-model front-panel legends, Table 2 available PoE, auxiliary power adapters, internal power supply.
- [Catalyst 9200CX Architecture White Paper](https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/catalyst-9200cx-architecture-wp.html) - per-model port sentences, PD inputs, Table 1 (PoE conversion), Table 2 (8PT powering options).
- [2960CX/3560CX to 9200CX Migration Guide](https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9200-series-switches/mg-catalyst-2960cx-3560cx-to-9200cx-series.html) - Table 4, interface naming and numbering.
- Cisco defect CSCws63399, "Link flap between C9200CX-8UXG-2X and C9500-24Y4C after boot" - the 8UXG's uplink names, as shown in its topology and log excerpt ([mirror](https://www.findbugzero.com/operational-defect-database/vendors/cisco/defects/CSCws63399)).
