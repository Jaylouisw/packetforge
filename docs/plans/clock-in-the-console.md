# Plan: every age column is priced against an instant the console never prints, and a typed session has none

Status: forward plan, no code. Measured on `a9c61973`, 2026-12-08. Closes no open issue - the tracker holds zero
open issues and zero open pull requests on this date. Steps 1-3 print facts the model already holds and move no
verdict; all three are S. Boundary with `docs/plans/aging-timers.md`: that plan owns the *values* of the two ageing
timers (300 s, 4 h) and their config keys; this one owns the clock they are measured against and the one view that
would report it.

## What exists today

| fact | evidence |
|---|---|
| the lab runs on one clock, and it is an **input** | `setRunTime()` `engine/simulator.js:495-498`, `runAtMs` `:227`; `Infinity` is "settled", a finite value is an instant mid-run |
| three commands take that instant | `ping … at <ms>` `engine/cli.js:6353`, `:6365-6379`, `link up <id> at <ms>` and `link down <id> at <ms>` `:6776-6783`, `converge [<ms> or at <ms>]` `:6486-6489` (which saves and restores the session's value, `:6486`, `:6554`); grammar in `docs/CLI.md:4810` |
| the HTTP console can ask at an instant, and says which in JSON | `askedAt` -> `setRunTime` `server/index.js:1089-1090`; `runAtMs` in the envelope `:1107` |
| the browser never sends one | `runConsoleCommand()` posts `{ commands: [cmd] }` and nothing else `web/app.js:2490` - **a typed session is always at the settled lab** |
| six engine readers price facts against that instant | MAC learn/age `simulator.js:3831` (`_nowMs()`), `:4308` (`learnArp`); LLDP `:3891`; STP schedule `engine/convergence.js:209` (`bootedAt`); NAT idle `simulator.js:5049` (`_natNowSec`) |
| the box's own boot is dated | `this.bootedAtMs = 0` `engine/device.js:266`, read by `bootedAt()` `convergence.js:209` - written by no run, only by `test/stp-adoption-window.test.js:51` |
| `show clock` is not a view | `SHOW_VIEW_WORDS` `engine/cli.js:222-237` lists 14 doors, none of them `clock`; `show ?` is built from that table `:1137-1152` |
| `show version` prints six catalogue facts and no uptime | `engine/cli.js:8374-8384` |
| its build string is a literal | `'Simulator  : PacketForge 0.1.0'` `engine/cli.js:8384`, while `/api/version` reads `package.json` `server/index.js:766-780` - two answers to one question |
| "what instant is this question at" is copied five times | `engine/cli.js:6758`, `:7254`, `:8820`, `:9473`, `:9566`, every one the same `Number.isFinite(this.sim.runAtMs)` |
| the docs already admit the instant is invisible | `docs/CLI.md:3917`: "there is no `show arp at <ms>` - the instant is the session's, set by the run" |

Measured on an Aruba CX 6000 and two Raspberry Pi 5 hosts, one ping between them:

```
sw1#show clock
% Invalid show command: clock
sw1#show version
PacketForge Aruba CX 6000 24G Class4 PoE 4SFP 370W (R8N87A) (aruba CX 6000 24G CL4 PoE 4SFP 370W)
Vendor     : aruba
...
Simulator  : PacketForge 0.1.0
h2#show arp
Protocol  Address          Age (min)  Hardware Addr   Type   Interface
Internet  10.0.0.1                -   0200.0000.0100  ARPA   eth0
```

That ARP row **was** dated - a reply stamped it in `learnArp()` - and it still prints `-`, because the question has
no instant. `docs/CLI.md:3908` says `-` means "an entry nothing dated", so the one reading a reader reaches for is
the wrong one. The MAC table does the same on every learned row; `show lldp neighbors` prints `Hold-time 120` and
never an age. Every table in the console that speaks in time is measured against a clock nothing prints.

## What is missing, ranked

1. **No view's subject is the clock.** Three commands *take* an instant and none *report* one. A reader at a settled
   session cannot tell "nothing happened" from "nothing is being measured" - which is the whole reason an age column
   reads `-` on the first ping of a new lab.
2. **`show version` has no uptime.** It is the line every vendor puts there, the model holds both halves
   (`runAtMs`, `bootedAtMs`) and `bootedAt()` already computes the difference for STP.
3. **`-` is documented as one fact and is two.** Two causes, one cell, and the doc names the rarer one.
4. **The build string is a literal**, so `show version` starts lying the day `package.json` is bumped while
   `/api/version` goes on telling the truth.
5. **Five inline copies of the instant lookup**, so the sixth view written today makes a sixth copy. Fix the shape
   before adding to it.

## Steps

**1. `show clock`, and the one accessor it reads (S).** Add `{ word: 'clock', spellings: ['clock'] }` to
`SHOW_VIEW_WORDS` (`cli.js:222`, which puts the row in `show ?` for free) and one branch in `_show()` beside
`version` (`:8374`). It reports the session's instant, formatted `HH:MM:SS.mmm` with the vendor's unsynchronised
marker:

```
sw1#show clock
*00:02:00.000  lab clock: 120000 ms since power-on (no calendar, no NTP)
```

At a settled session it must say so without naming the sentinel, which `report-sweep` bans in prose
(`test/report-sweep.test.js:40-43`):

```
sw1#show clock
% No clock here: this session is at the settled lab, so nothing in any table is dated - `show mac address-table` and `show arp` ask the same question of the same clock.
```

A tail is refused with the file's own helper, `showNoTail('show clock', ...)` (`cli.js:884`). The lookup goes
through a new `CliSession._instantMs()`, and the five inline copies (`:6758`, `:7254`, `:8820`, `:9473`, `:9566`)
move to it in the same PR - no output changes, so the risk is a typo, not a byte. `show c` and `show cl` are unique
today (no other view word starts with `c`) and resolve to `clock`, which is what a box with no CDP would do.

**2. `show version` describes this box, not the catalogue entry (S).** Add `Uptime` from `runAtMs - bootedAtMs` -
`2 minutes (120000 ms since power-on)`, and `not measured: this session is at the settled lab` when there is no
instant - and take the build string from `require('../package.json').version` instead of the literal at `:8384`, so
it and `/api/version` (`server/index.js:766-780`) cannot disagree. The first line stays the simulator banner - it is
the product's identity, and `test/show-argument-refusal.test.js:124` accepts either word - but stops appending the
label's own SKU twice (`_banner()` `cli.js:10305-10308`), so it reads `PacketForge aruba CX 6000 24G CL4` instead of
the same name three times. `show version` is in `report-sweep`'s `always` list (`test/report-sweep.test.js:62`), so
no line may contain `undefined`, `NaN` or the sentinel.

**3. The `-` says which `-` it is (S).** One footer line under `show arp` and `show mac address-table`, printed
only when the session has no instant and only after the table's last line: `   Ages are "-" because this session is
at the settled lab, not at an instant: nothing here is dated.` Then rewrite the `-` bullet at `docs/CLI.md:3908`
into its two cases (nothing dated it / no instant to price it against) and say which view tells them apart.

## Risks and tests

- **Row slicers, not whole blocks.** `test/mac-ageing.test.js:56` reads rows between the `Vlan` heading and
  `Total Mac Addresses for this criterion:` (printed at `cli.js:9659`), so step 3's footer must go *after* the
  total, and the ARP footer after the last `Internet` row. Put either before and the slicers read prose as a row.
- **Four couplings for a new view**, all checked in one suite: the hand-typed command list
  (`test/help-completeness.test.js:170`), the mechanism list (`:304`), the documented-`show` list (`:356`), plus the
  table row at `docs/CLI.md:24` and the `_help()` index (`cli.js:10310`). Miss one and CI names it.
- **No sentinel in prose**: `test/report-sweep.test.js:40-43` flags `NaN`, `undefined`, `[object` and three
  `Infinity` phrasings across every model and 5,000+ reports. `test/replay-identical.test.js:176` fingerprints
  `show version` byte for byte between two runs of one lab, so a stable new line is fine and a clock that moves is
  not.
- **`bootedAtMs` is a test-only field** today: uptime is honest at `runAtMs - 0`, which reads "since this lab's
  clock started". The wording must not claim more; a box powered on mid-run is reachable from no door.
- **Typecheck is blind here**: `tsconfig.json` sets `allowJs: false`, so `cli.js` is unchecked; `require('../package.json')`
  is covered by `scripts/check-module-paths.ts`, whose resolver probes `<path>.json`.
- New tests: `test/show-clock.test.js` (both readings, the tail refusal, and that `show ?` advertises it), a case in
  `test/help-completeness.test.js`, and an agreement test that `show version`'s build string equals
  `GET /api/version`'s. `CHANGELOG.md` gains one `### Added` line.

## Left out deliberately

- **`clock set`, NTP, timezones, a calendar.** The engine has no wall-clock origin at all - "There are no wall-clock
  timers anywhere in the engine" (`docs/SIMULATION.md:726`) - so a date would be invented, and a new spec field plus
  config key is **needs Jay's approval**.
- **Letting the browser's console panel send `atMs`** (a time slider, or "ask at t=..." in the panel). That changes
  what every typed answer means and is web surface, so **needs Jay's approval**; until then step 1's settled-session
  branch is the reading a lab user will actually see, which is why it explains the `-` rather than apologising.
- **Per-port uptime / last-flapped on `show interfaces <port>`**: the port model keeps no flap instant
  (`grep -rn lastChange engine/` finds only `topo.lastChangeAtMs`, a link-change instant), so the line would be a new
  field, not a new print of an old one.
- **The timers themselves** - 300 s, 4 h, the `aging-time` and `arp timeout` keys - belong to
  `docs/plans/aging-timers.md`, which stays the owner of those numbers.
