# The four CX 6200F "4SFP+" rows had no SKU anyone could type

**Question.** Every row in the 6200F family carries its ordering codes except four: the mid-family
`4SFP+` panels (JL724A, JL725A, JL726A, JL727A). Their 1G-SFP siblings quote "JL724A/JL724B" and
"JL725A/JL725B" in their own descriptions, the 740 W row lists JL728A/JL728B/S0M90A, but the four
specs themselves have no `aliases` at all. What does HPE actually call them, and does the missing
alias cost anything?

**Verdict: it cost a wrong answer.** A search for `JL725A`/`JL725B` matched the *1G-SFP* row's
description ("The 1G-SFP uplink variant of the JL725A/JL725B panel") at rank 5 and returned that
panel first - the one box in the family whose uplinks are 100M/1G, exactly what the operator
holding a 4SFP+ switch is not looking for. `S0M86A`-`S0M89A` matched **nothing at all**. All three
names per row are now declared: `JL724A`/`JL724B`/`S0M86A`, and so on down to `JL727A`/`JL727B`/
`S0M89A`.

## The five names per panel

| Panel | Aruba-branded original | HPE-branded re-release | TAA twin |
| --- | --- | --- | --- |
| 24G 4SFP+ | JL724A | JL724B | S0M86A |
| 24G CL4 PoE 4SFP+ 370W | JL725A | JL725B | S0M87A |
| 48G 4SFP+ | JL726A | JL726B | S0M88A |
| 48G CL4 PoE 4SFP+ 370W | JL727A | JL727B | S0M89A |
| 48G CL4 PoE 4SFP+ 740W | JL728A | JL728B | S0M90A |

## Evidence

| Source | Says |
| --- | --- |
| [CX 6200F "Start Here" guide, 6200F-EN.pdf](https://arubanetworking.hpe.com/techdocs/hardware/switches/6200fm/SHG/6200F/6200F-EN.pdf) (Edition 4, February 2025), Applicable products | "CX 6200F 24G 4SFP+ Switch (JL724B)" beside "CX 6200F 24G 4SFP+ TAA compliant Switch (S0M86A)"; same row-per-panel shape for JL725B/S0M87A, JL726B/S0M88A, JL727B/S0M89A, JL728B/S0M90A |
| Same, regulatory table | "S0M86A - HPE Aruba Networking CX 6200F 24G 4SFP+ TAA-compliant Switch", "S0M88A - ... 48G 4SFP+ TAA-compliant Switch"; JL724B/JL726B sit under the same regulatory numbers as their A revisions (RSVLC-2205, RSVLC-2206) |
| Same, electrical table | JL724B and JL726B 120 W; JL725B and JL727B 500 W (370 W of PoE); JL728B 950 W - the B revisions are the same power trains as the A revisions, i.e. the same panels |
| [CX 6200 QuickSpecs a00059762enw](https://www.hpe.com/us/en/collaterals/collateral.a00059762enw.html), Technical Specifications | The JL724A-JL727A rows the ports are taken from ("4x 1/10G SFP ports") |
| [HPE Store JL725B](https://buy.hpe.com/us/en/networking/switches/fixed-port-l3-managed-ethernet-switches/hpe-aruba-networking-cx-6200f-24g-class%E2%80%914-poe-4sfp-370w-switch/p/jl725b) | "SKU # JL725B ... 24x 10/100/1000BASE-T Class 4 PoE ports ... 4x 1/10G SFP+ uplinks ... 370W" - the B revision is sold as the same switch |

## Trap 1: the "Applicable products" TAA column is list order, not a wiring statement

The same page prints, in its two-column table, "Aruba 6200F 24G 4SFP+ Switch (JL724A)" | "HPE
Aruba Networking CX 6200F 24G 4SFP TAA compliant Switch (S0G13A)" - i.e. it presents the 1G-SFP
TAA part as the twin of a 4SFP+ panel, which is the pairing that put S0G17A on JL728A before
`research/aruba-cx-6200f-1g-sfp-family.md` moved it. The columns are laid out by position in a
list, not by electrical equivalence, and the same document contradicts the pairing twice:

* its own regulatory table calls S0G13A "CX 6200F 24G 4SFP TAA-compliant Switch" and S0M86A
  "CX 6200F 24G 4SFP+ TAA-compliant Switch" - the plus is in exactly one of them;
* its electrical table puts S0G13A nowhere near JL724A, and the Installation Guide footnote gives
  the S0G13A pair "4p 1G SFP ports".

So the S0G1xA group stays where the previous pass put it (on the 4SFP spec) and the S0M8xA group,
whose regulatory description carries the plus, is the 4SFP+ TAA twin. The new test pins both
directions: S0M86A-S0M89A must land on a 4SFP+ spec, S0G13A-S0G17A must not.

## Trap 2: an unsearchable SKU does not fail silently, it answers with the wrong box

`web/app.js` ranks a declared alias with a model prefix (rank 1) and a prose mention at rank 5.
With no alias, "JL725B" still found something - the 1G-SFP 370 W row, whose description names
"the JL725A/JL725B panel" - so the search box returned a plausible-looking 6200F that cannot take
the module in the operator's hand. `S0M88A` returned nothing. The failing-before/passing-after
count for the new test is 46 / 0.

## What changed

* `devices/aruba/cx-6200f-24g-4sfp.json` - aliases JL724A, JL724B, S0M86A
* `devices/aruba/cx-6200f-24g-cl4-poe-4sfp.json` - aliases JL725A, JL725B, S0M87A
* `devices/aruba/cx-6200f-48g-4sfp.json` - aliases JL726A, JL726B, S0M88A
* `devices/aruba/cx-6200f-48g-cl4-poe-4sfp.json` - aliases JL727A, JL727B, S0M89A
* All four gain a `sources` array (QuickSpecs + Start Here guide) and a notes paragraph naming the
  source of each SKU and the S0G1xA trap above.
* The four `notes` fields carried a copy-pasted JavaScript expression where the CLI output should
  have been: `"% " + s.interfaces[1].name + " does not support 1G - it supports 10G"`. It now
  quotes the line the box actually prints on that port (1/1/26 on the 24-port rows, 1/1/50 on the
  48-port rows).
* `test/aruba-cx-6200f-4sfp-plus-skus.test.js` - 242 assertions: the three names per row, the
  guide as a recorded source, the TAA twin on the right panel (both directions), the panels
  themselves unchanged (copper 1..N, four SFP+ cages at [1000,10000], PoE 370 W or none), and the
  search box in a stub DOM returning the owning row first for all twelve SKUs.

## Left open, deliberately

* **The 100BASE-FX optics gap** from the 1G-SFP pass is untouched: `CAGE_MEDIA.sfp` still offers no
  SFP-form 100BASE-FX module, so a cage declaring `speedCaps [100,1000]` cannot be cabled at 100M.
  That is an optics-catalogue change, not a device fact.
* **Labels keep the older "Aruba CX ..." wording.** HPE now sells these as "HPE Aruba Networking
  CX 6200F ..."; the label is display text and the aliases are what the search uses, so renaming
  the family is a separate, cosmetic change.
* **The 6200M rows' R8VxxA TAA twins** were already aliased; nothing about them moved.
