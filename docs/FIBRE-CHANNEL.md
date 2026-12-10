# Fibre Channel

Fibre Channel is a different network in the same socket. An 8G FC optic seats in an SFP+ cage
exactly as a 10GBASE-SR one does, the connector check passes, and the link still cannot carry a
frame. PacketForge models it as its own protocol family so that the physical fit and the frame
protocol are two separate questions, and a lab can build a SAN — or be told precisely why a cable
between a SAN switch and an Ethernet switch will never work.

## The rate ladder is not the number on the box

This is the part that surprises people, and the part the engine gets right. Fibre Channel frames
its payload, and which framing it uses changes the direction of the difference:

| Name | Line rate | Framing | Why |
|---|---|---|---|
| 2GFC | 2,125 Mbps | 8b/10b | line rate is **above** the name |
| 4GFC | 4,250 Mbps | 8b/10b | line rate is **above** the name |
| 8GFC | 8,500 Mbps | 8b/10b | line rate is **above** the name |
| 10GFC | 10,519 Mbps | 8b/10b | line rate is **above** the name |
| 16GFC | 14,025 Mbps | 64b/66b | line rate is **below** the name |
| 32GFC | 28,050 Mbps | 64b/66b | line rate is **below** the name |
| 64GFC | 57,800 Mbps | 64b/66b | line rate is **below** the name |
| 128GFC | 112,200 Mbps | 64b/66b | four 32G lanes |

So a "32G" port is 28.05 Gbit/s and a "2G" port is 2.125 Gbit/s. A model that read the name as a
bit rate would put a 64G port at 64000 Mbps, let it negotiate with a 100G Ethernet port, and be
wrong in both directions at once. `engine/media.js` carries the real rate in `speedMbps` and the
class in `fcRate`.

## Cages

Fibre Channel has its own cages rather than borrowing the Ethernet ones:

| Cage | Carries | Note |
|---|---|---|
| `fc-sfp` | 2G / 4G / 8G / 10G / 16G | the SFP+ socket, FC flavour |
| `fc-sfp28` | 8G / 16G / 32G | 32G needs the SFP28 width |
| `fc-sfpdd` | 16G / 32G / 64G | SFP-DD, for 64G |
| `fc-qsfp28` | 32G / 128G | four 32G lanes |

Sharing the Ethernet cages was the obvious shortcut and it is wrong: the cage supplies the
**default** rate ladder when a port declares none, so an Ethernet SFP+ port with no `speedCaps`
would inherit 8G/16G and an Ethernet-to-Ethernet link could negotiate a Fibre Channel rate. The
separate cages keep the two ladders apart while still mating physically — `cagesMate('sfp+',
'fc-sfp')` is `true`, because the hardware does.

## What is refused, and why

An FC port cabled to an Ethernet port refuses with `E_PROTOCOL_MISMATCH`:

```
SFP28 (FC) is a Fibre Channel port and SFP+ is Ethernet. The connector is the same LC/SFP family
and the optic will even seat, but Fibre Channel carries FC frames at its own rate ladder
(8/16/32/64G run at 8.5/14.025/28.05/57.8 Gbit/s) and an Ethernet port has no FC login, so no
frame ever crosses. Put an FC HBA or switch on the other end.
```

The cage is named the way the product is, not the way it is keyed: `CAGES` in `engine/media.js`
stores this one as `fc-sfp28` and prints `SFP28 (FC)`, and the console puts the two endpoints in
front of the sentence (`Brocade G610 32G FC switch/0 <-> <device>/<port>: ...`).

Four details worth keeping:

- The check runs **before** the BiDi explanation. Both are true of some pairs, and the protocol is
  the more fundamental reason: a user who has plugged an FC optic into a switch port needs to hear
  about the protocol, not about the shape of the strand.
- A socket the module genuinely does not fit is refused on the *connector* instead: an FC module
  in an **RJ45** port is `E_CONNECTOR_MISMATCH` — `Cannot mate SFP+ (FC) to RJ45 (incompatible
  connectors)`.
- A **1G SFP** port is not that case either: the socket is the same, so the pair is refused on the
  **protocol**, in the words above, from whichever end the cable names. It answered two ways until
  #2103 — `CAGE_MATE` in `engine/media.js` listed `fc-sfp` under `sfp` but not `sfp` under
  `fc-sfp`, and `canMate()` asks one direction only, so on an EdgeSwitch-16 (`sw`, port `SFP1`) and
  a QLogic 5800V (`san`, port `0`) `topology.validateLink('sw', 'SFP1', 'san', '0')` refused on the
  protocol while `topology.validateLink('san', '0', 'sw', 'SFP1')` refused on the connector,
  `Cannot mate SFP+ (FC) to SFP (incompatible connectors)`. Both FC SFP rows now name `sfp`, so the
  two calls return the same `E_PROTOCOL_MISMATCH` with the same sentence.
- `test/fibre-channel.test.js` pins the SFP+ pair in both directions and never cables the 1G SFP
  one, so no test holds this pair in place. Its comment still gives the old reason — "an 8G FC
  module does not physically fit a plain SFP cage, so that pair refuses on the connector" — which
  the mating table no longer says; that comment is the test's to correct.

## Two FC ports link and negotiate down

A 64G port and a 32G port link at 28.05 Gbit/s: the faster port declares the whole ladder it can
run (`speedCaps`), and negotiation takes the highest rung both ends share, exactly as Ethernet does
with 1000/10000. Fibre Channel negotiates through 32/16/8, so this falls out of the same rule
rather than needing a special case.

## Devices

| Device | Ports |
|---|---|
| QLogic 5800V | 20 device ports at 2/4/8G + 4 ISL ports at 10GFC |
| Brocade G610, HPE SN3600B | 24 × 32G |
| Brocade G720 | 56 × 64G |
| Cisco MDS 9124V | 24 × multispeed 8/16/32/64G |
| Cisco MDS 9148S | 48 × multispeed 2/4/8/16G |
| Dell Connectrix DS-6630B | 96 × 32G + 8 × 128GFC |

The 5800V's 20G ISL figure is two 10GFC ports bonded, which this model expresses as two links
rather than one 20G port.

## What is not modelled

- **Fabric services.** No FLOGI/PLOGI, no name server, no zoning, no FC-IP. A lab can cable a SAN
  but not configure one; the simulator's data path is Ethernet/IP.
- **Optic part numbers above 32G.** `catalogue/optics/transceivers.json` names the 2/4/8/10/16/32G
  modules (DS-SFP-FC-2G-SW/LW through DS-SFP-FC32G-SW/LW), so a link running at any rate from
  2.125 to 28.05 Gbit/s quotes the part that goes in each end - 216 of the 304 FC ports in
  `devices/` declare one of those rates, and the 68 `fc-sfp` ports (the 5800V's 20 device ports,
  the 9148S's 48) that declare 2G and 4G in `speedCaps` name a module at those rungs too. The 4G
  row is the one place the quoted reach is not the best MMF column: `engine/media.js` rates
  `4gfc-sw` at 150 m, which is Cisco's OM2 figure, where the same table reaches 380 m on OM3 - so
  the catalogue quotes the figure the link validator enforces. 64G and 128G are still
  described by their rate class only: `engine/media.js` rates `64gfc-sw` at 30 m where Cisco's
  datasheet says 70 m on OM3 and 100 m on OM4, and it lists `128gfc-sw` as duplex LC where the
  only module that implements it (DS-SFP-4X32G-SW) is MPO-12, while `128gfc-lw` has no product at
  all. Those are media-table questions, not catalogue ones, and are recorded in
  [research/fibre-channel-optics-parts.md](../research/fibre-channel-optics-parts.md).
- **Credit-based flow control and BB credits.** An FC link's real carrying capacity depends on
  buffer-to-buffer credits, which the simulator does not count.

## Adding an FC device

1. Put the ports in an `fc-*` cage and declare `speedCaps` from the ladder — never the marketing
   name. Brocade's "48 x 64G" is `[57800]`, or `[14025, 28050, 57800]` for a multispeed port.
2. Keep the marketing name in `speed` so the UI reads like the datasheet.
3. Say "Fibre Channel" (or the vendor's SAN branding) in the description. `test/spec-vs-description`
   uses that to know it should read "64G" as 57.8 Gbit/s, and `test/fibre-channel.test.js` uses the
   `fc-*` cages to check the port count against the description.
