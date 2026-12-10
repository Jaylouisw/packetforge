# The two halves of a combo port: one interface on the box, two names in this console

**Question (one, narrow).** On a Catalyst 1000-8P-2G-L (and the other small Catalysts that sell a
"combo" uplink), what does IOS call the SFP/RJ-45 combo uplink: **one interface name** or two - and
what does PacketForge print in `show ip interface brief`, `show vlan brief` and `show running-config`?

**Verdict: the box has one interface with two front ends; this console has two interfaces with two
names, and prints the second one.** IOS treats the combo position as *a single interface with dual
front ends* and gives the operator exactly one knob for the pair, `media-type {auto-select | rj45 |
sfp}`. PacketForge stores the pair as two interfaces that name each other
(`docs/CONNECTORS.md` §4.5) and prints both, so a C1000-8P-2G-L answers `show ip interface brief` with
`GigabitEthernet1/0/9` **and** `Gi1/0/9-sfp` - a name no Cisco box prints, in a spelling that does not
even match the row above it. **No engine code was changed this run**: the printed name is the visible
edge of the storage decision, and the ways to fix it are a model choice with different costs (below),
not a wording correction. The note records the vendor sentence, the measured defect, the census of
what carries it, and what the choice needs before code moves. **Both open observables that the first
version of this note asked for arrived on 2026-12-07** - a live `C1000-8P-E-2G-L` `show ip interface
brief` and its `show running-config` - and they confirm the box prints ten rows and ten stanzas for
its ten positions; see the closing section.

## What the vendor says

**1. The Catalyst 1000's own configuration guide, IOS 15.2(7)Ex, "Configuring Interface
Characteristics"** -
<https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst1000/software/releases/15_2_7_e/configuration_guides/int_hw/b_1527e_int_and_hw_c1000_cg.pdf>

> Catalyst switches support dual-purpose uplink ports. **Each uplink port is considered as a single
> interface with dual front ends** - an RJ-45 connector and an SFP module connector. The dual front
> ends are not redundant interfaces, and the switch activates only one connector of the pair. ...
> you can use the `media-type` interface configuration command to manually select the RJ-45 connector
> or the SFP module connector.

**2. The 8-port and 16-port Hardware Installation Guide, "Product Overview"** -
<https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst1000/hardware/installation/8_16_port_hig/b_c1000_8_16_hig/product_overview.html>

The 8-port PoE chassis's front-panel legend reads item 6 = "**Combo ports (2 GE Copper ports and 2 SFP
module ports)**", and the port table under it names them `GigabitEthernet1/0/9` and
`GigabitEthernet1/0/10` - **one line each**. The 16-port's table names `GigabitEthernet1/0/17` and
`.../18` and its legend says "SFP module slots", because the 16-port is SFP-only.

**3. The Catalyst 1000 Series data sheet** -
<https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-1000-series-switches/nb-06-cat1k-ser-switch-ds-cte-en.html>

The uplink column separates the two families: all six 8-port SKUs read "**2 SFP/RJ-45 combo**", while
`C1000-16T-2G-L` reads "2 SFP" and the 24- and 48-port rows read "4 SFP". So "combo" is an 8-port-model
feature, and the catalogue is right to declare it on exactly the two 8-port PoE specs it holds.

**4. The same rule on the older family: Catalyst 2960 Software Configuration Guide 12.2(37)EY** -
<http://cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/12-2_37_ey/configuration/guide/scg/swint.html>

> **Each uplink port is considered as a single interface with dual front ends** ... `media-type
> {auto-select | rj45 | sfp}` ... `auto-select` ... when link up is achieved, the switch disables the
> other type until the active link goes down.

So the pair is one port whose medium is a *state*, not two ports.

**5. The same construction on the Catalyst 1300 8-port** (reseller-hosted datasheet PDF, so secondary) -
<https://www.router-switch.com/pdf/cis-c1300-8p-e-2g-datasheet.pdf>

> 2 x Gigabit copper/SFP combo ports ... **Total System Ports 10 x Gigabit Ethernet** ... Each combo
> port has one copper Ethernet port and one SFP slot, with one port active at a time.

Ten ports, ten interface names - not twelve.

What the evidence does **not** say: how a box prints the pair when the optic is absent, and whether
speed/duplex settings are stored per front end or per port. Both are marked unresolved at the end.

## What PacketForge does today

Measured in this worktree on `c2503da8`, `cisco/C1000-8P-2G-L`, nothing configured:

```
SW#show ip interface brief
Interface              IP-Address      OK? Method Status                Protocol
GigabitEthernet1/0/1   unassigned      YES unset  down                  down
...
GigabitEthernet1/0/9   unassigned      YES unset  down                  down
Gi1/0/9-sfp            unassigned      YES unset  down                  down
GigabitEthernet1/0/10  unassigned      YES unset  down                  down
Gi1/0/10-sfp           unassigned      YES unset  down                  down
```

Four defects are visible in those four rows:

1. **A name the box has no interface for.** `Gi1/0/9-sfp` is this catalogue's key (`comboWith` /
   `comboRole`, `docs/CONNECTORS.md` §4.5), not a Cisco name. The vendor's port table for this chassis
   lists `GigabitEthernet1/0/9` and `GigabitEthernet1/0/10` and nothing else.
2. **The column does not line up**, because the invented name is not one the printer can expand to
   its long form: ten rows spell the port out and two spell it short, in the same table.
3. **The physical position appears twice** - ten positions, twelve rows.
4. **The two halves are separate Layer 2 ports.** After `interface Gi1/0/9-sfp` /
   `switchport access vlan 20`, `show vlan brief` puts the *same combo position* in two VLANs at once:

```
1    default                          active    Gi1/0/1, Gi1/0/2, Gi1/0/3
                                                ...
                                                Gi1/0/10, Gi1/0/10-sfp
20   VLAN0020                         active    Gi1/0/9-sfp
```

Cabled, the defect stops being cosmetic. Fibre into the SFP half, a link between two of these
chassis:

```
SW1#show interfaces GigabitEthernet1/0/9
Gi1/0/9 (ethernet, 1G), MAC 0200.0000.0008
  status: down (no cable), protocol: down
SW1#show ip interface brief
GigabitEthernet1/0/9   unassigned      YES unset  down                  down
Gi1/0/9-sfp            unassigned      YES unset  up                    up
```

So the one name the hardware guide gives the operator - `GigabitEthernet1/0/9` - reports the port dead
while it carries traffic, and `show spanning-tree` files the working link under `Gi1/0/9-sfp`. The
pair also holds **two MAC addresses** (`0200.0000.0008` / `0200.0000.0009`); on the box one interface
has one. And the vendor's only per-front-end knob is missing: `media-type rj45` in interface mode
answers `% Unrecognized interface command: media-type rj45`.

## How many specs carry it

Counted over `devices/**/*.json` in this worktree: **50 specs declare combo halves**, **300 half
entries** (150 pairs), across **19 vendors**; **48 of the 50** are CLI-bearing, so the printed names
reach a console. The second half's name is the first half's plus a suffix on nearly every pair: `-sfp`
on 140 of the 150, `-SFP` on 2 (`netgate`), and 8 where the vendor really does name the two front ends
differently (`fortinet` `wan1`/`sfp1`, `wan2`/`sfp2`; `netgear` `port25`/`sfp+25` through
`port28`/`sfp+28`).

It was 39 specs when this was first counted. Ten of the eleven that landed since follow the same
convention, so the defect is unchanged and only its bill is bigger: the six 2930M one-slot panels
(#2057) declare four pairs each, and four 8-port 2530 panels - `2530-8`, `2530-8G`, `2530-8G-PoE+`
and `2530-8-PoE+ Internal PS` (#2067) - two each, every one of them `n` and `n-sfp`. The eleventh,
the Netgear M4350-24F4X (#2230), is the first that does not: its four dual-personality positions
are `port25`-`port28`, and the cage half of each is `sfp+25`-`sfp+28`, a name that is neither `n`
nor `n-sfp`.

The six Cisco specs are `C1000-8P-2G-L` and `C1000-8FP-2G-L` (two pairs each), `C1300-8FP-2G`,
`C1300-8P-E-2G` and `C1300-8T-E-2G` (two pairs each) and the `ISR 4331` (three pairs: `Gi0/0/0`-`2`
plus their `-sfp` twins). All six are IOS switches or routers of the same construction, and the
vendor's sentence covers all of them.

## Why nothing was changed this run

The evidence is not thin - it is the vendor contradicting the model in one sentence, on three
platform families. What is unresolved is the **choice**, because the storage decision is load-bearing
elsewhere: `Topology.validateLink` refuses a cable in the sibling half with `E_COMBO_OCCUPIED`, and
the panel draws two sockets so an SFP cage and an RJ-45 socket can each be cabled. Three fixes, with
different blast radii:

1. **Print one name, keep two keys.** Cheapest, and it fixes defects 1-3: the brief table and
   `show running-config` would print `GigabitEthernet1/0/9` once, and the `-sfp` key stays a
   panel/API detail. It leaves defect 4 - the halves still hold independent VLAN and STP state - and
   `interface Gi1/0/9-sfp` would still take a name the box does not have. Not enough on its own.
2. **Share the Layer 2 state.** Mirror every switchport setting onto the sibling, which is what "one
   interface" means for VLAN, mode, trunk list, voice VLAN, ACL and STP. Cheap to write, but it has to
   be applied at every command that writes that state rather than at one funnel, and a miss shows up
   as a silently half-configured port.
3. **Model the vendor's object.** One interface with a `media` state and a per-front-end PHY override,
   `media-type` on the CLI, the panel drawing two connectors for one port. This is the honest model
   and the largest change: 50 specs, the cable rules, the panel, the round-trip test, and every test
   that counts rows.

Choosing between 2 and 3 is what "one interface with dual front ends" costs here, and it is a design
decision rather than a research result, so it was not taken inside a fidelity increment. Option 1
alone would put a tidy table over an L2 split that is the more damaging of the two defects.

## What is unresolved, and what would settle it

* ~~**What a real `show ip interface brief` prints for this chassis.**~~ **Settled 2026-12-07** by a
  live `C1000-8P-E-2G-L`: ten rows and ten `interface ` stanzas, no `-sfp` name anywhere - see "What
  changed since: the capture arrived" below, which also settles the same question on the ISR 4331.
* **What `show interfaces GigabitEthernet1/0/9` prints with an empty cage and with an optic in it.**
  The `media-type` sentence says the switch "activates only one connector of the pair", but no sample
  in hand shows the `Media type is ...` line for the empty case, which is what a simulator would have
  to print instead of `speed: 1Gb/s (auto)`.
* **Whether speed and duplex are per front end or per port.** Under `auto-select` the front ends
  negotiate differently (copper negotiates; a 1000BASE-X optic does not), which suggests the box keeps
  PHY state per front end while keeping L2 state per port - i.e. the current two-object model is
  *half* right. A `show run all`, or a `media-type` capture from a box with both front ends exercised,
  would settle which half.
* **Whether any vendor in the census really exposes two names.** D-Link, PLANET and Zyxel web UIs
  sometimes list a combo position as `25` and `25SFP`; a CLI transcript from one of them would show
  whether the `-sfp` convention happens to be right for those specs even though it is wrong for Cisco.

## What changed

* This note - the vendor sentence, the measured defect, the census of 50 specs, and the three options.
* `docs/CONNECTORS.md` §4.5: a caution that the second half's name is printed verbatim by the console
  and is **not** a vendor name on the Cisco specs, pointing here, so an operator reading `Gi1/0/9-sfp`
  does not go looking for it on the box.

## What changed since: the capture arrived - ten rows, ten stanzas (2026-12-07)

The first item under "What is unresolved" asked for one command on a `C1000-8P` to turn the ten-row
inference into fact, and for a `show running-config` to say whether a combo position is one stanza or
two. Both arrived in the same Cisco Community thread, from a live `C1000-8P-E-2G-L` (the externally
powered twin of the `C1000-8P-2G-L` in the catalogue - same 8+2 chassis, same combo uplinks, same
port table), on 15.2(7)E1:

<https://community.cisco.com/t5/network-management/vlan-tagging-issue-on-cisco1000/td-p/4145191>

```
cisco1000#show ip interface brief
Interface              IP-Address      OK? Method Status                Protocol
Vlan1                  192.168.11.21   YES manual up                    up
Vlan10                 192.168.101.2   YES manual up                    up
GigabitEthernet1/0/1   unassigned      YES unset  administratively down down
GigabitEthernet1/0/2   unassigned      YES unset  administratively down down
GigabitEthernet1/0/3   unassigned      YES unset  administratively down down
GigabitEthernet1/0/4   unassigned      YES unset  administratively down down
GigabitEthernet1/0/5   unassigned      YES unset  administratively down down
GigabitEthernet1/0/6   unassigned      YES unset  administratively down down
GigabitEthernet1/0/7   unassigned      YES unset  up                    up
GigabitEthernet1/0/8   unassigned      YES unset  down                  down
GigabitEthernet1/0/9   unassigned      YES unset  down                  down
GigabitEthernet1/0/10  unassigned      YES unset  up                    up
cisco1000#
```

Ten interfaces for a ten-position chassis, and **no `Gi1/0/9-sfp` / `Gi1/0/10-sfp` row**: the two combo
positions are named once each, `GigabitEthernet1/0/9` and `GigabitEthernet1/0/10`, exactly as the
hardware guide's port-mapping table lists them
(<https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst1000/hardware/installation/8_16_port_hig/b_c1000_8_16_hig/product_overview.html>,
"1-GigabitEthernet ports: GigabitEthernet1/0/9, GigabitEthernet1/0/10"). The same post carries this
box's `show running-config`, whose only uplink stanza is:

```
interface GigabitEthernet1/0/10
 description **TRUNK TO 3960**
 switchport mode trunk
!
interface Vlan1
 ip address 192.168.11.21 255.255.255.0
```

One stanza, one name - not one per front end. So both halves of unresolved item 1 are settled by a
single box: **the unit a Cisco box counts is the front-panel position, not the connector.**

The same thread prints the second table that counts positions, `show interface status`, and it also has
ten rows and no second name for a combo position:

```
cisco1000#show interface status

Port      Name               Status       Vlan       Duplex  Speed Type
Gi1/0/1                      disabled     1            auto   auto 10/100/1000BaseTX
Gi1/0/2                      disabled     1            auto   auto 10/100/1000BaseTX
Gi1/0/3                      disabled     1            auto   auto 10/100/1000BaseTX
Gi1/0/4                      disabled     12           auto   auto 10/100/1000BaseTX
Gi1/0/5                      disabled     1            auto   auto 10/100/1000BaseTX
Gi1/0/6                      disabled     1            auto   auto 10/100/1000BaseTX
Gi1/0/7                      connected    10         a-full a-1000 10/100/1000BaseTX
Gi1/0/8                      notconnect   1            auto   auto 10/100/1000BaseTX
Gi1/0/9                      notconnect   12           auto   auto Not Present
Gi1/0/10  **TRUNK TO 3960**  connected    trunk      a-full a-1000 10/100/1000BaseTX
```

Three facts in that table are worth more than the row count, and none of them was settled before:

* **An empty combo cage prints `Not Present` in the `Type` cell and `notconnect` in `Status`** - the
  empty-cage case `docs/plans/show-interfaces-status.md` step 3 had to guess at, on the very chassis
  family it names. The row exists; the optic does not, and the cell says so.
* **A shut port reads `disabled`**, an unplugged one `notconnect`, a cabled one `connected` - the
  three words `research/port-status-vocabulary-notconnect-disabled.md` mapped from other captures,
  all three in one box's output.
* **The `Vlan` cell prints `trunk` for a trunk port** and a bare number for an access port, which is
  the `switchportSentence` mapping the plan proposed.

### The same answer on the ISR 4331, from Cisco's own manual

The catalogue's `ISR 4331` declares three combo pairs (`Gi0/0/0`-`2` and their `-sfp` twins), so the
router is the other chassis that has to answer this question. Cisco's 4000 Series ISRs Software
Configuration Guide prints a `show ip interface brief` sample with one row per GE position and no
second name for any of them, plus the `GigabitEthernet0` management port:

<https://www.cisco.com/c/en/us/td/docs/routers/access/4400/software/configuration/xe-16-12/isr4400swcfg-xe-16-12-book/isr4400swcfg-xe-16-9-book_chapter_011010.html>

```
Router#show ip interface brief
Interface              IP-Address      OK? Method Status                Protocol
GigabitEthernet0/0/0   unassigned      YES NVRAM  administratively down down
GigabitEthernet0/0/1   unassigned      YES NVRAM  administratively down down
GigabitEthernet0/0/2   unassigned      YES NVRAM  administratively down down
GigabitEthernet0/0/3   unassigned      YES NVRAM  administratively down down
GigabitEthernet0       10.0.0.1        YES manual up                    up
```

Three field captures of the 4331's three-port variant agree, and they also show what else a 4331's
table carries (a `Service-Engine`, a `Cellular`, a `Vlan1`) - never a `-sfp` name:

* Cisco Community, "How to configure the ISR 4000 4331 to enable logging to rsyslog":
  `GigabitEthernet0/0/0`, `GigabitEthernet0/0/1`, `GigabitEthernet0/0/2`, methods `NVRAM`
  <https://community.cisco.com/t5/routing/how-to-configure-the-isr-4000-4331-to-enable-logging-to-rsyslog/m-p/2818938>
* Cisco/Zscaler, *Cisco SD-WAN Deployment Guide* (PDF), `WAN_EdgeE#sh ip interface brief`:
  `GigabitEthernet0/0/0`-`2` plus `Service-Engine0/4/0`
  <https://help.zscaler.com/downloads/zscaler-technology-partners/network/zscaler-and-cisco-sd-wan-deployment-guide/Zscaler-Cisco-SD-WAN-Deployment-Guide-FINAL.pdf>
* Cisco, *Planning and Configuration Guide for Verizon LTE Static IP Internet Service with NAT* (PDF),
  `4331LTE#sh ip int brief`: `GigabitEthernet0/0/0`-`2`, `Cellular0/2/0`, `GigabitEthernet0`, `Vlan1`
  <https://cisco.com/c/en/us/td/docs/routers/access/interfaces/software/deployment/guide/guide_c07-720267.pdf>

Measured again in this worktree, `cisco/C1000-8P-2G-L`, nothing configured, `show ip interface brief`
and the `interface ` stanzas of `show running-config`:

```
GigabitEthernet1/0/1 ... GigabitEthernet1/0/8
GigabitEthernet1/0/9   unassigned      YES unset  down                  down
Gi1/0/9-sfp            unassigned      YES unset  down                  down   <- a row no box has
GigabitEthernet1/0/10  unassigned      YES unset  down                  down
Gi1/0/10-sfp           unassigned      YES unset  down                  down   <- and a second
```

Twelve rows and twelve `interface ` stanzas for a ten-position chassis, against the box's ten and ten.

### What this does and does not settle

* **Settled:** the row count, the stanza count and the name. One position, one interface name, one row
  in `show ip interface brief`, one row in `show interface status`, one `interface` stanza.
* **Settled on the way past:** the `Type` cell for an empty combo cage is `Not Present`; a shut port's
  `Status` is `disabled`; a trunk's `Vlan` cell is `trunk`. All three were open or inferred in
  `docs/plans/show-interfaces-status.md`.
* **Still open, unchanged:** what `show interfaces GigabitEthernet1/0/9` prints (`Media type is ...`)
  with an empty cage and with an optic fitted; whether speed/duplex are per front end; and whether any
  non-Cisco vendor in the 50-spec census really exposes two names. Nothing in the captures above
  speaks to those.
* **Still a model choice, not a wording fix:** the three options in "Why nothing was changed this run"
  stand, and the first is now measurably more expensive than it looked - `-sfp` appears in 102 test
  files, `show interfaces status` would print twelve rows unless it deduped the pair exactly as
  `show ip interface brief` must, and `Topology.validateLink`'s `E_COMBO_OCCUPIED` rules and the
  panel's two sockets both still assume two keys. The distinction the captures do force is between
  **the key** (which may stay two, so a cable is recorded in whichever front end was used) and **the
  row** (which must be one): every printed table in this console walks the interface map directly, so
  the fix is one walk that yields positions instead of keys, applied at each table, not to the storage.
* **Corrected:** `docs/plans/show-interfaces-status.md`'s risk bullet said "Combo cages print twice,
  and should ... a real box exposes the pair the same way". A real box does not; the bullet now quotes
  this capture instead, so the plan's step 1 cannot ship a twelve-row table on the strength of it.
