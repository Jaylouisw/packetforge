# The view word after `show ip`: `sh ip int br` is `interface`, and `show ip i` is ambiguous

**Question (one, narrow).** This console resolved the word after `show ip` with `===`, so the most-typed line in
every pasted session log was answered as a typo:

```
sw1#show ip int br      -> % Invalid show command: ip int br
```

Is `int` there a word a real IOS image takes, and which prefixes does the image call `% Ambiguous command`? The
previous note (`research/show-tail-abbreviation.md`, "What is unresolved" 1) left exactly this open: *"a pasted
`show ip ?` from a router image and from a LAN-switch image ... One capture of each would be enough."* One of those
captures was found.

**Verdict: `int` is `interface` and the line is accepted; the ambiguity verdict depends on the image's whole word
list, so the console now carries it.** `int` collides with nothing that image lists under `show ip`, and three
pasted sessions print `sh ip int br` with the table under it. `show ip i` collides with six words, and is now
refused as `% Ambiguous command` rather than called invalid - the distinction the vendor's error table draws
(`% Ambiguous command: "show ip i"` = "you did not enter enough characters"; `% Invalid input` = a word the box does
not have).

## What is known

**1. The vendor's rule is stated for keywords, with no position in it** - "You need to enter only enough characters
for the switch to recognize the command as unique" (Catalyst 2960 12.2(46)SE Software Configuration Guide, *Using
the Command-Line Interface*, `http://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/12-2_46_se/configuration/guide/scg1/swcli.pdf`;
the 2960-X 15.2(2)E routing guide repeats it under *Understanding Abbreviated Commands*). The same chapters define
the only refusal a shortened known word draws: `% Ambiguous command`, "You did not enter enough characters".

**2. A pasted `show ip ?` from a router image enumerates the position.** The capture
(`R1#show ip ?`, https://wannabelab.blogspot.com/2018/09/port-application-mapping-pam-on-cisco.html, read
2026-12-07) prints, in the blog post's own paste:

```
access-lists  List IP access lists                     masks        Masks associated with a network
accounting    The active IP accounting database        mfib         IP multicast forwarding information base
address       show ip address commands                 mobile       IP Mobility information
admission     Network Admission Control information    mrib         Multicast Routing Information Base
aliases       IP alias table                           mrm          IP Multicast Routing Monitor information
arp           IP ARP table                             mroute       IP multicast routing table
as-path-access-list  List AS path access lists         msdp         Multicast Source Discovery Protocol
auth-proxy    Authentication Proxy information          multicast    Multicast global information
bgp           BGP information                          nat          IP NAT information
cache         IP fast-switching route cache             nbar         Network-Based Application Recognition
cef           Cisco Express Forwarding                 nhrp         NHRP information
community-list List community-list                     ospf         OSPF information
ddns          Dynamic DNS                              pgm          PGM Reliable Transport Protocol
dfp           DFP information                          pim          PIM information
dhcp          Show items in the DHCP database          policy       Policy routing
dns           Show DNS information                     policy-list  List IP Policy list
dns-cache     Show addresses in DNS cache              port-map     Port to Application Mapping (PAM) information
drp           Director response protocol               prefix-list  List IP prefix lists
eigrp         Show IPv4 EIGRP                          protocols    IP routing protocol process parameters
explicit-paths Show IP explicit paths                  redirects    IP redirects
extcommunity-list List extended-community list         rib          Routing Information Base
flow          NetFlow switching                        rip          IP RIP
helper-address helper-address table                     route        IP routing table
host-list     Host list                                rpf          Display RPF information for multicast source
http          HTTP information                         rsvp         RSVP show commands
icmp          ICMP information                         rtp          RTP/UDP/IP header-compression statistics
igmp          IGMP information                         sap          Session Announcement Protocol cache
inspect       CBAC (Context Based Access Control)      sdee SDEE (Security Device Event Exchange) information
interface     IP interface status and configuration     sla          Service Level Agreement (SLA)
ips           IPS (Intrusion Prevention System)         slb          SLB information
irdp          ICMP Router Discovery Protocol           snat         IP NAT SNAT information
lisp          Locator/ID Separation Protocol           ssh          Information on SSH
local         IP local options                         static       Static operation
                                                       tcp          TCP/IP header-compression statistics
                                                       traffic      IP protocol statistics
                                                       traffic-export  Show ip traffic-export statistics
```

The paste's last row is cut mid-word (`trigger-authenticat`) and is left out of the table below; it changes no
prefix this note decides, because `tr` is already shared by `traffic` and `traffic-export`.

**3. The same spelling is accepted in pasted sessions.** From `research/show-tail-abbreviation.md` (re-checked, not
re-gathered): a 2960/3560 stack's own `ports.txt` attachment (`switch01# sh ip int br`), a `CoreSW1#sh ip int br |
ex un`, and `Router>sh ip int br` on a 2900 ISR. Every one prints the brief table under the shortened prompt line.

## What PacketForge did

`engine/cli.js` gained two tables and one resolver next to the `show ip` alias tables:

* `SHOW_IP_VIEW_DOORS` - the words this dispatcher actually branches on, plus the two pointer words and the `vrrp`
  alias `show ip ?` advertises: `access-lists, arp, bgp, dhcp, dns, interface, nat, ospf, protocols, route,
  traffic, vrrp`.
* `SHOW_IP_IMAGE_ONLY_WORDS` - every other word in the capture above (58 of them), carried **only** so a shared
  prefix is called ambiguous. When one of them is the only match, the console answers in the vendor's class rather
  than `% Invalid show command`: `show ip cef` prints ``% `show ip cef` is a view on the image this console imitates,
  not on this console (it keeps no table for it); `show ip ?` lists the views here``.

`resolveShowIpViewWord()` is called in `_show()` **before** the `brief` tail is resolved, because `sh ip int br` is
two shortenings on one line: `int` -> `interface` first, then the existing `br` -> `brief` step sees the whole view
word it was written for. A whole spelling is never touched (`show ip interface Gi0/0` keeps its port), and a prefix
matching nothing falls through to the old sentence.

| typed | words the image completes it with | outcome |
| --- | --- | --- |
| `int` | interface | **accepted** -> `show ip interface` (then `br` -> `brief`) |
| `rou` | route | accepted |
| `ar` | arp | accepted |
| `na` | nat | accepted |
| `dh` | dhcp | accepted |
| `os` | ospf | accepted |
| `bg` | bgp | accepted |
| `re` | redirects | accepted |
| `i` | icmp, igmp, inspect, interface, ips, irdp | `% Ambiguous command "show ip i": ...` |
| `in` | inspect, interface | ambiguous |
| `d` | ddns, dfp, dhcp, dns, dns-cache, drp | ambiguous |
| `dn` | dns, dns-cache | ambiguous |
| `a` | access-lists, accounting, address, admission, aliases, arp, as-path-access-list, auth-proxy | ambiguous |
| `c` | cache, cef, community-list | ambiguous |
| `p` | pgm, pim, policy, policy-list, port-map, prefix-list, protocols | ambiguous |
| `tr` | traffic, traffic-export | ambiguous |
| `ce` | cef | named as a view this console lacks |
| `add` | address | named as a view this console lacks |
| `zzzz` | - | `% Invalid show command: ip zzzz` (unchanged) |

`test/show-ip-view-word-abbreviation.test.js` pins 36 assertions: each accepted shortening prints the whole
spelling's answer byte for byte (including `sh ip int br` with both words short and `do show ip int br` from config
mode), each ambiguous prefix prints one line and names its rivals, `show ip in` names `inspect` - the assertion that
proves the image's list is being used, since this console's own table alone would have called it unique - and the
mode, the file and the invalid sentence are unchanged. The two suites that pinned the old refusal
(`test/show-tail-abbreviation.test.js`, `test/command-word-abbreviation.test.js`) now assert the new answer.

## What is inferred, and what a later run would need

* **A switch image's `show ip ?` was not captured.** The router list is the wider one (a 2960 has no `lisp`, `mobile`,
  `mfib`, `msdp`), so using it can only make *more* prefixes ambiguous, never fewer. A 2960 capture would shrink the
  rival list; it cannot turn an accepted prefix above into an ambiguous one, because every accepted prefix is unique
  in the wider list already.
* **`show ip v` resolves to `vrrp`, which no image lists there.** `show ip vrrp` is this console's alias for
  `show vrrp` (it predates this change), so its prefix is accepted for the same reason the whole spelling is. On a
  router `show ip v` matches nothing and is invalid input. The alias is kept rather than removed, but it is the one
  row in the table that is this console's word, not the image's.
* **`show ip interfaces brief` (plural) is still invalid**, as it was. `interfaces` is not a prefix of `interface`,
  and no capture read here shows a box taking it after `ip`; what people type is `show ip interface brief` or
  `sh ip int br`.
* **The same position under `show ipv6` is untouched.** `show ipv6 ?` on a current image lists `nd`, `neighbors`,
  `route`, `interface`, `dhcp`, `ospf`, `rip`, `bgp`, ... so `show ipv6 n` is ambiguous there, while this console has
  only `nd`. Settling it needs the same kind of capture plus, more importantly, the views themselves.
* **`show mac add` keeps its refusal** (two images disagree; `research/show-tail-abbreviation.md`). This run did not
  touch the `show mac` position.
* **The `% Ambiguous command` sentence is still this console's**, not IOS's (`% Ambiguous command:  "show ip i"` with
  a colon and two spaces). It now names the rivals, which the box does not, and the wording question is the one
  `research/command-word-abbreviation.md` records as separate and unsettled.
