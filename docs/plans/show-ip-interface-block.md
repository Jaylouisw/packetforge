# Plan: `show ip interface` answers with the hardware block, and the IP block a Cisco box prints has nowhere to live

Status: forward plan, no code. Measured on `810fc239`, 2026-12-06. Closes **no** open issue — the queue is empty
(`gh issue list --state open --repo jaylouisw/packetforge` returns `[]`). Every step below is read-only: not one of
them changes a packet's fate, which is why none of them needs a decision from Jay. Scope: `engine/cli.js`,
`docs/CLI.md`, `docs/SIMULATION.md`, `research/show-ip-interface-port-form.md`, and the three tests that pin today's
alias.

This is the plan `docs/plans/mtu-and-fragmentation.md:129` names and parks: "A full `show ip interface`, which does
not exist and is its own plan." It is distinct from `docs/plans/ipv6-visibility.md` (the `brief` address cell) and
from `docs/plans/capability-vocabulary.md` (which tokens have a reader). This one is the block itself.

## What exists today

| fact | evidence |
|---|---|
| the view is an **alias**, not a printer | `SHOW_IP_BARE_ALIASES = { interface: 'interfaces' }` (`engine/cli.js:1006`), applied in `_showIpRedirect()` (`:7266`): a port name or any non-`brief` tail is rewritten to the `interfaces` door (`:7274-7282`) |
| measured, ASR 1001-X with `Gi0/0/0` on 10.0.0.1/24 | `show ip interface Gi0/0/0` answers `Gi0/0/0 (ethernet, 1G), MAC ...` / `status: down (no cable), protocol: down` / `ip: 10.0.0.1/24` / `0 packets input, 0 bytes` — the hardware block, counters and all. No `Internet address is`, no `Broadcast address is`, no MTU, no ACL line |
| measured, Catalyst2960 | bare `show ip interface` prints one hardware block per data port, the same words |
| the block a box prints, line by line | `research/show-ip-interface-port-form.md:35-49`: `Internet address is`, `Broadcast address is`, `Address determined by ...`, `MTU is ... bytes`, `Helper address is not set`, `Directed broadcast forwarding is ...`, `Outgoing access list is ..., Inbound access list is ...`, `Proxy ARP is enabled`, `Security level is default`, `Split horizon is enabled`, the ICMP lines |
| the repo's own verdict on that list | same file, `:47-49`: "This console keeps state for the address, the mask and the ACL bound in each direction; it keeps none for MTU, helper address, directed-broadcast forwarding, proxy ARP, split horizon, ICMP policy, or the switching paths" — the MTU half of that sentence is stale, see the row below |
| the state four of those lines need already exists | address/mask: `iface.ip`, `iface.mask`; broadcast: `net.broadcastOf()` (`engine/net.js:83`), today called only by `ip address` validation (`engine/cli.js:2745`, `:2789`, `:2796`); MTU: `this.mtu = 1500` (`engine/device.js:126`), read only by `Simulator.pathMtu()`; ACL binding: `dev.aclBindings[iface] = { in, out }` (`engine/cli.js:4892`) |
| and each is printed somewhere else | MTU: nowhere. ACL binding: only `show running-config` (`:9053-9054`) and from the ACL's own side (`applied IN on Gi0/0`, `:7935`) — never from the port's side |
| DHCP provenance is stored | `i.dhcp` (`engine/cli.js:8742`) already marks the address `(dhcp)` in the hardware block |
| the words a heading needs exist | `Device.ifaceStatus()` (`engine/device.js:490-493`) returns `up` / `down` / `administratively down` plus `protocol`, and inherits on a subinterface (`:494-511`) |
| the docs say the block is not modelled | `docs/CLI.md:26` — "since no separate IP-characteristics block is modelled" |
| the command for a proxy ARP is refused | `ip proxy-arp` and `no ip proxy-arp` answer `% Unrecognized interface command` (measured); `research/proxy-arp-default.md` records the per-family defaults and why nothing moved |
| what the block would sit beside | `_handleArp()` (`engine/simulator.js:4295-4327`) answers only `dev.ownsIpOn(...)`, so silence for a target on another subnet is the model's default |

## What is missing or weak, ranked

1. **The command answers with another command's output.** An operator who types the IOS view gets a socket's MAC,
   peer and counters under a command that promised usability status — and nothing in the answer says it is a
   different view. A refusal would teach more than this does.
2. **The broadcast address is computable and printed nowhere.** `broadcastOf()` exists and only ever validates.
3. **The MTU is a field with no reader an operator can reach.** `pathMtu()` prices a path nobody can inspect.
4. **A port's ACL binding is invisible from the port.** "Is this port filtered?" needs `show running-config`.
5. **Proxy ARP is absent, so its line is too** — and that line is the most quoted line of the block
   (`research/proxy-arp-default.md:35-47`).

## Ordered steps

| # | step | size | depends on |
|---|---|---|---|
| 1 | **A printer, not an alias.** Add `_ipInterfaceBlock(dev, iface)` in `engine/cli.js`: heading `<name> is <status>, line protocol is <protocol>` from `ifaceStatus()`; `Internet address is <ip>/<len>`, or `Internet protocol processing disabled` on a port with no address; `Broadcast address is <net.broadcastOf()>`, or `255.255.255.255` when there is no address; `Address determined by DHCP` when `i.dhcp`; `MTU is <iface.mtu> bytes`. Point `show ip interface [<port>]` at it — by deleting the `interface` entry from `SHOW_IP_BARE_ALIASES` and giving the view its own door in `_show()`, not by shadowing it — so the alias path cannot answer first. `show interfaces` and `show ip interface brief` stay byte-identical. Rewrite the three pins that assert today's identity: `test/show-ip-spellings.test.js:114`, `test/show-ip-interface-port-form.test.js:52-60`, `test/show-tail-abbreviation.test.js:125` | S | — |
| 2 | **The ACL pair, in the block's own order**: `Outgoing access list is not set` / `Outgoing access list is <n>`, then `Inbound access list is not set` / `Inbound access list is <n>`, read from `dev.aclBindings[iface.name]`; a port bound in one direction prints one number and one `not set`. Record in the research note that the box's `Inbound` line carries two spaces in the captures in hand and this console prints one until a capture settles it — or refuse the two lines entirely rather than guess | S | 1 |
| 3 | **Answer the tail in the view's own words.** `show ip interface <port> helper` (and every other word this block cannot answer) replies with the view's sentence naming what a box prints and this console does not hold — helper address, directed-broadcast forwarding, proxy ARP, split horizon, ICMP policy, the switching paths — instead of falling through to the `interfaces` view's per-word table. `?` after the port lists the same words | S | 1 |
| 4 | **Docs.** `docs/CLI.md:26` stops saying the block is not modelled and describes the lines it prints; `docs/SIMULATION.md` §3.2 keeps proxy ARP under **Absent** and says the block prints its absence as nothing; `research/show-ip-interface-port-form.md` "What remains unresolved" drops the block and keeps the two-token port spelling | S | 1-3 |

## Risks

* **165 lines of test mention this command** (`grep -rn "show ip interface" test/*.test.js`); 147 of them are
  `brief`. `brief` must come out byte-identical — it is the view forty suites use as a fixture.
* **The alias is the dispatch.** If `SHOW_IP_BARE_ALIASES.interface` survives, `_showIpRedirect()` keeps answering
  before the new door and the printer is dead code the tests will not catch, because the old answers still match.
* **The heading must read `ifaceStatus()`, not `enabled`.** A subinterface's status is inherited from its parent
  (`engine/device.js:494-511`); reading the flag would print `is up` for a port whose parent is shut.
* **Invented lines are the failure mode this tree punishes.** Helper address, directed-broadcast, split horizon and
  the ICMP policy have no state; printing a plausible default would be indistinguishable from a modelled fact, and
  `show ip interface` is exactly where a reader goes to check.
* **Console sockets are lines, not interfaces** (`isConsoleLine`, `engine/cli.js:8669`): the bare view must skip
  them, as `brief` does, or the block gives an RS-232 socket an IP status.

## Test strategy

New `test/show-ip-interface-block.test.js`: heading for a cabled, a shut and a cable-less port; broadcast for /24,
/30, /31 and /32; a port with no address (`Internet protocol processing disabled`, `255.255.255.255`); a DHCP
address; MTU; an ACL bound in one direction, both, neither; the bare view lists every data port once and no console
socket, in the order `show ip interface brief` prints; an unknown port keeps the missing-port sentence. Then the
three rewrites above, `node scripts/syntax-check.js`, and `npm test` — `engine/cli.js` is the most-shared file in
the tree, and `test/help-completeness.test.js` fails when a mechanism is enumerated without a reader.

## Deliberately left out

**Proxy ARP itself** — the command, the data-plane answer in `_handleArp()`, and the per-family default. That is a
routing behaviour, not a view, and `research/proxy-arp-default.md` shows the default is contradictory across the
vendor's own pages; it is **needs Jay's approval** and its own plan. `ip mtu` and the fragmentation model belong to
`docs/plans/mtu-and-fragmentation.md`; this plan only prints whatever value that one lands. Split horizon, ICMP
policy, security level and the switching paths are out because they have no state; the two-token port spelling
(`show ip interface fastEthernet 0/1`) is out because it is a port-name-parser decision, recorded in the research
note.
