# `no ipv6 ...`: which object does each line take away?

Status: answered for the console, implemented in `engine/cli.js` (`_noIpv6`), with
`test/ipv6-no-form-scope.test.js`. One sub-question stays open (the receipt, below).
Closes **#1785**.

## What was wrong

Every line beginning `no ipv6` reached one branch, which set `config.gateway6 = null` and
`config.routes6 = []` and printed `IPv6 routes cleared`. On a box with two static routes and a
gateway:

```
R1(config)#no ipv6 route 2001:db8:1::/64 2001:db8::1
IPv6 routes cleared
```

took the named route, the other route and the gateway. `no ipv6 frobnicate` did the same, and a
bare `no ipv6` on a box with no IPv6 configuration answered a receipt for a clear that cleared
nothing - the failure #1779 removed from the other no-forms.

## What is known

**The no form removes a static route.** "To remove a previously configured static route, use the
**no** form of this command" (Cisco IOS XE, *IP Commands*, `ipv6 route`,
https://www.cisco.com/c/en/us/td/docs/routers/sdwan/command/iosxe/qualified-cli-command-reference-guide/m-ip-commands.pdf).

**The next hop is optional in the no form, and the metric is not accepted there.**
`ipv6 route ipv6-prefix/prefix-length {{next-ipv6-address [outgoing-interface-id]} | interface-id}
[metric]` against `no ipv6 route ipv6-prefix/prefix-length [{next-ipv6-address
[outgoing-interface-id]} | interface-id]` (Cisco CBS 250/350 CLI, *IPv6 Commands*, `ipv6 route`,
https://www.cisco.com/c/en/us/td/docs/switches/lan/csbms/CBS_250_350/CLI/cbs-250-cli/ipv6-commands.pdf).
The prefix is outside the brackets in both spellings; the next hop is inside them in the no form.

**What the bracket means, in words, for the IPv4 sibling.** "Use the **no ip route** command without
the *ip-address* parameter to remove all static routes to the given subnet. Use the **no ip route**
command with the *ip-address* parameter to remove only one static route to the given subnet via the
given next hop" (Catalyst 1200 CLI, *IP Routing Protocol-Independent Commands*, `ip route`,
https://www.cisco.com/c/en/us/td/docs/switches/campus-lan-switches-access/Catalyst-1200-and-1300-Switches/cli/C1200-cli/ip-routing-protocol-independent-commands.html).
The same guide's examples: `no ip route 194.1.1.0 /24` (all rows) and `no ip route 194.1.1.0 /24
1.1.1.1` (one row).

**`ipv6 gateway` is not a vendor command.** A box's default is `ipv6 route ::/0 <next-hop>`; the
word exists here as this console's own shorthand (`docs/CLI.md`, "IPv6 commands"), so its no form
can only clear the object the word names.

**No vendor reference in hand lists a bare `no ipv6`.** On IOS the family words are specific
(`no ipv6 unicast-routing`, `no ipv6 nd ...`, `no ipv6 route ...`); this console publishes the bare
form as its family clear. That is why it keeps clearing both objects.

## What is inferred

The IPv4 sentence is applied to the IPv6 bracket: the vendor writes the rule out for `ip route` and
leaves the same bracket undocumented in prose for `ipv6 route`. The grammar is identical in shape
(prefix outside, next hop inside), so the reading is carried across rather than witnessed on IPv6
directly.

The receipts are this console's. The IPv4 door already answers `% Route not found` for a line that
matches no row, and the IPv6 door now uses the same sentence; the bare clear counts what went.

## What is unresolved

1. **Silence vs a receipt.** A real box answers a successful no-form with no output at all. Nobody
   has captured an IOS box answering a no-form that matched nothing, so whether it prints anything
   (and what) is unknown. This console prints receipts everywhere, so a no-match line prints
   `% Route not found` - matching the IPv4 door rather than pretending to be silence.
2. **Prefix-only removal on IOS itself.** The bracket and the IPv4 sentence both say "all rows for
   that prefix", but no IOS transcript in hand shows a prefix with two next hops and a
   prefix-only `no ipv6 route`. A capture would settle whether the box removes both, or only the
   distance-1 row.
3. **A learned gateway.** `no ipv6 gateway` on a gateway learned from a router advertisement clears
   it and says it had been learned; the next advertisement can install it again. No vendor analogue
   exists, so this behaviour is the console's own and is not witnessed.

## Evidence that would settle it

A session capture on IOS XE 17.x with:

```
ipv6 route 2001:db8:1::/64 2001:db8::1
ipv6 route 2001:db8:1::/64 2001:db8::5
no ipv6 route 2001:db8:1::/64
show ipv6 static
```

and a second capture typing a no-form that matches no row, to see whether the box says anything.
