# MikroTik's PoE-in inlets: what the pages print, and what they do not

Thirty-seven MikroTik specs declared the `poe-pd` capability and no inlet wattage on any port. The
capability is a fact about the box; the figure belongs on the socket. When the socket is silent,
`engine/media.js` `derivePortHardware()` fills it from `isPoePd()` at **12.95 W**, the 802.3af Class 3
allotment - a guess that is right for a desk phone and 3x light for a 100-gigabit switch. A port that
declares `poeOut: false` escapes the guess entirely and gets **0 W**, which is worse for a box that
sources 150 W of its own.

Read 2026-12-08 for the three boxes this pass settled.

## The rule, in the order it is applied

1. **The vendor's printed maximum consumption**, when the box has no PoE-out to pass upstream power
   through. Nothing else draws on the inlet, so the printed ceiling is the inlet's draw.
2. **Failing that, the PD ceiling of the class the vendor names for the inlet.** This only applies when
   the printed total is larger than any inlet could carry - i.e. a passthrough box - and then the
   printed 160 W is the DC-terminal row, not an inlet figure.

Nothing else is used: no multiplying a current limit by a voltage, no reading a wattage off a model
name.

## The three settled this pass

| spec | inlet | printed rows | figure | what it was |
|---|---|---|---|---|
| `gperx6.json` | Ether1 | "PoE in 802.3 bt", "PoE in input Voltage 42-57 V", "Max power consumption 160 W", "without attachments 6 W", "Total output power 150" | **51 W** | 0 W (no field; `poeOut: false` on eth1 blocks the 12.95 W fill) |
| `crs504-4xq-in.json` | the one 100M RJ45 | "Max power consumption 41 W", "without attachments 25 W", "PoE in 802.3 bt", "PoE in input Voltage 43-57 V" | **41 W** | 12.95 W (isPoePd fill) |
| `crs510-8xs-2xq-in.json` | the one 100M RJ45 | "Max power consumption 45 W", "without attachments 27 W", "PoE-in input Voltage 43-57 V Passive PoE or 802.3bt Class 6" | **45 W** | 12.95 W (isPoePd fill) |

URLs:

- https://mikrotik.com/product/gperx6 - Powering and PoE-out blocks, quoted above.
- https://manual.mikrotik.com/hardware/gperx6/ - "1G Ethernet with PoE-IN | One, Ether1 802.3 bt";
  "1G Ethernet with PoE-OUT | Passive PoE up to 57V (Ether2- Ether3)"; "Number of DC-out ports | 3,
  DC1-DC3 Max total out 3.6 A"; "Max power consumption | 160 W".
- https://cdn.mikrotik.com/web-assets/product_files/CSS606-1G-2Gi-3SOUTGPERx6_251006.pdf - "3 Gigabit
  Ethernet ports with PoE-in (#1) and PoE-out (#2 & #3)"; same powering rows.
- https://mikrotik.com/product/crs504_4xq_in - "Number of DC inputs 3 (DC jack, PoE-IN, 2-pin
  terminal)"; "Max power consumption 41 W"; "PoE in 802.3 bt"; "10/100 Ethernet ports 1".
- https://manual.mikrotik.com/hardware/crs504-4xq-in/ - "PoE in input 43-57 V DC. The power
  consumption under maximum load can reach 41 W."
- https://mikrotik.com/product/crs510_8xs_2xq_in - "Max power consumption 45 W"; "PoE in 802.3 bt";
  "PoE in input Voltage 42.5-57 V".
- https://manual.mikrotik.com/hardware/crs510-8xs-2xq-in/ - "PoE-in input Voltage 43-57 V Passive PoE
  or 802.3bt Class 6". This is the only one of the three that names a class, and it is why 51 W - not
  71.3 W - is the GPERx6 figure.
- https://en.wikipedia.org/wiki/Power_over_Ethernet#Standards_development - "Later Type 3 and Type 4
  were introduced in IEEE 802.3bt-2018, respectively allowing up to 51 W and up to 71.3 W delivered
  power". The PD ceilings, used only where the vendor prints no inlet figure.

## Why the GPERx6 is 51 W and not 160

The GPERx6's 160 W is the DC-terminal case: 150 W of passive PoE-out plus 3.6 A of DC-out. No
802.3bt port carries 160 W - Type 3 allots 51 W at the PD, Type 4 71.3 W - so the inlet cannot be
what that row describes, and the box prints no inlet figure of its own. 51 W is declared because it
is the class MikroTik names for the same generation of 802.3bt inlet on the CRS510, and because it is
the lower of the two bt ceilings: a reservation that a 60 W Type 3 port can still honour. It is an
upper bound on what crosses the inlet, not a measured idle draw (the vendor prints 6 W for the box
with nothing attached). The 150 W outlet budget stays exactly as MikroTik prints it.

## Second pass, 2026-12-08: the CRS310 pair

The same board in two cases, both silent, both printing a ceiling above the 12.95 W guess - and this pair
is the first where the guess is the **wrong class** rather than merely low: the vendor says 802.3af/at,
so 12.95 W let a 15.4 W af port look like a fit for a box that needs Type 2.

| spec | inlet | printed rows | figure | what it was |
|---|---|---|---|---|
| `crs310-1g-5s-4s-in.json` | eth1 (the management port) | manual: "The management port accepts 802.3af/at and passive PoE power input (18-57 V DC). The power consumption of this device under maximum load is up to 20 W."; brochure: "Max power consumption 20 W", "without attachments 8 W" | **20 W** | 12.95 W |
| `crs310-1g-5s-4s-out.json` (netFiber 9) | eth1 | page: "Max power consumption 17 W", "without attachments 10 W", "PoE in 802.3af/at"; manual: "can reach 10 W, with attachments 16.3 W" | **17 W** | 12.95 W |

URLs:

- https://mikrotik.com/product/crs310_1g_5s_4s_in - "Number of 1G Ethernet ports 1"; five 1G SFP;
  "Number of 10G SFP+ ports 4".
- https://manual.mikrotik.com/hardware/crs310-1g-5s-4s-plus-in/ - the inlet and the 20 W sentence quoted
  above. (`.../crs310-1g-5s-4s-in/` is a 404; the manual slug carries the `plus`.)
- https://cdn.mikrotik.com/web-assets/product_files/CRS310-1G-5S-4SIN_220314.pdf - "Number of DC inputs 2
  (PoE-in, DC jack)", "PoE-in input Voltage 18-57 V", "Max power consumption without attachments 8 W",
  "Max power consumption 20 W".
- https://mikrotik.com/product/netfiber_9 - the CRS310-1G-5S-4S+OUT page, quoted above.
- https://manual.mikrotik.com/hardware/netfiber-9/ - "PoE in 802.3af/at 18 - 57 V DC. The power
  consumption under maximum load can reach 10 W, with attachments 16.3 W."

Two things this pair taught the file:

1. **The OUT suffix is the case, not the direction.** CRS310-1G-5S-4S+OUT is the outdoor netFiber 9; the
   "IN" model is the indoor variation of the same board. Neither sources power - both pages list two DC
   inputs and no PoE-out ports - so a reader who takes `-OUT` for a PSE would give this file a budget block
   it must never have. The same suffix on the CRS305 (`crs305-1g-4s-out`, FiberBox Plus) points at a
   different product again, so the suffix is a case hint, never a wiring claim.
2. **When the page and the manual disagree, take the higher printed ceiling.** netFiber 9 prints 17 W on
   the page and 16.3 W with attachments in the manual. A reservation that books the lower figure can hand a
   PSE a socket it cannot actually carry; the higher one never does.

The indoor manual also lists a passive-PoE input range (18-57 V) beside 802.3af/at. The spec keeps
`802.3af`/`802.3at` in `capabilities` and does not claim `802.3bt`: the page names af/at only.

## Third pass, 2026-12-08: the LtAP mini family, five specs on one board

Every RB912R-2nD variation is the same 100M RJ45 inlet in the same IP54 case with a different modem
card, so this is one page read five times rather than five designs. All five were silent and all five
were filled at 12.95 W.

| spec | printed rows | figure | what it was |
|---|---|---|---|
| `rb912r-2nd-ltm.json` (LtAP mini, no modem) | page: "Max power consumption 9 W", "Max power consumption without attachments 4 W", "PoE in 802.3af/at", "PoE in input Voltage 12-57 V"; brochure table: "Max Power consumption 9 W \| 4 W" | **9 W** | 12.95 W |
| `rb912r-2nd-ltm-r11e-lte.json` | page: "Max power consumption 9 W", "PoE in 802.3af/at", "PoE in input Voltage 12-57 V" | **9 W** | 12.95 W |
| `rb912r-2nd-ltm-r11e-4g.json` | same three rows | **9 W** | 12.95 W |
| `rb912r-2nd-ltm-r11e-lte-us.json` | same three rows; page now marked "Discontinued", table still served | **9 W** | 12.95 W |
| `rb912r-2nd-ltm-ec200a-eu.json` (2024 refresh) | page: "Max power consumption 8 W"; manual: "under maximum load with attachments can reach 9 W" | **9 W** | 12.95 W |

URLs:

- https://mikrotik.com/product/ltap_mini - "Max power consumption 9 W", "Max power consumption without
  attachments 4 W", "Number of DC inputs 3 (DC jack, PoE-IN, MicroUSB)", "PoE in 802.3af/at", "PoE in
  input Voltage 12-57 V".
- https://mikrotik.com/product/ltap_mini_lte_kit - "Max power consumption 9 W"; no without-attachments row.
- https://mikrotik.com/product/ltap_mini_4g_kit - "Max power consumption 9 W".
- https://mikrotik.com/product/ltap_mini_lte_kit_us - "Max power consumption 9 W"; page carries the
  "Discontinued" banner, specification table unchanged.
- https://mikrotik.com/product/ltap_mini_lte_kit_2024 - the EC200A-EU refresh; "Max power consumption 8 W".
- https://manual.mikrotik.com/hardware/ltap-mini-kit-series/ - "Ethernet port accepts passive and
  802.3af/at Power over Ethernet 8-57 V DC ... The power consumption under maximum load with attachments
  can reach 9 W."
- https://cdn.mikrotik.com/web-assets/product_files/ltap_mini_lte_220130.pdf - series brochure, one table
  across the modem-kit and bare columns: "Max Power consumption 9 W | 4 W", "PoE in: 10 V - 57 V (Passive
  PoE and 802.3af/at with unshielded cable)".

Three things this family taught the file:

1. **A high guess is a bug too.** Every earlier entry in this file is a guess that was too low, so it read
   as though the 12.95 W fill only ever under-commits the inlet. Here it is 3.95 W **over** the printed
   ceiling. Four LtAP minis on the Moxa EDS-4012-8P-4GS-LVA-T (240 W) book 36 W in `computePoe()`, where
   the fill booked 51.8 W - 15.8 W of budget held back from a switch that does not have to hold it.

   One limit on that, measured rather than assumed: the *connect-time* guard `pseDraw()`
   (engine/validation.js) sums each cabled port's own `poeOut` ceiling, so a budget-starved 802.3af PSE
   still refuses on the port class and the PD's figure never enters. The inlet figure moves the booking
   and the `show power inline` summary; it does not rescue a port the class reservation already spent.
   A silent inlet is still wrong in both directions - only the printed figure is right in either - but
   the bill it fixes is the reporting one, and no test should claim more.
2. **The tie-break has a second customer: 8 W on a page, 9 W in a manual.** The 2024 refresh prints 8 W
   for the EC200A-EU modem, and the kit-series manual - whose title hyperlink points at that same 2024
   page - prints 9 W. Same rule as the netFiber 9: the higher printed ceiling wins, because booking 8 W
   on a unit that can reach 9 W under-reserves the inlet irrecoverably, while booking 9 W on an 8 W box
   costs 1 W of budget and nothing else. The manual's article list still names only the three R11e product
   codes, so this is a judgement about how MikroTik files the article, not a claim that the EC200A draws
   9 W; it is recorded as such in the spec's `notes`.
3. **The bare board's two rows are not interchangeable.** "9 W" and "without attachments 4 W" both appear
   on the `ltap_mini` page, and 4 W is the slot-empty case. Because the miniPCI-e slot is the whole point
   of the modem-less SKU, a user-fitted card puts the unit back under the 9 W ceiling, so 4 W is never the
   inlet figure for a spec that models the socket.

One page defect, recorded only so a later reader does not re-derive a voltage from it: the 4G kit's intro
paragraph says "9-30 V PoE-in by Ethernet port" while its own specification table says "PoE in input
Voltage 12-57 V" and the manual says 8-57 V. The slip is MikroTik's and concerns the voltage range, which
these specs do not model; the wattage is printed at 9 W on page, brochure and manual alike.

## Fourth pass, 2026-12-08: the KNOT family, five specs on two boards

The KNOT is the same 122 x 87 x 26 mm IP20 box in five SKUs: the bare `RB924i-2nD-BT5&BG77` and four
`RB924iR` kits that add a LoRa card (R11e-LR8/LR9/LR8G/LR9G) in the miniPCI-e slot. All five were silent,
and every one of them also collected a second, phantom inlet - see the third lesson below.

| spec | printed rows | figure | what it was |
|---|---|---|---|
| `rb924i-2nd-bt5-bg77.json` (KNOT) | page: "Max power consumption 18 W", "without attachments 5 W", "PoE in 802.3af/at", "PoE in input Voltage 18-57 V"; PoE-out: "Ether2", "Total output power 12"; manual: "under maximum load with attachments can reach 18 W" | **18 W** | 12.95 W on eth1, 12.95 W on eth2 |
| `rb924ir-...-r11e-lr8.json` (LR8 kit) | page: "Max power consumption 23 W", "PoE in 802.3af/at", "PoE in input Voltage 18-57 V", "PoE-out ports Ether2"; manual: "can reach 20 W" | **23 W** | 12.95 W on both ports |
| `rb924ir-...-r11e-lr9.json` (LR9 kit) | same page rows, same "Total output power 12"; manual: "can reach 20 W" | **23 W** | 12.95 W on both ports |
| `rb924ir-...-bg770a-r11e-lr8g.json` (LR8G kit) | same page rows; manual: "can reach 20 W" | **23 W** | 12.95 W on both ports |
| `rb924ir-...-bg770a-r11e-lr9g.json` (LR9G kit) | same page rows; manual: "can reach 20 W" | **23 W** | 12.95 W on both ports |

URLs:

- https://mikrotik.com/product/knot - "Max power consumption 18 W", "Max power consumption without
  attachments 5 W", "PoE in 802.3af/at", "PoE in input Voltage 18-57 V", "Number of DC inputs 3 (DC jack,
  PoE-IN, MicroUSB)", "PoE-out ports Ether2", "PoE out Passive PoE up to 57V", "Total output power 12".
- https://mikrotik.com/product/knot_lr8 - "Max power consumption 23 W", "without attachments 5 W", "PoE in
  802.3af/at", "PoE in input Voltage 18-57 V", "PoE out 802.3af/at", low/high voltage PoE-out current
  limits 650/450 mA. Page carries the "Discontinued" banner; the table is still served.
- https://mikrotik.com/product/knot_lr9 - "Max power consumption 23 W", "Total output power 12",
  "PoE out Passive PoE up to 57V".
- https://mikrotik.com/product/knot_lr8g_kit - "Max power consumption 23 W", "without attachments 6 W",
  "Total output power 12".
- https://mikrotik.com/product/knot_lr9g_kit - "Max power consumption 23 W", "without attachments 6 W",
  "PoE out 802.3af"; the marketing panel also says "At just 6W consumption".
- https://manual.mikrotik.com/hardware/knot/ - "PoE-In | 802.3af/at, 12-57 V DC", "Max Power Consumption |
  18 W", "The power consumption under maximum load with attachments can reach 18 W."
- https://manual.mikrotik.com/hardware/knot-lr8-kit/ , .../knot-lr9-kit/ , .../knot-lr8g-kit/ ,
  .../knot-lr9g-kit/ - each: "PoE-In | 802.3af/at, 12-57 V DC", "The power consumption under maximum load
  with attachments can reach 20 W."
- https://help.mikrotik.com/docs/spaces/UM/pages/41680915/RB924i-2nD-BT5+BG77 - "The power consumption under
  maximum load with attachments can reach 18 W (for KNOT LR8/LR8G kit and KNOT LR9/LR9G kit under maximum
  load with attachments can reach 20 W)."
- https://cdn.mikrotik.com/web-assets/product_files/KNOT_250310.pdf - brochure: "Max power consumption
  (without attachments) 5 W", "Max power consumption 18 W", "PoE-out 802.3af/at", "PoE-out ports 1 (Ether2)".

Three things this family taught the file:

1. A printed "max consumption" on a passthrough box is the inlet figure, and the arithmetic is what says
   so. The KNOT prints 18 W total, 5 W without attachments, and 12 W of PoE-out on Ether2. Read as
   own-draw-only, 18 W plus up to 12 W of passthrough asks 30 W of an inlet the same page rates
   802.3af/at - and Type 2 allots 25.5 W at the PD - so that reading contradicts the inlet standard the
   page itself prints. Read as the inlet figure it is 5 W of box plus the 12 W it hands downstream: 17 W,
   inside the printed 18 W. The 18 W row is therefore the whole draw a feeding PSE carries, and it is
   booked whole. This is the case the GPERx6 section flagged and did not find: there the printed 160 W was
   the DC-terminal row and no inlet could carry it, so the class ceiling had to be used; here the printed
   row fits the class MikroTik names, so the printed row wins.
2. The family does not print one figure, unlike the LtAP mini. Bare KNOT 18 W, every R-kit 23 W, on the
   same case and the same two 100M ports; the R-kits add the LoRa card and the miniPCI-e slot that holds
   it. Five SKUs of one board shape was reason enough to read all five, and the reading paid: a
   family-wide 18 W would have under-reserved every LoRa kit by 5 W. The tie-break also fired again -
   each kit page prints 23 W while its own manual and the shared KNOT manual print 20 W - and the higher
   printed ceiling wins as on the netFiber 9, with the extra check that 23 W still sits under the 802.3at
   PD ceiling of 25.5 W, so the winner is a figure the inlet is rated for and not merely the larger one.
3. The second phantom was an inlet on the PoE-out port. derivePortHardware() fills poeIn when the device
   is a PD and the port says nothing, and isPoePse() only marks a port a source when the port name says
   PoE or the device is a switch - this is an `iot` box. So eth2, which the page and the manual both call
   the PoE-out port ("PoE-out ports Ether2"), was filled at 12.95 W as a load, and the box booked 25.9 W
   before the inlet figure was even known. Both ports are now stated: eth1 `poeIn: N`, eth2
   `poeIn: false`. Any `iot`/router spec that declares `poe-pd` beside a PoE-out port has this shape -
   `wapgr-*`, `rbsxtr-*`, `sxtr-*` and `rbmap2nd` are the same pattern in this vendor, and are the next
   thing to read.

## What is left

Twenty-one MikroTik specs still declare `poe-pd` with no inlet figure. The CRS310 pair, the LtAP mini
family and the KNOT family are settled above; three shapes recur in the rest:

- the reverse-PoE fan-outs (`crs305-1g-4s-out`, `crs504-4xq-out`, `netpower_*`), where the inlet is
  *many* sockets and the page prints a per-port current limit rather than watts;
- the LTE/wireless boards (`rblhggr-*`, `rbd22ugs-*`, `rbsxtr`, `wapgr-*`), where the Ethernet inlet sits
  beside a DC jack and the page prints a whole-box "Max power consumption" rather than a per-inlet row;
- the modem modules themselves (`ec25-eu-kne`, `eg25-g-kne`, `cme22-2n-bg77`), a different question
  entirely: a miniPCIe card declaring `poe-pd` needs its draw read off a card datasheet, not a page.

The LtAP mini family is also the counter-example to this section's old closing line ("neither is safe to
fill by family"). Five SKUs of one board printed the same row, so a family *is* safe to fill when the
datasheet is per-SKU on a shared board - the unsafe move is filling across *boards*, as the wapgr
cluster still is. Read one model; if the next four print the same figure, the family is settled once.

The KNOT pass added a shape of its own to the list above: an inlet guessed onto the PoE-out port of an
`iot` box, because `isPoePse()` reads port names and switch categories only. Every `poe-pd` spec with a
declared PoE-out port needs its non-inlet sockets set to `poeIn: false`, or the booking carries a load that
is really a source. `wapgr-*`, `rbsxtr-*`, `sxtr-*` and `rbmap2nd` all have that shape here.
