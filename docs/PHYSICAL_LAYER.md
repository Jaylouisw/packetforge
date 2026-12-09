# Physical Layer, Link Types and Feasibility Rules

PacketForge models the **physical layer** explicitly, so a topology can only be
cabled the way real hardware allows. This document covers the port model, the
medium catalogue, the feasibility rules, and the L2 features built on top
(VLANs, link aggregation, spanning tree).

---

## 1. The port model

Every interface has a derived **hardware descriptor** (`engine/media.js`):

```json
{
  "name": "sfp-sfpplus1",
  "cage": "sfp+",
  "cageName": "SFP+",
  "family": "optical",
  "media": ["10gbase-sr", "10gbase-lr", "10gbase-er", "1000base-sx", "1000base-lx", "..."],
  "speedCaps": [1000, 10000],
  "maxSpeedMbps": 10000,
  "poeOut": null,
  "poeIn": null
}
```

| Field | Meaning |
|-------|---------|
| `cage` | The physical connector/cage, from `rj45` and `sfp+` to `qsfpdd`, `cfp2`, `sc-apc` and `antenna`. The full table is in [CONNECTORS.md](CONNECTORS.md) |
| `media[]` | Media (optics / copper / DAC) the port can carry |
| `speedCaps[]` | Line rates the port can negotiate (Mbps) |
| `poeOut` | Watts this port can *source* (PSE) |
| `poeIn` | Watts this port *draws* (PD) |

### Derivation

Device specs stay terse (`{ "name": "ether1", "type": "ethernet", "speed": "1G" }`).
`inferCage()` reads a modem name ahead of the type, then the type, then the name,
and only then the rate - the full order is in [CONNECTORS.md §3](CONNECTORS.md):

- a non-Ethernet `type` decides outright: `wireless` (and `radio`, `wifi`, `wlan`, `wwan`,
  `cellular`, `lte`, `nr5g`, `satellite`, `microwave`) → `antenna`, `console` → `console`,
  `usb` → `usb`, `coax` → `coax`, `dsl`/`adsl`/`vdsl` → `dsl`,
  `powerline`/`plc`/`mains` → `powerline`, `serial`/`v35`/`smart-serial` → `serial`.
  A modem name (`wwan1`, `modem1`, `lte1`, `nr5g`, `5g0`) is checked *before* the type,
  because those ports are written `type: "wireless"` and would otherwise be claimed by
  Wi-Fi: the port becomes `wwan`;
- then the name: `/console|con\d|tty|aux/` → `console`, `usb` → `usb`, an
  `Se0/0/0`- or `Serial0/1`-style name → `serial`, a name that spells its polish
  (`scapc`, `sc/apc`, `lcapc`, `lc/apc`) → that polished cage, and any PON-ish name (`gpon`,
  `xgspon`, `pon1`) → `sc-apc`, the ISP-conventional connector;
- the port is **optical** if the name looks optical (`sfp`, `qsfp`, `xfp`, `cfp`, `xe-`,
  `et-`, `fc1`) **or** the declared speed is 25G, 40G or 100G. Anything else is `rj45`:
  the rate alone does not make a port optical, so a bare `ether1` at 200G comes out
  `rj45` with a 10G ceiling;
- among optical ports a name outranks the rate: `qsfpdd` → `qsfpdd`, `qsfp56` →
  `qsfp56`, and only then does the rate grade it - `sfp` below 10G, `sfp+` from 10G,
  `sfp28` from 25G, `qsfp+` from 40G, `qsfp28` from 100G, `qsfpdd` from 200G. Measured:
  `{ "name": "qsfp56-1", "speed": "200G" }` comes out `qsfp56`, not the `qsfpdd` the rate
  alone would have given.

Anything can be overridden explicitly, field by field on the port:

```json
{
  "name": "ether1",
  "type": "ethernet",
  "speed": "2.5G",
  "poeOut": 30
}
```

```json
{
  "name": "sfp1",
  "type": "ethernet",
  "speed": "10G",
  "connector": "sfp+",
  "speedCaps": [1000, 10000]
}
```

A connector is named at the top level, as `cage` or `connector`, because that is
what `derivePortHardware()` reads before it ever calls `inferCage()`. A `hardware`
block is read for exactly four keys - `speedCaps`, `poeOut`, `poeIn` and
`maxRangeM` - and a `cage`, `connector` or `media` written *inside* one is
ignored: a port named `ether1` at 10G with `"hardware": { "cage": "sfp+" }` comes
out `rj45` offering `10gbase-t` among its media, while the same port with a
top-level `"cage": "sfp+"` comes out `sfp+` with `speedCaps: [1000, 10000]`.

Device-level PoE budget:

```json
{ "poeBudget": 120 }
```

If unset, a port's PoE role is inferred only on a socket that can carry watts - an `rj45` or
`combo` cage. On a fibre, coaxial or antenna cage the silence is left alone, whatever the box is
called (the rule that stopped 89 PSE ports appearing on SFP slots, #105). On the two copper cages
`derivePortHardware()` asks three questions, in this order:

* **the port's own name.** A socket called `poe1`, or any name containing `PoE`, sources 15.4 W -
  the 802.3af default - unless the name says it is an *inlet* (`poe in`, `poe_in`, `pdin`,
  `poe-pd`). The port outranks the device: an NVR whose label says "16 PoE ports" keeps its LAN
  uplink cold.
* **the device's claim.** A model or label containing `PoE`, or the `poe-pse` capability, sources
  that 15.4 W on every copper socket of a `switch` or `l3-switch` - and on no socket of anything
  else, which is why a router that declares `poe-pse` still gets nothing. A label that denies it
  (`no PoE`, `PoE-free`) is read as a denial, not as a claim.
* **otherwise, a powered device.** `poe-pd`, a `wireless` / `ptp` / `camera` category, or a known
  CPE name draws 12.95 W, the 802.3af class-3 allowance.

Those two numbers are the engine's guess, not the hardware's: a sheet that states `poeOut` or
`poeIn` on the socket wins over all three rules, and `poeIn: false` is a claim rather than a
silence ([DEVICE_SCHEMA.md](DEVICE_SCHEMA.md) has the field-by-field account).

### Who gets powered, and who reports it

`Simulator.computePoe()` walks a device's **active** interfaces in **port order** - numeric order, not string
order, so `1/1/2` is served before `1/1/10` - and serves each powered device that asks (`poeIn` on the far end)
while the budget lasts, which is why the ports left dark are the highest-numbered ones. The budget is accounted
in milliwatts, so a budget that exactly equals the draw of N ports funds all N. Two consequences worth knowing:

* an **administratively down PSE port serves no power**. The port is still PSE hardware — the inspector counts
  it — but nothing is drawn through it;
* a port whose far end is not a powered device is skipped, and so is a port with no cable.

The inspector panel (`web/app.js`) computes the same thing a second time, because the browser cannot `require`
the engine. That copy walked **every** port rather than the active ones, so a shut-down PSE port was reported as
powering a device the engine was not powering — 12.95 W invented, and with a tight budget the *wrong* port
marked denied (the panel denied the port the engine had powered). `test/poe-agreement.test.js` now compares the
two across every case a PSE meets, port by port, because one lab was not enough: the previous comparison used
two powered devices and a tight budget, which is the one arrangement where both copies agree.

---

## 2. Medium catalogue

90 media across ten families (copper, `fiber`, `fibre-channel`, DAC, coax, DSL, powerline,
serial, console, wireless), carried by 28 cages — see [CONNECTORS.md](CONNECTORS.md) for
the cage-by-cage table. Selected highlights:

| Family | Medium | Speed | Connector | Reach |
|--------|--------|-------|-----------|-------|
| copper | `10base-t` / `100base-tx` / `1000base-t` | 10M / 100M / 1G | RJ45 | 100 m |
| copper | `2.5gbase-t` / `5gbase-t` / `10gbase-t` | 2.5G / 5G / 10G | RJ45 | 100 m |
| fiber | `1000base-sx` / `-lx` / `-ex` / `-zx` | 1G | LC | 550 m – 80 km |
| fiber | `10gbase-sr` / `-lr` / `-er` | 10G | LC | 300 m – 40 km |
| fiber | `25gbase-sr` / `-lr` | 25G | LC | 100 m – 10 km |
| fiber | `40gbase-sr4` / `-lr4` | 40G | MPO / LC | 150 m – 10 km |
| fiber | `100gbase-sr4` / `-lr4` | 100G | MPO / LC | 100 m – 10 km |
| DAC | `dac-10g`, `dac-10g-active`, `aoc-10g` | 10G | SFP | 7 / 15 / 20 m |
| DAC | `dac-40g`, `dac-100g` | 40G / 100G | QSFP | 5 / 3 m |
| serial | `serial-v35` | 64 kbps – 1.544 Mbps, clocked | V.35 | 15 m |
| console | `console-rs232` | 115.2 kbps | RJ45 | 15 m |
| console | `usb-console` | 12 Mbps (USB full speed) | USB | 5 m |
| wireless | `wireless-2.4` / `-5` / `-6` / `-7` / `-60` | 600M / 1G / 2.4G / 5.76G / 5G | antenna | — |

The two console media are **two different leads, not one row**: `console-rs232` is the 115.2 kbps
RS-232 line a 15 m lead carries, while `usb-console` is USB CDC-ACM at 12 Mbps (`speedMbps: 12`)
on a 5 m passive lead (`maxRangeM: 5`) - the pair of numbers in `engine/media.js`, and the reason
`CONNECTORS.md` gives them a cage each (`console` and `usb`). No model in the catalogue declares a
USB console socket yet, so the second row is what the `usb` cage offers rather than a cable drawn
in this tree; the reach is the `maxRangeM` a longer cable is warned against (`W_DISTANCE`,
`engine/validation.js`).

The serial row's top is the **port's**, not the ladder's. `serial-v35` is a T1 - `speedMbps: 1.544`
(`engine/media.js:259`) - and `clock rate` dials from 64 kbps up to whatever that port declares.
The only serial ports in the catalogue are the two on the 2811's WIC-2T, both at 1.544 Mbps, so the
8 Mbps rung is refused there: `% 8000000 bps is outside the range Se0/0/0 can clock (300-1544000 bps)`.
`CAGE_SPEEDS.serial` (`engine/media.js:716-718`) holds the whole 64k-to-8M ladder, but it filters it
by the port's own maximum, so a rung above the port's rating is never offered - `derivePortHardware`
applies the same cap to `speedCaps`. §2.1 has the command side.

The wireless row is the `antenna` cage's **five** media, not three: four bands, with 6 GHz held twice.
`wireless-2.4` is 600 Mbps, `wireless-5` 1000 and `wireless-60` 5000 (802.11ad); the 6 GHz band is two
entries at different rates - `wireless-6` for Wi-Fi 6E (2400 Mbps) and `wireless-7` for Wi-Fi 7 (5760). A
radio port's `media[]` is the whole set its generation reaches, not one band, so an 802.11ac port carries
2.4+5 and an 802.11be port all four sub-60 media, from `generationBands()` (`engine/media.js:938-943`) - the
one place that ladder lives, and the cage table above asks it. `wireless-60` is never derived from a rate:
it is read from what the device says it is (`802.11ad`, `WiGig`, `60 GHz`) or from a declared `band`, which
is why a 5 Gbps Wi-Fi 7 radio and a 5 Gbps WiGig bridge share no medium at all. A `band` of `6` resolves to
`wireless-6` alone, so `wireless-7` is a generation, not a band.

The full list is served at **`GET /api/media`**.

---

### 2.1 Serial links are clocked, not negotiated

A synchronous serial link is the one medium in the catalogue whose rate nobody agrees on:
exactly one end of the cable supplies the clock, and that end is the DCE. The engine enforces
both halves, because both produce a cable that looks connected and carries nothing:

- **neither end clocked** — `E_SERIAL_NO_CLOCK`, raised at cabling time by
  `validateConnection()`. The refusal names the command that fixes it.
- **both ends clocked** — `E_SERIAL_TWO_CLOCKS`. Two clock sources on one pair is a fault,
  not a configuration.

The link's rate is the clock, not the fastest rate the port could reach: clock one end at
64 kbps and the link is 64 kbps. `clock rate <bps>` is accepted only on a serial port, and
the numbers it takes are the vendor's, not the engine's: the standard rates Cisco's parser
offers under `clock rate ?` (1200, 2400, 4800, 9600, 19200, 38400, 56000, 64000, 72000, 125000,
128000, 148000, 250000, 500000, 800000, 1000000, 1300000, 2000000, 4000000), plus the rates
this port declares, and — as that parser's own `<300-4000000> Choose clockrate from list
above` line says — any whole number of bits per second between 300 and the port's top rate,
which is rounded to the nearest rate the port lists and reported in the box's words:
`%Clockrate rounded to nearest value that your hardware can support.` A rate below 300 or
above the port is refused with the range quoted. This console prints no such menu: `?` in a
numeric slot is answered as a value, so `clock rate ?` is the refusal
`% Invalid clock rate: ? (give bits per second, e.g. 64000)`, and `help` carries the row
`clock rate <bps>`. The vendor's evidence, and the one boundary still open (the WIC-2T's
2.048 Mbps against the model's declared 1.544 Mbps), are in
[research/serial-clock-menu.md](../research/serial-clock-menu.md).

`cisco/2811` is the reference device: two onboard 10/100 FastEthernet ports and a WIC-2T in
the first HWIC slot, giving `Se0/0/0` and `Se0/0/1`. Two of them back to back, one clocked,
is a working WAN link.

The clock is a fact about the port, so it lives in three places, and it used to live in one:

| where | before | now |
|---|---|---|
| the saved document | absent | `clockRateBps`, only on a port that has one |
| `show running-config` | no line at all | `clock rate 64000` in the interface block |
| `show interfaces` | `speed: 2Mb/s (auto), link runs at 0Mb/s` | `speed: 1.544Mb/s (auto), link runs at 64Kb/s, DCE, clock rate 64000` |

A saved serial lab reopened unclocked, so its own cable failed validation with
`E_SERIAL_NO_CLOCK` and traffic stopped: the cable was refusing a link that had been working
when the file was written. The two rate figures were wrong for the same reason — the
formatter rounded to whole megabits, which turned a T1 into `2M` and a 64 kbps line into
`0M`, a rate of zero for a link that answers a ping. Anything under a megabit is now spoken
in kilobits (`64K`, `115.2K`, `9.6K`), and `115.2K` is what a console port has always been.

## 3. Can these two ports be cabled?

`media.canMate` asks its questions in a fixed order, and the first one that fails is the answer the
user reads. The order carries a meaning of its own: the more fundamental reason wins, which is why a
Fibre Channel optic in an Ethernet socket is refused for its protocol rather than for the shape of
its connector.

1. **Does the port exist?** `E_NO_PORT`.
2. **Radio against wire?** An `antenna` cage mates only another `antenna` cage —
   `E_WIRELESS_TO_WIRED`.
3. **Console against data?** A console or USB console port is out-of-band and mates only another
   console-ish port — `E_CONSOLE_TO_DATA` from `validateConnection()`, `E_PROTOCOL_MISMATCH` when
   `canMate()` is asked directly.
4. **Do the cages mate?** `CAGE_MATE`: `rj45` mates `rj45` and the RJ45 half of a `combo` port; the
   SFP family (`sfp`, `sfp+`, `sfp28`, `sfp56`) mates within itself and with the `fc-*` cages; the
   QSFP family is `qsfp+`, `qsfp28`, `qsfpdd`, `qsfp56` plus `fc-qsfp28`; `xfp`, `cfp2`, `sc-apc`,
   `sc-upc`, `lc-upc`, `lc-apc`, `coax`, `dsl`, `powerline`, `serial`, `console` and `usb` mate only
   their own kind, and `wwan` mates nothing at all. A failure here is `E_POLISH_MISMATCH` when the
   ferrule shape matches and the polish does not, `E_CONNECTOR_MISMATCH` otherwise — except a copper
   SFP module in an optical cage facing an RJ45 socket, which is a converter rather than a refusal.
5. **Two consoles with no baud rate in common?** `E_BAUD_MISMATCH`.
6. **Shared medium?** The intersection of the two ports' `media[]` must be non-empty. A Fibre
   Channel end against an Ethernet one is `E_PROTOCOL_MISMATCH`; the two halves of a single-strand
   (BiDi) run put the wrong way round are `E_BIDI_MISMATCH` / `E_BIDI_SAME_WAVELENGTH`; anything
   else is `E_NO_COMMON_MEDIA`.
7. **Common speed?** The intersection of `speedCaps[]` must be non-empty (`E_NO_COMMON_SPEED`); the
   link runs at the highest common rate.

If all seven pass, the link is created with the **preferred** medium (fiber/DAC over copper SFP;
higher speed wins) unless the user picks another valid one.

---

## 4. Feasibility rules

`engine/validation.js` returns `{ ok, errors[], warnings[], media[], mediaId, speedMbps }`.
**Errors block the link**; warnings are surfaced but allowed.

### Errors (block)

| Code | Meaning |
|------|---------|
| `E_NO_PORT` | Port does not exist on the device |
| `E_SELF_LINK` | A device cannot be cabled to itself |
| `E_PORT_IN_USE` | Port already carries a link |
| `E_COMBO_OCCUPIED` | The other half of a combo cage is in use (raised by `engine/topology.js`) |
| `E_CONNECTOR_MISMATCH` | Cages cannot physically mate (e.g. RJ45 → SFP+) |
| `E_POLISH_MISMATCH` | Same ferrule shape, different polish: an angled ferrule does not seat against a flat one |
| `E_PATCH_CORD_UNKNOWN` | The patch cord the link declares is not in the optics catalogue |
| `E_PATCH_CORD_ENDS` | The declared patch cord is not terminated in the two cages it joins |
| `E_NO_COMMON_MEDIA` | Cages mate but no shared optic/DAC/copper module |
| `E_NO_COMMON_SPEED` | Shared medium but no common line rate |
| `E_WIRELESS_TO_WIRED` | Radio port cabled to a wired port |
| `E_CONSOLE_TO_DATA` | Console port cabled to a data port |
| `E_PROTOCOL_MISMATCH` | The connector mates and the protocols do not: console against data, Fibre Channel against Ethernet |
| `E_SERIAL_NO_CLOCK` | Neither end of a serial link supplies the clock |
| `E_SERIAL_TWO_CLOCKS` | Both ends of a serial link supply a clock; a serial cable has one DCE end |
| `E_MEDIA_NOT_SUPPORTED` | Requested medium is not supported by both ports |
| `E_OPTICAL_BUDGET` | PON link over its class budget in at least one direction |
| `E_POE_BUDGET` | Powered ports exceed the PSE's PoE budget |
| `E_LAG_SPEED_MISMATCH` | LAG members run at different line rates |
| `E_LINK_UNCHECKABLE` | A cable could not be checked at all: the per-cable validator threw |
| `E_NOT_A_TOPOLOGY` | `validateTopology` was handed neither a topology nor an issue list |

### Warnings (allow)

| Code | Meaning |
|------|---------|
| `W_DISTANCE` | Cable longer than the medium's reach |
| `W_COPPER_LONGRUN` | Copper run longer than the 90 m horizontal limit |
| `W_DUPLEX_MISMATCH` | Ends configured with different duplex |
| `W_SPEED_DOWNGRADE` | Link runs below a port's maximum (both ends, or one end facing a slower peer); module-capped links are exempt |
| `W_POE_DRAW` | PoE-powered device on a port that cannot supply power |
| `W_HYBRID_CORD` | Hybrid UPC/APC cord joining two polishes; legal, and costs its insertion loss |
| `W_OPTICAL_HEADROOM` | PON link with less than 3 dB of budget left: one more splice puts it over the class limit |
| `W_SWITCHPORT_MISMATCH` | The cable's ends classify frames differently (native or access VLAN, trunk against access, different allowed lists) |

`RULES` in `engine/validation.js` is the declared catalogue of the codes that module emits, and
`test/validation.test.js` fails if a code it raises is missing from `RULES` or a code in `RULES` is
raised by nothing; `E_COMBO_OCCUPIED` is the one row outside that module's surface, because
`engine/topology.js` raises it before the validator is reached. [CONNECTORS.md](CONNECTORS.md)
carries the same list with the emitting module on each row. Three codes `canMate()` raises are not
registered yet — `E_BAUD_MISMATCH` and the BiDi pair `E_BIDI_MISMATCH` / `E_BIDI_SAME_WAVELENGTH` —
so `validateTopology` classifies those by its "anything not `W_` is an error" rule rather than by a
`RULES` row ([plans/error-code-registry.md](plans/error-code-registry.md)).

Try it live: **`POST /api/topologies/:id/validate-link`** returns the verdict plus
every valid medium, which is what the UI's media picker is built from.

---

## 5. VLANs (802.1Q) — enforced in the data path

`engine/vlan.js` implements per-port configuration:

```js
{ mode: 'access' | 'trunk', accessVlan: 10, nativeVlan: 1, allowedVlans: 'all' | [10, 20] }
```

- **Access**: egress untagged on `accessVlan`; ingress accepts untagged, drops tagged.
- **Trunk**: egress untagged for `nativeVlan`, tagged for every other allowed VLAN;
  ingress maps untagged → `nativeVlan`, tagged → VID when allowed, else drops.

The simulator calls `classifyIngress` on every received frame and `classifyEgress`
before every transmission, so:

- **MAC tables are per VLAN** (`Device.macTableFor(vid)`), because VLANs are separate
  broadcast domains. VLAN 1 keeps the flat legacy table.
- **Flooding is scoped to the VLAN**: a broadcast never crosses a VLAN boundary.
- **Trunks tag real frames** — inspect the event log and you will see 802.1Q-tagged
  frames on trunk links and untagged frames on access ports.
- Frames that a port's VLAN rules reject are dropped with a `vlan-drop` event.

VLANs 1–4094 are valid; 1002–1005 are reserved and rejected.

## 6. Link aggregation (LACP) — enforced in the data path

`engine/lag.ts` — modes `lacp-active`, `lacp-passive`, `static`; hash policies
`l2`, `l3`, `l3l4`. `hashFrame` is a deterministic hash and `selectMember` maps a
frame onto a member (order-independent, skips disabled members).

In the simulator a LAG is **one logical port**:

- Spanning tree sees a single edge, so it does **not** block member links.
- Exactly one member carries each frame (a `lag` event records which).
- A frame that arrived on a member is **never sent back out the same group** —
  that would hairpin the frame and loop.

`validateLag` enforces: ≥ 2 members, identical speed, identical duplex, identical
VLAN configuration.

## 7. Spanning tree (802.1D) — enforced in the data path

`engine/stp.js` — `runStp({bridges})` performs a deterministic root election and
returns per-port roles (`root` / `designated` / `alternate`) and states
(`forwarding` / `blocking`), plus the list of blocked ports.

`Simulator.computeStp()` builds the bridge graph from the live topology (including
LAG collapsing) and is run before every ping. Blocked ports **drop both ingress and
egress traffic** (`stp-block` events), which is what turns a physical loop into a
working topology instead of a broadcast storm.

Check it from the console:

```
switch# show spanning-tree
switch# show etherchannel summary
switch# show vlan brief
```

---

## 7a. Fabric capacity — when the box has fewer bits than cages

A port list is a promise about cages, not about throughput. The OptiXtrans E6608 is the case that
made this explicit: six service slots of B1LDCD boards present **24x 100GE client** cages, and the
OTN cross-connect behind them is **800 Gbit/s**. Three times the fabric, from a spec that lists
`100G` twenty-four times.

A device can declare it:

```json
"fabric": { "capacityMbps": 800000, "kind": "OTN cross-connect", "excludes": ["line*"] }
```

- **`capacityMbps`** — the vendor's switching or cross-connect figure, in megabits per second.
- **`kind`** — how the vendor words it (`switching capacity`, `OTN cross-connect`), because "fabric"
  alone hides which of the two numbers on the datasheet this is.
- **`excludes`** — port-name globs (one trailing `*`, nothing fancier) for cages whose traffic is
  already counted at the other end of the same connection.

That last field is the one that is easy to get wrong. On a **muxponder**, the client port and the
line port are two ends of one service, and the fabric carries it **once**. Counting both sides reads
the E6608 as 6x oversubscribed; excluding the line side gives the honest 3x. A plain switch excludes
nothing, because every port on it is a service port.

### An exclusion that matches nothing is a bug, not a no-op

`excludes` is matched by port name, and a name glob that hits no port changes nothing — which is
worse than having no exclusion, because the audit then counts the far end of every connection and
reports a number that is wrong in the direction of sounding impressive. `excludes: ["line*"]` on a
shelf whose ports are `L1..L12` reads the E6608 as 6× oversubscribed instead of the honest 3×, while
every part of the pipeline sees valid JSON, valid ports and a figure that renders.

So `validateFabric()` reports:

- a glob that **matches no port** on the device;
- a glob that **excludes every data port**, which would make the offered figure zero;
- `excludes` on a device described by a `portTemplate`, where there are no port names to match yet.

Two implementations of this rule exist — `engine/fabric.js` for the catalogue and `web/app.js` for
the inspector, because the browser cannot require the engine. `test/fabric-agreement.test.js`
compares them on every device that declares a fabric, so a change to one that is not made to the
other fails in CI rather than in somebody's panel.

What this is **not**: an oversubscription error. A 48-port gigabit switch behind a 10G uplink is
48x oversubscribed by design. `engine/fabric.js` reports the ratio and the palette shows it — it never
refuses a cable. The one hard rule is that a fabric may not be slower than a single port on the same
device, which is a typo rather than an architecture.

## 8. Adding a new medium

1. Add an entry to `MEDIA` in `engine/media.js` (family, connector, speed, reach).
2. Add it to the relevant `CAGE_MEDIA` entry so ports expose it.
3. Add a test to `test/validation.test.js` covering the new compatibility case.

No other code changes are required — the UI and API read the catalogue dynamically.

## Protocol families

A cage decides what physically mates; the medium decides what protocol the link carries. Ethernet
and Fibre Channel share the SFP socket family and share nothing else, so FC has its own cages and
its own rate ladder, and an FC-to-Ethernet cable is refused by name. See
[FIBRE-CHANNEL.md](FIBRE-CHANNEL.md).
