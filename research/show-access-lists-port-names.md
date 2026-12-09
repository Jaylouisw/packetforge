# `show access-lists`: does a numeric port come back as a number or as the platform's name?

**Question (one, narrow).** A rule is typed `access-list 100 permit tcp any any eq 80`. When
`show access-lists` prints that rule back, does the operand read `eq 80` or `eq www` - and if the platform
renames it, which ports have a name and which keep their number?

**Verdict: the name, for every port the platform's named-port list holds; the number for every other port.**
The list is the RFC 1700-era one IOS ships (34 names on the version read), so 80 prints as `www`, 53 as
`domain`, 21 as `ftp` - and 22, 443, 3389, 5060 keep their numbers, because this release has no name for them.
Adopted in both printers: `show access-lists` and `show running-config`, which a box regenerates from the same
parsed entry, so a rule typed `eq 80` is *saved* as `eq www` too (the second half of this note, settled below).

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

## The running-config half: the file says `www` too

The question this note first left open - does `show run` echo the typed number - has a capture on each of two
releases. IOS regenerates the configuration file from the parsed ACE rather than replaying the keystrokes, and
the port field is one of the fields that comes back spelled.

**The cleanest pair, one device, one session.** Cisco Networking Academy, *Lab - Troubleshooting ACL
Configuration and Placement* (4.4.2.11, instructor version; IOS 15.4(3) on a 1941) types the corrected rule and
then prints the whole file at the end of the lab:

```
HQ(config)# no access-list 121
HQ(config)# access-list 121 permit tcp any host 192.168.4.1 eq 80
...
Router HQ (Corrected)
HQ# show run
Building configuration...
...
access-list 121 permit tcp any host 192.168.4.1 eq www
access-list 121 deny   icmp any host 192.168.4.1
```

80 goes in, `www` comes out of `show run`. The same file keeps `eq 443` and `eq 22` as numbers (the lab's own
working config contains `permit tcp host 192.168.2.3 eq 443`), so the rewrite is the same name-driven one
`show access-lists` performs, not a blanket "spell everything" rule.
<https://is.muni.cz/el/fi/podzim2018/PV233/um/materialy_acl_extended/4.4.2.11_Lab_-_Troubleshooting_ACL_Configuration_and_Placement_-_ILM.pdf>
(mirrored, same text: <https://itexamanswers.net/4-4-2-11-lab-troubleshooting-acl-configuration-and-placement-answers.html>)

**A second release, and the giveaway that the file is regenerated.** A 1760 on IOS 12.2, in a Cisco Community
thread titled *Access list not saving correctly*: the operator types

```
Router(config-ext-nacl)# deny tcp any 128.121.0.0 255.255.0.0 eq 80
```

and the box holds

```
10 deny tcp any 0.0.0.0 255.255.0.0 eq www
```

The mask has been normalised as well, which is the signature of a line rebuilt from the parse tree - and the
operator's own complaint is about exactly that: "I don't understand why ... `eq 80` gets changed to ... `eq www`".
<https://community.cisco.com/t5/other-security-subjects/access-list-not-saving-correctly/td-p/339126>

**The `range` operand: both ends are spelled, and settled since.** Three captures agree - `range domain 123`
(a name beside a number, Cisco's IOS 12.4(22)T ACL 185), `range www domain` (both named, ntc-templates) and
`range 12 15` / `range 137 445` (neither named) - so each end of a range goes through the same table on its own.
Nothing here applies that rule, because this console refuses `range` at the prompt: the operator is not in
`PORT_OPS`, so the line never reaches a printer. `research/acl-range-and-neq.md` holds the captures and what
adding the operator would take.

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

Measured again after the file was fixed, same router, the same rule:

```
Router-d1(config)#access-list 100 permit tcp any host 10.0.0.5 eq 80
Router-d1#show running-config
...
access-list 100 permit tcp any host 10.0.0.5 eq www
access-list 100 deny ip any any
```

and the printed file replays: re-entering those two lines on a box with the list removed gives `eq www` back
and the flow to port 80 is still permitted (`test/show-access-lists-port-names.test.js`).

## What changed

* `engine/acl.js`: `PORT_DISPLAY_NAMES` - the 34-name list above minus 514 (see below) - with
  `displayPortName(port)` and `spellPorts(line)`. `spellPorts` rewrites only the word after `eq`/`gt`/`lt`,
  leaves every other character of the line alone (the column padding a standard entry carries is part of the
  text it is handed), and turns a name this console accepts but the platform does not (`http`, `dns`, `ssh`,
  `https`, `rdp`, `mysql`, ...) into the number the platform would hold.
* `engine/cli.js`: the `show access-lists` line goes through `spellPorts`, and so does the `access-list <n> ...`
  line `show running-config` writes. The counter key is still the typed text, so a rule's matches do not
  move when its printed form changes.
* `test/show-access-lists-port-names.test.js` (40 checks): nine named ports, five that keep their number,
  the alias spellings, `gt`/`lt`, `log` surviving, wildcards and `host` untouched, a standard list untouched, the
  helper called directly, a real TCP flow to port 80 whose three packets show as `eq www (3 matches)`, and the
  file: the saved line reads `eq www`, the `deny` line is untouched, and the printed config replayed onto a
  port with the list removed restores the same rule and still permits port 80.

## Known, inferred, unresolved

**Known.** The printer resolves the operand to the platform's name when it has one; the lab capture and the
TechRepublic prompt show the rewrite from a typed number, and five captures show which ports keep numbers.

**Inferred.** That `gt` and `lt` operands are spelled the same way. Every capture in hand spells `eq` (and one
spells a `range`); the other two operators go through the same field on the same line, which is the reading
adopted here, but no capture shows a box printing `gt ftp`.

**Unresolved.**

* **`range` and `neq` as operators.** The printing is settled (see above) and unimplemented: neither word is in
  this console's grammar, so a range line is refused at entry rather than printed unspelled
  (`research/acl-range-and-neq.md`).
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

`access-list 100 permit tcp any any eq 514`, then `show running-config | include access-list` (does the file say
514, `cmd` or `syslog`?); `eq ?` on a 15.x/17.x release for the full name list; and `permit tcp any any gt 21` for
the operator question. A `neq` line is the one operator the captures here never print -
`research/acl-range-and-neq.md`.
