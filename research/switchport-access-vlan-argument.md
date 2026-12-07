# `switchport access vlan` — one id, in both directions, and nothing after it

**Question (one, narrow).** `switchport access vlan vlan-id` names a single VLAN on a real IOS switch. What does
its `no` form take, and what happens to a word that follows the id — is `no switchport access vlan 10abc` a
different command from `no switchport access vlan 10`, or a typo the parser should refuse?

**Verdict: one id in both directions, and nothing after it.** The command reference writes the positive form as
`switchport access vlan vlan-id` and the undo as `no switchport access vlan [vlan-id]` — the id is optional on the
`no` form (bare `no switchport access vlan` clears the leaf), and when it is given it is *one* VLAN id, not a
prefix of a larger word. So `10abc` is not "VLAN 10 with a tail"; it is not an id, and nothing is applied.

## Evidence

| Source | Says |
| --- | --- |
| [Catalyst 9300, IOS XE 17.16, *VLAN Commands* — `switchport access vlan`](https://cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-16/command_reference/b_1716_9300_cr/vlan_commands.html) | The syntax lines: `switchport access vlan vlan-id` and `no switchport access vlan [vlan-id]`. One value position; the `no` form's argument is optional and, when present, is the same single id. |
| [Catalyst 2960-X, 15.2(6)E, *Interface and Hardware Commands* — `speed`, `duplex`](http://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15_2_6_e/command_reference/b_1526_2960x_cr/interface_and_hardware_commands.html) | The same book's error table gives the generic parse answer for a word outside a command's shape: `% Invalid input detected at '^' marker.` — the point of the error is the surplus word, and nothing is applied. Already quoted in `research/speed-duplex-grammar.md`. |
| this console, `test/switchport-negation.test.js` | The `no` form's id is a check on the leaf that is really set: naming a different id is refused with both numbers rather than removing a VLAN the operator did not name. That rule is this console's (and the suite pins it); it only ever needed the id to be an id. |

## What was wrong

The `no` branch read its id with `parseInt`, which is not a reader but a prefix scanner:

* `no switchport access vlan 10abc` removed **VLAN 10**, announced `Access VLAN 10 removed from Fa0/1 (back to 1)`,
  and never mentioned the tail.
* `no switchport access vlan 1e1` read as **1**, so the mismatch check answered against a number that was not in
  the line.
* `no switchport access vlan abc` reached the mismatch refusal as
  `% Fa0/1 access VLAN is 30, not NaN` — a NaN in the one line the operator reads, for a token that is not an id.

The positive branch printed the right refusal for a word (`% Invalid VLAN id "abc": an access VLAN is a whole
number from 1 to 4094`, #1409) but dropped whatever followed the id: `switchport access vlan 40 extra` stored 40
and answered in the shape of a change nobody typed — the same silence `switchport mode access flurbish` is
refused for (`research/speed-duplex-grammar.md`).

## What was changed

* `engine/cli.js`, the `switchport access vlan` position in `_switchport()`: the positive form refuses a word after
  the id (`% switchport access vlan takes one VLAN id and nothing after it: the word "extra" was not used, and the
  access VLAN is unchanged`); the `no` form refuses the same surplus word in its own wording, and hands its id to
  the shared `_vlanIdRefusal()` shape check before `parseInt`, so a non-id is quoted back
  (`% Invalid VLAN id "30abc": an access VLAN is a whole number from 1 to 4094 - nothing was removed`). The
  existing "names a different id" refusal and the bare `no switchport access vlan` leaf removal are unchanged.
* `test/switchport-negation.test.js` — 13 assertions: each of the four bad lines names the offending word, prints
  no `NaN`, and leaves the port's stored state byte-identical; the id that *is* set still removes the leaf.

## What is left

The other two per-leaf VLAN positions have the same trailing-word silence in both directions — `switchport voice
vlan 10 extra` and `switchport trunk native vlan 10 extra` store 10 without a word about `extra`, and their `no`
forms ignore the id entirely (`no switchport trunk native vlan 10` clears whatever native VLAN is set). That is
the next change, not this one: each needs its own answer for what the optional argument on the `no` form means,
and the vendor's syntax lines for those two commands have to be read the same way as this page before the
sentences are written.
