# `ping ipv6 <hostname>`: which record does the box ask for?

**Verdict: settled for the query, unresolved for the fallback.** A name is a legal
target of `ping ipv6`, and the query the box sends for it is an AAAA one. The console
refused every name under the v6 keyword (`% Invalid ping target: host6.lab (ping ipv6
takes an IPv6 address)`) because the keyword was read as "an address of this family";
it now resolves the name with an AAAA query and echoes the answer over ICMPv6. Whether
a box that finds no AAAA then falls back to the name's A record is **not settled** -
IOS's own reference hints that it does, and no transcript in hand shows it.

## What is known

| Source | What it says |
|---|---|
| [Cisco IOS IPv6 Command Reference, `ping ipv6`](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipv6/command/ipv6-cr-book/ipv6-m1.html) | Syntax `ping ipv6 ipv6-address [data ... \| repeat repeat-count \| size ... \| source ... \| timeout seconds \| verbose]`, and the argument is "**The address or hostname** of the IPv6 host to be pinged. This address or hostname must be in the form documented in RFC 2373". So a name is in the documented grammar, not an extension. |
| Same page | "When the `ping ipv6` command is enabled, the router **attempts to resolve hostnames into IPv6 addresses before trying to resolve them into IPv4 addresses**, so if a hostname resolves to both an IPv6 and an IPv4 address and you specifically want to use the IPv4 address, use the `ping` (IPv4) command." The v6 address is what the query is aimed at; the v4 half is the fallback the note warns you away from. |
| Same page | "If the system **cannot map an address for a hostname**, it returns an `%Unrecognized host or address, or protocol not running` message." One line for every lookup failure - the box does not say whether the name was missing or only the record type was. |
| [Cisco Learning Network, "DNS troubleshoot 2 - IPv6"](https://learningnetwork.cisco.com/s/question/0D53i00000Kt7CaCAJ/dns-troubleshoot-2-ipv6) (IOS XE 3.9S) | `R2#ping ipv6 ddd.ddd` / `Translating "ddd.ddd"...domain server (255.255.255.255)` / `% Unrecognized host or address, or protocol not running.` The lookup line prints **before** the failure, names the broadcast address because no name server is configured, carries **no `[OK]`**, and the failure is the documented one-liner. |
| [RFC 3596 §2.1](https://www.rfc-editor.org/rfc/rfc3596#section-2.1) | An AAAA query returns the IPv6 address; "a query for type AAAA ... MUST NOT be answered" by an A record. So a name that holds only an A is **NOERROR with zero answers** on the AAAA query - NODATA, not an address. |
| The console's own DNS model (`engine/dns.js`) | Zones already carry AAAA records, `resolve()` already follows CNAME chains and already reports NODATA distinctly from NXDOMAIN (`#241`), so the v6 query needed no new zone machinery - only a record type to ask for. |

## What the console does now

`Simulator.resolveName(src, qname, family)` takes the record type ("A" by default, "AAAA"
for the v6 keyword, spelled `AAAA`, or `ipv6`, or `6`), asks the zone for that type and
returns only a terminal record of that type. Returning `answers[0]` as a fallback - which
the A path did - is wrong for a CNAME chain: `answers[0]` is the CNAME itself, so the
caller would print a *name* where an address belongs. That fallback is gone for both
types; an alias whose target holds only an A is NODATA, as RFC 3596 requires.

`ping ipv6 <name>` prints the same three-part answer every lookup prints
(`Translating "x"...domain server (a) [OK]`, then `Type escape sequence to abort.`, then
`Sending N, 100-byte ICMP Echos to <address>`), and the address in the header is the one
the zone returned. The echo runs through `Simulator.ping6()`, the path a v6 literal
already used. A name with no AAAA keeps the console's explanatory refusal rather than the
vendor's one-liner (the decision `#1375` made for IPv4, and the reason given there stands:
"the three failures have different causes and different fixes"), with the record type
named in both the verdict and the suggested command:

```
h1> ping ipv6 v4-only.lab
Translating "v4-only.lab"...domain server (10.0.0.53)
% Could not resolve "v4-only.lab": NODATA - the name exists on 10.0.0.53 but has no AAAA record
% Nothing was sent. Add an AAAA record: dns add v4-only.lab AAAA <address>
```

`ping ipv6 <v4 literal>` is still refused, and now says what the keyword does take
("an IPv6 address or a name").

## What is inferred

* **The lookup precedes the ICMPv6 header.** The learning-network transcript prints
  `Translating` first and the failure second, and the IPv4 path in this console already
  puts the lookup before `Type escape sequence to abort.`; a box has to resolve before it
  can compose the header, so the order is a consequence rather than a style.
* **A dual-stack name answers each keyword with its own family.** The vendor sentence
  ("resolves into IPv6 ... before ... IPv4", and "if you specifically want the IPv4
  address, use `ping`") only makes sense if `ping ipv6` prefers the AAAA and `ping`
  prefers the A. This console implements that preference literally: one query per
  command, the family's own.
* **`ipv6 host` static entries would bypass the resolver**, as `ip host` does for IPv4;
  none are modelled here, so every name goes through DNS. The static table is a separate
  feature and is not claimed by this note.

## What is unresolved

1. **Does `ping ipv6` fall back to the A record?** The reference says the box "attempts to
   resolve hostnames into IPv6 addresses **before** trying to resolve them into IPv4
   addresses", which reads like a fallback chain, but the same page's error contract
   ("if the system cannot map an address ... `%Unrecognized host or address`") and the
   transcript both show a plain failure. If a fallback exists it would either send ICMPv4
   from a `ping ipv6` (strange) or fail after a second lookup. **Would settle it:** a box
   with `ip name-server`, a zone holding `v4only A 10.0.0.1` and nothing else, and the
   output of `ping ipv6 v4only.lab` together with `debug ip dns` or the `show hosts` cache.
2. **What a name that holds only an AAAA does under the plain `ping`.** This console asks
   for A and reports NODATA; IOS's IPv4 path may do the same or may walk to the v6 address
   in the same "v6 first" spirit. **Would settle it:** the mirror capture of (1).
3. **The exact `Translating` line for a v6 name server.** The transcript shows an IPv6
   address in parentheses on the IPv4 path (`(2000:0:0:2::3)`), which this console cannot
   print: it models `ip name-server <ipv4>` only, and its lookup line names IPv4 addresses.
   A `ping ipv6` against an IPv6-configured resolver is therefore unrepresented, not wrong.
