# Plan: a box prints two syslog lines for `shutdown`, this console prints one sentence, and nothing keeps either

Status: forward plan, no code. Measured on `a8bba706`, 2026-12-09, on one `C2960X-24TS-L` (`sw1`, port
`Gi1/0/2`) and one `ISR4321`, driven through `CliSession`. Closes **no** open issue - the queue holds two:
#2136 (two citations in `docs/CLI.md`'s EtherChannel paragraph) and #2119 (branch-deletion hygiene).
Steps 1-2 and 4 add no output at all and change no verdict; step 3 adds one view; step 5 adds one config key and **needs Jay's approval**.
Boundaries: `docs/plans/clock-in-the-console.md` owns the clock and `show clock` (this plan only reads the
instant it exposes); `docs/plans/counter-reset.md` owns the `clear` word, so `clear logging` belongs there;
`docs/plans/acl-binding-path.md` owns the ACE path, so an ACE's `log` keyword is out of scope here.

## What exists today

| fact | evidence |
|---|---|
| the console prints a receipt, not a message | measured: `shutdown` -> `Gi1/0/2 administratively down`, `no shutdown` -> `Gi1/0/2 up` |
| the two lines a box prints are already transcribed in the code | `engine/cli.js:3736-3747`, a three-line capture in the comment above the branch: `%LINK-5-CHANGED`, `%LINEPROTO-5-UPDOWN`, `%LINK-3-UPDOWN` |
| and printed nowhere | `grep -rn "%LINK"` over `engine/` finds only that comment (measured) |
| a typed edit emits **no** event at all | measured after `shutdown` + `no shutdown`: `sim.events` is `[]`; `topo.lastChangeAtMs` is `0` |
| the run's event log exists, and is per-packet | `_emit()` `engine/simulator.js:289-303`; every type is one ping, one probe, one forwarding step, one drop or one nd/ra exchange (`drop` alone has 29 sites) |
| a view over it already exists, for one protocol | `_dhcpFailures()` `engine/cli.js:7634-7649` reads `sim.events` for `type === 'dhcp' && phase === 'failed'` - the precedent for "the reason was sitting in the log" |
| the state-change hook exists and is shared | `Simulator.setLinkState()` `engine/simulator.js:570`, called from the console (`engine/cli.js:7364`) and the API (`server/index.js:991`) |
| the instant a cable moved is already known and printed | `link state` -> `changed at 1200 ms` `engine/cli.js:7342-7346`; `topo.markChange(atMs)` `engine/topology.js:217` |
| the device has five runtime maps, and each says why it is not saved | `engine/device.js:239-253` (`macTable`, `arp`, `arpPorts`, `lldp`, `lldpSeenAt`), and `bootedAtMs` `:266-270` - "it describes one run, not the saved lab, so `serialize()` does not write it" |
| none of them is a log, and `serialize()` would not carry one | measured: no `logs` property on the device; `serialize()` mentions no `log` |
| there is no view: `show logging` is an invalid command | `SHOW_VIEW_WORDS` `engine/cli.js:222-237` (14 doors), the `show ?` list built from it `:1286`, `_help()` `:11030`; measured `% Invalid show command: logging` |
| no config door either | measured: `logging buffered 8192`, `logging console`, `logging host 10.0.0.9` each `% Unrecognized config command` |
| the docs do not mention it once | `grep -c logging docs/CLI.md` -> `0`; `docs/SIMULATION.md:538` records "No logging" as an ACL property, not as a gap with a plan |
| the research note already isolates the missing piece | `research/shutdown-typed-twice.md:28` (the sentence is a *change report*), `:61` (`logging console` is on by default, which is why the lines are visible at all), `:93` (the prompt is not syslog - the message is) |
| the prompt rule this must not disturb is pinned | `test/shutdown-typed-twice.test.js` asserts both receipts and both no-ops |

## What is missing, ranked

1. **Nothing survives the scrollback.** A port closed, a cable pulled, a DHCP exchange that failed - each is a
   sentence inside one command's output. Look away and the lab has no memory, which is the one thing a box's
   buffer is for.
2. **The console knows the right answer and says it only in a comment.** `engine/cli.js:3736-3747` quotes the
   three lines an image prints, and the branch underneath prints none of them. A reader who knows IOS reads the
   silence as a defect, and a reader who does not never learns the pair exists.
3. **No mnemonic and no severity**, so nothing can be filtered, counted or scripted later. The console's prose
   (`Gi1/0/2 administratively down`) is not a record: there is no field to sort by, and no way to ask for warnings
   only.
4. **The one timestamped event class is unreachable.** `link state` prints `changed at 1200 ms`, so the model holds
   the instant - and a device other than the one that typed the command cannot see it.
5. **No `show logging` and no `logging` line**, so `docs/SIMULATION.md:538` is the only place the absence is
   written down, and it is written as a property of ACLs.

## Ordered steps

Each is one PR by one worker. Sizes are S/M.

1. **S - the record, the buffer, and the sixth runtime field.** New `engine/logging.js`, pure and clockless:
   `createLog()` -> `{ records: [], seq: 0, dropped: 0 }`; `appendLog(log, rec)` assigning `seq` from 1 and
   dropping the *oldest* past the cap (`LOG_CAP = 100`) while counting it; `readLog(log)` returning a copy in
   `seq` order. Record shape `{ seq, atMs, sev, mnemonic, iface, text }`, severity taken from the mnemonic's
   middle digit (`LINK-5-CHANGED` -> 5) so a later filter never re-parses text. `Device` gets
   `this.logs = createLog()` in the runtime block (`engine/device.js:239-253`), with the `bootedAtMs` sentence
   (`:266-270`) as its comment, and `serialize()` (`:1637`) is left alone. `test/logging-buffer.test.js`: the cap
   wraps and reports `dropped`, `seq` is never reused, and a save/load round-trip stays byte-identical
   (`test/config-roundtrip.test.js` is the guard).
2. **S - the pair the comment already transcribes.** The `shutdown` branch (`engine/cli.js:3731-3765`) appends
   `LINK-5-CHANGED` and `LINEPROTO-5-UPDOWN`; `no shutdown` (`:3727-3760`) appends `LINK-3-UPDOWN` - the texts from the
   capture at `:3699-3706`, verbatim, with `iface.name` in the interface slot. `atMs` is `topo.lastChangeAtMs`
   (`0` in a settled session: the board's uptime, not a calendar). **Only the lines a capture shows**: the note's
   "Unresolved" bullet (`research/shutdown-typed-twice.md:82-86`) has no `%LINEPROTO ... up` on a proven path, so
   none is invented. Prompt output is untouched - `test/shutdown-typed-twice.test.js` must pass unedited, which is
   the proof this did not become a receipt.
3. **S - `show logging`.** `{ word: 'logging', spellings: ['logging'] }` in `SHOW_VIEW_WORDS`
   (`engine/cli.js:222`) - `show ?` (`:1286`) and `show logging ?` then answer themselves - a dispatch arm beside
   `what === 'lldp'` (`:9364`), one line in `_help()` (`:10990`), one row in `docs/CLI.md` beside `show lldp`
   (`:33`). Header plus one line per record, `*00:00:00.000: %LINK-5-CHANGED: Interface Gi1/0/2, changed state to
   administratively down`, stamped from `atMs` as **uptime** - this model has no calendar, so the date half of the
   vendor's stamp is a departure the doc must state, not a default it can copy. An empty buffer prints the header
   and `No messages logged.`; a wrapped one says `N messages dropped`. New suite `test/show-logging.test.js`;
   `test/docs-show-commands.test.js` types the new row at a router *and* a switch, so the view must answer on a
   device that has logged nothing; `test/help-completeness.test.js` pins the index both ways.
4. **S - the cable, on both ends, with its instant.** `Simulator.setLinkState()` (`engine/simulator.js:570`)
   appends `LINK-3-UPDOWN` (up) / `LINK-5-CHANGED` (down) to **each** endpoint's buffer, text naming that
   device's own port, `atMs` the resolved instant (`:583-594`). One hook, so the console (`engine/cli.js:7364`)
   and the API (`server/index.js:991`, which passes `askedAt`) cannot disagree - and it is the first record that
   lands on a box the operator is not typing at: "when did my uplink go", answered from the far switch.
5. **M - `logging buffered <lines>`, needs Jay's approval.** A key in the global config section, one line in
   `show running-config`, one in `_help()`, one in `docs/CLI.md`: it sets `LOG_CAP`. Say plainly in the doc that
   IOS counts bytes and this counts lines - a cap in bytes would be a number nothing in the model measures.

## Risks and test strategy

* **Determinism.** No `Date.now()` anywhere: `atMs` arrives from `markChange`/`setLinkState`, and `seq` is the
  only ordering. A settled session stamps every typed edit `00:00:00.000` - true (the board's clock has not moved)
  and exactly what a box without NTP prints, but it means two edits are indistinguishable by time. Say that in the
  doc; `docs/plans/clock-in-the-console.md` step 1 is what makes it visible.
* **The prompt must not grow a line.** `test/shutdown-typed-twice.test.js` (four receipts, two no-ops) is the
  regression set for step 2; `test/docs-show-commands.test.js` and `test/help-completeness.test.js` are the set for
  step 3. Run the full `npm test` once in step 2 and again in step 4, because step 4 touches the mutation both the
  CLI and the server call.
* **Two ends, one cable.** Step 4 writes to a device the caller did not address; a suite should assert *both*
  buffers move, and that `link up` on a link already up (`changed: false`, `engine/simulator.js:598`) logs
  nothing - the same "a no-op changes nothing" rule the console already follows.
* **Unbounded memory, silent loss.** The cap and the `dropped` counter exist so a wrapped buffer is visible rather
  than quietly lossy: push `LOG_CAP + 1`, assert the oldest record is gone and the count reads 1.
* **Not configuration.** Nothing in `serialize()`: a reopened lab has empty buffers, the way `bootedAtMs` is 0.

## Deliberately left out

* **`logging host` / real syslog on port 514** - message encoding, a date format and a UDP destination is a protocol
  with its own model (and, in this engine, the closed-port question
  `docs/plans/udp-delivers-to-a-closed-port.md` is about). New surface.
* **`logging console <severity>` and severity filtering** - the record carries `sev` so the filter is one line later;
  no capture in hand shows the composite behaviour of console level against buffer level.
* **An ACE's `log` keyword** - an entry already counts matches and prints `(5 matches)` (`engine/cli.js:9532`, and `engine/acl.js:476` prints the flag);
  a per-packet record needs a rate limit and a port decision, and `docs/plans/acl-binding-path.md` owns that path.
* **`clear logging`** - the `clear` word itself is `docs/plans/counter-reset.md` step 2; this plan's `createLog()`
  makes it a two-line addition there.
* **`show clock` and the age columns** - `docs/plans/clock-in-the-console.md`.
* **A web panel** - the browser's console already runs the command; no second surface.
* **Persisting or SNMP-trapping the buffer** - one PR each, and neither is needed to answer "what happened".

## Issues

Closes none. #2136 is a citation repair in `docs/CLI.md`'s EtherChannel paragraph (this plan adds a row and no
citation); #2119 is a branch-deletion hygiene request in the repo stream. No file under `docs/plans/` covers a log
buffer: `grep -rl "show logging" docs/plans/` returns nothing but this file, and `counter-reset.md`, `clock-in-the-console.md` and
`aging-timers.md` each name a different subject in their own boundary paragraphs.
