# `ping ip`, `ping ipv6`, and `repeat`: the documented grammar the console refused

**Question (one, narrow).** Does the console accept the spellings Cisco publishes for `ping` - the `ip` / `ipv6`
protocol keyword and the `repeat <count>` clause - and if not, which of them can this model honour?

**Verdict: settled for the grammar, declared for two corners.** All three spellings exist, are documented, and were
refused with `% Unrecognized`. They now parse: `ping [ip|ipv6] <address|name> [<count 1-50> | repeat <count 1-50>]
[at <ms>]`. The keyword selects the address family (a target from the other family is refused rather than echoed
over the wrong stack), and every count spelling goes through the single 1-50 rule. Two divergences remain and are
stated in the refusals rather than hidden: the vendor ceiling is 1-2147483647 against this console's 50, and a
hostname under `ping ipv6` cannot be resolved because the lab's DNS answers A records only.

## What the vendor publishes

| Source | Says |
| --- | --- |
| [Cisco IOS Configuration Fundamentals Command Reference, `ping`](https://www.cisco.com/c/en/us/td/docs/ios/fundamentals/command/reference/cf_book/cf_m1.html) | The full syntax is `ping [protocol \| tag] {host-name \| system-address} [data [hex-data-pattern] \| df-bit \| repeat [repeat-count] \| size [datagram-size] \| source [...] \| timeout [seconds] \| validate]`. The syntax table: "**repeat** - (Optional) Specifies the number of pings sent. The default is 5." and "*repeat-count* - (Optional) Range is from 1 to 2147483647." |
| [Cisco IOS IPv6 Command Reference, `ping ipv6`](http://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipv6/command/ipv6-cr-book/ipv6-m1.html) | `ping ipv6 ipv6-address [data hex-data-pattern \| repeat repeat-count \| size datagram-size \| source [...] \| timeout seconds \| verbose]`, "in user EXEC or privileged EXEC mode". The address field reads "The address or hostname of the IPv6 host to be pinged"; `repeat` is "(Optional) Specifies the number of pings sent. The default is 5", range 1 to 2147483647. |
| [Older `ping` (privileged) reference](https://www.cisco.com/E-Learning/bulk/public/tac/cim/cib/using_cisco_ios_software/cmdrefs/ping.htm) | The protocol keyword is optional and "The default protocol is IP"; the interactive transcript opens `Protocol [ip]:`, `Target IP address:`, `Repeat count [5]:`. This is where the bare `ping <address>` being an IP ping comes from. |
| [ipSpace.net, "Continuous ping from a router"](https://blog.ipspace.net/2007/04/continuous-ping-from-router.html) | The one worked example of the combined spelling every operator quotes: "Start the ping with the `ping ip destination repeat very-large-value` command. For example, `ping ip 10.0.0.1 repeat 1000000`." |

The three facts that matter for the parser: the keyword is optional (`ip` is the default), `repeat`'s argument is
*optional* in the published syntax (`repeat [repeat-count]`), and the count is a plain integer with a huge ceiling.

## What the console did

```
r1> ping ip 10.0.0.1 repeat 2
% Unrecognized "10.0.0.1" (ping <address|name> [<count 1-50>] [at <ms>])
r1> ping 10.0.0.1 repeat 2
% Unrecognized "repeat" (ping <address|name> [<count 1-50>] [at <ms>])
```

`_ping()` read `tokens[0]` as the target and the remaining tokens as `<count>` / `at <ms>`, so `ip` became a
hostname to resolve, `repeat` became a stray word, and the refusal advertised a grammar no box prints. The `help`
index did the same. A documented spelling refused is worse than an absent one, and here it was refused **with a
usage line that confirmed the parser's own invention**.

## What changed

* `engine/cli.js` `_ping()` consumes an optional leading `ip` / `ipv6` (case-insensitively, like every other CLI
  keyword), then parses the target and the clauses against the rest of the line.
* `repeat` is a count clause: `repeat <n>` sets the count, a bare `repeat` selects the vendor default (five), and a
  non-numeric value after it is the stray token the existing refusal names. Two count clauses are not an error -
  the last one typed is the one sent, the same way a second `at` replaces the first (this is a console rule, since
  the vendor grammar has no positional count to collide with).
* Every spelling - positional or `repeat` - ends at the same `requestedCount` check, so `repeat 0`, `repeat 51` and
  `ping 10.0.0.1 51` get the one sentence: `% Count must be a whole number from 1 to 50 (asked for N)`.
* The keyword chooses the family. `ping ipv6 10.0.0.1` answers `% Invalid IPv6 address: 10.0.0.1 (not an IPv6
  address)` and `ping ip 2001:db8::1` answers the IPv4 target refusal, instead of quietly echoing over the other
  stack - the two echo paths are different code and a keyword that did not select between them would be decoration.
* `PING_USAGE` is now the one string behind the refusal and the `help` row, so the index cannot drift from the
  parser again.
* `test/ping-repeat-protocol.test.js` (new, 42 checks): the keyword is a no-op on the bare form, case-insensitive,
  and implies the default family; `repeat n` on both stacks; the positional count unchanged; last-count-wins both
  ways; bare `repeat` = five; 0 / 51 / 999999 refused and 50 accepted; `repeat 1.5` and `repeat abc` named as
  strays with the new grammar; the help row and the `at <ms>` clause unchanged; and the four family mismatches
  refused with nothing sent.
* `test/ping-count.test.js` and `test/ping-ipv6.test.js`: the two assertions that pinned the old usage string now
  pin the new one.
* `docs/CLI.md`: the ping section states the grammar, shows `ping ip ... repeat 2`, and records the `ipv6`-name
  divergence.

## What is inferred rather than read

* **Last count clause wins.** No vendor source describes two counts in one line, because the vendor grammar has no
  positional count. This is a decision about this console's own extension, made consistent with `at`, not a claim
  about IOS.
* **The family refusal wording.** Cisco's references do not show `ping ip <v6-literal>` or `ping ipv6 <v4-literal>`
  failing, so both messages are this console's existing sentences rather than quoted transcripts.

## What remains unresolved

* **The ceiling.** The console refuses above 50; the vendor documents 1-2147483647 (`ping ip 10.0.0.1 repeat
  1000000` is a real, published recipe). Fifty is an answer-size rule here, not a device rule, and this is the
  documented divergence rather than a copied behaviour. A settled answer would need a streaming ping answer the
  console can stop - out of scope for a parse fix.
* **`ping ipv6 <hostname>`.** The vendor syntax takes "the address or hostname of the IPv6 host"; this model
  cannot, because `Simulator.resolveName()` asks for an `A` record only and `dns add` accepts A, CNAME, MX and TXT -
  no AAAA - so no name in a lab can produce an IPv6 address. The console says so in the refusal. What would settle
  it: an `AAAA` record type on `dns add`, a record-type argument on `resolveName()`, and a `ping ipv6 <name>` path
  that pings the AAAA; three changes, one question, so it is named here rather than folded into a parse fix.
* **The options still refused.** `data`, `df-bit`, `size`, `source` and `timeout` are documented for both spellings
  and still answer `% Unrecognized "<word>"` with the grammar. They need engine support (datagram size, source
  address selection), not a parser change.
* **`ping ip` with no target.** A real box starts its interactive dialog (`Target IP address:`); this console has
  no dialog, so it prints `% Invalid ping target: (none)`. No transcript was found of a box refusing that line in
  non-interactive mode, so the wording is this console's, not a quotation.
