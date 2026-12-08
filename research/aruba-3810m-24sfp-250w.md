# The Aruba 3810M 24SFP+ 250W (JL430A): a build, not a chassis

**Question (three, narrow).** The catalogue carries the `3810M 16SFP+ 2-slot` (JL075A) but not the SKU
HPE calls the *3810M 24SFP+ 250W* (JL430A). Is that a different switch with 24 cages, or a JL075A with
modules already in it? If the latter: how many of the 24 are fixed, is anything left free, and which of
them take a 100M optic?

**Verdict: it is a stated build - JL075A + two JL083A 4-port modules, and nothing free.**
HPE's own accessories list for the SKU names the chassis and both modules; the ordering rule for that
SKU allows no further module. 16 fixed cages (1000/10000) + 8 module cages (100M/1G/10G) = the 24 in the
name.

## Evidence

| Source | Says |
| --- | --- |
| [Aruba 3810M Switch Series QuickSpecs, c04843019](https://support.hpe.com/hpesc/public/api/document/c04843019), Technical Specifications p.35, "Aruba 3810M 24SFP+ 250W Switch (JL430A)" | Included accessories: *"1 Aruba 3810M 16SFP+ 2-slot Switch (JL075A)"*, *"1 Aruba X371 12VDC 250W Power Supply (JL085A)"*, *"2 Aruba 3810M 4SFP+ Module (JL083A)"*, *"1 Aruba 3810 Switch Fan Tray (JL088A)"*. |
| Same document, Configuration Information p.14, "Uplink Modules" | *"JL430A Only System (std 2 // max 2) User Selection (min 0 / max 0) per Chassis"* - two modules standard, two maximum, zero more may be ordered. |
| Same document, module table p.14 | *"HPE Aruba Networking 3810M/2930M 4-port 100M/1G/10G SFP+ MACsec Module - min=0 \ max=4 SFP/SFP+ Transceivers"* (JL083A). |
| Same document, I/O row in the p.35 block | *"16 SFP+ fixed 1000/10000 SFP+ ports; ... Ports 1 - 16 support MACSec / 2 open module slots / Supports a maximum of 8 SFP+ ports or 2 40GbE ports"*. |
| [Aruba 3810M Installation and Getting Started Guide](https://gzhls.at/blob/ldb/7/5/b/d/a34da532b73dac1371b1b20e1b1db4d5ca21.pdf) (mirror of the HPE PDF), Table 10 *Switch Module/Support Matrix* | *"JL075A Aruba 3810M 16SFP+ 2-slot Switch - JL078A Yes / JL079A No / JL083A Yes"*; also *"The unsupported modules are mechanically prevented from installing into unsupported slots."* |
| [Aruba 3810/5400R Advanced Traffic Management Guide for AOS-S 16.11](https://arubanetworking.hpe.com/techdocs/AOS-Switch/16.11/Aruba%203810&5400R%20Advanced%20Traffic%20Management%20Guide%20for%20AOS-S%2016.11.pdf), "Naming FUP in standalone" | *"A1, A2, A3...AN, B1, B2...BN"*, where *"A and B represent the flexible module names"*. |

## The vendor contradicts itself, and the ordering rule breaks the tie

The p.35 block describes JL430A with **two paragraphs that cannot both be true**: the accessories list
ships two JL083A modules, and the I/O paragraph underneath still reads *"2 open module slots"*. The I/O
paragraph is the JL075A text carried over unchanged - it also says *"16 SFP+ fixed"* and *"Ports 1 - 16
support MACSec"*, which is the chassis inside the bundle, not the bundle. The rule that decides is the
ordering one on p.14: for JL430A the module selection is *std 2 // max 2*, *min 0 / max 0* per chassis.
A box that ships two modules and may take no more has **no free Flex Port slot**, so a spec that
declared two open slots would offer a module the hardware refuses to accept. That is the same class of
error as an empty array that should be non-empty: it only shows up when a lab tries to fit the module.

## Which cages take 100M

The two module groups are not the fixed group. The JL083A is named *"4-port 100M/1G/10G SFP+ MACsec
Module"*, so its four cages per slot carry `[100, 1000, 10000]`; the JL075A group is *"16 SFP+ fixed
1000/10000 SFP+ ports"*, so ports 1-16 carry `[1000, 10000]` and refuse `speed 100`. `speed 1000` and
`speed 10000` are accepted on all 24. Note that the engine has no SFP-form 100BASE-FX optic in
`engine/media.js`, so a port set to `speed 100` has no mating medium in the simulator yet - the 100M
declaration is the hardware fact, and the missing optic is an engine gap, not a reason to drop it.

## What was changed

* `devices/aruba/3810m-24sfp-250w.json` - new: 24 cages (1-16 fixed 1000/10000, A1-A4 and B1-B4 at
  100M/1G/10G), `aliases: ["JL430A"]`, no PoE, `sourceUrl` and a `notes` that carries the accessories
  list, the p.14 rule, the module table row and the naming source.
* `devices/aruba/3810m-16sfp-2-slot.json` - note only: the JL075A's two slots were described as taking
  *"JL078A/JL079A/JL081A/JL083A"*; the Install Guide's Table 10 says **JL079A 2QSFP+ is not supported**
  in that chassis, so the QuickSpecs' *"2 40GbE ports"* is two single-port JL078A modules, not one
  two-port module. Port list unchanged.
* `test/aruba-3810m-24sfp-250w.test.js` - 19 assertions: cage count and names, the 1G/10G ladder on the
  fixed group and the 100M/1G/10G ladder on the modules, no fifth cage and no third slot, no PoE, and
  the CLI accepting `speed 1000` on a fixed cage and on a module cage while refusing `speed 100` on a
  fixed cage.

## Left alone

* **JL428A / JL429A** - the same build shape on the JL074A chassis (48 PoE+ ports + one JL083A), 680 W
  and 1050 W. Their PoE budget is the open question: the QuickSpecs power table interleaves three
  column groups in the text layer, so "PoE Power (Max Possible)" reads N/A in the extracted stream for
  both rows while the row above reads 1440 W. Not modelled until that column mapping is read off the
  rendered page rather than guessed.
* **JL071A, JL072A, JL073A, JL076A** - the remaining 3810M chassis, each a one-slot fixed panel; they
  need no module census, only their own port rows.
