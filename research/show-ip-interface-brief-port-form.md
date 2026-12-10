# `show ip interface brief <port>`: the argument the view documents and this console refused

**Question (one, narrow).** A Cisco box documents `show ip interface [type number] [brief]`. This console's brief
door refused *every* tail word - "every interface is listed" - and handed the documented pair `<port> brief` to the
detail view, which refused that too. Which spelling does the box take, and what does it print when one port is
named?

**Verdict: the argument is documented, and the console was refusing a spelling the vendor documents.** The view is
`show ip interface [type number] [brief]`: `type` and `number` are "(Optional) Interface type" / "(Optional)
Interface number", and the usage section says what they do - "If you specify an optional interface type,
information for that specific interface is displayed. If you specify no optional arguments, information on all the
interfaces is displayed" (Cisco IOS Interface and Hardware Component Command Reference, `show ip interface` =
"show interfaces vlan mapping through show scp", p. 11,
https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/interface/command/ir-cr-book/ir-s5.pdf). So the port comes
*before* the keyword, and one port is answered under the same table. The console now answers both orders with the
header and the one row, and refuses only a word that names no port.

## The evidence

| Fact | Source |
|---|---|
| Syntax is `show ip interface [type number] [brief]`, port then keyword | Command Reference, `show ip interface`, p. 11 (link above) |
| "If you specify an optional interface type, information for that specific interface is displayed. If you specify no optional arguments, information on all the interfaces is displayed" | same page, Usage Guidelines |
| `type` / `number` are optional arguments, not required ones | same page, Syntax Description |
| The detail view already answers the port form over an address (`Router# show ip interface vlan 1`) | same page, example; and research/show-ip-interface-port-form.md |

That last row is the shape of the previous half of this question: `show ip interface <port>` was already made to
answer, and the note it left behind pinned `brief` as "its own door", with `show ip interface brief <port>`
"unchanged" - a decision that read the keyword and never read the argument. The reference's syntax line and one
sentence of its usage section are what that decision was missing.

## What this console did

Measured at `origin/main` before the change, on a 2960 with `Fa0/1` addressed:

```
sw#show ip interface brief Fa0/1
% show ip interface brief does not take "Fa0/1": every interface is listed - use `show interfaces Fa0/1` for one port
sw#show ip interface Fa0/1 brief
% `show interfaces Fa0/1 brief` is a view of Fa0/1, not a port name: this console has no `show interfaces Fa0/1 brief`. ...
```

Both sentences were about a documented spelling, and the first made a claim about the vendor's syntax ("does not
take") that the reference contradicts. Neither was a typo answer: a spelled-out `GigabitEthernet0/1` was refused
the same way.

## What changed

`engine/cli.js`:

* `briefRow(dev, topo, iface)` - the row builder the full table already had inline, lifted out so the narrowed
  answer and the table cannot word one port two ways. The row it prints is byte-identical to the row the full
  table prints for the same port, which test A of the new suite compares directly.
* the brief door reads its tail as a port: a port this box has answers the header plus its one row; a console or
  aux socket is refused as absent (it has no row in the table either, research/console-is-a-line-not-an-interface.md);
  any other word gets `% No interface <word> on <box>` - the sentence every other view uses for a name that is not
  a socket here - instead of the "does not take" claim.
* `_showIpRedirect()` sends `show ip interface <port> brief` (and `... <port> br`) to that door instead of to
  `show interfaces <port> brief`. Both orders now answer the same two lines, so a reader who types the documented
  one is not told the console has no such view.

`test/show-ip-interface-brief-port-form.test.js` (31 checks) pins: the header is the table's own and the row is
byte-identical to the table's row for that port; both orders and eight spellings (`sh ip int br Fa0/1`,
`show ip interface Fa0/1 br`, the spelled-out type, lower case) reach it; the row is the port's own state
(addressed/`manual`, unaddressed/`unset`, shut/`administratively down down`); a word that is not a port is one line
and no table; a console socket is refused; the bare table is unchanged.

Two suites had pinned the old refusal as a decision and now pin the citation instead:
`test/show-ip-interface-port-form.test.js` (its "keeps its own refusal" check) and
`test/show-argument-refusal.test.js` (the entry in its REFUSALS sweep and the pointer block that grew out of it).

## What remains unresolved

* **Whether the header is printed when one port is named.** Every capture in hand types the bare command, so the
  table-with-one-row shape is inferred from the reference's "information for that specific interface is displayed"
  plus the fact that the heading is part of the table, not a decoration. A transcript of `show ip interface brief
  Gi0/1` (or `show ip interface Gi0/1 brief`) on a 2960 15.2E or a 9300 17.x image settles it; if the box prints
  the row alone, one line has to go.
* **Whether a box takes the keyword first.** The documented order is `<port> brief`; `brief <port>` is the
  spelling that reads naturally from the bare command, and this console answers it because refusing something the
  bare form invites would be a perverse answer - but no capture shows it either way. If a box rejects it with
  `% Invalid input detected at '^' marker.`, this console is merely permissive there.
* **Bundles and slots.** The table prints a `Port-channelN` row, and `show ip interface brief Po1` answers
  `% No interface Po1 on ...` because this console has no bundle *interface* - the same refusal `show interfaces
  Po1` gives. That gap is older than this change and lives in the bundle model, not in this view.
* **The split spelling.** `show ip interface fastEthernet 0/1` is documented (`type` and `number` as two
  arguments) and still refused, because every view's interface door takes one token; research/
  show-ip-interface-port-form.md records it, and it is a question about the port-name parser.
