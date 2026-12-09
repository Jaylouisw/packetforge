# Plan: UDP reports the datagram delivered, and nothing was listening

Status: forward plan, no code. Measured on `9e816ce2`, 2026-12-09, with a two-host lab (`generic-pc`
PC1 and PC2 on one `generic-switch`, 10.0.0.0/24) and one `openFlow()` call per case. Closes **no**
open issue - the queue holds zero issues on 2026-12-09. Step 2 changes an answer the HTTP API gives
today (`ok: true` becomes `ok: false`), so it **needs Jay's approval**; nothing here invents a command,
a view or a config key.

## What exists today

| fact | evidence |
|---|---|
| UDP delivery is decided by **arrival at the host**, not by a socket | `engine/simulator.js:4895-4905` - `rec.delivered = true` is the branch's first statement; `flowLib.listensOn()` is never called |
| TCP asks that question ten lines later, and answers with a real packet | `if (!flowLib.listensOn(dev, 'tcp', l4.dstPort))` `engine/simulator.js:4928`; the reason is `connection refused: nothing listening on <ip>:<port>` `:4930`, carried back on an actual RST `:4938-4940` |
| the listener table is the model's own and is per-protocol | `listensOn()` `engine/flow.js:324`; `listenerPorts()` `:280-322`; capability map `SERVICE_PORTS` `:82-86` (http-server -> tcp 80/443, dhcp-server -> udp 67, cli -> tcp 22/23) and `dnsZones` -> udp/tcp 53 `:317-320` |
| the refusal plumbing for a datagram already exists | `openFlow()`'s datagram branch refuses on `!rec.delivered` `engine/simulator.js:4730-4754`, deletes the record and returns `{ok:false, code, reason}` |
| the sentence that plumbing would produce is wrong | `_flowFailure()` `:4551` branches on reset, ACL, no-route, PoE, VLAN, STP, NAT, then falls to `E_UNREACHABLE` / `no response from <ip>:<port>` - there is no branch for a closed port |
| an ICMP error builder is already here | `_icmpErrorTo(dev, inIface, frame, type, code)` `:4333`, used for TTL expiry `:4274` and no-route `:4280`; the source records it and emits `icmp-unreachable` `:4435-4443` |
| the gap is written down twice as deliberate | `engine/flow.js:19-24`, `engine/simulator.js:4462-4465`, `docs/SIMULATION.md:855` |
| and the suite pins the answer | `test/flow.test.js:210` opens a UDP flow to port **53** on a `generic-server` and asserts `ok === true`, `bytesDelivered === 120`, logged at both ends; that box's listeners are tcp 22/23/80/443 and udp 67 (measured) |

Measured, PC1 -> PC2 (PC2 listens on tcp 22 and 23 only):

```
TCP 9999 -> PC2   ok=false code=E_REFUSED  reason="connection refused: nothing listening on 10.0.0.20:9999"
UDP 9999 -> PC2   ok=true  state=open delivered=true bytesDelivered=256 packets=1
UDP 123  -> PC2   ok=true  delivered=true          (nothing listens on 123 anywhere in the catalogue)
sim.flows         flow-1 udp:9999:open | flow-2 udp:123:open
```

Two conversations sit in the flow table as `open`, both of which reached no application, and
`server/index.js:277-283` ships `delivered` and `bytesDelivered` to the browser through every
`GET /flows` (`:415`).

## What is missing or weak, ranked

1. **Arrived is doing two jobs.** A frame reaching a host's NIC and a datagram reaching a socket are
   different events, and this model counts the first as the second - the one place where the answer to
   "did my traffic get through" is invented rather than measured.
2. **The refusal packet is never built**, although `_icmpErrorTo` sits in the same file 560 lines up
   with the ingress, the egress and the reverse route already worked out: a closed port is the one
   refusal in the flow model with no packet behind it.
3. **The fallback sentence would be false.** Flip the check without step 3 and the refusal reads
   `no response from 10.0.0.20:9999`, when the truth is that the far end answered with an ICMP error.
4. **The test asserts the defect**, so any worker reading `flow.test.js` first is told the answer is
   intended - and a test that pins a wrong number is worse than no test, because it argues.
5. **The docs disagree with each other.** `docs/SIMULATION.md:855` lists the missing ICMP as a known
   gap; `test/flow.test.js:210` says the datagram was delivered. One of the two has to go.

## Ordered steps

Each is one PR by one worker.

1. **S - the research note.** `research/udp-port-unreachable.md`: RFC 1122 section 4.1.3.1 (a datagram to
   a closed port must elicit ICMP port unreachable), RFC 1812 section 4.3.2.3 (rate-limited to about
   1/s), the wire shape (type 3, code 3, quoting the IP header and 8 bytes), what IOS/Linux/Windows each
   do, and **whether the model should stay silent for a broadcast or multicast destination** -
   `_icmpErrorTo()` already refuses to answer a broadcast source `:4337`, and DHCP's discover must keep
   leaving no error behind. No code; steps 2-5 cite this note instead of re-deriving it.
2. **S - the listener check, and the error that goes with it. Needs Jay's approval.** In
   `_handleTransport()`'s UDP branch (`:4895`), ask `flowLib.listensOn(dev, 'udp', l4.dstPort)`. On a
   miss: leave `delivered` unset, set `rec.refusedBy = dev.id` and `rec.reason = 'connection refused:
   nothing listening on <ip>:<port>'` - the two fields, and the sentence, the TCP RST path writes at
   `:4929-4931` - and call `_icmpErrorTo(dev, inIface, frame, net.ICMP_DEST_UNREACH, 3)`, which needs no
   new frame builder.
   Nothing else moves: `openFlow()`'s `!rec.delivered` branch already turns that into a refusal, deletes
   the record and returns the 400, so the API keeps its shape and only the verdict changes. A device
   whose `listenerPorts()` is `'any'` (`:291`) keeps delivering.
3. **S - the sentence.** `_flowFailure()` honours `rec.refusedBy` the way it already honours
   `rec.resetBy` (`:4553-4555`), returning `E_REFUSED` with the record's own sentence - the same code
   and the same wording the TCP path writes at `:4930`, so one fact cannot be spelled two ways. The refused
   record's `reason` is what `POST /flows` puts in its 400 body (`server/index.js:1324-1329`).
4. **S - the tests argue the new answer.** `test/flow.test.js:210` moves to udp/67, a real listener on
   that box, keeping every positive UDP assertion (state `open`, one packet, two `flow-data` rows);
   one new case asserts a closed UDP port gives `ok:false, code:'E_REFUSED'`, leaves nothing in
   `sim.flows`, and puts exactly one `icmp-unreachable` with `code: 3` on the source's timeline; one
   case pins `dnsZones` -> udp/53 still delivering, so the fix cannot swallow the positive path. Check
   that `:151`'s `u.mss` assertion (port 53, only the MSS is read) still holds on the refusal result.
5. **S - the docs stop saying it is absent.** `docs/SIMULATION.md:855` loses "no ICMP port-unreachable
   for stray UDP" and names what is there instead; `engine/flow.js:19-24` keeps the congestion-window,
   RTO, SACK and TIME_WAIT list and drops the port-unreachable item; `docs/ARCHITECTURE.md:1671` already
   lists `E_REFUSED` among the flow codes, so it is checked, not edited.

## Risks

- **The `'any'` listener.** `listenerPorts()` returns the string `'any'` for a device that terminates
  everything (`engine/flow.js:291`); a check that forgets it refuses every datagram to that box. Step 2
  tests it, and step 4 keeps a case for it if one exists.
- **Broadcast and multicast.** DHCP's discover is a broadcast and is not a flow, but a caller can still
  open a UDP flow to a broadcast address; `_icmpErrorTo` refuses to answer one, so the refusal must fall
  to a sentence that does not claim an ICMP was sent.
- **A refusal deletes the record** (`:4740`), so a browser listing flows after one sees nothing. That is
  the existing behaviour for TCP and is why the reason rides on the 400 body.
- **Determinism is untouched.** The change is one table lookup and one frame; no clock, no retry, no
  state machine, so `replay-identical.test.js` has nothing new to prove.

## What this plan does not do

No retransmission or RTO (a design decision of its own, adjacent to `docs/plans/flow-visibility.md`), no
`show flows` view (flow-visibility.md owns the slot and the deletion of `rec.stalled`), no ICMP rate
limiting (one datagram, one error), no TCP-side change, and no NTP/DNS/SNMP listener added to the
catalogue - a port nobody serves is exactly the case this plan makes visible.
