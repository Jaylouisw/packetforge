# A cable the PSE can see: `link down`, and what happens to the watts and the bill

**Question (one, narrow).** A PSE port is powering a device and the *cable* goes - `link down`, the
simulator's word for a patch cord that is no longer carrying anything, without deleting the link so both
ports stay plugged. Does the allocation go with it, at the instant it is pulled, so `show power inline` and
the device summary answer for the box in front of the operator? Or does the port keep the watts and the bill
from the last run?

This is the item [poe-power-follows-shutdown.md](poe-power-follows-shutdown.md) left open: "A `link down`
cable still powers and bills its device"; issue #2185. It is the second half of the same question - a port
closed at the console takes its watts with it since #2179, a *pulled cable* did not.

**Verdict: known, and the model was wrong on both halves.** A PSE supplies a port only while the powered
device keeps presenting its maintain power signature, and the vendor names the link as one of the ways that
signature is lost, with a machine-recorded syslog sequence to match. So `computePoe()` now skips a port whose
link states `down`, and `setLinkState()` recomputes the allocation, so the answer moves at the instant the
cable does rather than at the next run.

## The evidence

| Source | What it says |
| --- | --- |
| [Cisco, *Troubleshooting Power over Ethernet (PoE)*, Catalyst 3750-E/3750/3560-E/3560](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst3750/software/troubleshooting/g_power_over_ethernet.html) - "Maintain Power Signature and Disconnect" | MPS is how the switch knows the PD is still there: "As long as a power signature is present, the switch provides PoE." Power is withdrawn when the signature goes: "PoE is typically removed within 500 milliseconds after the switch no longer detects a power signature. All disconnect methods occur at the physical layer." |
| same page - "DC Current MPS and DC Disconnect" | "The switch port removes power if the DC current in the current loop to the powered device is below a specific threshold for 300 to 400 milliseconds. When a powered-up device is disconnected, the current between the switch port receive and send pairs drops to 0." |
| same page - "Ethernet Link MPS and Disconnect" | "If Cisco detection is used, a Cisco PoE switch generally removes PoE from a port if the switch port detects loss of Ethernet link." Then, in the same paragraph, the caveat that bounds this note: "(If IEEE detection is used, DC or AC MPS methods detect disconnects. Power to a device can continue when an MPS signal is present, even if the Ethernet link is down.)" |
| same page - the worked transcript | The vendor's own capture of a phone being unplugged, in order: `%LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet1/0/3, changed state to down`, `%ILPOWER-5-IEEE_DISCONNECT: Interface Gi1/0/3: PD removed`, `%LINK-3-UPDOWN: Interface GigabitEthernet1/0/3, changed state to down`. Plugging it back: `%ILPOWER-7-DETECT ... Power Device detected: IEEE PD`, `%ILPOWER-5-POWER_GRANTED ... Power granted`. The disconnect message is emitted *with* the link going down, which is the pairing this model now makes. |
| [Catalyst 9300 16.6, Interface and Hardware Commands, `show power inline`](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/16-6/command_reference/b_166_9300_cr/b_166_9300_cr_chapter_010001.pdf) | Field table: `Oper` - "off - No PoE is applied"; `Device` - "n/a - ... power is not applied to the PoE port". A socket with nothing detectable out there reads `off`, not `on`. |
| [research/poe-power-follows-shutdown.md](poe-power-follows-shutdown.md) | The administrative-state half: `Admin` keeps the configured mode, `Oper` and the allocation follow the port, and a closed port books nothing. This note is about a cable that is still in its sockets. |

## What is known

* **Power is a current loop, not a data path.** The PSE feeds the PD and watches for the signature; when the
  loop opens the feed stops within a fraction of a second (500 ms typ., DC threshold 300-400 ms). A simulator
  whose finest instant is the operator's has nothing to model between the two.
* **The link is one of the ways the loop opens.** On a patch cable both the data pairs and the power pairs are
  the same four pairs, so pulling the cord does both at once - which is exactly what the vendor syslog shows:
  `PD removed` and `line protocol ... down` at the same moment.
* **The rule is the link's state, not the far end's.** A PD whose own port is administratively closed still
  draws, because the console command closes the data path, not the current loop: "Power to a device can
  continue when an MPS signal is present, even if the Ethernet link is down" (same page). That asymmetry is
  why the engine tests `link.state` and *not* `ifaceStatus()`, where a closed far end reads `peer shut down`
  and a test written against it would take the watts away wrongly.

## What was wrong here, measured

A CX 6000 (370 W budget) with a MikroTik PoE PD on `1/1/1`, the budget computed, then the cable pulled from
the console with `link down` - after the fix:

```
SW1#show power inline
Available:370.0(w) Used:13.0(w) Remaining:357.0(w)
...
1/1/1     auto   on         13.0    PD1

SW1#link down l2
Link l2 (PD1:eth1 <-> SW1:1/1/1) is now down.
Network converges again at 30000 ms.

SW1#show power inline
Available:370.0(w) Used:0.0(w) Remaining:370.0(w)
...
1/1/1     auto   off        -       link down

SW1#link up l2
SW1#show power inline
Available:370.0(w) Used:13.0(w) Remaining:357.0(w)
...
1/1/1     auto   on         13.0    PD1
```

Before the change, the two middle answers both read `on 13.0` and `Used:13.0` - the allocation of the last
run - and the engine's own table still held `{iface: '1/1/1', powered: true, draw: 12.95}`.

Two separate defects, and the test has to catch both:

1. `computePoe()` found the peer through `_linkOnPort()`, which returns the cable whatever state it is in, so
   a down link was powered and billed.
2. `setLinkState()` never re-ran the allocation, so even a correct `computePoe()` would not have been asked.
   This is the same staleness #2179 fixed for a port closed at the console, on the other door.

## What changed

* `engine/simulator.js` `computePoe()` - `if (link.state === 'down') continue;`, with the two vendor
  statements and the field-table consequence in the comment. Only the explicit word `down` skips: a link that
  never stated a state is a cable that is there, and keeps the watts it always had.
* `engine/simulator.js` `setLinkState()` - recomputes the allocation after the tree, so the answer and the
  cable move together, and symmetrically (`link up` powers the PD again).
* `engine/cli.js` `_showPowerInline()` - a port the engine left out because its cable is down now reads
  `auto / off / - / link down` instead of falling through to the far-end sentence ("the far end is not a
  powered device"), which is false when the far end is a powered device with no cable. `link down` is the
  same two words `show interfaces`, `show mac address-table` and `show arp` already print for that state
  (`Device.ifaceStatus()`), and the port keeps its own row rather than being folded into the "nothing plugged
  in" summary - something *is* plugged in.
* `test/show-power-inline.test.js` - eight assertions: powered, pulled (`auto off - link down`, `Used:0.0`,
  no entry in the engine's table), restored; plus the asymmetry - a PD whose own port is closed on a live
  cable still draws 12.95 W and the socket still says `on`. With `engine/` reverted, three of them fail.
* `docs/SIMULATION.md` 6.3 - one **Modelled** row for the cable rule, beside the administrative-state row.

## What this does not settle

* **The cells for a port that supplies nothing.** The vendor prints `0.0` in `Power` and `n/a` in `Device`;
  this console prints `-` and a reason. That is the choice [show-power-inline-columns.md](show-power-inline-columns.md)
  records for every empty port, and the cable case inherits it rather than deciding it again.
* **IEEE detection with MPS present and the link down.** The 3750 page says power "can continue" there. It is
  a real corner - a PD that draws current but never brings the data link up - and this model cannot represent
  it: one `state` bit carries both the frames and the current loop. Pulling a cable in this model means
  "nothing is carried", which is the case the vendor's link-MPS rule covers, and that is the rule implemented.
  Separating the two would need a per-link current-loop flag, which no vendor document gives a default for.
* **The 300-400 ms / 500 ms window.** Modelled as instantaneous, like every other L1 event here. Stated, not
  guessed at.
* **`poeUnpowered` on the PD of a down cable.** Physically the device is off, but its link is down at the same
  time so no frame and no view can differ; flagging it would only change which reason a failed ping reports.
  Left alone, for the same reason the closed-port case was.
