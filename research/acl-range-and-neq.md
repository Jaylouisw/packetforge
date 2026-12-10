# `range` and `neq`: the box takes both, this console refuses both

**Question (one, narrow).** A rule is typed `access-list 100 permit tcp any any range 80 443`, and another
`access-list 100 permit tcp any any neq 443`. Does a box accept them, and when `show access-lists` prints the
line back, are the operands spelled by name the way an `eq` operand is?

**Verdict, in two halves.** A box accepts both: `range` takes two port values, `neq` one, and both are in the
IOS extended-ACL operator list beside `lt`/`gt`/`eq`. And a box prints a range's *two* operands through the same
name table it uses for `eq` - each operand independently, so a named one prints as a name even next to a number.
This console has neither operator: both are refused at the prompt, so there is no printed line to spell. The
printing rule is known; the capability is missing, and adding it is a new grammar, not a fidelity fix to a path
that exists - so it is recorded here and left for a scope decision. What the console *says* when a rule uses
one is not that question: a valid IOS line answered `% unexpected token "range"` reads as a typo, so each
unmodelled operand is now named, which is the change made here.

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

## The other two shapes: a source-side operand and a port list (settled, and named)

The 15S guide's task block is the capture that settles both, and it is a *printed* result rather than a syntax
line - the only one in hand that shows a box storing and echoing a list of ports:

```
Device(config-ext-nacl)# permit tcp any eq telnet ftp any eq 450 679
...
Device# show access-lists abc
Extended IP access list abc
10 permit tcp any eq telnet ftp any eq 450 679
```

and, from the same page's first example, `permit tcp any eq telnet ftp any eq 23 45 34` printing back unchanged.
Three rules follow, all of them read off the vendor's own output rather than inferred from its syntax:

* **A port list prints space-separated after the operator**, each port spelled through the same name table as the
  single form - `telnet` and `ftp` are names, `23 45 34` are numbers, exactly the mix an `eq` line already shows.
* **The list is `eq`/`neq`-only and named-extended-only**: "You can configure up to 10 ports after the **eq** and
  **neq** operators", "All other operators require one port number", and the feature "can be used only with
  named, extended ACLs". So a numbered list - the only kind this console defines - cannot hold one at all.
* **Nothing is merged automatically.** The `abc` capture starts as four one-port entries (10/20/30/40) differing
  only in port, and they stay four entries until the operator deletes them and retypes the list. A box does not
  collapse equivalent rules on its own, so the four-line form is not a printing of one stored list.

The same page fixes the placement rule for the source operand: "If the operator is positioned after the source
and source-wildcard arguments, it must match the source port." Its examples exercise both slots in one line
(`any eq telnet ... any eq 450 679`), so a source list and a destination list coexist on one entry.

Source: <https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/sec_data_acl/configuration/15-s/sec-data-acl-15-s-book/sec-create-ip-al-filter.html>
(the "Configuring an Access Control Entry with Noncontiguous Ports" task, its Step 6 example, and the two
"Configuration Examples" sections).

## What this console does today

`PORT_OPS` is `['eq', 'gt', 'lt']` (`engine/acl.js:16`); the extended-entry loop takes a token as a port operator
only if it is in that list (`engine/acl.js:344-370`), so none of the forms above is stored, counted or printed.
`portMatches` (`engine/acl.js:202`) has arms for those three only, `spellPorts` (`engine/acl.js:187`) rewrites
only the word after them, and there is no `?` completion on the operand (`eq ?` is read as a port value and
refused, `% bad port value "?"`), so the words a box would offer are not suggested either.

What was wrong was the **sentence**, and that is now fixed. Measured before, on `0f706438`, one `generic-router`,
nothing cabled:

```
Router(config)# access-list 100 permit tcp any any range 80 443
% unexpected token "range"
Router(config)# access-list 100 permit tcp any any neq 443
% unexpected token "neq"
Router(config)# access-list 100 permit tcp any eq 80 any
% invalid IPv4 address "eq"
Router(config)# access-list 100 permit tcp any any eq 80 443
% unexpected token "443"
```

Three of the four read as a typo in a line the box takes, and the third is worse than that: `any eq 80` is the
ordinary way to filter a *source* port, and the console answered it with the sentence a misspelt address gets -
so a technician went looking for a spelling mistake in the vendor's own example. Measured after
(2026-12-09, same device):

```
Router(config)# access-list 100 permit tcp any any range 80 443
% `range 80 443` is not modelled: a box takes `range <low> <high>`, two ports, each printed by name on its
  own; this console matches one destination port with eq, gt or lt, and nothing was added
Router(config)# access-list 100 permit tcp any any neq 443
% `neq 443` is not modelled: a box takes `neq <port>`, and up to ten ports after it in a named extended list;
  this console matches one destination port with eq, gt or lt, and nothing was added
Router(config)# access-list 100 permit tcp any eq 80 any
% `eq 80` is not modelled: a box matches the source port when the operator follows the source and the
  destination port when it follows the destination; this console matches one destination port with eq, gt or
  lt, and nothing was added
Router(config)# access-list 100 permit tcp any any eq 80 443
% `eq 80 443` is not modelled: a box takes up to ten ports after `eq` or `neq`, in a named extended list; this
  console matches one destination port with eq, gt or lt, and nothing was added
```

(The lines are one physical line each on the console; they are wrapped here.) The words are the shape
`interface range` and the VLAN-list refusal already use - what a box takes, what this console does instead, and
that nothing changed - and the operand is echoed as typed (`RANGE 80 443` comes back in capitals). A bare
`range` names the operator rather than the two missing operands, because the operator is the part this console
cannot express.

## What implementing it would take (not done here)

1. grammar: `PORT_OPS` gains `neq` (one value) and `range` (two); `parseEntry` consumes one or two operands and
   stores `{ op, value }` or `{ op, lo, hi }`; the two-value form needs the keyword's second word consumed rather
   than treated as an unexpected token.
2. matching: `portMatches` gains `neq` (port !== value) and an inclusive `range` arm.
3. printers: `spellPorts` gains a `range` rule that rewrites both words, and `neq` joins its alternation; the
   config printer (`engine/cli.js:10702`) and the table (`engine/cli.js:9624`) then need no change of their own.
4. the in-console help text and the list of operators.

That is a new operator in an existing grammar, a new match arm, and two new words on a printed table: a feature
by this repository's definition, and this job's rules exclude features. It is also the only way to reproduce
three of the five lines quoted above. The other two shapes cost more again:

5. a source-side operand needs a second port slot (`{ side: 'source' | 'destination', op, value }`) and a
   match arm reading the packet's source port, plus `spellPorts` rewriting the operator's operand on
   whichever side it sits.
6. a port list turns every operator's value into a list, adds a membership arm to `portMatches`, and makes
   the printers join the values with single spaces - and a numbered list would still refuse it, because
   the vendor's feature is named-extended-only and this console has no named door to put it in.

## Unresolved, and what would settle it

* **A `neq` operand that has a name.** No capture in hand prints a `neq` line. The rule above predicts `neq www`,
  and the port-list capture spells its operands by name in the same field (`eq telnet ftp`) - but that is
  inference from a sibling operator, not a capture of a `neq` line.
* **The saved config.** Whether `show running-config` keeps `range 80 443` numeric or writes `range www 443`
  (the question `docs/plans/acl-running-config-port-operand.md` answers for `eq`) - no `show run` capture of a
  range line, or of a port list, has been read.
* **A descending range** (`range 443 80`): rejected, or stored and never matched? No capture.
* **Whether a port list is printed from the parsed entry in the saved file.** Every 15S example is a `show
  access-lists`; none shows `show running-config` for a list.

One device session settles all four: type `range 80 443`, `range 443 80`, `neq 80` and `eq 23 45 34 43` into one
named extended list, then `show access-lists` and `show running-config | include access-list`.

## What the model does now

`engine/acl.js` gains `portOperandRefusal()`: the four shapes above are refused with the operand as typed, what a
box takes, what this console does instead, and that nothing was added. The operator set, the two match arms and
the printers are untouched - `eq`/`gt`/`lt` behave exactly as they did, and a word that is not an operator keeps
the parser's sentence (`% unexpected token "junk"`). `test/acl-port-operand-refusal.test.js` - 62 checks: the
four measured lines and their two-word spellings, capitals echoed back, `show running-config` byte-identical with
no list created, an existing rule left alone, and the modelled operators still taken and still printed by name
(`eq 80` prints `eq www`).

Code citations in this note are the file as it stands after that change.

## What this changes in the notes beside it

`research/show-access-lists-port-names.md` recorded a range's operand as the one thing its captures did not
settle; the three captures above settle the printing, and that note now points here for the missing operator.
