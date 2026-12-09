# QFX5120-48YM: 48 SFP28 ports 0-47, eight QSFP28 cages 48-55

Read 2026-12-09. The fourth and last member of the QFX5120 family. `devices/juniper/`
held `qfx5120-32c.json` (34 ports), `qfx5120-48t.json` (54 ports) and
`qfx5120-48y.json` (56 ports) but no `qfx5120-48ym.json` - so the one SKU in the
family with MACsec had no entry, and a secure DCI or campus-distribution topology
could not be cabled.

## Sources (all read this run)

- Juniper, *QFX5120-48YM Hardware Specifications*, Pathfinder HCT -
  <https://apps.juniper.net/hct/product/QFX5120-48YM/hwspecs>
- Juniper, *QFX5120 System Overview* -
  <https://www.juniper.net/documentation/us/en/hardware/qfx5120/topics/topic-map/qfx5120-system-overview.html>
  (read at `networkingdocs.hpe.com` after the HPE re-brand)
- Juniper, *Port Speed on QFX Series Switches*, Table 6, served from
  <https://networkingdocs.hpe.com/documentation/us/en/software/junos/interfaces-ethernet-switches/topics/topic-map/port-speed-qfx-switches.html>
- HPE, *HPE Juniper Networking QFX5120 Switch Series*, a00150810ENW Rev. 3 -
  <https://www.hpe.com/psnow/downloadDoc/HPE%20Juniper%20Networking%20QFX5120%20Switch%20Series-a00150810enw.pdf?id=a00150810enw>

## The census

HCT, *Built-in Network Ports*, identical across the four SKU columns
(48YM-AFI, 48YM-AFO, 48YM-DC-AI, 48YM-DC-AO):

> SFP28 Port Count | 48
> SFP28 Port - MACsec Support? | Y
> QSFP28 Port - MACsec Support? | Y

HCT, *Other Port Configuration*:

> Console Port Count | 1 (RJ-45)
> Management Port Count | 2 (RJ-45)
> USB Port Count | 1 (Type A)
> Uplink Port Count | 8
> Uplink Port Type | QSFP28
> Uplink Port - MACsec Support? | Y
> 10 MHz Port | Y
> PPS Port | Y

System Overview, Table 4 (*QFX5120 Switch Models and Their Configurations*):

> QFX5120-48YM-AFO | 8 100GbE/40GbE QSFP28 that support Media Access Control
> Security (MACsec), 48 25GbE/10GbE/1GbE SFP28 that support MACsec | Two 850-W AC
> power supplies with front-to-back airflow ... | Five fan modules ...

## Numbering and rates

Port Speed on QFX Series Switches, Table 6 (*Port Speed on QFX5120-48YM Switches*):

> PIC 0 | 0-47 (SFP28 ports) | 1 Gbps 10 Gbps 25 Gbps
> PIC 0 | 48-55 (QSFP28 ports) | 40 Gbps 100 Gbps

Table 6 also: "Ports 50 and 52 support channelization. QSFP28 ports are uplink
ports and support auto channelization." Guidelines on the same page: the SFP28
ports "are grouped in quads (groups of four) and you can configure the speed of
the ports only in quads"; auto-channelization does not support VCPs; the model
does not autonegotiate with a 1G fibre SFP.

System Overview, Table 3 (*Virtual Chassis Support*):

> QFX5120-48YM | Junos OS Release 23.1R1 | 4 | 8 QSFP28 ports (48 through 55)

Eight cages from 48 therefore put the access bank at 0-47, which Table 6 states
outright.

## What separates it from the -48Y

Same 56 structured ports, different breakout rules. The -48Y channelizes all
eight cages (Table 5); the -48YM only 50 and 52 (Table 6, and Channelization
Table 2: "QFX5120-48YM | 50 and 52 | 100 Gbps | Two 50GbE interfaces"). The
datasheet states it in port counts:

> When using breakout cables, two of the 100GbE QSFP28 ports (ports 50 and 52)
> can be broken into four 25GbE SFP28 or four 10GbE SFP+ ports, increasing the
> maximum number of 10GbE/ 25GbE ports supported to 56. When using breakouts,
> the total number of all ports on the switch, including 6x100GbE ports and
> 56x10/25GbE, is 62.

That difference is not expressible in `speedCaps`, which records per-port rates
rather than sub-channel counts, so it lives in `notes` and here.

## Datasheet figures

> QFX5120-48YM is a 10GbE/25GbE/100GbE data center leaf and campus distribution
> switch featuring: 48 25GbE (SFP28)/10GbE (SFP+)/1GbE (SFP) downlink ports;
> Eight 100GbE (QSFP28)/40GbE (QSFP+) uplink ports; Up to 2/4 Tbps
> (uni/bidirectional) of L2 and L3 performance, with latency as low as 800
> nanoseconds; Media access control security (MACsec) AES-256 support across all
> ports; A 2.9 GHz quad-core Intel CPU with 16 GB memory and 100 GB SSD storage.

HCT *Performance*: Throughput (Bidirectional) 4000 Gbps, Forwarding Capacity
1 Bpps. HCT *Power System*: 446 W max AC / 356 W max DC, 280 W average AC.

## Not modelled

Console, the two management ports, USB and the 10 MHz/PPS pair are recorded in
`notes` rather than as interfaces, per `docs/DEVICE_SCHEMA.md`. No PoE: HCT and
the datasheet list no PoE row, and no QFX5120 model carries any. No `fabric`
key: 4 Tbps is the bidirectional port sum, not a forwarding cap. MACsec is
stated wherever the vendor states it but has no structured field in this
catalogue, so no key was invented for it.
