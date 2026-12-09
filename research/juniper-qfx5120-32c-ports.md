# QFX5120-32C: 32 QSFP28 cages, and the two SFP+ ports numbered 32 and 33

Read 2026-12-09. The switch sits in the middle of the QFX5120 line: same 1U chassis as
the 48Y, but the access bank is 100G instead of 25G. `devices/juniper/qfx5120-32c.json`
was a stub with `interfaces: []`, so nothing in it could be cabled.

## Sources (all HTTP 200)

- Juniper, *QFX5120-32C Hardware Specifications*, Pathfinder HCT —
  <https://apps.juniper.net/hct/product/QFX5120-32C/hwspecs>
- Juniper, *QFX5120 System Overview* —
  <https://www.juniper.net/documentation/us/en/hardware/qfx5120/topics/topic-map/qfx5120-system-overview.html>
- Juniper, *QFX5120 Chassis* —
  <https://www.juniper.net/documentation/us/en/hardware/qfx5120/topics/topic-map/qfx5120-chassis.html>
- Juniper, *Port Speed on QFX Series Switches*, Table 3 and Table 18 —
  <https://networkingdocs.hpe.com/documentation/us/en/software/junos/interfaces-ethernet-switches/topics/topic-map/port-speed-qfx-switches.html>
  (the `juniper.net` copy now serves from `networkingdocs.hpe.com` after the HPE re-brand)
- Juniper, *QFX5120 Quick Start* (PDF) —
  <https://www.juniper.net/documentation/us/en/quick-start/hardware/quick-start/qfx5120-qsg/qfx5120-qsg.pdf>
- HPE, *HPE Juniper Networking QFX5120 Switch Series* (PDF, `a00150810enw`) —
  <https://www.hpe.com/psnow/downloadDoc/HPE%20Juniper%20Networking%20QFX5120%20Switch%20Series-a00150810enw.pdf?id=a00150810enw>

## The port census

HCT, *Built-in Network Ports*, identical in all four SKU columns (AFI / AFO / DC-AFI / DC-AFO):

> SFP+ Port Count | 2
> QSFP28 Port Count | 32
> QSFP28 Port Channelization | Y

HCT, *Other Port Configuration*: 1 console port (RJ-45), 1 management port (RJ-45),
1 USB port (Type A).

Quick Start, *Meet the QFX5120 Line*:

> QFX5120-32C | Access Ports • Two 10GbE or 1GbE SFP+ ports • Thirty-two 100GbE or 40GbE QSFP28 ports

So 34 traffic ports, and the SFP+ pair also takes 1G — that pair is `speedCaps [1000, 10000]`,
while the QSFP28 cages are 40G/100G.

## What the SFP+ ports are numbered

This is the one thing the model name does not tell you, and the reason a stub is
dangerous: `QFX5120-32C` counts only the 32 100G cages. The two SFP+ ports continue
the numbering rather than starting a bank of their own. *QFX5120 Chassis*, in
"Network Port LEDs on QFX5120-32C Switches":

> 1 — LED for the SFP+ port 32
> 2 — LED for the SFP+ port 33

HPE's series page arrives at the same place by arithmetic:

> ... increasing the total number of 25GbE per switch to 124 and the total number of
> 10GbE ports per switch to 126 (including SFP+ ports 32 and 33).

## The interface names are `et-`, not `xe-`

Juniper spells fixed 10G SFP+ cages with the `et-` prefix on this platform's own
naming table — *Port Speed on QFX Series Switches*, Table 18, for the QFX5230-64CD:

> PIC 0 | 10 GbE SFP+ ports (64-65) | et-0/0/64 – et-0/0/65

The same page's Table 5 lists the QFX5120-48Y's 0–47 SFP cages under `et-` as well,
which is how `devices/juniper/qfx5120-48y.json` already spells them. Ports 32 and 33
therefore become `et-0/0/32` and `et-0/0/33`.

## Rates and channelization

Table 3, *Port Speed on QFX5120-32C*:

> PIC 0 | 0-31 (QSFP28 ports) | 40 Gbps 100 Gbps Supports channelization of 100 Gbps into
> 2x50 Gbps interfaces or 4x25 Gbps using breakout cables. Supports channelization of
> 40 Gbps into 4x10 Gbps interfaces using breakout cables.

Breakout rates are not put in `speedCaps`. A 4x25G split is four sub-channels, not a rate
the cage accepts as one interface — the same reading `devices/juniper/qfx10002-36q.json`
records for its DAC breakouts.

## The two sources that disagree about port 31

Table 3 gives channelization to all of 0–31. The System Overview narrows it, and says why:

> QFX5120-32C | 0 through 31 Note: The last 100GbE port (31) does not support 4x10GbE
> or 4x25GbE channelization options since the lanes are shared with the 10GbE SFP port.

HPE's page agrees with the narrower reading:

> Using breakout cables, 100GbE QSFP28 ports 0-30 can be channelized into four 25GbE SFP28 ports*

The physical port census is the same under both readings — 32 cages and 2 SFP+ ports — and
channelization is not a field the schema carries, so no structured claim depends on which
sentence wins. The spec's prose states the narrower limit because two sources state it and
it names its cause; the conflict is recorded rather than resolved silently.

## What was changed

`devices/juniper/qfx5120-32c.json` went from `interfaces: []` to a `portTemplate` of 32
QSFP28 cages at 40G/100G plus two explicit `et-0/0/32`–`et-0/0/33` SFP+ entries at
1G/10G: 34 ports, no PoE, console/management/USB in `notes`.
