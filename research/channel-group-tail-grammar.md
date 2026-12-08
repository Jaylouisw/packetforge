# `channel-group`: what may follow the group number, and what may follow the mode

**Question (one, narrow).** A switch is handed `channel-group 5 flurbish`. What does a real IOS-like device do
with a word in the position where the optional `mode` keyword belongs - and, one step further, with a word after
the mode itself (`channel-group 5 mode on non-silent`)? Is either line a line the box acts on?

**Verdict: both are lines the box refuses, and `channel-group 5 mode` on its own is an incomplete line, not
`mode active`.** The vendor's command-mode syntax is one line, and both ends of it are closed. This console read
the mode with `indexOf('mode')` and dropped every other word, so a typo **built the bundle**: it printed
`Creating a port-channel interface Port-channel 5` and joined the port, changing the link's forwarding. Adopted:
a word where `mode` belongs, a word after the mode, and a mode with no word after it are each refused, and
nothing is applied.

## The vendor's line

*Command Reference, Cisco IOS XE Amsterdam 17.2.x (Catalyst 9600 Switches)*, Layer 2/3 Commands, `channel-group`
<https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9600/software/release/17-2/command_reference/b_172_9600_cr/layer_2_3_commands.html>

```
channel-group channel-group-number mode {active | auto [non-silent] | desirable [non-silent] | on | passive}
```

with the syntax description of the one optional word:

> `non-silent` - (Optional) Configures the interface for nonsilent operation when connected to a partner that is
> PAgP-capable. Use in PAgP mode with the auto or desirable keyword when traffic is expected from the other
> device.

*Configuring EtherChannels*, Catalyst 9500 IOS XE 16.6.x, prints the same grammar with the brackets in a
different order and the same binding:
<https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/16-6/configuration_guide/b_166_lyr2_lyr3_9500_cg/b_166_lyr2_lyr3_9500_cg_chapter_011.html>

```
channel-group channel-group-number mode {auto [non-silent] | desirable [non-silent] | on} | {active | passive}
```

and the step text says the same thing in words: "`non-silent` - (Optional) If your device is connected to a
partner that is PAgP-capable, configures the device port for nonsilent operation when the port is in the `auto`
or `desirable` mode."

Three facts follow from the line itself, and none of them needs a transcript:

1. `mode` is the only keyword that may follow the group number. `channel-group 5 flurbish` has no parse.
2. `mode` must be followed by one of the five mode words. `channel-group 5 mode` stops at the missing keyword,
   which the CLI's own error table calls `% Incomplete command.` ("You did not enter all the keywords or values
   required by this command." - *Using the Command-Line Interface*, Catalyst 9600 17.16.x,
   <https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9600/software/release/17-16/command_reference/b_1716_9600_cr/using_the_command-line_interface.html>).
3. `non-silent` is inside the `auto` and `desirable` alternatives only, so `... mode on non-silent`,
   `... mode active non-silent` and `... mode passive non-silent` are outside the grammar too. That is the
   reading of the bracket, and it is the reading the field text supports: the word exists to tell PAgP that
   traffic is expected, and PAgP is what `auto` and `desirable` switch on.

## What this console did, measured

One session on a `C2960X-24TS-L`, `Gi1/0/1`, before this change:

```
sw1(config-if)#channel-group 5 flurbish
Creating a port-channel interface Port-channel 5
Interface Gi1/0/1 added to channel group 5 (mode active)
sw1(config-if)#channel-group 5 on non-silent
Interface Gi1/0/1 is already in channel group 5 (mode active), so nothing was added
sw1(config-if)#channel-group 5 mode
Channel group 5 mode changed from on to active
```

`config.lags['5']` held the port after the first line: the typo became configuration, and `show etherchannel
summary` then reported `Po5(SD)` with a member. This is the same fault the undo side closed in #1510 (`no
channel-group 1 mode on` removed the port), arriving from the other direction.

After the change:

```
sw1(config-if)#channel-group 5 flurbish
% channel-group takes the group number and, after it, only "mode": the word "flurbish" was not used, and nothing was changed
sw1(config-if)#channel-group 5 active
% channel-group takes the group number and, after it, only "mode": the word "active" was not used, and nothing was changed
sw1(config-if)#channel-group 5 mode active flurbish
% channel-group takes the group number and one mode, and then nothing: the word "flurbish" was not used, and nothing was changed
sw1(config-if)#channel-group 5 mode on non-silent
% channel-group takes the group number and one mode, and then nothing: the word "non-silent" was not used, and nothing was changed
sw1(config-if)#channel-group 5 mode
% Incomplete command: channel-group 5 mode active|passive|on
```

with no group, no receipt and no member in any of those sessions, and an existing group's mode, members and
running-config untouched.

## What is still taken, deliberately

* **`channel-group 5 mo active`** - `mode` abbreviates to any prefix, because it is the only keyword in that
  position; a box that abbreviates keywords takes it, so this console does too.
* **The PAgP sentence keeps priority.** `channel-group 5 mode auto non-silent` answers `% Invalid mode: auto
  (use active|passive|on)`, not the tail refusal. The line cannot be applied on this box whatever follows the
  mode, and `auto` is the fault the operator can act on.
* **`channel-group 5 mode static`** - this console's own spelling for `mode on`, which it already accepted, and
  which is outside the vendor line. Left as it is: it is an accepted spelling, not a swallowed word, and a
  separate question.
* **A bare `channel-group 5`** - no longer `mode active`. This note left the line open; it is settled in
  `research/channel-group-needs-a-mode.md` (the 2960/3550 transcripts answer `% Incomplete command.`), and the
  console now refuses it.

## Unresolved

1. ~~**The bare form.**~~ **Settled** by `research/channel-group-needs-a-mode.md`: the number alone is
   `% Incomplete command.` on a 3550 and a 2960, the vendor's Defaults row says "No mode is configured", and the
   console refuses the line instead of assuming `active`.
2. **`non-silent` on an LACP mode.** The bracket says no and the field text says "in PAgP mode", but no
   transcript in hand shows a box refusing `channel-group 1 mode active non-silent`. The caret answer is what
   the error table predicts, and this console cannot reach the question anyway: it refuses `auto`/`desirable`
   as unavailable modes, so a legal `non-silent` line cannot be typed here.
3. **The group-number range is per platform** - 1-128 on the 9600 reference, while this console states 1-4096 on
   every model. That is a different question (`research/channel-group-number-range.md`).

## What would settle it

A console paste of `channel-group 1 mode active non-silent` on any IOS or IOS XE switch, showing whether it is
refused with the caret form. (The bare `channel-group 1` half was settled by the 3550 and 2960 transcripts in
`research/channel-group-needs-a-mode.md`.)
