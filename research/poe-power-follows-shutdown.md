# Power follows the port: a PSE port closed at the console, and when its watts go

**Question (one, narrow).** A PoE switch port is powering a device. An operator shuts that port at the
console. Does the allocation go with the port *then* - so `show power inline`, asked in the same session,
already reads `off` and the summary already stops billing for it - or does the model keep the answer its last
run worked out?

**Verdict: known, and the timing was wrong here.** A real PSE applies power only while the port is in the
no-shutdown state, so the watts go at the instant the port is closed; `Admin` keeps its configured mode
(`auto`), `Oper` reads `off`, and nothing is allocated. This console had the *rule* right - `computePoe()`
walks `activeInterfaces()`, so a shut port is not in it - but it only ran at the start of a run. A port shut
after a run therefore stayed `on ... 13.0` in `show power inline` and stayed in the device summary's `Used:`
until something else happened to re-run. `markTopologyChange()` - the hook the console's `shutdown` and
`no shutdown` already call, documented as "a configuration change is a topology change" - now recomputes the
allocation, so the answer and the state change in the same keystroke.

## The evidence

| Source | What it says |
| --- | --- |
| [Catalyst 2960-X 15.2(7)E, *Configuring Power over Ethernet*](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_7_e/configuration_guide/b_1527e_consolidated_2960x_cg/m_int_poe_cg.html) | "The device detects a Cisco pre-standard or an IEEE-compliant powered device when the PoE-capable port is **in the no-shutdown state**, PoE is enabled (the default), and the connected device is not being powered by an AC adaptor." Detection - and so power - is conditioned on the port being open. The same paragraph is in the 2960-L 15.2(6)E and the 3560-CX/2960-CX 15.2(5)E guides. |
| [Cisco, *Troubleshooting Power over Ethernet (PoE)*, Catalyst 3750](http://cisco.com/c/en/us/td/docs/switches/lan/catalyst3750/software/troubleshooting/g_power_over_ethernet.html) | "(Most Cisco switches turn off port power when the port shuts shutdown.)" and, as a check to run against a device that will not power up: "Use the `show power inline` privileged EXEC command to verify that the powered device receives power **when the port is not shut shutdown**." |
| [Catalyst 3850 IOS XE 16.9, Interface and Hardware Commands, `show power inline`](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst3850/software/release/16-9/command_reference/b_169_3850_cr/interface_and_hardware_commands.html) | The `show power inline police` example lists `Gi1/0/1 auto off none n/a n/a 0.0` and the note under it reads "**The Gi1/0/1 port is shut shutdown**, and policing is not configured"; `Gi1/0/4 off off ...` is annotated "Device detection is disabled on the Gi1/0/4 port". Two facts, two columns: the closed link leaves `Admin` at `auto`, and only `power inline never` puts `off` there. |
| [Catalyst 9300 16.6, Interface and Hardware Commands, `show power inline`](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/16-6/command_reference/b_166_9300_cr/b_166_9300_cr_chapter_010001.pdf) | Field table: `Oper` - "off - No PoE is applied"; `Device` - "n/a - Device detection is disabled, **power is not applied to the PoE port**, or no policing action is configured". |
| [research/show-power-inline-admin-column.md](show-power-inline-admin-column.md) | The `Admin` column's vocabulary (`auto`, `off`, `static`) and its `auto` default, and the same shut-port conclusion for the *column* question. This note is about *when* the allocation follows the port. |

## What is known

* **The two columns answer different questions.** `Admin` is the port's configured PoE mode; closing the link
  does not configure PoE. `Oper` and the allocation follow the link.
* **A closed port applies no power.** The detection state machine does not run, so the PD is off and the PSE
  books nothing for it. The device totals are the sum of the per-port allocations, so `Used:` drops by exactly
  that port's allocation.
* **`off`/`off` has a second cause** - `power inline never` - and only `Admin` tells the two apart. The two
  annotated rows of the 3850 example demonstrate that side by side.

## What was wrong here, measured

A CX 6000 (370 W budget) with a MikroTik PoE PD on `1/1/1`, the budget computed once, and then the port
closed from the prompt:

```
SW1(config-if)#shutdown
1/1/1 administratively down
SW1#show power inline
Available:370.0(w) Used:13.0(w) Remaining:357.0(w)
Interface Admin  Oper       Power   Device
                            (Watts)
--------- ------ ---------- ------- -------------------
1/1/1     auto   on         13.0    PD1
```

The row and the summary described the last run, not the box in front of the operator: the port was
`administratively down` in `show interfaces` and `on` here, one command apart. The engine's own table said the
same stale thing - `{used: 12.95, ports: [{iface: '1/1/1', powered: true}]}`.

Why the suite did not catch it: `test/show-power-inline.test.js` builds its shut-port lab with
`disable: ['1/1/1']`, i.e. the port is already closed *before* the first `computePoe()`. The walk therefore
never saw a transition, and the case that matters - a port closed after the budget has been worked out - was
never exercised.

## What changed

* `engine/simulator.js`, `markTopologyChange()` - recomputes the allocation, with the two vendor statements
  above in the comment and the reason spelled out: a cable change already runs this list of effects, and a
  port's administrative state is one entry longer. The console's `shutdown` and `no shutdown` branches already
  call it for STP and the convergence schedule, so no new door is opened.
* `test/show-power-inline.test.js` - six assertions on the transition itself: powered (`auto on 13.0 PDA`),
  closed at the prompt (`auto off -  administratively down`, `Used:0.0`), the engine's own table (no
  allocation for the port, `used === 0`), and reopened (`auto on 13.0 PDA`, `Used:13.0`). With the engine
  change removed, three of them fail, so the test is not vacuous.
* `docs/SIMULATION.md` section 6.3 - one **Modelled** row for the rule.

## What this does not settle

* **The cells themselves.** The captures print `0.0` in `Power` and `n/a` in `Device` for a port that supplies
  nothing; this console prints `-` and the reason (`administratively down`). That is the choice
  [show-power-inline-columns.md](show-power-inline-columns.md) records and the row tests pin; the same
  question applies to a port that is merely empty, and it is a separate one.
* **A `link down` cable still powers and bills its device.** `computePoe()` finds the peer through
  `_linkOnPort()`, which does not look at `link.state`, and `setLinkState()` does not recompute the budget
  either. On copper a broken cable carries no PoE either, so the model may be wrong - but "link down" here is
  also the simulator's word for a span that failed between two switches, where no powered device is involved.
  No capture and no vendor sentence in hand separates the two cases, so nothing was changed.
* **The powered device is not flagged `poeUnpowered` while its PSE port is closed.** Physically it is off; in
  this model the link is down at the same time, so no frame and no view can differ. Left alone deliberately.
* **Timing.** The 3850 note does not say how long a box takes to remove power, or how long after reopening a
  PD is detected again. This model is instantaneous in both directions, which is stated here rather than
  guessed at.
