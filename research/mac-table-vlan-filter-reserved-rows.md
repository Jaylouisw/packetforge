# `show mac address-table vlan <id>`: are the reserved `CPU` rows in the answer?

**Question (one, narrow).** `show mac address-table vlan <id>` is the vendor's own filter over the table this
console already prints. When it runs, do the reserved block's rows — `0100.0ccc.cccc`, the `0180.c200.000x` run,
`ffff.ffff.ffff`, `STATIC`, `CPU` — appear in the answer, under which word in the Vlan cell, and does the
closing `Total Mac Addresses for this criterion: N` count them? The plan that would implement this filter,
`docs/plans/table-selectors.md` step 3, assumes in one clause that they stay out.

**Verdict: two witnessed behaviours, split by platform, and the clause is only safe on one of them.**
A Catalyst 9500 on IOS XE 17.3 counts the reserved block in neither the rows nor the total
(`vlan 1010` → one row, `Total ... 3`). A classic-IOS 2960 keeps the block, still labelled `All`, and counts it
(`vlan 3` → the `All` rows plus one learned row, `Total ... 23`). The 2960-X / 2960-XR / 2960-L command
references print a third shape — the same rows relabelled with the queried id (`1 0100.0ccc.cccc STATIC CPU`)
and a total of 9 — but that example belongs to the eleven-row boilerplate `research/mac-table-reserved-rows.md`
already discredits (the identical `0000.0000.0001` block appears in Hikvision and SNR OEM manuals), so it is
not a paste from a box and cannot arbitrate. Nothing was changed in the engine: the filter does not exist yet,
and its reserved-row rule is now the open half of step 3 rather than an assumption.

## The syntax, and what the vendor says the filter does

Catalyst 2960 15.0(2)EZ command reference, `show mac address-table vlan`:

> **show mac address-table vlan** *vlan-id*
> *vlan-id* — (Optional) Display addresses for a specific VLAN. The range is 1 to 4094.

<https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/15-0_2_ez/command/reference/cr2960/cli2.html>

That is the whole description. No reference found says whether the CPU block is considered "in" a VLAN — which
is the question, because the block's own Vlan cell is the word `All`, not a number
(`research/mac-table-reserved-rows.md`).

## The two witnesses

**1. IOS XE excludes the block and its total.** Cisco's QinQ/L2PT troubleshooting document, "based on" a
C9500-12Q running IOS XE 17.3.3, prints the filter on SVLAN 1010:

```
ProvSwitchA#show mac address-table vlan 1010
          Mac Address Table
--------------------------------------------
Vlan    Mac Address       Type        Ports
-----    -----------       --------    -----
1010    701f.539a.fe46    DYNAMIC     Te1/0/2
Total Mac Addresses for this criterion: 3
```

<https://www.cisco.com/c/en/us/support/docs/switches/catalyst-9300-switch/217726-configure-and-verify-and-troubleshoot-qi.html>

The author trimmed rows (`3` rows counted, one pasted), but the total is the box's and it is decisive for this
question: the XE reserved block is twenty-one rows (the same page family prints it), so a total of 3 cannot
contain it. On this image the filter is over learned entries.

**2. Classic IOS keeps the block, labelled `All`, and counts it.** A Cisco Learning Network thread's operator
paste, `SW1# show mac address-table vlan 3`, prints the `All`-labelled CPU rows (`All 0100.0ccc.cccc STATIC
CPU` ... `All ffff.ffff.ffff STATIC CPU`), then `3 0200.1111.1111 STATIC Fa0/11`, and closes
`Total Mac Addresses for this criterion: 23` — the twenty CPU rows, the learned entries of VLAN 3, and the
port-security static address the thread is about.

<https://learningnetwork.cisco.com/s/question/0D53i00000KsyzNCAR/about-the-command-show-mac-addresstable>
(the page is a JavaScript shell and did not render for this run; the block above is the page's indexed text,
quoted from the search result, not read off the rendered thread)

## The third shape, and why it does not count

The 2960-X (15.0(2)EX through 15.2(7)E), 2960-XR (15.2(7)E), 2960 (12.2(53)SE1, 15.0(1)SE, 15.0(2)EZ,
15.2(3)E, 15.2(4)E) and 3750-X/3560-X (15.2(2)E) command references all print the same nine-row example:

```
Switch# show mac address-table vlan 1
Mac Address Table
------------------------------------------
Vlan Mac Address Type Ports
---- ----------- ---- -----
1 0100.0ccc.cccc STATIC CPU
1 0180.c200.0000 STATIC CPU
1 0100.0ccc.cccd STATIC CPU
1 0180.c200.0001 STATIC CPU
1 0180.c200.0002 STATIC CPU
1 0180.c200.0003 STATIC CPU
1 0180.c200.0005 STATIC CPU
1 0180.c200.0006 STATIC CPU
1 0180.c200.0007 STATIC CPU
Total Mac Addresses for this criterion: 9
```

(e.g. <https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15_2_6_e/command_reference/b_1526_2960x_cr/system_management_commands.html>)

Three reasons it is documentation, not a capture:

* The row list skips `0180.c200.0004` and puts `0100.0ccc.cccd` after `0180.c200.0000`, which no box's
  insertion order produces, and 9 rows is neither the classic twenty nor the XE twenty-one.
* The same pages print the eleven-row `0000.0000.0001` block for the *unfiltered* command (closing at 12), the
  OEM sample `research/mac-table-reserved-rows.md` traces into Hikvision's and SNR's manuals.
* The example is identical, word for word, across eight releases and four product families — a canned block
  copied forward, which is also why the same nine rows appear under a 3560-X page.

It is still evidence of one thing: whoever wrote the sample believed the filter shows the CPU rows under the
queried id. It is not evidence of what a box prints.

## What is known, inferred, unresolved

**Known.** (a) The syntax and the 1-4094 operand are documented; the filter takes the table's existing
renderer and the existing closing line. (b) One IOS XE 17.3 box excluded the block from both rows and total.
(c) One classic-IOS box included it, under `All`, and counted it — 23 is consistent with twenty CPU rows plus
three VLAN-3 entries. (d) The block is in no VLAN: `show mac address-table count` on a 2960 reports
`Static Address Count : 0` while printing the twenty rows.

**Inferred.** That the split is image family, not accident: XE's table is a different implementation (21 rows,
`count`/`static` behave differently) and its filter looks like a lookup keyed on the VID, which the block has
none of; classic IOS scans the table and prints whatever matches `All`-or-this-VLAN. That reading fits both
witnesses and the `All` cell, but it is a reading.

**Unresolved.** Which rule PacketForge's own models take. It carries both families: `c2960x-24ts-l` is classic
IOS 15.2E, `c9200l-*` and `c9300-*` are IOS XE. A single rule would be right for one and wrong for the other
unless the catalogue grows an image-family fact (the same gap `research/mac-table-reserved-rows.md` records for
the twenty-first XE row).

## What this changes

* `docs/plans/table-selectors.md` step 3 said "reserved rows stay out". Amended: that is witnessed on IOS XE
  only, contradicted on classic IOS, and the plan must not state it as settled.
* Nothing in `engine/` — the filter is unimplemented, and `docs/plans/table-selectors.md` needs Jay's approval
  before it is.

## What would settle it

Two console captures, each one command, on a VLAN that holds exactly one learned address:

1. A 2960-X on 15.2E (classic IOS) and a 9300/9200 on 17.x (IOS XE): `show mac address-table vlan 5`, then the
   same on a VLAN with no learned entries. Does the CPU block print? Under `All` or `5`? What is the total?
2. The same pair after `clear mac address-table dynamic`, to see an empty filtered answer: header and total `0`,
   or the twenty rows and total `20`.

That pair decides both the rows and the count for each family, and would also tell us whether the XE total of 3
in the QinQ paste is rows-in-VLAN only.
