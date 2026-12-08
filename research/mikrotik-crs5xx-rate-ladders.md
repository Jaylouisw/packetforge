# MikroTik CRS5xx 100G family: the rate ladder each cage publishes

Read 2026-12-08. Sources:

- CRS504-4XQ-IN manual — <https://manual.mikrotik.com/hardware/crs504-4xq-in/> (HTTP 200)
- CRS510-8XS-2XQ-IN manual — <https://manual.mikrotik.com/hardware/crs510-8xs-2xq-in/> (HTTP 200)
- CRS518-16XS-2XQ-RM manual — <https://manual.mikrotik.com/hardware/crs518-16xs-2xq-rm/> (HTTP 200)
- CRS520-4XS-16XQ-RM manual — <https://manual.mikrotik.com/hardware/crs520-4xs-16xq-rm/> (HTTP 200)
- Product pages: <https://mikrotik.com/product/crs504_4xq_in>,
  <https://mikrotik.com/product/crs510_8xs_2xq_in>,
  <https://mikrotik.com/product/crs518_16xs_2xq>,
  <https://mikrotik.com/product/crs520_4xs_16xq_rm>

## What the manuals say

Two of the four manuals print a supported-speeds line, and both print it in the same
"1x / 2x / 4x" shorthand — what one cage does when it is *one* interface versus what a
breakout cable does to it.

CRS504-4XQ-IN, *Extension slots and ports*:

> Number of 100Mbit Ethernet ports 1
> Number of 100G QSFP28 ports 4
> 100G QSFP28 supported speeds: 1x 100G; 2x 50G; 1x 50G; 1x 40G; 4x 25G; 4x 10G; 4x 1G. Not supported: 2x 40G

CRS518-16XS-2XQ-RM, *Extension slots and ports*:

> A number of 100M Ethernet ports 1.
> A number of 25G SFP28 ports 16.
> A number of 100G QSFP28 ports 2.
> 100G QSFP28 supported speeds: 1x 100G; 2x 50G; 1x 50G; 1x 40G; 4x 25G; 4x 10G; 4x 1G. Not supported: 2x 40G
> 25G SFP28 supported speeds: 1x 25G; 1x 10G; 1x 2.5G; 1x 1G. Not supported: 1x 5G

The CRS518's product page says the same in prose: "With 2x 100 Gigabit QSFP28 ports and
16x 25 Gigabit SFP28 ports", and "The 25-gigabit ports are backward compatible with 10
Gigabit and 1 Gigabit SFP devices."

CRS510-8XS-2XQ-IN and CRS520-4XS-16XQ-RM print only counts ("Number of 25G SFP28 ports 8",
"Two 1G/10G Ethernet ports for management access") with no ladder at all. Their specs keep
the engine's cage defaults, and this note records that as an *unanswered* question rather
than a decision.

## The rule this note encodes

A `1x` rate is one interface at that rate and belongs in `speedCaps`. A `2x`/`4x` rate is a
breakout cable turning one cage into two or four interfaces; the cage never trains at it as
a single port, so it stays out — the same rule the QFX10002 work used for 10G.

That gives:

| Model | Cage | Count | `1x` rates → `speedCaps` |
| --- | --- | --- | --- |
| CRS504-4XQ-IN | QSFP28 | 4 | 40G, 50G, 100G |
| CRS518-16XS-2XQ-RM | SFP28 | 16 | 1G, 2.5G, 10G, 25G |
| CRS518-16XS-2XQ-RM | QSFP28 | 2 | 40G, 50G, 100G |

`2x 50G`, `4x 25G`, `4x 10G` and `4x 1G` are excluded on the QSFP28 cages, and the
CRS518's SFP28 ladder keeps 5G out because the manual excludes it by name.

## What this changed

Before, the catalogue let the cage defaults speak, and both defaults were narrower than
the vendor's table:

- CRS518 SFP28: `[1000, 10000, 25000]` — `speed 2.5g` answered
  `% SFP28-1 does not support 2.5G - it supports 1G, 10G, 25G` on a port MikroTik lists
  as supporting `1x 2.5G`. 2.5G is a real deployment rate on this box: it is what a
  2.5GBASE-T SFP or a 2.5G access link plugs into.
- CRS518 and CRS504 QSFP28: `[40000, 100000]` — `speed 50g` was refused on cages the
  manual lists as supporting `1x 50G`.

After: `speed 2.5g` on an SFP28 cage and `speed 50g` on a QSFP28 cage both succeed, the
caps print as `1G, 2.5G, 10G, 25G` and `40G, 50G, 100G`, and `speed 5g` / `speed 25g`
are still refused with the printed ladder. `maxSpeedMbps` does not move: 25000 and 100000.
