# Fibre Channel optics: 304 ports, no part numbers

`catalogue/optics/transceivers.json` carried 39 modules and not one of them was Fibre
Channel, so `docs/FIBRE-CHANNEL.md` had to say it out loud: *"an FC link is described by its
rate class (SW/LW) rather than a vendor part."* A SAN in this simulator could be cabled and
could not be ordered.

## The census (devices/, 2026-12-10)

Every interface whose connector is an `fc-*` cage, counted from `devices/**/*.json`:

| Model | Cage | Declared speed | `speedCaps` | Ports |
|---|---|---|---|---|
| QLogic 5800V | `fc-sfp` | 8G | 2125, 4250, 8500 | 20 |
| QLogic 5800V | `fc-sfp` | 10G | 8500, 10519 | 4 |
| Cisco MDS 9148S | `fc-sfp` | 16G | 2125, 4250, 8500, 14025 | 48 |
| Brocade G610 | `fc-sfp28` | 32G | 8500, 14025, 28050 | 24 |
| HPE SN3600B | `fc-sfp28` | 32G | 8500, 14025, 28050 | 24 |
| Dell DS-6630B | `fc-sfp28` | 32G | 8500, 14025, 28050 | 96 |
| Dell DS-6630B | `fc-qsfp28` | 128G | 28050, 112200 | 8 |
| Brocade G720 | `fc-sfpdd` | 64G | 14025, 28050, 57800 | 56 |
| Cisco MDS 9124V | `fc-sfpdd` | 64G | 8500, 14025, 28050, 57800 | 24 |

**304 ports across 7 models.** This change names 216 of them (8G, 10G, 16G, 32G).

## The eight modules

All eight are Cisco, all eight are in the MDS 9000 Family Pluggable Transceivers data sheet
(updated 2024-06-05), and each reach below is the OM3 figure - the figure `engine/media.js`
already uses for the same media id, so the inspector and the link validator cannot disagree.

| Part | Class | Form factor | λ | Reach | Table |
|---|---|---|---|---|---|
| DS-SFP-FC8G-SW | 8GFC-SW | SFP+ (`fc-sfp`) | 850 nm MMF | 150 m OM3 / 190 m OM4 | Table 12 |
| DS-SFP-FC8G-LW | 8GFC-LW | SFP+ | 1310 nm SMF | 10 km | Table 12 |
| DS-SFP-FC10G-SW | 10GFC-SW | SFP+ | 850 nm MMF | 300 m OM3 (82 m OM2, 33 m OM1) | Table 16 |
| DS-SFP-FC10G-LW | 10GFC-LW | SFP+ | 1310 nm SMF | 10 km | Table 16 |
| DS-SFP-FC16G-SW | 16GFC-SW | SFP+ | 850 nm MMF | 100 m OM3 / 125 m OM4 | Table 33 |
| DS-SFP-FC16G-LW | 16GFC-LW | SFP+ | 1310 nm SMF | 10 km | Table 33 |
| DS-SFP-FC32G-SW | 32GFC-SW | SFP28 (`fc-sfp28`) | 850 nm MMF | 70 m OM3 / 100 m OM4 | Table 44 |
| DS-SFP-FC32G-LW | 32GFC-LW | SFP28 | 1310 nm SMF | 10 km | Table 44 |

Source for all eight:
<https://www.cisco.com/c/en/us/products/collateral/storage-networking/mds-9000-series-multilayer-switches/product_data_sheet09186a00801bc698.html>

Cross-checked against the MDS 9132T hardware installation guide's technical specifications
page, which prints the same 16G and 32G tables:
<https://www.cisco.com/c/en/us/td/docs/switches/datacenter/mds9000/hw/9132t/cisco_mds9132T_hardware_install_guide/tech_specs.html>

The rate is the part's own class, not the number on the box: 8G = 8.5 Gbit/s (8b/10b),
10G = 10.518, 16G = 14.025 (64b/66b), 32G = 28.05. `test/optics-catalogue.test.js` pins each
catalogue row's `speedMbps` to `MEDIA[...].speedMbps` so a "32G" row cannot drift to 32000.

## Two rates are deliberately left unnamed

### 64G - 80 ports (G720, MDS 9124V)

Cisco publishes DS-SFP-FC64G-SW and DS-SFP-FC64G-LW, and the table is unambiguous: 57.8 GBd,
70 m on OM3, 100 m on OM4, 20 m on OM2 for SW; 10 km for LW at 57.8/28.05/14.025 GBd.

But `engine/media.js` rates `64gfc-sw` at **30 m** (`maxRangeM: 30`), and that 30 m is not a
number Cisco prints at any fibre grade. Recording 100 m in the catalogue would have the
inspector quote a reach the validator refuses at 31 m; recording 30 m would put a figure in
the catalogue that no datasheet states. The contradiction is in the media table, and
correcting it changes what the link validator accepts, which is outside this loop's remit.

### 128G - 8 ports (DS-6630B)

The only product is **DS-SFP-4X32G-SW** - a QSFP28, 850 nm, MPO-12, 100 m on OM4 / 70 m on
OM3, 4 x 32G = 112.2 Gbit/s. Two things in `engine/media.js` do not match it:

- `128gfc-sw` declares `connector: 'lc'`. The module is parallel: four MMF pairs in an MPO-12
  ferrule. A catalogue row with `connector: 'lc'` would mate with a duplex LC trunk that has
  nowhere to land.
- `128gfc-lw` exists as a medium (1310 nm, 10 km) and **no 128G longwave transceiver is sold**
  by anyone. Long-distance 128G ISLs are built with a 4x32G CWDM or a muxponder, not a single
  colour.

## Still missing after this change

- **2G and 4G modules** (DS-SFP-FC-2G-SW/LW, DS-SFP-FC4G-SW/MR/LW). Both `fc-sfp` and
  `fc-sfp28` offer the 2gfc/4gfc media as downshift rungs, and the 5800V's ladder starts at
  2.125 GBd - but no port in `devices/` declares 2G or 4G as its speed, so nothing is
  unbuyable today.
- **64G and 128G**, for the reasons above.
