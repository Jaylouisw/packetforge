# `no ipv6 nd ra lifetime` is the way back to 1800, not a second way to set the value

**Question.** The printed line is `ipv6 nd ra lifetime <s>`. What does its `no` form do - restore the
default, refuse, or set the value again - and does the vendor's no form carry the seconds?

**Verdict.** It restores the default, and the vendor writes the no form with **no seconds in it**:
`no ipv6 nd ra lifetime`. PacketForge read the leading `no` into a `negated` flag and never looked at it on
the `lifetime` branch, so the bare form answered `% Incomplete command` and the long form (`no ipv6 nd ra
lifetime 900`) was *accepted*, answered with the set-receipt and wrote the value again - a `no` that did the
opposite of what it said, on a box that never had one.

## What the vendor says

* Cisco IOS IPv6 Command Reference, *ipv6 nd ra lifetime* (PDF, "IPv6 Commands: ipv6 mo to ipv6 ospf da"):
  > To configure the router lifetime value in IPv6 router advertisements on an interface, use the `ipv6 nd ra
  > lifetime` command in interface configuration mode. To restore the default lifetime, use the no form of
  > this command.
  >
  > `ipv6 nd ra lifetime seconds`
  > `no ipv6 nd ra lifetime`
  >
  > Command Default: The default lifetime value is 1800 seconds.

  https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipv6/command/ipv6-cr-book.pdf
* Cisco Catalyst 1200 and 1300 Switches CLI, *IPv6 Commands*: the same two lines - "To restore the default
  lifetime, use the no form of this command", `ipv6 nd ra lifetime seconds` / `no ipv6 nd ra lifetime` - and
  the same note that a non-zero Router Lifetime "should not be less than" the RA interval.
  https://www.cisco.com/c/en/us/td/docs/switches/campus-lan-switches-access/Catalyst-1200-and-1300-Switches/cli/C1300-cli/ipv6-commands.pdf
* Cisco CBS 250/350 CLI, *IPv6 Commands*: identical wording and syntax, default "3*<Maximum RA Interval>
  seconds" (600 s interval -> 1800 s).
  https://www.cisco.com/c/en/us/td/docs/switches/lan/csbms/CBS_250_350/CLI/cbs-350-cli-/ipv6-commands.pdf
* Aruba AOS-CX 10.16, *ipv6 nd ra lifetime*: the one vendor found that shows the optional value -
  `no ipv6 nd ra lifetime [<TIME>]` - and still defines it as "sets lifetime to the default of 1800 seconds",
  never as "remove the value named".
  https://arubanetworking.hpe.com/techdocs/AOS-CX/10.16/HTML/ip_services_8100-83xx-93xx-100xx/Content/Chp_IPv6_RA/IPv6_RA_cmds/ipv-nd-ra-lif-10.htm

The one thing every source agrees on is the *effect*: the no form is the default (1800 s), and with no other
`ipv6 nd` setting configured the line is simply not in the configuration - which is why the lifetime is
printed only when it differs from `ra.DEFAULTS.routerLifetime`.

## What changed

`_ipv6Nd()` in `engine/cli.js`, the `lifetime` branch:

* the bare `no ipv6 nd ra lifetime` restores 1800 s and answers
  `IPv6 RA router lifetime back to the default 1800s (it was 900s)`; `show running-config` drops the line,
  because the default is not a line the config owns.
* a bare `no` with nothing to remove refuses in the shape `no hostname` uses:
  `% No router lifetime set on R1 (it is the default, 1800s)` - and changes nothing.
* a value on the no line has to name the value in force (the rule `no ip route <dest> <mask> <gw> [<distance>]`
  already follows): `no ipv6 nd ra lifetime 1200` removes a configured 1200, and `no ipv6 nd ra lifetime 900`
  against a configured 1200 answers `% No router lifetime 900s set on R1 (it is 1200s) - nothing was removed`.
  Reading any number as "remove whatever is there" would delete a setting the line never named.
* `0` is a configured value ("do not use me as a default router"), not "nothing": the bare no removes it, and
  `show running-config` owns `ipv6 nd ra lifetime 0` because it differs from the default.
* the seconds field is validated by one shared check, so the no form refuses a word or an out-of-range number
  in the set form's own sentence (`% Invalid router lifetime "soon" ...`, `% Router lifetime out of range:
  70000 (0..65535)`).
* a device without `l3-forward` refuses the no form with the same capability sentence as the set form,
  before any state is touched.

`test/ipv6-nd-ra-lifetime-no-form.test.js` (34 assertions) holds the console to all of it.

## The ceiling: 0..9000 seconds, not the field's 65535 (settled 2026-12-08)

The console had taken the width of the *field* for the range of the *command*: `show ipv6 nd` encodes Router Lifetime in 16 bits
(RFC 4861 S4.2), and `encodeRa()` still writes exactly that, because an imported lab may hold any value the
wire can carry. But no Cisco CLI takes a value above 9000, and four of them say so in as many words:

| Source | Says |
|---|---|
| [Cisco Catalyst 1300 Switches CLI Guide, `ipv6 nd ra lifetime`](https://www.cisco.com/c/en/us/td/docs/switches/campus-lan-switches-access/Catalyst-1200-and-1300-Switches/cli/C1300-cli/ipv6-commands.html) (read from the page) | "The acceptable range is 0 or from <Maximum RA Interval> to 9000 seconds"; the chapter also gives the default lifetime as "3*<Maximum RA Interval> seconds" |
| [Cisco CBS 250/350 CLI, IPv6 Commands (PDF)](https://cisco.com/c/en/us/td/docs/switches/lan/csbms/CBS_250_350/CLI/cbs-250-cli/ipv6-commands.pdf) | the same sentence, the same default rule |
| [Cisco ASA Series General Operations CLI Configuration Guide 9.2, *ipv6 nd-ra-lifetime*](https://cisco.com/c/en/us/td/docs/security/asa/asa92/configuration/general/asa-general-cli/route-ipv6-neighbor.html) | "Valid values for the *value* argument range from 0 to 9000 seconds"; default 1800 (the ASA spells the command `ipv6 nd-ra-lifetime`) |
| [Cisco Nexus 9000 NX-OS 9.3 Unicast Routing Configuration Guide, *ra-lifetime*](https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus9000/sw/93x/unicast/configuration/guide/b-cisco-nexus-9000-series-nx-os-unicast-routing-configuration-guide-93x/b-cisco-nexus-9000-series-nx-os-unicast-routing-configuration-guide-93x_chapter_011000.html) | "The range is from 0 to 9000 seconds" beside an RA interval of "4 to 1800 seconds" |
| [Cisco IOS IPv6 Command Reference, *ipv6 nd ra lifetime*](https://www.cisco.com/c/en/us/td/docs/ios/ipv6/command/reference/ipv6_book/ipv6_07.html) | states no range at all, only the default (1800 s) - the silence that made this look unresolved |

So the derived rule is: the *command* is validated against 0..9000 (`MAX_ROUTER_LIFETIME_S` in
`engine/ra.js`, read by the one validator both directions of the line share), while the *encoder* keeps the
16-bit field (`WIRE_ROUTER_LIFETIME_MAX`). `ipv6 nd ra lifetime 9001` and `no ipv6 nd ra lifetime 9001` now
answer `% Router lifetime out of range: 9001 (0..9000)` instead of taking the line; 9000 is accepted; `0`
is unchanged; `soon` is still an invalid word rather than a range error.
`test/ipv6-nd-ra-lifetime-no-form.test.js` (42 assertions) and
`test/stated-range-is-the-enforced-range.test.js` pin both edges.

## What is inferred, and what would settle it

* **Inferred: the receipt.** IOS accepts a config line silently. This console prints a receipt for every line
  it accepts (the project's standing rule), so `IPv6 RA router lifetime back to the default 1800s (it was
  900s)` is this console's sentence, not a capture. No vendor source shows IOS printing anything here, and a
  `show running-config` on a real box after the no form would only confirm the absence of the line.
* **Unresolved: whether IOS accepts the seconds on the no line.** The documented spelling has none, and IOS's
  `no` prefix generally tolerates the full command with its arguments. A capture of `no ipv6 nd ra lifetime 900`
  typed at a box that holds 1200 - accepted-and-reset, or `% Invalid input` - would settle whether the
  value-must-match rule is stricter than the vendor. Refusing is the safe side of that line: it changes
  nothing and names what is set.
* **Still unresolved: the "or from <Maximum RA Interval>" floor.** Both Catalyst command lists give the range
  as *zero, or between the maximum RA interval and 9000*, which is also the RFC 4861 S6.2.1 rule ("either zero
  or >= Maximum Router Advertisement Interval"). This tree has no `ipv6 nd ra interval` command and no
  interval in `ra.DEFAULTS`, so there is no number for a floor to be measured against, and the interval's own
  default is where the vendors disagree: IOS prints "ND router advertisements are sent every 200 seconds"
  while the 1300 guide derives the default lifetime as `3 * <Maximum RA Interval>`, which with 200 s would be
  600 s rather than the 1800 s every box defaults to. A capture of `show ipv6 interface` plus
  `ipv6 nd ra lifetime 5` on a 2960 (accepted, or `% ... must be 0 or greater than or equal to ...`?) would
  settle both the floor and the default rule in one session.
