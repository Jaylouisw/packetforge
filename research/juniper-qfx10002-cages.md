# QFX10002: which cages are QSFP28, and what the other 24 are

Read 2026-12-08. Sources (all HTTP 200):

- Juniper, *QFX10002 Port Panels* — <https://www.juniper.net/documentation/us/en/hardware/qfx10002/topics/topic-map/qfx10002-port-panel.html>
  (the juniper.net URL now serves from `networkingdocs.hpe.com` after the HPE re-brand; content unchanged)
- Juniper, *QFX10002 Fixed Ethernet Switches* data sheet —
  <https://www.juniper.net/gb/en/products/switches/qfx-series/qfx10002-fixed-ethernet-switches-datasheet.html>
- Juniper, *QFX10002 Switch Hardware Guide* (PDF) — <https://www.juniper.net/documentation/us/en/hardware/qfx10002/qfx10002.pdf>

## The 36Q cage layout

> The port panel of the QFX10002-36Q consists of 36 quad small-form factor pluggable
> plus (QSFP+) ports that support 10-Gbps, 40-Gbps and 100-Gbps port speeds. Of these
> 36 ports, 12 ports accept QSFP28 transceivers, which are dual speed 40- or 100-Gigabit
> Ethernet optical transceivers.

> The default configuration is independent 40-Gigabit Ethernet for all 36 ports.

> The second and sixth port in each 6XQSFP+ socket can be configured to support …
> 100-Gigabit Ethernet using 28-Gbps QSFP28 optical transceivers.

Table 1, *QFX10002-36Q Port Capacities*:

| Per Port Group | Per Switch |
|---|---|
| 1 x100 Gbps | 12 x 100 Gbps |
| 3 x 40 Gbps | 36 x 40 Gbps |
| 12 x 10 Gbps | 144 x 10 Gbps |

Table 2, *QFX10002-36Q Port Mapping*, is the granular one. It ticks the
**100 Gigabit Ethernet** column for ports **1, 5, 7, 11, 13, 17, 19, 23, 25, 29, 31, 35**
only, and gives each a "100 Gigabit Ethernet Disables" pair — port 1 disables 0 and 2,
port 5 disables 3 and 4, port 7 disables 6 and 8, and so on to port 35 disabling 33 and 34.

That is twelve cages: the second and sixth of each six-cage block, six blocks over
ports 0–35. The rest are QSFP+ and stop at 40G.

## The 72Q cage layout

> The port panel of the QFX10002-72Q consists of 72 quad small-form factor pluggable
> plus (QSFP+) ports … Of these 72 ports, 24 ports accept QSFP28 transceivers

> The default configuration is independent 40-Gigabit Ethernet for all 72 ports.

Table 6 gives "1 x100 Gbps | 24 x 100 Gbps", "3 x 40 Gbps | 72 x 40 Gbps",
"12 x 10 Gbps | 288 x 10 Gbps". Table 7 repeats the 36Q pattern across twelve
six-cage blocks, and the page's worked example enables port 71 — the sixth cage of
the last block — at 100G with `set chassis fpc 0 pic 0 port 71 speed 100g`.

## The 60C cage layout

> The port panel of the QFX10002-60C consists of 60 high-density 100-Gigabit Ethernet
> quad small form-factor pluggable solution (QSFP28) ports … Each port auto-senses a
> 100-Gbps QSFP28 or 40-Gbps QSFP transceiver and sets the speed accordingly.

Table 3: "1 x100 Gbps | 60 x 100 Gbps", "1 x 40 Gbps | 60 x 40 Gbps",
"4 x 10 Gbps | 192 x 10 Gbps".

## Data sheet, ordering and density

> QFX10002-36Q | QFX10002 system with 36-port 40GbE QSFP+ / 12-port 100GbE QSFP28 /
> 144-port 10GbE SFP+ with 2 1600 W AC power supplies and 3 fan trays

| | QFX10002-36Q | QFX10002-72Q | QFX10002-60C |
|---|---|---|---|
| System throughput | Up to 2.88 Tbps | Up to 5.76 Tbps | Up to 12 Tbps |
| Maximum 10GbE port density | 144 | 288 | 192 |
| Maximum 40GbE port density | 36 | 72 | 60 |
| Maximum 100GbE port density | 12 | 24 | 60 |

## What the catalogue had

`devices/juniper/qfx10002-36q.json` carried one `portTemplate`: 36 cages, `qsfp+`,
`speed: "40G"`, no `speedCaps`. The cage table in the engine gives a `qsfp+` cage
`[40000]`, so all 36 ports resolved `maxSpeedMbps: 40000` and **no 100G cage existed
anywhere in the model** — while the file's own description said "12 cages
QSFP28-capable to 100G" and named none of them. A 100G QSFP28 could not be seated in
port 1, and `set chassis fpc 0 pic 0 port 1 speed 100g` had no rate to move to.

The 72Q and 60C were not in the catalogue at all: a reader holding either box found
only the 36Q.

## How they are modelled now

- 36Q: 36 explicit interfaces. Ports 1, 5, 7, 11 … 35 are `qsfp28` with
  `speedCaps: [40000, 100000]`; the other 24 are `qsfp+` at `[40000]`.
- 72Q: 72 explicit interfaces on the same rule, giving 24 `qsfp28` cages
  (1, 5, 7, 11 … 71) and 48 `qsfp+`.
- 60C: every cage is QSFP28, so one `portTemplate` of 60 at `qsfp28`,
  `speed: "100G"`, `speedCaps: [40000, 100000]`.

`speed` stays `40G` on the mixed models because that is the shipped default: the guide
says a QSFP28 transceiver there "is recognized as 40-Gigabit Ethernet by default" until
`set chassis fpc 0 pic 0 port N speed 100g` enables 100G. Storing `100G` as the port's
rate would show a link that only comes up after a config line nobody typed.

**10G is deliberately absent from every `speedCaps`.** The guide allows it only through
a DAC breakout, where one cage becomes four sub-channels: "You cannot configure a single
port for channelization." A breakout is not a rate the cage accepts as one interface, and
the catalogue does not model sub-channels.
