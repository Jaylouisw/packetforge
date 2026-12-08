# `ipv6 address <prefix>/64 eui-64`: which address does the port hold, and what does the config keep?

**Question (one, narrow).** An IOS-like box is told `ipv6 address 2001:db8:1::/64 eui-64` on a routed
port. Which address does the port hold afterwards - the all-zero interface ID that was typed, or one the
box builds from the port MAC - and which of the two does `show running-config` print back?

Asked here because this console let the keyword fall on the floor. It stored `2001:db8:1::/64` verbatim
and answered `IPv6 address 2001:db8:1::/64 on Gi0/0`; `2001:db8:1::` is the subnet-router anycast address
of RFC 4291 §2.6.1, so the console was reporting a host address no host owns, and no command in the build
had ever produced the address a hardware box produces.

## What is known

**The keyword means "build the interface ID".** Every IOS/IOS XE guide states it in the same sentence:

> Only the 64-bit network prefix for the address needs to be specified; the last 64 bits are automatically
> computed from the interface ID.

- Cisco IOS XE 17.15 IP Addressing guide, *IPv6 Addressing and Basic Connectivity*, step 4 -
  https://www.cisco.com/c/en/us/td/docs/routers/ios-xe/ip-addressing/ip-addressing/m_ip6-add-basic-conn-xe.html
- Cisco IOS Release 15.0S, *Implementing IPv6 Addressing and Basic Connectivity* -
  https://www.cisco.com/en/US/docs/ios-xml/ios/ipv6/configuration/15-0sy/ip6-addrg-bsc-con.html
- Catalyst 2960 12.2(55)SE, *Configuring IPv6 Host* -
  https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/12-2_55_se/configuration/guide/scg_2960/swipv6.html

**The formed address is what the box prints, marked `[EUI]`.** The 2960 12.2(55)SE guide prints the whole
block, and the interface ID in it is the one the link-local above it uses:

```
Switch# show ipv6 interface gigabitethernet0/1
GigabitEthernet0/1 is up, line protocol is up
IPv6 is enabled, link-local address is FE80::20B:46FF:FE2F:D940
Global unicast address(es):
2001:0DB8:c18:1:20B:46FF:FE2F:D940, subnet is 2001:0DB8:c18:1::/64 [EUI]
```

The same block, spelled the same way, is in the Catalyst IE3x00 IP Routing guide ("Configuration examples
for IPv6 unicast routing", https://www.cisco.com/c/en/us/td/docs/IIOT/switches/ie3x00/config/ip-routing/ip-routing/g_configuring-ipv6-unicast-routing/configuration_examples.html)
and in the 3560 12.2(25)SEA guide.

**The running-config keeps the line, not the address.** IOS 15.0S prints, from its own
`show running-config` sample for the same configuration:

```
interface Ethernet0
 ipv6 address 2001:DB8:0:1::/64 eui-64
```

IOS XR prints the same shape (`ipv6 address 2001:db8:0:1::/64 eui-64` in
`show running-config interface HundredGigE 0/0/0/35`, Cisco 8000 IP Addresses and Services configuration
guide). So the two views disagree on purpose: the file names the prefix, the interface view names the
address.

**The removal names the same line.** The Catalyst 2960 15.2(1)E guide writes it out:
"To remove an IPv6 address from an interface, use the `no ipv6 address ipv6-prefix/prefix length eui-64`
or `no ipv6 address ipv6-address link-local` interface configuration command"
(https://cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/15-2_1_e/configuration/guide/2960_scg/swipv6.pdf).
The command reference gives the grammar as `no ipv6 address [ipv6-prefix/prefix-length eui-64]`
(Cisco IOS IPv6 Command Reference, `ipv6 address eui-64` -
https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipv6/command/ipv6-cr-book/ipv6-i1.html).

## What was done in the engine

`ipv6 address <prefix>/64 eui-64` now forms the low 64 bits with `ipv6.eui64FromMac()`, the same function
the link-local already uses, stores `{ addr, prefix: 64, eui64: true }`, prints the formed address in the
receipt and in `show interfaces` (marked `EUI-64`), and prints the *prefix plus the keyword* in
`show running-config` (`_ipv6Eui64PrefixText` zeroes the interface ID back out). The saved line therefore
replays to the same address instead of to the anycast address.

`no ipv6 address <prefix>/64 eui-64` removes it; a `no` that names the *formed* address is refused, because
the line that made the address names a prefix, and the refusal prints that line.

Two forms are refused rather than implemented, because the sources below do not settle them:

- a prefix length other than `/64`;
- host bits set alongside the keyword.

A second word that is neither `link-local` nor `eui-64` (for instance `anycast`) used to be dropped in
silence and is now refused by name; `anycast` is a form this console does not model.

## What is unresolved

**A prefix length other than `/64`.** The command reference says only that "If the value specified for the
`/prefix-length` argument is greater than 64 bits, the prefix bits have precedence over the interface ID"
(IOS IPv6 Command Reference, `ipv6 address eui-64`). The Catalyst 1300 / CBS 250-350 CLI guide is the only
Cisco document found that states the whole rule:

- prefix-length < 64: the following (64 - prefix-length) bits are filled with 0s, and the last 64 bits come
  from the EUI-64 interface ID;
- prefix-length = 64: the following 64 bits come from the interface ID;
- prefix-length > 64: the following (128 - prefix-length) bits come from the *last* (64 - (prefix-length -
  64)) bits of the interface ID.

https://www.cisco.com/c/en/us/td/docs/switches/campus-lan-switches-access/Catalyst-1200-and-1300-Switches/cli/C1300-cli/ipv6-commands.html

That is a different product line (a small-business switch), and other vendors contradict it outright: the
Huawei S-series CLI reference for the same keyword requires the prefix length to be *smaller* than 64
(https://info.support.huawei.com/hedex/api/pages/EDOC1000053358/YEF0907R/25/resources/en-us_cliref_0133032140.html).
No capture in this repo shows what an IOS or IOS XE box stores for `/48`, `/80` or `/128`, so the console
refuses those lengths and says which rule it is not modelling rather than picking one.

**Host bits beside the keyword.** `ipv6 address 2001:db8:1::1/64 eui-64` is a form the guides never print:
they say only the prefix "needs to be specified" and never say what happens to a typed interface ID. It may
be refused, ignored, or used as the high bits of the identifier. The console refuses it and prints the bare
prefix it does model. One ARIN tutorial slide does show `address 2001:db8:1::45c/64 eui-64;` in an IOS XR
context, which suggests "accepted" is possible, but a slide is not a transcript.

**The spelling `eui 64`.** Several Cisco configuration guides render the command as
`ipv6 address 2001:0DB8:c18:1::/64 eui 64` (2960 15.2(1)E, 2960-L 15.2(7)E, 2960X 15.2(2)E). Either older
images accepted the space, or the guides lost a hyphen in conversion. This console takes `eui-64` only and
quotes any other word back.

**More than one address in one prefix.** IOS 15.0S notes that "the `ipv6 address` or `ipv6 address eui-64`
command can be used to configure multiple IPv6 global addresses within the same prefix on an interface".
This console keeps one global address per port, eui-64 or not; a second `ipv6 address` replaces the first as
it always has. Not changed here.

**Whether a named removal of the formed address is accepted on a real box.** The grammar says the `no` form
names the prefix, so the console refuses the formed address and prints the line to type instead. No capture
shows a box refusing (or accepting) `no ipv6 address 2001:db8:1:20b:46ff:fe2f:d940/64` on a port configured
with `eui-64`.

## Evidence that would settle it

One transcript from any IOS or IOS XE box, run on a single routed port:

```
show running-config interface Gi0/0
ipv6 address 2001:db8:1::/48 eui-64
show ipv6 interface Gi0/0
ipv6 address 2001:db8:1::1/64 eui-64
show ipv6 interface Gi0/0
no ipv6 address 2001:db8:1:20b:46ff:fe2f:d940/64
show running-config interface Gi0/0
```

The first pair settles the <64 rule and whether the keyword is accepted at all at that length; the second
pair settles host bits; the third settles whether a box lets the formed address be named. A `show version`
line with each pair would pin the image.
