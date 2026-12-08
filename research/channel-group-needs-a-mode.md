# `channel-group 5` with no mode: does the number alone configure a bundle?

**Question (one, narrow).** `channel-group <n> mode {…}` is the vendor's line. What happens to
`channel-group 5` - the number and nothing after it? Is `mode` a slot a box fills with a default, or a
keyword it stops at?

**Verdict: it stops.** `mode` is part of the command, a box holds no mode until one is typed
("No mode is configured"), and two consoles answer the bare number with `% Incomplete command.` The
console here defaulted the mode to `active`, so the line built the bundle and moved the link's
forwarding. It is now refused, before anything is written.

## What is known

### The vendor's syntax has no bracket around `mode`

* Command Reference, Cisco IOS XE Amsterdam 17.2.x (Catalyst 9600), Layer 2/3 Commands, `channel-group`:
  `channel-group channel-group-number mode {active | auto [non-silent] | desirable [non-silent] | on | passive}`
  - https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9600/software/release/17-2/command_reference/b_172_9600_cr/layer_2_3_commands.html
* Consolidated Platform Command Reference, 15.2(7)E (Catalyst 2960-X), Layer 2 Commands:
  `channel-group {auto | channel-group-number mode {active | auto [non-silent] | desirable [non-silent] | on | passive}}`
  - https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_7_e/command_reference/b_1527_2960x_cr/layer_2_commands.html
* Command Reference, 15.2(2)E (Catalyst 2960 / 2960-S), `channel-group`; the same page's **Defaults** row
  reads "No channel groups are assigned. No mode is configured."
  - https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/15-2_2_e/command/reference/cr_2960/cli1.html
* Layer 2/3 Command Reference, IOS XE 3.6E (Catalyst 3850), same grammar, and the error table entry for the
  sentence a missing keyword gets: "`% Incomplete command.` You did not enter all of the keywords or values
  required by this command."
  - https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst3850/software/release/3e/layer2/command_reference/b_Layer2_3_3e_3850_cr.pdf

### Two consoles, two platforms, the same sentence

A 3550 running the PAgP/LACP image, asked what may follow the number and then given the number alone:

```
SW1-3550(config-if)#channel-group 1 ?
mode  Etherchannel Mode of the interface
SW1-3550(config-if)#channel-group 1
% Incomplete command.
```

- https://community.cisco.com/t5/routing/basic-question-on-etherchannel/td-p/680724

A NetworkLessons thread repeats the pair on a Catalyst 2960-class switch and states the rule in words: "The
keyword `mode` must follow along with the commands that will specify whether you are using PAgP, LACP, and
manual. So you must explicitly configure one of the possible methods given."

- https://forum.networklessons.com/t/etherchannel-on-cisco-ios-catalyst-switch/1084?page=9

A third paste - a lab setting PAgP first with `channel-protocol pagp` and then typing `channel-group 1` - shows
the same line and the same answer before the author completes it with `mode desirable`:

- https://www.scribd.com/document/818426741/01112025-Ether-Channel-Link-Aggregation

### The one page that disagrees, and why it does not carry

The 15.2(4)E Consolidated Platform Command Reference's Syntax Description labels `channel-group-number`
"(Optional)" while its own syntax line prints the number **and** `mode` unbracketed. A number that could be
omitted would leave `channel-group mode active`, a line no transcript shows and no parser accepts; the row is a
doc slip, and the Defaults row ("No mode is configured") plus the three transcripts decide the question.

- https://cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_4_e/command_reference/b_1524e_consolidated_2960x_cr/b_1524e_consolidated_2960x_cr_chapter_0101.html

## What changed

`engine/cli.js` `_channelGroup()`: the set form defaulted `typed = 'active'` and treated the mode as optional.
A bare `channel-group <n>` is refused after the id is validated and before any group is read, written or
re-moded:

```
sw1(config-if)#channel-group 5
% Incomplete command: channel-group 5 has no mode, and a box keeps none by default - type `channel-group 5 mode active|passive|on`; nothing was changed
```

The id keeps priority (`channel-group flurbish` is still the invalid-id sentence), a box with no L2 capability
is still answered about itself, `channel-group 5 mode` keeps its own missing-keyword sentence, and the forms
with a mode - including `channel-group 5 mo active` - are untouched.

`test/channel-group-needs-a-mode.test.js` pins 39 checks: the sentence on a 2960-X, a generic switch and a
router port; no receipt, no group, no member, no `Port-channel5` row and no running-config line after the
refusal; a group's stored mode (`lacp-passive`) and members surviving a bare line over it; a port in group 2
not being moved by `channel-group 7`; and the neighbours above still answering as they did.

## Unresolved

1. ~~**`channel-group auto`.**~~ **Settled** by `research/channel-group-auto-is-auto-lag.md`: the bare `auto` is
   not the number form with a missing mode but auto-LAG's own `[no] channel-group auto` (per-port, on by
   default, armed by the global `port-channel auto`), which no capture shows printing anything. The console
   models no auto-LAG, so it answers the word by name instead of reporting it as a number outside 1-4096; what
   the box prints for the two lines is still unwitnessed.
2. **`non-silent` after an LACP mode** is still open (`research/channel-group-tail-grammar.md`): the bracket
   and the field text say PAgP-only, but no capture shows a box refusing `channel-group 1 mode active
   non-silent`, and this console cannot reach the question because it refuses `auto`/`desirable` outright.
3. **The group-number range is per platform** (1-24 on the 2960-X, 1-128 on the 9600 reference, 1-4096 here) -
   a separate question, `research/channel-group-number-range.md`.
