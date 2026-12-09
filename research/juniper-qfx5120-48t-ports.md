# QFX5120-48T: 48 copper ports 0-47, six QSFP28 cages 48-53

Read 2026-12-09. The copper member of the QFX5120 family. `devices/juniper/` held
`qfx5120-48y.json` (56 ports) and a settled `qfx5120-32c.json` (34 ports), but no
`qfx5120-48t.json` at all — the one model of the four that a campus closet orders,
because it is the only one with RJ-45 access ports.

## Sources (all read this run)

- Juniper, *QFX5120-48T Hardware Specifications*, Pathfinder HCT —
  <https://apps.juniper.net/hct/product/QFX5120-48T/hwspecs>
- Juniper, *QFX5120 System Overview* —
  <https://www.juniper.net/documentation/us/en/hardware/qfx5120/topics/topic-map/qfx5120-system-overview.html>
- Juniper, *Port Speed on QFX Series Switches*, Table 4 — served from
  <https://networkingdocs.hpe.com/documentation/us/en/software/junos/interfaces-ethernet-switches/topics/topic-map/port-speed-qfx-switches.html>
  after the HPE re-brand (the `juniper.net` path 404s)
- HPE, *HPE Juniper Networking QFX5120 Switch Series*, a00150810enw Rev. 3 —
  <https://www.hpe.com/psnow/downloadDoc/HPE%20Juniper%20Networking%20QFX5120%20Switch%20Series-a00150810enw.pdf?id=a00150810enw>
  (the Juniper `qfx5120-ethernet-switch-datasheet.pdf` URL 301s into this PDF)

## The census

HCT, *Built-in Network Ports*, identical across the four SKU columns
(48T-AFI, 48T-AFO, 48T-DC-AFI, 48T-DC-AFO):

> RJ-45 Port Count | 48

HCT, *Other Port Configuration*:

> Console Port Count | 1 (RJ-45)
> Management Port Count | 1 (RJ-45)
> USB Port Count | 1 (Type A)
> Uplink Port Count | 6
> Uplink Port Type | QSFP28
> 10 MHz Port | Y
> PPS Port | Y

System Overview, Table 4 (*QFX5120 Switch Models and Their Configurations*):

> QFX5120-48T-AFO | 6 100GbE/40GbE QSFP28, 48 10GbE BASE-T | Two 650-W AC power supplies …

## The numbering

This is the field the datasheet states loosely and the platform docs state exactly.
System Overview, Table 3 (*Virtual Chassis Support*), fixes where the cages start:

> QFX5120-48T | Junos OS Release 20.2R1 | 2 | 6 QSFP28 ports (48 through 53)

so the copper bank is 0-47, which Port Speed Table 4 then says outright:

> Table 4: Port Speed on QFX5120-48T Switches
> PIC 0 | 0-47 (RJ-45 ports) | 1 Gbps, 10 Gbps — RJ-45 ports does not support channelization
> | 48-53 (QSFP28 ports) | 40 Gbps, 100 Gbps
> Channelization support: All the six QSFP28 ports support channelization of 100 Gbps
> into 2x50 Gbps or 4x25 Gbps interfaces. Only ports 50 and 51 support 4x10 Gbps
> channelization in addition to 4x25 Gbps.

Rates therefore: copper `speedCaps [1000, 10000]` (dual-speed 1G/10G, no 100M — no
tri-rate claim anywhere on this model), cages `speedCaps [40000, 100000]`. 50G exists
only as a channelized mode of a 100G cage, and 4x10G/4x25G breakouts are sub-channels,
so neither enters `speedCaps` — same reading as `qfx5120-32c.json` and
`qfx10002-36q.json`.

Interface names use `et-`: the platform names its 1G/10G/25G ports `et-0/0/N`, and
Table 4's own channelization examples write "To channelize et-0/0/48 …".

## The datasheet, for the same three numbers

a00150810enw Rev. 3, *HPE Juniper Networking QFX5120-48T & QFX5120-48T ORv3 Switches*:

> — 48 dual-speed 1GbE/10GbE RJ-45 copper downlink ports
> — Six dual-speed 100GbE (QSFP28)/40GbE (QSFP+) uplink ports
> — Up to 1.08/2.16 Tbps (uni/bidirectional) of L2 and L3 performance, with latency as low as 800 nanoseconds
> Using breakout cables, 40GbE QSFP+ ports 50 and 51 can be channelized into four 10GbE
> SFP+ ports each, increasing the total number of 10GbE ports per switch to 56.

56 = 48 copper + 2x4 breakout on cages 50/51 — arithmetic that only closes if the
copper bank really is 48 ports numbered below the cages.

## A table in the same document belongs to another switch

Port Speed Tables 8 and 9 are headed *Port Speed for QFX5130-48C* and list 48 SFP-DD
ports 0-47, QSFP-DD 48-55 and SFP+ 56-57 at 400G. That is the QFX5130-48C — a different
platform with SFP-DD/QSFP-DD optics. Some search-engine captures surface those rows
under a 48T heading; they are not the 48T, whose own Table 4 in the same page, both
datasheets and the Hardware Guide all describe copper BASE-T plus six QSFP28 cages.
Nothing in `qfx5120-48t.json` rests on the 5130 table.

## What was modelled and what was not

- 48 x `ethernet` / `rj45` / 10G with `speedCaps [1000, 10000]`, from a `portTemplate`.
- 6 x `ethernet` / `qsfp28` / 100G with `speedCaps [40000, 100000]`, as explicit interfaces.
- Console, management, USB, 10 MHz and PPS: prose in `notes`, no `interfaces` entry
  (docs/DEVICE_SCHEMA.md, "Serial consoles, USB, FXS").
- No PoE: HCT has no PoE row, the platform is a data-centre/campus-distribution leaf
  with no PSE, so there is no `poe` key and no `poeOut` port.
- No `fabric`: 2.16 Tbps bidirectional is the sum of the ports, not a cap below them.
