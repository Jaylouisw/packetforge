# `no ipv6 address <addr>/<len>`: does the address in the sentence do anything?

**Question (one, narrow).** An interface holds `2001:db8::1/64`. What does a Catalyst do with
`no ipv6 address 2001:db8:99::1/64` - remove the address it holds anyway, refuse it, or accept the line and
change nothing - and what distinguishes that from the bare `no ipv6 address`?

**Verdict: the address is the argument, and the bare form is the one that removes everything.** The vendor
writes the difference down in a note that every IPv6 guide repeats: *"To remove all manually configured IPv6
addresses from an interface, use the `no ipv6 address` interface configuration command without arguments."*
A sentence that says the *argument-less* form removes them all is a sentence that says the named form removes
one. PacketForge read neither the address nor the prefix: it deleted whatever the port held, cleared a pending
autoconfiguration, and answered `IPv6 address removed from <port>` - a claim of a removal that may not have
happened, and in the mismatch case a deletion nobody asked for.

## The evidence

| # | Source | Says |
|---|--------|------|
| 1 | [IP Routing Configuration Guide, Cisco IOS XE 17.15.x (Catalyst 9300), "Configuring IPv6 Unicast Routing"](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-15/configuration_guide/rtng/b_1715_rtng_9300_cg/configuring_ipv6_unicast_routing.html) - the same note is in the [9200](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9200/software/release/17-15/configuration_guide/rtng/b_1715_rtng_9200_cg/configuring_ipv6_unicast_routing.html) and [9500](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/17-15/configuration_guide/rtng/b_1715_rtng_9500_cg/configuring_ipv6_unicast_routing.html) guides | "To remove all manually configured IPv6 addresses from an interface, use the **no ipv6 address** interface configuration command without arguments." |
| 2 | [Catalyst 2960 and 2960-S Software Configuration Guide 12.2(55)SE, "Configuring IPv6 Host"](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/12-2_55_se/configuration/guide/scg_2960/swipv6.html) | The same sentence on the oldest platform in the catalogue. |
| 3 | [Cisco IOS IPv6 Command Reference, IPv6 commands ipv6 a to ipv6 g](https://cisco.com/c/en/us/td/docs/ios-xml/ios/ipv6/command/ipv6-cr-book/ipv6-i1.html) | The syntax is `no ipv6 address {ipv6-address/prefix-length ...}` beside the argument-less form; `ipv6 address autoconfig` is a separate command whose `no` form removes statelessly configured addresses. |
| 4 | [Catalyst 1300X CLI Guide 4.10.0.xx, IPv6 Commands](https://cisco.com/c/en/us/td/docs/switches/campus-lan-switches-access/Catalyst-1300x/CLI_Release_4_10_0_xx/c1300x-cli-guide/ipv6-commands.html) | "Using the **no IPv6 address** command without arguments removes all manually-configured IPv6 addresses from an interface, including link local manually configured addresses." The qualifier *manually configured* is the second half of the rule: a SLAAC address is not this command to remove. |
| 5 | Same page, `ipv6 address autoconfig` | Its `no` form is the one that "removes all stateless auto configured ipv6 addresses". |
| 6 | [IE 4000/4010/5000 guide 15.2(4)EC](https://www.cisco.com/c/en/us/td/docs/switches/lan/cisco_ie4010/software/release/15-2_4_EC/configuration/guide/scg-ie4010_5000/uni_ipv6.html) | The sentence again, in the IPv6 addressing walkthrough. |

No capture in hand prints the answer to a *named* removal that names an address the interface does not hold.
What the four guides settle is the shape: two forms, one of which removes everything, so the argument is not
decoration.

## What PacketForge did

```
R1(config-if)#ipv6 address 2001:db8::1/64
IPv6 address 2001:db8::1/64 on Gi0/0/0
R1(config-if)#no ipv6 address 2001:db8:99::1/64
IPv6 address removed from Gi0/0/0        <-- deleted 2001:db8::1/64, and said nothing of it
R1(config-if)#no ipv6 address
IPv6 address removed from Gi0/0/0        <-- there was nothing left to remove
```

Both answers came from one branch that deleted `config.ip6[iface]`, set `iface.autoconfig = false` and pushed
a fixed sentence. It is the shape #1785 removed one family over (`no ipv6 route` naming one route and wiping
the family), and the shape the IPv4 handler beside it was already taught out of
(`research/no-ip-address-named-form.md`): `no ip address 10.9.9.9 255.255.255.0` on a port holding 10.0.0.1
answers `% Invalid address: Gi0/0/0 holds 10.0.0.1/24, not 10.9.9.9/24 - nothing was removed`.

The pending-autoconfiguration half is the worse one: on a port with `ipv6 address autoconfig` and no address
yet, `no ipv6 address 2001:db8::1/64` switched autoconfiguration off - a command naming an address nobody
configured, changing the state of a command it does not name.

## What changed

`_noIpv6Address()` in `engine/cli.js` now reads the words:

* **bare** `no ipv6 address` - removes the manually configured address and names it in the receipt
  (`IPv6 address 2001:db8::1/64 removed from Gi0/0/0`); on an empty port it answers `% No IPv6 address on
  Gi0/0/0`, where it used to claim a removal. Source 4 makes the bare form the *manually configured* one, so
  it is not the command for a SLAAC address either: on a port whose address came from a router
  advertisement it changes nothing and answers ``% No configured IPv6 address on eth0: <addr> was formed by
  autoconfiguration (`no ipv6 address autoconfig` removes it), and nothing was removed`` - where the first cut
  of this fix still performed that command unasked, taking the learned address, the default gateway learned
  from the same advertisement, and the `ipv6 address autoconfig` line out of the running-config with it. On a
  port that is still waiting for an advertisement the sentence names the wait: `% No IPv6 address on eth0
  (autoconfiguration is on, waiting for a router advertisement)`. Naming a learned address is the one form
  that does go through `_noAutoconfig()`, whose receipt already says `SLAAC address ... removed from eth0`.
* **named** `no ipv6 address <addr>/<len>` - compares address **and** length with what the port holds, by
  value (an uppercase or fully expanded spelling of the same address is the same name, because the config
  printer prints the canonical form and an operator may type either back). A match removes it and names it; a
  mismatch answers `% Invalid address: <port> holds <held>, not <typed> - nothing was removed` and changes
  nothing at all, including a pending autoconfiguration.
* A trailing word (`... link-local`), an address that does not parse, and a length outside `0-128` are each
  refused with the word quoted and `nothing was removed` added. The length is read whole, like every other
  number here: `2001:db8::1/6x` is refused, not read as `/6`.

`test/no-ipv6-address-named-form.test.js` holds 35 assertions: the match, the mismatch, the prefix-only
mismatch, the empty port in both forms, the four refusals and the "config unchanged" check around them, the
pending-autoconfiguration case, a two-device lab where a host names the address a router advertisement gave
it and gets the SLAAC receipt, and a second lab where the **bare** form meets that same learned address and is
refused, leaving the address, the `ipv6 address autoconfig` line and the port's `(autoconfig)` marker in
place until `no ipv6 address autoconfig` is typed. `docs/CLI.md` carries the two forms in the interface-mode table and the
three transcripts above.

## What remains unresolved

1. **Whether the prefix length is compared at all.** `no ipv6 address 2001:db8::1/48` on a port holding
   `/64`: this console refuses, treating the pair as the name. No transcript shows a box accepting the
   address at a different length, or removing it regardless.
2. **Whether the box matches by value or by text.** The canonical printer makes this invisible in every
   capture; this console compares the 128 bits, which is right for a value match and can only differ from a
   box that compares the typed string.
3. **Multiple addresses on one interface.** Real IOS holds several global addresses per interface; this model
   holds one, so "remove only the named one out of three" cannot be exercised. The day the model holds a list,
   the mismatch sentence has to become "not one of the addresses held" and this test has to grow a third case.
4. **Whether a box accepts `no ipv6 address <learned>/<len>`** for a SLAAC address, or answers a refusal
   naming `no ipv6 address autoconfig`. This console routes it through the autoconfig form, which is the
   command source 5 gives that job.
5. **What the box prints for a name it does not hold.** Only the two words `Invalid address` are the vendor
   (the same two words the IPv4 handler uses); the sentence after them is this console own wording, because no
   capture in hand shows more.
