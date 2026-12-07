# Plan: an access-list binding is only a guard where something evaluates it

Status: **fixed for VLAN interfaces** (#1517, #1612). Open: one resolver for both directions
(step 3), a console marker for a binding nothing consults (step 4), the counter half of the
guard test (step 5), the parent `out` list a subinterface binding replaces (item 6), and the
SVI (step 7, needs Jay).

Touches `engine/simulator.js`, `engine/cli.js`, `test/`, `docs/SIMULATION.md` §5.3, `docs/CLI.md`.
Distinct from `docs/plans/capability-vocabulary.md`: that plan decides which capability token gates
`access-list`; this one is about a binding that is accepted, printed, saved — and consulted by nobody.

## What was wrong, measured on `7e89f959` (2026-11-16)

Bindings are one map, `dev.aclBindings[ifaceName][dir]`: initialised at `engine/device.js:318`,
saved at `:1761`, restored at `:1854`. `ip access-group` writes it at `engine/cli.js:5393-5395`
after exactly two checks — the direction is `in|out`, and the list exists. Nothing checked that
the named interface was one whose traffic is ever tested.

Evaluation then had exactly two call sites, and both were keyed by a **physical** interface name.
Ingress asked `_aclCheck(dev, inIface, 'in', f)` with `peer.iface`, a port at the end of a cable;
egress asked `port.name` after rewriting the subinterface to its parent, under the comment
"Outbound access list is evaluated on the physical port". `_aclCheck()` returns `permit` when the
key is absent, so a binding on any other name was neither a refused command nor a filter — a
string in a map that two lookups could never produce.

Lab: `generic-pc` — access port VLAN 10 on `generic-switch` — trunk — `generic-router Gi0/0`, with
subinterface `Gi0/0.10` at `10.0.1.1/24`.

| step | result before #1612 |
|---|---|
| ping pc to 10.0.1.1, no ACL | `success: true` |
| `access-list 101 deny ip any any`, then `interface Gi0/0.10` `ip access-group 101 in` | console `Interface Gi0/0.10: access list 101 applied in`; `bindings {"Gi0/0.10":{"in":101}}` |
| ping pc to 10.0.1.1 again | **`success: true`**, 0 `acl-deny` events |
| same list bound `in` on physical `Gi0/0` instead | `success: false`, 4 `acl-deny` events |
| `show access-lists` | `applied IN on Gi0/0.10` beside `counters: no packet has been tested against this list` |

Also measured then: `interface Vlan20` answers `% Interface not found: Vlan20` on a Catalyst 2960, a
`generic-l3-switch` and a router. That is still true today (step 7): no code creates a `Vlan<N>`
interface, so #1517's transcript cannot be reproduced as written.

## What #1612 landed

`d6f3c61e` — "A list bound to a VLAN interface is evaluated, in both directions (#1517)".

- **Ingress.** `_vlanIfaceName()` (`engine/simulator.js:3298`) returns the subinterface of the
  arriving port whose `encapVid` equals the frame's `vid` (`Device.subinterfacesOf()`,
  `engine/device.js:382`). `_processFrame()` asks the port first (`:3788`) and then that
  interface, only when a list is bound there (`:3796-3798`); a denial names the interface whose
  list denied. Both lists are asked in turn when both are bound.
- **Egress.** `_emitFrame()` names the subinterface when it has an `out` binding and falls back to
  the port otherwise (`:3536-3537`). This is one list, not two: with a list on both the subinterface
  and its parent, the child's is the only one evaluated — measured in item 6 below.
- **Guard test.** `test/acl-vlan-interface.test.js`, 25 checks: `in` and `out` on the VLAN
  interface deny; an `in` list on VLAN 10 does not police VLAN 20; a permit list denies nothing;
  a flow names the interface that refused it; `show interfaces Gi0/0.10` counts the drop;
  `running-config` prints the binding inside the subinterface block; a list on the physical port
  still refuses what it refused.
- **Docs.** `docs/SIMULATION.md` §5.3 now spells out both doors (rewritten with the ACL rows in
  #2395), and `docs/CLI.md` no longer credits `ip access-group` with a refusal it does not make
  (#1869).

## What is still open

3. **One resolver for both directions.** Not done: ingress uses `_vlanIfaceName()` and egress an
   inline `_aclBound()` test (`engine/simulator.js:3285`), so the two orders — inbound port then
   VLAN interface, outbound the subinterface or the port — live in two places and can drift.
   `_aclTargets()` does not exist.
4. **Console truthfulness.** Not done: `show access-lists` prints `applied IN on <name>` for every
   key in `dev.aclBindings` (`engine/cli.js:8453-8455`) without asking whether the resolver can
   ever produce that name. The next interface kind that can be bound but never resolved would read
   as applied, and be inert, exactly as this one did.
5. **Counter check.** Not done: no test reads `dev.aclHits` at all, so "one packet, one hit per
   list, never two" is unasserted even though every evaluation is tallied in `_aclCheck()`
   (`engine/simulator.js:3325`, `_countAclHit()` at `:3335`).
6. **The parent's `out` list is replaced, not added to.** Step 2 asked that a subinterface list be
   tested "while the parent's own list is still tested"; `aclOutName` picks one name. Measured on
   `d436da0a`: with `ip access-group 105 out` (deny) on `Gi0/0` and `ip access-group 106 out`
   (permit) on `Gi0/0.20`, a ping from VLAN 10 to VLAN 20 succeeds with zero `acl-deny` events —
   the port policy is skipped whenever the subinterface has a list. With `Gi0/0.20` unbound the
   same ping is denied by 105 on `Gi0/0`. Whether a child list should chain after or override the
   port's is a question this engine has not decided; until it does, the console should not let a
   port policy be silently bypassed.
7. **SVI — needs Jay's approval.** `interface Vlan<N>` as an L3 interface bound to a VLAN, which is
   what #1517's title asks for; the resolver would have to include it, because a bridged frame on a
   switch has no other logical ingress. Measured today: `interface Vlan20` on `generic-router`
   answers `% Interface not found: Vlan20`. If declined, retitle #1517 to the subinterface defect,
   which is fixed.

## Ordered steps

| # | step | state |
|---|---|---|
| 1 | Ingress resolution and evaluation on the VLAN interface. | landed (`d6f3c61e`) |
| 2 | Egress resolution in `_emitFrame()`. | landed for the subinterface; the parent list is replaced (item 6) |
| 3 | One resolver (`_aclTargets(dev, portName, vid)`) used by both directions, with the order written where the code reads it. | open |
| 4 | Mark a binding the resolver cannot produce `(no evaluation path)` in `show access-lists` and `show running-config`. | open |
| 5 | Guard test over the interface kinds, both directions, plus one hit per list. | both directions landed (`test/acl-vlan-interface.test.js`); counter assertion open |
| 6 | Docs: the §5.3 row, the precedence sentence, the `ip access-group` refusal in `docs/CLI.md`. | landed (#2395, #1869); §5.3's line pointers have slid again and need re-pointing |
| 7 | SVI. | open, needs Jay |

## Risks

- **Precedence is a claim, not a measurement.** Inbound asks the port then the VLAN interface, so
  two lists in the same direction can both be right; outbound asks one. No test binds a list on
  both a port and its subinterface in the same direction and asserts the order, so a reordering
  would be silent except for which name an `acl-deny` carries.
- **Failing closed by accident.** A resolver that denied when the *parent* had no list would break
  every existing ACL lab; `test/acl-data.test.js` and `test/counters-agreement.test.js` are the
  regression net, and `_aclBound()` keeps an unbound direction a permit.
- **Untagged and native-VLAN frames.** `_vlanIfaceName()` matches `encapVid === vid` only and falls
  back to the port when nothing matches, so an untagged frame cannot resolve to a subinterface by
  accident.
- **Scope creep into the SVI.** Step 7 is a feature and is fenced as one.

## Test strategy

`test/acl-vlan-interface.test.js` builds its own lab, so it does not depend on a catalogue change;
`test/acl-data.test.js` stays the physical-port suite and passes untouched. A counter assertion
(item 5) belongs in the same file: one packet, one list, one hit. Run `npm test`, then
`node scripts/check-doc-citations.js` after touching any `Where` cell — the §5.3 row is exactly the
kind of citation that has already rotted twice.

## Deliberately left out

- IPv6 ACLs, `established`/reflexive matching, time-ranges and logging: absent today
  (`docs/SIMULATION.md` §5.3) and not needed to make an existing binding honest.
- Whether `access-list` should be gated on the `firewall` capability — that is
  `docs/plans/capability-vocabulary.md` step 5; answering it twice would create two answers.
- ACLs on a LAG logical port, `match ip address` for BGP route maps (`docs/BGP-POLICY.md:733`), and
  any change to `engine/acl.js` parsing.
