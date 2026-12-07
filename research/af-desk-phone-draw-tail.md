# Two desk phones print their draw; the third prints only its class

Read 2026-12-07, continuing the desk-phone sweep that #1917 (Yealink) and #1922
(Poly VVX x50) left open. Three phone sheets still carried `poeIn: 12.95`, the
802.3af class-3 PD allotment: `devices/grandstream/grp2616.json`,
`devices/fanvil/x6u.json` and `devices/snom/d785.json`. The question was the
same one the other two sweeps asked - is 12.95 W what the phone draws, or only
what a switch reserves for its class? - and this time the answer differs per
vendor, which is why the three were left for one run.

## Grandstream GRP2616: 7.8 W

The datasheet's "Power & Green Energy Efficiency" block prints one sentence
with two wattages:

```
Universal power adapter included: Input:100-240V ; Output: +12V, 1A ;
Integrated Power-over-Ethernet(802.3af) IEEE 802.3az Energy-Efficient Ethernet
Max power consumption 6.1W(power adapter) or 7.8W(PoE)
```

`https://www.grandstream.com/hubfs/Product_Documentation/Datasheet_GRP2616_English.pdf`
(HTTP 200, PDF, 01.2023.03 footer). 7.8 W is the PoE row and 6.1 W the 12 V-barrel
row; the PoE figure is the larger of the two, and Grandstream does not explain
the 1.7 W gap. The reading taken here is that the PoE path pays for the PD front
end and the DC-DC converter that the barrel jack bypasses - the same pattern
Fanvil prints as a pair of rows (below) - but that is an inference, not a
sentence from the vendor. Either way 7.8 W is the number measured with power
arriving on the LAN port, which is the port the catalogue models.

## Fanvil X6U: 6.88 W

The current datasheet, under Physical Specifications:

```
Power: DC 5V/2A or Poe
Power Consumption (PoE): 1.49~6.88W
```

`https://www.fanvil.com/upload/files/20241231/1642066v20.pdf`. The previous
revision spells the same two rows out in the vendor's older wording, and adds the
DC-input pair beside them:

```
Power dissipation: Stanby: 1.49W, high: 6.88W (POE)
Power dissipation: Standby: 0.94W, high: 5.47W
```

`https://www.fanvil.com/upload/files/20230727/113804f2pr.pdf`. So the phone's
worst case on PoE is 6.88 W, the DC-input worst case is 5.47 W, and the ~1.4 W
difference at the top of the band is consistent with the PoE front end's loss.
Fanvil publishes no 802.3af class for the X6U anywhere in either revision.

Two consequences follow from 6.88 W:

- **The class is class 3 by arithmetic, not by declaration.** 6.88 W is above the
  6.49 W a class-2 PD may draw, so a real PSE that classes the phone must put it
  in class 3 and reserve 15.4 W (12.95 W at the PD). The sheet said "budget class
  3 rather than under-power it", which was the right conclusion drawn from the
  wrong field: the class is a property of the reservation, the wattage is a
  property of the phone.
- **The engine bills consumption, not reservation.** `Simulator.computePoe()`
  sums `poeIn` against `poe.budgetW`, so 6.88 W is the number that belongs in
  `poeIn`, and the 15.4 W reservation is unmodelled - the same gap the Poly note
  records for the 5.0 W CDP advertisement. A `poeInReservationW` field, if it ever
  exists, would carry 15.4 W here and 12.95 W where the class is 3 and unknown.

## Snom D785: no wattage printed at all

The datasheet's power rows are a class and a PSU rating:

```
Power over Ethernet (PoE)   IEEE 802.3af, class 2/3 (4)
Power adapter               100 - 240 V AC, 50 - 60 Hz | 5 V DC (SELV), 2 A, 10 W
```

`https://dsg.snom.com/m/products/d785-d785n/en/latest.pdf`. Footnote 4 is the
D785/D785N split: the Bluetooth-less D785N is class 2, the D785 with Bluetooth
is class 3. The 10 W is what the 5 V 2 A brick is rated for; a PSU rating is an
upper bound on a different component, not a measurement of the phone.

Snom is explicit that the class is the published fact. Its service-hub page
"Snom Phone - PoE Power Class and Power Consumption Chart" says the PoE class is
found on the comparison list or the model's product page, and sends the reader to
the "PoE - Power over Ethernet" glossary "to learn the power consumption of each
of the POE classes" - i.e. it teaches the class ceilings, not the phone:

`https://service.snom.com/spaces/wiki/pages/234336482/Snom+Phone+-+PoE+Power+Class+and+Power+Consumption+Chart`
(read 2026-12-07).

No reseller or distributor copy found prints a measured D785 figure either; the
listings repeat the datasheet's 10 W adapter line. So the honest state for this
sheet is the class-3 allotment, labelled as an upper bound.

## Verdict

| Model | was | now | basis |
|---|---|---|---|
| Grandstream GRP2616 | 12.95 W | **7.8 W** | datasheet "Max power consumption ... 7.8W(PoE)" |
| Fanvil X6U | 12.95 W | **6.88 W** | datasheet "Power Consumption (PoE): 1.49~6.88W" |
| Snom D785 | 12.95 W | 12.95 W (held) | class 3 printed, no wattage printed |

The rule is the one #1917 and #1922 established: `poeIn` is the watts the port
draws (`docs/DEVICE_SCHEMA.md`), the class is what turn-on detection says, and
where a vendor prints a draw the draw wins. Where it does not, the class ceiling
stays - but as a flagged upper bound, not as an unexamined default.

## What changed

- `devices/grandstream/grp2616.json` - `wan.poeIn` 12.95 -> 7.8; description now
  says "drawing 7.8 W at maximum"; notes quote the power row, explain that 7.8 W
  is the PoE figure and 6.1 W the adapter figure, and name the old 12.95 W as the
  class-3 allotment.
- `devices/fanvil/x6u.json` - `wan.poeIn` 12.95 -> 6.88; description states the
  high-load figure; notes quote both datasheet revisions, keep the class-2-cap
  arithmetic, and record that the class itself is unpublished.
- `devices/snom/d785.json` - value unchanged; notes rewritten to say the vendor
  publishes no wattage, that 10 W is the PSU rating, and that 12.95 W is an upper
  bound pending a measurement.
- `test/af-desk-phone-draw-tail.test.js` - 58 assertions: the two inlet values,
  the derived port hardware, and the same 32 W HPE OfficeConnect 1420 5G that the
  Poly test uses. Four GRP2616 bill 31.2 W and four X6U 27.52 W where the ceiling
  funded two and left 6.1 W idle; a mixed reception desk of two of each bills
  29.36 W where the ceiling would have asked 51.8 W. The Snom assertions pin the
  hold and assert D785 is the only phone left on 12.95 W.
- `docs/DEVICE_SCHEMA.md` - the paragraph that listed four phones still on the
  ceiling now lists one.

No engine code changed: the allocator already bills `poeIn`.

## Unresolved

- **The D785's draw.** Four candidates would settle it, in order of cost: a
  Snom service-hub article or product page that prints watts for the D785 (the
  class chart stopped short of one); the phone's own web UI status page, which
  reports the PoE class but, on the firmware checked in the manual, no wattage;
  a measured figure from a PoE tester or a PSE that logs per-port consumption;
  or a Snom "eco"/energy datasheet, which some vendors publish separately from
  the marketing sheet. Until one of those appears, 12.95 W stands.
- **Class-3 reservations are not modelled.** Three of the four phones now carry a
  draw of 6.88-7.8 W while a real switch reserves 15.4 W for each. The simulator
  therefore funds devices on a PSE that a class-based allocator would refuse -
  the same divergence #1922 flagged on the 5.0 W CDP advertisement. It is a
  `computePoe()` design question (reserve-then-bill vs bill-only), not a fact
  about any phone.
- **PoE front-end loss is inferred, not printed.** Grandstream's 6.1 -> 7.8 W and
  Fanvil's 5.47 -> 6.88 W both look like the same ~1.3-1.7 W of PD/converter
  loss, but neither vendor says so. Nothing in the catalogue depends on the
  explanation; only the choice of the PoE row over the adapter row does, and
  that choice follows from which port is modelled.
