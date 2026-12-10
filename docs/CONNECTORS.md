# Connectors, Cages and Ferrule Polish

**A port is a cage plus a set of media. A cable is legal only when the two cages
mate, the two ports share a medium, and a common line rate exists.** This
document is the reference for that model: every cage the engine knows, what each
one physically accepts, why some cables are refused, and how to add a new
connector family without breaking the ones already modelled.

All of it lives in two files:

| File | Holds |
|------|-------|
| `engine/media.js` | `MEDIA`, `CAGES`, `CAGE_ALIAS`, `CAGE_MATE`, `CAGE_MEDIA`, `CAGE_SPEEDS`, `FERRULE`, `inferCage`, `derivePortHardware`, `commonMedia`, `commonMediaBridged`, `negotiateSpeed`, `canMate`, `polishMismatch` |
| `engine/optical.js` | the ODN catalogue, `patchCords`/`patchCord`, `hybridCord`, `cordFits`, `cordLossDb`, and `ponBudget` |
| `engine/validation.js` | `validateConnection`, `validateTopology`, the `RULES` catalogue of error codes |

`engine/media.js` is pure data plus pure functions — no dependency on `Device` or
`Topology` — so it can be required from the engine, the server or a test.

---

## 1. Vocabulary

| Term | Meaning | Where it is defined |
|------|---------|---------------------|
| **Cage** | The physical socket fitted to the box: `rj45`, `sfp+`, `qsfpdd`, `sc-apc`, `coax`, `antenna`… A cage is hardware, not a protocol. | `CAGES` (28 entries) |
| **Medium** | The cable, optic, DAC or radio band that goes *in* the cage: `10gbase-lr`, `dac-100g`, `gpon-sc-apc`, `wireless-5`. | `MEDIA` (90 entries) |
| **Mate** | Two cages are physically able to accept each other. | `CAGE_MATE` / `cagesMate()` |
| **Ferrule** | The precision ceramic sleeve at the end of a fibre connector. Has a *shape* (SC, LC, MPO) and a *polish* (UPC flat, APC angled 8°). | `FERRULE` / `ferrule()` |
| **Port hardware** | The derived descriptor hung on every interface: `{ cage, cageName, family, media[], speedCaps[], maxSpeedMbps, poeOut, poeIn }`. | `derivePortHardware()` |

Two cages with the same shape but a different polish are a *polish* mismatch;
two cages with different shapes are a *connector* mismatch. The engine keeps
those apart because "wrong patch lead, swap it" and "these two things cannot ever
connect" are different mistakes. See section 4.

---

## 2. The twenty-eight cages

Family is the value the engine reports in `port.hardware.family`. The
`combo`, `coax`, `dsl`, `powerline` and `management` values are the
subscriber/management families; the UI groups them as copper / combo / fibre /
console / other.

| Cage | Name | Family | Mates with | Media it can carry | Speed classes (Mbps) |
|------|------|--------|-----------|--------------------|----------------------|
| `rj45` | RJ45 | copper | `rj45`, `combo` | `10base-t`, `100base-tx`, `1000base-t`, plus `2.5gbase-t`, `5gbase-t`, `10gbase-t` when the port is rated that high | 10, 100, 1000 (all filtered by the port rating), plus 2500 / 5000 / 10000 when rated that high |
| `sfp` | SFP | optical | `sfp`, `sfp+`, `sfp28`, `sfp56`, `combo`, `fc-sfp`, `fc-sfp28` | `1000base-sx`, `1000base-lx`, `1000base-ex`, `1000base-zx`, the BX10 pair `1000base-bx-u` / `1000base-bx-d`, `1000base-t-sfp`, `dac-1g` | 1000, 2500 (fixed) |
| `sfp+` | SFP+ | optical | `sfp`, `sfp+`, `sfp28`, `sfp56`, `combo`, `fc-sfp`, `fc-sfp28`, `fc-sfpdd` | `10gbase-sr`, `10gbase-lr`, `10gbase-er`, `1000base-sx`, `1000base-lx`, the BX10 pair `1000base-bx-u` / `1000base-bx-d`, `1000base-t-sfp`, `dac-10g`, `dac-10g-active`, `aoc-10g` | 1000, 10000 (fixed) |
| `sfp28` | SFP28 | optical | `sfp`, `sfp+`, `sfp28`, `sfp56`, `combo`, `fc-sfp`, `fc-sfp28`, `fc-sfpdd` | `25gbase-sr`, `25gbase-lr`, `10gbase-sr`, `10gbase-lr`, `10gbase-er`, `dac-25g`, `dac-10g`, plus the 1G optics `1000base-sx`, `1000base-lx`, `1000base-ex`, `1000base-zx`, `1000base-bx-u`, `1000base-bx-d`, `1000base-t-sfp`, `dac-1g` | 1000, 10000, 25000 (filtered by rating) |
| `sfp56` | SFP56 | optical | `sfp`, `sfp+`, `sfp28`, `sfp56`, `combo` | `50gbase-sr`, `50gbase-lr`, `25gbase-sr`, `25gbase-lr`, `dac-25g` | 25000, 50000 |
| `combo` | Combo | combo | `combo`, `rj45`, `sfp`, `sfp+`, `sfp28` | Union of the `rj45` and `sfp` lists: the six copper media plus `1000base-sx`, `1000base-lx`, `1000base-ex`, `1000base-zx`, `1000base-bx-u`, `1000base-bx-d`, `1000base-t-sfp`, `dac-1g` | 10, 100, 1000, and 10000 when rated 10G |
| `qsfp+` | QSFP+ | optical | `qsfp+`, `qsfp28`, `qsfpdd`, `qsfp56` | `40gbase-sr4`, `40gbase-lr4`, `dac-40g` | 40000 |
| `qsfp28` | QSFP28 | optical | `qsfp+`, `qsfp28`, `qsfpdd`, `qsfp56`, `fc-qsfp28` | `100gbase-sr4`, `100gbase-lr4`, `dac-100g`, `40gbase-sr4`, `40gbase-lr4` | 40000, 100000 |
| `qsfpdd` | QSFP-DD | optical | `qsfpdd`, `qsfp28`, `qsfp+`, `qsfp56` | `200gbase-dr4`, `200gbase-fr4`, `400gbase-dr4`, `400gbase-fr4`, `100gbase-sr4`, `100gbase-lr4`, `40gbase-sr4`, `40gbase-lr4`, `dac-100g` | 40000, 100000, 200000, 400000 (filtered by the port rating) |
| `qsfp56` | QSFP56 | optical | `qsfp56`, `qsfp28`, `qsfp+` | `200gbase-dr4`, `200gbase-fr4`, `100gbase-sr4`, `100gbase-lr4`, `40gbase-sr4`, `40gbase-lr4`, `dac-100g` | 40000, 100000, 200000 |
| `xfp` | XFP | optical | `xfp` only | `10gbase-sr`, `10gbase-lr`, `10gbase-er` | 10000 |
| `cfp2` | CFP2 | optical | `cfp2` | `200gbase-fr4`, `200gbase-dr4`, `100gbase-lr4`, `40gbase-lr4` | 40000, 100000, 200000 |
| `fc-sfp` | SFP+ (FC) | fibre-channel | `fc-sfp`, `sfp`, `sfp+`, `sfp28`, `fc-sfp28`, `fc-sfpdd` | `2gfc-sw`, `2gfc-lw`, `4gfc-sw`, `4gfc-lw`, `8gfc-sw`, `8gfc-lw`, `10gfc-sw`, `10gfc-lw`, `16gfc-sw`, `16gfc-lw` | 2125, 4250, 8500, 10519, 14025 |
| `fc-sfp28` | SFP28 (FC) | fibre-channel | `fc-sfp28`, `fc-sfp`, `sfp`, `sfp28`, `sfp+`, `fc-sfpdd` | `32gfc-sw`, `32gfc-lw`, `16gfc-sw`, `16gfc-lw`, `8gfc-sw`, `8gfc-lw` | 8500, 14025, 28050 |
| `fc-sfpdd` | SFP-DD (FC) | fibre-channel | `fc-sfpdd`, `fc-sfp28`, `fc-sfp`, `sfp28`, `sfp+` | `64gfc-sw`, `64gfc-lw`, `32gfc-sw`, `32gfc-lw`, `16gfc-sw`, `16gfc-lw` | 14025, 28050, 57800 |
| `fc-qsfp28` | QSFP28 (FC) | fibre-channel | `fc-qsfp28`, `qsfp28` | `128gfc-sw`, `128gfc-lw`, `32gfc-sw`, `32gfc-lw` | 28050, 112200 |
| `sc-apc` | SC/APC | optical | `sc-apc` only | `gpon-sc-apc`, `xgspon-sc-apc` | 100, 1000, 1244, 2488, 9953 (filtered by rating) |
| `sc-upc` | SC/UPC | optical | `sc-upc` only | `gpon-sc-upc`, `xgspon-sc-upc`, `100base-fx`, `1000base-lx` | 100, 1000, 1244, 2488, 9953 (filtered by rating) |
| `lc-upc` | LC/UPC | optical | `lc-upc` only | `gpon-lc-upc`, `xgspon-lc-upc`, plus one Ethernet optic chosen by rate: `1000base-lx` (≥1G), `10gbase-lr` (≥10G), `25gbase-lr` (≥25G), `100gbase-lr4` (≥100G) | 1000, 1244, 2488, 9953, 10000, 25000, 100000 (filtered by rating) |
| `lc-apc` | LC/APC | optical | `lc-apc` only | `gpon-lc-upc`, `xgspon-lc-upc`, plus one Ethernet optic chosen by rate: `1000base-lx` (≥1G), `10gbase-lr` (≥10G), `25gbase-lr` (≥25G), `100gbase-lr4` (≥100G) | 1000, 1244, 2488, 9953, 10000, 25000, 100000 (filtered by rating) |
| `coax` | F-connector | coax | `coax` only | `moca-11`, `moca-25`, `docsis-30`, `docsis-30-us`, `docsis-31`, `docsis-31-us` | 175, 200, 1000, and 2500 / 5000 / 10000 gated by rating |
| `dsl` | RJ11 | dsl | `dsl` only | `adsl2plus`, `vdsl2-17a`, `vdsl2-35b` | 24, 100, and 300 when rated 300M |
| `powerline` | Mains | powerline | `powerline` only | `homeplug-av`, `homeplug-av2`, `ghn`, `ghn-25` | 200, 1000, 1700, 2500 (filtered by rating) |
| `serial` | V.35 | serial | `serial` only | `serial-v35` | 0.064 … 8 (the ladder), filtered by the port - 1.544 on the 2811's WIC-2T, **clocked** by the DCE end |
| `console` | Console | management | `console` only | `console-rs232` at 115200, plus the slower variants `console-rs232-57600`, `console-rs232-38400`, `console-rs232-19200`, `console-rs232-9600` | 0.0096, 0.0192, 0.0384, 0.0576, 0.1152 (fixed) |
| `usb` | USB | management | `usb` only | `usb-console` | 12 |
| `antenna` | Antenna | wireless | `antenna` only | the bands the port's generation reaches (`wireless-2.4`, `wireless-5`, `wireless-6`, `wireless-7` for 802.11be), or exactly the one band it declares — `wireless-60` included | the port's declared rate |
| `wwan` | Cellular | wireless | **nothing** | `lte`, `lte-a`, `5g-sub6`, `5g-mmwave` | the modem's own category |

That is **28 cages**. `CAGES` is the authority; if you add one, this table and
the tests in section 8.3 are what has to change with it.

`wwan` is the odd one out: it mates with nothing at all, including itself. A cellular modem
connects to a base station, not to a patch lead, so a lab with two 5G CPEs in it has two
subscribers to a network neither of them contains — not a cable between them. It sits in the
`wireless` family so it carries no power, and it is a separate cage from `antenna` so the
link inspector can say which kind of radio a box has instead of calling every radio a Wi-Fi
radio (issue #129).

### Reading the table

- **`rj45` is not a synonym for "ethernet".** It is one cage among twenty-eight. A
  10GBASE-T port is `rj45`; a 10GBASE-SR port is `sfp+`. Only the cage decides
  what plugs in.
- **The SFP family intermates across rates.** `sfp`, `sfp+`, `sfp28` and `sfp56`
  all mate with each other in both directions, because a slower module fits a
  faster cage. What stops a 25G module in an SFP cage is the *medium and speed*
  intersection, not the connector — the 25G optics are simply not in the SFP
  cage's media list.
- **QSFP and SFP never mix.** `qsfp+`, `qsfp28`, `qsfpdd` and `qsfp56` mate
  among themselves; none of them mates with the SFP family. Different shell
  width. The one direction that is not mutual: a QSFP-DD cage takes a QSFP56
  module, and a QSFP56 cage does not take a QSFP-DD one, because the module is
  deeper than the cage.
- **A Fibre Channel cage is the same socket, a different ladder.** `fc-sfp`,
  `fc-sfp28` and `fc-sfpdd` mate with the Ethernet `sfp+`/`sfp28` cages and
  `fc-qsfp28` mates with `qsfp28`, because the hardware really does take an FC
  module. What refuses the link is the protocol, not the connector — no medium
  is common to a 16GFC and a 10GBASE-SR port. See
  [FIBRE-CHANNEL.md](FIBRE-CHANNEL.md).
- **The four PON cages mate only with themselves.** `sc-apc` will not meet
  `sc-upc`, and `lc-apc` will not meet `lc-upc`. That is the polish rule
  (section 4.2).
- **`lc-upc` and `lc-apc` carry identical media.** Both offer the PON media plus
  one Ethernet optic chosen by the declared rate (LR/LX variants, which really do
  terminate in LC), and neither medium id says "APC". Polish exists only in the
  cage and in `FERRULE`; `CAGE_MATE` refuses the pair before any medium is
  considered, so the enforcement is real even though the ids look identical.
- **LC is a connector, not a protocol.** A port whose spec says
  `"connector": "lc"` is aliased to `lc-upc` (the flat, blue, ubiquitous variant)
  rather than becoming a third, unmateable cage. Model APC explicitly as
  `lc-apc`.
- **`combo` speed classes stop at 10G** even when the port is rated higher, and
  they never include 2.5G/5G even though the media list offers those optics.
  Model a 2.5G combo port as its own cage rather than relying on this list.

### Speeds are the cage's, then the port's

`CAGE_SPEEDS` gives the *cage* its speed classes, and `derivePortHardware` calls
it with the port's declared rate. Rate-agile cages (`rj45`, `combo`, `sfp28`,
`qsfpdd`, the PON cages, `coax`, `dsl`, `powerline`, `serial`, `antenna`,
`wwan`) filter their list with `maxMbps`; fixed-rate cages (`sfp`, `sfp+`,
`qsfp+`, `qsfp28`, `qsfp56`, `sfp56`, `xfp`, `cfp2`, the four `fc-*` cages,
`console`, `usb`) return the same list whatever the port is rated. Final link
speed is then:

```
speed = max(intersection(portA.speedCaps, portB.speedCaps))
speed = min(speed, chosenMedium.speedMbps)
```

The second clamp is why a 10G port pair with a `1000base-t-sfp` selected runs at
1000 Mbps, not 10000. "Both cages could do 10G" is not enough — the glass in the
cage decides.

A fixed ladder is not a free pass either: `derivePortHardware` filters the
cage's list against the port's own `maxSpeedMbps` after the table has run
("belt and braces", so that a table which forgets to filter cannot make a
1000 Mbps port negotiate 2500). A port declared `"speed": "10G"` with
`"connector": "sfp28"` therefore gets `speedCaps: [1000, 10000]`, not
`[10000, 25000]`. What no table can know is that a particular platform refuses
a rate the cage allows — an Aruba 8325P does not do 1G in an SFP28 cage at all —
so a catalogue entry that knows better says so itself:

```json
{ "name": "xe1/1", "type": "ethernet", "speed": "10G",
  "connector": "sfp28", "speedCaps": [10000] }
```

If the datasheet says the port is 10G only, say so with `speedCaps: [10000]`;
`CAGE_SPEEDS` will not do it for you.

---

## 3. Where cage inference comes from

Device specs stay terse: `{ "name": "Gi1/1/1", "type": "ethernet", "speed": "10G" }`.
`derivePortHardware` picks the cage in this order:

```
spec.cage  ->  spec.connector  ->  inferCage(spec, maxMbps)
```

so a spec can always name its own connector, and `"connector": "sfp+"` is the
usual way. Before the cage is used, `derivePortHardware` normalises it twice:

- **Aliases.** `CAGE_ALIAS` maps a bare connector token that is really a cage
  onto the cage it means — nineteen entries onto five cages: `lc` → `lc-upc`
  and `sc` → `sc-upc` (a datasheet names the connector, and a cage has to
  carry a polish), `f`, `f-connector` and `mcx` → `coax` (how a DOCSIS port
  and a CMTS return-path port are described), `rj11` → `dsl`, plus thirteen
  spellings of a radio connector (`antenna`, `sma`, `rp-sma`, `rsma`,
  `sma-female`, `n-type`, `ntype`, `tnc`, `wireless`, `radio`, `wifi`, `wi-fi`,
  `wlan`) → `antenna`, because none of them is an RJ45 socket.
- **Unknowns.** A cage that is not a key of `CAGES` stays as it is, but with
  `family: 'unknown'`, no media, no speed caps and no mates — so every cable
  touching it is refused with `E_CONNECTOR_MISMATCH` naming the raw token. It is
  never silently reinterpreted as RJ45.

When the spec is silent, `inferCage` decides from the **type and name first, and
the speed only last**:

1. A **modem name** is checked before anything else, even the type: `wwan1`,
   `wan5g`, `modem0`, `lte1`, `nr5g`, `nr0`, `5g1` → `wwan`. The name has to
   win because specs write a cellular port as `type: "wireless"`, borrowing the
   radio family, and the type rule below would otherwise claim the port for
   Wi-Fi. Only the name makes a modem: `{ "type": "wwan" }` is a radio and comes
   out `antenna`, while `{ "name": "wwan1" }` comes out `wwan`.
2. Then `type`, which decides outright for the non-ethernet families - and it
   takes twelve spellings of a radio, not two: `wireless`, `radio`, `wifi`,
   `wi-fi`, `wlan`, `wwan`, `cellular`, `lte`, `nr5g`, `5g-nr`, `satellite` and
   `microwave` all → `antenna`; `console` → `console`, `usb` → `usb`,
   `coax` → `coax`, `dsl`/`adsl`/`vdsl` → `dsl`, `powerline`/`plc`/`mains` →
   `powerline`, `serial`/`v35`/`smart-serial` → `serial`.
3. Failing that, the name is asked, and a radio name comes before a console one:
   `wlan0`, `wifi1`, `radio2`, `wwan0`, `nr5g0` → `antenna`; then
   `/console|con\d|tty|aux/` → `console` (so `aux0` is a console, never RJ45);
   `/usb/` → `usb`; `Se0/0/0`, `Serial0/1`, `s0/0` → `serial` - a WIC-2T port is often
   written with no type at all, and this rule is what keeps it out of RJ45
   copper.
4. The name decides fibre connectors, and it is checked **before** the generic
   PON fallback: `sc/apc` → `sc-apc`, `sc/upc` → `sc-upc`, `lc/apc` → `lc-apc`,
   `lc/upc` → `lc-upc`, then any PON-ish name (`gpon`, `xgspon`, `pon1`,
   `pon`) → `sc-apc`.
5. Otherwise the port is optical if the name looks optical
   (`sfp|qsfp|xfp|cfp|xe-|et-|fc\d`) **or** the declared speed is 25G, 40G or
   100G; if not, it is `rj45`.
6. Among optical ports the name wins outright: a name containing `qsfpdd` is
   `qsfpdd`, one containing `qsfp56` is `qsfp56` - a rate cannot tell the two
   apart, since 200G over QSFP-DD is the commoner build - and only then does
   the rate grade it: ≥200G `qsfpdd`, ≥100G `qsfp28`, ≥40G `qsfp+`, ≥25G `sfp28`,
   ≥10G `sfp+`, otherwise `sfp`.

Two consequences worth knowing:

- **A 200G port with no connector in its spec becomes `qsfpdd` by rate alone**,
  and a 100G port becomes `qsfp28` - once the port is optical at all, which
  takes a name the fifth rule recognises or a 25G/40G/100G speed: a flat
  `ether1` at 200G is still `rj45`. That is how most uplinks in the catalogue
  are modelled — correctly, as long as the rate in the spec is the truth.
- **A missing `speed` means 1G** (`parseSpeedMbps(spec.speed) || 1000`), which
  means a port with no speed and no connector is RJ45 at 1G. If a fibre port
  comes out copper, the first thing to check is a typo in the port name — the
  name is the only hint the deriver has.

---

## 4. What will not mate, and why

`canMate` asks its questions in a fixed order and returns the **first** verdict, so the answer
never depends on which refusal you had in mind. There are seven checks, and ten distinct codes fall out of them:

| # | The check | The verdict |
|---|---|---|
| 1 | either port is missing | `E_NO_PORT` |
| 2 | exactly one end is an `antenna` | `E_WIRELESS_TO_WIRED` |
| 3 | exactly one end is console-only (`console` or `usb`) | `E_PROTOCOL_MISMATCH` |
| 4 | `cagesMate()` fails | `E_POLISH_MISMATCH` when the ferrule shapes match and the polishes do not; otherwise `E_CONNECTOR_MISMATCH` — unless a copper SFP module in the cage bridges the pair (section 4.1), which falls through rather than returning |
| 5 | both ends are console-only | `E_BAUD_MISMATCH` |
| 6 | no shared medium | `E_PROTOCOL_MISMATCH` when one end is Fibre Channel and the other Ethernet, `E_BIDI_SAME_WAVELENGTH` or `E_BIDI_MISMATCH` for single-strand optics, `E_NO_COMMON_MEDIA` otherwise |
| 7 | a shared medium, no shared rate | `E_NO_COMMON_SPEED` |

| Refused pair | Code | Reason |
|--------------|------|--------|
| RJ45 into an SFP/SFP+/SFP28/QSFP cage | `E_CONNECTOR_MISMATCH` | Copper plug cannot enter a module cage |
| Fibre optic into an RJ45 socket | `E_CONNECTOR_MISMATCH` | The socket has no cage to hold a ferrule |
| SC/APC into SC/UPC, LC/APC into LC/UPC | `E_POLISH_MISMATCH` | Same ferrule shape, incompatible endface angle |
| LC into SC (any polish) | `E_CONNECTOR_MISMATCH` | Different ferrule shape |
| SFP28 into QSFP-DD, QSFP28 into SFP+ | `E_CONNECTOR_MISMATCH` | Different shell size |
| Antenna into anything wired | `E_WIRELESS_TO_WIRED` | A radio has no cable |
| Two radios on different bands | `E_NO_COMMON_MEDIA` | They mate, but share no radio band |
| Console into a data port | `E_CONSOLE_TO_DATA` from `validateConnection`, which suppresses the `canMate` verdict; `canMate` on its own says `E_PROTOCOL_MISMATCH` | Management only |
| A console port at 9600 baud into one at 115200 | `E_BAUD_MISMATCH` | The cable fits and both ends are consoles, so nothing but the baud rate can explain the noise |
| Two 1000BASE-BX-U modules | `E_BIDI_SAME_WAVELENGTH` | Both ends are the same half of a single-strand pair: two transmitters face each other |
| A 1000BASE-BX-U into a duplex optic | `E_BIDI_MISMATCH` | The duplex optic may hear the 1310 nm transmit, but its own transmit never lands on the 1490 nm the BiDi receives |
| Combo RJ45 half while the SFP half is cabled | `E_COMBO_OCCUPIED` | One physical position, two logical ports |

### 4.1 Copper into an optical cage, and fibre into RJ45

The commonest refusal, and the one that is always correct. `CAGE_MATE.rj45` is
`['rj45', 'combo']`; no optical cage lists `rj45`. The reverse fails the same
way — an `sfp+` port against `rj45` finds no entry either.

There is a deliberate distinction inside the optical world that trips people up:
`1000base-t-sfp` is the **copper SFP module**, and it *is* legal in `sfp` and
`sfp+` cages. Bare `1000base-t` — RJ45 copper cabling — is deliberately absent
from those media lists, because including it once let two fibre cages be joined
by a copper run. If you need copper at the far end of an SFP link, the medium is
`1000base-t-sfp`; if you need copper *cabling*, the port is `rj45`.

### 4.2 SC/APC into SC/UPC, and LC/APC into LC/UPC

An APC ferrule is ground at an **8° angle**; a UPC ferrule is flat. Push the two
together and the endfaces meet along one edge only, leaving an **air gap** across
the core. The glass/air boundary reflects roughly 4 % of the light straight back
down the fibre into the transmitter — the very reflection the angled polish
exists to deflect into the cladding. In practice that costs about **3 dB** of
loss, destabilises the laser, and the spring load on the single contact edge can
**chip the endface**. It is not a marginal link; it is a damaged connector.

So `sc-apc` lists only `sc-apc`, `sc-upc` only `sc-upc`, and the same for the LC
pair. `FERRULE` carries the geometry that lets the engine say *why*:

```js
'sc-apc': { shape: 'sc', polish: 'apc', colour: 'green', angleDeg: 8 },
'sc-upc': { shape: 'sc', polish: 'upc', colour: 'blue',  angleDeg: 0 },
'lc-apc': { shape: 'lc', polish: 'apc', colour: 'green', angleDeg: 8 },
'lc-upc': { shape: 'lc', polish: 'upc', colour: 'blue',  angleDeg: 0 },
```

`polishMismatch(a, b)` is true only when `fa.shape === fb.shape` **and**
`fa.polish !== fb.polish`. Anything else falls through to the generic connector
mismatch, which is why SC against LC/APC is `E_CONNECTOR_MISMATCH` and not a
polish error.

Field conventions for the colours are enforced only by comment and by the
`colour` field: green is APC, blue is UPC, aqua is MPO. Use the colour as your
sanity check when reading a datasheet — an OLT "green SC" port is APC.

#### The hybrid cord: the one legal way across

Real OLT-to-ODN plant is *made* of this mismatched pair. Vendor OLT PON modules
ship SC/UPC (FS `GSFP-43-20C`, `XGS-SFP-52-20N2I`) while the ODN side is SC/APC,
and what joins them is a **hybrid patch cord** — a factory-terminated assembly
with UPC on one end and APC on the other. The polish change happens inside the
lead, between two ferrules ground to match each other, so there is no air gap and
nothing to chip.

The engine models that as a **part**, not as a looser rule:

```js
optical.hybridCord('sc-upc', 'sc-apc')   // -> the SMSCSX catalogue entry
optical.hybridCord('sc-apc', 'sc-upc')   // -> the same entry (order does not matter)
optical.hybridCord('sc-apc', 'sc-apc')   // -> null: a matched pair needs no cord
```

`hybridCord(a, b)` only answers for the same shape with different polishes, and
only when `catalogue/optics/odn.json` actually contains a cord terminated that
way. A link then *declares* the part:

```js
topo.connect(olt.id, 'gpon0/1', sp.id, 'uplink', { lengthM: 2000, patchCord: 'SMSCSX' });
```

`validateConnection` returns `ok: true`, `polishWeakened: true`,
`patchCord: 'SMSCSX'`, `patchCordLossDb: 0.3`, the medium `gpon-sc-hybrid` (the
cord, not one polish), and a `W_HYBRID_CORD` warning. The 0.3 dB is the cord's
published insertion loss and is added to the PON budget.

Two things that deliberately do **not** change:

- An **uncorded** `sc-apc` ↔ `sc-upc` link is still `E_POLISH_MISMATCH`. The
  refusal now also names the hybrid part that would make it buildable.
- A cord whose ends are not the two cages in front of you is refused with
  `E_PATCH_CORD_ENDS`, and an unknown part number with `E_PATCH_CORD_UNKNOWN`.
  The cord is not a permission flag; it is a specific assembly with two specific
  endfaces, and putting one on two UPC ports is the wrong part.

Absent `patchCord` means ordinary cable, which is what every saved topology
written before this existed records.

### 4.3 LC into SC

Different shape (`shape: 'lc'` versus `shape: 'sc'`), so `polishMismatch` is
false and the verdict is `E_CONNECTOR_MISMATCH`: "Cannot mate SC/APC to LC/UPC
(incompatible connectors)". There is no adapter in the model, because there is
no adapter in the field that does not cost you a patch panel and a second lead.
Model the patch panel as a device if you need one.

Note that `FERRULE` also contains `lc` and `mpo` keys. Those exist because the
`MEDIA` catalogue uses them as `connector` values; they are not cages. `mpo` is
the 40G/100G/200G/400G ribbon connector and currently has no cage of its own —
those optics ride in QSFP cages. That is a known gap, not an oversight in this
document.

### 4.4 QSFP-DD taking QSFP28 and QSFP+ modules

`CAGE_MATE.qsfpdd` includes `qsfp28` and `qsfp+`, and `CAGE_MEDIA.qsfpdd`
includes the 100G and 40G optics. That is by design: a QSFP-DD cage is
backward-compatible with older modules, and refusing the pair would make a 400G
port unable to accept the 100G optic most labs actually own.

The consequence is that **the link runs at the module's rate, not the cage's
maximum**. A 200G `qsfpdd` port against a 100G `qsfp28` port negotiates the
highest common rate, picks `100gbase-sr4`, and reports `speedMbps: 100000`. It
does **not** raise `W_SPEED_DOWNGRADE`, because the ceiling is the installed
module: the chosen medium's own line rate is the rate the link negotiated, so
the rate is a part somebody fitted rather than a port that cannot keep up.
`W_SPEED_DOWNGRADE` fires when the rate is below the maximum of *either* port
(§5), but a module-capped link is exempt — a 1G optic in a 10G cage is a
decision, not a fault. Do not read "no warning" as "ran at full speed" —
read `speedMbps`.

The other direction is not automatic: `qsfpdd` does **not** mate with `sfp28`,
and `qsfp28` does **not** mate with `sfp+`. A 100G uplink cabled to a 25G uplink
is refused with `E_CONNECTOR_MISMATCH`, not silently downshifted. Backward
compatibility runs QSFP-DD → QSFP28 → QSFP+, never across the SFP shell.

### 4.5 CFP2 is not a large QSFP

`CAGE_MATE.cfp2` contains exactly one entry: `cfp2`. That is the whole table row, and it is the
only place in the catalogue where two cages carry the same rate and still must refuse each other.

- A **200G CFP2** line module and a **200G QSFP56** module are both 200G. The CFP2 module is
  roughly four times the footprint and latches differently, so it will not seat in a QSFP-DD, a
  QSFP56 or a QSFP28 cage. The reverse is equally true.
- This matters because CFP2 is what optical transport equipment uses for its **line side**
  (`OptiXtrans E6616`, `E6608`) while the same box's **client side** is QSFP28. One chassis, two
  cage families, same rack, same speeds in the middle.
- The validator refuses the pair as `E_CONNECTOR_MISMATCH` and names both cages, rather than
  accepting and running at a rate the hardware cannot build:

```
E_CONNECTOR_MISMATCH: Cannot mate CFP2 to QSFP56 (incompatible connectors).
```

Only `cfp2` is declared. CFP, CFP4 and CFP8 are real standards and are each one line of table,
but no device in this catalogue uses them yet, and the cable matrix reports a declared cage that
no spec references as unused. Speculative vocabulary makes that signal useless.

### 4.5 Combo RJ45/SFP cages

A combo port is one physical position that accepts **either** an RJ45 plug or an
SFP module, never both. Hardware sells it that way; `CAGES.combo` models it as
one cage that mates with both worlds, and the device spec models it as two
interfaces that name each other:

```json
{ "name": "Gi0/0/3",     "type": "ethernet", "speed": "1G",
  "comboWith": "Gi0/0/3-sfp", "comboRole": "rj45" },
{ "name": "Gi0/0/3-sfp", "type": "ethernet", "speed": "1G", "connector": "sfp",
  "speedCaps": [1000], "comboWith": "Gi0/0/3", "comboRole": "sfp" }
```

Either half accepts a cable on its own, in its own medium. Once one is cabled the
other is refused with **`E_COMBO_OCCUPIED`**, naming the sibling port. That check
is *not* in `validation.js` — it is in `Topology.validateLink` (`engine/topology.js`),
so that the dry-run endpoint and a real connection attempt behave identically.
`E_COMBO_OCCUPIED` therefore never appears from a bare
`validation.validateConnection()` call, and a contributor adding cable rules
should remember that one code lives outside the rules engine.

Two traps: exclusion only works when **both** halves carry `comboWith`, and a
device with combo ports has *more interfaces than physical ports* — that is
correct, not a miscount.

This is a storage convention, not a vendor name. The second half's key is printed
verbatim by the console, so a Cisco `C1000-8P-2G-L` answers `show ip interface brief`
and `show running-config` with `Gi1/0/9-sfp` - an interface no IOS box has, since the
vendor's own model is *one interface with dual front ends* and one `media-type` knob.
The console also lets the two halves hold different VLANs, and with a cable in the SFP
half it reports `show interfaces GigabitEthernet1/0/9` as down while `Gi1/0/9-sfp` is up.
[research/combo-port-cli-name.md](../research/combo-port-cli-name.md) records the vendor
sentence, the measured defect on the 50 specs that declare a combo, and the three ways
to close it. A live `C1000-8P-E-2G-L` has since settled how many rows that costs: **ten**
rows in `show ip interface brief` and **ten** `interface` stanzas for its ten positions,
with no `-sfp` name at all, so every table here that walks the interface map prints two
rows too many on that chassis until it yields positions rather than keys.

### 4.6 An antenna port is not cablable

`CAGE_MATE.antenna` is `['antenna']`, and `canMate` short-circuits first: if
exactly one side is `antenna`, the answer is `E_WIRELESS_TO_WIRED`. An AP's
`radio0` cannot be cabled to a switch port, a router port or a PON port.

Antenna-to-antenna is legal — that is how a point-to-point radio link is drawn —
but the two radios must also agree on a band, because `derivePortHardware` gives
an antenna port the *set* of bands its generation reaches: `CAGE_MEDIA.antenna`
(`engine/media.js:709`) asks `generationBands()` (`:938-943`), and the generations
are the four rows at `:921-926`:

| the port's rate | the bands it carries |
|---|---|
| up to 600 Mbps (802.11n) | `wireless-2.4` |
| up to 1000 Mbps (802.11ac) | `wireless-2.4`, `wireless-5` |
| up to 2500 Mbps (802.11ax) | `wireless-2.4`, `wireless-5`, `wireless-6` |
| faster than that (802.11be) | `wireless-2.4`, `wireless-5`, `wireless-6`, `wireless-7` |

A port that states `band` or `bands` carries exactly the band it names, and that
wins over the rate (`wirelessBands()`, `engine/media.js:945-956`). 60 GHz is never
a rate: `wireless-60` comes from the device's own text (`60 GHz`, `802.11ad`,
`WiGig`, `:953`) or from a declared band, because a radio fast enough to be
mistaken for one is a 6 GHz Wi-Fi 7 part. This section used to print a three-line
ladder that picked exactly one band from the rate and sent everything at 5 Gbps or
more to `wireless-60`; both halves of that were wrong once a radio carried its
generation's whole band set.

`speedCaps` for a radio is `[maxMbps]`, the one rate it declares. Because a rate
gives a set rather than one band, two radios of different generations usually still
meet: an 802.11n client on `wireless-2.4` associates with an 802.11ac AP on 2.4.
The refusal needs band sets that do not intersect — `bands: ["5"]` against
`bands: ["2.4"]`, or a 60 GHz WiGig bridge against a 2.4/5 GHz AP — and then it is
`E_NO_COMMON_MEDIA: No shared medium between Antenna and Antenna.`, which sounds
odd until you remember both ends are simply "Antenna".

### 4.7 Console and USB

`console` mates only `console`, and `usb` mates only `usb`:

```text
cagesMate('usb', 'console')      -> false
cagesMate('console', 'usb')      -> false
```

`CAGE_MATE.usb` used to list `console` while `CAGE_MATE.console` did not, so the
answer depended on which end you asked about and the pair could be cabled from
one side only. The entry was removed rather than mirrored: a USB-to-serial
adapter is an external part, not a cable between two devices. Nor is there a
shared medium (`console-rs232` versus `usb-console`), so the refusal names the
connector. **Treat a USB console port as connectable only to another USB console
port.** This is the cleanest example in the codebase of why step 3 of the
new-connector checklist (symmetry) exists: a one-sided entry is silent, survives
review, and produces an order-dependent verdict that is miserable to debug.

`validateConnection` reports `E_CONSOLE_TO_DATA` and suppresses the connector
verdict when a console port is paired with a data port, so the message the user
sees is "console cannot be cabled to the data port", not "RJ45 does not mate
Console".

---

## 5. How the engine decides

The full chain, in call order:

```
iface spec  (JSON)
   |
   v  derivePortHardware(spec, devSpec)          engine/media.js
   |     cage  = spec.cage || spec.connector || inferCage(spec, maxMbps)
   |     media = CAGE_MEDIA[cage](maxMbps)       (or spec.media / spec.supportedMedia)
   |     speeds= CAGE_SPEEDS[cage](maxMbps)      (or hw.speedCaps / spec.speedCaps)
   v
port hardware  { cage, media[], speedCaps[], maxSpeedMbps, poeOut, poeIn }
   |
   v  Topology.validateLink(aId, aIface, bId, bIface)    engine/topology.js
   |     1. combo sibling check -> E_COMBO_OCCUPIED
   |     2. delegate to validateConnection
   v
validateConnection({portA, portB, ...})            engine/validation.js
      E_NO_PORT -> E_SELF_LINK -> E_PORT_IN_USE -> E_CONSOLE_TO_DATA
      -> canMate() verdict, the first that applies, in section 4's order:
         E_NO_PORT / E_WIRELESS_TO_WIRED / E_PROTOCOL_MISMATCH / E_POLISH_MISMATCH /
         E_CONNECTOR_MISMATCH / E_BAUD_MISMATCH / E_BIDI_SAME_WAVELENGTH /
         E_BIDI_MISMATCH / E_NO_COMMON_MEDIA / E_NO_COMMON_SPEED
      -> E_MEDIA_NOT_SUPPORTED (only when the caller names a mediaId)
      -> speed = max(common caps), clamped by the chosen medium
      -> E_OPTICAL_BUDGET (PON only) / W_OPTICAL_HEADROOM
      -> E_POE_BUDGET, E_LAG_SPEED_MISMATCH
      -> warnings: W_DISTANCE, W_COPPER_LONGRUN, W_DUPLEX_MISMATCH,
         W_SPEED_DOWNGRADE, W_POE_DRAW
   v
{ ok, errors[], warnings[], media[], mediaId, speedMbps }
```

`cagesMate(a, b)` reads `CAGE_MATE[a]` **only**, so the table has to be
symmetric by hand. Add `b` to `a`'s list and `a` to `b`'s, or the link will be
refused in one direction and accepted in the other.

`commonMedia` is the intersection of the two ports' `media[]`, but only after
`cagesMate` passes — a mating failure produces no media list at all, which is why
`verdict.media` is empty on a refused link. `preferredMedia` then ranks
`fiber > dac > copper > console/wireless`, breaking ties on speed, and
`negotiateSpeed` takes the maximum shared `speedCaps` entry.

### Error and warning codes

Everything the rules engine can emit, and where it comes from:

| Code | Severity | Emitted by | Meaning |
|------|----------|-----------|---------|
| `E_NO_PORT` | error | validation | Port does not exist on its device |
| `E_SELF_LINK` | error | validation | A device cabled to itself |
| `E_PORT_IN_USE` | error | validation | Port already carries a link |
| `E_COMBO_OCCUPIED` | error | **topology.js** | The other half of the combo cage is in use |
| `E_SERIAL_NO_CLOCK` | error | validation | Neither end of a serial link supplies a clock, so the line carries nothing |
| `E_SERIAL_TWO_CLOCKS` | error | validation | Both ends of a serial link supply a clock; a serial cable has one DCE end |
| `E_CONSOLE_TO_DATA` | error | validation | Console port paired with a data port |
| `E_PROTOCOL_MISMATCH` | error | media `canMate` | Ends carry different protocols (console against data, Fibre Channel against Ethernet): the connector may mate, no frame crosses |
| `E_BAUD_MISMATCH` | error | media `canMate` | Two console ports with no shared baud rate: the cable fits and every character arrives as noise |
| `E_BIDI_SAME_WAVELENGTH` | error | media `canMate` | Both ends are the same half of a single-strand (BiDi) pair |
| `E_BIDI_MISMATCH` | error | media `canMate` | One end is a single-strand optic and the other is not its complementary half |
| `E_WIRELESS_TO_WIRED` | error | media `canMate` | Radio against a wired cage |
| `E_POLISH_MISMATCH` | error | media `canMate` | Same ferrule shape, different polish |
| `E_PATCH_CORD_UNKNOWN` | error | validation | Declared patch cord is not in the catalogue |
| `E_PATCH_CORD_ENDS` | error | validation | Declared patch cord ends are not the two cages being joined |
| `E_CONNECTOR_MISMATCH` | error | media `canMate` | Cages cannot physically mate |
| `E_NO_COMMON_MEDIA` | error | media `canMate` | Cages mate but share no medium |
| `E_NO_COMMON_SPEED` | error | media `canMate` | Shared medium, no common rate |
| `E_MEDIA_NOT_SUPPORTED` | error | validation | Caller asked for a medium one port lacks |
| `E_OPTICAL_BUDGET` | error | validation | PON downstream *or* upstream over the class budget |
| `E_POE_BUDGET` | error | validation | PSE ports draw more than the budget |
| `E_LAG_SPEED_MISMATCH` | error | validation | LAG members at different rates |
| `W_OPTICAL_HEADROOM` | warning | validation | PON link within 3 dB of the budget |
| `W_DISTANCE` | warning | validation | Length exceeds the medium's reach |
| `W_COPPER_LONGRUN` | warning | validation | Copper past the 90 m horizontal limit |
| `W_DUPLEX_MISMATCH` | warning | validation | Ends disagree on duplex (set with `duplex half` / `duplex full`) |
| `W_SPEED_DOWNGRADE` | warning | validation | Link below the maximum of a port on it — both ends, or one end facing a slower peer. Module-capped links are exempt |
| `W_POE_DRAW` | warning | validation | Powered device on a port that supplies no PoE |
| `W_HYBRID_CORD` | warning | validation | Hybrid UPC/APC cord joining two polishes; legal, costs its IL |
| `W_SWITCHPORT_MISMATCH` | warning | validation | The cable's ends classify frames differently (native or access VLAN, trunk against access, different allowed lists) |
| `E_LINK_UNCHECKABLE` | error | validation | `validateTopology` could not get a verdict for a cable; the per-cable validator threw |
| `E_NOT_A_TOPOLOGY` | error | validation | `validateTopology` was handed neither a topology nor an issue list |

`RULES` in `validation.js` is the declared catalogue, and `validateTopology`
uses it for severity. Every code above that `validation.js` itself emits is in
`RULES`; `test/validation.test.js` reads the source and fails if one is missing
or if `RULES` lists a code nothing emits. Four codes come from outside that
module's surface and so are outside that scan: `E_COMBO_OCCUPIED` is emitted by
`topology.js`, and `E_BAUD_MISMATCH`, `E_BIDI_SAME_WAVELENGTH` and
`E_BIDI_MISMATCH` are returned by `canMate()` (the last two through
`biDiRefusal()`). None of the four is in `RULES`, so none of them carries a
`RULES` description for the UI to render. Codes from other modules are still
classified when they reach `validateTopology` — anything starting `W_` is a
warning, everything else an error — but if you add a code, add it to `RULES` so the UI
can document it and the counts stay honest.

### At runtime: every cable carries a verdict

`validateTopology(topo)` used to be called only by tests. The server now runs it whenever it builds a state
payload, so `state.verdicts` holds `{ok, errorCount, warningCount, byLink, issues}` — one verdict per cable, filed
under the cable that caused it — and the cable inspector prints the engine's message for the cable you selected.

That closed a specific lie. The inspector used to print, for every cable, unconditionally:

> Cages mate and the media is supported at both ends — this cable passed the physical-layer check when it was
> created. An impossible combination is refused at that moment, not silently accepted.

Nothing computed that sentence. And one path produces a cable nobody checked: `POST /topologies/:id/load` swaps a
whole document in without validation, so a hand-edited or pre-rule file carried an impossible cable through the
whole UI wearing the same confident sentence as a good one.

Loading still takes the document as written — an imported lab has to be fixable in place — but the response now
carries the verdict, and the UI says `Imported, but 1 cable cannot be used` instead of `Topology imported`. A
payload with no verdict at all reads `This cable has not been checked`, never the reassuring sentence.

### On the drawing too

The canvas reads the same verdict, so a refused cable is not drawn as a working one:

| what the engine says | the line |
|---|---|
| error (copper in a fibre cage, an optic the port cannot seat) | dotted red, `link-invalid` |
| warning (a run longer than the medium's reach - it links, it will not carry) | amber, `link-caveat` |
| `state: down` (a cut cable) | dashed red, `link-down` - a cut is a state, not an impossibility |
| nothing wrong | unchanged, `data-link-valid="true"` |

Every cable line carries `data-link-valid` (`true` / `warn` / `false` / `unchecked`) and, when there is an issue,
`data-link-issue` with the code and `data-link-issue-text` with the sentence, plus a `<title>` so the message is
there on hover without a click. `unchecked` means the payload carried no verdict - the drawing claims nothing
rather than implying the cable is fine.

Two rules earned their place here: the verdict is filed **per cable**, so one bad run does not redden the lab; and
a malformed issue entry is filtered out rather than thrown on, because the per-link `try/catch` would have
swallowed the throw and a refused cable would have vanished from the drawing entirely.

### `validateTopology()` takes a topology

```js
const summary = require('./engine/validation').validateTopology(topo);
// { ok, errorCount, warningCount, issues: [{ code, severity, message, linkId, ... }] }
```

Hand it a `Topology` and it runs `validateLink()` for every cable, so a whole-lab
verdict cannot disagree with the per-cable verdict the canvas shows; every issue
carries the `linkId` it came from. It still accepts the flat or nested issue list
it always did — that is how a second source (upstream reachability, port audits)
is folded into one answer:

```js
validation.validateTopology([linkIssues, validation.validateUpstreams(topo)])
```

Two things it will not do silently any more:

* **A shape it does not recognise is an error, not a pass.** `E_NOT_A_TOPOLOGY`
  is returned for an object that is neither a topology nor an issue list.
  Before, anything unrecognised came back `{ ok: true }`, because the collector
  looked for a `.code` field, found none on a `Topology`, and skipped it — a
  whole-lab check that reported "clean" without reading a single cable.
* **A cable that cannot be checked is reported, not dropped.** `E_LINK_UNCHECKABLE`
  names the link when the verdict throws — a lab file whose link points at a
  device that is not there, for instance.

### Re-checking a cable that already exists

The port-in-use rule needs to know which pair it is looking at, and each entry
names the **peer** of that side — a convention that is easy to get backwards, and
backwards fails as `E_PORT_IN_USE` on a cable that plainly exists. So name the
cable instead:

```js
topo.validateLink('d1', 'ether1', 'd2', 'eth0', { mediaId: '1000base-t', revalidate: 'l3' });
topo.revalidateFor('l3');   // { a: {...}, b: {...} } — the pair, in the right order
```

An id that is not a link resolves to `null` and grants nothing: a stale or
invented id cannot wave a second cable into an occupied socket.

One behaviour to expect while debugging: **warnings are computed even when a
link is refused.** An SC/APC to SC/UPC pair returns `E_POLISH_MISMATCH` *and*
`W_SPEED_DOWNGRADE`, because the speed intersection is calculated regardless of
the connector verdict. The error is the one that blocks; ignore the warning on a
refused link.

---

## 6. Worked examples

Both transcripts are real output from
`new Topology().validateLink(aId, aIface, bId, bIface)` with the catalogue in
`devices/`. The `devices` are built from the JSON shown, so you can reproduce
either one.

### 6.1 Refused: copper into an SFP+ uplink

`devices/generic/generic-pc.json` declares `{ "name": "eth0", "type": "ethernet",
"speed": "1G" }` — no connector, so it infers `rj45`. The Catalyst 9300 uplink
declares its cage:

```json
{ "name": "Gi1/1/1", "type": "ethernet", "speed": "10G",
  "connector": "sfp+", "speedCaps": [10000] }
```

```text
> validateLink(pc, 'eth0', c9300, 'Gi1/1/1')

{
  "ok": false,
  "errors": [
    {
      "code": "E_CONNECTOR_MISMATCH",
      "message": "PC/eth0 <-> Catalyst 9300-48P/Gi1/1/1: Cannot mate RJ45 to SFP+ (incompatible connectors)."
    }
  ],
  "warnings": [],
  "media": [],
  "mediaId": null,
  "speedMbps": null
}
```

The refusal is correct and the fix is a hardware decision, not a config one.
Either put a 1000BASE-T SFP in the uplink (`"media": ["1000base-t-sfp"]` on the
spec, or just let the medium be chosen — it is already in the `sfp+` media list),
or cable `eth0` to one of `Gi1/0/1`…`Gi1/0/48`, which are `rj45`.

### 6.2 Refused: SC/APC into an SC/UPC socket

The OLT is real hardware from the catalogue; the ONT is the minimum spec that
demonstrates the rule:

```json
{ "vendor": "lab", "model": "ONT-UPC", "label": "Lab ONT (SC/UPC)",
  "category": "ont", "capabilities": ["host"],
  "interfaces": [
    { "name": "pon", "type": "pon", "speed": "2.5G", "connector": "sc-upc" }
  ] }
```

The OLT's `pon1` is `sc-apc` (declared in `devices/adtran/sdx-6320.json`).

```text
> validateLink(olt, 'pon1', onu, 'pon')

ok=false  speedMbps=2488
[E_POLISH_MISMATCH] SDX 6320 10G Combo PON OLT/pon1 <-> Lab ONT (SC/UPC)/pon:
  SC/APC and SC/UPC take the same SC ferrule but not the same polish
  (APC angled 8 deg vs UPC flat). They are not intermateable - forcing it costs
  about 3 dB and can chip the endface.
[W_SPEED_DOWNGRADE] Link ... runs at 2.488G, below the 10G of pon1 and the
  2.5G of pon.
```

Note the second line: the GPON rate *was* negotiated (2488 Mbps) even though the
link is impossible. The error blocks; the warning is noise in this context.

The fix is a green-vs-blue patch lead: declare the ONT `"connector": "sc-apc"`,
or swap the OLT's PON module for an SC/UPC one and declare `sc-upc` on both ends.
Declaring *one* end differently to silence the error is the bug this check
exists to catch.

### 6.3 Accepted: a 100G module in a 200G QSFP-DD cage

Neither spec names its cage; both are inferred from the rate.

```json
/* devices/adtran/sdx-6330.json */
{ "name": "qsfpdd1/1", "type": "ethernet", "speed": "200G" }
```

```json
/* devices/arista/7050cx3-32s.json — 32x 100G QSFP28 */
{ "name": "Ethernet1", "type": "ethernet", "speed": "100G" }
```

```text
> validateLink(sdx6330, 'qsfpdd1/1', a7050cx3, 'Ethernet1')

ok=true  mediaId=100gbase-sr4  speedMbps=100000
```

What happened, step by step:

1. `inferCage` saw 200G on the left → `qsfpdd`; 100G on the right → `qsfp28`.
2. `CAGE_MATE.qsfpdd` contains `qsfp28`, so they mate.
3. Shared media: the 100G and 40G optics, both in each cage's list.
4. `preferredMedia` ranked fibre over DAC and picked the fastest — `100gbase-sr4`.
5. `negotiateSpeed` took the highest shared caps entry, `100000`.

To force the 40G path instead, pass `mediaId`:

```js
validateConnection({ portA, portB, mediaId: '40gbase-lr4' })  // 40000 Mbps
```

and to prove the model is not merely permissive, change `Ethernet1` to an
`sfp28` port: the same call then returns
`E_CONNECTOR_MISMATCH: Cannot mate QSFP-DD to SFP28 (incompatible connectors).`

---

## 7. Debugging a refused cable

In order:

1. **Read the code, not the label.** `E_CONNECTOR_MISMATCH` names both cages in
   the message. If it says "RJ45" about a port you believe is fibre, the spec
   does not say what you think it says.
2. **Print the derived hardware**, not the JSON:
   `new Topology().addDevice(spec)` then read `iface.hardware` — `cage`,
   `media`, `speedCaps`, `maxSpeedMbps`. The JSON is an input; this is what the
   rules actually used.
3. **Check for an unknown cage.** A connector that is not in `CAGES` does not
   throw: the port keeps the raw string, reports `family: 'unknown'` with an
   empty `media` and `speedCaps`, and refuses everything — including a port of
   its own kind, with the slightly comic `Cannot mate sfp++ to sfp++`. If a port
   shows no media and no rates at all, the cage name is wrong or unmodelled.
4. **Check `speedCaps` overrides.** A spec that declares
   `"speedCaps": [10000]` on an SFP+ port removes 1000 from the negotiation, and
   a 1G optic in it then fails with `E_NO_COMMON_SPEED` even though the cage
   supports both rates. `CAGE_SPEEDS` is only a default.
5. **Check the medium, not just the cages.** `E_NO_COMMON_MEDIA` after a
   successful mate almost always means one port carries `1000base-t` (RJ45
   copper) while the other carries `1000base-t-sfp`. They are different ids on
   purpose.
6. **Check for a combo sibling.** `E_COMBO_OCCUPIED` means the other half of the
   position is patched.
7. **Remember the missing speed.** No `speed` field means 1G, and that silently
   grades an optical port down to `sfp`.
8. **Trust warnings about distance, not about speed, on a refused link.**

---

## 8. Adding a new connector family

A connector family is data, not logic. The checklist below is the whole job;
each item is a constant in `engine/media.js` unless stated otherwise. Use
`combo`, `sc-apc` and `qsfpdd` as reference implementations of a hybrid cage, a
polish-sensitive cage and a backward-compatible cage.

### 8.1 Checklist

1. **`MEDIA` — add the media the new cage can carry.** One entry per
   cable/optic/band, with `name`, `family` (`copper` | `fiber` | `dac` |
   `console` | `wireless`, plus `coax` | `dsl` | `powerline`), `connector`,
   `speedMbps`, `maxRangeM`, and `fiber`/`wavelengthNm` or `upstreamMbps` where
   relevant. A cage with no media in `MEDIA` can never carry a link.
2. **`CAGES` — add the cage** with `name`, `family` and `label`. The `label` is
   what the UI tooltip shows, so write it for a human: `'SC/APC (green, angled
   8 deg)'`. If the datasheet calls the connector by a bare token that is not a
   cage (as `lc` is), add a `CAGE_ALIAS` entry pointing it at the real cage — an
   unaliased token becomes an unknown cage and refuses every cable.
3. **`CAGE_MATE` — add the cage to *both* sides of every pair.** Symmetry is
   manual. A cage that mates with itself needs its own name in its own list. The
   `usb`/`console` pair is the codebase's own example of getting this wrong:
   `usb` lists `console`, `console` does not list `usb`, and the verdict now
   depends on argument order.
4. **`CAGE_MEDIA` — add a function `(maxMbps) => [mediaId]`.** Filter by
   `maxMbps` when the cage has a rate ceiling (see `rj45`, `coax`); return a
   fixed list when it does not (see `sfp`, `powerline`). Never put a bare
   copper id (`1000base-t`) in an optical cage.
5. **`CAGE_SPEEDS` — add a function `(maxMbps) => [Mbps]`.** Fixed list for a
   fixed-rate cage, filtered list for a rate-agile one. These are the values
   `negotiateSpeed` intersects, so a missing entry means the link cannot form
   even if both cages "obviously" support the rate.
6. **`FERRULE` — only for optical cages.** Add `{ shape, polish, colour,
   angleDeg }` so a polish mistake produces `E_POLISH_MISMATCH` with a reason
   instead of a generic refusal. Shapes must be spelled identically for two
   cages to be considered the same shape (`'sc'`, `'lc'`); polish is `'upc'` or
   `'apc'`; APC is `angleDeg: 8` and green, UPC is `0` and blue.
7. **`inferCage` — add a name rule, in the right place.** Name rules go before
   the generic optical test, and **any fibre connector rule must go before the
   PON fallback** (`/gpon|xgs-?pon|pon/` → `sc-apc`), or every port you name
   will be captured by it. If the family is selected by `type` (`coax`, `dsl`,
   `powerline`, `wireless`), add it to the `type` block at the top instead.
8. **UI labels — update the copies.** `web/canvas.js: cageLabel()` and
   `web/faceplate.js: CAGE_INFO` both keep their own cage → label/family maps
   (the canvas cannot import the app module). Both fall back gracefully
   (`|| cage`, `CAGE_INFO.unknown`), so a missing entry is a cosmetic bug, not a
   crash — but it will show a raw id in the tooltip.
9. **Tests — run the ones that exist, then add one.** See 8.3.
10. **Docs — this file, and `docs/PHYSICAL_LAYER.md` if the medium catalogue
    changed.** Add a row to section 2, and a "will not mate" case if the new
    family has an obvious trap.

### 8.2 A worked sketch

To add a hypothetical `cs` connector (a duplex LC-sized push-pull used on some
100G/400G optics), the diff would touch exactly five constants and one regex:

```js
// 1. MEDIA: nothing new if the optics already exist — reuse 100gbase-*.
// 2. CAGES
cs: { name: 'CS', family: 'optical', label: 'CS duplex (flat polish)' },
// 3. CAGE_MATE  (both directions!)
cs: ['cs', 'qsfp28', 'qsfpdd'],
// 4. CAGE_MEDIA
cs: function (maxMbps) { return ['100gbase-sr4', '100gbase-lr4', '400gbase-dr4', '400gbase-fr4']; },
// 5. CAGE_SPEEDS
cs: function (maxMbps) { return [100000, 400000].filter(function (v) { return v <= maxMbps; }); },
// 6. FERRULE (flat polish, so a CS/APC variant would be a separate cage)
cs: { shape: 'cs', polish: 'upc', colour: 'blue', angleDeg: 0 },
```

and in `CAGE_MATE`, `qsfp28` and `qsfpdd` must each gain `'cs'` as well, or the
pair is refused from the QSFP side. Then add the name rule to `inferCage`
*above* the PON fallback.

### 8.3 Which test to run

| Test | What it protects |
|------|------------------|
| `node test/hardware-invariants.test.js` | Runs the whole catalogue: every spec's claimed optics must be deliverable by its ports, no unknown cages, no impossible media |
| `node test/combo.test.js` | Combo cage mates both worlds and `E_COMBO_OCCUPIED` blocks the second cable |
| `node test/fiber-connectors.test.js` | SC/APC vs SC/UPC refusal, ferrule geometry, PON ports are not copper |
| `node test/pon-connectors.test.js` | LC/SC connectors on real OLT/ONT specs; unresolved cages are never painted copper |
| `node test/qsfpdd.test.js` | QSFP-DD cage, 200G/400G optics, downshift to a QSFP28 module |
| `node test/optics-catalogue.test.js` | Every optical medium is reachable from at least one cage, and every fibre medium an Ethernet optical cage offers resolves to a real part |
| `node test/validation.test.js` | Error codes and severities, rule ordering |
| `npm test` | Everything, in the order CI runs it |

Add a case to the closest of those rather than a new file: a new connector
family belongs in `fiber-connectors.test.js` (or a sibling) with at least
"mates with itself", "refused against the nearest wrong cage", and "carries the
medium its datasheet claims". `npm run syntax` catches the rest.

---

## 9. Model limits worth knowing

Stated so nobody debugs a limitation as a bug:

- **MPO has no cage.** The 40G/100G/200G/400G ribbon optics ride in QSFP cages,
  and `FERRULE.mpo` exists for the media catalogue. There is no separate MPO
  patch-panel cage or breakout modelling.
- **No adapters, no gender changers, no media converters.** Every link is
  cage-to-cage. Model an adapter as a device if a lab needs one.
- **DAC length is a medium property, not a cage property.** `dac-1g` to
  `dac-100g` carry their own `maxRangeM`; the cage does not constrain it.
- **`console` is 0.1152 Mbps**, i.e. 115200 baud expressed in the same unit as
  everything else. Do not "fix" it to 0.
- **Polish is enforced by the cage pair, not by the medium.** `lc-upc` and
  `lc-apc` share medium ids; only `CAGE_MATE` and `FERRULE` keep them apart.
- **An unrecognised connector is reported as unknown, not guessed.** No media, no
  rates, no mates, `family: 'unknown'` — a refusal you can act on instead of a
  copper port that refuses every lead. Add the cage to `CAGES` if it is real.
- **`W_SPEED_DOWNGRADE` has two shapes, and one exemption.** It fires when the
  negotiated rate is below *both* ports' maximum (two 10G cages with a 1G module
  between them), and when it is below *one* of them (a 10G RJ45 port meeting a 1G
  RJ45 port, which negotiates 1000 — the common case, and until #1523 it said
  nothing at all). It does **not** fire when the negotiated rate is the chosen
  medium's own rate and that medium is a pluggable: a 1G optic or 1G copper
  module in a 10G cage is a part somebody chose, so a 400G port on a 100G module
  stays quiet. Either way, read `speedMbps` and `mediaId` rather than inferring
  rate from the absence of warnings.
- **Verdicts can depend on argument order.** Where `CAGE_MATE` is one-sided (the
  `usb`/`console` pair), swapping `portA` and `portB` changes the code from
  `E_CONNECTOR_MISMATCH` to `E_NO_COMMON_MEDIA`. Pass the ports in the order the
  user drew the cable, and never write a test that assumes the two are
  interchangeable.

---

See also: [docs/PHYSICAL_LAYER.md](PHYSICAL_LAYER.md) for the medium catalogue and
the L2 rules built on top, and [docs/DEVICE_REGISTRY.md](DEVICE_REGISTRY.md) for
how a device spec declares its connectors.

## What each cable looks like on the canvas

A cable's colour is its medium family, not decoration. The canvas carries the family in a
class (`link-dac`, `link-fiber`, ...) and in `data-medium` on the line element, so the
drawing can be read without clicking anything, and a screenshot means something.

| Family | Drawn as | What it is |
| --- | --- | --- |
| `copper` | warm brown, 2.5 px | twisted-pair Ethernet (10/100/1000/2.5G/5G/10GBASE-T) |
| `fiber` | cyan, 2 px | optical Ethernet (SFP/SFP+/QSFP optics) |
| `dac` | amber, 3.5 px | direct-attach twinax: copper, but a stiff assembly, not a run |
| `aoc` | teal, 3 px | active optical cable: fibre with transceivers moulded on |
| `pon` | mauve, dashed 10 3 | a shared optical drop from a splitter |
| `coax` | slate grey, 3 px | coaxial copper: MoCA between adaptors, DOCSIS to a cable modem |
| `dsl` | green, dashed 6 4 | one twisted pair carrying VDSL2/ADSL2+ |
| `powerline` | warm yellow, 2.5 px, dashed 2 4 | the mains wiring: HomePlug/G.hn adaptors, not a data cable |
| `wireless` | blue, dashed 5 5 | an association, not a cable |

Cables are drawn above the chassis: a run that passes behind a device stays continuous from
socket to socket instead of being erased for that span. If you add a medium to
`engine/media.js`, give it a rule in `MEDIUM_RULES` (`web/canvas.js`) and a stroke in
`web/style.css`, or it will draw in the neutral default and `test/canvas-cables.test.js`
will tell you so.

## Console and serial cables

A console port is not a data port: it has a **baud rate**, not a line rate, and the baud rate is
the thing that actually goes wrong. PacketForge models each standard rate as its own medium, so a
mismatched pair refuses with a reason an operator can act on:

| Medium | Rate |
|---|---|
| `console-rs232-9600` | 9,600 baud (0.0096 Mbps) |
| `console-rs232-19200` | 19,200 baud |
| `console-rs232-38400` | 38,400 baud |
| `console-rs232-57600` | 57,600 baud |
| `console-rs232` | 115,200 baud (the default everyone sets) |
| `usb-console` | USB CDC-ACM console |

```js
canMate(baud9600, baud115200)
// { ok: false, code: 'E_BAUD_MISMATCH',
//   message: 'Console runs at 9600 baud and Console runs at 115200 baud. No shared baud rate
//             means the link comes up and every character arrives as noise - the classic
//             console failure. Set both ends to the same speed.' }
```

A multi-baud console (the ladder in `speedCaps` or `baud: [9600, 115200]`) negotiates **down** to
the highest rate both ends share, so a 9600-only terminal links to a 115200 switch at 9600 rather
than pretending to run at 115200.

A console port cabled to a data port refuses with `E_PROTOCOL_MISMATCH` at `canMate`; through
`validateConnection` the same pair is `E_CONSOLE_TO_DATA`, which is the sentence the console
actually prints. The connectors may be different shapes, but the more useful explanation is that
a console carries an operator typing rather than frames from a network stack.

Specs state the rate the way a datasheet does, in baud:

```json
{ "name": "console", "type": "console", "connector": "console", "baud": 115200 }
```

A spec that names nothing but its type gets the cage's own top rate (115,200 baud), not a
gigabit — a default line rate of 1000 Mbps used to make every console port in the catalogue claim
a rate its medium could never carry.

## Coax: DOCSIS and MoCA

DOCSIS is asymmetric and the two directions are different sized pipes on the same F-connector, so
each direction is its own medium:

| Medium | Direction | Rate |
|---|---|---|
| `docsis-30` | downstream | 1 Gbps |
| `docsis-30-us` | upstream | 200 Mbps |
| `docsis-31` | downstream | 10 Gbps |
| `docsis-31-us` | upstream | 1 Gbps |
| `moca-11` | symmetric | 175 Mbps |
| `moca-25` | symmetric | 2.5 Gbps |

A CMTS return-path port asks for its own rate (200 Mbps on a 3.0 chassis, 1 Gbps on a 3.1 one), so
without an upstream entry it shares no rate with any medium and gets an *empty* media list — a port
that exists, draws on the faceplate and cannot be cabled to anything. That is what the five CCAP
chassis in `devices/` were doing.

An **MCX** connector (CMTS RF modules, small-cell gear) resolves to the coax cage: the shapes
differ, and every real install reaches the plant through an MCX-to-F jumper, which is the adapter
the model assumes rather than making two dozen ports uncablable.

## XFP is not SFP+

XFP came before SFP+ and is a different size: 10 Gbit/s only, and an **SFP+ module does not seat in
an XFP cage**. That distinction survives in access equipment, which is where it bites - OLT uplink
cards are still built with XFP:

| Card | Uplinks |
|---|---|
| FiberHome HU2A | 2 x 10GE **XFP** + 2 x GE SFP/electrical combo |
| FiberHome HU1A / HU1B | 4GE + 1 x 10GE |
| Huawei H801X2CA | 2 x 10GE **XFP** |
| Huawei H801X2CS / H802X2CS | 2 x 10GE **SFP+** (SyncE on X2CS) |

Modelling HU2A's 10G ports as SFP+ would let a lab cable a module that physically will not seat, so
the engine refuses it:

```
canMate(xfpPort, sfpPlusPort)
// { ok: false, code: 'E_CONNECTOR_MISMATCH', ... }
```

The two same-numbered Huawei cards are the clearest illustration of why the cage is a hardware fact
rather than a label: **X2CA and X2CS are both "2x 10GE"**, and only the last letter tells you whether
the optic is XFP or SFP+.

## Every catalogued model is drawn, and a test says so

The faceplate is the view that has to be readable where the canvas is not: on a 48-port switch the drawing is 48
indistinguishable dots whose labels appear only on selection, so the front panel is the tool an operator reaches for
when the question is "which socket is this". The catalogue at this tree is **2,545 models built from 1,116 distinct
port shapes**, every one of which can be dragged onto a board.

`test/faceplate.test.js` checks two devices in detail. `test/faceplate-catalogue.test.js` checks the other axis —
breadth — and takes about a second for the whole catalogue:

```
(2545 models, 40564 sockets, 1116 distinct port shapes)
```

Per model it requires: it renders without throwing, twice-gives-the-same-panel; every port the engine knows about
appears exactly once; the socket count equals the port count; no socket is drawn without a legible label; and no
`undefined`, `NaN` or `[object Object]` reaches the markup. Across the catalogue it requires that every distinct port
shape is covered by at least one rendered model, so a family the sweep silently skipped is a failure rather than a
gap.

The input is the catalogue itself, not a hand-written list. Dropping every seventh socket from
`web/faceplate.js` — the shape of an off-by-one in a paging loop — fails three assertions and names the devices and
the lost ports (`arista/7280SR3-48YC8 48 sockets vs 56 ports`, `advantech/ICR-3231 4 sockets vs 5 ports`, …).

## 11. The cable key must explain every cable the canvas can draw

The canvas paints a cable in the colour of its family, and the palette shows a key so a reader can look the colour up
(`MEDIUM_RULES` in `web/canvas.js`, `CABLE_FAMILIES` in `web/app.js`, `--c-*` in `web/style.css`). Three families sat
outside that arrangement, and one was quietly wearing another's colour (#1489):

| medium | family | drawn as | now |
|---|---|---|---|
| `serial-v35` | serial | **fiber** — the fibre catch-all matched the two letters `er` inside "s*er*ial" | `serial`, its own colour and key row |
| `100base-tx` | copper | **fiber** — the copper rule spelled out `base-t$`, and this rate ends in `tx` | `copper` |
| `ghn`, `ghn-25` | powerline | nothing — the rule wanted `g.hn` with a dot | `powerline` |
| `lte`, `lte-a`, `5g-sub6`, `5g-mmwave` | wireless | nothing — none starts with "wireless" | `wireless` |
| `usb-console` | console | nothing | `console` |
| `10gfc-*`, `2gfc-*` … | fibre-channel | nothing | `fiber` |

A cable drawn in a colour the key does not explain is worse than no key: the reader is given a legend and then shown
something it cannot answer for. So the classifier is now verified from the catalogue outwards —
`test/cable-legend-covers-every-medium.test.js` walks all 90 media, in both directions:

* every medium lands on the family it declares (with two documented exceptions where a cable is drawn as the plant it
  is part of: a GPON/XGS-PON drop is `pon`, an AOC is `aoc` rather than `dac`);
* no row in the key describes a family no medium can produce, and every row is labelled;
* every drawn family has both a stroke rule and a swatch rule, the stroke reads its colour from the same
  `--c-*` variable the swatch does, and no two families share a colour.

Two rules of thumb came out of it, both now enforced by that test rather than by care: a classifier regex may not use a
two-letter optic token without anchoring it (`(^|-)er($|-)`, not `er`), and a family is not finished until the canvas,
the key and the stylesheet all know about it.
