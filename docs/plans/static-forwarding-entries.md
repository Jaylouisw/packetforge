# Plan: both forwarding tables are written by one hand, and no entry can be pinned or dropped

Status: forward plan, no code. Measured on `2a7ec6b7`, 2026-12-08. Closes no open issue - the queue holds zero
open issues and zero open PRs. Steps 1-3 add one config word family, one EXEC word and the printer lines for
them; step 4 changes the data plane and is **needs Jay's approval**.

`docs/SIMULATION.md:321` lists four things ARP does not have - gratuitous ARP, proxy ARP, static entries, DAI -
in one row. This plan takes the two of them that are table state rather than a protocol (static entries, and the
`clear` an operator reaches for afterwards), because the console already prints the word `STATIC` in a table
whose entries nothing can create: `show mac address-table` prints twenty reserved rows marked `STATIC`/`CPU`
(`RESERVED_MAC_TABLE_ROWS` `engine/cli.js:155-157`, printed at `:9681-9685`) while the filter word for that type
is refused at `:9641-9645`, asserted at `test/show-mac-table-filter-abbreviation.test.js:124-131`. And
`engine/cli.js:2715` already tells the operator that an on-link static route "needs proxy ARP on the far side"
(`docs/CLI.md:4174-4180`) - a promise about a feature that does not exist.

## What exists today

| fact | evidence |
|---|---|
| ARP has one writer: a received request or reply | `learnArp()` `engine/device.js:388-403`; called only from `Simulator._handleArp()` `engine/simulator.js:4344-4383` |
| and one deleter, the timer | `ageArps()` `engine/device.js:418-431` - deletes only when `arpSeenAt` holds a finite instant, so an undated row already survives ageing |
| the MAC table's entry shape | `{port, atMs}` - written by `learnMac()` `:987`, read by `macRows()` `:813`, expired by `ageMacs()` `:1010`, dropped per port and per VLAN by `flushMacsOnPort()` `:1045` / `flushMacsOnVlan()` `:1069` |
| no `arp`, no `mac` in config mode | `CONFIG_WORDS` `engine/cli.js:246-266` - twenty words, neither of them; `mac` exists only as a `show` door (`:235`) |
| no `clear` at all | `EXEC_WORDS` `:204-217` is enable/configure/converge/show/ping/link/links/traceroute/exit/logout/quit/help |
| what the console prints | `show arp` `:9492-9604` (columns `ARP_COLUMNS` `:556-563`, the hyphen in Age at `:9537`); `show mac address-table` `:9611-9715` |
| what a client reads | `server/index.js:393-394` publishes `macRows()` and `arpRows()` - a row one surface prints and the other omits is the disagreement the counters suites exist to catch |
| the completeness gate | `test/config-completeness.test.js:1-32` fails on any `device.config` key nobody taught the printer |
| the hyphen's meaning, in prose | `docs/CLI.md:3881-3905` - "A hyphen in Age (min) means the address is local" |

## What is missing, ranked

1. **A MAC cannot be pinned.** "That address is on this port, permanently" is the first move in most L2
   troubleshooting, and the table that answers it can only be written by traffic.
2. **A neighbour cannot be pinned.** A static ARP entry is how a lab holds a MAC against a box that answers late,
   or against a VIP whose MAC must not follow the master.
3. **Neither table can be emptied.** `clear mac address-table dynamic` and `clear arp-cache` are what an operator
   types after a cable move; today only a new topology wipes them. `docs/plans/counter-reset.md` took the
   interface counters and left these two families out on purpose ("which each need their own ageing semantics").
4. **The console prints a type it cannot make** and refuses the word that would list it (see the opening).
5. **Proxy ARP is promised in two places and absent** - lowest only because it is the one step that changes an
   outcome a lab already relies on.

## Steps

**1. Static MAC entries (S).** `{ word: 'mac', spellings: ['mac'] }` in `CONFIG_WORDS`, one arm in the config
chain beside `access-list` (`:2242`): `mac address-table static <mac> vlan <id> interface <port>`, and
`no mac address-table static <mac> vlan <id>` (the removal form takes the key, not the port). Store
`config.staticMacs`; print it in `show running-config` in a replayable order; print the row in
`show mac address-table` as `STATIC` with a hyphen in Age, its port and the VLAN it names; make `ageMacs()` and
`flushMacsOnPort()` skip a `static: true` entry and leave `flushMacsOnVlan()` deleting it (deleting a VLAN does
remove its static MACs). `show mac address-table static` then filters instead of refusing, and `dynamic` keeps
excluding both the reserved block and these rows. Do not count the reserved CPU rows as `static`: they are not
configuration, and the total at `:9711` must add each row once.

**2. Static ARP entries (S).** `{ word: 'arp', spellings: ['arp'] }` in `CONFIG_WORDS`:
`arp <ip> <mac> arpa` and `no arp <ip>`. `learnArp()` must not overwrite a configured row - and the different
MAC it heard is exactly what `noteArpConflict()` (`engine/device.js:902`) already records, so the row reports a
clash rather than silently changing hands. `ageArps()` skips it, which needs no new rule: an entry with no
`arpSeenAt` row is already never aged. `show arp` prints the hyphen, which becomes that column's third true
meaning - local, undated, configured - so the footer proposed by `docs/plans/clock-in-the-console.md` step 3 must
name all three, and `docs/CLI.md:3881` gains the case rather than a second footer.

**3. `clear` for the two tables (S).** `clear mac address-table dynamic` and `clear arp-cache`, dynamic rows only,
each answering with the count it dropped and leaving configured entries alone. This needs the `clear` word that
`docs/plans/counter-reset.md` step 2 introduces: land that first, or land the word here and let that plan reuse
it - either way one PR adds it and owns the `EXEC_WORDS` entry, the dispatch arm and the `help` line. Bare
`clear mac address-table` stays a refusal naming `dynamic` - the transcript at `:8341` shows a box answering
`% Incomplete command.` to exactly that line.

**4. Proxy ARP (M) - needs Jay's approval.** A router answers an ARP request for a target it can reach by
another interface, with its own MAC (RFC 1027), gated by `ip proxy-arp` / `no ip proxy-arp`. The default is a
platform fact, not a constant: on for IOS and IOS XE enterprise families, off on NX-OS and IOS XR, and off again
on the IE3x00 at 26.2.1 (`research/proxy-arp-default.md`, which also says that applying a default means building
the feature). The receipt at `:2715` and the note in `show ip route` would then describe something true. This is
the step that can turn a failing ping into a passing one, so every example lab and every test that asserts a drop
has to be re-read, not re-baselined.

## Risks

- **The completeness gate is the first red test**, by design: `config.staticMacs` / `config.staticArp` cannot
  exist without a printer line and an entry in `test/config-completeness.test.js`, and the paste-back in
  `test/config-roundtrip.test.js` must reproduce them byte for byte.
- **Abbreviation tables shift.** `a` becomes ambiguous between `access-list` and `arp` (a box agrees) and `m`
  becomes `mac` alone; `test/command-word-abbreviation.test.js` enumerates the rivals and fails until it is told.
- **A static row on a dead port.** The comment on `flushMacsOnPort()` (`:1045-1063`) cites 802.1D 17.19.7, which
  removes entries for a port that leaves the topology - and the Aruba sentence it quotes is about *dynamic*
  entries. A configured entry is re-installed, so it stays and the table prints it with the port's carrier note,
  which is already that column's job (`portCarrierNote()`).
- **Two plans touching one word.** Step 3 and `counter-reset.md` step 2 both want `clear`; whichever lands second
  rebases rather than adding a second resolution path.
- **A third writer for ARP rows.** The DHCP and DNS consoles already print rows for addresses the box was told
  about; a configured neighbour is the third, and the only one traffic must not overwrite.

## Test strategy

`test/static-mac-entry.test.js` (added, printed, pasted back, never aged, not flushed on link down, removed by
`no`, listed by the `static` filter and hidden from `dynamic`, counted once in the total) and
`test/static-arp-entry.test.js` (the same, plus a reply from another MAC that does not replace it and reports the
clash, `clear arp-cache` leaving it, and the hyphen footnote). `test/clear-table-entries.test.js` for step 3.
Extend `test/show-mac-table-filter-abbreviation.test.js:124-131`, where the `st` row changes from "refused" to
"prints the static rows", and `test/config-completeness.test.js`. Step 4 gets `test/proxy-arp.test.js` plus a
sweep of `examples/` for any lab whose verdict moves. Then `node scripts/syntax-check.js` and the full `npm test`
- `engine/cli.js` and `engine/device.js` are shared code.

## Deliberately left out

Gratuitous ARP as a command: `SIMULATION.md:321` lists it beside proxy ARP, and the engine already *learns* from
an ARP request, so the mechanism half exists and sending one is a separate decision. Dynamic ARP inspection and
any port-security family: a new subsystem, and needs Jay's approval. `mac address-table aging-time` and
`arp timeout`: both views are refused (`MAC_TABLE_WORDS` `:1110-1111` carries the words) and the timers belong to
`docs/plans/aging-timers.md`. `clear ip route *` and the other clear families. ARP retries and backoff, which
`ROADMAP.md` files under the simulator's edge-case tests rather than under this story.
