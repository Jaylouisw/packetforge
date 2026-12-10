# The five HPE Aruba Networking CX 6200M switches: panel census and PoE maxima

**Question.** The catalogue holds the four fixed 6200F rows (JL724A-JL727A) but none of the modular
6200M rows that the same QuickSpecs prints beside them. Which 6200M SKUs does HPE sell, what is on each
panel, and what PoE does each publish?

**Verdict.** Five models, all 1U, all AOS-CX, all with four SFP+ cages and two hot-swappable supply
slots (one required, none shipped): two 24-port 1G, two 48-port 1G, and one 36x 1G + 12x Smart Rate
model that is the only 60 W box in the row. Recorded as `devices/aruba/cx-6200m-*.json`.

## The rows

| SKU | Model | Access ports | SFP+ | PoE | Published budget |
| --- | --- | --- | --- | --- | --- |
| R8Q67A | 6200M 24G 4SFP+ | 24x 10/100/1000BASE-T | 4x 1G/10G | none (JL085A supply) | - |
| R8Q68A | 6200M 24G Class 4 PoE 4SFP+ | 24x 1G CL4 PoE, 30 W each | 4x 1G/10G | 802.3af/at | 740 W |
| R8Q69A | 6200M 48G 4SFP+ | 48x 10/100/1000BASE-T | 4x 1G/10G | none (JL085A supply) | - |
| R8Q70A | 6200M 48G Class 4 PoE 4SFP+ | 48x 1G CL4 PoE, 30 W each | 4x 1G/10G | 802.3af/at | 1440 W |
| R8Q71A | 6200M 36G 12SR5 Class 6 PoE 4SFP+ | 36x 1G CL6 PoE + 12x 100M/1G/2.5G/5G SR5 CL6 PoE, 60 W each | 4x 1G/10G | 802.3af/at/bt Class 6 | 1440 W |

Each has a TAA twin with a different order code (R8V08A-R8V12A, "HPE Aruba Networking CX 6200M ...
TAA Switch"); same hardware, so not modelled twice.

## Evidence

| Source | Says |
| --- | --- |
| [CX 6200 QuickSpecs a00059762enw](https://www.hpe.com/us/en/collaterals/collateral.a00059762enw.html), Configuration | "HPE Aruba Networking CX 6200M 24G 4SFP+ Switch R8Q67A", "24G Class4 PoE 4SFP+ R8Q68A", "48G 4SFP+ R8Q69A", "48G Class4 PoE 4SFP+ R8Q70A", "36G 12SR5 Class6 PoE 4SFP+ R8Q71A" - and the overview's "Five 1U 6200M models that support 24, and 48 access ports ... with four built-in 1GbE/10GbE uplink SFP+ ports" |
| Same, Technical Specifications | R8Q67A/R8Q69A: "24x/48x ports 10/100/1000BASE-T Ports / 4x 1G/10G SFP ports (2x LRM; 2x LRM/MACSec 256)"; supplies "Supports JL085A PSU". R8Q68A: "24x ports 10/100/1000BASE-T Class 4 PoE Ports, supporting up to 30W per port", "Supported PSUs JL086A JL087A / Max PoE Power: 740W". R8Q70A: 48x CL4 PoE, "Max PoE Power: 1440W". R8Q71A: "Supported PSUs JL086A JL087A / Max PoE Power: 1440 W" |
| Same, MACsec notes | "All 6200M models support MACSec 256 encryption on 2x uplink ports. All 6200M models (except R8Q71A) support MACSec 256 encryption on downlink ports. For R8Q71A ... MACsec 256 encryption for downlink ports are available only on ports 37-48 (SR5 ports)" |
| [CX 6200F/M Installation and Getting Started Guide](https://arubanetworking.hpe.com/techdocs/hardware/switches/6200/IGSG/Aruba_6200_IGSG.pdf), "Table 4: Network Ports for 6200M switches" | R8Q71A: 36 (CL6 PoE) in 10/100/1000, 12 (CL6 PoE) in Smart Rate 100M/1G/2.5G/5G, 4 SFP+; R8Q70A: 48 (CL4 PoE), 4 SFP+; R8Q68A: 24 (CL4 PoE), 4 SFP+; R8Q69A: 48, 4 SFP+; R8Q67A: 24, 4 SFP+ |
| [6200M Start Here](https://arubanetworking.hpe.com/techdocs/hardware/switches/6200fm/SHG/6200M-EN.pdf) | "The HPE Aruba NetworkingCX 6200M switches port side transceiver slots support SFP and SFP+ transceivers"; the 6200M models are listed with their TAA twins |
| [HPE Store R8Q70A](https://buy.hpe.com/us/en/networking/switches/fixed-port-l3-managed-ethernet-switches/hpe-networking-cx6200m-48g-class4-poe-4sfp-switch/p/r8q70a) | "4x 1G/10G SFP+ Uplinks (MACSec 256 support)"; "Supports Class 4 PoE (Up to 1440W max. budget depending on PSU)"; "With supported power supplies, it delivers up to 1440W of PoE across 48 ports, with up to 30W per port" |
| [HPE Store R8Q71A](https://buy.hpe.com/us/en/networking/switches/fixed-port-l3-managed-ethernet-switches/hpe-networking-cx6200m-36g-12sr5-class6-poe-4sfp-switch/p/r8q71a) | "Max PoE Power: 1440W"; "includes 12 Smart Rate ports that negotiate 1G, 2.5G, or 5G over existing Cat 5e or better cabling"; "supports IEEE 802.3bt Class 6 PoE across all 48 access ports, delivering up to 60W per port" |
| [AOS-CX port map, 6200M table](https://arubanetworking.hpe.com/techdocs/new-central/content/cfg/profiles/intf-prof-mod-port-map.htm) | Port-type strings per SKU: "24G 4SFP" (R8Q67A/R8V08A), "24G PoE 4SFP" (R8Q68A/R8V09A), "48G 4SFP" (R8Q69A/R8V10A), "48G PoE 4SFP" (R8Q70A, R8Q71A and their TAA twins) |
| [AOS-CX 10.17 VSF Guide](https://arubanetworking.hpe.com/techdocs/AOS-CX/10.17/PDF/vsf.pdf) | "member/slot/port ... the logical interface 1/1/4 in software is associated with physical port 4"; slot is always 1 on these switches |

## The two traps in the rows

**1. "36G 12SR5" is not 48x 1G.** The model name counts two panels: 36 copper ports at 10/100/1000 and
twelve Smart Rate ports at 100M/1G/2.5G/5G. Table 4 prints them in separate columns, and HPE's MACsec
note pins the numbering - "only on ports 37-48 (SR5 ports)" - so the SR5 block follows the 1G block on
the panel and the four SFP+ cages are 1/1/49-1/1/52. There is no 10G copper anywhere on this model; the
10G Smart Rate column of Table 4 is empty for it, and the store page says "1G, 2.5G, or 5G". Modelling
48 identical 1G ports off the model name would have put eight 5G-capable positions at 1G and lost the
multi-gig ability the SKU exists for.

**2. The PoE maxima are two-supply figures.** Every 6200M ships with no power supply - "1 minimum power
supply required (ordered separately)" - and the chassis has two hot-swappable slots. The PoE-capable
supplies are the JL086A (680 W) and JL087A (1050 W); the non-PoE models take the JL085A. The "Max PoE
Power" HPE prints (740 W on the 24-port PoE, 1440 W on both 48-port PoE rows) is the ceiling with the
supply slots populated, which the store page admits in words: "Up to 1440W max. budget depending on
PSU". What one supply delivers per model is not published in any of the documents read. The published
maxima are recorded, and the notes say what they assume.

That produces one arithmetic mismatch worth keeping visible rather than smoothing: R8Q71A funds 48 x
60 W = 2880 W of port demand from a 1440 W budget, so half of its per-port ceiling is unreachable with
all ports loaded. A lab cabling 48 x 60 W loads must be refused past 1440 W - that is the box's
behaviour, not a catalogue slip.

For the Class 4 rows the two ceilings nearly coincide: 24 x 30 W = 720 W against a 740 W budget, and
48 x 30 W = 1440 W against 1440 W.

## Numbering

AOS-CX numbers ports member/slot/port with slot always 1, and the port number is the physical port
(VSF Guide). The four SFP+ cages therefore continue after the access ports: 1/1/25-1/1/28 on the
24-port panels, 1/1/49-1/1/52 on the 48-port panels - the same convention the four 6200F specs in this
catalogue already use. On R8Q71A the split is 1/1/1-1/1/36 (1G), 1/1/37-1/1/48 (SR5), 1/1/49-1/1/52
(SFP+).

## The four cages are one group

"4x 1G/10G SFP ports (2x LRM; 2x LRM/MACSec 256)" names a support distinction, not two port types: the
first pair runs LRM optics only, the second also does MACsec 256. All four take a 1G SFP or a 10G
SFP+/DAC, and the start-here guide says the slots "support SFP and SFP+ transceivers". They are modelled
identically at [1000, 10000].

## Left open, deliberately

* **6200F 12G Class4 PoE 2G/2SFP+ 139W (R8Q72A)** and **6200F 48G Class4 PoE 4SFP+ 740W (JL728A)** are
  in the same QuickSpecs and are still absent from `devices/aruba/`. The 12-port is the one fixed 6200
  with a mixed uplink group (2x 1G SFP plus 2x 10G SFP+) and needs its own census against Table 3 rather
  than this one.
* The single-supply PoE figure per 6200M model. HPE publishes only "Max PoE Power"; a figure for one
  JL086A or one JL087A would unblock modelling a half-populated chassis.
* Whether the two LRM-only cages are restricted by optic or by licence. The port count does not change;
  only the supported-optics list would.
