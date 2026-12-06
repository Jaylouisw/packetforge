# `ping ip` / `ping ipv6`, and `repeat <n>`: one question, three spellings

**Question (one, narrow).** Does IOS spell `ping` with a protocol keyword and with `repeat <count>` - and if it does,
should a console that documents `ping <address> [<count>]` take those spellings or refuse them?

**Verdict: settled, and the console was wrong to refuse.** IOS documents `ping ip {host-name | ip-address} [data ... |
df-bit | repeat [repeat-count] | size ...]` and `ping ipv6 ipv6-address [data ... | repeat repeat-count | size ...]`,
the latter "in user EXEC or privileged EXEC mode". The console read one grammar, `ping <address|name> [<count 1-50>]
[at <ms>]`, so both documented halves were refused, and the `?` index advertised only the grammar no box prints.

## What the vendor publishes

| Source | Says |
| --- | --- |
| [`ping` (IOS fundamentals command reference)](https://www.cisco.com/c/en/us/td/docs/ios/fundamentals/command/reference/cf_book/cf_m1.html) | `ping ip {host-name \| ip-address} [data ... \| df-bit \| repeat [repeat-count] \| size ...]`; "**repeat** - (Optional) Specifies the number of times the ping should be sent ... The default is 5." |
| [`ping ipv6` (IOS IPv6 command reference)](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipv6/command/ipv6-cr-book/ipv6-m1.html) | `ping ipv6 ipv6-address [data ... \| repeat repeat-count \| size ...]`, available "in user EXEC or privileged EXEC mode". |
| [Continuous ping from a router (ipspace.net, 2007)](https://blog.ipspace.net/2007/04/continuous-ping-from-router.html) | A worked example of both halves at once: `ping ip 10.0.0.1 repeat 1000000`. |

The second row is what makes the keyword a *family* rather than a decoration: `ping ip` takes an ip-address or a
host-name, `ping ipv6` takes an ipv6-address. The count is a fourth thing, spelled `repeat`, and it is the same count
the console already bounded at 1-50 (#1379).

## What the console did

```
r1> ping ip 10.0.0.1 repeat 2
% Unrecognized "10.0.0.1" (ping <address|name> [<count 1-50>] [at <ms>])
r1> ping 10.0.0.1 repeat 2
% Unrecognized "repeat" (ping <address|name> [<count 1-50>] [at <ms>])
```

Both refusals show the shape of the defect: the first read `ip` as the target and the address as a stray, the second
read `repeat` as a stray. A third of the ticket is in the `?` index, which listed
`ping <address|name> [<count 1-50>] [at <ms>]` and nothing else - so the one place an operator looks to find out what
the box takes advertised a grammar that is not IOS's, and refused IOS's.

## What changed

* `engine/cli.js` `_ping()`: the head token `ip` or `ipv6` is read as the family and skipped, so the target is the
  token after it. `repeat <n>` is read wherever a positional count could be, through the *same* 1-50 check - one rule,
  two spellings. The positional count and `at <ms>` are untouched: operators and scripts already type them.
* The usage string every refusal prints is one constant, `ping <address|name> [<count 1-50> | repeat <count 1-50>]
  [at <ms>]`, so the sentence printed after a mistake is the grammar actually taken.
* The keyword is a promise about the family: `ping ip <v6 address>` and `ping ipv6 <v4 address>` are refused by name
  (`ping ip takes an IPv4 address or a name`, `ping ipv6 takes an IPv6 address`) instead of being re-routed to the
  other echo path, and `ping ip` with no target is an incomplete command, not a ping to a host called `ip`.
* Two counts in one command (`ping 10.0.0.1 3 repeat 2`) are refused, quoting both spellings. Before this, the last
  number parsed silently won - the same class of defect as `ping 10.0.0.1 5000` sending five thousand echoes (#1379).
* `?` index and `docs/CLI.md`: the grammar line, the prose, the refusal transcript and a worked `ping ip ... repeat 3`
  pair; the enforced-range table names the `repeat` spelling beside the positional one.
* `test/ping-repeat-keyword.test.js` (new, 40 checks): all three spellings reaching the same echo path (IPv4 and
  ICMPv6), the shared 1-50 rule at 0 / 51 / 999999 / 2147483647, a bare `repeat`, a word where the count goes, two
  counts, the two family mismatches, a keyword with no target, and the index and reference naming what the parser now
  takes. `test/ping-default-count.test.js`'s doc guard learned `repeat` (or the reference could not show the spelling).

## What is inferred rather than read

* **The ceiling stays 50.** IOS advertises 2,147,483,647 and the ipspace example uses 1,000,000. Here the count is a
  loop bound sized for one console answer, so it stays 1-50: `repeat 1000000` is refused with the range, rather than
  clamped to fifty without a word. The divergence is this console's, and it is documented rather than copied.
* **The keyword wins over a host named `ip`.** On an IOS box, `ping ip` is the protocol keyword and a bare host called
  `ip` cannot be reached that way either; this console has the same collision and answers the same way.
* **`ping ipv6 <name>` is refused.** The vendor grammar for `ping ipv6` takes an ipv6-address, not a host-name, and
  this lab's resolver answers A records only - so a name under `ping ipv6` could only ever have produced an IPv4
  answer to an IPv6 question.
* **The two Cisco pages were not re-read for this note.** Their grammar and the default-5 sentence are quoted as the
  ticket records them; the third row is a transcript, not a specification.

## What remains unresolved

* **`data`, `df-bit` and `size`.** The same vendor grammar carries the payload controls (`size 2000`, `df-bit`), and
  this console still refuses them - `docs/plans/mtu-and-fragmentation.md` is where that belongs, not here.
* **`ping ipv6` and a zoned link-local address** (`fe80::1%Gi0/0`) was not part of this question and is untested.
