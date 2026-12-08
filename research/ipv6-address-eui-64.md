# `ipv6 address <prefix>/64 eui-64` — what the box forms, and what it prints

**Question (one, narrow).** On an IOS-like box, what does `ipv6 address
<prefix>/64 eui-64` put on the port, what does the receipt say, what does the
running-config keep, and what is the `no` form of the command?

Measured here because this console read the keyword and dropped it: the port was
handed the typed prefix with an all-zero interface ID, which is the
**subnet-router anycast address** (RFC 4291 §2.6.1) — an address that answers for
every host on the link — and `show running-config` had no `eui-64` line at all,
so a saved config replayed to that anycast address.

## The form: a /64 prefix, the identifier from the interface ID

> "Only the 64-bit network prefix for the address needs to be specified; the last
> 64 bits are automatically computed from the interface ID."
>
> — Cisco IOS XE 17.15 IP Addressing guide, *IPv6 Addressing and Basic
> Connectivity*; Cisco IOS 15.0S; Catalyst 2960 12.2(55)SE

## What the box prints back: the formed address, marked `[EUI]`

```
Switch# show ipv6 interface gigabitethernet0/1
IPv6 is enabled, link-local address is FE80::20B:46FF:FE2F:D940
Global unicast address(es):
 2001:0DB8:c18:1:20B:46FF:FE2F:D940, subnet is 2001:0DB8:c18:1::/64 [EUI]
```

— Catalyst 2960 12.2(55)SE, *Configuring IPv6 Host*; the same block appears in the
Catalyst IE3x00 IP Routing guide. `20B:46FF:FE2F:D940` is the MAC `00:0B:46:2F:D9:40`
with the universal/local bit flipped and `FF:FE` spliced into the middle — the same
arithmetic `engine/ipv6.js:eui64FromMac()` already does for the link-local, so one
port cannot report two interface IDs.

## What the running-config keeps: the line as typed

```
ipv6 address 2001:DB8:0:1::/64 eui-64
```

— IOS 15.0S, "Sample Output from the show running-config Command". A config saved
from a box replays to the same address, which is the whole point: the line holds
the *request* (follow the MAC), not the *result*.

## The removal grammar

```
no ipv6 address [ipv6-prefix/prefix-length eui-64]
```

— Cisco IOS IPv6 Command Reference, `ipv6 address eui-64`; Catalyst 2960 15.2(1)E
spells the sentence out. This console answered the form as a word it did not take.

## What is still open

**Prefix lengths other than /64.** The vendor's bit-splicing rule for `<64` and
`>64` prefixes (`ipv6 address eui-64` documents a table of them, where the formed
host bits are shifted and truncated) is not in any capture this tree holds, so
this console refuses those lengths by name instead of guessing. **What would
settle it:** one `show ipv6 interface` capture from a box configured with, say,
`ipv6 address 2001:db8::/48 eui-64` and one with `/80`, both showing the address
the box formed. Until then the refusal names the length and configures nothing.

**Host bits beside the keyword** (`ipv6 address 2001:db8::1/64 eui-64`) are
refused for a different reason: the operator and the MAC would be two sources for
one interface ID. No capture shows a box accepting that line, so nothing is
written.
