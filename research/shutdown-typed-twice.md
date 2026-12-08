# `shutdown`, typed twice: the receipt for a line that changed nothing

**Question (one, narrow).** A port is already administratively shut and an operator types `shutdown` again (or a port
is already open and they type `no shutdown`). What does a real IOS-like box do with the second line - and what should a
console that prints a receipt for these two commands say when the state does not move?

**Verdict: the box does nothing at all, and shows nothing at the prompt.** `shutdown` and `no shutdown` produce *no* prompt
output even when they do change the state; their only output is the syslog pair, and that pair is emitted when the
interface's state **changes**. A repeat is therefore the one case with no output anywhere: no change, no message.

```
R1# configure terminal
R1(config)# interface g0/1
R1(config-if)# shutdown
R1(config-if)#
*Oct 21 20:07:07.244: %LINK-5-CHANGED: Interface GigabitEthernet0/1, changed state to administratively down
*Oct 21 20:07:08.244: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to down
R1(config-if)# no shutdown
R1(config-if)#
*Oct 21 20:07:24.312: %LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up
```

Two facts in that capture matter here, in this order:

1. **The prompt prints nothing.** Between the echoed line and the next `R1(config-if)#` there is no output at all,
   and the syslog lines arrive *after* the prompt was already drawn (the device logs asynchronously). So a console
   that answers these two lines with a sentence is already speaking for itself, not for the box.
2. **The sentence it does print is a change report.** `%LINK-5-CHANGED` / `%LINK-3-UPDOWN` say *changed state to*,
   and they exist because the state moved. Typing the same line a second time moves nothing, so nothing is emitted.

The second point is what decides the answer: a receipt that reads like a change on a line that changed no state is
the same false receipt #1685 removed from `no speed` and `no duplex` - "the only signal a simulator can give that a
line moved something".

## What PacketForge did before this note

Measured on `eb59e6e6`, a Catalyst 2960-X (`C2960X-24TS-L`), `Gi1/0/2` uncabled:

```
SW1(config-if)#shutdown
Gi1/0/2 administratively down
SW1(config-if)#shutdown
Gi1/0/2 administratively down        <- a change that did not happen
SW1(config-if)#no shutdown
Gi1/0/2 up
SW1(config-if)#no shutdown
Gi1/0/2 up                           <- and this one, on a port that was never shut
```

Both repeats answered in the words of a change. The second `shutdown` also re-ran the MAC flush and the control-plane
re-timer. The `no shutdown` half was worse than a repeat: `Gi1/0/2 up` on a port with no cable claimed a link its own
`show interfaces` reported as `status: down (no cable)`.

## Evidence

| Source | Says |
| --- | --- |
| [Wendell Odom, *CCNA 200-301 Official Cert Guide*, vol. 2, Example 9-4](https://www.pearson.de/media/muster/ext/9780135262740.pdf) (`Seeing Severity 3 and 5 Messages at the Console, and Severity 3 Only in the Buffer`) | `R1(config-if)#shutdown` then an **empty prompt line**, then `%LINK-5-CHANGED: Interface GigabitEthernet0/1, changed state to administratively down` and `%LINEPROTO-5-UPDOWN ... changed state to down`; then `no shutdown`, empty prompt, `%LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to up` |
| [Cisco, *Configuring ISDN Backup With Floating Static Routes* (doc 12497)](https://www.cisco.com/c/en/us/support/docs/dial-access/dial-on-demand-routing/ddr/12497-hdlc-12497.html) | `kevin(config-if)# shutdown` followed only by `*Mar 4 15:32:00.250: %LINK-5-CHANGED: Interface Serial0, changed state to administratively down` and the `%LINEPROTO-5-UPDOWN` line - no prompt sentence |
| [ipSpace.net, "Reporting a state of an IP route"](https://blog.ipspace.net/2007/02/reporting-state-of-ip-route/) | `a1(config-if)#shutdown` on a loopback, then `01:09:11: %LINK-5-CHANGED: Interface Loopback0, changed state to administratively down` - again, the message is the whole answer |
| [networklessons.com, *Cisco IOS Syslog Messages*](https://networklessons.com/system-management/cisco-ios-syslog-messages) | `%LINK-5-CHANGED: Interface FastEthernet0/1, changed state to administratively down`; `logging console` is enabled by default, which is why these lines are visible without configuration |

The Cisco message catalogues name the same two messages as *state change* notifications (`LINK-3-UPDOWN`,
`LINK-5-CHANGED`), which is the semantic half of the verdict: a message keyed to a change cannot fire when there is
none.

## What changed

`engine/cli.js`, the interface-mode `shutdown` / `no shutdown` branches:

* `shutdown` on a port already shut answers `Gi1/0/2 is already administratively down, nothing changed` and writes
  nothing: no MAC flush, no control-plane re-timer.
* `no shutdown` on a port nobody shut answers `Gi1/0/2 is already open, nothing changed`. `open` is the console's own
  word for the administrative state - its refusal for a word after the command already reads "it closes this port,
  `no shutdown` opens it" - and it is used here instead of `up`, which would be a claim about the cable.
* A line that does move the state keeps its receipt and its side effects exactly as before.

`test/shutdown-typed-twice.test.js` pins all four lines and the side effects; `docs/CLI.md` states the rule in the
interface-command table.

## Unresolved

* **What a box prints for `no shutdown` on a port whose link cannot come up.** No capture in hand shows the no-op form
  on an uncabled port: a switch port with no cable never reaches link-up, so the `%LINK-3-UPDOWN ... changed state to
  up` line cannot fire - and whether an image prints `%LINK-5-CHANGED ... changed state to down` instead (moving from
  "admin down" to "down") is not settled by the captures above, which are all cabled router interfaces going up. This
  console still answers the *change* with `Gi1/0/2 up`, and that receipt is about the administrative state; whether it
  should name the link state too is the next question, not this one.
* **What a switch prints when the port is a switchport rather than a routed port.** The captures are router
  interfaces; Catalyst switches log link state through the same `LINK`/`LINEPROTO` pair in every transcript seen, but
  no capture in hand types these two lines on a switch port.
* **Whether `logging console` being off changes anything for the prompt.** It does not for the prompt - the prompt is
  not syslog - but it decides whether a reader sees the `%LINK` line at all, which is why no capture can be used to
  prove the *absence* of a message for a repeat; the proof is the state-change semantics, not the silence.
