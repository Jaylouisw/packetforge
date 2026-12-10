# Plan: both ageing timers are constants, and the keys that set them are unrecognized

Status: forward plan; **step 1, the research note, landed 2026-12-09**
(`research/aging-time-commands.md` - the grammar of both keys and the two displays, no code). Steps 2-5 are
unimplemented. Measured on `50a87548`, 2026-12-07, one `CX 6000 24G 4SFP` (switch) and one `ISR 4331`
(router) driven through `CliSession`. Closes **no** open issue - the tracker holds zero open issues on
2026-12-07. Steps 2 and 4 add a config key that a box already has, so they **need Jay's approval**;
nothing else here invents surface. Boundary with `docs/plans/stp-show-header.md`: that plan owns the header
block's layout and already landed the `Aging Time` line; this one owns the number in it.

## What exists today

| fact | evidence |
|---|---|
| both timers are module constants, not state | `MAC_AGE_MS = 300000` `engine/device.js:6`, `ARP_AGE_MS = 14400000` `:12` |
| four readers, every one of them the constant | `arpLookup()` `:413`, `ageArps()` `:423`, `macLookup()` `:1004`, `ageMacs()` `:1017` |
| both are exported and pinned by value in tests | `module.exports` `:1966`; `test/arp-ageing.test.js:67`, `test/mac-ageing.test.js:70` |
| one view prints the MAC timer, straight from the import | `show spanning-tree` `Aging Time 300 sec`, `engine/cli.js:8659`, fed by `const { isConsoleLine, MAC_AGE_MS }` `:19`; pinned by `test/show-spanning-tree-header-block.test.js:83` |
| the vendor's own word is already written in a comment | `engine/cli.js:9035` lists `aging-time` among `show mac address-table`'s words (`address`, `aging-time`, `count`, `dynamic`, `interface`, `multicast`, `notification`, `static`, `vlan`) |
| that word is refused by the very next branch | the filter at `:9006` accepts only `dynamic` or `interface`, so the console's comment names a word its own parser rejects; `research/mac-table-dynamic-view.md:120` already records it as still refused |
| the MAC timer's vendor facts are already researched | `research/show-spanning-tree-aging-time.md`: `mac address-table aging-time {0, 10-1000000} [vlan vlan-id]`, **default 300 s**; TAC capture at `:80` shows `show mac address-table aging-time` giving `Global Aging Time: 300` |
| the docs state both timers as fixed defaults | `docs/CLI.md:3718` (the IOS default `arp timeout 14400`), `docs/SIMULATION.md:330` |
| the ARP cache already knows which port taught it the entry | `this.arpPorts` `engine/device.js:246` (`ip -> port name`), written by `learnArp()` `:396` |
| the running-config has a global section and a per-port stanza to hold the lines | globals `engine/cli.js:9257-9260`; stanza `:9434-9435` (`ip address` is where `arp timeout` sits on a box) |

Measured, this box:

```
s1(config)#arp timeout 600
% Unrecognized config command: arp timeout 600
s1(config)#mac address-table aging-time 60
% Unrecognized config command: mac address-table aging-time 60
s1#show mac address-table aging-time
% show mac address-table does not take "aging-time": this console filters by `dynamic` or `interface <port>`
```

## What is missing, ranked

1. **No config key for either timer.** `config` holds `stpPriority`, `dnsServers`, `nat`, `ospf`, `bgp` - and nothing
   about ageing. A lab that wants a 60 s MAC age or a 10-minute ARP timeout cannot say so, and the running-config
   has no line to print, so the setting could not survive a backup even if it existed.
2. **The ARP command is per-interface and the cache is per-box.** `arp timeout seconds` is `config-if` (Cisco IP
   Addressing Services Command Reference: default 14,400 s; the CRS book prints a 30-4294967295 range and the IOS XE
   ARP guide merely *recommends* above 60). So "is this neighbour stale" is a function of the port it was heard on -
   data the model has (`arpPorts` `:246`) and has never consulted for ageing.
3. **`show mac address-table aging-time` is refused although the word is in the command's own list** (`:8995` vs
   `:9006`). A refusal that contradicts the comment three lines above it is the same defect class as an accepted
   command that is inert.
4. **`show spanning-tree` would keep printing 300 after the knob exists.** It reads the constant through the module
   import (`:19`, `:8619`), so the view would disagree with the table it describes.
5. **No `no` form, so no restore path.** Every other knob here has one (`no spanning-tree priority`, `no ip
   name-server`); a timer with only a positive form makes the running-config a one-way door.

## Ordered steps

Each is one PR by one worker.

1. **S - the research note.** **Landed 2026-12-09** (change note at the end): `research/aging-time-commands.md`
   pins `mac address-table aging-time` (`{0 | 10-1000000}`, default 300, `0` = no ageing) and settles
   `arp timeout`: interface mode, default 14,400 s, **no lower bound** - the `30 to 4294967295` range is IOS
   XR's, not IOS's - and `0` = never age, which three IOS books state outright.
2. **S - `mac address-table aging-time`, stored and printed. Needs Jay's approval.** Global config command taking
   `0` or `10-1000000`, plus a `no` form, writing `config.macAgingSec` (default 300, stored only when it differs).
   Refused on a box that is neither `switch` nor `l3-switch`, by the same test `show mac address-table` uses at
   `:9036`, and refused by name for the **two** tails the box has - `vlan <id>` and `routed-mac` (the second is a
   Supervisor Engine 720 object, 12.2(18)SXE, and this model has no RM bit). The grammar is the 2960 image's, not
   the family's union: a 6500/7600 takes `{0 | 5-1000000}` since 12.2(18)SXF5, so a `5` is a legal line there and
   refused here, and the refusal must not be worded as a fact about IOS. One helper `macAgeMs(dev)` beside the
   constant, so `macLookup()` and `ageMacs()` read state and no call site moves.
3. **S - the readers and the one view.** `show spanning-tree` `Aging Time` (`:8619`) reads `macAgeMs()` instead of
   the import, so the header agrees with the table; `show mac address-table aging-time` prints the vendor's
   `Global Aging Time: <n>` (the shape in the TAC capture at `research/show-spanning-tree-aging-time.md:80`) instead
   of the `does not take "aging-time"` refusal. The block is **three lines on a default box** -
   `Global Aging Time: 300`, `Vlan    Aging Time`, `----    ----------` - with per-VLAN rows only under an
   override (a 2013 device paste and a 2026 capture agree on capitalisation and on the 4-dash / 10-dash rule;
   the row padding is not pinned). `test/mac-ageing.test.js:70` and
   `test/show-spanning-tree-header-block.test.js:83` stop asserting the constant's value and assert the *default*
   through the helper, plus one configured case.
4. **M - `arp timeout` in interface mode. Needs Jay's approval.** The command and its `no` form write
   `iface.arpTimeoutSec`; the stanza prints it right after `ip address` (`:9394-9395`); `arpLookup()` and `ageArps()`
   resolve the timeout from the entry's port (`arpPorts`), falling back to the box default when the entry has no
   port - the case `show arp` already prints as `-`. Range and the `0` reading come from step 1, as does the gating
   decision (only an interface holding an address, or any interface), which is recorded there and not invented here.
   The `show interfaces` line, if step 4 adds it, is a **conversion**: `arp timeout 300` prints as
   `ARP Timeout 00:05:00` on an SVI (C9000 capture), zero-padded `hh:mm:ss` of the port's own value, and the same
   line prints on a 2960S switchport that has no address.
5. **S - the property.** One round trip: set both timers, `show running-config`, paste it onto a fresh box, assert
   the same two numbers come back and that a MAC and an ARP entry age at the configured instant and not at 300 /
   14,400. Extend `test/config-roundtrip.test.js` rather than adding a fourth home for it.

## Risks and test strategy

- **Signature ripple.** `arpLookup` and `macLookup` are called from the data plane at `engine/simulator.js:3448`,
  `:3994`, `:4106` with `(key, nowMs)`. Reading the config inside `Device` keeps every call site where it is; a third
  parameter would move three call sites and every fixture.
- **Counts are part of the contract.** `ageArps()` and `ageMacs()` return how many entries they dropped, and a
  report reads that number. The sweep still has to count, whatever value it aged against.
- **Three pins on a constant.** `test/arp-ageing.test.js:67`, `test/mac-ageing.test.js:70` and
  `test/show-spanning-tree-header-block.test.js:83` assert exact seconds. They become default assertions; if any of
  them keeps asserting the constant, step 2 has quietly done nothing.
- **Two timers, one sentence.** `docs/CLI.md:3718` and `docs/SIMULATION.md:330` both describe the ARP age as *the*
  four-hour default. Both move in step 4, in the same PR, or the docs teach the old rule.
- **The `Age` columns still count from the last time heard**, never a lifetime (the rule
  `test/mac-ageing.test.js:147` pins by wrapping `macLookup`). A configured timer changes the threshold, not the
  anchor.
- **Test strategy:** a new `test/aging-time-config.test.js` (both commands, both `no` forms, out-of-range refusals,
  the `vlan` tail, a switch beside a router, the `show` answer), the step-5 round trip, then `npm test` and
  `npm run syntax`.

## Intentionally out of scope

`mac address-table aging-time <n> vlan <id>` (per-VLAN ageing - the research note's own unresolved item, and the
model's tables are per-VLAN already, so it is a second PR once the global one exists), `show mac address-table
notification` and its thresholds, the STP "accelerated aging to forward delay" behaviour on a topology change (an
event this model has no instant for), `clear arp-cache`, `routed-mac` (a tail of the same command, Supervisor
Engine 720 only, and the routed-MAC bit this model does not carry) and `bridge-group aging-time` (the CRB
spelling of the same timer on a different object).

## Change note - step 1 landed, 2026-12-09

`research/aging-time-commands.md`. The note settles the question this plan could not: the `30 to 4294967295`
range is not IOS's, it is **IOS XR's** (CRS, NCS 5000 and 8000 command references, three verbatim copies of
one page). Every IOS/IOS XE book that documents `arp timeout` - the 3850 IOS XE 3SE command reference, the
15M&T and 12.4 ARP configuration guides - states **no range** and gives `0` a meaning instead: "A value of zero
means that entries are never cleared from the cache". So step 4 is written against `0-4294967295`, default
14,400, per interface, with `0` = never, and must **not** import a 30-second floor: `arp timeout 10` is a line
a switch takes, and refusing it would be the worse of the two errors.

The MAC key is unchanged from this plan (`{0 | 10-1000000}`, default 300) with one addition worth carrying into
step 2's refusals: the grammar is a **hole, not a floor** - `0` is legal and disables ageing, `1`-`9` are in no
grammar at all, so a value of `5` is a wrong value and not a small one.

Two displays are pinned for use by steps 3 and 4: `show mac address-table aging-time` prints
`Global Aging Time: 300` (a Catalyst 9000 TAC capture, capitalised; the 17.18 configuration guide lower-cases
it), and `show interfaces` prints the ARP timer as `ARP Timeout 04:00:00` on IOS against
`ARP type: ARPA, PROBE, Entry Timeout: 14400 sec` on IOS XE 3850 - so the line is chosen per platform, not
once for both.

Left unresolved, with what would settle each: the exact refusal for `mac address-table aging-time 5` (no
capture; the 17.18 guide contradicts its own command reference in prose), what `show interfaces` prints for
`arp timeout 0`, and whether a 2960 accepts `arp timeout` on a Layer-2 switchport rather than ignoring it.

## Change note - step 1's second pass, 2026-12-09 (same day)

The research note gained a second-pass section from three sources the first pass did not have: a Catalyst 9000
TAC capture containing the box's **own `?` menu**, the older IOS LAN Switching Command Reference, and a 2013
community paste of the `show mac address-table aging-time` block. What it settles for this plan:

* `mac-address-table aging-time ?` on a C9000 offers `<0-0>` and `<10-1000000>` as **two tokens**, so `5` is a
  non-token (a parser reject) rather than a value below a floor. The second level is `routed-mac`, `vlan`,
  `<cr>`, so step 2 has two named tails to refuse, not one.
* The hole is the **image's**: the 6500/7600 grammar is `{0 | 5-1000000}` from 12.2(18)SXF5, and the
  2600/3600/3700 routers take `10-1000000` with no `0` at all. Step 1's "1-9 are in no grammar" was too wide
  and is corrected in the note.
* The block step 3 prints is three lines when no VLAN has an override, and `arp timeout 300` -> `ARP Timeout
  00:05:00` proves step 4's display is a `hh:mm:ss` conversion, not an echo of seconds.

Unchanged: the refusal text for `5` (now narrowed to a parser reject, shape captured, number-case still
uncaptured), `arp timeout 0`'s display, and whether a 2960 *takes* `arp timeout` on a switchport - the 2960S
capture shows the field printed there, which says the timer exists on an L2 port but not that the command is
accepted on one.
