# The five CX 6200F "4SFP" rows: 1G SFP uplinks, and the TAA twin that was sitting on the wrong panel

**Question.** `research/aruba-cx-6200f-12g-740w-census.md` closed the last two rows named in the 6200M census
and left one group open by name: **S0M81A-S0M85A** and the **S0G1xA** TAA twins, "1G SFP uplink variants ...
a different uplink group again (four 1G SFP cages), not aliases of the four SFP+ rows". What is actually on
them, how are the ports numbered, and is any existing spec claiming one of these SKUs by mistake?

**Verdict.** All five are the same 24/48-port panels already in the catalogue with **4x 100M/1G SFP** cages
instead of **4x 1/10G SFP+**: `speedCaps [100,1000]`, `connector: "sfp"`, no 10G at all. Their TAA twins are
S0G13A-S0G17A. **S0G17A had been recorded as an alias of JL728A** (the 1/10G SFP+ 740 W row) in
`devices/aruba/cx-6200f-48g-cl4-poe-4sfp-740w.json`; HPE's own installation guide says it has "4p 1G SFP
ports", so the alias was wrong and now lives on the 1G-SFP 740 W spec.

## The rows

| SKU | Model | Access ports | Cages | PoE |
| --- | --- | --- | --- | --- |
| S0M81A | CX 6200F 24G 4SFP (TAA: S0G13A) | 24x 1G | 4x 100M/1G SFP (1/1/25-28) | - |
| S0M82A | CX 6200F 24G Class 4 PoE 4SFP 370W (TAA: S0G14A) | 24x 1G CL4 PoE, 30 W | 4x 100M/1G SFP (1/1/25-28) | 370 W |
| S0M83A | CX 6200F 48G 4SFP (TAA: S0G15A) | 48x 1G | 4x 100M/1G SFP (1/1/49-52) | - |
| S0M84A | CX 6200F 48G Class 4 PoE 4SFP 370W (TAA: S0G16A) | 48x 1G CL4 PoE, 30 W | 4x 100M/1G SFP (1/1/49-52) | 370 W |
| S0M85A | CX 6200F 48G Class 4 PoE 4SFP 740W (TAA: S0G17A) | 48x 1G CL4 PoE, 30 W | 4x 100M/1G SFP (1/1/49-52) | 740 W |

## Evidence

| Source | Says |
| --- | --- |
| [CX 6200 QuickSpecs a00059762enw](https://www.hpe.com/us/en/collaterals/collateral.a00059762enw.html), Technical Specifications, S0M81A | "24x ports 10/100/1000BASE-T Ports / **4x 100M/1G SFP ports**" |
| Same, S0M85A | "48x ports 10/100/1000BASE-T Class 4 PoE Ports, supporting up to 30W per port / **4x 100M/1G SFP ports**"; "Fixed power supply / Up to 740W of Class 4 PoE Power" |
| Same, Configuration, every S0M8xA row | "Min=0 Max = **4 SFP 1G Transceiver**" - the orderable module list, not a 10G cage |
| [CX 6200 datasheet (ds_6200series)](https://pimcontent1.ingrammicro.com/es/assets/media/brochure/2m2u0k1_ds_6200series.pdf) | The 4SFP panel table: "24x ports 10/100/1000BASE-T Ports / **4x 100M/1G SFP ports**" ... "Up to 370W of Class 4 PoE Power" |
| [6200F/M Installation and Getting Started Guide](https://arubanetworking.hpe.com/techdocs/hardware/switches/6200/IGSG/Aruba_6200_IGSG.pdf), front-panel footnotes | "S0M81A ... and ... (S0G13A) have **4p 1G SFP ports**" - one footnote per pair, S0M81A/S0G13A through S0M85A/S0G17A |
| Same, Table 5/6 ("Network Ports for 6200F switches") | The 4SFP rows print "-" in the SFP+ column: no SFP+ port on the panel |
| Same, "Applicable products" | Pairs S0M81A-S0M85A with S0G13A-S0G17A, and separately JL724B-JL728B with S0M86A-S0M90A |
| [AOS-CX 10.17 VSF Guide](https://arubanetworking.hpe.com/techdocs/AOS-CX/10.17/PDF/vsf.pdf) | Reserved auto-stacking interfaces: "6200 JL724B, JL725B, **S0M81A, S0M82A**, S0M86A, S0M87A, **S0G13A, S0G14A**, JL724A, JL725A ... **25, 26**"; the 48-port row with S0M83A-S0M85A, S0G15A-S0G17A at **49, 50** |

## Trap 1: "4SFP" and "4SFP+" are two products, and this repo's model key cannot tell them apart

HPE's name for the row is the whole distinction: `4SFP` is four 1G cages, `4SFP+` is four 1/10G cages. Written
plainly, the two model strings collide here: `modelKey()` squashes everything that is not `[a-z0-9]`, so
`CX 6200F 24G 4SFP+` and `CX 6200F 24G 4SFP` both become `cx6200f24g4sfp` and the loader refuses the second
spec ("declares ..., which ... already declares"). The 2930F pair hit this first and solved it by putting the
SKU in the model string (`2930F 48G PoE+ 4SFP 740W (JL557A)` beside `... 4SFP+ 740W (JL558A)`); these five
follow that precedent, so the model reads `CX 6200F 48G CL4 PoE 4SFP 740W (S0M85A)`.

## Trap 2: the TAA twin of a 4SFP+ panel is a 1G-SFP panel

HPE's "Applicable products" table prints JL724A-JL728A in the Non-TAA column and **S0G13A-S0G17A** in the TAA
column beside them - i.e. it presents S0G17A as the TAA twin of JL728A. Taken alone that reads as "same box,
different trade status", and that is how S0G17A ended up in the alias list of
`cx-6200f-48g-cl4-poe-4sfp-740w.json`. The installation guide's footnote under the 740 W front-panel figure
contradicts it: "**S0M85A ... and ... S0G17A have 4p 1G SFP ports**." The VSF guide backs the pairing: S0G17A
is listed with S0M83A-S0M85A (the 4SFP panels), while S0M90A, the TAA twin of JL728B, is listed with the 4SFP+
group. The TAA re-release of the Aruba-branded JL72xA rows really is a 1G-SFP box; the CX-branded JL72xB rows
kept 10G and got their own TAA twins (S0M86A-S0M90A).

## Trap 3: "100M/1G SFP" is a rate; "Max = 4 SFP 1G Transceiver" is a parts list

The cages are declared `speedCaps [100,1000]` because the datasheet and QuickSpecs both say "100M/1G SFP
ports" - 100M SFP modules exist and the row is sold as taking them. The configuration section's "Max = 4 SFP
1G Transceiver" is the list of orderable transceivers under that SKU, not a statement that the cage is 1G-only;
reading it as a rate limit would be the same mistake as reading "4SFP" as "4SFP+".

## Arithmetic

* **370 W, 24 ports:** 24 x 15.4 W (Class 3) = 369.6 W - every port can hold a Class 3 device at once, which is
  the point of the 370 W supply on a 24-port panel. The Class 4 ceiling (24 x 30 W = 720 W) is out of reach.
* **370 W, 48 ports:** 48 x 15.4 W = 739.2 W of offered load against 370 W, so half the ports at Class 3.
* **740 W, 48 ports:** 739.2 W just under the 740 W ceiling; only the Class 4 ceiling (1440 W) is out of reach.

## What changed

* `devices/aruba/cx-6200f-24g-4sfp-1g.json` (S0M81A, alias S0G13A)
* `devices/aruba/cx-6200f-24g-cl4-poe-4sfp-1g-370w.json` (S0M82A, alias S0G14A)
* `devices/aruba/cx-6200f-48g-4sfp-1g.json` (S0M83A, alias S0G15A)
* `devices/aruba/cx-6200f-48g-cl4-poe-4sfp-1g-370w.json` (S0M84A, alias S0G16A)
* `devices/aruba/cx-6200f-48g-cl4-poe-4sfp-1g-740w.json` (S0M85A, alias S0G17A)
* `devices/aruba/cx-6200f-48g-cl4-poe-4sfp-740w.json` (JL728A): S0G17A removed from `aliases`, with the reason
  recorded in `notes`.
* `test/aruba-cx-6200f-1g-sfp-family.test.js`: 96 assertions - five rows present and sourced, copper vs cage
  census on every panel, no 10G anywhere in the group, the console ladder (100M and 1G accepted, 2.5G and 10G
  refused), the three PoE budgets and their capability sets, JL728A's alias list, and a 1000BASE-SX link
  between two of the cages.

## Left open, deliberately

* **No 100BASE-FX module is offered on these cages by the engine.** `speed 100` is accepted on 1/1/25 (the
  ladder follows `speedCaps`) and `100base-fx` exists as a medium, but `CAGE_MEDIA.sfp` in `engine/media.js`
  lists only 1G-and-up optics, so a 100M link cannot actually be cabled on this row yet. That is the optics
  catalogue's gap, not a fact about this panel - no engine change was made in this stream.
* **Whether the cages take 2.5G.** Nothing on the row says 2.5G; the SFP cage's engine ladder is wider than
  HPE's line, so `speedCaps` is the authority and the console refuses 2.5G.
* **TAA twins as aliases, not specs.** Same panel, same ports, same PoE; HPE prints them in one row per panel.
