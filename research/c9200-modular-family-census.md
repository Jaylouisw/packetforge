# The other half of the Catalyst 9200 data sheet: the modular C9200

**Question (one).** The catalogue carried fourteen `C9200L-*` specs and not one modular `C9200-*`, though
Table 2 of the same Cisco data sheet prints nine modular SKUs in the rows directly above the C9200L rows.
What is the port census, the PoE budget and the stacking rate of each, and which of the nine can this
catalogue state without inventing a field?

**Verdict: seven of the nine, and the two that are left are the multigigabit pair.** Every count, rate and
budget below is a cell in Table 2, Table 4 or Table 9 of the data sheet, or a row of Table 2 in the
hardware installation guide. The two PXG SKUs stay out for a stated reason (section 5), not for lack of time.

## 1. The nine modular SKUs, and the seven modelled

| SKU | Downlinks | PoE | Default PSU | Single supply | Dual supply | Gbps | Mpps |
|---|---|---|---|---|---|---|---|
| C9200-24T | 24 x 1G data | - | PWR-C6-125WAC | - | - | 128 | 95.23 |
| C9200-24P | 24 x 1G full PoE+ | 30 W/port | PWR-C6-600WAC | 370 W | 740 W | 128 | 95.23 |
| C9200-24PB | 24 x 1G full PoE+ | 30 W/port | PWR-C6-600WAC | 370 W | 740 W | 128 | 95.23 |
| C9200-48T | 48 x 1G data | - | PWR-C6-125WAC | - | - | 176 | 130.95 |
| C9200-48P | 48 x 1G full PoE+ | 30 W/port | PWR-C6-1KWAC | 740 W | 1440 W | 176 | 130.95 |
| C9200-48PL | 48 x 1G partial PoE+ | 30 W/port | PWR-C6-600WAC | 370 W | 740 W | 176 | 130.95 |
| C9200-48PB | 48 x 1G full PoE+ | 30 W/port | PWR-C6-1KWAC | 740 W | 1440 W | 176 | 130.95 |
| C9200-24PXG | 8 mGig + 16 x 1G | 30 W/port | PWR-C6-600WAC | 370 W | 740 W | 352 | 261.90 |
| C9200-48PXG | 8 mGig + 40 x 1G | 30 W/port | PWR-C6-1KWAC | 740 W | 1440 W | 400 | 297.61 |

Read from Table 2 (configurations), Table 4 (PoE with primary and secondary supplies) and Table 9
(bandwidth and forwarding rate). The stacked rates in each spec's `fabric` note are Table 9's fifth column -
288, 336 and 336 Gbps for the seven modelled - and are quoted, not modelled as ports.

## 2. Two models share 370 W, and that is the table, not a typo

`C9200-48PL` prints `48 Ports partial PoE+` on the same `PWR-C6-600WAC` as `C9200-24P`, so both get 370 W
(740 W on a second supply). "Partial" is a statement about the supply, not about a subset of ports: the
hardware installation guide describes the model as `Stackable 48x1G PoE+ ports with partial PoE support`,
and Table 4 prints the same 370/740 W pair. So the spec keeps all 48 downlinks `poeOut`, states
`budgetW: 370`, and says in the note that 48 x 30 W = 1440 W of port capacity stands against a 370 W supply.
The catalogue already does this for `C9200L-48PL-4G`, the fixed-uplink twin.

`C9200-24T` and `-48T` are data models: no PoE block, no `poe-pse`, and Table 4 prints `-` in both columns.

## 3. Stacking is StackWise-160, and it is not the C9200L's StackWise-80

Table 5: `Modular models (C9200 SKUs) | StackWise-160 | 160 Gbps | C9200-STACK-KIT | 8 | Other C9200 models
with same license level`. The last column is the one worth recording: a modular C9200 stacks with C9200
members only, so a lab cabling a C9200 to a C9200L (StackWise-80) is cabling something Cisco does not list.
The C9200L specs already carry the mirror-image sentence.

## 4. The network module slot, and how the four cages are named

The chassis ships with `C9200-NM-BLANK` ("No network module") unless a module is ordered - it is a part
number in Table 3, not a default discovered by inspection. Table 3 lists four real modules: `C9200-NM-4G`
(4x 1G), `C9200-NM-4X` (4x 1G/10G), `C9200-NM-2Y` (2x 25G) and `C9200-NM-2Q` (2x 40G), the last two
restricted to the PXG models by footnote 1.

**What the specs state.** Each of the seven is modelled with a `C9200-NM-4X` fitted: four SFP+ cages named
`Te1/1/1`-`Te1/1/4` with `speedCaps: [1000, 10000]`. The module is named in the description, so nobody is
told a chassis ships with uplinks. The alternative - a switch with no uplink ports at all - is what
`C9300X-24Y` in this catalogue does; both are honest, but a box with nowhere to uplink is the less useful
of the two for a lab.

**The numbering.** Module 1, ports restarting at 1 - the same rule the fourteen C9200L specs were corrected
to (`research/catalyst-9200l-uplink-port-numbers.md`), stated by the Catalyst 9200 interface guide:
"uplink ports are 1 ... if the device has 24 10/100/1000 ports, the SFP module ports are
GigabitEthernet1/1/1 through GigabitEthernet1/1/4 or TenGigabitEthernet1/1/1 through
TenGigabitEthernet1/1/4". `Te` is the type word for a 1G/10G cage on this platform, the same choice
`C9200L-24P-4X` makes.

## 5. The two PXG SKUs: the eight mGig positions are printed nowhere

`C9200-24PXG` is `24 ports full PoE+ (8 mGig ports up to 10G, 16 ports up to 1G)` and `C9200-48PXG` is
`48 ports full PoE+ (8 mGig ports up to 10G, 40 ports up to 1G)`. Which eight of the 24 or 48 front-panel
positions carry the mGig PHY is not in Table 2, not in Table 8, not in Table 9, and not in the hardware
installation guide's front-panel section, which describes the panel only as "24 or 48 downlink ports of one
of the following types: 10/100/1000 | 10/100/1000 PoE+".

Naming them 1-8 would be a guess a lab discovers the moment it plugs a 2.5G device into port 9.
**Unblocking condition, stated exactly:** a front-panel diagram or a `show interface status` capture from
either PXG model showing which ports negotiate 2500/5000, or a Cisco port-layout table that numbers them.
With that, both SKUs can be written from Table 2 and Table 9 in one run - the PoE rows are already known
(370/740 W and 740/1440 W).

## 6. Two figures the two Cisco documents print differently

- **Default supply.** The data sheet's Table 2 prints `PWR-C6-125WAC` / `-600WAC` / `-1KWAC`; the hardware
  installation guide's power supply matrix accepts `PWR-C5-125WAC or PWR-C6-125WAC` (and the 600 W and 1 kW
  equivalents) on the same chassis, plus `PWR-C6-715WDC=` at 485 W single. The specs record the data
  sheet's default and the guide's compatibility in the same note, and budget the data-sheet figure.
- **The B SKUs.** Table 8 gives `32` virtual networks for `C9200-24PB`/`-48PB` and `4` for the rest, and
  Table 1 footnote 2 adds: "These SKUs cannot be stacked with C9200 SKUs with 4VNs." That is the only
  difference the data sheet prints between a PB and its non-B twin - the port count, PoE and rate rows are
  identical - so the note carries it and nothing else was inferred from the letter.

## 7. What is not modelled

- **The management port.** One 10/100/1000BASE-T RJ-45 Ethernet management port, a VRF interface per the
  hardware guide. Not a switch port in any other Catalyst spec here either.
- **Console.** USB mini-Type B plus RJ-45 console; described in the note, not a cablable port.
- **The 2Y/2Q modules as fitted options** on a non-PXG chassis: not supported there (Table 3 footnote 1),
  so offering them would offer an order Cisco will not take.
