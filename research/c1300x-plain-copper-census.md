# Catalyst 1300X - eight SKUs beside the 1300, four of them modellable today

Read 2026-12-10. The catalogue held nineteen Catalyst 1300 specs (`C1300-8T-E-2G` through
`C1300-48FP-4X`) and no 1300X at all, although the family data sheet prints the 1300X SKUs in the
same tables, in the same document, under the same title ("Cisco Catalyst 1300 and 1300X Series
Switches"). This entry adds the four whose panel is copper 1G plus an SFP28 uplink bank and records
why the other four are not modelled.

Sources

- Data sheet, current revision: <https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-1300-series-switches/nb-06-cat1300-ser-data-sheet-cte-en.pdf>
  (C78-3659554-09, printed 11/26). Also read as HTML:
  <https://www.cisco.com/c/en/us/products/collateral/switches/catalyst-1300-series-switches/nb-06-cat1300-ser-data-sheet-cte-en.html>
- Catalyst 1300 CLI guide, *Introduction*, "Managing Ports Via CLI":
  <https://www.cisco.com/c/en/us/td/docs/switches/campus-lan-switches-access/Catalyst-1200-and-1300-Switches/cli/C1300-cli/introduction.html>
  (the paragraph the 1300X guide repeats word for word, per `research/c1300-4x-uplink-naming.md`)
- Catalyst 1300 CLI guide, *Ethernet Configuration Commands*:
  <https://www.cisco.com/c/en/us/td/docs/switches/campus-lan-switches-access/Catalyst-1200-and-1300-Switches/cli/C1300-cli/ethernet-configuration-commands.html>
  (`speed` accepts 100/1000/2500/5000/10000 across the family; the `show interfaces advertise` sample
  carries a `tw1/03` row of type `2.5G-Copper`)
- Catalyst 1300 CLI guide, *Stack Commands*:
  <https://www.cisco.com/c/en/us/td/docs/switches/campus-lan-switches-access/Catalyst-1200-and-1300-Switches/cli/C1300-cli/stack-commands.html>
  ("if network port type is set to gi or tw, uplink port type must be set to te")

## 1. The spread

| | copper | PoE budget | uplinks | Mpps | Gbps | buffer | fan |
|---|---|---|---|---|---|---|---|
| C1300X-24T-4X | 24 x 1G | - | 4 x SFP28 | 95.23 | 128 | 3 MB | 1 |
| C1300X-48T-4X | 48 x 1G | - | 4 x SFP28 | 130.95 | 176 | 3 MB | 1 |
| C1300X-24P-4X | 24 x 1G PoE+ | 385 W | 4 x SFP28 | 95.23 | 128 | 3 MB | 1 |
| C1300X-48P-4X | 48 x 1G PoE+ | 740 W | 4 x SFP28 | 130.95 | 176 | 3 MB | 1 |
| C1300X-24MU-4X | 24 x 2.5G mGig PoE++ | 740 W | 4 x SFP28 | 148.80 | 200 | 3 MB | 1 |
| C1300X-10NU-2X | 10 x 5G mGig PoE++ | 385 W | 2 x SFP28 | 104.16 | 140 | 3 MB | 1 |
| C1300X-24NGU-4X | 16 x 1G + 8 x 5G mGig | 740 W | 4 x SFP28 | 142.85 | 192 | 3 MB | 1 |
| C1300X-48NGU-4X | 40 x 1G + 8 x 5G mGig | 740 W | 4 x SFP28 | 178.57 | 240 | 8 MB | 2 |

Every port count, budget and rate above is a cell in the data sheet's model comparison table, its
switching-capacity table, or its PoE table; none is read off a model name.

## 2. The uplink bank runs at 10G; 25G is a stacking rate

The comparison table prints the uplink cell as `4 x SFP28 (10G Uplink, 25G available for stacking
only)` for all eight SKUs. The cage is 25G-capable hardware, but the printed configuration is a 10G
uplink, and a 25G link exists only inside a stack. So the specs put `1000` and `10000` in
`speedCaps` and stop there.

That is a deliberate omission and not an oversight: a lab that cabled a 25G uplink would be cabling
something the data sheet says this port cannot do as a data port. Stacking itself stays out of scope -
a stack cable is not an Ethernet medium, and this catalogue describes media.

## 3. The names: `Gi1/0/N` and `Te1/0/N`

The CLI guide's "Managing Ports Via CLI" section numbers the 10-gigabit ports
`TenGigabitEthernetX/0/Y` with Y the *uplink* number 1-4, and the gigabit ports `Gi...X/0/Z` with Z
the downlink number, 1-48. The same rule the C1300 `-4X` models already follow
(`research/c1300-4x-uplink-naming.md`), and the 1300X guide repeats the paragraph verbatim, so the
four new specs use it: `Gi1/0/1`..`Gi1/0/24` or `..48`, then `Te1/0/1`..`Te1/0/4`, then `console`.

## 4. What is not modelled, and the command that says why

The four multigigabit SKUs are **not** in this batch. Their 2.5G and 5G ports are a third interface
type word, and this console does not parse it:

```
Cisco Catalyst 1300X C1300X-24T-4X-SW(config)#interface Tw1/0/1
% Unrecognized command: interface Tw1/0/1
```

The type word is real - the CLI guide's `show interfaces advertise` sample prints a `tw1/03` row of
type `2.5G-Copper`, and the *Stack Commands* page writes "if network port type is set to gi or tw,
uplink port type must be set to te" - so a spec that named those ports `Gi1/0/N` would be inventing a
name the vendor does not print, and one that named them `Tw1/0/N` would ship a port no command in
this console can reach. `engine/iface-name.js`'s `TYPE_SPELLINGS` has no `twoandahalfgigabitethernet`
row; adding one is an engine change, so the decision belongs to the engine stream, not to a catalogue
run.

**This is the unblocking condition, stated exactly:** a `tw` spelling (plus its long form) in
`engine/iface-name.js`, then the four mGig SKUs can be written from the same tables above.

## 5. One figure the data sheet prints twice, differently

The 1300X PoE rows sit under the heading `802.3bt PoE++, 802.3at PoE+`, which says the platform can
do Type 3 (60 W). The ordering bullets for `C1300X-24P-4X` and `C1300X-48P-4X` say `30W PoE+` per
port - and the 24MU/10NU/24NGU/48NGU bullets are the ones that print 60 W. The specs therefore record
`perPortW: 30` with `standard: 802.3at` and note the section heading, rather than promoting the two
plain copper SKUs to 60 W on the strength of a heading.

An older revision of this same document (the one third-party mirrors still host) prints different
budgets for the mGig models - 65 W, 195 W and 370 W - which is why the revision (`11/26`) is recorded
in every `notes`. The four specs here are read from the current one.
