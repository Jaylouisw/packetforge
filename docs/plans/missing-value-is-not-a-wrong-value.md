# Plan: eight doors quote `(none)` back at an operator who typed nothing

Status: **landed**, 2026-12-09 in `749ab176` (#2053, closing **#2052**). All eight doors below now answer
`% Incomplete command: <syntax>` instead of quoting `(none)` back, and `test/empty-value-slot-is-incomplete.test.js`
(38 checks) pins each sentence, that nothing was written, and that a *typed* wrong value keeps its `Invalid`
sentence. `docs/CLI.md` gained the second was/now table, under "The other half: commands with no default behind
the value". No accepted spelling moved and no configuration field appeared, as the plan predicted.

Two halves of the plan did **not** land, and both are still true at this tree: **step 5's guard** -
`test/missing-argument-is-not-a-value.test.js` still lists the same fifteen bare rows and still types
`clock rate` on an `ISR 4331` ethernet port, so that value slot is still never measured - and **step 4's
ordering half**: `link down l9 at` still answers `% Incomplete command: link down <linkId> at <ms>`, naming the
time before the link, and `link down l9 at 500` answers `% E_NO_LINK` rather than naming l9. Step 6's command-table
rows are unlanded too (`docs/CLI.md`'s `clock rate` row and the `ping`/`traceroute` rows still do not mention the
short form); only its prose half shipped.

Measured 2026-12-08 on `36303ed6`, driven through `CliSession` on a `2811` (the only model with a serial cage), an
`ISR 4331`, and a `Catalyst2960` - the tables below are that measurement, the state *before* the fix.

This is the mirror of [`word-after-a-value.md`](word-after-a-value.md): that plan is the word *after* a value,
this one is the value that never arrives. They meet at the sweep in `test/no-command-swallows-a-word.test.js`.

## What existed at `36303ed6`

The console has two refusal grammars and both are documented: `% Incomplete command: <syntax>` for a line that
stops early (52 such sentences in `engine/cli.js`), and a quoted `% Invalid ...` for a value it could not read.
`docs/CLI.md` calls the distinction "A missing value was reported as an invalid one" and fixed three doors
(`ip name-server`, `ipv6 address`, `vrrp 1 ip`) in a was/now table. Eight doors were left on the wrong side; the
page now carries a second was/now table for those eight, under "The other half: commands with no default behind
the value".

| door | code | what it printed for a bare line (all eight now answer `% Incomplete command: …`) |
|---|---|---|
| `ping` | `engine/cli.js:6829` | `% Invalid ping target: (none)` |
| `traceroute` | `:7190` | `% Invalid traceroute target: (none)` |
| `clock rate` | `:3793` | `% Invalid clock rate: (none) (give bits per second, e.g. 64000)` |
| `ip access-group` | `:6104` | `% Invalid access list number: (none)` |
| `vrrp` (bare) | `:6131` | `% Invalid virtual router id "(none)": expected a whole number 1-255; the line was not applied` |
| `vrrp <vrid> priority` | `:6187` | `% Invalid priority "(none)": expected a whole number 1-254; the priority was not changed` |
| `link state` (console) | `:7110` | `% No such link: (none)` |
| `link <up/down> <id> at` (console) | `:7136` | `% Invalid time: (none)` |

The root cause for three of them is one helper: `wholeNumberIn()` (`:89`) returns `null` for `undefined` and for
`"12abc"` alike, so a caller that does not test presence first cannot tell "you typed nothing" from "you typed a
word". It has nine call sites; two (`:6129`, `:6181`) are in scope, and the ASN parsers (`:2569`, `:4583`,
`:4616`) are not.

`ping ip` and `ping ipv6` already take the honest branch (`:6785-6789`), so the fix is the missing `else`.

## Measured at `36303ed6` (before the fix)

```
Router#ping                       % Invalid ping target: (none)
Router#traceroute                 % Invalid traceroute target: (none)
Router(config-if)#ip access-group % Invalid access list number: (none)
Router(config-if)#vrrp            % Invalid virtual router id "(none)": expected a whole number 1-255; the line was not applied
Router(config-if)#vrrp 1 priority % Invalid priority "(none)": expected a whole number 1-254; the priority was not changed
Router(config-if)#clock rate      % Invalid clock rate: (none) (give bits per second, e.g. 64000)
Router#link state                 % No such link: (none)
Router#link down l1 at            % Invalid time: (none)
```

`link down l9 at` prints **the same** `% Invalid time: (none)`: the time is parsed at `:7134`, above the cable
lookup and the `setLinkState()` call at `:7139`, so an unknown id plus a half-typed `at` names the wrong fault.

### Now

The same eight lines, typed on a `2811` and an `ISR 4331` at this tree (`vrrp 1 priority` on a group that exists -
`vrrp 1 ip 10.0.0.254` first, because "give it an address first" is answered ahead of the slot):

```
Router#ping
% Incomplete command: ping needs an address or a name (ping <address|name> [<count 1-50> | repeat <count 1-50>] [at <ms>])
Router#traceroute
% Incomplete command: traceroute <address|name> [max <1-255>]
Router#link state
% Incomplete command: link state <linkId>
Router#link down l1 at
% Incomplete command: link down <linkId> at <ms>
Router(config-if)#ip access-group
% Incomplete command: ip access-group <acl> in|out
Router(config-if)#vrrp
% Incomplete command: vrrp <vrid> ip <address>
Router(config-if)#vrrp 1 priority
% Incomplete command: vrrp <vrid> priority <1-254>
Router(config-if)#clock rate
% Incomplete command: clock rate <bps> (give bits per second, e.g. 64000)
```

The sweep still cannot see any of this. `test/missing-argument-is-not-a-value.test.js:75-90` lists fifteen bare
commands, but its `clock rate` row runs on `e.rp[1]`, an ethernet port of the ISR 4331 (that model has no serial
cage - the probe prints `serial: []`), so the row is answered by "clock rate is only configurable on a serial
interface" and the `(none)` branch is never reached. Section 4 (`:146-180`) pins the three doors the docs fixed,
not these eight.

## What was missing, ranked

1. **Eight sentences blame a value nobody typed**, and each sends the operator to correct a value instead of
   finishing a line. **Resolved** - all eight answer `% Incomplete command: <syntax>`. The worst is `ip access-group`: `(none)` is not a list number, and the console's own
   neighbouring sentence names the real slot (`% Usage: ip access-group <acl> in|out`, `:6105`).
2. **`link down <unknown> at` names the time before the link**, hiding the `E_NO_LINK` the same line gives when
   `at` is complete. **Still open** - the ordering half of step 4 did not ship.
3. **The sweep proves three doors, not the class.** A new handler can reintroduce `(none)` and no test notices.
   **Half resolved**: the eight sentences now have their own suite, so this tree cannot regress them silently, but
   the class guard is step 5 and it is still not there.
   `ping` and `traceroute` are additionally pinned *to* the wrong sentence (`test/traceroute-name.test.js:123` is
   an exact `eq`, `test/ping-ipv6.test.js:155` a regex on `Invalid ping target: \(none\)`), so a fix without
   those two edits is a red suite.
4. **`docs/CLI.md` read as if the class is closed** - a three-row table for a project with 52 incomplete
   sentences - and the `clock rate` row does not mention the short form. **Half resolved**: the page now has the
   second table; the table row is still bare.

## Ordered steps

Each is one PR by one worker. Steps 1-4 are independent and can land in any order.

**What shipped:** steps 1-3, step 4's `link state <linkId>` sentence and step 6's prose half, as one PR
(`749ab176`, #2053). **What did not:** step 4's ordering half, step 5's guard, step 6's command-table rows.

1. **S - the two probes.** `_ping` (`:6789`) and `_traceroute` (`:7190`): a bare line prints
   `% Incomplete command: ping needs an address or a name (<USAGE>)` (USAGE is the local constant at `:6709`)
   and the traceroute twin naming an IPv4 address or a name. Update `test/traceroute-name.test.js:123` and
   `test/ping-ipv6.test.js:155` in the same PR; add both rows to the missing-argument table.
2. **S - the two config slots.** `clock rate` (`:3793`) and `ip access-group` (`:6104`): test presence before
   parsing, then print `% Incomplete command: clock rate <bps>` plus the sentence that says which end this is,
   and `% Incomplete command: ip access-group <acl> in|out`. `clock rate banana` and `ip access-group 101abc in`
   keep their `Invalid` sentences - that half is already right (`test/serial-links.test.js:145`,
   `test/access-group-direction-slot.test.js:169`).
3. **S - the two vrrp slots.** `_vrrpIfaceCommand` (`:6129-6132`, `:6181-6188`): guard `tokens[1] === undefined`
   and `tokens[3] === undefined` *ahead of* `wholeNumberIn()`, and reuse the wording the `no` form already has
   (`:3315`: `% Incomplete command: no vrrp <vrid> [priority|preempt|timers advertise]`). Ordering trap the
   measurement shows: `vrrp 1 priority` on a group that does not exist answers "give it an address first"
   (`:6180`), which is correct and must stay ahead of the new guard.
4. **S - the console's own two.** `_link` (`:7110`, `:7136`): `link state` with no id becomes
   `% Incomplete command: link state <linkId>`; a bare `at` becomes
   `% Incomplete command: link <up|down> <linkId> at <ms>`. Move the `topo.links.get(id)` lookup above the `at`
   parse so `link down l9 at` reports l9. Keep `% Invalid time: later` and a negative instant as invalid values
   (`test/link-state.test.js:352` tests the first).
5. **M - the guard.** `test/missing-argument-is-not-a-value.test.js`: turn section 1's `BARE` list into rows
   carrying the expected `Incomplete` sentence (8 new rows, roughly 30 checks), add a `2811` to the harness so
   `clock rate`'s number slot is finally measured, and assert no row's refusal contains `(none)`. This is the
   test that makes step 6 and every future handler pay.
6. **S - the docs.** `docs/CLI.md:5352`: the was/now table gains the eight rows (or a second table headed "the
   same fault, eight doors"); `:884`'s `clock rate` row and the `ping`/`traceroute` rows (`:44`) name the short
   form. No other count in `docs/` changes.

## Risks

- The two pinned tests (`traceroute-name.test.js:123`, `ping-ipv6.test.js:155`) are the only red-CI risk, and
  both live in the PR that earns them.
- `ping`'s message must not claim a family: a bare `ping` is family-agnostic, and printing "ping ip" would
  invent a default the console does not have. `USAGE` (`:6709`) is family-neutral and is the right tail.
- On a device with no ACLs, the bare `ip access-group` must answer "Incomplete" before anything can answer
  `% Access list <n> does not exist` (`:6112`) - the bare line has no number to look up.
- Do **not** change `wholeNumberIn`'s contract to fix this: nine call sites, three of them BGP ASNs, and a union
  return would ripple through code this plan does not touch.

## Left out

- A discriminated `wholeNumberIn` result (M/L, nine call sites, ASN parsers unrelated).
- The IOS `% Incomplete command.` spelling with no syntax; this console deliberately names the form.
- `link sideways` - an unknown *word*, not a missing value; `% Invalid input:` at `:7130` stays.
- `ping`/`traceroute`'s interactive extended dialog (`Protocol [ip]:`): no prompt loop exists, and the issue
  asks only that the missing half be named.
- Access-list *names* - this build numbers lists only (`aclLib.aclKind`), so there is no name slot to leave
  incomplete.

Closes **#2052**; the tracker holds no other open issue at this tree.
