# The two ageing timers: what a box accepts, what `0` means, and how it prints the value

**Question (one, narrow).** `docs/plans/aging-timers.md` holds the MAC-table age (300 s) and the ARP age
(14,400 s) as module constants and wants a keyboard for each. Before either key exists, two facts have to be
settled, because the plan was written against a contradiction it could not resolve: *what range does
`arp timeout <seconds>` accept - the `30 to 4294967295` one book gives, or no floor at all - and what does a
value of `0` mean?* The MAC timer's grammar is asked in the same breath because step 2 quotes this note for
it.

**Verdict: the 30-second floor belongs to IOS XR, not to IOS, and `0` is a documented value on both timers -
it means "never age".** Every IOS/IOS XE book that documents `arp timeout` states **no range at all** and
spells out `0` instead: "A value of zero means that entries are never cleared from the cache" (3850 IOS XE 3SE
command reference, the 15M&T and 12.4 ARP configuration guides). The `30 to 4294967295` sentence appears only
in the **IOS XR** books (CRS, NCS 5000, 8000), which describe a different implementation of the same command.
So the two "disagreeing books" are two products, not one product contradicting itself: an IOS-shaped console
must accept `0` and must **not** import the 30 s floor.

The MAC timer is the opposite shape: `{0 | 10-1000000}`, a **hole at 1-9** rather than a floor at 0 - `0` is
legal, `5` is not, `10` is.

## The evidence

| Source | What it says |
| --- | --- |
| [IP Addressing Services Command Reference, IOS XE 3SE (Catalyst 3850), `arp timeout`](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr/command/ipaddr-xe-3se-3850-cr-book/ipaddr-xe-3se-3850-cr-book_chapter_00.html) | Syntax `arp timeout seconds` / `no arp timeout seconds`, mode **interface configuration**. "Time (in seconds) that an entry remains in the ARP cache. **A value of zero means that entries are never cleared from the cache.**" Default "14400 seconds (4 hours)". **No range is given.** Usage: "This command is ignored when issued on interfaces that do not use ARP." |
| [IP Addressing: ARP Configuration Guide, IOS 15M&T](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr_arp/configuration/15-mt/arp-15-mt-book/arp-config-arp.html) | The task's step 4: "`arp timeout seconds` - Sets the length of time, in seconds, an ARP cache entry stays in the cache. **A value of zero means that entries are never cleared from the cache.** The default is 14400 seconds (4 hours)." Its sample line is `arp timeout 30`, the value a 30 s floor would just allow - and the sample says nothing about a floor. |
| [IP Addressing: ARP Configuration Guide, IOS 12.4](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr_arp/configuration/12-4/arp-12-4-book/arp-config-arp.pdf) | The same sentence for `0`, the same 14400 default, the same `arp timeout 30` sample. Ten years earlier, same rule. |
| [Cisco IOS IP Addressing Services Command Reference (book PDF)](https://www.dcc.fc.up.pt/~rprior/1920/AR/CiscoDocs/ipaddr-cr-book.pdf) | `arp timeout seconds` / `no arp timeout`; the *seconds* description is the advisory one - "The general recommended value for ARP timeout is the configured default value, which is 4 hours. If the network has frequent changes to cache entries, change the default to a shorter time period." That is a **recommendation about 4 hours**, not a floor of 30. |
| [IP Addressing Services Command Reference for Cisco CRS Routers, `arp timeout`](https://www.cisco.com/c/en/us/td/docs/routers/crs/software/ip-addresses/command/reference/b-ip-addresses-cr-crs/b-ipaddr-cr-crs_chapter_010.html) | IOS XR: "Range is **30 to 4294967295**." Default 14,400 s. Usage: applies per interface; local and static entries never time out; "The `show interfaces` command displays the ARP timeout value in hours:minutes:seconds, as follows: `ARP type: ARPA, ARP Timeout 04:00:00`". The same page is reproduced for [NCS 5000](http://www.cisco.com/c/en/us/td/docs/iosxr/ncs5000/ip-addresses/b-ip-addresses-cr-ncs5000/arp-commands.html) and [8000](https://cisco.com/c/en/us/td/docs/iosxr/cisco8000/ip-addresses/b-ip-addresses-cr-8k/arp-commands.html) - one platform family, three verbatim copies. |
| [Cisco Learning Network, "Switch Interface behaviour"](https://learningnetwork.cisco.com/s/question/0D53i00000Kt2dQCAR/switch-interface-behaviour) | The IOS side of the display, from a **2960S**: `ARP type: ARPA, ARP Timeout 04:00:00` in `show interface`. The same post also quotes the IOS XR range, which is how the two sentences got conflated in the first place. |
| [IP Addressing Services Command Reference, IOS XE 3SE (3850), Usage Guidelines](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr/command/ipaddr-xe-3se-3850-cr-book/ipaddr-xe-3se-3850-cr-book_chapter_00.html) | The **same book** that documents `0`: "The `show interfaces` EXEC command displays the ARP timeout value. The value follows the 'Entry Timeout:' heading" - `ARP type: ARPA, PROBE, Entry Timeout: 14400 sec`. A different spelling of the same number from the 2960S line above. |
| [Cisco IE 2000 Command Reference 15.0(2)EB, `mac address-table aging-time`](https://www.cisco.com/c/en/us/td/docs/switches/lan/cisco_ie2000/software/release/15_0_2_eb/command/reference/ie2000_cmdref/cli2.html) | Syntax `mac address-table aging-time {0 \| 10-1000000} [vlan vlan-id]`, **global configuration**. "`0` Disables aging." "`10-1000000` Aging time in seconds." Default 300. Static entries are never aged. |
| [CDP, LLDP, MAC and UDLD Configuration Guide, IOS XE 17.18 (C9000), "Configure MAC"](https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/lyr2-fwd/cdp-lldp-mac-udld/cdp-lldp-mac-udld-configuration-guide/c-configure-mac.html) | Current IOS XE: `mac address-table aging-time seconds [vlan vlan-id]`; "For seconds, the range is 0 to 1000000. A value of 0 disables aging." Default 300. Its `show mac address-table aging-time` sample is `Global aging time: 300` over a per-VLAN table (`Vlan` / `Aging Time`, rows `10 120`), which appears only because the sample set one. |
| [Cisco TAC, "Troubleshooting Network Latency and Packet Drops on Catalyst 9000"](https://www.cisco.com/c/en/us/support/docs/switches/catalyst-9300-series-switches/225617-troubleshooting-network-latency-and.html) (already cited in `research/show-spanning-tree-aging-time.md`) | A live capture: `show mac address-table aging-time` -> `Global Aging Time: 300`, capitalised `G`/`A`/`T`, beside `show spanning-tree`'s `Aging Time 300 sec`. |

## What is known

* **`arp timeout` lives in interface configuration mode** and **applies to the interface it is typed on**,
  never box-wide. Default **14,400 s = 4 hours**.
* **`0` means "never age"**, stated in IOS 12.4, IOS 15M&T and IOS XE 3SE - three books, three releases, one
  wording. It is a *value*, not an error.
* **IOS gives no numeric range** for `seconds`. The only range sentence in the family, `30 to 4294967295`, is
  IOS XR's (CRS/NCS 5000/8000 command references) - a different product with a different ARP implementation
  (`arp learning`, `arp purge-delay`, `Dynamic entry timeout` counters, no `04:00:00` display).
* **Local and static entries never time out** regardless of the timer (XR states it; IOS's `arp <ip> <mac>
  arpa` is the same object on both sides).
* **The MAC timer's grammar has a hole**: `{0 | 10-1000000}`. `0` is legal and disables ageing; `1`-`9` are
  not in the grammar at all; `10` is the lowest non-zero value. Default 300. Per-VLAN (`vlan <id>`, 1-4094) is
  a second object on the same command.
* **Two displays, one number.** `show interfaces` renders the ARP timer as `hh:mm:ss`
  (`ARP Timeout 04:00:00` on a 2960S) on IOS, and as `Entry Timeout: 14400 sec` on IOS XE 3850. `show mac
  address-table aging-time` renders `Global Aging Time: 300` on a Catalyst 9000 capture.

## What is inferred

* **The 30 s floor should not be modelled.** No IOS book gives it, and the one that says "change the default
  to a shorter time period" recommends a *smaller* number, not a bounded one. Importing XR's floor would make
  a line a 2960 takes (`arp timeout 10`) a refusal here, which is the direction this project treats as the
  worse error.
* **`04:00:00` is `hh:mm:ss`**, two digits each, zero-padded: 14,400 s is 4 h exactly, so the sample cannot
  distinguish padding from truncation on its own - but the same field carries a leading zero for the seconds
  and minutes in every capture of the line, and a `04:00:00` that dropped padding would print `4:0:0`, which
  no capture shows. Treated as settled.
* **`Global Aging Time:` is capitalised** on the platform this console imitates (Catalyst 9000 TAC capture);
  the 17.18 configuration guide lower-cases it (`Global aging time: 300`). The capture is a device, the guide
  is a transcription. Where they differ, the console follows the capture, as it does elsewhere.
* **`arp timeout` is accepted on a switchport and ignored**, following the IOS XE 3850 sentence "This command
  is ignored when issued on interfaces that do not use ARP" - a port with no IP address has no ARP cache. A
  Layer-2 switchport is exactly such an interface.

## What is unresolved

1. **The refusal a box prints for `mac address-table aging-time 5`.** The grammar excludes 1-9, but no capture
   of the refusal was found, and the 17.18 guide contradicts its own command reference by writing "the range is
   0 to 1000000" in prose while the CR prints `{0 | 10-1000000}`. Whether the box answers
   `% Invalid input detected at the marker.`, quotes a range, or silently ages at 10 is open.
2. **What `show interfaces` prints for `arp timeout 0`.** `04:00:00` is a duration; "never" has no `hh:mm:ss`.
   No capture shows the zero case on either side of the display split.
3. **Whether a Catalyst 2960 accepts `arp timeout` on a `switchport` at all**, as opposed to accepting it and
   ignoring it. The 3850 book's "ignored" sentence implies acceptance; a 2960 `?` menu would settle it.

## What would settle them

One 2960-class box: `mac address-table aging-time 5`, then `9`, then `10`, with the exact refusal text;
`interface Fa0/1` / `arp timeout 0` / `end` / `show interfaces Fa0/1`; and `arp timeout ?` on a switchport and
on an SVI, to see whether the menu offers the command on both. Each is one line of output and one paste.

## What this means for the code

`docs/plans/aging-timers.md` step 2 (`mac address-table aging-time`) may now be written against
`{0 | 10-1000000}`, default 300, with `0` meaning "no ageing" - not "age immediately" - and step 4
(`arp timeout`) against **0-4294967295, default 14400, per interface, `0` = never**, with no lower bound. The
two displays those steps print are pinned above: `Global Aging Time: 300` for step 3, and `ARP Timeout
hh:mm:ss` for step 4 if the stanza is ever given a detail view. Both keys change a config shape, so both still
need Jay's approval; this note settles the grammar they would be written to, not whether to write them.
