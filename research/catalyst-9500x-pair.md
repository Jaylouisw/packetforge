# The 9500X is two models on the 9500 sheet, and both number their 400G cages in the middle

**Why this file.** The Catalyst 9500 data sheet carries the 9500X models in the same document
as the five fixed UADP 9500s, under its own Table 2 and its own "product overview" bullets.
The catalogue had all five UADP models and neither 9500X. That is not a rounding error: the
9500X is a different ASIC (Silicon One Q200), a different cage set (QSFP28/QSFP-DD at 400G,
SFP56 at 50G), and a different port-numbering scheme from every other 9500. This file records
the census of the pair, the interleave Cisco prints for each front panel, and the three
figures on the sheet that cannot both be true.

## The pair, as data sheet Table 2 and HIG Table 1 print them

| SKU | Downlinks | Fixed uplinks | Fabric | Forwarding | BTU/hr | ~W | Min release |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C9500X-28C8D | 28x 40/100G QSFP28 | 8x 40/100/200/400G QSFP-DD | 12 Tbps | 8 Bpps | 4,034 | 1,182 | 17.7.1 |
| C9500X-60L4D | 60x 10/25/50G SFP56 | 4x 40/100/200/400G QSFP-DD | 9.2 Tbps | 8 Bpps | 3,412 | 1,000 | 17.10.1 |

Both are 1 RU, both take only C9K-PWR-1500WAC or C9K-PWR-1500WDC (HIG Table 6), both have two
supply slots and six field-replaceable fans, both have 32 GB DRAM and 32 GB flash, and neither
takes a network module - data sheet Table 5 prints "No" for C9500-NM-8X and C9500-NM-2Q in both
rows. The wattage column is Table 11 read through the sheet's own footnote, "1000 BTU/hr = 293 W".

## Sixteen models where the panel has thirty-six ports: the interleave

Neither model numbers its ports the way a person would guess from the SKU name.

- **C9500X-28C8D** - HIG "Native Port Numbering": *"100G native ports 1-14, 23-36 / 400G native
  ports 15-22."* So the eight QSFP-DD cages sit in the **middle** of the front panel, and the
  last twelve 100G cages (23-36) follow them. Numbering the 400G cages 29-36 - the obvious
  reading of "28 + 8" - puts every one of them on the wrong socket.
- **C9500X-60L4D** - *"50G native ports 1-30, 35-64 / 400G native ports 31-34."* Two banks of
  thirty SFP56 with the four QSFP-DD between them, and the panel ends at **64**, not 60.

Both are stated only in the HIG port-mapping figures. The data sheet's Table 2 gives counts and
never a position, which is why a spec written from the data sheet alone cannot be cabled.

## 12 Tbps is the chassis, 12.8 Tbps is the ASIC

The overview prose says the Q200 offers "up to 12.8 Tbps full duplex with 8 Bpps". Table 16
gives the chassis numbers: 12 Tbps for the 28C8D and 9.2 Tbps for the 60L4D. Both are exactly
the port block doubled:

- 28 x 100G + 8 x 400G = 2.8 + 3.2 = **6.0 Tbps** of port, x 2 = 12 Tbps.
- 60 x 50G + 4 x 400G = 3.0 + 1.6 = **4.6 Tbps** of port, x 2 = 9.2 Tbps.

So the fabric is not oversubscribed on either model, and the 12.8 Tbps figure describes silicon
that neither chassis fills. The specs carry 12 and 9.2.

## 10G is a QSA, 1G is an eight-port allowance, and neither is a port rate

The two models reach their slow rates in two different, both-odd ways, and the data sheet states
each in a footnote rather than a column:

- **28C8D, 10G**: HIG Table 2 - *"The switch also supports 10G with QSA on QSFP28 and QSFP-DD
  ports."* A QSA is an adapter that puts a 10G optic in a 40G cage. Table 2's own 10/25/50G
  density for this model is "-", so the cages are declared 40/100 and 40/100/200/400 and 10G
  arrives only through hardware that is not part of the switch.
- **60L4D, 1G**: Table 2 prints a 1G port density of **8** with footnote 2, *"C9500X-60L4D only
  supports SFP-1G-SX/LH optics for 1 Gbps"*, and HIG Table 1 footnote 1 states the same limit as
  *"a maximum of eight SFP-1G-LH and/or SFP-1G-SX transceiver modules in SFP56 ports ... per
  system"*. Eight-of-sixty is a system ceiling on one optic family, not a property of a cage, so
  no port in the spec declares 1000 - the same reading the 9300L specs take.

The 60L4D's SFP56 cages do declare 10G, because HIG Table 2 says so directly: *"60x50G/25G/10G
SFP56"*. 25G and 10G are native there; 1G is the allowance.

## The breakout columns do not all add up, and only one of them can be checked

Table 2's breakout columns, for the two models:

| Model | 10/25G | 50G | 40G | 100G |
| --- | --- | --- | --- | --- |
| C9500X-28C8D | 88 (120 hw) | (64 hw) | 36 (60 hw) | 60 |
| C9500X-60L4D | 76 (92 hw) | 60 (92 hw) | 4 (16 hw) | 16 |

Two of these are derivable, and check exactly:

- 28C8D, 10/25G: the HIG allows breakout on *"the odd numbered QSFP28 ports"* plus *"any of the
  QSFPDD ports"*. 14 odd QSFP28 x 4 = 56, plus 8 QSFP-DD x 4 = 32, is **88**.
- 60L4D, 10/25G: 60 SFP56 ports run at 25G, plus 4 QSFP-DD x 4 lanes = **76**; and 40G = 4 x 4 = **16**.

The parenthesised "hardware capable" figures are the problem. 120 is four lanes on thirty ports
where the panel has 36 cages and 22 breakout-capable ones; 92 is four lanes on twenty-three ports
where the QSFP-DD bank is four wide. No combination of this panel's cages reaches 30 or 23, so
the two numbers are recorded here and not modelled. (The HIG's own rule for the 60L4D is
narrower than the column: *"Breakout cables are only supported on the QSFPDD ports"* - which
would be 16 lanes, not 76.)

Breakout also changes the name shape, not just the count: the HIG prints `Hu1/0/1` splitting into
`Hu1/0/1/1` through `Hu1/0/1/4`, and `FourHundredGigE1/0/15/1-4` for the QSFP-DD cages. No spec in
this catalogue models a broken-out lane set yet, so the specs describe the 36 and 64 native cages.

## The sheet's own typo, and the interface keywords the guide prints

Data sheet Table 1 footnote 3 reads: *"Minimum IOS XE software release 17.10.1 (C9500X-28C8D) and
17.11.1 (C9600X-60L4D)."* There is no C9600X-60L4D on this sheet - Table 2, Table 16, Table 22 and
the HIG all say **C9500X-60L4D**, and Table 22 gives its minimum release as 17.10.1, not 17.11.1.
The footnote is a copy-forward from the 9600 sheet and disagrees with Table 22 two pages later.
The specs follow Table 22 (17.10.1) and record the conflict rather than picking a side.

The interface keywords are stated per model, which is unusual and useful: the 17.17 High
Availability guide's StackWise Virtual procedure says *"If you are configuring a Cisco Catalyst
9500X-28C8D switch, use interface {HundredGigE | FourHundredGigE}<interface>"* and *"If you are
configuring a Cisco Catalyst 9500X-60L4D switch, use interface {FiftyGigE | FourHundredGigE}"*.
`FiftyGigabitEthernet1/0/5` and `FiftyGigE1/0/5` both appear in that guide's worked example.

That is why the 400G and 50G cages in these specs carry the long spelling
(`FourHundredGigE1/0/15`, `FiftyGigE1/0/1`): **no Cisco document read here prints a short form for
either cage**, and inventing `FH1/0/15` or `Fi1/0/1` would be a guess that only fails when a
student pastes it. The 100G cages keep `Hu1/0/N`, which is both the catalogue's existing spelling
for that cage on the three fixed 9500 specs and what a box prints in `show interface status`
("Hu1/0/46 connected routed full 100G QSFP 100G CU3M", 17.14 interface guide).

## StackWise Virtual, on 100G or 400G, never a stacking cable

Data sheet Table 1 prints "Cisco StackWise Virtual: Yes" for the 9500X column and "Yes (StackWise
Virtual Link)" for SSO and ISSU. The 17.17 HA guide records the feature as introduced on the
C9500X-28C8D in Dublin 17.10.1 - three releases after the platform's own 17.7.1 minimum - and
adds the fact that distinguishes this pair from the UADP models: *"on the Cisco Catalyst 9500X
Series Switches, the stack can be formed over a 400-G link."* There is no StackWise cable port and
no StackPower on either chassis; the two boxes are joined by SVL ports and DAD links.

## Sources

- Data sheet (HTML): https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9500-series-switches/nb-06-cat9500-ser-data-sheet-cte-en.html
- Data sheet (PDF): https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-9500-series-switches/nb-06-cat9500-ser-data-sheet-cte-en.pdf
- 9500X HIG, Product Overview (port maps, PSU/fan tables): http://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/hardware/install/b-c9500x-hig/9500x_product-overview.html
- 9500X HIG, Technical Specifications (dimensions, weight, acoustic): https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/hardware/install/b-c9500x-hig/9500x_technical-specs.html
- High Availability Configuration Guide 17.17, Configuring Cisco StackWise Virtual: https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/17-17/configuration_guide/ha/b_1717_ha_9500_cg/configuring_cisco_stackwise_virtual.html
- Interface and Hardware Components Configuration Guide 17.14 (show interface status, Hu/Fo spellings): http://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/17-14/configuration_guide/int_hw/b_1714_int_and_hw_9500_cg/configuring_interface_characteristics.html
