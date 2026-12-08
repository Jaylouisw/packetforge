# How wide is the `Mac Address` field in `show mac address-table`, and does this model's own `Age` column change it?

**Question (one, narrow).** The vendor table has three fields before the port: `Vlan`, `Mac Address`, `Type`.
This console added a fourth (`Age`) between `Type` and `Ports`. Did adding it - or reading the vendor's odd
11-dash rule as a width - move the fields the vendor fixes? The console printed `Mac Address` (and every MAC in
it) in a 20-character field, so `STATIC`/`DYNAMIC` began in column 29 where a box begins it in column 27.

**Verdict: known, adopted. The field is 18.** Three captures agree, one of them machine-recorded, and the
vendor's own underline states the three widths arithmetically: `----` + 4 spaces, `-----------` + 7, `--------`
+ 4, `-----` - 8, 18, 12, 5. The eleven dashes under an eleven-letter heading sit inside an eighteen-character
field, which is exactly the oddity the console had already copied; it is not the field's width.

## The evidence

**1. ntc-templates, `cisco_ios_show_mac-address-table4.raw` - a recorded Catalyst session, spaces intact**
(<https://github.com/networktocode/ntc-templates/blob/master/tests/cisco_ios/show_mac-address-table/cisco_ios_show_mac-address-table4.raw>):

```
Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
 All    0100.0ccc.cccc    STATIC      CPU
   1    30a3.30a3.a1c3    DYNAMIC     Po1
  99    30a3.30a3.a1c8    DYNAMIC     Te1/1/3
2000    30a3.30a3.a1cd    DYNAMIC     Po6
```

Two things in that paste settle it. The heading's `Type` starts at offset 26 (0-based), so eight columns of
`Vlan`, eighteen of `Mac Address`; and a fourteen-character dotted MAC is followed by four spaces before
`STATIC`/`DYNAMIC`, which is the same 18. The four rows also show the `Vlan` cell is a four-character
right-aligned value inside an eight-character field (`   1`, `  99`, `2000`, ` All`), which is what
`macVlanCell()` already prints.

**2. Catalyst 9200, Cisco IOS XE 26.x, "Display MAC Addresses"** - the capture
`research/mac-table-surround.md` already quotes for the title, the 43-dash rule and the closing count:

```
Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
   1    188b.45eb.cc01    DYNAMIC     Gi1/0/1
```

`DYNAMIC` at offset 26, port at 38. Same 8 / 18 / 12.

**3. Cisco, *Troubleshoot Unknown Protocol Drops in Catalyst 9000 Switches* (doc 224586)** - a C9500's
`show mac address-table | include CPU`
(<https://www.cisco.com/c/en/us/support/docs/switches/catalyst-9300-series-switches/224586-troubleshoot-unknown-protocol-drops-in.html>):

```
 All    0100.0ccc.cccc    STATIC      CPU
 All    0100.0ccc.cccd    STATIC      CPU
```

Four spaces under the fourteen-character MAC again. (The same page is the source of the LLDP spelling in
`research/lldp-default-state.md`.)

## What PacketForge printed, and why it was wrong

`engine/cli.js` held `['Mac Address', 20, 11]` and `pad(mac, 20)`, so every row printed six spaces after the
MAC and every column after it sat two to the right of the device's:

```
Vlan    Mac Address         Type        Age     Ports
----    -----------         --------    ---     -----
 All    0100.0ccc.cccc      STATIC      -       CPU
```

The 20 predates the `Age` column: it is in the table's first version, and #1255's diff shows the hardcoded
heading `Vlan    Mac Address         Type        Ports` being turned into `pad('Mac Address', 20)` - so it was
not the `Age` change that widened it. The `Age` column was simply dropped in beside a field that was already two
columns too wide. The note that documents the view (`research/mac-table-surround.md`) quotes the vendor's
18-wide heading two paragraphs above a "what PacketForge prints now" sample with the console's 20-wide one: the
note transcribed both and noticed neither.

## What changed

* `engine/cli.js`: the column table is `['Vlan', 8, 4], ['Mac Address', 18, 11], ['Type', 12, 8], ['Age', 8, 3],
  ['Ports', 0, 5]`, and the two row builders pad the MAC to 18. Nothing else moves: the eleven-dash rule stays
  eleven (padded to 18), the `Vlan` cell keeps its right edge in column 3, and `Age` is still appended after
  `Type` rather than bought by re-spacing the vendor's three fields. The vendor's own offsets come back -
  `STATIC`/`DYNAMIC` in column 27 and the port in column 39.
* `docs/CLI.md`: the four samples that reproduce the table (the age fragment, the full unfiltered view, the
  `interface <port>` view and the `dynamic` view) print the 18-wide field.
* `test/mac-table-surround.test.js`: the underline is asserted as the literal
  `----    -----------       --------    ---     -----` (its spacing *is* the field widths, 4+4 / 11+7 / 8+4);
  `test/mac-table-vlan-cell.test.js` asserted `DYNAMIC` at offset 28 and now asserts 26, the device's offset.

## What is inference, and what is still open

* **18 is measured, not computed.** All three captures are access-switch images (15.x, XE 26.x, XE on a C9500);
  the field width is the same on all three and the underline confirms it independently, so a fourth image is
  unlikely to disagree - but a 2960 (not -X) paste is the one that would make it a census.
* **Where a model-only column belongs is still this console's choice.** `Age` stands between `Type` and
  `Ports`, so `Ports` itself sits in column 47 rather than the device's 39. Appending the model's column at the
  end would keep every vendor field, port included, in its own column; that is a second decision, and this run
  did not take it. What it did settle is that the model's column may not be paid for by the vendor's fields.
* **A MAC cell wider than 14 characters is impossible** (the dotted form is fixed), so 18 is a constant and not
  a data-derived width; the vendor's `Ports` field is still the only elastic one.
