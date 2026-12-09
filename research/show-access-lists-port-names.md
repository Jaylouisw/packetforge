# `show access-lists`: does a numeric port come back as a number or as the platform's name?

**Question (one, narrow).** A rule is typed `access-list 100 permit tcp any any eq 80`. When
`show access-lists` prints that rule back, does the operand read `eq 80` or `eq www` - and if the platform
renames it, which ports have a name and which keep their number?

**Verdict: the name, for every port the platform's named-port list holds; the number for every other port.**
The list is the RFC 1700-era one IOS ships (34 names on the version read), so 80 prints as `www`, 53 as
`domain`, 21 as `ftp` - and 22, 443, 3389, 5060 keep their numbers, because this release has no name for them.
Adopted in `show access-lists`; the `show running-config` half is left as typed and recorded open below.

## The capture that settles it: one lab, both halves, one page

Cisco Networking Academy, *Lab - Configuring and Verifying Extended ACLs* (9.3.2.13) types two entries and
prints the table a page later:

```
R1(config)# access-list 100 permit tcp host 192.168.10.3 host 10.2.2.1 eq 22
R1(config)# access-list 100 permit tcp any any eq 80
...
R1# show access-lists
Extended IP access list 100
    10 permit tcp host 192.168.10.3 host 10.2.2.1 eq 22 (22 matches)
    20 permit tcp any any eq www (111 matches)
```

`eq 80` in, `eq www` out; `eq 22` in, `eq 22` out. That is the whole rule in two adjacent lines: the rewrite
happens (so the printer is not echoing the typed word), and it is name-driven (so a port without a name is not
given one).
<https://contenthub.netacad.com/legacy/RSE/5.02/hu/course/files/9.3.2.13%20Lab%20-%20Configuring%20and%20Verifying%20Extended%20ACLs.pdf>
(the same lab text mirrored at <https://id.scribd.com/doc/234116469/9-3-2-13-Lab-Configuring-and-Verifying-Extended-ACLs>)

## The second witness, and the list itself

TechRepublic, *Why you need to know Cisco IOS ACL port numbers* (Aug 2007) does the same thing from the prompt
and then prints the `eq ?` list:

```
Router(config)# access-list 158 permit tcp any any eq 80
...
10 permit tcp any any eq www
```

and, from the same article, the completion list the prompt offers - `bgp` 179, `chargen` 19, `cmd` 514,
`daytime` 13, `discard` 9, `domain` 53, `drip` 3949, `echo` 7, `exec` 512, `finger` 79, `ftp` 21, `ftp-data` 20,
`gopher` 70, `hostname` 101, `ident` 113, `irc` 194, `klogin` 543, `kshell` 544, `login` 513, `lpd` 515,
`nntp` 119, `pim-auto-rp` 496, `pop2` 109, `pop3` 110, `smtp` 25, `sunrpc` 111, `syslog` 514, `tacacs` 49,
`talk` 517, `telnet` 23, `time` 37, `uucp` 540, `whois` 43, `www` 80 - "34 common port numbers". The article's
own complaint is the other half of the rule: "the first two applications that I would add would be HTTPS at port
443 and RDP/Terminal Server at port 3389" - i.e. this IOS has no name for either, which is why a 443 rule prints
as `eq 443`.
<https://www.techrepublic.com/article/why-you-need-to-know-cisco-ios-acl-port-numbers/>

## Machine-recorded sessions agree

| Source | Shows |
| --- | --- |
| [ntc-templates, `cisco_ios_show_access-list.raw`](https://github.com/networktocode/ntc-templates/blob/master/tests/cisco_ios/show_access-list/cisco_ios_show_access-list.raw) | `10 permit tcp any host 192.168.1.100 eq ftp`; `10 permit tcp any eq www whois uucp domain ident host 10.10.10.10 tos normal`; `30 deny tcp any range www domain 10.10.10.10 0.0.0.255`. Names appear on the source operand as well as the destination, and inside a `range`. |
| [ntc-templates, `cisco_ios_show_access-list3.raw`](https://github.com/networktocode/ntc-templates/blob/master/tests/cisco_ios/show_access-list/cisco_ios_show_access-list3.raw) | The other side of the same table: `10 permit tcp any any eq 5060`, `50 ... eq 5090`, `17 deny tcp host 192.168.1.12 eq 12 host 192.168.2.30 eq 40` - ports with no name stay numbers, in both operand positions. |
| [Cisco IOS XE 3SE (Catalyst 3850) Security Command Reference, commands M to R, `permit` (IP)](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/security/m1/sec-m1-xe-3se-3850-cr-book/sec-m1-xe-3se-3850-cr-book_chapter_01.pdf) | A consolidation example prints `10 permit tcp any eq telnet any eq 450` and `30 permit tcp any eq ftp any eq 450` - 23 and 21 named, 450 not - after the entry was typed as `permit tcp any eq telnet ftp any eq 23 45 34`. |
| [ICAO REDDIG II network course, module 4](https://www.icao.int/sites/default/files/sp-files/SAM/Documents/2017-RLA03REDESIP/04%20REDDIG%20II_network_course_module_4_final.pdf) | `show ip access-lists MyACL2` → `10 permit tcp any any eq www`, `20 permit tcp any any eq 443`, `30 permit udp any host 192.0.2.1 eq domain`: `www` and `domain` named, `443` left as a number in the same table. |

The ICAO table is the useful one for 443: it sits between a `www` and a `domain` and is still a number, so the
rewrite is not "print a name for every well-known port" but "print the name this platform holds".

## The sample that disagrees, and why it was not followed

[Configure Commonly Used IP ACLs](https://www.cisco.com/c/en/us/support/docs/ip/access-lists/26448-ACLsamples.html)
prints a configuration block in which four rules are named (`eq www`, `eq telnet`, `eq smtp`, `eq pop3`) and the
next two are not (`eq 21`, `eq 20`) - and 21 and 20 *are* in the named list (`ftp`, `ftp-data`). Read as a device
echo, that would mean the printer sometimes keeps a number for a named port. Read as what it is - a configuration
the page is telling the reader to type, transcribed by hand - it says nothing about the printer, and it
contradicts a machine-recorded session in which port 21 comes back as `ftp`. The lab capture (typed `eq 80`,
printed `eq www`) is direct evidence of the rewrite and outranks a hand-written sample. It is recorded here
because it is the one page in hand that would licence a different rule.

## What this console printed

Measured on a `generic-router` in this worktree, one session:

```
Router-d1#show access-lists
Extended IP access list 100
    10 permit tcp any any eq 80
    20 permit tcp any host 10.0.0.5 eq 443
    30 deny ip any any
```

The second line was already right by accident (443 has no name), the first was the typed word echoed back where
a box prints `eq www`.

## What changed

* `engine/acl.js`: `PORT_DISPLAY_NAMES` - the 34-name list above minus 514 (see below) - with
  `displayPortName(port)` and `spellPorts(line)`. `spellPorts` rewrites only the word after `eq`/`gt`/`lt`,
  leaves every other character of the line alone (the column padding a standard entry carries is part of the
  text it is handed), and turns a name this console accepts but the platform does not (`http`, `dns`, `ssh`,
  `https`, `rdp`, `mysql`, ...) into the number the platform would hold.
* `engine/cli.js`: the `show access-lists` line goes through `spellPorts`. The counter key is still the typed
  text, so a rule's matches do not move when its printed form changes.
* `test/show-access-lists-port-names.test.js` (35 checks): nine named ports, five that keep their number,
  the alias spellings, `gt`/`lt`, `log` surviving, wildcards and `host` untouched, a standard list untouched, the
  helper called directly, and a real TCP flow to port 80 whose three packets show as `eq www (3 matches)`.

## Known, inferred, unresolved

**Known.** The printer resolves the operand to the platform's name when it has one; the lab capture and the
TechRepublic prompt show the rewrite from a typed number, and five captures show which ports keep numbers.

**Inferred.** That `gt` and `lt` operands are spelled the same way. Every capture in hand spells `eq` (and one
spells a `range`); the other two operators go through the same field on the same line, which is the reading
adopted here, but no capture shows a box printing `gt ftp`.

**Unresolved.**

* **`show running-config`.** The console still prints the line as it was typed (`eq 80`), because no capture in
  hand shows a typed numeric port coming back from `show run` as a name. A box regenerates that file from its
  parser, so the likely answer is that it rewrites there too; "likely" is not a capture, so the two views
  disagree for now, deliberately. `test/show-access-lists-port-names.test.js` pins the typed form, so the day the
  evidence arrives the change is one line and one assertion.
* **514.** `cmd` and `syslog` both name it and the `eq ?` list prints them adjacent, but no capture read shows
  which one a box prints. 514 therefore keeps its number rather than a coin-flip.
* **Names added after 12.4.** `bootps`, `bootpc`, `isakmp`, `ntp`, `snmp` are taken by this console and by later
  releases' prompts, and are not in the list read. If a 15.x/17.x capture shows one of them printing as a name,
  the table is short by that entry.
* **The over-accepted names.** This console takes `http`, `https`, `dns`, `ssh`, `rdp`, `mysql`, `sqlnet`,
  `msSql`, `radius`, `radius-acct` - words the 12.4 prompt does not offer. Whether a modern box takes any of them
  is a second question (an input-side one, about `% Invalid input` rather than about a printed line) and is not
  touched here; the display side prints the number, which is the only answer true on both readings.

## What would settle the rest

One 15.x or 17.x box: `access-list 100 permit tcp any any eq 80`, then `show running-config | include
access-list` (does the file say 80 or www?); the same with `eq 514` for the name question; `eq ?` on that release
for the full list; and `permit tcp any any gt 21` for the operator question.
