# `range` and `neq`: the box takes both, this console refuses both

**Question (one, narrow).** A rule is typed `access-list 100 permit tcp any any range 80 443`, and another
`access-list 100 permit tcp any any neq 443`. Does a box accept them, and when `show access-lists` prints the
line back, are the operands spelled by name the way an `eq` operand is?

**Verdict, in two halves.** A box accepts both: `range` takes two port values, `neq` one, and both are in the
IOS extended-ACL operator list beside `lt`/`gt`/`eq`. And a box prints a range's *two* operands through the same
name table it uses for `eq` - each operand independently, so a named one prints as a name even next to a number.
This console has neither operator: both are refused at the prompt, so there is no printed line to spell. The
printing rule is known; the capability is missing, and adding it is a new grammar, not a fidelity fix to a path
that exists - so it is recorded here and left for a scope decision.

## A box takes both (input side, settled)

IOS command reference for `permit` (IP), and the IOS XE books that carry the same text:

> *operator* - (Optional) Compares source or destination ports. Possible operands include **lt** (less than),
> **gt** (greater than), **eq** (equal), **neq** (not equal), and **range** (inclusive range). ... The **range**
> operator requires two port numbers. All other operators require one port number.

- <https://www.cisco.com/E-Learning/bulk/public/tac/cim/cib/using_cisco_ios_software/cmdrefs/permit.htm>
- IOS XE 3SE (Catalyst 3850) Security Command Reference, commands M-R, `permit` (IP):
  <https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/security/m1/sec-m1-xe-3se-3850-cr-book/sec-m1-xe-3se-3850-cr-book_chapter_01.pdf>
- Security Configuration Guide: ACLs, IOS 15SY, *Creating an IP Access List to Filter IP Options, TCP Flags,
  Noncontiguous Ports* - the same five operators, and the sentence "You can configure up to ten ports after the
  **eq** and **neq** operators", i.e. the multi-port form `eq 23 45 34 43`:
  <https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/sec_data_acl/configuration/15-sy/sec-data-acl-15-sy-book/sec-create-ip-al-filter.html>

## How the two operands print (settled - three captures, no contradiction)

| Source | Line in the table |
| --- | --- |
| Cisco, *Identifying Incidents Using Firewall and Cisco IOS Router Syslog Events*, ACL 185 on IOS 12.4(22)T | `10 deny tcp 172.16.1.0 0.0.0.255 host 192.168.2.1 range domain 123 (355 matches)`; `20 ... range 137 445 log ...`; `30 ... range 500 1024 log-input ...` |
| ntc-templates, `cisco_ios_show_access-list.raw` (machine-recorded) | `30 deny tcp any range www domain 10.10.10.10 0.0.0.255`; `16 deny udp host 192.168.1.3 host 192.168.2.12 range 12 15` |
| Cisco ASA 7.2 `show access-list OUTSIDE`, same document | `... deny tcp host 192.168.208.63 host 192.168.150.77 range www 123 log ...` |

Sources: <https://sec.cloudapps.cisco.com/security/center/resources/identify_incidents_via_syslog>,
<https://github.com/networktocode/ntc-templates/blob/master/tests/cisco_ios/show_access-list/cisco_ios_show_access-list.raw>.

The two rows that discriminate are `range domain 123` and `range www domain`. The first names port 53 and leaves
123 a number inside the same range; the second names both ends. Read with `range 137 445` and `range 500 1024`
(neither end has a name), the rule is "each operand goes through the table on its own" - the rule `spellPorts`
already applies to `eq`, applied twice. Note that 123 is `ntp` in this console's *accepted* names but not in
`PORT_DISPLAY_NAMES`, so `range domain 123` is exactly what the existing table would print: none of these five
lines needs a new name.

## What this console does today

Measured on `0f706438`, one `generic-router`, nothing cabled:

```
Router(config)# access-list 100 permit tcp any any range 80 443
% unexpected token "range"
Router(config)# access-list 100 permit tcp any any range www 443
% unexpected token "range"
Router(config)# access-list 100 permit tcp any any neq 443
% unexpected token "neq"
```

`PORT_OPS` is `['eq', 'gt', 'lt']` (`engine/acl.js:16`); the extended-entry loop takes a token as a port operator
only if it is in that list and otherwise fails the line (`engine/acl.js:301-307`), so the entry is never stored,
counted or printed. `portMatches` (`engine/acl.js:202`) has arms for `eq`/`gt`/`lt` only, and `spellPorts`
(`engine/acl.js:187`) rewrites only the word after those three. There is no `?` completion on the operand here
(`eq ?` is read as a port value and refused, `% bad port value "?"`), so the words a box would offer are not
suggested either.

## What implementing it would take (not done here)

1. grammar: `PORT_OPS` gains `neq` (one value) and `range` (two); `parseEntry` consumes one or two operands and
   stores `{ op, value }` or `{ op, lo, hi }`; the two-value form needs the keyword's second word consumed rather
   than treated as an unexpected token.
2. matching: `portMatches` gains `neq` (port !== value) and an inclusive `range` arm.
3. printers: `spellPorts` gains a `range` rule that rewrites both words, and `neq` joins its alternation; the
   config printer (`engine/cli.js:10668`) and the table (`engine/cli.js:9590`) then need no change of their own.
4. the in-console help text and the list of operators.

That is a new operator in an existing grammar, a new match arm, and two new words on a printed table: a feature
by this repository's definition, and this job's rules exclude features. It is also the only way to reproduce
three of the five lines quoted above.

## Unresolved, and what would settle it

* **A `neq` operand that has a name.** No capture in hand prints a `neq` line. The rule above predicts `neq www`;
  that is inference from the operator sharing the operand field with `eq`, not a capture.
* **The saved config.** Whether `show running-config` keeps `range 80 443` numeric or writes `range www 443`
  (the question `docs/plans/acl-running-config-port-operand.md` answers for `eq`) - no `show run` capture of a
  range line has been read.
* **Multi-port `eq`/`neq`** (`eq 23 45 34 43`, "up to ten ports" per the 15SY guide): how a box prints it, and
  whether a numbered list takes it as well as a named one. Neither the grammar nor the printer has a place for a
  list of values.
* **A descending range** (`range 443 80`): rejected, or stored and never matched? No capture.

One device session settles all four: type `range 80 443`, `range 443 80`, `neq 80` and `eq 23 45 34 43` into one
numbered list, then `show access-lists` and `show running-config | include access-list`.

## What this changes in the notes beside it

`research/show-access-lists-port-names.md` recorded a range's operand as the one thing its captures did not
settle; the three captures above settle the printing, and that note now points here for the missing operator.
