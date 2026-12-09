# `no description <word>` — does a box take the argument, or is the word a parse error?

**Question (one, narrow).** `no description` clears a port's description. Its syntax has no argument. So when an
operator types `no description flurbish`, does a real IOS-like box (a) reject the line as a parse error and leave
the description alone, or (b) treat `flurbish` as the description being removed — or as text to ignore — and clear
the description anyway?

**Verdict: (a), a parse error, on the IOS evidence.** The vendor's syntax line for the `no` form is bare, and the
CLI's answer to a word past a complete command is `% Invalid input detected at '^' marker.`, not a silent clear.
This console cleared the description and dropped the word (#2128), which is the one answer that hides a keystroke:
the receipt (`Description removed: lab`) is byte-identical to the one a correct `no description` gives.

## The evidence

**1. The syntax has no argument.** The IOS XE qualified CLI reference prints the pair on one line, and the `no`
side carries nothing:

> `description string`
> `no description`
> … This string is limited to 200 characters.
> Command Default: No description is added.

— *Interface Commands*, IOS XE qualified CLI command reference,
https://www.cisco.com/c/en/us/td/docs/routers/sdwan/command/iosxe/qualified-cli-command-reference-guide/m-interface-commands.pdf

The Catalyst 2960 guide says the same thing in prose, with no argument and no `[ ]` brackets:

> Use the **no description** interface configuration command to delete the description.

— *Configuring Interface Characteristics* (Catalyst 2960, 15.2(1)E),
https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/15-2_1_e/configuration/guide/2960_scg/swint.pdf

The same document's CLI chapter, and the Industrial Ethernet 4000/5000 guide, define what happens to a word the
parser did not expect:

> `% Invalid input detected at '^' marker.` — You entered the command incorrectly. The caret (^) marks the point
> of the error.

— https://gzhls.at/blob/ldb/6/d/3/2/141d1b7d8452ccba6ac5ea611c7a53a7e0f5.pdf (IE 4000/4010/5000 switch
configuration guide, *Using the Command-Line Interface*); the same table appears in the IOS XE fundamentals
CLI book already cited by `research/ip-address-trailing-word.md`.

**2. Someone hit it in the field.** The `cisco.ios` Ansible collection lists, among its bugfixes:

> ios_route_maps - Fixes an issue where 'no description value' is an invalid command on the latest devices.

— https://github.com/ansible-collections/cisco.ios/blob/main/CHANGELOG.rst (v9.1.2)

Reading it carefully: the collection *generated* `no description <value>` for route-map entries and the **device
rejected it**. That is direct, if second-hand, evidence for (a) on "the latest devices" — the argument form is not
accepted everywhere, and a tool that assumed it was had to be changed.

## The divergence worth recording

NX-OS documents the opposite for its own `description` command: `description <desc_line> | no description
[ <desc_line> ]`, where the bracket is a real optional argument
(https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus3600/sw/7x/command_references/703f34/config/b_N3600_Config_Commands_703F34/b_N3600_Config_Commands_703F34_chapter_0100.html).
So "the `no` line never takes the text" is an **IOS** rule, not a CLI-universal one. This model is IOS-shaped and
the refusal is scoped to it; a future Nexus device profile should not inherit the sentence without re-asking.

## What this model does, and why

The branch is `engine/cli.js`, `_ifaceMode()`, `head === 'no' && tokens[1] === 'description'`. The guard landed on
2026-12-09 (#2131); this note is the evidence record behind it, and `docs/CLI.md` carries the operator-facing
paragraph. The guard sits **before** the state check, so both states answer in one sentence and nothing is cleared:

```
sw1(config-if)#description lab
Description set: lab
sw1(config-if)#no description flurbish
% `no description` takes no argument: it clears the description, `description <text>` sets one (the word "flurbish" was not used, and the description was not removed)
sw1(config-if)#show interfaces Gi1/0/2
  status: down (no cable), protocol: down, desc: lab
```

| typed | before | now |
|---|---|---|
| `no description flurbish` (description `lab`) | `Description removed: lab`, word dropped | refusal naming `flurbish`; `lab` still set |
| `no description flurbish` (no description) | `Gi1/0/2 had no description` — true, word dropped | the same refusal; word named |
| `no description flurbish napkin` | clears, drops both | refusal quoting `flurbish napkin` |
| `no description` | clears, names what it removed | unchanged |
| `no desc ?` / `no description ?` | help-key refusal | unchanged (that door runs earlier) |

`test/no-description-surplus-word.test.js` covers both states, the multi-word form, the abbreviation, the help-key
door, the two surfaces that still show the description, and a router port.

## What is unresolved

1. **No transcript.** Nobody in the sources above prints `no description flurbish` at a prompt and shows the
   caret. The verdict rests on the syntax block plus the generic parse-error rule, both vendor-published, and on
   the Ansible report. A pasted session from a Catalyst or an ISR would settle it outright.
2. **Which word the caret marks**, and whether the box prints the echoed line above it as it does for some
   refusals — this console prints one `%` line and no echo, like every other surplus-word door here. The echo
   would be cosmetic.
3. **Whether any IOS release accepts the argument on the line-command `no` form.** IOS is inconsistent about this
   for *line* commands (`banner`, `description`), where the parser sometimes eats the rest of the line. The
   Ansible changelog is a hint that behaviour differs across releases ("on the latest devices"), which is the one
   place this note would change its mind: a capture of an older release accepting the text would make the
   refusal a *narrowing* rather than a correction, and would belong in the note rather than in the engine.
