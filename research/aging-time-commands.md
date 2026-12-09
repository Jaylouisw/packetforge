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

The MAC timer is the opposite shape: `{0 | 10-1000000}` on the switches this console imitates, a **hole at
1-9** rather than a floor at 0 - `0` is legal, `5` is not, `10` is. The hole belongs to the *image*: a
6500/7600 takes `{0 | 5-1000000}` (second pass below), so the same `5` is a legal line on a Supervisor 720.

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
* **The MAC timer's grammar has a hole, per image.** On the 2960/2960-X/2960-L/C1000/IE 2000/C9000 books
  it is `{0 | 10-1000000}`: `0` is legal and disables ageing, `10` is the lowest non-zero value, and `1`-`9`
  are not offered. The box's own `?` menu prints those as **two tokens** (`<0-0>` and `<10-1000000>`), so a
  `5` is a non-token rather than a small value. The hole is not IOS's: the 6500/7600 grammar is
  `{0 | 5-1000000}` from 12.2(18)SXF5 on, and the 2600/3600/3700 routers take `10-1000000` with no zero at
  all. Default 300. Per-VLAN (`vlan <id>`, 1-4094) and `routed-mac` (SE720, 12.2(18)SXE) are two further
  objects on the same command.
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

## Second pass, 2026-12-09: the box's own `?` menu, and the two older grammars

The first pass could not settle the hole from prose, because the same vendor writes "the range is 0 to
1000000" in a configuration guide while its command reference prints `{0 | 10-1000000}`. A device's help
menu is not prose: it is the parser's own list of accepted tokens. Two more captures settle that, and one
older command reference corrects a claim this note made too absolutely.

| Source | What it says |
| --- | --- |
| [Troubleshooting Network Latency and Packet Drops on Catalyst 9000, "Configuring MAC Aging and ARP Timeout"](https://www.cisco.com/c/en/us/support/docs/switches/catalyst-9300-series-switches/225617-troubleshooting-network-latency-and.html) | A live C9000 session: `mac-address-table aging-time ?` -> `<0-0>  Enter 0 to disable aging` / `<10-1000000>  Aging time in seconds` - **two tokens**, not one 0-1000000 range. The same menu's second level is `routed-mac`, `vlan`, `<cr>`. Further down the same paste, `interface vlan 1` / `arp timeout 300` / `do show interface vlan 1` -> `ARP type: ARPA,` `ARP Timeout 00:05:00`. |
| [Cisco IOS LAN Switching Command Reference, `mac-address-table aging-time`](https://www.cisco.com/c/en/us/td/docs/ios/lanswitch/command/reference/lsw_book/lsw_m1.html) | Three grammars on one page. **Catalyst switches and 7600**: `mac-address-table aging-time seconds [routed-mac \| vlan vlan-id]`, "Valid values are **0, and from 5 to 1000000** seconds". Command history: `12.2(18)SXF5` - "The minimum value for the *seconds* argument was changed from 10 to **5**"; `12.2(18)SXE` added `routed-mac`, Supervisor Engine 720 only. **2600/3600/3700 routers**: "Valid entries are from 10 to 1000000 seconds" - **no zero at all**. |
| [Community: "How to see the present mac-table aging time/refresh time"](https://community.cisco.com/t5/switching/how-to-see-the-present-mac-table-aging-time-refresh-time/m-p/2302229/highlight/true) | A 2013 paste from a real switch, no VLAN override set: `Global Aging Time: 300` / `Vlan    Aging Time` / `----    ----------` and nothing after the rule - the block's **empty case**, and the same capitalisation and column gap as the 2026 capture. |
| [Catalyst 1000 Consolidated Platform Command Reference, 15.2(7)Ex](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst1000/software/releases/15_2_7_e/command_reference/b_1527e_1000_cr.pdf) | The **shape** of a parser reject on a switch: `Device(config-if)# power inline auto` / `^` / `% Invalid input detected at '^' marker.` - the caret sits on a line of its own under the offending token, then the `%` sentence. (The case is a command the port does not support, not a bad number, but it is the same reject path.) |
| [Cisco Learning Network, "Switch Interface behaviour" (2960S)](https://learningnetwork.cisco.com/s/question/0D53i00000Kt2dQCAR/switch-interface-behaviour) | `#show int gig 1/0/1` on a **switchport**: `ARP type: ARPA, ARP Timeout 04:00:00`. The timer line is printed on a port that has no IP address. |
| [ARP FAQ, "Why are some dynamic ARP entries still present ..."](https://www.cisco.com/c/en/us/support/docs/ip/address-resolution-protocol-arp/117398-qanda-arp-timeout-00.html) | `show interfaces gi0/0/2 \| include ARP` on an ASR1k -> `ARP type: ARPA, ARP Timeout 04:00:00`, the default on a router. |
| [IP Addressing: ARP Configuration Guide, 15M&T](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr_arp/configuration/15-mt/arp-15-mt-book/arp-config-arp.html) | The counter-example for the same line: the guide's 12.x-era sample prints `ARP Timeout 4:00:00`, **unpadded**, while every device capture prints `04:00:00`. A transcription, not a second spelling. |

### What the menu settles

* **`5` is not a small value, it is a non-token.** The box offers `<0-0>` and `<10-1000000>` as two separate
  entries; a `5` matches neither, so it cannot be "clamped up to 10" or read as a short 10. Whatever text the
  refusal uses, the *decision* is a parser reject, not a range comparison - which is why no IOS book has a
  sentence to quote for it.
* **The second level is real.** `routed-mac` and `vlan` are tails of the same command (the 6500 reference
  dates `routed-mac` to 12.2(18)SXE, SE720 only). A console that will one day take the global number has two
  named tails to refuse: the per-VLAN object (already out of scope in the plan) and the routed-MAC interval,
  which needs an RM bit this model does not have.
* **The hole is the image's, not IOS's.** The 6500/7600 grammar is `{0 | 5-1000000}` since 12.2(18)SXF5, so
  `5` is a legal line on a Supervisor 720 and the same line is refused on a 2960-class image; the
  2600/3600/3700 routers take `10-1000000` and **no** `0`, so "zero disables ageing" is a switch fact, not a
  router fact. The first pass wrote "`1`-`9` are in no grammar at all" - true of the image this console
  imitates, false of the family it belongs to. Corrected in "What is known" above.

### What the ARP capture settles

`arp timeout 300` printed back as `ARP Timeout 00:05:00` proves the field is a **conversion of the
per-interface value into zero-padded `hh:mm:ss`**, not a rendering of 14,400 or of the box default: 300 s is
five minutes and prints as `00:05:00`. The same line prints on a 2960S switchport with no IP address, so the
field exists on L2 ports; the 12.x guide's `4:00:00` is the only unpadded spelling found anywhere and is a
book's sample, not a device's.

## What is unresolved

1. **The refusal a box prints for `mac address-table aging-time 5`.** Narrowed, not closed. The `?` menu
   shows `<0-0>` and `<10-1000000>` as separate tokens, so the box has no `5` to round or clamp: the answer is
   a parser reject, and the shape of a parser reject on a switch is now captured - a caret line under the
   offending token, then `% Invalid input detected at '^' marker.` (Catalyst 1000, `power inline auto` on a
   non-PoE port). What is still uncaptured is that sentence with a **number** under the caret, and whether the
   image the console imitates behaves like the 2960 books (refuse `5`) or like the 6500 (accept it). A 2960
   refuses; a Supervisor 720 on 12.2(18)SXF5+ does not.
2. **What `show interfaces` prints for `arp timeout 0`.** `04:00:00` is a duration; "never" has no `hh:mm:ss`.
   No capture shows the zero case on either side of the display split.
3. **Whether a Catalyst 2960 accepts `arp timeout` on a `switchport` at all**, as opposed to accepting it and
   ignoring it. Narrowed: a 2960S prints `ARP type: ARPA, ARP Timeout 04:00:00` on a switchport, so the timer
   field exists on a port with no IP address and the value shown there is not "none". Whether the *command* is
   taken on that port (the 3850 book's "ignored" sentence implies yes; the Catalyst 1000's caret reject for
   `power inline auto` on a port without PoE shows boxes do refuse whole commands by port) is still open - a
   2960 `arp timeout ?` on a switchport would settle it.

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

Four details the second pass adds for those steps, none of them a change of plan:

* **Step 2's `?` menu, if the console ever prints one.** The two entries are `<0-0>` and `<10-1000000>`, with
  the vendor's own glosses (`Enter 0 to disable aging`, `Aging time in seconds`). A menu is the one place a
  console may *show* the hole rather than describe it, and printing `<0-1000000>` there would teach an
  operator that `5` is legal on a box that refuses it.
* **Two tails to refuse by name, not one.** `vlan <id>` is already out of scope in the plan; `routed-mac` is
  the second, and it is a `Supervisor Engine 720` object (12.2(18)SXE) this model has no bit for. The 6500/7600
  grammar (`5-1000000`) is a third image to keep out of a 2960's parser: the number must come from the image's
  grammar, not from the family's union.
* **Step 3's block, in full.** Empty case, from a 2013 device paste: `Global Aging Time: 300`, then
  `Vlan    Aging Time`, then `----    ----------`, and nothing after the rule until a VLAN has its own value
  (the 17.18 guide's sample adds a `10` / `120` row there, with its column spacing collapsed by transcription,
  so the row's padding is not pinned - only the two headings and their 4-dash / 10-dash rule are). Capital
  `G`/`A`/`T` in both captures; the guide's lowercase is a transcription. The view is three lines on a default
  box, not one.
* **Step 4's display needs a conversion, not an echo.** `arp timeout 300` prints as `ARP Timeout 00:05:00`:
  seconds in, zero-padded `hh:mm:ss` out, resolved per interface, and printed on a switchport as well as an
  SVI. `arp timeout 0` is still uncaptured; the only honest options for it are `00:00:00` (the same
  conversion applied) or a word, and the note does not pick one.
