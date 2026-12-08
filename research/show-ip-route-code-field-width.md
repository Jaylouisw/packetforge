# `show ip route`: how wide is the code field, and in which column does the destination start?

**Question (one, narrow).** In a `show ip route` row the letter (`C`, `S*`, `O`, …) is followed by a run of
spaces before the destination. How many columns is that field, on the build whose nine-line legend and `L`
rows this console already prints — and therefore which column does the destination start in?

This is the field the previous two notes measured around and then left alone:
[show-ip-route-field-separator.md](show-ip-route-field-separator.md) counted the *separator* after the prefix
(one space, 22 files) and recorded the leading field only as "varies by build — `C ` on one, eight or nine
characters of padding on another"; [show-ip-route-subnetted-header.md](show-ip-route-subnetted-header.md)
closed with "header indent / row indent: **not settled**", because the web pages it could read are re-flowed.

**Verdict: the field is five characters on IOS 12.4 and six on IOS XE, and a row inside a classful group
is shifted three columns further right in both trains.** This console printed four, which is short of every
capture in either corpus, and now prints six — the XE column, which is the train its legend and local routes
come from.

## The two corpora, both byte-preserving

Raw text fixtures, so the whitespace survives (measured with `cat -A` and by `String.search` for the first
digit of the destination):

1. **Genie parser, IOS-XE `ShowIpRoute` goldens** (live-device captures, 13 files):
   <https://github.com/CiscoTestAutomation/genieparser/tree/master/src/genie/libs/parser/iosxe/tests/ShowIpRoute/cli/equal>

   ```
   S*    0.0.0.0/0 [1/0] via 10.50.15.1                       <- destination at column 6
         10.0.0.0/8 is variably subnetted, 2 subnets, 2 masks  <- the header, also column 6
   C        10.50.15.0/25 is directly connected, FastEthernet0/0 <- grouped row, column 9
   L        10.50.15.12/32 is directly connected, FastEthernet0/0
   ```
   and from another golden, an ungrouped classful row on a one-letter code:

   ```
   B     192.168.4.0/24 [200/0] via 192.168.51.1, 01:01:10    <- one letter + five spaces = column 6
   ```

   Counted over the thirteen files: destination at column 9 on 64 grouped rows (`C` 17, `L` 14, `S` 3, `O` 4,
   `B` 9, `m` 16, `l` 1) and at column 6 on the three ungrouped ones (`S*`, `B`, `n*Nd`).

2. **ntc-templates, `cisco_ios_show_ip_route.raw`** (a 12.x build - its legend has no `L - local` line):
   <https://github.com/networktocode/ntc-templates/blob/master/tests/cisco_ios/show_ip_route/cisco_ios_show_ip_route.raw>

   ```
        1.0.0.0/32 is subnetted, 1 subnets                      <- header at column 5
   S       1.1.1.1 [1/0] via 212.0.0.1                         <- grouped row at column 8
   C    194.0.0.0/16 is directly connected, FastEthernet0/0.100 <- ungrouped row at column 5
   O IA 195.0.0.0/24 [110/11] via 194.0.0.2, ...                <- four-character code, still column 5
   ```

The two trains agree on the *shape*: the field is a fixed width per build, wide enough for the widest code
(`O*E2`, `D EX`, `n*Nd` are four characters) plus at least one space, the destination starts in one column for
every code, and a grouped row sits three columns further right than an ungrouped one. They differ in the base by one — 5 on 12.4, 6 on XE —
which is a build difference, not a rule. The 12.4 capture also settles the competing reading "the field is
whatever the code needs": its `C`, `O IA` and `O*E2` rows all start their destination in the same column.

## What this console printed, and what it prints now

`engine/cli.js` built the field as `code + '   '` for a one-letter code and `code + '  '` for `S*`, i.e.
four characters and a destination in column 4 — one column left of 12.4 and two left of XE. It is built once,
so one constant fixes every row shape (connected, local, protocol, static, candidate default).

The console prints **no** classful group headers, so it has no grouped rows: every row here takes the
ungrouped column. It now pads the code to six, which is where an IOS-XE box puts an ungrouped destination
(`S*    0.0.0.0/0`, `B     192.168.4.0/24`). Six rather than five because the rest of this table is the XE
shape already: the nine-line `Codes:` legend (`a - application route`, `p - overrides from PfR`) and `L` rows
are both 15.x, and `docs/CLI.md` says so.

`test/show-ip-route-code-field-width.test.js` pins the column on every code the table can print — `C`, `L`,
`S`, `S*`, `O`, `B`, an OSPF external (`O E2`, which the engine never prints but the field must not depend
on) — and pins that the field is a pad, not a tab, and that the console's own trailing annotation still starts
two spaces after the sentence.

## What is unresolved

* **The continuation row.** A box prints a second next hop for the same prefix on a line whose bracket starts
  at column 16 (12.4 capture), 17, 21 or 24 (XE goldens, depending on the row) — i.e. under the *previous*
  row's next hop, not at a fixed column. This console prints one next hop per row (`routeTo()` returns one),
  so it never emits one; the column it would use is therefore not modelled rather than measured.
* **Whether the base is fixed per build or depends on the terminal.** All 13 XE goldens and the 12.4 capture
  were taken at a default width and agree within their train, so a per-build constant is the reading the
  evidence supports; a capture at `terminal width 80` on the same image would test it, and no such capture is
  in hand.
* **The 2960-L / 9200 the catalogue actually targets.** The XE goldens are IOS-XE on ISR/ASR-class images; the
  train's column is the same in every one of them, which is the best available answer, but a `show ip route`
  from a Catalyst 9200 17.x with `L` rows and a classful static would tie the column to the exact image.
