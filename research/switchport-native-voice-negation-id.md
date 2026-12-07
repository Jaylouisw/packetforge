# `no switchport trunk native vlan` / `no switchport voice vlan` — the id is read, not ignored

**Question (one, narrow).** #1887 gave `switchport access vlan` one id in both directions. The other two per-leaf
VLAN positions were left alone. What do their `no` forms do with an argument today, and what should they do?

**Verdict: read it.** Both `no` branches threw the argument away, so a line naming one VLAN removed whichever
VLAN happened to be stored — a receipt for a line nobody typed — and a word in that position was not even
mentioned. They now take one id, refuse a word in that position with the same quoted refusal the other VLAN
doors use, refuse a surplus word, and treat a clean id as a check on the stored value, which is the rule the
access spelling already follows (`research/switchport-access-vlan-argument.md`).

## Evidence

| Source | Says |
| --- | --- |
| [Catalyst 9300, IOS XE 17.16, *VLAN Commands* — `switchport trunk`](https://cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-16/command_reference/b_1716_9300_cr/vlan_commands.html) | The positive form is `switchport trunk native vlan vlan-id`; the undo is `no switchport trunk native vlan [vlan-id]` — one optional value, the same single id. |
| the same book, `switchport voice vlan` | The positive form is `switchport voice vlan {vlan-id \| dot1p \| none \| untagged}`; `no switchport voice vlan` is written with no argument at all. This console has always accepted `no switchport voice vlan <id>`, and a value it accepts must not be silently ignored. |
| this console, `test/switchport-negation.test.js` | The access `no` form's id is a check: naming a different id is refused with both numbers. One rule across the three spellings beats three, and the suite already pins the access one. |
| this console, `_vlanIdRefusal()` | The shape rule every VLAN door shares: digits only, 1-4094, the word quoted back. |

## What was wrong

Measured on `a5d25838`, `Fa0/1` in trunk mode carrying native VLAN 20 and voice VLAN 40:

```
sw1(config-if)#no switchport trunk native vlan 30
Trunk native VLAN 20 removed from Fa0/1 (back to 1)
sw1(config-if)#no switchport trunk native vlan abc
Trunk native VLAN 20 removed from Fa0/1 (back to 1)
sw1(config-if)#no switchport voice vlan 999
Voice VLAN 40 removed from Fa0/1
```

Three lines, three removals, none of them naming the VLAN that was removed. The number was never read, so there
was nothing to compare: a typo cleared the leaf, and a wrong-but-clean id cleared it too.

## What was changed

* `engine/cli.js`, the trunk-native and voice positions of the `no` branch in `_switchport()`: the argument goes
  through `_vlanIdRefusal()` before `parseInt`, is compared with the stored value, and a surplus word is refused
  before anything is written:

  ```
  sw1(config-if)#no switchport trunk native vlan 30
  % Fa0/1 trunk native VLAN is 20, not 30
  sw1(config-if)#no switchport trunk native vlan 20abc
  % Invalid VLAN id "20abc": a trunk native VLAN is a whole number from 1 to 4094 - nothing was removed
  sw1(config-if)#no switchport voice vlan 40 extra
  % no switchport voice vlan takes one VLAN id and nothing after it: the word "extra" was not used, and the voice VLAN is unchanged
  ```

  Bare `no switchport trunk native vlan` / `no switchport voice vlan` still remove the leaf, and the id that is
  really set still removes it.
* `test/switchport-negation.test.js` — 23 assertions across seven bad lines, each naming the offending word,
  printing no `NaN`, and leaving the stored state byte-identical, plus the two removals that must still work.

## What is left

The **positive** forms still drop a word after the id: `switchport trunk native vlan 20 extra` stores 20 and
`switchport voice vlan 20 extra` stores 20, both without a word about `extra` — the silence #1887 removed from
`switchport access vlan`. Same sentence, same three lines of code, one change of its own.
