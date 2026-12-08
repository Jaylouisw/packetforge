# `show vrrp`: what the box's own table holds, and what its three unknown cells mean

**Question (one, narrow).** A Catalyst answers `show vrrp` with a one-row-per-group table. What are its
columns, exactly - and is `Virtual MAC`, the column this console printed at the end of its own table, one
of them?

**Verdict: nine columns, and no `Virtual MAC` among them.** The table is

```
Interface          Grp Pri Time  Own Pre State   Master addr     Group addr
Fa0/1              1   110 3570       Y  Master  192.168.88.2    192.168.88.1
Fa0/1.4            4   100 3609       Y  Init    10.0.4.3        10.0.4.1
```

with the fields at columns 0, 19, 23, 27, 33, 37, 41, 49 and 65 - so 19, 4, 4, 6, 4, 4, 8 and 16 wide, the
last running to the end of the row. This console printed seven columns of its own making
(`Interface Group Pri State Master Virtual IP Virtual MAC`): three the box prints were missing (`Time`,
`Own`, `Pre`), one the box does not print was invented (`Virtual MAC`), and the `Master` cell held a device
*name* (`Catalyst 2960-sw1`) for the group this box masters.

## Evidence

| Source | Says |
| --- | --- |
| ntc-templates `tests/cisco_ios/show_vrrp_brief/cisco_ios_show_vrrp_brief.raw` (machine-recorded, spaces intact) - https://github.com/networktocode/ntc-templates/blob/master/tests/cisco_ios/show_vrrp_brief/cisco_ios_show_vrrp_brief.raw | The nine-column heading above, five rows, each padded to 80 columns. |
| The `.yml` beside it - https://github.com/networktocode/ntc-templates/blob/master/tests/cisco_ios/show_vrrp_brief/cisco_ios_show_vrrp_brief.yml | Parses the same rows as `own: ""`, `preempt: "Y"`, `time: "3570"`, `priority: "110"`, `state: "Master"`, `master_ip_address`, `virtual_ip_address`: the single mark in each row of that capture is the *preemption* flag, not the owner one. |
| weberblog.net, "Capturing - because I can: IS-IS, GLBP, VRRP" - https://weberblog.net/capturing-because-i-can-is-is-glbp-vrrp/ | One box, both views: `show vrrp` prints `Master Down interval is 3.609 sec` and `show vrrp brief` prints `3609` for the same group - the unit of `Time` is milliseconds. Also `Virtual MAC address is 0000.5e00.0101` in the detail block, which is where a box prints the MAC. |
| sclabs, "CCNP Switch - Layer 3 High Availability" - http://sclabs.blogspot.com/2014/10/ccnp-switch-layer-3-high-availability.html | A *Catalyst* capture of the same heading (`CatalystA# show vrrp brief`), with `Vlan50 1 200 3218` and `Vlan50 2 100 3609`. |
| Cisco, *IP Application Services Commands*, `show vrrp` (PDF) - https://www.cisco.com/c/en/us/td/docs/ios/ipapp/command/reference/iap_s5.pdf | The field list: `Time` is "Calculated time that the master virtual router can be down before the backup virtual router takes over", `Own` is "IP address owner", `Pre` is "Preemption status". |
| Cisco IOS XE 17 config guide, VRRP - https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/ntw-servs/b-network-services/m_fhp-vrrp-0.html | The same nine headings twenty years later, with `9609` and `90218` in `Time` for longer advertisement intervals. |
| ntc-templates `cisco_ios_show_vrrpv3_brief.raw` (IOS XE VRRPv3) | A later variant: a tenth `A-F` column (`IPv4`/`IPv6`) after `Grp`, `Own` filled in with `N` instead of left blank, and IPv6 addresses in the last two fields. |

## What the three missing cells are

* **`Time`** is the master-down interval - the timer after which a backup declares itself master - printed
  in milliseconds and **truncated**, not rounded. With a one-second advertisement the formula is
  `3000 + (256 - priority)/256 * 1000`, so priority 200 prints `3218` (3218.75), 110 prints `3570`
  (3570.31) and 100 prints `3609` (3609.375) - which are the capture's own rows 1-4. A three-second
  advertisement at priority 100 prints `9609`; the IOS XE capture's `90218` is the same arithmetic at a
  30-second interval (90000 + 218.75). The engine already computes this number - `masterDownInterval()` in
  `engine/vrrp.js` is what `Simulator` uses to decide when a backup takes over - so the cell is the
  election's own timer expressed in the unit the box prints it in, not a second copy of the rule.

  **The capture's fifth row disagrees, and that row is the one that is wrong.** `Fa0/1.5` is priority 90 and
  its `Time` reads `3570` - the priority-110 figure, 78 ms from the `3648` (3648.4) the rule gives, and
  unreachable by any monotonic rule when the row above it is priority 100 at `3609`. Three independent
  measurements side with the rule and none with the cell: this capture's own four other rows, weberblog's
  `Master Down interval is 3.609 sec` for priority 100, and the XE guide's `9609`/`90218`. So the console
  prints the truncated RFC figure, and the priority-90 assertion says in so many words that no capture has
  yet been seen to print it.
* **`Own`** is a `Y` for the router whose own interface address *is* one of the group's virtual addresses,
  and blank for everyone else. The capture's four non-owners all print an empty field, and its `.yml`
  records that as `own: ""`; the later VRRPv3 capture fills the same field with `N`.
* **`Pre`** is the group's preemption flag, `Y` when it is on. RFC 5798 has it on by default and so does
  this model, which is why every row of the capture carries a `Y` in that field.

Two details of the layout are the capture's, not a convention: the one-character marks sit one column in
from their headings (the `Y` of `Pre` is at column 38, the heading at 37), and an empty mark cell is simply
the field's width in spaces. This file trims the capture's trailing padding to column 80, as every other
table in it trims trailing blanks - a terminal never shows them.

## What changed

* `engine/cli.js`: `VRRP_COLUMNS` and `vrrpLine()` (the heading, the two mark cells, the padding trim) plus
  `vrrpTimeMs()`; `_showVrrp()` now prints the box's nine fields in the box's columns. `Master addr` holds
  an address - `verdict.masterIp`, or this box's own interface address when it holds the claim - and never a
  device name. `(pending)` left the table and became a sentence under it, beside the owner-mode note,
  because the box's table has no cell for it and appending it to an address breaks a 16-column field.
* The virtual MAC is no longer printed here. A box prints it in the `show vrrp` *detail* block, which this
  console has no form of, and the address a master really answers with is in `show arp` on the group
  address's row (`0000.5e00.01xx`), which is the view a first-hop group is checked with anyway
  (`research/show-arp-vrrp-virtual-address.md`). `test/mac-address-format.test.js`,
  `test/vrrp-in-path.test.js` and `test/show-vrrp-election.test.js` read it there now, by column rather
  than by whitespace split - the two mark cells are empty on most rows and a split slides every field after
  them.
* `test/show-vrrp-brief-columns.test.js`: the heading as a literal, the five field offsets, the four
  truncated `Time` values plus the three-second one, `Own`/`Pre` in both states, and `Master addr` never
  being a name.
* `docs/CLI.md`: the `show vrrp` sample, its bullets, and the sentence that listed `show vrrp` among the
  places a hardware address prints.

## What is unresolved

1. **The `Pre` mark's letter.** The machine-recorded IOS capture prints `Y`; the 12.4-era field description
   says "P indicates that preemption is enabled" and its sample row shows a single `P`. Both are Cisco
   output, ten years apart, and this console prints the `Y` of the capture it also takes its column widths
   from. A `show vrrp brief` from a 12.4 or 15.0 box with preemption on would settle which release changed
   it.
2. **The `Own` cell when it is set.** Every row in every capture here is a non-owner, so `Y` is inferred
   from the field name and from the VRRPv3 capture's `N` in the same column. A capture from an address owner
   would confirm the letter.
3. **An owner's `Time`.** RFC 5798 gives the owner priority 255 in the skew term, which would print `3003`
   for a one-second advertisement; this console prints the configured priority's figure (`3609`), because
   `skewTime()` reads the stored priority. No capture in hand has an owner row.
4. **The detail block.** `show vrrp` on a box *is* the detail block and `brief` is the table. This console
   has one view, and it now prints the table - which is what `docs/CLI.md` says the view answers. The block
   (`Virtual IP address is`, `Advertisement interval is 1.000 sec`, `Master Down interval is 3.609 sec`,
   `Track object` ...) is separate work, and it is where a box prints the virtual MAC.
5. **The VRRPv3 `A-F` column** and its `N` in `Own` are a later image's shape; this console speaks one
   IOS-shaped dialect for the whole catalogue, so it prints the nine-column form.
6. **A priority-90 `Time` from a real box.** The only row in hand is the ntc-templates fixture's, and it
   prints the priority-110 figure (`3570`) where the rule gives `3648`; its own four other rows and both
   other captures agree with the rule, so the cell is treated as a transcription slip in the fixture. A
   `show vrrp brief` from a box carrying a priority-90 group would say whether that is all it is, or whether
   IOS puts something in the skew term the RFC does not.

