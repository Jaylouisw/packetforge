# Dell PowerSwitch N2200-ON - four multigigabit models, a fabric that balances, and a PoE budget with two answers

Read 2026-12-10. Follows `research/dell-n2000-series-census.md` and `research/dell-n3000-series-census.md`; the
N2200-ON is the access tier Dell sold above the N2000, with 2.5GBASE-T copper and 25G SFP28 uplinks. This note is
the census behind the four specs added in the same change.

## Sources

1. Dell EMC PowerSwitch N2200-ON Series Warnings and Specifications (revision A02, 2021-02) -
   <https://dl.dell.com/topicspdf/networking-n2200-series_specifications_en-us.pdf>, HTML mirror at
   <https://www.dell.com/support/manuals/en-us/networking-n2200-series/n2200_on_warnings_pub>
2. Dell EMC PowerSwitch N2200-ON Series Installation Guide (April 2021, Rev. A04) -
   <https://dl.dell.com/topicspdf/networking-n2200-on_install-guide2_en-us.pdf>
3. Dell EMC PowerSwitch N2200-ON Series Spec Sheet (January 2021, v2.2) -
   <https://i.dell.com/sites/csdocuments/Shared-Content_data-Sheets_Documents/en/us/dell-networking-n2200-powerswitch-specsheet.pdf>
4. Dell EMC Networking N-Series N2200 Switches Getting Started Guide, OS6 6.6.1 (2019-11, Rev. A00) -
   <https://dl.dell.com/manuals/all-products/esuprt_networking_int/esuprt_networking_switches_series/networking-n2200-on_setup-guide5_en-us.pdf>
5. Dell EMC Networking N-Series User's Configuration Guide (covers N2224X-ON, N2224PX-ON, N2248X-ON, N2248PX-ON) -
   <https://dl.dell.com/manuals/common/Networking_NxxUG_en-us.pdf>
6. Dell KB "PowerSwitch: N2200X: Port Speed Options in the SFP28 Ports" -
   <https://www.dell.com/support/kbdoc/en-us/000123662/>
7. Dell KB "How to Set Up Management Access for N Series Switches running OS6" -
   <https://www.dell.com/support/kbdoc/en-us/000120183/dell-networking-how-to-set-up-management-access-for-n-series-switches-running-os6>

## 1. The four

| Model | Copper | PoE on copper | Uplinks | Stacking | Fabric | Forwarding | Shipped PSU |
|---|---|---|---|---|---|---|---|
| N2224X-ON | 24x 2.5G | none | 4x 25G SFP28 | 2x 40G QSFP+ | 480 Gbps | 667 Mpps | 550 W |
| N2224PX-ON | 24x 2.5G | 12x 30 W + 12x 60 W | 4x 25G SFP28 | 2x 40G QSFP+ | 480 Gbps | 667 Mpps | 1050 W |
| N2248X-ON | 48x 2.5G | none | 4x 25G SFP28 | 2x 40G QSFP+ | 600 Gbps | 833 Mpps | 550 W |
| N2248PX-ON | 48x 2.5G | 24x 30 W + 24x 60 W | 4x 25G SFP28 | 2x 40G QSFP+ | 600 Gbps | 833 Mpps | 1600 W |

The split of the PoE ports is not a layout guess: installation guide Table 1 numbers it - "1-12 ports 802.3at
(30W) PoE, 13-24 ports 802.3bt Type-3 (60W) PoE" for the N2224PX-ON and "1-24" / "25-48" for the N2248PX-ON - and
the front-panel key repeats it as "First 12 ports ... Second 12 ports". So each port carries its own `poeOut`
rather than the chassis being given one averaged figure.

## 2. The fabric balances, exactly as on the N2000

| Model | Front ports offered | Duplex | + 2x40G stacking duplex | Stated |
|---|---|---|---|---|
| N2224X-ON / N2224PX-ON | 24x2.5G + 4x25G = 160 Gbit/s | 320 | 160 | 480 |
| N2248X-ON / N2248PX-ON | 48x2.5G + 4x25G = 220 Gbit/s | 440 | 160 | 600 |

No residual. The N3000's 212/260 Gbps could not be taken apart and the N2000's 172/220 could; the N2200-ON belongs
with the second group, and the 160 Gbps of stacking is the spec sheet's own headline ("an 160Gbps (full duplex)
high availability stacking architecture").

Forwarding rate is a different animal: 667 and 833 Mpps are far above what the ports can offer at 64-byte frames
under 240 and 330 Mpps respectively, so they are recorded as printed and used to infer nothing.

## 3. PoE: the budget has a shipped figure and a shelf figure

| Field | Warnings and Specifications (1) | Installation Guide (2) | Getting Started Table 1-1 (4) | Spec Sheet (3) |
|---|---|---|---|---|
| Total PoE budget, N2224PX-ON | 1080 W | "up to 1080 W (1050 AC)" | 712 W one PSU / 1567 W two | not stated |
| Total PoE budget, N2248PX-ON | 2160 W | "up to 2160 W (1600 AC)" | 624 W one PSU / 1479 W two | not stated |
| Per-port ceiling | 60 W (bt Type-3) | 60 W (bt Type-3) | - | "up to 60W PoE" |

Dell's own note beside the 1080/2160 rows says a full-load budget needs external supplies, so those two numbers are
the shelf configuration; 712 W and 624 W are what the box does on one internal PSU. 1080 W cannot come out of a
1050 W supply, which is the clearest statement that the row is not describing the shipped build. The specs model
1080 W and 2160 W (the field Dell prints under the name "Total PoE budget") and record 712/1567 and 624/1479 in the
same note - the N2000 and N3000 chapters' habit of logging the disagreeing number rather than silently picking.

One oddity worth keeping: 624 W is *less* than 712 W although the N2248PX-ON has twice the PoE ports. That follows
from the table's power-turn-on limitation wording ("can power 19x30W or 9x60W") rather than from the port count, and
several 60 W loads do not fit either way; the model does not try to reconcile it.

## 4. Naming, and what is left unmodelled

- **Copper ports are `Gi1/0/N`.** The User's Configuration Guide prints the access ports of these exact models as
  `Gi1/0/1` in its CLI examples, and the "2.5G Base-T" LED table gives the four link modes modelled in `speedCaps`
  (2.5G, plus "a lower speed ... 10/100/1000MBase-T").
- **SFP28 cages are `Tw1/0/1-4`.** Source 6 prints the port table as `Tw 1/0/1` ... `Tw 1/0/4` at 25G and configures
  them with `interface twentyfivegigabitethernet 1/0/1-4`. The same KB is the only document that mentions 1G in these
  cages, and only "starting from version 6.6.3.8"; the guide's 6.6.1 offers 10G and 25G.
- **Out-of-band Ethernet is modelled as `out-of-band`**, the OS6 interface name source 7 configures
  (`interface out-of-band`, N2200 named among the models that have one). It is 1G/100/10 per the "1000MBase-T and
  10/100MBase-T System management Ethernet port LEDs" table.
- **The two rear 40G QSFP+ ports are not modelled.** Every document calls them stacking ports and none says whether
  OS6 will run one as an ordinary 40G data port; the fabric note still counts their 160 Gbps because the vendor's
  fabric figure does.
- **Not modelled either:** the Type-A USB 3.0 storage socket, the RJ45-versus-micro-USB choice of console (modelled
  as one console port), the second PSU bay, and the optional EPS / MPS-1S / MPS-3S shelf, whose wattage belongs to
  the shelf and not to the switch.
- **Airflow variants** (`IO/PS` and `PS/IO`) are separate SKUs of the same switch and are not separate catalogue
  entries; the specification is identical.
