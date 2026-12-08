# The Catalyst 9800 shelf: two controllers that plug into the wall

Read date: 2026-12-08. Sources, both Cisco product datasheets, read as rendered
pages:

- 9800-40: `https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9800-series-wireless-controllers/nb-06-cat9800-wirel-cont-data-sheet-ctp-en.html`
- 9800-L: `https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9800-series-wireless-controllers/datasheet-c78-742434.html`

Neither page prints a PoE row. Not "PoE in: 802.3af/at", not a class, not an
inlet wattage. What they print instead is a power supply and a maximum
consumption, which is the shape of a box that is fed from the wall and cannot be
fed from the cable at all.

| Model | Data sockets Cisco names | Power supply | Max consumption | `poeIn` before | `poeIn` now |
|---|---|---|---|---|---|
| C9800-40-K9 | 4x 10G/1G SFP+ (TE0-TE3) + 1x RJ45 service port (SP) | AC, optional redundant AC, two PEMs, C9800-AC-750W | 381 W | 12.95 W on one socket | none (1 copper socket, `false`) |
| C9800-L-F-K9 | 4x 2.5G/1G mGig RJ45 + 2x 10G SFP+ | 110 W, 12 V DC, AC/DC adapter (C9800-AC-110W) | 84.5 W | 4 x 12.95 W = 51.8 W | none (4 copper sockets, `false`) |

## Why the guess fired at all

Both sheets carry `category: "wireless"` - they are wireless *controllers*, and
the catalogue does not have a separate category for a mobility appliance.
`engine/media.js` `isPoePd()` answers yes for `category: "wireless"` on its own
(`:1174-1180`), so `derivePortHardware()` put **12.95 W** - 802.3af Class 3's PD
allotment - on every silent copper socket.

That is a fact about a class of boxes applied as a fact about a socket. On this
shelf the box in question has a 750 W power entry module or a 110 W wall brick,
and the cable it is plugged into is a data link. The catalogue's own rule for
this case is `poeIn: false`: a claim, not a silence (`docs/DEVICE_SCHEMA.md`
:219-223), which the allocation loop skips rather than bills.

## The 9800-40 carried a second error: its cages

The sheet's five sockets were `Te1/0/1`-**`Te1/0/4`** plus `Gi0/0`, with the
connector spelled on three of them. The Cisco front panel (Table 3) says:

- `TE0`-`TE3`: **1 GE SFP/10 GE SFP+ port 0..3** - four fibre cages
- `SP`: **RJ-45 10/100/1000 management Ethernet port** - the service port
- `RP`: RJ-45 10/100/1000 redundancy port, and a second `RP`: **1 GE SFP port**
  that takes only GLC-SX-MMD and GLC-LH-SMD

So the four traffic ports are all cage-style, and the only copper socket on the
front panel besides console and redundancy is the service port. The sheet had
`Gi0/0` as a 10G **SFP+** - the row "Interfaces 4x 10G/1x 1G SFP+/SFP" had been
read as five cages - and had `Te1/0/1` with no connector at all, which is the
one omission the engine cannot forgive: `inferCage` reads a 10G ethernet port
with no connector as copper, so the port became an RJ45 that does not exist and
then, through `isPoePd()`, a 12.95 W powered device.

`Gi0/0` is now the RJ45 1G service port it is; `Te1/0/1` carries the `sfp+`
connector and the `[1000, 10000]` speed caps its three siblings already had,
which is what "1 GE SFP/10 GE SFP+" means.

## What is deliberately not modelled

The two `RP` sockets (one RJ45, one SFP restricted to two GLC parts) are SSO
redundancy links, not traffic ports. Neither sheet prints an IOS interface name
for them, and inventing one to satisfy a census would be the same class of
mistake this run removed. They are named in the specs' `notes` instead, where a
reader who needs them can find the restriction.

## The 9800-L-F's four Multigigabit sockets

"9-12 Quad RJ-45 2.5G/1G Multigigabit Ethernet ports" (Table 3) and "The four
data ports can operate in either 2.5 Gigabit Ethernet or 1 Gigabit Ethernet
mode" with "10-Mbps operation is not supported" (Table 4). The sheet already had
`Gi1/0/1`-`Gi1/0/4` at 2.5G with `[1000, 2500]` caps, which is right; what it
lacked was the fourth fact, that the adapter is the only power path. Each of the
four now says `poeIn: false`, and the two SFP+ uplinks stay cage-style with no
PoE field to argue about.

The 9800-L-C-K9 (copper uplinks, 86.9 W) is not in the catalogue. This run did
not add it: the two models differ only in the two uplink sockets, and a new
device needs its own census, not a paragraph in this one.

## What was billed, and what is billed now

| Model | Engine demand before | Engine demand now |
|---|---|---|
| C9800-40-K9 | 12.95 W (Te1/0/1, read as an RJ45 inlet) | 0 W |
| C9800-L-F-K9 | 51.80 W (four sockets x 12.95 W) | 0 W |

`test/cisco-catalyst-9800-inlets.test.js` pins both sheets socket by socket, the
connector and speed caps on every cage, and cables each controller to a Catalyst
9300-48P that must spend **0 W** and write no powered row for the link.
