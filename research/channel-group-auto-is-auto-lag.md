# `channel-group auto`: a keyword in the number's place, or a mistyped number?

**Question (one, narrow).** A 2960-X is handed `channel-group auto` — the word `auto` where the numbered form
puts its group number, and no `mode` after it. Is that a line the box has a meaning for, and what does this
console answer?

**Verdict: the box has a meaning for it, and it has nothing to do with channel group numbers.** `[no]
channel-group auto` is the per-port half of the **auto-LAG** feature: it switches automatic EtherChannel
creation on or off for that port, takes no number and no `mode`, and is on by default ("By default, the
auto-LAG feature is enabled on the port"). The feature only acts when the *global* half, `[no] port-channel
auto`, is configured — "By default, auto-LAG is disabled globally and is enabled on all port interfaces. The
auto-LAG applies to a switch only when it is enabled globally." This console answered the word with the id
check's range — `% Invalid channel group id "auto": a channel group is identified by a number, 1-4096` — on
both doors. That sentence tells an operator who typed a documented keyword that they mistyped a number, and
there is no number for them to correct. Nothing here models auto-LAG (a bundle formed by LACP negotiation with
a partner, with no `channel-group <n> mode` line on the port), so the line is now **refused by name**, and
nothing is written.

## Evidence

| Source | Says |
| --- | --- |
| [Consolidated Platform Configuration Guide, IOS 15.2(7)E (Catalyst 2960-X), *Configuring EtherChannels*](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_7_e/configuration_guide/b_1527e_consolidated_2960x_cg/m_lay2_ethchl_cg_2960.html) | *Auto-LAG*: "provides the ability to auto create EtherChannels on ports connected to a switch. By default, auto-LAG is disabled globally and is enabled on all port interfaces. The auto-LAG applies to a switch only when it is enabled globally." *Configuring Auto-LAG Globally*: step 3 is `[no] port-channel auto`. *Configuring Auto-LAG on a Port Interface*: step 4 is `[no] channel-group auto`, purpose "Enables auto-LAG feature on individual port interface", with the note "By default, the auto-LAG feature is enabled on the port." Feature history: "Cisco IOS 15.2(3)E2, Cisco IOS XE 3.7.2E — Auto-LAG feature was introduced." |
| Same page, *Configuring Auto LAG: Examples* | The example config is `port-channel auto`, then `show etherchannel auto`; the sample output's flag legend ends with `A - formed by Auto LAG` and the row reads `1      Po1(SUA)        LACP      Gi1/0/45(P) Gi2/0/21(P) Gi3/0/21(P)` — the bundle exists with no per-port `channel-group <n> mode` line. |
| [Consolidated Platform Configuration Guide, IOS 15.2(3)E and later (Catalyst 2960-X), same chapter](https://cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_3_e/consolidated_guide/b_1523e_consolidated_2960x_cg/m_lay2_ethchl_cg_2960.html) | The same two procedures and the same default note on the release that introduced the feature. |
| [Software Configuration Guide, IOS XE Denali 16.1.x (Catalyst 3850), *Configuring EtherChannels*](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst3850/software/release/16-1/configuration_guide/b_161_consolidated_3850_cg/b_161_consolidated_3850_cg_chapter_0101010.html) | `channel-group auto` on the interface, `port-channel auto` globally, "show etherchannel auto", same default note; the feature table gives the same introduction releases. |
| [Layer 2 Configuration Guide, IOS XE 17.15.x (Catalyst 9300), *Configuring EtherChannels*](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-15/configuration_guide/lyr2/b_1715_lyr2_9300_cg/configuring_etherchannels.html) | "auto-LAG is disabled globally and is enabled on all port interfaces"; step 4 `[no] channel-group auto`. |
| [Layer 2 Configuration Guide, IOS XE 17.18.x (Catalyst 9600)](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9600/software/release/17-18/configuration_guide/lyr2/b_1718_lyr2_9600_cg/configuring_etherchannels.html) | The same pair of commands, twenty years of releases later, with `port-channel auto` named as the global door. |
| [Catalyst 2960-X Layer 2 Command Reference 15.2(7)E, `channel-group`](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_7_e/command_reference/b_1527_2960x_cr/layer_2_commands.html) | The **numbered** form: `channel-group channel-group-number mode {auto [non-silent] \| desirable [non-silent] \| on} \| {active \| passive}`. The `auto` here is *after* `mode` and is the PAgP mode; it is a different word in a different position from the lone `auto` this note is about. |

## What is known

* **The word has its own form of the command, and the form has no number.** Every guide above prints
  `[no] channel-group auto` as a step of its own, in interface configuration mode, with the numbered line
  `channel-group <n> mode {...}` documented separately in the command reference. The number and the keyword
  are alternatives at the same node, not one inside the other.
* **It is a per-port switch with a global arming command.** Per port it is *enabled* by default; globally
  auto-LAG is *disabled* until `port-channel auto`. A port can therefore be auto-LAG-enabled and still form
  nothing, which is the state of every factory-default switch.
* **The feature is not this command's bundle.** An auto EtherChannel is formed by an LACP negotiation with a
  partner that has EtherChannel configured, appears with no `channel-group <n> mode` line on its members, and
  is marked `A` in the summary's flag column.
* **`no channel-group auto` is not an undo of a channel group.** It is the disable half of the same port
  switch; the guide's own guideline says a port that is already in a manual EtherChannel does not join an
  auto one, so the word cannot be about leaving a manual bundle.
* **This console's two doors both reached the id check.** `channel-group auto` and `no channel-group auto`
  each answered `% Invalid channel group id "auto": a channel group is identified by a number, 1-4096`.

## What is inferred

* **That a box answers `channel-group auto` with nothing.** The guides' examples show the line and then the
  next prompt, with no receipt; a config line that sets a default to itself has nothing to report. Not
  witnessed — see below.
* **That abbreviations resolve.** `auto` is the only keyword at that node besides the number, so `au`, `aut`
  and `a` are unique prefixes the IOS parser accepts, the same way `mo` reaches `mode` one position later.
  This is the parser's rule, applied by analogy; no capture shows `channel-group au`.
* **That a router refuses the numbered form before the word is read.** This console's capability gate answers
  `channel-group ...` on a device without `l2-forward` with its own sentence, and that gate sits in front of
  this handler for the set form. The undo door has no such gate and now answers the auto-LAG sentence, which
  is still true of it: nothing was changed.

## What remains unresolved

1. **The exact bytes for the two lines.** No transcript of `channel-group auto` or `no channel-group auto` was
   found — only the procedure tables, which show the command and no output. If the box prints nothing, this
   console's refusal is the one thing a box does not do — but silence would claim the port is now auto-LAG
   enabled, and this console cannot form an auto EtherChannel, so the refusal is the honest half.
2. **Whether `show running-config` prints `no channel-group auto`.** A box prints non-default config, so a
   port with auto-LAG disabled should carry that line; no capture shows it. Modelled as nothing here.
3. **Whether `channel-group auto` on a member of a manual bundle is refused or accepted-and-ignored.** The
   guideline says such a port "will not bundle to an auto EtherChannel when it is already a member of a manual
   EtherChannel"; it does not say what the line answers. This console leaves the manual bundle alone and says so.
4. **`port-channel auto`, `port-channel <n> persistent` and `show etherchannel auto`** are the rest of the
   feature and are not modelled. They are new commands, not a wording question.

**What would settle 1-3:** one paste from a 2960-X or 9300 — `channel-group auto`, `no channel-group auto`,
`show running-config interface <port>` — before and after `port-channel auto`.

## What changed

`engine/cli.js` `_channelGroup()`: a new `_autoLagWord()` (exact `auto`, or any unique prefix of it) is read on
both doors before the id check. The set form answers

```
sw1(config-if)#channel-group auto
% channel-group auto is auto-LAG, not a group number: it switches auto-LAG on for this port, which the box has on already and acts on only after `port-channel auto`. This console models no auto-LAG, so nothing was changed
```

and the undo form answers the same sentence with "switches auto-LAG off for this port", adding
`- Gi1/0/1 stays in channel group 1` when the port is in a bundle. A word after the keyword is named rather
than dropped. Nothing is written: no group, no member, no `Port-channel`, no running-config line.

`test/channel-group-auto-is-auto-lag.test.js` pins 43 checks: the sentence on a 2960-X, a generic switch and a
port on a router; `AUTO`, `au` and `aut`; the surplus word; the undo naming the group the port stays in; the
mode and membership of an existing group surviving both doors; and the neighbours (`channel-group flurbish`,
`channel-group 5`, `channel-group 5 mode auto`, the numbered join and its undo) answering as before.

## Sources not used

Search results and vendor forum threads were read for a transcript of either line; none printed one. The
`show etherchannel auto` sample above is the only output of the feature found in the vendor books, and it is
of a *formed* auto bundle, not of the port switch.
