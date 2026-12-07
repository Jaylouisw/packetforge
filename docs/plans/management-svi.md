# Plan: 1,314 bridging models cannot be given an address, so `ip default-gateway` is inert and `ping` blames a down port

Status: forward plan, no code. Measured on `3199f6eb`, 2026-12-07, on a `C2960X-24TS-L` and a
`generic-switch` driven through `CliSession`. Closes **no** open issue - the tracker holds zero. Step 1 is
one new interface object and **needs Jay's approval**; steps 3-5 and 7 repair surfaces that already exist;
step 6 is the SVI half of `docs/plans/acl-binding-path.md` step 7, which is fenced there as "needs Jay" and
is not re-decided here. Scope: `engine/device.js` (one factory, one predicate), `engine/cli.js` (the name
door, the printer, four views, `_help()`), one new suite, three extended suites, `docs/CLI.md`,
`docs/SIMULATION.md` section 5.3.

Distinct from `research/vlan-on-a-router.md` (what `show vlan` prints on a box that does not bridge -
settled) and from `docs/plans/capability-vocabulary.md` (which token gates `access-list`). This plan is
about the one interface kind the catalogue has no object for.

## What exists today

| fact | evidence |
|---|---|
| the name layer already knows the word | `ifaceName.displayName('Vl10') === 'Vlan10'`, pinned at `test/interface-brief-name-spelling.test.js:133` |
| the brief table already has a capture of a switch SVI | `test/interface-brief-address-cell.test.js:17` quotes `Vlan1 172.20.135.202 YES NVRAM up up` as the shape to reach |
| the ARP view already spells the interface `Vlan1` | `test/show-arp-local-address.test.js:81` |
| the L2 default-gateway view exists | `Device.getRoutes()` pushes the `S 0.0.0.0/0 ... iface '-'` row only while `!isL3()` (`engine/device.js:1466`); the printer writes `ip default-gateway` (`engine/cli.js:9832`) |
| no interface object exists | `interface Vlan1` / `interface vlan 10` answer `% Interface not found: ...` (`engine/cli.js:2241`) - the *port-name* refusal, not a capability sentence |
| a subinterface is the only created interface | `Device.addSubinterface()` (`engine/device.js:344`), opened by the dotted-name branch (`engine/cli.js:2226-2239`) |
| 1,314 of 2,358 catalogue specs declare `l2-forward` | counted from `loadCatalog()` this run; `Device.isL2()` is `engine/device.js:735` |
| port state is decided in one place | `Device.ifaceStatus()` (`engine/device.js:~490`), which asks `inactiveVlan()` (`:448`) before the cable tests |
| `show vlan` builds its Ports cell from every interface | `engine/cli.js:8714-8734`; a port with no `switchport` config is an untagged member of VLAN 1 (`classifyEgress(null, 1)` returns `{action:'untagged', vid:1}`, `engine/vlan.js:502`) |

Measured, this branch - `C2960X-24TS-L`, `Gi1/0/1` cabled to a PC that is up:

```
sw1(config)#interface Vlan1
% Interface not found: Vlan1
sw1(config)#interface vlan 10
% Interface not found: vlan 10
sw1#show interfaces Vlan1
% No interface Vlan1 on Catalyst 2960X-24TS-L-sw1
sw1(config)#ip default-gateway 10.0.0.1
Default gateway: 10.0.0.1
sw1#show ip route
Default gateway is 10.0.0.1
Host               Gateway           Last Use    Total Uses  Interface
ICMP redirect cache is empty
sw1#ping 10.0.0.1
Success rate is 0 percent (0/5)
% Echoes lost: 5 drops (egress interface down x5)
```

The last line is the one that costs an operator an hour: the egress port is up and carrying, and the real
reason is that the box has no address to source the echo from.

## What is missing, ranked

1. **The object.** A bridging device has no L3 door at all: no management address, no ARP of its own, no
   reply to a ping, no source for any flow it originates. The refusal names a typo instead of the gap.
2. **Autostate.** On IOS the SVI is up when its VLAN exists *and* a port in it is forwarding, and down when
   the VLAN is absent or nobody is up in it. Nothing computes this; `ifaceStatus()` has no branch for it.
3. **The printer.** `show running-config` never writes a `Vlan<N>` block, so even a hand-built object could
   not be replayed. `addSubinterface` shows the shape (`engine/device.js:344`); the printer does not know it.
4. **The receipt.** `egress interface down` for a box with no address (above) - the same class as `#1431`'s
   two answers to one question.
5. **The binding.** `ip access-group` on an SVI (the ingress a bridged frame actually has) is unreachable
   until 1-2 exist - `acl-binding-path.md` step 7.

## Ordered steps

1. **M - the object (needs Jay).** `Device.addVlanInterface(id)` on the `addSubinterface` pattern
   (`engine/device.js:344`): `{name: 'Vlan'+id, type: 'vlan', vlanId: id}`, enabled, no MAC of its own. The
   door at `engine/cli.js:2221` gains a `vlan <digits>` branch *before* `resolvePortName`, so `Vlan1` and
   `vlan 1` both land on it, digits-only by the rule at `engine/cli.js:84` and 1..4094 by `_vlanIdRefusal`
   (`engine/cli.js:1595`). On a box that is not `isL2()`, keep today's refusal and pin it (routers stay
   subinterface-only). `no interface Vlan<N>` deletes it through the existing non-physical branch
   (`engine/cli.js:2180`); `no vlan <N>` deletes the SVI too, in one receipt. Decide there, not later,
   whether a VLAN whose SVI holds an address may be deleted.
2. **M - autostate.** One branch in `ifaceStatus()` beside the `inactiveVlan()` test (`engine/device.js:515`):
   up iff the VLAN is in the database and some member port's status is up and its STP state forwards;
   otherwise `down/down` with `reason: 'VLAN 10 has no forwarding port'` or `'VLAN 10 does not exist'`; an
   administrative shutdown overrides both. The predicate takes the topology, as its neighbours in that
   function do.
3. **S - the printer.** `interface Vlan<N>` blocks in ascending id, after the `vlan` database lines and before
   the physical blocks, carrying `ip address` when set - and an administrative shutdown line when the port is
   down - and nothing at all when neither is. Every hidden decision (order, no `no shutdown` line, no empty
   block) lands in `test/config-roundtrip.test.js` as a new switch fixture.
4. **S - the views.** `show ip interface brief` (`briefLine`, `engine/cli.js:471`), `show interfaces
   Vlan<N>` and `show ip interface Vlan<N>` gain the row; `orderWithChildren` (`engine/cli.js:836`) has no
   rule for a VLAN interface, so the position is decided once and pinned. `show vlan`'s Ports cell must not
   list it (see Risks).
5. **S - the source and the receipt.** A ping sourced from the SVI uses that address, `show arp` names
   `Vlan1`, and a box with no address answers `% Echoes lost: 5 drops (no IP address on this device x5)`
   instead of `egress interface down`. The wording is a data-plane change in `_lastDiscard()`'s ranking.
6. **M - the binding.** Fold the SVI into the ACL resolver as the bridged ingress - `acl-binding-path.md`
   step 7, whose fence this plan now satisfies. Land only after 1-2: a binding on an interface that can never
   come up is the failure that plan exists to prevent.
7. **S - docs and the census.** `docs/CLI.md` (the `interface` name grammar and the refusal table),
   `docs/SIMULATION.md` section 5.3, `IFACE_WORDS` (`engine/cli.js:300`) if `Vlan` needs to be a head word
   there, the help-completeness counts, and the sentence a router still prints.

## Risks and test strategy

- **1,314 models' output.** The stanza prints only when the SVI exists, so no existing lab's
  `show running-config` moves. The factory `interface Vlan1` stanza is *not* in this plan (below): it would
  change every switch's config at once and needs its own decision.
- **Phantom membership is the sharp edge.** `show vlan`'s cell loop (`engine/cli.js:8714`) treats an
  interface with no `switchport` config as an untagged member of VLAN 1 (`engine/vlan.js:502`), so a new
  object appears in VLAN 1's Ports cell the moment it is created. Exclude by `type === 'vlan'`, and assert
  `show vlan brief` is byte-identical before and after `interface Vlan1`.
- **`no vlan` becomes destructive to an address.** Today deleting a VLAN only deactivates ports
  (`test/vlan-delete-leaves-port-inactive.test.js`). An SVI holding `10.30.0.1/24` is a different
  consequence, and step 1 must choose refusal or a receipt that names the address.
- **Autostate vs spanning tree.** A member port blocked by STP must not raise the SVI; the tie-breaks are
  already pinned (`test/stp-root-port-tiebreak.test.js`). A port in the VLAN with the cable up is *not*
  enough - that is the bug this would introduce if the predicate stopped at link state.
- **Test strategy.** A new `test/svi-interface.test.js`: create/refuse/no-form matrix across {VLAN exists and
  a member is up, VLAN exists and no member is up, VLAN missing, member administratively down, member
  STP-blocked, SVI down}, the number slot (`10abc`, `0`, `4095`), the router refusal, and `show vlan`
  unchanged. Plus the three extended suites named in steps 3-5 and the byte-pinned roundtrip. Then replay
  the transcript at the top: `interface Vlan1`, `ip address`, `ping` the gateway - it must echo.

## Intentionally out of scope

- **The factory `interface Vlan1` (needs Jay).** Every Catalyst prints one before anybody types; adding it
  changes `show running-config` and `show ip interface brief` for 1,314 models and every byte-pinned test in
  one commit. `research/svi-vlan1-default-state.md` records why the cells cannot be settled from the
  captures in hand (`administratively down down` on the 9200/9300 references, `down down` on a 6500,
  `unset` vs `NVRAM`).
- `vlan database` ... `apply` (classic-IOS privileged grammar) and `show vlan-switch` -
  `research/vlan-on-a-router.md`.
- Router SVIs, `interface BVI`, and out-of-band `MGMT` ports: routers keep subinterfaces
  (`engine/cli.js:2226`).
- Any `engine/vlan.js` change: membership, ranges and the reserved rows are settled and untouched.
