# Device spec reference

One file per physical device: `devices/<vendor>/<model>.json`. This page is the vocabulary the
importer accepts, taken from `scripts/import-devices.js` — if a value here is wrong, the importer
is right and this page has drifted. The capability list is the exception: it is not the
importer's to state, and is taken from `engine/device.js` (`CAPABILITIES`).

```json
{
  "vendor": "aruba",
  "model": "2540-48g-poe-4sfp-plus-jl357a",
  "label": "Aruba 2540 48G PoE+ 4SFP+ Switch (JL357A)",
  "category": "switch",
  "description": "Aruba 2540 48G PoE+ (JL357A) - 48x 1G RJ45 all PoE+, 4x SFP+ uplinks, 370 W budget.",
  "capabilities": ["l2-forward", "l3-forward", "poe-pse", "802.3af", "802.3at", "cli"],
  "interfaces": [
    { "name": "ge1", "type": "ethernet", "connector": "rj45", "speed": "1G",
      "poeOut": true, "poeOutClass": "PoE+" }
  ],
  "notes": "Vendor figures for JL357A: ..."
}
```

## Top-level fields

| field | required | rule |
|---|---|---|
| `vendor` | yes | **lowercase letters, digits and dashes only** (`^[a-z0-9][a-z0-9-]*$`). It names the directory, so `HPE` fails and `hpe` is right. |
| `model` | yes | the variant, unique inside the vendor. Becomes the filename. |
| `label` | recommended | what the UI shows, with the SKU in parentheses. |
| `category` | yes | one of the 24 below - the importer's `CATEGORIES`, which has no `ap`. |
| `description` | recommended | prose. Must agree with the ports — see the invariant. |
| `capabilities` | yes | non-empty array from the vocabulary below. |
| `interfaces` **or** `portTemplate` | yes | at least one port has to exist. |
| `notes` | optional | the vendor's numbers, and anything surprising. This is where a spec disagrees with its own model name. |
| `aliases` | optional | names people actually type: `["E6616", "B1LDCD"]`. An alias ranks with a model prefix in the palette search and is shown in the inspector. It may not equal another device's model name - that would shadow it - and `test/device-aliases.test.js` enforces that across the whole catalogue. |
| `fabric` | optional | `{ "capacityMbps": number, "kind": string, "excludes": ["line*"] }` — the switching or cross-connect capacity the vendor states. Declare it only when the capacity genuinely caps what the ports can do together; the palette shows the ratio, the invariant refuses a fabric slower than one of its own ports, and an `excludes` glob that matches no port is reported rather than silently obeyed. |

### A port list may be a stated build

A chassis shelf has no ports of its own. The ports belong to the cards fitted in it, so any spec of a
modular shelf states a **card complement** and the port list that complement produces. The rule for
where that complement lives:

- the complement goes in `label`, never in `model`. `model` is the variant and the filename, and a
  complement there makes the same box unfindable under its own name when the reader is holding a
  `E6616` and the catalogue says `OptiXtrans E6616 (14x B1LDCD)`. Precedent: `devices/arista/7504r.json`
  put `(4x 36CQ)` in `label` and left `model` as `7504R`; `devices/huawei/netengine-8000-x4.json` does
  the same with `(4x LPUI-4T, 32x 400GE)`.
- `aliases` carries the bare names people type (`E6616`, `OptiXtrans E6616`, `B1LDCD`), which is what
  keeps search working after the complement leaves `model` — `test/device-aliases.test.js` is the check.
- `notes` must state the slot count, the card part number and **the table the count came from**. A
  "fully populated" figure read off a datasheet maximum is not a build: `docs/MAINTAINING.md:110-118`
  already forbids treating "up to 16x10GE" as a port list, and a stated build is safe only because the
  card's own name carries its count.
- when the cited document does **not** carry the card census, `notes` says so and names the document
  that does. A citation that stops short of the claim it is attached to is the error this project has
  corrected most often; `research/optixtrans-e6600-xt-census.md` §5 is the worked case.

### Categories

`router` `switch` `l3-switch` `firewall` `ont` `host` `server` `wireless` `ptp` `cloud` `olt`
`splitter` `modem` `powerline` `nas` `desktop` `laptop` `phone` `tablet` `printer` `camera` `nvr`
`iot` `tap`

`tap` covers passive and active network taps, including packet brokers. `splitter` is for passive
optical splits — a different device with a different failure mode. `ap` is not in the list above: the
importer's `CATEGORIES` has no such value, and `validateSpec()` says so to the one spec that spells it,
`devices/huawei/wifi-extender-ax3000.json` — `category "ap" is not one of router/switch/…/iot/tap`.
It still loads, because `loadCatalog()` validates nothing: `web/canvas.js` draws it with the same 📶
icon and `devices/registry.js` sorts it after every named category. `wireless` is the token it wants.

### Capabilities

The list is `CAPABILITIES` in `engine/device.js`, and the importer imports it rather than
keeping a copy — so what follows is the vocabulary the engine honours. Every token in it is read
somewhere under `engine/`; `test/capability-vocabulary.test.js` is what keeps that true. Three
tokens are still declared without a reader — `dhcp-client`, `firewall` and `wireless` — and that
test names them as pending decisions (#1526) rather than letting them pass for behaviour.

| capability | means |
|---|---|
| `l2-forward` | bridges, has a MAC table, forwards frames |
| `l3-forward` | routes between subnets |
| `nat` | rewrites source addresses on egress |
| `firewall` | filters and drops by policy |
| `dhcp-server` / `dhcp-client` | hands out leases / asks for one |
| `wireless` | has radios and can associate clients |
| `cli` | has a command line |
| `http-server` | serves a management UI |
| `host` | is an endpoint: it can originate and terminate traffic |
| `poe-pse` | can source power on its ports |
| `poe-pd` | is powered by PoE |

A token that is not in that list is **kept**, exactly as the source declared it, and named in
the run. The Aruba 2540 from the top of this page, fed back through `scripts/import-devices.js`
as a one-spec batch against an empty catalogue, prints:

```
1 spec(s) had warnings (still imported):
  - aruba/2540-48g-poe-4sfp-plus-jl357a
      capability "802.3af" is not one of the 12 capabilities engine/device.js implements; kept as declared, so the simulator ignores it
      capability "802.3at" is not one of the 12 capabilities engine/device.js implements; kept as declared, so the simulator ignores it
```

Kept, because the spec is a record of the hardware and a token the datasheet declares is a fact
— dropping it is data loss, and it used to happen without a word (#1522). Named, because the
engine will not honour it and the run must not call that clean. `802.3af`, `802.3at`, `802.3bt`,
`poe-injector` and `passive-poe` are in this class today: real power facts with no behaviour
behind them. `midspan` is not one of them: the boxes that call themselves one carry the word in
a `role` array, which this check never reads. `vlan`, `lacp` and `stp` joined them (#1526): 255
specs state 802.1Q, LACP or STP today because their datasheets do, but the engine runs VLANs,
LAGs and spanning tree on any `l2-forward` box, so the token is a hardware fact rather than
behaviour — gating the features on it would have switched VLANs off for almost the whole catalogue. If one of these
should grant behaviour, it belongs in `CAPABILITIES` and in the code that branches on it, not
in a second list here.

A capability that is not in that list but is within edit distance 2 of one is refused with
`capability "x" looks like a typo of "y"` rather than silently dropped, because a misspelt
capability would otherwise make a device quietly less capable than its datasheet.

### What a capability stops you doing

A capability is not a label: the data plane honours it, and the console refuses configuration the box could not
carry out. A device that cannot forward is not given a route, one without `nat` cannot hold a NAT table, one
without `dhcp-server` cannot create a pool, and one that is not a router cannot join a VRRP group:

```
Router> enable
Router# configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
Router(config)# ip dhcp pool p1              ! on a Raspberry Pi
% Raspberry Pi 5 SBC-d1 cannot serve DHCP: it has no dhcp-server capability
```

The gate is on the *command*, not the file: a hand-edited topology that gives a media converter a static route still
loads, and `show running-config` still prints it — the printer never drops a configured value. What changes is that
the console will not *create* one, so the "created / added / enabled" sentence and the hardware agree.

| command | capability | refused when absent |
|---|---|---|
| `ip route <dest> <mask> <gw>` | `l3-forward` | cannot install a route |
| `ospf router-id` / `ospf area` | `l3-forward` | cannot run OSPF |
| `ip nat pool` / `ip nat inside source …` | `nat` | cannot translate addresses |
| `ip dhcp pool <name>` | `dhcp-server` | cannot serve DHCP |
| `vrrp <group> ip <address>` | `l3-forward` | cannot run a VRRP group |
| `ipv6 nd ra …` | `l3-forward` | cannot advertise |
| `switchport …` / `no switchport` | `l2-forward` | cannot switch frames |
| `channel-group <n> mode …` | `l2-forward` | cannot bundle ports into a LAG |

The L2 rows are the mirror image of the others, and they close a disagreement the printer had already noticed:
`show interfaces` has never printed a `switchport:` line for a device without `l2-forward`, because "the capability
is what makes a port a switchport" — while the console happily answered `Switchport mode trunk on Gi0` for a router
and stored it where nothing would read it. One of the two had to give, and the printer was right.

A router is told what to do instead (`this port routes: use \`ip address <address> <mask>\``). A host is not: it does
not route either, and "this port routes" would be a second wrong statement in the same sentence.

## Interfaces

Two ways to write them. Both end up as the same list.

**Explicit** — for anything irregular:

```json
"interfaces": [
  { "name": "ge1",  "type": "ethernet", "connector": "rj45", "speed": "1G" },
  { "name": "sfp1", "type": "ethernet", "connector": "sfp+", "speed": "10G", "speedCaps": [1000, 10000] }
]
```

**Templated** — for `24 x 1G`:

```json
"portTemplate": { "count": 24, "prefix": "ge", "type": "ethernet", "connector": "rj45", "speed": "1G" }
```

`count` is 1..512, `prefix` must be non-empty, and the expansion must produce at least one port.

`prefix` carries the chassis and `start` carries the numbering — `start` is a **number**, not the first name:

```json
"portTemplate": { "prefix": "Gi1/0/", "start": 1, "count": 24, "type": "ethernet", "connector": "rj45", "speed": "1G" }
```

names `Gi1/0/1` .. `Gi1/0/24`. Writing the whole first name in `start` (`{ "prefix": "Gi", "start": "1/0/1" }`) is
refused rather than obeyed: the expander used to *add* it, which produced `Gi1/0/10` .. `Gi1/0/13` — plausible port
names that run past the end of the box, with every address, VLAN and cable attached to a port that does not exist.

The 1..512 range is **enforced** — by `portCountProblem()` in `devices/registry.js`, which the loader and the
expander both call. It used to be a sentence in this file and nothing else: the loader accepted any positive whole
number, and `count: 1000000` asked it for a million ports while `count: Infinity` (which is a positive whole number
as far as `Math.floor(n) === n` is concerned) asked for infinitely many, so building the catalogue never returned.
The expander now refuses a count it cannot honour instead of trying: a spec that arrives from a hand-edited saved
board never passes the loader, so the rule lives in the one function both doors use.

`prefix` and `start` are enforced the same way and in the same place (`portPrefixProblem()` and `portStartProblem()`,
called by the loader and by the expander). They used to be checked **only** by the loader, and the expander did
arithmetic on whatever arrived: prefix `5` with start `1` named its ports `6`, `7`, `8`, and a slashed start ran the
numbering off the end of the chassis. Every door that builds a device without reading a file — the importer
generating a template from observed names, `addDevice()`, an audit — went through the expander.

| field | rule |
|---|---|
| `name` | required, unique in the spec. Two ports called `ge1` are an error, not a typo to fix silently — `loadCatalog()` refuses the whole spec and says which name clashed (see *What the loader refuses* below). |
| `type` | `ethernet` `wireless` `console` `coax` `dsl` `adsl` `vdsl` `powerline` `plc` `mains` `pon`, and `serial` - a synchronous serial data port, which is not copper. `serial`, `v35` and `smart-serial` all infer the one **V.35** cage, which carries a single medium and offers no choice of one (`engine/media.js:870`, `:397`, `:554`); `clock rate <bps>` is what makes that end the DCE. It is a data port, not the serial console the section below keeps in `notes` - `devices/cisco/2811.json` wires two of them as `Se0/0/0` and `Se0/0/1`. |
| `speed` | `8M` `24M` `50M` `100M` `200M` `300M` `1G` `2.5G` `5G` `8G` `10G` `16G` `25G` `32G` `40G` `64G` `100G` `200G` `400G`. Wireless speeds are the same vocabulary plus the `600M`-style form. A serial port is clocked rather than negotiated, so its ladder starts below a megabit - `64k` `128k` `256k` `512k`, then `1.024M` `1.544M` `2.048M` `4M` `8M` - and stops at the rate the port itself declares (`engine/media.js:716`), which is why the 2811 states `1.544M` - a T1 line, not a typo. |
| `bands` | the bands a radio actually carries, one entry per band: `["2.4"]`, `["5"]`, `["2.4","5"]`, `["6"]`. `band` is the single-value form. Only meaningful on `type: wireless`; without it the band set is inferred from `speed` - a rate gives a generation, and a generation gives its whole band set, 6 GHz included on every 802.11ax part - so a single-band radio declares it (see `devices/ubiquiti/udr.json`, and `test/mikrotik-haxd-radio-bands.test.js` for the census, and `test/mikrotik-lhg-radio-bands.test.js` for the single-band CPEs where the rate alone pointed at the wrong band). |
| `connector` | free-form and preserved: `rj45`, `sfp`, `sfp+`, `qsfp+`, `qsfp28`, `qsfp56`, `qsfpdd`, `lc`, `sc`, `usb`, … |
| `speedCaps` | the rates the cage actually accepts, as Mbps. A `sfp+` that also takes 1G is `[1000, 10000]`. |
| `poeIn` | watts this port draws, as a **number** — 12.95 and 25.5 are different devices, so `true` is wrong — or `false` for a socket that is **not** a powered device (see below). |
| `poeOut` | `true` when this port sources power, or the wattage the socket can source (15.4 / 30 / 60 / 90). A number below 60 W is a **ceiling**: `Simulator.computePoe()` bills a powered device at `min(poeIn, poeOut)`, because a 15.4 W 802.3af port cannot hand out 21 W whatever the device's inlet says (research/poe-port-class-ceiling.md); 802.3bt's 60/90 W class/type rules are not modelled, so those ports keep the plain bill. `true` states no wattage, and a port whose 15.4 W the engine inferred (`poeOutDeclared: false`) was never told one either, so no ceiling is applied to those two. |
| `poeOutClass` | the class this port sources, in the vendor's words: `PoE` (802.3af), `PoE+` (802.3at), `PoE++` (802.3bt Type 3), `PoE+++` (Type 4) or `passive` - a fixed-voltage vendor class (24/27/54 V), not an IEEE standard. Kept verbatim; nothing in the engine reads it (see below). |
| `cage`, `comboWith`, `comboRole`, `dualRole` | preserved verbatim; they describe shared cages and switchable ports. |

Anything unrecognised on an interface is **preserved**, not dropped: a field a later version of
the engine learns to read is better kept than lost at import time.

`poeIn: false` is a claim, not a silence, and the engine reads it as one. `derivePortHardware()`
copies the value through untouched (`engine/media.js:1098`), and the device-wide guess fires only on
a socket whose `poeIn` is still `null` (`:1122-1124`) — so a mains-supplied box that `isPoePd()`
matches on its model (`:1174`) keeps its sockets empty instead of claiming 12.95 W on each. The
allocation loop skips such a socket for the same reason (`engine/simulator.js:3073`). 138 specs spell
960 sockets this way, counted over `devices/` on 2026-12-09 with the MikroTik inlet rows — the five RB924
KNOT sheets and the GPERx6 among them — the two Catalyst 9800 sheets, the six airMAX ac inlets
below, the U6 Mesh Pro's second socket and the five TP-Link wall plates. 56 Ubiquiti
sheets hold 672, the seven cold sockets of `devices/ubiquiti/us-8.json` among them. The groups behind
that number: seventeen switches that switch but do not accept power
(`devices/ubiquiti/ecs-48s.json` alone spells 49, the five 48-port
sheets 48 apiece, `ecs-24s` 25 and the seven 24-port sheets 168, the Pro Max 16 its 16, the
EdgeSwitch 18X 15, the industrial DIN 8 its 8 — 521 in all) and 107 on the UDM/UCG/UDR/UX/UXG
gateways and the EdgeRouters — the EdgeRouter 12's nine copper sockets among them, since #1737 moved
its inlet to `eth0` (20 W) and left `eth1`–`eth9` `false` — and eight on the Flex 2.5G's 2.5G bank,
whose one inlet is the 14 W PoE+ on its 10G uplink (#1740), and four on
`devices/ubiquiti/u6-enterprise-iw.json`, an in-wall access point whose datasheet
names one data-in socket (21 W, excluding PoE output) and four data-out sockets that its own
built-in switch feeds - the four now say `poeIn: false` where the guess had them drawing 51.8 W
between them, and four on `devices/ubiquiti/u6-iw.json`, the U6 In-Wall whose one inlet `eth0`
draws the printed 13.5 W beside four cold `eth1`–`eth4` ports (#1866), and six on the other three
in-wall APs: `devices/ubiquiti/uap-ac-iw.json`'s one `Data` socket, `devices/ubiquiti/uap-iw-hd.json`'s LAN 2-4
and `devices/ubiquiti/u7-iw.json`'s `eth1`/`eth2`. The three had been asking for 38.85 W, 64.75 W
and 38.9 W of PD load on boxes whose own figures are 7, 11 and 13 W - 142.5 W between them, now 31 -
and each now carries its published draw on the one socket a cable can feed.
The two older ones also name their passthrough socket:
Ubiquiti's Quick Start Guides print "PoE Out + LAN 1 ... The maximum PoE passthrough output is
12W" (and on the AC In-Wall the same sentence over "PoE Out + Data"), so `eth1` is a 12 W PSE port
in both files, `poeOutClass` `PoE`, with `poe.passthrough: true` and no `budgetW` - the watts are
the upstream switch's, and the guides require 802.3at input to pass them on. `devices/ubiquiti/us-8.json` is the third passthrough: the datasheet names port 1 the inlet and port 8 the outlet - "PoE In Interface (Port 1) PoE Mode 1: 802.3af/at", "PoE Out Interface (Port 8) ... PoE Mode 2: Passive 48V", "48V passive PoE passthrough is supported on port 8" - and caps it with "Port 8 can deliver up to 12W ... (If the power source is 802.3af PoE, then the PoE output budget will be less than 12W)", while the Quick Start Guide adds that the output is off by default and needs 24 W of input. So `eth0` draws the printed 12 W, `eth1`-`eth6` are `false`, and `eth7` is the one PSE port - `poeOut` 12, `poeOutClass` `passive`, `poe.passthrough: true` and no `budgetW` - where the `/unifi/` label had asked a PSE for 103.6 W and left the outlet a socket nothing could negotiate with. Five more are the
WiFi 5 AC access points whose second GbE socket only bridges: `devices/ubiquiti/uap-ac-pro.json`,
`uap-ac-m-pro.json`, `uap-ac-mesh-pro.json`, `uap-ac-hd.json` and `uap-ac-shd.json`, one cold
socket each - Ubiquiti labels the powered socket `Main` and the other `Secondary`, "used for
bridging", and prints no PoE row for it. Each Main socket now draws the printed maximum (9, 9,
9, 17 and 20 W) where all five had asked for 25.9 W, two 12.95 W guesses apiece. Those groups add to
655; the last seventeen are the four sheets repaired below whose cold sockets had no group of their
own - the seven of `devices/ubiquiti/us-8.json`, four apiece beside the inlet on
`devices/ubiquiti/usw-flex-mini.json` and `usw-flex-xg.json`, the U6 Mesh Pro's silent second socket
and the NanoBeam Gen2's passthrough `eth1`. Sixty-four MikroTik
sheets hold 245 - the 45 sheets and 209 sockets first counted here, plus the 13 sheets and 29 sockets
the later inlet repairs made cold (four apiece on the 2025 hEX S, the hAP be lite and the three hAP ax
lite/ax S boards, two on the RB953GS-5HnT-RP and one on each of the seven wAP boards), plus the six
sheets and seven sockets the inlet repairs of 2026-12-08 made cold - the five RB924 KNOT sheets at one
data socket each (#1999, `ether2` is not an inlet) and the GPERx6 at two (#1990, `eth2`/`eth3`): the
twelve copper sockets of `devices/mikrotik/rb1100dx4.json` beside the one inlet its manual names
(`eth13`, 25.5 W), five apiece on fifteen Chateau/d53g/s53ug sheets that declare no inlet on any
port, and 38 on the five single-inlet boards - every socket beside the inlet, five of them the
passive PoE-out ports (`eth10`, `eth8` on the L009, `eth5` on the RB450) that cannot be fed
either. Those five had been drawing 12.95 W on every copper socket: `rb4011igs-5hacq2hnd-in.json`
asked for 103.6 W on a 23 W board, `rb2011uias-2hnd.json` and `-in.json` for 103.6 W apiece on 6 W
and 11 W boards, `l009uigs-2haxd-in.json` for 77.7 W on 14 W, and `rb450gx4.json` for 64.75 W on
5 W - 453.25 W between them, now 59 W, and two of the five print `PoE in Passive PoE` and will
not run from the 802.3af injector the guess assumed. Ten more are the hAP and wsAP home boxes:
`eth1` is the inlet each manual names and 37 sockets beside it are cold - the hAP lite, the hAP
lite TC and the hAP mini have no PoE at all (microUSB power only, 3.5 W boards the guess had
drawing power on 11 sockets), and the seven with an inlet ask 7, 8, 8, 17, 16, 12 and 6 W (74 W)
where the seven inlet sockets spelled the schema-illegal `poeIn: true` and the 37 beside them
were guessed at 12.95 W apiece (479.15 W).
Four more are the OmniTIK outdoor APs, where `eth1` is the passive-PoE inlet the quick guides name
and the product page confirms by leaving it out of the PoE-out list: 11, 11, 14 and 18 W on the four
inlets, two of which spelled `poeIn: true`, against 18 silent sockets guessed at 12.95 W apiece
(233.1 W). The 16 sockets beside those inlets say `false`, and eight of them source power - a PSE
port on the OmniTIK 5 PoE and the 5 PoE ac is Ether2-Ether5 and cannot be fed at the same time.
Two more are the CRS "-IN" switches that accept power and source none: `devices/mikrotik/crs210-8g-2s-in.json`
naming `eth1` at 13 W (passive 10-57 V, 802.3af/at - "PoE in: 10-57V on Ether1" on the datasheet) and
`devices/mikrotik/crs304-4xg-in.json` naming its `eth5` MGMT/BOOT port at 21 W (802.3af/at, 36-57 V),
which is the fifth socket and not the first: eleven sockets beside them are cold, and the two had been
asking for 168.35 W on boards that take 34.
Four more are the cAP two-port boards, whose `eth2` is the passive PoE-out port the vendor's table
names, not a second inlet: `devices/mikrotik/rbcapgi-5acd2nd.json`,
`devices/mikrotik/rbcapgi-5acd2nd-xl.json`, `devices/mikrotik/capgi-5haxd2haxd.json` and
`devices/mikrotik/capgi-5haxd2haxd-eg12-ea.json` each say `poeIn: false` there now, where the
silent socket had been drawing the 12.95 W 802.3af guess on a port that cannot be fed (#1786).
One Aruba sheet holds 7: `devices/aruba/instant-on-1830-8g.json`, the 1830 8G whose port 1 is
the 802.3af Class 3 PD inlet that HPE's own table prints as "8; Class 3 PD (port 1)" - 12.95 W at
the PD, which the vendor rounds to "13W max Class 3 PD" - beside seven cold sockets the guess had
drawing 12.95 W apiece, 103.6 W on an 8.09 W switch.
Nine Peplink sheets hold 19: the LAN ports beside the one PoE inlet seven routers do have
(`devices/peplink/max-br1-ip55.json` draws its 18 W on `wan1` and declares `lan1`/`lan2` unpowered)
and both AP One access points, whose sheets name one inlet apiece (#1773) -
`devices/peplink/ap-one-flex.json` powers `eth0` at 22 W, leaves `eth1` data-only and makes LAN 2 a
passthrough PSE socket, and `devices/peplink/ap-one-rugged.json` draws its 13 W on `eth0` beside two
cold sockets - and
`devices/radwin/radwin-5000-jet.json` the last one. `test/ubiquiti-usw-ac-nonpoe.test.js` pins the
older family socket by socket, `test/ubiquiti-nonpoe-gen1-campus-xg.test.js` the seven sheets #1721
took 12.95 W off (242 sockets that had been drawing 3,133.9 W),
`test/ubiquiti-standard24-industrial-nonpoe.test.js` the 32 sockets #1730 took 414.4 W off, USW-24's
24 and the industrial DIN 8's 8, `test/mikrotik-rb1100dx4-poe-in.test.js` the Dude's twelve
beside its `eth13` inlet, and `test/ubiquiti-er-12-poe-in.test.js` the ER-12's 20 W inlet against
the nine sockets it leaves cold (the device used to ask for 129.5 W), and
`test/ubiquiti-usw-flex-2-5g-8-poe-in.test.js` the Flex 2.5G's 14 W uplink inlet beside the eight
sockets it leaves cold (the device used to ask for 116.55 W), and
`test/mikrotik-one-inlet-routers.test.js` the five single-inlet MikroTik boards above, socket by
socket, against a real PSE, and `test/mikrotik-crs-in-inlets.test.js` the two CRS switches whose inlet
is `eth1` on one board and `eth5` on the other.
`test/aruba-instant-on-1830-8g-inlet.test.js` pins the 1830 8G's one inlet against its seven
cold sockets, port 1 `12.95` and the rest `false`.
`test/ubiquiti-in-wall-inlets.test.js` pins the three in-wall APs above socket by socket, the two
12 W passthrough sockets, and a real 95 W PSE that bills 11 W for the In-Wall HD instead of 64.75.
Eleven RouterBOARD 911 sheets name one copper socket apiece and now state its watts: the ten
that spelled `poeIn: true` and `devices/mikrotik/rb911g-2hpnd-12s.json` (mANTBox 2 12s), which
spelled nothing and took the 12.95 W 802.3af guess on a passive 10-28 V input. The figures are
4, 5, 7, 7, 10, 11, 12, 11.5, 10.5, 12 and 11 W - 101 W between them, where the eleven had asked
for 22.95 W. A boolean is not a wattage: `numOrNull()` answers 0 for it, and the allocator reads
the port's `true` as a draw and charges the PSE one watt per inlet. The twelve SXT sheets #1782
repaired had the same fault: eleven spelled the boolean and the twelfth,
`devices/mikrotik/rbsxtg-5hpacd.json` (SXT 5 ac), spelled nothing and took the 12.95 W 802.3af
guess - 23.95 W between them where mikrotik.com's power rows add to 121 W (8, 11, 7, 11, 7, 12, 12,
12, 11, 11, 14 and 5). The six cAP sheets were the same fault, and one of them worse: five spelled the boolean and
`devices/mikrotik/capgi-5haxd2haxd.json` (cAP ax) spelled no `poeIn` at all, so its `eth1` inherited
the 12.95 W 802.3af guess - 56.8 W of demand across the family where mikrotik.com's board rows add
to 55 W (4, 4, 12, 11, 11 and 13). The four two-port boards also had a silent `eth2` drawing the
same guessed 12.95 W on the port the vendor's table calls the passive PoE-out side; it now says
`poeIn: false`. Each inlet states the printed ceiling *without attachments* - the larger row is the
board plus a PD on `eth2`, and that PD is billed to the box's own budget, so recording it on the
inlet would charge the upstream PSE twice for one passthrough.

Twenty-one wAP sheets were the next layer of the same fault, and the first family whose repair *raised*
the demand: nine spelled `poeIn: true` (wAP, wAP BE, both wAP ac, wAP ac BE, wAP R, wAP 4G kit, wAP LTE
kit, wAP LTE kit US) and twelve spelled nothing, so every copper socket of the family carried either one
watt of boolean or the 12.95 W 802.3af guess - 164.4 W of demand across 27 sockets, 18 of them a figure
no vendor printed. Each inlet now states the board ceiling from its own page (4, 4, 10, 10, 12, 12, 5, 11,
5, 10, 14, 14, 16, 6, 8, 8, 7, 7, 7, 8 and 8 W, 186 W between them), and the six two-port boards say
`poeIn: false` on `eth2`, the LAN socket whose table row names no PoE-out. The rise is the point: the
four 4G/LTE kits and the two older wAP ac boards really draw 12-16 W where the guess had understated
them, while the 60G AP falls from 12.95 to its printed 5 W. Where two vendor rows disagree - the LR8G
table prints 5 W and 9-30 V, its manual 7 W and 9-28 V - the inlet records the higher draw and the note
says which row came from where. `test/mikrotik-wap-poe-in.test.js` pins all 21 sheets socket by socket.

The twenty-second wAP sheet was the wAP LR8 kit (`devices/mikrotik/wap-lr8-kit.json`), and it was not
silent - it spelled `poeIn: 12.95`, the 802.3af class ceiling, so neither the boolean sweep nor the
silent-socket sweep caught it. Its `sourceUrl` was the **LR8G** page (`wap_lr8g_kit`) and it carried
that page's built-in GPS into its description, while the plain LR8 kit's own table - MikroTik's LoRa
brochure, page 3, product code `RBwAPR-2nD&R11e-LR8` - prints "PoE in Yes", "Supported input voltage
9 V - 30 V (Passive PoE)" and "Max power consumption 7 W" with no GPS row at all. The inlet now states
7 W, matching the LR8G/LR9/LR9G sheets already repaired, the false `802.3af` token is replaced by
`passive-poe`, the port is `eth1` as on every other wAP sheet, and the source is the brochure that
prints the rows. `test/mikrotik-wap-lr8-kit-inlet.test.js` pins the sheet, the 7 W the engine derives,
the PSE bill, and the 25.9 W the old figure asked for two kits.

Eight LHG sheets followed, and the repair raised their demand sixfold: every one of the family's single
inlets spelled the boolean, so a PSE with an LHG on the end was billed one watt where the dishes print
5-7 W. Each `eth1` now states its own page's ceiling (6, 7, 7, 6, 5, 6, 6 and 6 W, 49 W between them,
8 W of demand before). The three dish boards are passive PoE only - 11-30 V on the LHG 5, 10-28 V on both
HP5s - and now carry the `poe-pd` their "PoE in Passive PoE" row already described; the LHG R and its
three LTE kits take 802.3af/at at 12-57 V, and a kit's 5-6 W is the whole kit as shipped, so the modem
this catalogue models as `lte1` draws inside that figure - which is why the LTE6 kit does not add its
card's watts on top the way the wAP ac LTE6 kit's 16 W does. `test/mikrotik-lhg-poe-in.test.js` pins
all eight, socket by socket and at the PSE.

Four Groove sheets came next - the smallest outdoor RouterBOARD - and each one's single inlet spelled
the boolean too: 4 W of demand across the family where its own pages print 22 W. The two 802.11n boards
(Groove 52, GrooveA 52) now state 6 W at 9-30 V passive PoE and the two 802.11ac boards (Groove 52 ac,
GrooveA 52 ac) state 5 W at 10-30 V, all four carrying the `poe-pd` their "PoE in Passive PoE" row
describes. The Groove-series manual prints a wider "8-30 V Passive PoE" in its quickstart; each sheet
records the product table's own voltage row and says so.
`test/mikrotik-groove-poe-in.test.js` pins all four, socket by socket and at the PSE.

Four Metal sheets came after them, and every one's single inlet spelled the boolean too: 4 W of demand
across the family where its own pages print 45.4 W. Metal 2 now states 13.8 W, Metal 5 10.6 W, Metal 9
10 W (passive 8-32 V, the 900 MHz board's own row) and Metal 52 ac 11 W, the other three at 10-30 V -
each carrying the `poe-pd` its "PoE in Passive PoE" row describes. Metal 52 ac's product table does not
reach the page's text layer, so its brochure PDF
(https://cdn.mikrotik.com/web-assets/product_files/metal_52_ac_190120.pdf) and the RouterOS
`metal-52-ac` manual were read instead, and the sheet's note says which page printed which row.
`test/mikrotik-metal-poe-in.test.js` pins all four, socket by socket and at the PSE.

Seven RouterBOARD 921/922 sheets came next - the mANTBox pair and the five NetMetal enclosures - and every
one's single inlet spelled the boolean too: 7 W of demand across the family where its own product tables
print 123 W. mANTBox 15s and mANTBox 19s now state 13 W at 12-28 V, NetMetal 5SHP 17 W, NetMetal 5SHP
triple 21 W, NetMetal 5 19 W, RB922UAGS-5HPacD 17 W and NetMetal 5 triple 23 W, the last five at 8-30 V -
each carrying the `poe-pd` its "PoE in Passive PoE" row describes. NetMetal 5SHP triple prints two
ceilings, 25 W with an attachment in its miniPCI-e slot and 21 W without, and the inlet records the
second: the sheet models the board as shipped, with an empty slot, and a card the box does not carry is
not a draw the upstream PSE should pay for. That is the one number in this family that falls - by 4 W,
from the 25 W the sheet had quoted - where the other six rise. `devices/mikrotik/RB921GS-5HPacD-15S.json` had
also spelled no connector on its `SFP1`, so a copper census counted the cage as a second RJ45 socket;
it says `sfp` now, which is what the page's own "SFP ports 1" row describes.
`test/mikrotik-rb921-922-poe-in.test.js` pins all seven, socket by socket and at the PSE.

Four RouterBOARD 912 sheets came next - the bare RB912UAG boards and the two BaseBox enclosures - and
every one's single inlet spelled the boolean too: 4 W of demand across the family where its own product
tables print 47.5 W. RB912UAG-2HPnD now states 13.5 W and RB912UAG-5HPnD 12 W, both at 8-30 V, and the
enclosures say 10 W (BaseBox 2) and 12 W (BaseBox 5) at the same 8-30 V - each carrying the `poe-pd` its
"PoE in Passive PoE" row describes. The two bare boards print two DC inputs, "DC jack, PoE-IN", which is
a second way in rather than a second socket, so `eth1` is still the only drawing copper port; the
enclosures print one, "1 (PoE-IN)". BaseBox 2's page carries the "Discontinued" badge and its
description now says so. `test/mikrotik-rb912-poe-in.test.js` pins all four, socket by socket and at the PSE.

Eight MikroTik dish CPEs came next - DynaDish 5 and 6, DISC Lite5 and Lite5 ac, LDF 2, 5, 5 ac and the
LDF LTE6 kit - and there the defect had two shapes: three sheets spelled the boolean and five spelled no
`poeIn` at all, so the inference had its way on the silent ones. Measured with the Aruba 370 W PSE, the
eight asked 67.75 W: one watt on each boolean and 12.95 W of 802.3af inference on each silent socket.
Every one of the eight product tables prints "Number of DC inputs 1 (PoE-IN)" - no DC jack beside it -
so the method-and-voltage row can mean only the single copper socket, and no first-port convention is
needed: 9 W (DynaDish 5), 10 W (DynaDish 6), 6 W (DISC Lite5), 7 W (DISC Lite5 ac), 7 W (LDF 2), 6 W
(LDF 5), 8 W (LDF 5 ac) and 6 W (LDF LTE6 kit), 59 W for the family. The two inlets that negotiate
(DynaDish 5 at 802.3af/at 11-60 V, the LTE6 kit at 12-57 V) carry `802.3af` and `802.3at`; the six passive
ones keep `passive-poe`. Four pages carry the "Discontinued" badge (both DynaDish and both DISC sheets)
and those descriptions now say so. `test/mikrotik-dish-poe-in.test.js` pins all eight, socket by socket
and at the PSE.

The two ATL outdoor CPEs went next - the ATL LTE18 kit (ATLGM&EG18-EA) and the ATL 5G R16
(ATLGM&RG520F-EU) - where the sheet had the method right and the wattage wrong: both already
carried `poe-pd`, `802.3af` and `802.3at` from their "PoE in 802.3af/at" row, and both still spelled
`poeIn: true`, so the PSE was billed one watt. Their tables print one inlet each, "Number of DC
inputs 1 (PoE-IN)", and the 5G page goes further, naming the port population in "Number of 1G
Ethernet ports with Reverse PoE (PoE-in) 1", so no first-port convention is involved. The printed
ceilings - 8 W at 12-57 V and 10 W at 12-56 V, with the attachments row agreeing on both - are the
whole kit, the LTE/5G modem included, which each sheet models as `lte1`; the modem draws inside the
figure, not on top of it. Against the Aruba 370 W PSE the pair asked 2 W and now ask 18 W.
`test/mikrotik-atl-poe-in.test.js` pins both, socket by socket and at the PSE.

The mAP pair came next - the mAP and the mAP lite - and both sheets already carried `poe-pd`,
`802.3af` and `802.3at` from their "PoE in 802.3af/at" row while both still spelled `poeIn: true`,
so the PSE was billed one watt apiece. Here the DC-input row does not settle the port: the mAP
counts three ways in, "Number of DC inputs 3 (DC jack, PoE-IN, MicroUSB)", and the lite two,
"2 (PoE-IN, MicroUSB)". What settles it is the vendor's own PoE-out row on the mAP - "PoE-out
ports Ether2" - which names the one copper socket that sources, leaving `eth1` as the one that
draws; the lite has one copper socket at all. Neither table prints a "without attachments" row,
so the ceilings are board figures: 5 W at 12-57 V for the mAP and 3.5 W at 10-60 V for the lite,
with the mAP's 0.5 A PoE-out budget spent on the far end rather than inside its inlet. Against
the Aruba 370 W PSE the pair asked 2 W and now ask 8.5 W. `test/mikrotik-map-poe-in.test.js` pins
both, socket by socket and at the PSE.

The PowerBeam 5AC Gen 2 (`devices/ubiquiti/pbe-5ac-gen2.json`) was the last non-MikroTik boolean, and it
was wrong in two ways at once. Its inlet was `poeIn: true` - one watt to the allocator - where the
datasheet prints "Max. Power Consumption 8.5W"; and the sheet had no PoE capability token at all, even
though its own note already said "passive PoE on pairs 4,5+/7,8-". The datasheet and quick start guide
(read 2026-12-07) print "Power Method Passive PoE (Pairs 4, 5+; 7, 8 Return)", "Power Supply 24V, 0.5A
Gigabit PoE Adapter (Included)" and "Supported Voltage Range 20 to 26VDC", so the sheet now carries
`passive-poe` and neither `802.3af`/`802.3at` nor `poe-pd`: 24 V on the spare pairs is not the standard,
and a standard PSE does not feed this radio. `test/ubiquiti-powerbeam-poe-in.test.js` pins the draw, the
capability set and the 8.5 W the PSE is billed. It also pins one **known gap**: the allocator has no
passive-versus-802.3af rule, so an 802.3af-only PSE is still shown powering this passive-only inlet -
a property of the engine, not a claim of the sheet.

The same ceiling sat on the six airMAX ac 5 GHz sheets beside it, and one of them had no figure at all.
`devices/ubiquiti/lbe-5ac-gen2.json`, `lbe-5ac-xr.json`, `nbe-5ac-gen2.json`, `pbe-5ac-400.json` and
`rp-5ac-gen2.json` each spelled the inherited `poeIn: 12.95` - the 802.3af Class 3 allotment - while
Ubiquiti prints 7 W, 7 W, 8.5 W, 8 W and 9.5 W for them, and `devices/ubiquiti/loco5ac.json` spelled no
`poeIn` at all, so the device-wide guess put the same 12.95 W on its one jack. All six are 24 V
spare-pair boxes: the datasheets and tech-spec tables (read 2026-12-07) print "Power Method Passive PoE
2-pair (4, 5+; 7, 8 return)" with 18-27 V windows, and none negotiates, so none gains `poe-pd` or an
802.3 class - they keep `passive-poe` alone, which the five that lacked it now declare. The NanoBeam
Gen2 also had its second socket missing: the guide prints "(2) 10/100/1000 Ethernet Ports" with "PoE
Passthrough - 24V Passive PoE Out", so `eth1` is now a `false` socket that sources the inlet supply -
`poeOut: true`, `poeOutClass` `passive`, `poe.passthrough: true` and no `budgetW`, since Ubiquiti prints
no output wattage and the watts are the 24 V adapter's. Five LiteBeams now fit an EdgeSwitch XP 10 on
35 W where the ceiling allowed four; `test/ubiquiti-airmax-ac-inlets.test.js` pins all six, and
`test/uisp-r-poe.test.js`, `test/edgepoint-poe.test.js` and `test/ep-s16-poe.test.js` re-pin the
12.95 W they had counted for the NanoBeam.

The UniFi Wi-Fi sheets carried the same ceiling, and there it was wrong in two different ways: as a
stand-in for a smaller printed draw, and as a stand-in for a socket that is not an inlet at all. `devices/ubiquiti/u6-pro.json` prints 13 W, `u6-mesh.json` 13 W (its datasheet
11.4 W, the page 13 W - the sheet carries the larger), `u6-mesh-pro.json` 9 W, `uap-flexhd.json` 10.5 W,
`uap-nanohd.json` 10.5 W and `uap-ac-mesh.json` 8.5 W, on the tech-spec pages and datasheets recorded in
each file (read 2026-12-07, all HTTP 200). Two findings sit behind that list. First, the U6 trio's
documents never name 802.3 at all - a grep for "802.3" over `dl.ui.com/ds/u6-pro_ds.pdf` and
`dl.ui.com/ds/u6-mesh_ds.pdf` returns nothing, and 13 W is above the 12.95 W an 802.3af PD may draw
anyway - so those three claim no class, no `poe-pd` and no `passive-poe`; the AC-era pair keeps the
`802.3af` their datasheets print. Second, `u6-mesh-pro.json` had a **silent** second socket: the page
prints "(2) GbE RJ45 ports" with one power row, so `eth1` is now `poeIn: false` where the device-wide
guess had put a second 12.95 W inlet on a 9 W box - the sheet declared 25.9 W of demand, and any later
cable into `eth1` would have been billed as a second inlet. `uap-ac-mesh.json` is the one inlet here that
takes two feeds: its datasheet's Power Method row reads "24V Passive PoE (Pairs 4, 5+; 7, 8 Return);
802.3af Alternative A (Pairs 1, 2+; 3, 6 Return)", so it now declares `passive-poe` beside `802.3af`
rather than telling an installer that the 24 V adapter in the box is not an option.
`test/ubiquiti-unifi-wifi-ap-draws.test.js` pins all six, and bills three U6 Mesh Pro at 27 W on a 32 W
OfficeConnect 1420 (at 12.95 W apiece only two fit) and four AC Mesh at 34 W on a US-8-60W (three at the
ceiling).

The outdoor CPE trio came next - the QRT 2, the SEXTANT G and the SXTsq Lite5 - three
integrated-antenna devices whose sheets each print one copper socket and a passive PoE inlet, no
802.3af/at claim anywhere, and each of which still spelled `poeIn: true`, so a PSE was billed one watt
apiece. The vendor material settles the port without a convention: the QRT 2's brochure says "Power
options PoE: 13-30V DC on Ether1 (Non 802.3af)" and "Max consumption 11W at 24V"; the SEXTANT G's
table says "Number of DC inputs 1 (PoE-IN)", "PoE in Passive PoE" at 10-28 V and 13.8 W; the SXTsq
Lite5's says "PoE in Yes" under "Supported input voltage 10 V - 30 V, passive PoE" and 6 W. Because
none negotiates - the QRT says Non 802.3af in as many words - none gains `poe-pd` or an 802.3 class,
and all three keep `passive-poe` alone. Against the Aruba 370 W PSE the trio asked 3 W and now ask
30.8 W. `test/mikrotik-qrt-sextant-sxtsq-poe-in.test.js` pins all three, socket by socket and at the
PSE.

No socket in the catalogue spells `poeIn: true` any more. The last seven are the RB411AR, RB411UAHR
and RB711-5Hn boards, the RB953GS-5HnT-RP, the Wire Cube Pro and the L11UG/L23UGSR pair, and each states
the figure its own page prints: 14 W, 5 W, 4.5 W, 25 W, 10 W, 6 W and 12 W - 76.5 W across the seven where
the boolean asked their PSEs for 1 W apiece, on top of the trio's 30.8 W above. RB411UAHR and RB711-5Hn
print no consumption row on their product page, so theirs come from the brochure each page links ("Up to
5W with wireless at full activity"; "Up to 4.5W at 18V full load (0.245A)"). Two of the seven print a split,
"Max power consumption 15 W" beside "without attachments 6 W" (25 W / 12 W on the L23UGSR), and the inlet
records the second: a miniPCIe or USB accessory the sheet does not model is not a draw the upstream PSE
should pay for, the rule the cAP ax sheet already follows. The RB953GS-5HnT-RP also spells `poeIn: false`
on `eth2`/`eth3`: with one inlet and three copper sockets, the category-wide PD guess had been filling the
other two with 12.95 W of 802.3af demand (measured 2026-12-07 on that board: 25, 12.95, 12.95). The Cube
Pro is the one standards inlet: its "PoE in 802.3af/at" row is now carried in full. The fifteen tests
that ratchet the census - the nine `test/mikrotik-*-poe-in` suites that predate the dish family, plus
`test/mikrotik-dish-poe-in.test.js`, `test/mikrotik-atl-poe-in.test.js`, `test/mikrotik-map-poe-in.test.js`,
`test/ubiquiti-powerbeam-poe-in.test.js`, `test/mikrotik-qrt-sextant-sxtsq-poe-in.test.js` and
`test/mikrotik-routerboard-poe-in.test.js`, and `test/mikrotik-2025-hex-hap-poe.test.js` below - now
assert zero, the floor rather than a ceiling.

Two Ubiquiti desk switches came next - the USW-Flex-Mini and the USW-Flex-XG - where no socket spelled
`poeIn` at all and the `/unifi/` label did the rest: five 12.95 W 802.3af guesses apiece, 64.75 W per
box on hardware whose sheets print 2.5 W and 25 W. Neither sheet prints a PoE-out row, a `poe-pse`
claim or a budget, so the four sockets beside the inlet say `poeIn: false` and the inlet is the only
socket that draws. Which socket: the Mini's Quick Start Guide
(https://dl.ui.com/qsg/USW-Flex-Mini/USW-Flex-Mini_EN.html, read 2026-12-07) lists the front panel as
"PoE In Port ... 802.3af/at PoE input" and then "Ports 2 - 5 ... Ethernet connections", so the inlet is
Port 1 (`eth0`); the XG datasheet (https://dl.ui.com/ds/usw-flex-xg_ds.pdf) prints "(1) PoE input and
(4) 10GbE Ethernet ports" beside "Networking Interfaces (1) 10/100/1000 Mbps RJ45 Ethernet / (4)
100/1,000/2,500/5,000/10,000 Mbps RJ45 Ethernet", and the box has exactly one 1G socket, so `eth0` is
the inlet there too. The Mini draws its published 2.5 W and carries `802.3af` and `802.3at`; the XG
draws 25 W and carries `802.3at` alone, because its row prints 50-57 V, the PoE+ range, not the 44-57 V
an af claim would need. Against the Aruba 370 W PSE the pair asked 129.5 W and now ask 27.5 W.
`test/ubiquiti-flex-desk-poe-in.test.js` pins both, socket by socket and at a real PSE.

Two RB5009 PoE boards came next, and they invert the pattern: MikroTik puts PoE-in *and* PoE-out on all eight
Ethernet sockets of both, so the guess had the direction right and the wattage wrong - and the sheet that
carried the capability had no PSE side at all. `devices/mikrotik/rb5009upr-s-out.json` claimed `poe-pd` and
`poe-pse` but spelt no per-port field: `isPoePd()` filled all eight copper sockets with 12.95 W (103.6 W of
demand on a 15 W board), while `isPoePse()` answered false because the box is a router and the rule that lets a
switch's whole port population source power deliberately stops there - so the eight 25 W ports under
its 130 W envelope sourced nothing. `devices/mikrotik/rb5009upr-s-in.json` claimed neither capability and spelt nothing,
so it was a plain router that could neither take power nor give it. Both pages print the same rows -
"PoE in 802.3af/at", "PoE in input Voltage 24-57 V", "PoE-out ports Ether1-Ether8", "PoE out 802.3af/at",
"Total output power 130" - and the IN page adds "PoE in 802.3af/at (ether1), Mode B (ether2-ether8)" beside
the footnote "*802.3af/at PoE-In only on Ether1!", while the OUT page settles the count in prose: "PoE-in and
PoE-out on all eight Ethernet ports" among "9 possible ways of powering" - the 2-pin terminal plus the eight
RJ45 sockets. Each socket now states 16 W in (IN) or 15 W in (OUT) and 25 W out with `poeOutClass: PoE+`, and
both sheets carry `poe.budgetW: 130`, the vendor's own "All the ports combined are limited to 130W"; the notes
record that the IN pack's 48V2A96W supply is 96 W and the OUT ships no supply at all, so neither figure is a
subtraction. The inferred census fell 444 -> 436 and the declared-PD count rose 333 -> 349 while the PSE census
went 428 -> 430; the SFP+ cage stays silent in both, because a fibre cage carries no watts. Because both roles
share one socket, this is the one family where a port is a PD and a PSE at once rather than one or the other.
`test/mikrotik-rb5009-family-poe.test.js` pins both socket by socket, bills a CRS328 16 W and 15 W for one cable
instead of 103.6, and refuses the sixth 25 W load on the 130 W envelope.

The 2025 small boxes came next, and they split both ways. The hEX S (2025) - `devices/mikrotik/e60iugs.json`,
E60iUGS - claimed `poe-pd`, `poe-pse`, `passive-poe` and 802.3af/at but spelt no per-port field, so the guess
filled all five copper sockets with 12.95 W (64.75 W of demand on a board that prints 5 W without
attachments) while `isPoePse()` answered false for a router and the one socket the page names as an outlet,
Ether5, sourced nothing. The page is explicit both ways: "5x Gigabit Ethernet ports (including PoE Input on
port #1 and PoE Output on port #5), plus a 2.5 Gigabit SFP cage", "Max power consumption without attachments
5 W", "PoE in 802.3af/at", "PoE in input Voltage 18-57 V", "PoE-out ports Ether5", "PoE out Passive PoE
up to 57V", "Low voltage PoE-Out current limit 0.5 A", "Number of 1G Ethernet ports with PoE-out 1",
"SFP ports 1 (2.5G supported)" (https://mikrotik.com/product/hex_s_2025, read 2026-12-07). So `eth1`
states 5 W, `eth2`-`eth4` state `false`, and `eth5` is a passive outlet that is not a PD. No `budgetW`: the
vendor prints a per-port current limit and no total, and the box passes its 12-57 V input through, so the
sheet carries `poe.budgetUnknown` like the netPower sheets - and because `computePoe()` skips a zero budget,
the outlet is named on the port list rather than handed a watt ceiling nobody printed. The two hAP ax lite
sheets are the other direction: `devices/mikrotik/l41g-2axd.json` (L41G-2axD) and
`devices/mikrotik/l41g-2axd-fg621-ea.json` (L41G-2axD&FG621-EA) claim no PoE at all and print none - their
Powering blocks read "Number of DC inputs 1 (USB-C) (USB-C)", "Supported Voltage 5 V" and 8 W / 12 W, with
no PoE row anywhere (https://mikrotik.com/product/hap_ax_lite and .../hap_ax_lite_lte6, read 2026-12-07) -
but category `wireless` is enough for `isPoePd()`, so the guess was putting 51.8 W on each box's four
sockets. All four now say `poeIn: false` on each. Thirteen sockets that had been guessing state a figure
instead (5 + 4 + 4), and the PSE census rose 428 -> 431. The hAP ax S (E62iUGS-2axD5axT) was left alone on
purpose at that point: its brochure and product page printed "PoE-In Passive PoE, 18-28 V" and "PoE-out
ports Ether5" but did not name which socket is the inlet, and a guessed socket is exactly what this
catalogue refuses to write. The manual has since published the missing row - "The device accepts power
from a DC jack or from the first Ethernet port: PoE-in: passive PoE on Ether1, 18-28 V. DC jack: 12-28 V.
PoE-out: passive PoE on Ether5, up to 0.6 A and 16.8 W in total."
(https://manual.mikrotik.com/hardware/hap-ax-s/, read 2026-12-07) - so `devices/mikrotik/e62iugs-2axd5axt.json`
now states all six power facts: `eth1` draws the printed 11 W ("Max power consumption without attachments
11 W"; the 34 W row is the same box with its 16.8 W of downstream PoE and USB load), `eth2`-`eth4` say
`false`, and `eth5` is the passive outlet at the vendor's own total, `poeOut: 16.8` with `poeOutClass`
`passive` and `poe.budgetW: 16.8`. Capabilities take `poe-pd` and keep `poe-pse`/`passive-poe`, but name
no 802.3 class: an 18-28 V passive inlet does not speak a 48 V standard, so a PSE cannot read it as an
802.3af load. The guess had asked 64.75 W of five sockets on an 11 W box and left the outlet dead.
`test/mikrotik-2025-hex-hap-poe.test.js` pins the hEX S and the lite pair, socket by socket, bills a
CRS328 5 W for one cable into the hEX S, and asserts the lite pair draws and sources nothing;
`test/mikrotik-hap-ax-s-poe.test.js` pins the hAP ax S the same way and bills 11 W in, 0 W on a LAN
socket, and 9 W out of `eth5`. Five inferred sockets went to stated rows, so the inferred census fell
424 -> 412 on 291 devices while the PSE census rose 431 -> 432 - the outlet that had been invisible.

The 2026 Wi-Fi 7 desktop boxes came next, and the same category rule had filled their sockets. `devices/mikrotik/a42g-hbep.json` (hAP be lite, A42G-HbeP) prints no PoE row at all - "Number of DC inputs 1 (USB-C)", "USB C input Voltage 5 V", "Max power consumption 12 W", "10/100/1000 Ethernet ports 3", "Number of 2.5G Ethernet ports 1" (https://mikrotik.com/product/hap_be_lite and https://manual.mikrotik.com/hardware/hap-be-lite/, read 2026-12-07) - so its four copper sockets now state `poeIn: false` where the guess had asked 51.8 W of a 12 W USB-C box. `devices/mikrotik/wapg-5haxd2haxd.json` (wAP ax) really does take PoE, and its manual names the socket: "Number of 1G Ethernet ports: 2", "PoE-in: Ether1" (https://manual.mikrotik.com/hardware/wap-ax/), beside "Max power consumption 9 W", "PoE in 802.3af/at" and "PoE in input Voltage 18-57 V" on the product page. `eth1` now draws the printed 9 W and carries `poe-pd`/`802.3af`/`802.3at`; `eth2` says `false`, where the guess had put a second 12.95 W inlet on the LAN socket (25.9 W asked of a 9 W AP). Six inferred sockets went to zero across the pair, and the census fell 430 -> 424 on 293 devices. `test/mikrotik-2026-wireless-poe.test.js` pins both sheets socket by socket and bills a CRS328 0 W and 9 W for the two cables.

The LHG 5 line was next, and it had one of each fault. `devices/mikrotik/RBLHGG-5acD.json` (LHG 5 ac) spelled
`poeIn: 12.95` - the 802.3af class-0 ceiling - on a passive 10-30 V inlet that negotiates no class, while its own
description already said "8 W max from passive PoE"; the two Wi-Fi 6 boards that replaced it,
`devices/mikrotik/lhg-5axd.json` (LHG-5axD) and `devices/mikrotik/lhg-5axd-xl.json` (LHG-5axD-XL), spelled no
`poeIn` at all, and category `ptp` is enough for `isPoePd()`, so the guess billed 12.95 W for each of them:
38.85 W on three cables for 18 W of radios. Each product page prints its own row - "Number of DC inputs 1
(PoE-IN)", "PoE in Passive PoE", "PoE in input Voltage 10-30 V" and "Max power consumption 8 W" for the 5 ac,
"12-28 V" and "Max power consumption 5 W" for both ax boards (https://mikrotik.com/product/lhg_5_ac,
.../lhg_5_ax and .../lhg_5_ax_xl, read 2026-12-07) - and none prints a PoE-out row, so no sheet gains a `poeOut`.
All three now state the printed figure on `eth1` and carry `poe-pd` + `passive-poe` with no 802.3 class, and
`test/mikrotik-lhg-5-family-inlet.test.js` pins them socket by socket and bills the Aruba CX 6000 PSE 18 W for the
three cables where the guess had asked 38.85 W.

The Mimosa C5c was the reverse fault - a declared inlet carrying an invented number, three guesses stacked on
one socket. `devices/mimosa/c5c.json` spelled `poeIn: 12.95`, the 802.3af class-0 ceiling, on a radio whose own
power block reads "System Power Method Passive PoE (24-56VDC)": it negotiates no class at all, so the figure
named a standard the box cannot speak and landed 0.05 W from the number the sheet prints. Its description
claimed "9.2 W max" and "500 Mbps PTMP" and its radio was drawn at "867M", none of which is in a column - the
C5c datasheet (https://mimosa.co/sites/default/files/2024-06/Mimosa-Radisys-C5c-Datasheet_DS-2024-01.pdf, read
2026-12-07) prints "Max Power Consumption 12.9 W", "Gigabit Ethernet 10/100/1000-BASE-T", "Max Throughput
PTP/PTMP: 700 Mbps IP (866 Mbps PHY)", "Modes PTMP Client PTP Backhaul", "Max Output Power 27 dBm" and
"Outdoor Ingress Protection Rating IP55", with "PoE Power Supply Passive PoE compliant, 48-56 V Power over
Ethernet supply (included)" as its only supply row. `eth0` now draws 12.9 W and carries `poe-pd` + `passive-poe`
with no 802.3 token; `radio0` states `bands: ["5"]`, because both printed frequency rows say 4900-6400 MHz and an
866 Mbps 802.11ac rate had been handing the sheet the 2.4 GHz band it does not have. `test/mimosa-c5c-inlet.test.js`
pins all of it and bills the Ubiquiti POE-48-24W passive injector 12.9 W of its 24 W. No inferred socket was
involved, so the inferred census is unchanged; the measure that moved is the declared one - sheets whose every
copper socket sits exactly on an 802.3 class value, 69 -> 68.

The two 60 GHz LHG CPEs came next - one product-code letter apart, and two different inlet standards.
`devices/mikrotik/rblhg-60ad.json` (LHG Lite60) spelled no `poeIn`, and `devices/mikrotik/RBLHGG-60ad.json`
(LHG 60G) spelled none and named no `sourceUrl` either, so the category rule in `isPoePd()` billed 12.95 W
apiece: 25.9 W for 9 W of radios. Each page prints its own row - "Max power consumption 4 W", "PoE in
Passive PoE", "PoE in input Voltage 12-30 V" and "10/100 Ethernet ports 1" on
<https://mikrotik.com/product/lhg_lite60>, against "Max power consumption 5 W", "PoE in 802.3af/at" and
"PoE in input Voltage 12-57 V" on <https://mikrotik.com/product/lhg_60g>, which the vendor's own brochure
widens to "Supported input voltage 12 V - 57 V (802.3af/at and passive PoE)"
(<https://cdn.mikrotik.com/web-assets/product_files/LHG_G-60ad_200544.pdf>, all read 2026-12-07). `eth1`
now states 4 W with `poe-pd` + `passive-poe` and no 802.3 class, and 5 W with `poe-pd` + `802.3af` +
`802.3at`; the second sheet gained the `sourceUrl` it lacked. `test/mikrotik-lhg-60g-poe-in.test.js` pins
both socket by socket and bills the Aruba CX 6000 PSE 9 W for the pair where the guess asked 25.9 W.

The five TP-Link wall plates came next, and they were the same fault in both directions at once. All five
spelled `poeIn: 12.95` on the uplink - the 802.3af Class 3 allotment - and silence on every downlink jack, which
the device-wide guess then billed 12.95 W apiece: 207.2 W of demand across sixteen sockets for boxes whose own
pages print 2.8 to 11.5 W. The printed rows, read 2026-12-07 (all HTTP 200): EAP115-Wall "Max. Power
Consumption 2.8 W" with "PoE(IEEE 802.3af)" and "10/100Mbps Ethernet (RJ-45) Port *2"
(<https://www.omadanetworks.com/uk/business-networking/omada-wifi-wall-plate/eap115-wall/>; the US /us/ page
and its v2 sibling both 404, which is why that sheet's `sourceUrl` moved); EAP225-Wall "9 watts /25.5 watts
(PoE Out Included)"; EAP230-Wall "7 W"; EAP235-Wall "9.8W (PoE Out Not Included) / 24.4W (PoE Out
Included)"; EAP615-Wall "EU: 10W (802.3at PoE, PoE Out off) / US: 11.5W" on their own /us/ product pages.
Each inlet now states the printed ceiling *without* attachments - the rule this section sets - and the eleven
downlink jacks say `poeIn: false`, because a data jack is not a powered device and the three passthrough jacks
are PSEs besides. `test/tp-link-wall-plate-poe.test.js` pins all five socket by socket and measures the
ratchet on a 42 W USW-16-POE: eight EAP115-Wall at 2.8 W draw 22.4 W where three 12.95 W guesses spent 38.85 W,
six EAP230-Wall at 7 W fill exactly 42 W, and a mixed rack of two EAP615-Wall plus two EAP225-Wall now fits in
41 W where the ceiling figure refused the fourth. The EAP230-Wall is the one figure that cannot be told apart
from a guess: 7 W is exactly the 802.3af Class 2 PD allotment, so the sheet's printed maximum and a class-2 ask
are the same number - the note is what says which it is.

The three Hanwha Vision Wisenet domes came next, and two of them were the same allotment again - while the
third was that number with a vendor row behind it. `devices/hanwha/qnv-8080r.json` (QNV-8080R) prints a single
power row, "Power Consumption -> PoE: Max. 8.90W, typical 6.60W", beside "Input Voltage: PoE(IEEE802.3af,
Class3)" and "Ethernet: RJ-45(10/100BASE-T)", so its inlet now draws 8.9 W instead of holding back 12.95 W on
every port it takes. `devices/hanwha/xnv-6081z.json` (XNV-6081Z) prints "PoE: Max 11W, typical 4.80W", 12VDC
"Max 8.5W, typical 3.71W" and 24VAC "Max 11W, typical 5.00W" under "PoE(IEEE802.3af, Class3), 12VDC, 24VAC",
and its `description` had said 11 W while its inlet still said 12.95 - the sheet contradicted itself, which is
what a class-allotment guess looks like once someone writes the real figure down in prose. Its `sourceUrl` was
also dead: the `/vn/products/camera/network/dome/xnv-6081z/` path answers HTTP 404 now, and the sheet cites the
US product page that serves the same table (all read 2026-12-07, HTTP 200). `devices/hanwha/xnv-8080r.json`
(XNV-8080R) is the one that keeps 12.95 W, because Hanwha prints it as the PoE maximum - "PoE: Max 12.95W" -
and its 24VAC row reaches "Max 14W", above any PoE figure, so a smaller inlet number would be this catalogue's
guess rather than the vendor's row. What was wrong there was the port: "Ethernet: RJ-45(10/100BASE-T)" beside a
sheet that modelled 1G, so three cameras now state `100M`. All three gained the `poe-pd` and `802.3af` their
Input Voltage row already described. `test/hanwha-wisenet-dome-draws.test.js` pins all three socket by socket
and bills four QNV-8080R 35.6 W on a 42 W USW-16-POE - where the old ceiling refuses the fourth - and eight
XNV-6081Z 88 W on a 95 W USW-24-POE, where it fitted only seven.

The Dahua Lite eyeball came next, and it was the allotment with no vendor row behind it at all.
`devices/dahua/ipc-hdw2431t-as-s2.json` (IPC-HDW2431T-AS-S2) prints one power block on its datasheet
(Rev 001.001, <https://www.dahuasecurity.com/asset/upload/uploads/soft/20220329/DH-IPC-HDW2431T-AS-S2_Datasheet_20220329.pdf>,
read 2026-12-07, HTTP 200): "Basic power consumption: 2.1W (12V DC), 2.5W (POE)" and "Max power
consumption (H.265, Max resolution, Max stream, WDR, IR full intensity, IVS): 5.7W (12V DC), 6.6W (POE)",
beside "Network: RJ-45 (10/100 Base-T)"; the product page rounds the ceiling to "< 6.6W". Its inlet drew
`poeIn: 12.95` - the 802.3af Class 3 PD allotment - so every port it took held back 6.35 W the camera
never draws: six of them fill a 42 W USW-16-POE on the printed figure where the ceiling refuses the
fourth. `test/dahua-lite-eyeball-draws.test.js` pins the rows, the derived port and both budgets. No
`802.3af` token was added: the current revision drops the standard's name from the power row (the 2019
revision printed "12V DC/PoE (802.3af)"), and the wattage is the printed one either way.

The two Yealink desk phones came next, and one of them was the contradiction in its own sheet.
`devices/yealink/t54w.json` (T54W) already read "PoE draw 2.2-5.5 W, so the class-3 reservation is what the
PSE must budget" in its notes while its `poeIn` still held 12.95 W. Yealink prints both halves on the
datasheet: "Power over Ethernet (IEEE 802.3af), class 3" in the Interface block, and
"Power consumption (PoE): 2.2W-5.5W" beside "Power consumption (PSU): 1.7W-4.3W" under Other Physical
Features (<https://www.yealink.com/website-service/attachment/product/documents/20240627/202406270807105591aaf.pdf>,
read 2026-12-07, HTTP 200; the RingCentral copy of the same table prints the same pair). The inlet now draws
5.5 W. `devices/yealink/t46u.json` (T46U) prints the same class line beside "Power consumption (PoE): 1.6-3.8 W"
(<https://support.yealink.com/docs/sip-t46u/yealink-sip-t46u-datasheet/16aa3e79e97649ccb8c7b0ff0f0c0a53>, and the
French edition as "Consommation électrique (PoE) : 1,6-3,8W"), so its inlet draws 3.8 W. The class is what the
phone is detected as at turn-on; the band is what it draws, and the budget bills the draw.
`test/yealink-desk-phone-draw.test.js` pins both socket by socket and measures the ratchet on the same 42 W
USW-16-POE: eight T46U at 3.8 W draw 30.4 W, where the 12.95 W ceiling powers three and refuses the fourth,
and eight T54W reach 38.5 W with the eighth refused 3.5 W short. The remaining desk phones came in two more passes. The Poly VVX 350 and VVX 450
print class 0 beside "13 W (Max)", but Engineering Advisory 184953's Table 5 measures them at 4.4 W and 4.8 W,
so those are their inlets. Then `devices/grandstream/grp2616.json`, whose own datasheet prints "Max power
consumption 6.1W(power adapter) or 7.8W(PoE)", and `devices/fanvil/x6u.json`, which prints "Power
Consumption (PoE): 1.49~6.88W", took 7.8 W and 6.88 W where they held the class-3 allotment. The Snom D785
kept 12.95 W: its datasheet prints only the class ("IEEE 802.3af, class 2/3") and a 10 W PSU rating, and
Snom's own PoE chart tells readers to look up the class rather than a consumption figure, so the value is
documented as an upper bound rather than a measurement. `test/af-desk-phone-draw-tail.test.js` pins all three
and measures the same 32 W switch: four GRP2616 bill 31.2 W, four X6U 27.52 W, and a reception mixing two of
each 29.36 W, where the 12.95 W ceiling funded two phones and left 6.1 W unspent;
`research/af-desk-phone-draw-tail.md` carries the vendor rows and what would settle the Snom.

The last one so far was not a phone, and it was the same contradiction. `devices/hikvision/ds-2de4a425iw-de.json`
(DS-2DE4A425IW-DE, a 4 MP 25x IR PTZ) said "draws up to 18 W" in its description and "25.5 W at the PSE,
18 W actual" in its notes, while its inlet held 25.5 - the 802.3at Class 4 allotment. Hikvision prints
one maximum on both revisions of the sheet: the (S6) revision's "Power 12 VDC, Max. 18 W; PoE (802.3at)"
(<https://download.discomp.cz/hikvision/datasheets/DS-2DE4A425IW-DE_S6.pdf>, read 2026-12-07, HTTP 200)
and the (B) revision's "Max.:18 W, including max. 5W for IR" under a class-4 row that also prints
"0.6 A" - which is the standard's class-4 current limit at 42.5 V, and 0.6 A x 42.5 V is exactly the
25.5 W the inlet carried. So the allotment was arithmetic over a current row, and the draw is the
vendor's number. Its inlet now draws 18 W; the 18 W is above the 15.4 W an 802.3af PSE reserves, so
the at requirement the note claims is still true and is still unmodelled. `test/hikvision-ptz-draw.test.js`
pins it and bills eight PTZs on the vendor's own 8-port 110 W switch (`ds-3e0510p-e`): six are funded
at 108 W with two refused 2 W short, where the allotment funded four and left 8 W unspent;
`research/hikvision-ptz-max-power.md` carries both sheets and the three reseller copies of the older row.

What `false` does not survive is normalisation: `completeHardware()` passes it through `numOrNull()` (`engine/validation.js:363`,
`:213`), which answers `0` for any
boolean, so the connection validator sees a socket that draws nothing but no longer sees that the
socket was declared. `poeInDeclared` — step 1 of [plans/poe-pd-inference.md](plans/poe-pd-inference.md)
— is not in the engine yet: `grep -rn poeInDeclared engine/` finds nothing.

The class is a record, not a rule. `derivePortHardware()` (`engine/media.js`) builds a port's `hardware`
from `poeOut`, `poeIn`, the cage and the speed caps and **drops** `poeOutClass`, so the string never
reaches a view: it is what the datasheet said about this port, and its vocabulary is the catalogue's
rather than a validator's. It is wider than the four standards today, and the census is one grep:
`grep -rho '"poeOutClass": *"[^"]*"' devices --include=*.json | sort | uniq -c` answers 2,908
`PoE+`, 555 `PoE++`, 295 `PoE+++` (`devices/ubiquiti/usw-pro-xg-48-poe.json` and `ecs-48-poe.json`
spell 48 each, `devices/ubiquiti/ecs-24-poe.json` 24), 128 across 53 specs `passive`
(`devices/ubiquiti/uisp-r.json` spells 8, `devices/ubiquiti/es-16xp.json` 16, and the eight MikroTik
SXT-R rows one pass-through each, `devices/mikrotik/rbsxtr.json` among them), 90 plain `PoE`, and 36
write the parenthesised `PoE+ (802.3at)` (`devices/ruckus/icx-7150-48zp.json` spells 32, its 1G PoE+
half).
Spelling a passive port `PoE` is not a cosmetic slip: 802.3af is a
negotiated 48 V standard and a 24 V passive port does not speak it, which is the pair of faults
`test/uisp-r-poe.test.js` and `test/ep-s16-poe.test.js` were written for. Seven of those ports
arrived with the #1747/#1750/#1754 pass-through fixes on `devices/mikrotik/rb450gx4.json`,
`devices/mikrotik/RBD53iG-5HacD2HnD.json`, `devices/mikrotik/rbomnitikupa-5hnd.json` and
`devices/mikrotik/rbwsap-5hac2nd.json`.

The one rule over these tokens is `test/poe-injector-standard.test.js`: a `poe-injector` entry may not
source more than the highest standard it declares - 15.4 W for `802.3af`, 30 W for `802.3at`, 90 W for
`802.3bt` - and a midspan above 15.4 W that names no standard fails the same way. Three entries
declared `802.3at` (or nothing at all) beside a 60 W or 90 W port while their own vendor pages said
802.3bt, which is the defect [research/poe-injector-standard-claims.md](../research/poe-injector-standard-claims.md)
records. Switches are deliberately outside the gate: a vendor may pair "PoE+" with a proprietary
over-power mode above the standard's ceiling (PLANET's 36 W IGS-5225 ports), and no field in the schema
records that mode.

The 60 GHz UISP Wave family was the same silence six times over, and two of the six were also
missing a port. `devices/ubiquiti/wave-ap.json`, `wave-ap-gen2.json`, `wave-ap-micro.json`,
`wave-lr.json`, `wave-nano.json` and `wave-pico.json` each carried `poe-pd` and `passive-poe` and
no `poeIn`, so `isPoePd()` - which answers yes for every `category: "ptp"` board - had the
allocator billing all six at the 12.95 W 802.3af Class 3 allotment. Ubiquiti prints 24 W for the
three APs, 20 W for the Long-Range and the Nano and 10 W for the Pico (tech-spec pages read
2026-12-08), and each page says how the watts arrive: "Power Method Passive PoE 4-pairs
(1, 2+; 3, 6-) (4, 5+; 7, 8-) Passive PoE 2-pairs (4, 5+; 7, 8-), for 44-54V DC only", with a
"Supported Voltage Range 44-54V DC 22-27V DC" row and a 48 V adapter in the box. None of the six
names an 802.3 standard, and 24 W is above the 15.4 W an 802.3af PSE reserves, so none gains an
802.3 token; all six keep `poe-pd` + `passive-poe` and now state their printed ceiling. The family
prints two different figures, so a family-wide number would have been wrong for one half of it.
The Wave AP and Wave AP Gen2 rows also print "(1) 10G SFP+ port" beside the 2.5G socket, which
neither sheet modelled, so both gained an `sfp1` cage at 10G/1G with no PoE field; the Wave AP
socket additionally regains the `100M` rung its row spells out as "(100/1000/2500)", while the
Gen2 sheet - whose row prints no rate table - keeps 2.5G/1G rather than inventing one.
`test/ubiquiti-wave-poe.test.js` pins all six, the cages and the billing on a 90 W PoE++ port,
and `research/ubiquiti-wave-inlets.md` carries the vendor rows. Narrowing
`test/ubiquiti-passive-poe-draw.test.js` was part of the change: that suite flags a Ubiquiti
`poeIn` of 24, 27, 48 or 54 as an adapter voltage typed into the watts slot, so it now excuses a
value only when the same sheet quotes "Max. Power Consumption <n>W" in its notes - and asserts
the exemption is spent on exactly the three Wave AP sheets.

## Serial consoles, USB, FXS

They go in `notes`, not in `interfaces`. The engine forwards frames; a console port is a fact about
the box, not a link it can carry traffic on. Recording it as an interface makes a device look like
it has a port the simulator will never light up.

## The invariant a description has to survive

`test/spec-vs-description.test.js` compares the prose with the ports. It fails an entry that:

- promises more ports in the description than the interfaces actually have;
- says **PoE-powered** while claiming to source power it cannot supply (or the reverse);
- names a media type the interface list contradicts (`fibre` on an RJ-45-only box).

This is why `notes` and `description` are worth writing carefully: the check is cheap, and the
alternative is a catalogue that reads well and lies.

## One expansion rule

There is exactly one implementation of "a spec's ports": `effectiveInterfaces()` in `devices/registry.js`. The
engine (`engine/topology.js`) calls it, audits call it, the importer calls it.

It used to be two — one in the registry and one in the engine — kept in step by a test that compared port **names**
over the catalogue. That test could not see a divergence in any other field, on any spec outside the catalogue, or in
any edge case, and the copies had already diverged where it mattered: the loader refused a template it could not
honour and the engine started building it.

## What the loader refuses

`loadCatalog()` reads every `.json` under `devices/`. A spec that **cannot describe a device** becomes a
catalogue entry carrying `error`, naming the file and the reason. It is not dropped silently — a missing device is
harder to notice than a red one — and it cannot be mistaken for a working device, because the palette shows it as
broken.

| the spec… | the message says |
|---|---|
| does not parse | the JSON error |
| is not an object, or has no `model` | it cannot be identified |
| has `interfaces` that is not an array | what it got instead |
| has no ports, or expands to zero | nothing to cable to |
| has `portTemplate.count` of `0`, `-5`, `"8"` | a whole number from 1 to 512, and what it got |
| has `portTemplate.prefix` that is not a string | what it got instead, and the form that works |
| has `portTemplate.start` that is not a whole number ≥ 0 | what it got instead, and that the chassis belongs in `prefix` — `{"prefix":"Gi1/0/","start":1}` names the first port `Gi1/0/1` |
| gives **two ports the same name** | which name, and how many ports the device would really keep — `port name "Gi2" is used 2 times - a device would keep 4 of the 5 ports the spec describes` |
| declares a model **another file already declares** | the file that already has it — comparison ignores punctuation, so `ASR1001-X` and `ASR 1001-X` are one box |

The last two are the ones that used to pass. Ports are kept in a map keyed by name, so a duplicate did not error:
it *disappeared*, and a spec describing five ports produced a device with four. And a second file for the same box
put two entries in the palette for one machine, where `POST /api/topologies/default/devices {model}` silently took
whichever sorted first.

Both are checked at **load**, not only at import: the importer's duplicate gate only ever saw files that came
through the importer, and a spec can arrive by a rebase, a copy or a hand edit.

## Duplicate spellings are refused

`MAX-BR1-PRO-5G` and `MAX BR1 Pro 5G` are the same physical box. The importer normalises
punctuation and refuses the second spelling instead of adding a duplicate, because two entries for
one device make the palette look richer and the search results wrong.

## Importer flags

```
node scripts/import-devices.js --apply     # write
node scripts/import-devices.js             # dry run, prints what would change
```

It reports `Added`, `duplicates`, `rejected`, `refused duplicate spellings` and warnings, each
warning naming the model it belongs to. **Rejected means the spec is wrong** — read the message;
it names the field and the accepted values.
