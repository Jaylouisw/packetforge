# `spanning-tree port-priority`: a command a box has, answered as a word this console had never heard

**Question (one).** A Catalyst takes two spanning-tree tunables on a port, `spanning-tree cost` and
`spanning-tree port-priority`. `cost` is named in this console's list of real-but-unmodelled verbs and is answered
honestly; `port-priority` was not in that list, so both of its forms fell through to the unknown-word sentence -
including a removal whose only named exit clears the *bridge* priority:

```
sw1(config)#interface Gi1/0/1
sw1(config-if)#spanning-tree port-priority 16
% Unknown spanning-tree sub-command "port-priority": the only form is `spanning-tree priority <0-61440 in 4096 steps>`
sw1(config-if)#no spanning-tree port-priority
% Unknown spanning-tree sub-command "port-priority": the only form here is `no spanning-tree` (clears the bridge
  priority), or `no spanning-tree priority`
```

Measured on `main` at `ba1c2f3c`, the `C2960X-24TS-L` catalogue entry. The question is what a box takes in that
place, what the model can say about it once the word is admitted, and which parts of the answer the captures do not
settle.

**Verdict.** The command exists on every Catalyst, in interface configuration mode, with a default of 128; this
model keeps no per-port priority, so every `Prio.Nbr` cell it prints is `128.<n>`. The answer is therefore a named
gap rather than a typo: the verb is admitted (`STP_UNMODELLED`), the sentence names the command, quotes the default
128, says nothing was changed, and the `no` form says there is nothing to remove without offering
`no spanning-tree`. The **range** is deliberately left out of the sentence - see *Unresolved* - because it is the
one field the families disagree about.

## Sources

| Source | What it settles |
| --- | --- |
| Consolidated Platform Command Reference, Cisco IOS Release 15.2(6)E (Catalyst 2960-X), `spanning-tree port-priority` <https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15_2_6_e/command_reference/b_1526_2960x_cr.pdf> | The command's own page, in the book this console's `show spanning-tree` table is transcribed from: "To configure an interface priority when two bridges tie for position as the root bridge, use the **spanning-tree port-priority** command **in interface configuration mode**"; the syntax is `spanning-tree [{vlan vlan-id}] port-priority port-priority`; "The port priority in increments of sixteen. The range is 0 to 240. The default is 128"; Command Modes: Interface configuration. |
| Software Configuration Guide, Cisco IOS Release 15.2(2)E (Catalyst 2960, 2960-S, 2960-SF, 2960-Plus), *Configuring Spanning Tree Protocol* <https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/15-2_2_e/configuration/guide/b_1522e_2960_2960c_2960s_2960sf_2960p_cg/m_1522e_layer2_stp_2960_2960s_cg.html> | The same sentence in the configuration guide's step table (range 0 to 240 in increments of 16, default 128), and the default-setting table: "Spanning-tree port priority (configurable on a per-interface basis) 128" - a per-port field, distinct from the "VLAN port priority" row beside it. |
| Layer 2 Configuration Guide, Cisco IOS XE 17.15.x (Catalyst 9500), *Configuring Spanning Tree Protocol* <https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/17-15/configuration_guide/lyr2/b_1715_lyr2_9500_cg/configuring_spanning_tree_protocol.html> | The same range, step and default on the IOS XE generation, and the same default table row ("Spanning-tree port priority (configurable on a per-interface basis) 128"). The command survived the move to XE unchanged. |
| *Configuring Spanning Tree*, Catalyst 4500, 12.2(15)SG <https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst4500/12-2/15-02SG/configuration/guide/config/spantree.pdf> | "The possible priority range is 0 through 240 ... The port_priority value can be from 0 to 240, in increments of 16", with `spanning-tree vlan 200 port-priority 64` accepted at `(config-if)`. So the 0-240/16 scale is not an artefact of the 2960-X book - the 12.2-era Catalyst 4500 guide prints it too. |
| CCNP SWITCH v7 module 4 (Cisco Networking Academy slide deck) <https://netacad.fit.vutbr.cz/wp-content/uploads/ccnp/switch/v7-new/SWITCH_M4_ENG_v7.pdf> | A *live* `?` capture, not prose: `DLS2(config-if)# span vlan 1 port-priority ?` answers `<0-240> port priority in increments of 16`, and the slide notes "Changing port priority, by default 128, range 0 - 240". This is the parser's own answer to the range question on a lab Catalyst. |
| Cisco tech note 10555, *VLAN Load Balancing Between Trunks via STP Port Priority* <https://www.cisco.com/c/en/us/support/docs/lan-switching/spanning-tree-protocol/10555-15.html> | The command as typed and the cell it moves: `Catalyst_R(config-if)#spanning-tree port-priority 160` is accepted on `FastEthernet 3/2`, and the note reads the change out of `show spanning-tree interface` - the `Prio.Nbr` column of the table this console prints. It also shows the sibling `spanning-tree vlan 1 port-priority 64`, the per-VLAN spelling this console refuses as a per-VLAN form. |
| Cisco Nexus 7000 Series NX-OS Layer 2 Switching Command Reference, `spanning-tree port-priority` (PDF) <https://www.cisco.com/c/en/us/td/docs/switches/datacenter/nexus7000/sw/layer2/command/cisco_nexus7000_layer2_command_ref/cisco_nexus7000_layer2_command_ref_chapter_0111.pdf> | The other side of the split: `spanning-tree [vlan vlan-id] port-priority value`, "Port priority; valid values are from 1 to 224 in increments of 32", default 128, "The priority values are 0, 32, 64, 96, 128, 160, 192, and 224. All other values are rejected." (The Nexus 3548 book repeats it as "from 1 to 224", an obvious dropped `0`.) |
| `research/stp-port-table-prio-nbr-column.md` and `research/show-spanning-tree-header-block.md` (this repo) | The `Prio.Nbr` cell is the 16-bit port ID: the port priority in the high half, the port's number in the low half, printed `128.1`, `128.25`. That column is why this command matters here at all - it is the field a port priority would move. |

## What a port priority does, and why this console cannot hold one

A bridge's port ID is 16 bits: the port priority in the high 8 and the port number in the low 8. `show
spanning-tree` prints it twice - as `Prio.Nbr` in the port table, and as the number in the `Port` line when the
reporting bridge is not the root (`Port  23 (GigabitEthernet0/23)`). The tie-break it feeds is the last one in the
root-port election: equal root path cost, then lowest sender bridge ID, then lowest sender port ID. So the command's
whole effect is on a column this console already prints, and the value it would move is 128 on every port here -
`engine/stp.js:104` states that per-port priority is not modelled and every port sits at the default.

That is why the answer is a gap and not a feature: accepting `spanning-tree port-priority 16` and storing it would
mean a second per-port field, a `Prio.Nbr` cell that reads `16.1`, and a tie-break that consults it - none of which
is in scope for a fidelity fix, and all of which would be new behaviour rather than a corrected reading of the old.
The honest fix is the one this console already applies to `cost`, `portfast`, `bpduguard` and the rest: the verb is
known, the answer says the model has no such tunable, and nothing is written.

## What was changed

`engine/cli.js`: `port-priority` joins `STP_UNMODELLED`, and both doors route it to `_stpPortPriorityRefusal()`
before the shared sentence, because a port priority is not a *global* spanning-tree verb at all:

```
sw1(config)#spanning-tree port-priority 16
% spanning-tree port-priority belongs to an interface: enter one first, e.g. interface Gi1/0/1

sw1(config-if)#spanning-tree port-priority 16
% spanning-tree port-priority is not modelled: a box sets one port's priority there (default 128), and this
  console keeps one bridge priority, so nothing was changed
  a port priority is the high half of the port ID that breaks a tie between two equal paths; the election here
  turns on `spanning-tree priority <0-61440 in 4096 steps>`

sw1(config-if)#no spanning-tree port-priority
% spanning-tree port-priority is not modelled, so there is nothing to remove: a box would put the port back to
  its default priority (128), and this console keeps one bridge priority, which is unchanged
```

Three things the old sentence did that this one must not:

1. **Called a real command unknown.** "Unknown spanning-tree sub-command" sends an operator hunting for a typo in
   a command their switch has - the false fact #1493 (`portfast`) and #1509 (`vlan`) were fixed for.
2. **Handed them a destructive exit.** The `no` form's only named option was `no spanning-tree`, which clears the
   bridge priority and re-runs the election - a command that changes the answer to a question nobody asked. The
   `no spanning-tree portfast` defect in #1501 was the same shape one door over.
3. **Named one form.** A box takes `spanning-tree port-priority <n>` and `spanning-tree [vlan <id>] port-priority
   <n>`; the second is a per-VLAN view this console refuses with its one-tree sentence, unchanged.

The mode split is the one part of the answer that is *this console's* reading rather than a capture's: on a box
`spanning-tree port-priority` at `(config)#` is an invalid input, so the sentence names the mode it belongs to and
a port of *this* device (the first key of `device.interfaces`), rather than quoting a Catalyst name that a generic
L2 switch or an Aruba box does not have.

`test/stp-port-priority-refusal.test.js` pins it: 24 assertions - not unknown in either mode, the default quoted,
no range asserted, the bridge priority set beforehand still 4097 after both forms, nothing written to
`show running-config`, a genuine misspelling still quoted back, the per-VLAN spelling untouched, and the example
port following the device.

## Inferred, not captured

- **Nothing is written when the line is refused.** No transcript in hand shows `spanning-tree port-priority`
  answered on a box in a way that leaves a partial write, but IOS parses a whole line before it executes any of it
  (the same inference `research/vlan-name-space.md` records for a two-word VLAN name), and a refusal that wrote
  half a setting would be a worse defect than the one being fixed. The test asserts the observable half: no
  `spanning-tree port-priority` line in `show running-config`, and the bridge priority unchanged.
- **The global-config sentence.** No capture shows what a box prints for `spanning-tree port-priority 16` typed at
  `(config)#`; the answer here claims only that the command belongs to an interface, which every command
  reference's "Command Modes: Interface configuration" line supports, and does not quote a `%` sentence at all.
- **A value off the ladder.** Nothing in hand shows the box's wording for `spanning-tree port-priority 8` (0-240 in
  steps of 16 leaves 8 off the ladder). It is never printed here: the refusal says nothing about the value typed.

## Unresolved, and what would settle it

| Open | Why it is open | What settles it |
| --- | --- | --- |
| **The range, and therefore whether to print one.** The Catalyst books say 0-240 in increments of 16; the Nexus book says 0-224 in increments of 32; both call the default 128. | The console serves Cisco, Aruba, Dell, Juniper and more; a sentence that says "0-240 in steps of 16" is a fact about one family, and the refusal has to be true for a device whose `spanning-tree` is a different grammar altogether. The default (128) is the only value every family's book agrees on, so only the default is printed. | One capture per family of the `?` line at `(config-if)#spanning-tree port-priority ?` - the CCNP slide already gives the Catalyst one (`<0-240> port priority in increments of 16`); an NX-OS and an Aruba equivalent would decide whether a range can be printed, or whether it must stay out. |
| **What a non-default port priority looks like in the two views.** Whether `show running-config` prints ` spanning-tree port-priority 160` inside the interface block (surely yes, since it is non-default) and whether the tree's `Prio.Nbr` cell then reads `160.<n>`. | No transcript in hand; the tech note 10555 shows the command accepted and the column changing, but its `show spanning-tree interface` output is quoted without the cell values in the extract read here. | One Catalyst transcript: `interface Fa0/2`, `spanning-tree port-priority 160`, `end`, `show running-config`, `show spanning-tree`. It would also be the capture that makes per-port priority implementable, if that is ever in scope. |
| **Whether `no spanning-tree port-priority` on a port at the default prints anything.** | No capture; this console prints the gap sentence in both cases, which is true of the model (there is nothing to remove ever). | The same transcript, plus the `no` form typed twice. |
