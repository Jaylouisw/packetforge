# An empty OSPF neighbour table: whose fault is it?

**Question (one, narrow).** `show ip ospf neighbor` has no rows. When this console explains that with a
sentence, the sentence has to name a cause that is true. Which end is it? The far one - "nothing on the
other end is running OSPF" - or this box's own port, which may be closed, unplugged, or on a cable that
was pulled with `link down`?

**Verdict: this box first, and the console was blaming the far end.** A router whose port cannot put a
Hello on the wire forms no adjacency no matter what the other end runs; a far router running OSPF with
its cable pulled is not "nothing running OSPF", and saying so sends the operator to the wrong chassis.
This is the same false sentence the refused-link branch was given a reason to stop printing (#1371,
#1403, `research/ospf-segment-adjacency.md`, `research/ospf-timer-mismatch.md`) - it survived in the
branch where the port itself is down, because the engine records no `ospfRejected` entry for a port it
never offered.

## The evidence

| Source | What it says |
| --- | --- |
| [RFC 2328 7.1, *The Hello Protocol*](https://www.rfc-editor.org/rfc/rfc2328#section-7.1) | "Hello packets are sent periodically on all interfaces (including virtual links) in order to establish and maintain neighbor relationships." The Hello is the adjacency's only keepalive and it leaves through the interface, so a port that is closed, unplugged or down sends none - and the adjacency dies regardless of the far end. |
| [RFC 2328 8.2, *Events*](https://www.rfc-editor.org/rfc/rfc2328#section-8.2) | An interface's state (Down, Point-to-Point, Waiting, DR, Backup, DROther) is what decides whether Hellos are sent and received: in Down nothing is transmitted, and the neighbours on that interface go away. |
| [Cisco, *Troubleshoot OSPF Neighbor Problems* (13699-29)](https://www.cisco.com/c/en/us/support/docs/ip/open-shortest-path-first-ospf/13699-29.html) | The troubleshooting order starts at the interface, not at the neighbour: before anything about the far end matters, the port must be up with its line protocol up. The same page names "nothing at all" as one of `show ip ospf neighbor`'s answers and reads it as "this router has not received any 'valid' OSPF HELLOs" - a statement about what arrived here, not about what the far end runs. |
| [research/poe-link-down.md](poe-link-down.md), `engine/cli.js` `_showPowerInline()` | The console's own precedent for the words: a patched-but-down cable reads `link down`, an empty socket reads `nothing plugged in`, a closed port reads `administratively down` - the three states `show interfaces` prints, reused here rather than invented a second time. |

## What was wrong here, measured

Two routers, R1 on `Gi0/0` 10.0.0.1/24 and R2 on 10.0.0.2/24, both OSPF area 0, adjacent:

```
R1>show ip ospf neighbor
Neighbor ID     Pri   State           Dead Time   Address         Interface
2.2.2.2           1   FULL/DR         00:00:40    10.0.0.2        GigabitEthernet0/0

R1>link down l3
Link l3 (R1:Gi0/0 <-> R2:Gi0/0) is now down.

R1>show ip ospf neighbor
% no adjacencies: nothing on the other end of an OSPF interface is running OSPF
```

R2 was running OSPF throughout and the cable was simply not carrying. The same sentence answered a port
the operator closed at the console, and `show ip ospf neighbor Gi0/0` narrowed it to "(nothing on the
other end runs OSPF here)". The named-port form of a port that is *not* in the process hedged with three
guesses at once - "(no address, shutdown, or not an OSPF interface)" - which is the operator's own next
three commands, not a diagnosis.

## What changed

`engine/cli.js`, `_showOspf()`: a helper asks the box, per port, whether it can carry a Hello at all -
`administratively down`, `nothing plugged in`, `link down` - reading the cable the way `show interfaces`
does (`topo.linksFor()`, then `link.state`). The empty table now names every OSPF port and its reason:

```
R1>show ip ospf neighbor
% no adjacencies: no OSPF interface has a neighbour
  Gi0/0: link down
  Gi0/1: nothing on the other end is running OSPF
```

The far-end sentence survives where it is true: a port that can carry a Hello and still hears none gets
it. And when every port is up, the table keeps the single line it has printed since #1371, so nothing
changes for the common lab (`test/show-ospf.test.js`, "An empty neighbour table is not a table").

A closed port is the awkward half: `computeOspf()` drops it from `ospfInterfaces` (its rule is an enabled
port with an address), so the console had no record of it and blamed the far end. The list above is built
from the addressed ports - the engine's own test for "in the process" - with the state read live, which is
why `Gi0/0: administratively down` can appear at all.

One more door to the same lie: with the box's *only* OSPF port closed there is no entry left in
`ospfInterfaces` at all, so the view answered `(no OSPF state has been evaluated yet - run a simulation)`
- to an operator who had just simulated and closed the port. `computeOspf()` now sets `dev.ospfEvaluated`
for every device it walks, and the empty-table branch treats that as evaluated: the answer is the port
list above, not a suggestion to run what has already run. The flag is a fact about the run, not about how
much the run found, which is why it cannot be inferred from the other fields.

The named-port form says the one thing that is true instead of three that might be:

```
R1>show ip ospf neighbor Gi0/0
% no neighbour on Gi0/0: the port is down (link down), so no Hello leaves it
```

## Known, inferred, unresolved

**Known.** A pulled cable and a closed port both empty the neighbour table, and both are conditions of
*this* box's port. `show interfaces` prints `down (link down)` and `administratively down` for them, and
the console now says the same words about the same port.

**Inferred.** That a real box would never print these sentences: it prints nothing at all
(`research/show-ospf-neighbor-empty-output.md`), so the whole explanation is this console's voice and its
job is to be true, not to imitate. The claim being fixed is truthfulness, not vendor fidelity.

**Unresolved.**

* **A closed port disappears from `show ip ospf interface`.** It is dropped by `computeOspf()` rather than
  listed in state `DOWN`, which a real box does print. That is a view of the process, a larger change than
  a sentence, and it is left as a proposal rather than folded into this fix.
* **A far end that is closed rather than unplugged.** `link.state` describes the cable; a far port closed
  at its console leaves the cable up, so this port reads `nothing on the other end is running OSPF` -
  true in effect (nothing on that end answers) but it does not say why.
* **Bridged segments.** A port behind a switch finds its cable, not the segment, so a bridge that drops
  the VLAN the OSPF port is in is reported as an up port with no neighbour. The engine sees the same
  segment (`_ospfSegmentPairs()`), so the adjacency is right; only the explanation is coarser than the
  cause.
