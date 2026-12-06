# Plan: a `no` that changes nothing, and says otherwise

Status: **landed**. All seven branches read the value before they write their receipt, and `no clock rate` -
which the plan did not name - was the eighth. The VRRP three shipped in `8903de01` (#1688, closing #1685); the
OSPF, speed/duplex and clock halves shipped in #1779. One helper, `_nothingChanged()` (`engine/cli.js:1614`),
words the no-op sentence for all of them; `test/no-form-receipts.test.js` (131 assertions) pins both halves of
every row - moved off the default and already at it. No election, forwarding or printer change.

Distinct from `docs/plans/undo-granularity.md` (what a `no` line *does*). This plan was about what those
branches *say*.

## The shape

**One sentence, six branches, one helper.** A `no` over a value already at the default reports the state it
found, then `nothing changed`:

| branch | evidence | when the value is already the default |
|---|---|---|
| `no vrrp <vrid> priority` / `preempt` / `timers advertise` | `engine/cli.js:2949-2968` | `VRRP group 10 priority is already 100 (the default), nothing changed` |
| `no ip ospf cost` | `_ipOspf()`, `engine/cli.js:3973` | `OSPF cost on Gi0/0 is already the rate's own 1 (1G), nothing changed` |
| `no ip ospf area` | `:3990` | `OSPF area on Gi0/0 is already the router-level area 0, nothing changed` |
| `no ip ospf priority` | `:4026` | `OSPF priority on Gi0/0 is already 1 (the default), nothing changed` |
| `no ip ospf passive`, and `ip ospf passive` twice | `:4048` | `OSPF on Gi0/0 is already active, nothing changed` |
| `no speed`, and `speed auto` | `_speed()`, `:4122` | `Speed on Gi0/0 is already auto-negotiation, nothing changed` |
| `no duplex`, and `duplex auto` | `_duplex()`, `:4205` | `Duplex on Gi0/0 is already auto (full), nothing changed` |
| `no clock rate` on a serial port already DTE | `_clock()`, `:3355` | `No clock rate on Se0/0/0: this end is DTE, nothing changed` |

No row is prefixed with `%`: nothing failed, and the web console colours `%` lines as errors. The prefixed
shape this plan first proposed (`% ... - nothing changed`) was not taken - #1688 settled the wording before
the helper existed, and the helper borrows it.

`no clock rate` is the one that was more than cosmetic. On a port that cannot clock, where `clock rate 64000`
is refused by name, the `no` form used to answer `Clock rate cleared - this end is now DTE`: a clear it could
not perform, and a claim about DCE/DTE on an RJ45 port that is neither. It now gives the positive form's own
refusal, because a port with nothing to clear has nothing to report:

```
r1(config-if)#clock rate 64000    % clock rate is only configurable on a serial interface (Gi0/0 is rj45)
r1(config-if)#no clock rate       % clock rate is only configurable on a serial interface (Gi0/0 is rj45)
```

## Measured, before and after

The original measurement's lab - nothing configured but `ospf router-id 1.1.1.1`, a fresh `Gi0/0` - read on
`5f9ee9d2` before the fix and on the branch that closed #1779 after it:

```
before                                              after
OSPF cost reset on Gi0/0                            OSPF cost on Gi0/0 is already the rate's own 1 (1G), nothing changed
OSPF cost reset on Gi0/0                            (the same sentence again)
OSPF area reset on Gi0/0                            OSPF area on Gi0/0 is already the router-level area 0, nothing changed
OSPF priority reset to 1 on Gi0/0 (it was already)  OSPF priority on Gi0/0 is already 1 (the default), nothing changed
OSPF active on Gi0/0                                OSPF on Gi0/0 is already active, nothing changed
Speed auto-negotiation on Gi0/0                     Speed on Gi0/0 is already auto-negotiation, nothing changed
Duplex auto (full) on Gi0/0                         Duplex on Gi0/0 is already auto (full), nothing changed
Clock rate cleared - this end is now DTE            No clock rate on Se0/0/0: this end is DTE, nothing changed  (serial)
Clock rate cleared - this end is now DTE            % clock rate is only configurable ... (Gi0/0 is rj45)      (RJ45)
```

A `no` that really does restore a non-default value keeps the sentence it has always had - `OSPF cost reset on
Gi0/0`, `OSPF priority reset to 1 on Gi0/0` (the parenthetical is gone, the change sentence is not),
`Speed auto-negotiation on Gi0/0`, `Duplex auto (full) on Gi0/0`, `Clock rate cleared - this end is now DTE`,
`VRRP group 10 priority reset to 100` - and every row of the new suite checks that half as well.

## What was left out deliberately

- **What a `no` line does.** Bare `no vrrp <vrid>` still removes the group, `no router bgp <as>` still removes
  the process, and a word a branch cannot unset keeps its refusal. That is
  `docs/plans/undo-granularity.md`.
- **Duplicate-route work** (`docs/plans/static-route-statement.md`), VRRP tracking (`docs/plans/vrrp-track.md`),
  and the branches that already answer "nothing was removed" - `no ip name-server`, `no ip access-group`.
- **The printer.** Nothing here changes a printed line: it emits `ip ospf cost` only when `ov.cost != null`,
  `speed`/`duplex` only when forced, and `clock rate` only when set, so a `no` line it writes is never the no-op
  case. `test/config-roundtrip.test.js` stays green, and the new suite compares `show running-config` before and
  after each no-op to keep it that way.

## Tests and risks

- **Assertion collision.** The strings the two older VRRP suites pin are the *change* sentences, and every one
  of their cases configures the value away from the default first, so they were untouched.
  `test/ospf-priority.test.js:185` sets priority 0 before its `no`, and `test/protocol-regression.test.js:675`
  sets `ip ospf passive` before unsetting it: both still take the change path.
- **`%` is not an error channel.** `POST /config/:devId` derives no status from the streamed lines, so a
  receipt is text, not a failed request.
- **One row needed the other direction.** A fresh VRRP group preempts, so the "already off" state for
  `no vrrp 42 preempt` is reached by one real `no` first; the table's `from` field carries that setup, and the
  suite asserts its change receipt separately.
