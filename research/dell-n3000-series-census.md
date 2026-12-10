# Dell PowerSwitch N3000 — five models, a PoE figure that moved, and a fabric number that will not decompose

Read 2026-12-10. The catalogue carried two Dell PowerSwitch models — the OS10 `S5248F-ON` and `Z9264F-ON`, both
ONIE boxes — and no N-series at all, though the N3000 is the 1/10GbE access switch most of the installed Dell
campus estate is made of. This note is the census behind the five specs added in the same change.

## Sources

1. Dell EMC Networking N-Series User's Configuration Guide, v6.6.x — <https://dl.dell.com/manuals/common/Networking_NxxUG_en-us.pdf>
2. Dell Networking Campus Networking Quick Reference Guide — <https://i.dell.com/sites/doccontent/shared-content/data-sheets/en/Documents/Dell-Networking-Campus-Quick-Reference-Guide.pdf>
3. Dell Networking N3000 series spec sheet, November 2013, version 1.0 — reseller mirror
   <http://www.sws.cz/prod_img/dell/networking/dell-networking-n3000-series-spec-sheet.pdf>. Dell no longer
   serves this sheet at a stable URL (the `i.dell.com` path that once held it now returns the N3000E sheet, and
   the `dl.dell.com` guesses 404); the mirror is a copy of Dell's own PDF and every figure taken from it is
   cross-checked against sources 1 and 2.

Page numbers are the guide's printed pages (source 1) and the sheet's own pages (source 3).

## 1. The five

| Model | Ports | PoE | Fabric (stated) | Shipped PSU |
|---|---|---|---|---|
| N3024 | 24x 1G RJ45 + 2x SFP+ 10G + 2x 1G SFP combo | none | 212 Gbps | 200 W |
| N3024F | 24x 1G SFP (100FX/1000X) + 2x SFP+ 10G + 2x 1G RJ45 combo | none | 212 Gbps | 200 W |
| N3024P | 24x 1G RJ45, all PoE+ | 550 W | 212 Gbps | 715 W |
| N3048 | 48x 1G RJ45 + 2x SFP+ 10G + 2x 1G SFP combo | none | 260 Gbps | 200 W |
| N3048P | 48x 1G RJ45, all PoE+ | 950 W | 260 Gbps | 1100 W |

Every model also carries one hot-swap expansion bay (empty as shipped, taking a 2-port 10GBASE-T or SFP+
module), two rear stacking ports, an out-of-band 1G management port, an RJ45 RS232 console port and a Type-A USB
socket. Only the network ports are modelled: the bay is empty, the stacking ports are a dedicated interconnect,
and the USB socket is storage.

## 2. The fabric number is not a port count

Dell prints 212 Gbps for the three 24-port models and 260 Gbps for the two 48-port ones (source 3, "Switch
fabric capacity" — "212Gbps (N3024, N3024F and N3024P)", "260Gbps (N3048 and N3048P)"; source 2 prints the same
five numbers in model order, with forwarding rates 158 / 193 / 158 / 158 / 193 Mpps). Neither figure survives
arithmetic against the ports:

- N3024: 24x1G + 2x10G + 2x1G = 46 Gbit/s offered, 92 Gbit/s duplex. The sheet says 212.
- N3048: 48x1G + 2x10G + 2x1G = 70 Gbit/s offered, 140 Gbit/s duplex. The sheet says 260.

So this is a chip-level switching-capacity figure, not a cage count. That matters because on the NETGEAR M4300
the same column *did* decompose — 480 Gbps across 24 ports is exactly 2 x 24 x 10G — and that arithmetic is what
settled which cages were shared. Here there is no such check to run, so nothing about hidden or shared ports can
be inferred from the fabric. The specs record the number and say so.

## 3. PoE: two Dell documents, three disagreements

The guide and the 2013 sheet describe the same PoE ports and do not agree:

| Field | User guide (v6.6) | Spec sheet (2013) |
|---|---|---|
| Per-port ceiling | "Each port is capable of delivering up to 34.2W" (p.78); "PoE (15.4W) and PoE+ (34.2W)" (p.148) | "PoE+ (up to 30.8W)" |
| 60 W mode | "The Dell EMC Networking N3024P/N3048P switches implement 4-pair PoE 60W on the first 12 1G ports" (p.79) | not mentioned |
| Budget, one supply | 715 W -> 550 W; 1100 W -> 950 W (table, p.159) | not stated |
| Budget, two supplies | 1900 W on two 1100 W (table, p.159) **vs** "up to 48 PoE devices at full PoE+ power (1800W)" (p.152) | not stated |

What the specs do with that:

- **Per-port wattage follows the guide** (34.2 W everywhere, 60 W on ports 1-12). It is the later document and
  the only one that describes the 60 W mode at all; the 30.8 W figure is quoted in the spec's notes rather than
  quietly dropped.
- **802.3bt is not claimed.** The guide calls the mode "PoE 60W", for "Class 5 powered devices", and names no
  standard. Four-pair 60 W is what 802.3bt Type 3 does, but "what it does" is not "what this box negotiates", and
  no capture shows a bt class handshake.
- **The shipped budget is what is modelled** (550 W / 950 W), because it is the number both documents agree on
  and the one a lab gets out of the box. The two-supply conflict is recorded, not resolved: 1900 against 1800 W
  is a 100 W hole and nothing in either document closes it.
- Overcommit is real and stated: 24 x 34.2 = 821 W against 550 W, and 48 x 34.2 = 1642 W against 950 W.

## 4. What is not claimed

- **Combo pairing.** The sheet counts "2x GbE combo media ports" apart from the 24 or 48 access ports, while the
  guide says a combo port "automatically selects the active media and always choose fiber media if both copper
  and fiber are active" (p.148). Which front-panel position a combo port shadows is printed nowhere, and, unlike
  the M4300, the fabric gives no arithmetic to recover it. The specs model the combo pair as its own two
  positions and claim no `comboWith`, so a lab can cable a combo port and every access port at once. That is the
  gap, not a reading.
- **Port indices.** The guide's CLI examples print the *form* — `Gi1/0/1` for 1G, `Te1/0/1` for 10G — but never
  which index carries the SFP+ pair or the combo pair. `Te1/0/1-2` and `Gi1/0/25-26` (or `.../49-50` on the
  48-port boxes) are this catalogue's numbering, and the specs say so in their notes.
- **The expansion bay's two ports**, the two 21 Gbps stacking ports and the USB socket: modelled as absent, since
  the bay ships empty and the other two are not service ports.

## 5. One figure that is wrong in the guide

The N3024F front-panel figure caption (p.146) reads "Dell EMC Networking N3024F with 24 10/100/1000BASE-T
Ports". The body text two pages later and the SKU line both say those 24 positions are SFP cages, and the model's
whole point is being the fibre-first member of the family. The body text is what is modelled; the caption is a
copy-paste from the copper figure.
