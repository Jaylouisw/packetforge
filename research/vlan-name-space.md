# A VLAN name with a space: does a box take the words after the first?

**Question (one, narrow).** The console names a VLAN with `vlan <id> name <text>`, joining every word after the
keyword. A box's field is documented as `name vlan-name` - one value - so what does the hardware do with
`vlan 30 name lab users`, and what should this console do with it?

**Verdict: the name is one word, and the box's parser stops at the second one.** The capture below is a Catalyst
on IOS 15.2 whose caret sits under the `10` of `Name VLAN 10`, not under `Name`: the keyword and the first word
are accepted, the next word is not, and the line is refused with the vendor's parser sentence
`% Invalid input detected at '^' marker.` The field is documented as one operand in both of the grammars that
name a VLAN - `name vlan-name`, 1-32 characters, and the sub-mode `name string`, "a unique name associated with
this VLAN. (Length: 1-32 characters)" - so the second word has nowhere to go.

This console did the opposite - `vlan 30 name lab users` stored `lab users` and `show vlan` printed it - because
the fix that stopped it eating the `name` keyword (#1493) joined the remaining words so that "a two-word name
survives whole". That was a reading of the console's own leniency, not a measurement, and no capture supports it.

## Evidence

| Source | Says |
| --- | --- |
| [Network Engineering Stack Exchange, "Naming a VLAN with a space in name"](https://networkengineering.stackexchange.com/questions/53767/naming-a-vlan-with-a-space-in-name) | The only transcript found of the second word being typed: `Switch(config-vlan)#Name VLAN 10`, then the caret under `10`, then `% Invalid input detected at '^' marker.` Answers: use an underscore (`name VLAN_10`), and one comment notes that a *quoted* name (`name "VLAN 10"`) works on some devices. |
| [Catalyst 1300 CLI Guide, VLAN Commands](https://www.cisco.com/c/en/us/td/docs/switches/campus-lan-switches-access/Catalyst-1200-and-1300-Switches/cli/C1300-cli/vlan-commands.html) | The one-line grammar this console models: `vlan vlan-range \| { vlan-id [name vlan-name]}` with "vlan-name - Specifies the VLAN name. (range: 1-32 characters)" - one operand. The same chapter's sub-mode command is `name string`, "a unique name associated with this VLAN. (Length: 1-32 characters)", plus "The VLAN name must be unique." Two grammars, the same one-token field. |
| [Catalyst 2960-X 15.2(3)E VLAN Command Reference, `show vlan` (PDF)](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_3_e/command_reference/vlan/b-vlan-1523e-2960x.pdf) | The platform the capture comes from spells the same field as one token, 1-32 characters: `show vlan [brief | group | id vlan-id | mtu | name vlan-name | ...]`, "The VLAN name is an ASCII string from 1 to 32 characters." On that release the global `vlan` command takes `vlan vlan-id` alone, which is why the capture is typed in `(config-vlan)#`. |

## What is known

* The **documented field is one string**, 1-32 characters, and the parser's own refusal places the caret on the
  word after the name. There is no line-style parameter here, unlike `interface description` and `banner`, which
  take the rest of the line and which this console already models that way.
* The refusal is the **parser's**, not a rule the command checks after it runs.
* This console has no vlan sub-mode (its two-line form is answered with a hint), so the one-line `vlan <id> name
  <text>` is its only door - and the field behind that door is the same one the box fills, one token wide. The
  console's leniency is in the *spelling* (the `name` keyword is optional), not in the field.
* `switchport private-vlan` is the one place the vendor bothers to say "cannot contain spaces" out loud; for
  `name` it does not, because the grammar already says it.

## What is inferred

* **Nothing is written when the line is refused.** IOS validates a whole line before it executes any of it, so
  `vlan 30 name lab users` neither creates VLAN 30 nor renames an existing one to `lab`. This is inference from
  how the CLI works, not a capture: the transcript in hand is the sub-mode form (`name VLAN 10`) on a VLAN that
  already existed, so it cannot show whether a creation happened.
* **Several spaces, or a tab, are the same fault.** The parser tokenises on whitespace, so the second word is the
  second token whatever separates them.

## What changed

* `engine/cli.js`, the `vlan` branch: after the help-key check and before the length rule, a name that splits into
  more than one word is refused, naming the whole typed name, the word the line stops at, the rule, and the
  one-word form for that id. Nothing is written - no creation, no rename, no receipt.
* `engine/cli.js`, `quotedValue()`: a value echoed back in double quotes, or in single quotes when it already
  carries one - the quoted-name shape is the one most likely to reach the message, and it used to print as
  `""VLAN 10"" ... at "10""`.
* `test/vlan-name-is-one-word.test.js` (34 checks): the refusal's words, nothing created, a three-word count, the
  keyword-less spelling, an existing VLAN keeping its name, the table and running-config untouched, one-word names
  (underscore, hyphen, generated, 32 characters) still taken, a 33-character word still answered by the length
  rule, a long *two-word* name answered as two words rather than as a length breach, `?` still answered as the
  key, and the quoted shape pinned as it stands (refused, its value shown in one pair of quotes).
* `test/command-answers-the-question.test.js`: the two-word assertion in section 4 now pins the refusal and the
  absence of a VLAN, with the reason the old one was wrong written beside it.
* `docs/CLI.md`: the `vlan 20 name lab` section and the running-config table say the name is one word.
* Every `cli.js:NNNN` coordinate past the insertion point moves 19 lines down with the code: `docs/CLI.md` (two
  rows) and `docs/SIMULATION.md` (17) in the `engine/cli.js:` spelling, `docs/BGP-POLICY.md` (nine) in the bare
  `cli.js:` one. The three guards that read them back - `doc-citations`, `doc-citation-pairs`,
  `doc-etherchannel-citations` - were red until they moved and are green on the new numbers.
* The `docs/CLI.md` paragraph also had to drop a backticked `show vlan ... name vlan-name` for the plain words
  "the VLAN table's own `name` operand": `docs-show-commands` treats every backticked `show …` on the page as a
  form to type, so quoting the box's grammar there added a 108th form and two refusals to a page that quotes 107.

## What remains unresolved

1. **A quoted name.** One comment on the capture says `name "VLAN 10"` works on some devices. Whether the quotes
   are stripped (a name of `VLAN 10`), kept (a name of `"VLAN 10"`), or refused depends on the platform, and no
   transcript shows it. This console treats the quotes as ordinary characters, so `name "VLAN 10"` is now
   *refused* as two words with the quotes in them - and that may be wrong on a device that strips them.
2. **What the box prints after the caret line.** The capture shows the parser sentence only; whether it is
   followed by anything else on a Catalyst is not shown.
3. **Whether the VLAN is created anyway on some images.** IOS XE's `vlan <id> name <name>` is one command, but a
   box that validates the id before parsing the tail would leave VLAN 30 behind. Nothing found separates these.

## What would settle them

A transcript from one Catalyst (2960X 15.2 and 9300 17.x), in this order, with nothing between the lines:

```
vlan 30 name lab users
show vlan brief
configure terminal / vlan 30 name "VLAN 10" / end
show vlan brief / show running-config | include "vlan 30"
```

The first pair decides the creation question; the second decides whether quotes are syntax or data.
