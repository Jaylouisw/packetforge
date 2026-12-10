# Dell PowerSwitch S4100-ON - eight members, six cages in the middle of the panel, and one capacity figure that leaves two ports out

Read 2026-12-10. Follows `research/dell-n3000-series-census.md`, `research/dell-n2000-series-census.md` and
`research/dell-n2200-on-series-census.md`. The S4100-ON is the data-centre half of Dell's fixed switch line - the
S5200-ON (25G) and S4100-ON (10G) share OS10 and ONIE - and only the S5248F-ON of that family was in the catalogue.
This note is the census behind the four specs added with it: S4128F-ON, S4128T-ON, S4148F-ON, S4148T-ON.

## Sources

1. Dell EMC PowerSwitch S4100-ON Series Spec Sheet, June 2020 v1.6 -
   <https://www.delltechnologies.com/asset/en-us/products/networking/technical-support/dell-networking-s4100-series-spec-sheet.pdf>
2. Dell EMC PowerSwitch S4100-ON Series Installation Guide (covers S4128F-ON, S4148F-ON, S4148FE-ON) -
   <https://downloads.dell.com/topicspdf/networking-s4128f-on,networking-s4148f-on_Install-Guide_en-us.pdf>
3. Dell EMC SmartFabric OS10 User Guide 10.5.0 (switch-port-profile and S4148-ON port profiles) -
   <https://downloads.dell.com/topicspdf/dell-emc-smartfabric-os10_Users-Guide10_en-us.pdf>
4. Dell Networking quick reference guide (switching capacity and forwarding capacity per model) -
   <https://www.delltechnologies.com/asset/nl-nl/products/networking/selling-competitive/dell-networking-quick-reference-guide.pdf>
5. S4100-ON Installation Guide, LED behavior (10GBase-T and QSFP+ LED tables) -
   <https://www.dell.com/support/manuals/en-us/networking-s4148f-on/s4100f_t_u_on_install_pub/led-behavior>
6. VxRail Networking Guide with Dell EMC S4148-ON Switches (VLT interconnect on ethernet1/1/29-1/1/30) -
   <https://dl.dell.com/manuals/common/dell-emc-vxrail-networking-guide-s4148-on-switch.pdf>
7. VMware Integration for VxRail Fabric Automation SmartFabric User Guide (S4128-ON ICL = ethernet1/1/29-1/1/30) -
   <https://dl.dell.com/manuals/all-products/esuprt_networking_int/esuprt_networking_mgmt_software/dell-openmanage-network_deployment-guide_en-us.pdf>

## 1. The eight, and which four are modelled

| Model | Access ports | Cages | Stated capacity | Modelled |
|---|---|---|---|---|
| S4112F-ON | 12x 10G SFP+ | 3x 100G QSFP28 | 840 Gbps / 625 Mpps | no - see 5 |
| S4112T-ON | 12x 10GBASE-T | 3x 100G QSFP28 | 840 Gbps / 625 Mpps | no - see 5 |
| S4128F-ON | 28x 10G SFP+ | 2x 100G QSFP28 | 960 Gbps / 720 Mpps | yes |
| S4128T-ON | 28x 10GBASE-T | 2x 100G QSFP28 | 960 Gbps / 720 Mpps | yes |
| S4148F-ON | 48x 10G SFP+ | 4x 100G QSFP28 + 2x 40G QSFP+ | 1.76 Tbps / 1,320 Mpps | yes |
| S4148FE-ON | 48x 10G SFP+ (unified) | 4x 100G QSFP28 + 2x 40G QSFP+ | 1.76 Tbps / 1,320 Mpps | no - see 5 |
| S4148T-ON | 48x 10GBASE-T | 4x 100G QSFP28 + 2x 40G QSFP+ | 1.76 Tbps / 1,320 Mpps | yes |
| S4148U-ON | 24x unified SFP+ + 24x SFP+ | 4x unified QSFP28 + 2x QSFP+ | 1.76 Tbps / 1,320 Mpps | no - see 5 |

Dell's own configuration table prints the same thing in the vendor's words: S4128 "28 x 10G + 2 x 100G" (and 2 x 40G,
4 x 50G, 8 x 25G as profiles), S4148 "48 x 10G + 4 x 100G" (and 6 x 40G, 8 x 50G, 16 x 25G), S4112 "12 x 10G +
3 x 100G" (and 12 x 25G, 3 x 40G, 24 x 10G, 6 x 50G).

## 2. The cages are in the middle of the panel

The S4148-ON front panel does not number its ports left to right. OS10's `switch-port-profile` text states the
membership port by port, and it is the only Dell document consulted that does:

- profile-1 - "SFP+ 10G ports (1-24 and 31-54) and QSFP28 100G ports (25-26 and 29-30) are enabled"
- profile-2 - "QSFP+ 40G ports (27-28), and QSFP28 ports in 40G mode (25-26 and 29-30)"
- profile-5 - "QSFP+ 40G ports (27-28), QSFP28 ports with 40G capability (26 and 30), and QSFP28 ports with 40G and
  100G capability (25 and 29)"

So the 48 access ports are two blocks, 1-24 and 31-54, with the six cages between them, and the 40G pair sits inside
the 100G pairs (25, 26, [27, 28], 29, 30). This is not a layout guess read off a photograph: it is the CLI's own
list of which ports a profile enables, and it repeats identically in the S4148U-ON section.

For the 28-port members the same guide's S4128 lines and two deployment guides agree on 29-30 for the two QSFP28
cages: Dell's VxRail switch guide sets the VLT interconnect on an S4128-ON to
`discovery-interface ethernet1/1/29-1/1/30`, and the SmartFabric user guide prints "Chosen ICL = ['ethernet1/1/29',
'ethernet1/1/30']" for the same platform. The 28 access ports are therefore 1-28.

The check that the S4148F numbering is right comes from the opposite direction: three Dell deployment guides
configure `interface ethernet1/1/49` as an ordinary 10G server link on an S4148F-ON, which is only consistent with
49 falling in the 31-54 block - under a naive 1-48 numbering it would be a QSFP28 uplink.

## 3. Speeds, per cage

| Cage | Rates modelled | Where it comes from |
|---|---|---|
| SFP+ (10G) | 1G, 10G | spec sheet "10GbE ports support 1GbE"; OS10 "1GE is supported only on SFP+ ports" |
| 10GBASE-T | 100M, 1G, 10G | 10GBase-T RJ45 LED table: green 10G, yellow "a lower speed, autonegotiated/forced or 1G/100M" |
| QSFP28 | 100G, 50G, 40G, 25G, 10G | OS10 "100GE and 4x10G, 4x25G, and 2x50G breakouts", plus 40GE with QSFP+ transceivers |
| QSFP+ | 40G, 10G | OS10 "QSFP+ ports support 40GE and 4x10G breakouts" |

1G is explicitly *not* a QSFP28/QSFP+ rate: the same guide says "1GE is supported only on SFP+ ports; 1GE is not
supported on QSFP+ and QSFP28 ports 25-26". The LED chapter does carry a "QSFP+ port LEDs: 4x1G or 4x10G mode"
table, and that is the one place a 1G mode in a 40G cage is mentioned; it is recorded here and *not* claimed in the
specs, because the port-profile text - which is the command that actually enables ports - lists only 40GE and 4x10G
for that cage. A spec that claimed 1G there would let a lab cable something the profile text does not offer.

## 4. The capacity figure leaves the 40G pair out

| Model | Front-panel capacity | x2 duplex | Printed | Residual |
|---|---|---|---|---|
| S4112F/T | 12x10 + 3x100 = 420 Gbit/s | 840 | 840 Gbps | none |
| S4128F/T | 28x10 + 2x100 = 480 Gbit/s | 960 | 960 Gbps | none |
| S4148F/FE/T/U | 48x10 + 2x40 + 4x100 = 960 Gbit/s | 1,920 | 1,760 Gbps | **160 Gbit/s** |

1,760 is exactly 2 x (48x10G + 4x100G) = 2 x 880. The two 40G QSFP+ ports are absent from the headline number, and
the forwarding rate goes with them: 880,000 Mbps at a 64-byte frame plus 20 bytes of overhead (84 bytes, 672 bits) is
1,309 Mpps, printed as 1,320. The same arithmetic reproduces the other two rows exactly (420,000/672 = 625 Mpps and
480,000/672 = 714 Mpps, printed 720), so the 48-port row is not a typo - it is the 10G and 100G ports alone.

This is the opposite of the N2200-ON finding, where the fabric balanced to the gigabit once the stacking ports were
included. Here the vendor's number is *smaller* than the port sum. Two readings are possible - the 40G cages share
lanes with the QSFP28 pairs, or the figure is quoted for the 100G-maximum profile - and no Dell document says which.
The specs therefore declare `fabric.capacityMbps` as printed (1,760,000) and record the residual in the note rather
than adjusting the vendor's number or dropping the two ports: the ports are real, profile-3 enables them at 40GE, and
a lab that cables them carries traffic.

The quick reference guide prints 625 Mpps for the S4112 where the spec sheet prints 630; the 5 Mpps is Dell's own
rounding disagreement across two of its documents and affects no model here.

## 5. The four members left unmodelled, and why

- **S4112F-ON / S4112T-ON** are half-width, 12 access ports and 3 QSFP28 cages. No Dell document consulted numbers
  those three cages - the installation guide's I/O-side figure labels them "8. Three QSFP28 ports" by position, and
  the OS10 guide's port-profile chapter does not cover the 4112. Sequential numbering (1-12, then 13-15) is the
  obvious guess and this catalogue does not guess. They need one transcript of `show interface status` from an
  S4112F-ON to settle it.
- **S4148FE-ON** is an S4148F-ON whose 48 SFP+ ports and 4 QSFP28 ports are *unified* - "the S4148FE-ON also includes
  unified (Fibre channel and Ethernet) 10GbE SFP+ and QSFP28 ports". Its Ethernet profile is identical to the
  S4148F-ON's, so modelling it as Ethernet would add a second name for one port list while dropping the property
  that distinguishes the model.
- **S4148U-ON** is the same problem with Fibre Channel as the headline: 24 unified SFP+ and 4 unified QSFP28, and
  "in profile-1, by default SFP+ unified ports 1-24 come up in Fibre Channel mode with 2x16GFC breakouts per port
  group". A spec built on profile-2's Ethernet personality would present a port that ships in FC mode as a 10G
  Ethernet socket.

The engine does model Fibre Channel cages (`fc-sfp`, `fc-sfp28`, `fc-qsfp28`), but one port has one cage: a unified
port is two personalities behind one physical socket, and neither the spec format nor the link layer can hold both.
Modelling these two properly is a spec-format question (a second personality per port), not a datasheet question.

## 6. What else the four specs record

- **No PoE anywhere in the series** - no PSE, no budget row, no PoE LED in any of the four documents read.
- **Management** is the PSU-side "RJ-45 10/100/1000 Base-T Ethernet management port", configured as
  `interface mgmt 1/1/1`, modelled as `mgmt1/1/1` with 10/100/1000 caps.
- **Console**: an RJ-45 socket on the PSU side and a micro-USB-B socket on the I/O side; both are fitted and either
  may be used, so one console line is modelled.
- **USB type-A** on the I/O side is storage, not a network interface, and is not modelled.
- **Power draw** (180-460 W max across the eight, per the spec sheet's table) is not modelled: there is no field for
  it and the table's text layer interleaves the columns, so the per-model figures could not be read cleanly enough
  to stand behind.
