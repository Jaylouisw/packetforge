# Dell PowerSwitch N2000 - four models, no combo cages, and a fabric number that finally balances

Read 2026-12-10. The catalogue gained the N3000 line in the same week (`research/dell-n3000-series-census.md`);
the N2000 is the Layer 2+ access tier beneath it, and it is the first N-series box whose printed switching
capacity decomposes against its own ports. This note is the census behind the four specs added in the same
change.

## Sources

1. Dell EMC Networking N-Series User's Configuration Guide (N1100-ON, N1500, N2000, N2100-ON, N3000,
   N3100-ON, N4000), June 2017 Rev. A04 - <https://dl.dell.com/manuals/common/Networking_NxxUG_en-us.pdf>
2. Dell Networking Campus Networking Quick Reference Guide -
   <https://i.dell.com/sites/doccontent/shared-content/data-sheets/en/Documents/Dell-Networking-Campus-Quick-Reference-Guide.pdf>
3. Dell Networking N2000 series spec sheet, January 2014, version 1.0.1 -
   <https://i.dell.com/sites/doccontent/shared-content/data-sheets/en/Documents/ESG-Dell-Networking-N2000-Series-Spec-Sheet-English-1.pdf>

Page numbers are the guide's printed pages (source 1).

## 1. The four

| Model | Ports | PoE | Fabric (stated) | Shipped PSU |
|---|---|---|---|---|
| N2024 | 24x 1G RJ45 + 2x SFP+ 10G | none | 172 Gbps | 100 W internal |
| N2024P | 24x 1G RJ45, all PoE+ | 850 W | 172 Gbps | 1000 W internal |
| N2048 | 48x 1G RJ45 + 2x SFP+ 10G | none | 220 Gbps | 100 W internal |
| N2048P | 48x 1G RJ45, all PoE+ | 850 W | 220 Gbps | 1000 W internal |

Two differences from the N3000 matter more than the port counts:

- **No combo cages.** The sheet counts "2x SFP+ ports" and nothing else, and the guide's SFP+ paragraph
  (p.129) describes two dedicated cages. So the four N2000 specs claim every front position, with no
  `comboWith` gap to record - the one place the N3000 had to leave a question open.
- **No out-of-band management port.** The front panel adds "RJ-45 Console port" and "USB port for storage"
  only (p.127), unlike the N3000 which has a dedicated `mgmt` socket. Nothing is modelled there; the absence
  is stated in the notes so a later reader does not add one.

Also unmodelled, as on the N3000: the two rear mini-SAS stacking ports (21 Gbps each, 84 Gbps full duplex),
the USB socket, and on the non-PoE models the optional RPS720 external supply (720 W rated, "provides 180
watts of power and gives full redundancy", p.131).

## 2. The fabric number does decompose here - and that is the finding

The N3000 sheet prints 212/260 Gbps against 46/70 Gbit/s of ports and the number cannot be taken apart.
The N2000 pair can:

| Model | Ports offered | Duplex | + 84 Gbps stacking | Stated |
|---|---|---|---|---|
| N2024 / N2024P | 24x1G + 2x10G = 44 Gbit/s | 88 | 172 | 172 |
| N2048 / N2048P | 48x1G + 2x10G = 68 Gbit/s | 136 | 220 | 220 |

The 84 Gbps is the sheet's own stacking figure: "2 rear stacking ports (21Gbps) supporting up to 84Gbps
(full-duplex)". The identity holds to the gigabit on all four models, which is why the specs record the
number and say the residual is the stacking fabric - arithmetic, not a Dell sentence. It also means there is
no unexplained capacity in which a shared or hidden front port could hide, so the SFP+ cages are modelled as
two positions with no caveat. It does **not** retroactively explain the N3000 residual (120 Gbps), which the
N3000 note leaves open.

## 3. PoE: one number agrees, one does not

| Field | User guide | Spec sheet |
|---|---|---|
| Per-port ceiling | "Each port is capable of delivering up to 34.2W" (p.78) | "PoE+ (up to 30.8w)" |
| One supply | 1000 W -> "Power budget is 850W" (Table 3-18, p.136); p.131 prose also says 850 W | not stated |
| Two supplies | 2000 W -> "Power budget is 1700W" (Table 3-18) **vs** "full power coverage for all 48 PoE devices (1800W)" (p.131) | not stated |
| 60 W mode | "the N1108P-ON, N1124P-ON, 1148P-ON, N1524P, N1548P, N2024P, and N2048P switches do not support PoE 60W" (p.79) | not mentioned |

What the specs do:

- **850 W modelled** - the one-supply figure that both guide passages state. The two-supply conflict
  (1700 vs 1800 W) is recorded, not resolved; it is the same 100 W hole the N3000 chapter records
  (1900 vs 1800 W), which suggests a house number in one of the two sections rather than a typo.
- **34.2 W a port**, the guide's ceiling; the sheet's 30.8 W is quoted in the same note.
- **No 60 W claim, no `802.3bt`.** The guide names these four models as the ones *without* 60 W, so unlike
  the N3024P/N3048P not one port here exceeds 34.2 W.
- Overcommit is real: 48 x 34.2 = 1642 W against 850 W, which is exactly what the MPS1000 exists for.

## 4. Not claimed

- **Layer 3 depth.** The sheet says "Layer 2+ IPv4 and IPv6 functionality including static routing and
  Routing Information Protocol support" - static routes and RIP, no OSPF. The specs are `category: switch`
  with `l3-forward`, which is what that token gates; they are not `l3-switch` beside the N3000.
- **Forwarding rates** (128/164 Mpps) come from source 2 and are quoted in the fabric note only.
- **PoE class behaviour** beyond 802.3af/802.3at: the guide names legacy capacitive detection, which is a
  detection mode, not a standard to claim.
