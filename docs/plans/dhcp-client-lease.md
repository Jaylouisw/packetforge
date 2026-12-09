# Plan: the host holds a lease, and no console can print it

Status: forward plan, no code. Measured on `db505461`, 2026-12-09. Closes no open issue - the queue holds
**0 open issues** at 2026-12-09T06:37Z. Steps 2-4 read state the exchange already produces and reuse sentences
this file already prints; step 5 changes a published payload and is **needs Jay's approval**.

`docs/CLI.md:2407-2413` already tells the server half of this story: pools and leases were modelled end to end and
"nothing could read it" until `show ip dhcp` existed. The client half never got that page. A host configured
with `ip address dhcp` ends up holding a plain object with **nine facts** in it, and the only one any surface
prints is the address:

```
h1# show interfaces eth0
eth0 (ethernet, 1G), MAC 0200.0000.0200
  status: up, protocol: up
  ip: 10.1.0.2/24 (dhcp)
h1# show dhcp lease        -> % Invalid show command: dhcp lease
h1# show dhcp ?            -> % Invalid show command: dhcp ?
h1# show ip dhcp lease     -> % This device is not a DHCP server (no "ip dhcp pool" configured)
```

That last line is the measured shape of the problem: the natural question about a client is answered with a
fact about a role the box does not have.

## What exists today

| fact | evidence |
|---|---|
| the lease, with everything an operator wants | `{ip, mask, gateway, dns[], server, pool, leaseSec, client, iface, mac}` built at `engine/simulator.js:1501-1509` |
| where it goes | `clientIface.dhcpLease = result.lease` `engine/simulator.js:1363`, beside `ip`/`mask` on the same port (`:1361-1362`) |
| and nothing reads it | `grep -rn "dhcpLease" engine/ server/ web/` returns **one** line - that write. The only four readers are tests: `test/dhcp-in-path.test.js:92-94`, `test/dhcp-bindings.test.js:160`, `test/dhcp-pool-line-ends-at-its-value.test.js:198`, `test/dhcp-range-is-optional.test.js:96` |
| the one field the model *does* use | `dev.dhcpGateway` (`engine/device.js:259`), read by default-route selection (`:1185-1186`) and by the `S 0.0.0.0/0` row (`:1471-1472`) - a leased router has to reach the route table |
| a test that calls the rest a promise | `test/dhcp-in-path.test.js:93` asserts the gateway was kept "so `show` can report the gateway" |
| what the console prints of the method | `(dhcp)` suffix `engine/cli.js:10334`; `DHCP` in `show ip interface brief`'s Method column (`docs/CLI.md:1327`) |
| no `dhcp` view word | `SHOW_VIEW_WORDS` `engine/cli.js:222-236` (14 words, no `dhcp`); `SHOW_VIEW_TAILS` `:1271` is `{mac, power}` |
| `lease` already means the server's table | `_showDhcp()` `engine/cli.js:7576` accepts `lease|leases` as a synonym of `binding` (`:7595`), and answers `% This device is not a DHCP server` at `:7597` |
| the server half was published, the client half not | `dhcpLeases: d.config.dhcpPools.length ? sim.dhcpBindings(d.id) : []` `server/index.js:406-408`, whose own comment says "the two halves of one fact, only one published" (#1429, #1433) |
| the clock exists, but not on the client's copy | `ack.expiresStep` `engine/dhcp.js:766`; the server table carries it (`leaseTable` `:933-956`); the lease at `:1503` does not copy it |
| no clock is a sentence this file already has | `_dhcpNowSec()` `engine/simulator.js:1388` returns null unless a run pinned an instant; `show ip dhcp binding` says so at `engine/cli.js:7664` |

Measured on a two-hop lab (r1 pool `LAN` on 10.1.0.0/24, `default-router 10.1.0.1`, `dns-server 8.8.8.8`,
`lease 0 12 0`; h1 `ip address dhcp`; one `ping 10.1.0.1`): `show interfaces eth0` prints `10.1.0.2/24 (dhcp)`
and `h1.interfaces.get('eth0').dhcpLease` is

```
{ ip: '10.1.0.2', mask: '255.255.255.0', gateway: '10.1.0.1', dns: ['8.8.8.8'],
  server: '10.1.0.1', pool: 'LAN', leaseSec: 43200, client: 'h1', iface: 'eth0',
  mac: '02:00:00:00:02:00' }
```

`'expiresStep' in lease` is `false`: the object carries the lease's length and not the instant it was granted.

## What is missing, ranked

1. **The parameters you debug with have no reader.** A host with an address and no connectivity is a gateway
   or a DNS question, and the gateway, the DNS list, the server and the pool are stored, used for routing, and
   printed nowhere. `mask` is visible only as the `/24` the address carries.
2. **`show dhcp lease` is not a word here.** Every other client-visible outcome in this repo has a view; the
   one thing a DHCP client *is* does not.
3. **`show ip dhcp lease` denies the client exists** (`engine/cli.js:7597`): true about the server role, and an
   answer to a question nobody asked. This console's rule elsewhere is to name the view that does answer.
4. **The client's copy has no expiry**, so the two halves can only disagree: the server computes
   `remainingSec`/`state` from `expiresStep` (`engine/dhcp.js:945-956`), while the client holds a `leaseSec`
   with no instant to count from - any view written against it would invent a second clock rule.
5. **The payload publishes `[]` for a client by construction** (`server/index.js:407`), so a browser can see
   the server's side of a lease and never the client's - the asymmetry #1429 fixed in the other direction.

## Steps

**1. S - capture the vendor's block first (`research/dhcp-client-lease.md`).** The `show dhcp lease` field
list, its `Temp addr:` / `IP address:` shape, `show dhcp ?`, and the sentence a client prints with `ip address
dhcp` configured and no lease yet. No code: `engine/cli.js` treats a `show` word as a promise, and this repo
does not print a body it has no capture for (the rule `research/clear-counters-wording.md` followed).
Everything in steps 2-4 that the capture contradicts, the capture wins.

**2. S - engine: put the clock on the client's copy, and give it one reader.** Copy the instant the ACK
already carries (`expiresStep: ack.expiresStep`, `engine/dhcp.js:766`) into the lease at
`engine/simulator.js:1503`. Lift the remaining/state arithmetic out of `leaseTable` (`engine/dhcp.js:945-956`)
into `leaseStatus(lease, nowSec)` and call it from **both** the table and the new reader, so there is one clock
rule and not two. Add `Simulator.dhcpClientLease(devId, port)` beside `dhcpBindings()` (`:1403`), returning the
copy plus `remainingSec`/`state`, and `null` when the port is not a client. No console change, no new state.

**3. S - console: `show dhcp lease [<port>]`.** `{ word: 'dhcp', spellings: ['dhcp'] }` in `SHOW_VIEW_WORDS`
(`engine/cli.js:222`), `dhcp: 'lease'` in `SHOW_VIEW_TAILS` (`:1271`) so the bare word answers "incomplete
command" naming `lease` rather than "invalid", a `_showDhcpClient()` beside `_showDhcp()` (`:7576`) printing
the step-1 body from step 2's reader, one `_help()` row (`:10985`) and the `show` views table
(`docs/CLI.md:38`). Three states, three sentences: no `ip address dhcp` port on the box (names the command);
a client port with no lease yet (the sentence step 1 captures - this console's own "no clock" wording at
`:7664` is the fallback when no instant is pinned); a port name that is not a client port, refused by name the
way `show ip dhcp binding <name>` already is.

**4. S - the pointer, in the direction that is asked.** On a box holding a client lease, `show ip dhcp
lease|binding` (`:7597`) keeps its first line - the box really is not a server - and gains a second naming
`show dhcp lease` and the port. On a box with neither a pool nor a lease the line stays byte-identical: a lab
with no DHCP reads exactly as it does today.

**5. S/M - publish the client half - needs Jay's approval.** `dhcpLeases` for a device with a client lease
(`server/index.js:406-408`), rows in the shape `leaseTable` already returns. This is a payload change:
`test/state-payload-complete.test.js:109-113` asserts `dhcpLeases` is present **and empty** on a non-server.
`web/app.js` still reads nothing here, so the consumer arrives later - the same debt `counter-reset.md` step 4
named.

## Risks

- **A lease exists only after a `ping`.** `computeDhcp()` has one caller, `engine/simulator.js:718`, inside
  `ping()`. So `show dhcp lease` on a freshly opened board has no lease to print - exactly as `show ip dhcp
  binding` behaves today. The view must **read and not converge**: a `show` that mutates state would make two
  consecutive `show`s disagree, and idempotent reads are what every other view here guarantees. Fixing the
  laziness (`Simulator.converge()` from a read) is its own PR and is not proposed here.
- **Two ends, one lease.** The failure mode is a second arithmetic for "how long is left", so `leaseStatus` is
  the single implementation and a test reads the same lease from both boxes.
- **An infinite lease.** `leaseSec` is `0xffffffff` / `INFINITE_LEASE_SEC` (`engine/dhcp.js:416`, and the word `infinite` at `:43`); the table
  already prints the vendor's word for it (`:952`). The client view must use that word, never `4294967295 s`.
- **A stale copy is not necessarily a bug.** When the exchange fails the code clears `dev.dhcpGateway` but
  leaves `clientIface.ip` / `dhcpLease` alone (`engine/simulator.js:1375-1378`) - which is what a real client
  does until T1. The view must therefore say `expired` (step 2's `state`) rather than print a live-looking row,
  and the test must cover the pulled-server case instead of assuming the object is gone.

## Test strategy

New `test/dhcp-client-lease.test.js` on the lab `test/dhcp-in-path.test.js:69-99` already builds: every field
of the row against the lease object (`ip`, `mask`, `gateway`, `dns`, `server`, `pool`, `leaseSec`); `lease
infinite` printing the vendor word; an instant past `expiresStep` via `sim.setRunTime()` printing `expired`
with 0 left; the no-lease-yet sentence on a fresh board; `show dhcp` and `show dhcp ?` naming `lease`; a router
with no client port refused by name; and the agreement test - `show ip dhcp binding` on the server and `show
dhcp lease` on the client report the same address, the same lease time and the same remaining seconds for one
lease. Then `node scripts/syntax-check.js` and `npm test`: `engine/cli.js`, `engine/simulator.js` and
`engine/dhcp.js` are shared code, and `test/state-payload-complete.test.js` is the gate on step 5.

## Deliberately left out

`renew dhcp` / `release dhcp` - a client *action*, and a `clear`-shaped door that `counter-reset.md` step 2
owns. The vendor's three instants (renewal T1, rebind T2, expiry): the model computes one expiry, and inventing
two more timers changes `engine/dhcp.js` rather than adding a view. A `Domain name:` line: no pool stores one
(`grep domainName engine/` is empty) and `name-without-a-domain.md` owns adding the word. The client address
actually lapsing when `expiresStep` passes - `expireLeases()` (`engine/dhcp.js:910`) sweeps the server's table
and nothing sweeps a client's interface, so an `expired` row is the honest report today. Also out: DHCPv6, the
`show dhcp snooping` family, and any browser surface beyond step 5's payload.
