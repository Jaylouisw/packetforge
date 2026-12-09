# Before any config, does a router route IPv6? The switch the RA default hangs on

**Question (one, narrow).** The tree already says (and cites) that a Cisco interface advertises IPv6
router advertisements *by default*. But the vendor sentence behind that default is conditional: RAs go
out "if IPv6 unicast routing is enabled". Is IPv6 unicast routing enabled on a box that has never been
configured - and if it is not, what does PacketForge do that a factory router does not?

**Verdict: the condition is a global command, `ipv6 unicast-routing`, and it is disabled by default on
every platform checked - router and switch alike. RAs are sent only once it is typed, so a factory
router neither forwards IPv6 nor advertises.** PacketForge has no such command and substitutes the
`l3-forward` *capability* for it, which is the opposite default: a brand-new ISR 4331 in this tree
routes between two IPv6 interfaces and answers a host's router solicitation with an advertisement, with
no more configuration than the two interface addresses. **No engine code was changed**: the fix is a new
global command whose default changes every existing IPv6 lab, which is a design decision rather than a
wording correction. The evidence and the bill are below.

## What the vendor publishes

| Source | Says |
| --- | --- |
| [Cisco IOS IPv6 Command Reference, `ipv6 unicast-routing`](https://cisco.com/c/en/us/td/docs/ios-xml/ios/ipv6/command/ipv6-cr-book/ipv6-i5.html) | **Command Default**: "IPv6 unicast routing is disabled." The command "enables the forwarding of IPv6 unicast datagrams"; `no ipv6 unicast-routing` "removes all IPv6 routing protocol entries from the IPv6 routing table". |
| [IP Routing Configuration Guide, IOS XE 26.x (Catalyst 9300), *Configuring IPv6 Unicast Routing*](https://cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/26-x/configuration_guide/rtng/b_26x_rtng_9300_cg/configuring_ipv6_unicast_routing.html) | The default table puts `IPv6 routing` at `Disabled globally and on all interfaces`. A note under it: "IPv6 routing is not enabled by default and needs to be enabled using the `ipv6 unicast-routing` command." |
| [Command Reference, IOS XE Fuji 16.9.x (Catalyst 9500), IPv6 Commands](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/16-9/command_reference/b_169_9500_cr/ipv6_commands.html) | The same page for a different family and release: "Command Default: IPv6 unicast routing is disabled." |
| [Cisco IOS IPv6 Command Reference, `ipv6 nd ra suppress`](https://www.cisco.com/c/en/us/td/docs/ios/ipv6/command/reference/ipv6_book/ipv6_07.html) | The condition on the RA default, in one sentence: "IPv6 router advertisements are automatically sent on Ethernet and FDDI interfaces **if IPv6 unicast routing is enabled** on the interfaces." |
| [Implementing IPv6 Addressing and Basic Connectivity, IOS 15.0SY, *IPv6 Neighbor Discovery*](https://www.cisco.com/en/US/docs/ios-xml/ios/ipv6/configuration/15-0sy/ip6-addrg-bsc-con.html) | The same rule from the other end: "The sending of RA messages (with default values) is automatically enabled on Ethernet and FDDI interfaces **when the `ipv6 unicast-routing` command is configured**." |
| [IPv6 Neighbor Discovery, IOS 15.2S](https://www.cisco.com/en/US/docs/ios-xml/ios/ipv6_basic/configuration/15-2s/ip6-neighb-disc.html) | The 15.2S text repeats it word for word, so the condition is not one release's phrasing. |

## What is known

* **The interface-level default is real, and conditional.** The `ipv6 nd ra suppress` command default
  defines the interface behaviour; the configuration guides state the condition directly. Both halves
  are quoted above, from the same publisher, with no release in the sample where the wording differs.
* **The condition is off in the factory state, on routers as well as switches.** The IOS command
  reference's default is unconditional - no "on platforms that route" carve-out - and the two Catalyst
  pages state the same for their images. This is the half `research/ipv6-ra-default.md` did not follow:
  it quoted the conditional clause and then concluded "advertising is on by default, and there is no
  enable step", which is true of the interface and false of the box.
* **IPv6 has its own switch, next to IPv4's.** `ip routing` is a separate command with its own,
  platform-dependent default (on for routers, off for Catalysts -
  [ip-routing-default.md](ip-routing-default.md)), and the 9300 procedure asks for both:
  "enable routing by using the `ip routing` global configuration command, enable the forwarding of IPv6
  packets by using the `ipv6 unicast-routing` command". Nothing in the IOS reference makes one imply the
  other.
* **The address commands are not gated on it.** An interface takes `ipv6 address` without the global
  command; what the global command buys is forwarding and the router function, which is why the
  configuration guides present the address and the global switch as separate steps.

## What PacketForge does today

Measured on `96b6b5a9` + this branch, an `ISR 4331` (`l3-forward`) with two hosts cabled to `Gi0/0/0`
and `Gi0/0/1`, nothing else configured:

```
R1(config)#ipv6 unicast-routing
% Unrecognized config command: ipv6 unicast-routing

R1(config)#interface GigabitEthernet0/0/0
R1(config-if)#ipv6 address 2001:db8:aa::1/64
R1(config-if)#interface GigabitEthernet0/0/1
R1(config-if)#ipv6 address 2001:db8:bb::1/64

H1#ping 2001:db8:bb::2
!!!!!
Success rate is 100 percent (5/5), round-trip min/avg/max = 0.103/0.103/0.103 ms
```

and the same box advertising to a host that typed only `ipv6 address autoconfig` (the first entry is the
probe reading the host's configuration object, not a line the console printed):

```
# probe: the host's config.ip6 after the advertisement
{"eth0":{"addr":"2001:db8:aa::ff:fe00:100","prefix":64,
         "autoconfig":true,"from":"fe80::ff:fe00:1"}}

R1#show running-config
! PacketForge running-config
hostname ISR 4331 branch router-d1
interface GigabitEthernet0/0/0
 ipv6 address 2001:db8:aa::1/64
...
end

R1#show ipv6 nd
  Advertise   : enabled  (the default; `ipv6 nd suppress-ra` stops the periodic ones)
```

Three things are visible in that transcript:

1. **The enabling command does not exist.** It is answered as an unknown line, so an operator cannot
   read the vendor's own procedure back into the box.
2. **Nothing in `show running-config` distinguishes this router from one whose routing was enabled.**
   The capability is a catalogue fact (`engine/simulator.js:2665-2671`, `_sendRa()` returns for a device
   without `l3-forward`), not a configuration fact, so the backup has no line to carry.
3. **`show ipv6 nd` calls the state "the default"** (`engine/cli.js:10918-10930`). For the interface that
   is the vendor's default; for the box it is the state the vendor reaches only after a global command
   the console does not have.

The IPv4 side of the same box is modelled the other way: `ipRoutingEnabled()` (`engine/device.js:786-790`)
keeps "what an operator said" apart from "what the platform assumes", and `show running-config` prints
`ip routing` only when the two differ. IPv6 has no equivalent state to hold.

## Why the substitution is not equivalent

* **The capability is *sufficient* here; the vendor command is *necessary* there.** The catalogue says
  what the hardware can do; the vendor's default says what it does before anyone asks. A capability bit
  cannot express "present but off", which is exactly the factory state of every IPv6 router.
* **The default is inverted on the one class of box where it matters.** On a Catalyst, `ip routing` is
  off by default, so an unconfigured switch not routing IPv6 happens to look right. On a router,
  `ip routing` is *on* by default, so the substitution turns IPv6 on in the factory state - the case the
  vendor documents most clearly.
* **A saved lab cannot say "off".** Even if an operator wanted the factory state, there is no line to
  print, no `no` form to type, and `show running-config` cannot be diffed against a real box's.

## What a faithful fix would cost

1. **Model the switch.** Accept `[no] ipv6 unicast-routing` in config mode, default **off**, store it
   (`config.ipv6Routing`, `null` meaning "nothing said"), gate `_sendRa()` and the IPv6 forwarding
   decision on `hasCap('l3-forward') && ipv6RoutingEnabled()`, and print the line only when it differs
   from the platform default - the shape `ip routing` already has. This is the honest model and a new
   command, which the increment rules exclude; it also changes the premise of
   `test/ipv6-ra-default.test.js` and `test/ipv6-slaac.test.js` (both build a router that advertises
   with no enabling line) and of `docs/SIMULATION.md` §4.2's "a fresh router advertises".
2. **Keep the substitution and say so.** Zero cost, and the gap table can carry it, but the console
   keeps answering a question about the box with a fact about the catalogue.
3. **Default it on only for a future device capability** (e.g. a spec that declares IPv6 routing
   pre-enabled). No vendor document found describes such a device, so this would be invention.

## What is unresolved, and what would settle it

* **Whether any image ships the command enabled.** Nothing found says so - the defaults above are
  unconditional - but a factory `show running-config` (or `show ipv6 interface`) from an IOS XE SD-WAN
  or a recently shipped Catalyst 9000 image would settle whether the default has moved. One paste.
* **What `show ipv6 interface` prints while routing is disabled.** The samples in the older note carry
  "ND router advertisements are sent every 200 seconds"; their surrounding context is a configured
  router, so they say nothing about the disabled state. A capture before and after the one command
  would settle whether the line disappears or changes.
* **Whether `no ip routing` should also stop IPv6 in this model.** Measured here: with `no ip routing`
  the same ping above drops to 0/5, because forwarding is gated by `isL3()`. The 9300 procedure asks for
  both commands, so the coupling may be faithful on a Catalyst; on a router `ip routing` is already on
  and the question never arises. A transcript of `no ip routing` on an IPv6-configured IOS router would
  settle it.
* **What a solicited RA gets while routing is disabled.** RFC 4861 §6.2.1 only describes routers
  answering solicitations; whether a non-routing IOS box answers one is not in any capture found.

## What changed

* This note - the default of the condition, six vendor sources, the measured behaviour, and the cost of
  each fix.
* `research/ipv6-ra-default.md`: the `ipv6 unicast-routing` bullet now says the substitution is a
  capability check whose vendor default is *off*, and points here.
* `docs/SIMULATION.md` §4.2: an **Approximate** row for the missing global gate, so the gap is visible
  where the other IPv6 gaps are listed.
