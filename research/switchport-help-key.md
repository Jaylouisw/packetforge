# `switchport ?`: the help key inside the one command family that has a complete table

**Question (one, narrow).** At `(config-if)#` on a Catalyst, an operator presses `?` after `switchport`:
`switchport ?`, `switchport trunk ?`, `switchport trunk allowed vlan ?`. What does the box print, and what did
PacketForge print?

**Verdict: the box prints the keyword menu; this console reported the key as a typo of itself, in every
position.** `switchport ?` answered `% Unrecognized switchport command: ?` - the one key that means "what can I
type here" handed back as the wrong word - and the deeper positions were worse, because the key reached a value
parser: `switchport trunk ?` was quoted back as the two words `trunk ?`, and `switchport trunk allowed vlan ?`
answered `% cannot parse VLAN token "?"`.

That is the same defect #1679 fixed for `show ?` one word higher up, and `docs/CLI.md` already states the rule it
violates: the key is a keypress in every prompt, and it is answered with a list *where this console keeps a
complete table for that position*. `switchport` is such a position - its grammar is closed and every branch is a
branch of one method - so the table exists, and the key is answered from it now.

## What is known: the menu, from three unrelated captures

| Source | What it shows |
|---|---|
| [Network Engineering Stack Exchange, "How can I set the switchport's trunk protocol?"](https://networkengineering.stackexchange.com/questions/54464/how-can-i-set-the-switchports-trunk-protocol) | `Switch(config-if)#switchport ?` then `access Set access mode characteristics of the interface` / `mode Set trunking mode of the interface` / `nonegotiate Device will not engage in negotiation protocol on this interface` / `trunk Set trunking characteristics of the interface`, on a 2950T-24. The poster's point is a different one (that `mode trunk` is refused before the encapsulation is set), which is why the menu is in the transcript at all. |
| [My Network Lab, July 2015](https://wannabelab.blogspot.com/2015/07/) | `DLS2(config-if)#switchport ?` with the full twelve-word menu - `access`, `backup`, `block`, `host`, `mode`, `nonegotiate`, `port-security`, `priority`, `private-vlan`, `protected`, `trunk`, `voice`, each with its description, and `<cr>` on the last line. A 3560-class box. |
| [Cisco Community, "Configuring protected ports"](https://community.cisco.com/t5/switching/configuring-protected-ports/td-p/2428698) | The same menu in a troubleshooting thread, in a different order and with `native` among the words: the order varies by platform, the words and their descriptions do not. |

Three things are consistent across all three:

1. **A keyword column, then a description column.** `access` is "Set access mode characteristics of the
   interface", `mode` is "Set trunking mode of the interface", `trunk` is "Set trunking characteristics of the
   interface", `voice` is "Voice appliance attributes" - the four descriptions this console now prints.
2. **The list is the platform's, not the standard's.** The 2950 offers four words, the 3560 twelve, and `native`
   is a `switchport`-level word on some images and a `switchport trunk` word on others. There is no single menu.
3. **`<cr>` closes it.** The bare `switchport` is a legal line, so the box lists it as the empty completion. This
   console accepts the bare form and answers it in a sentence (`research/bare-switchport-command.md`), so the
   marker is honest here.

## What this console prints now

```
sw1(config-if)#switchport ?
  access  Set access mode characteristics of the interface
  mode    Set trunking mode of the interface
  trunk   Set trunking characteristics of the interface
  voice   Voice appliance attributes
  <cr>
```

Only the four words the engine accepts are listed. The vendor's other words - `backup`, `block`, `host`,
`nonegotiate`, `port-security`, `priority`, `private-vlan`, `protected` - are commands this engine does not
model, and the project's rule for a printed line is that it has to be typeable back into the prompt that printed
it without `% Unrecognized`. Listing them would print eight promises the console breaks one line later.

Deeper positions answer in the `% Usage:` shape `switchport mode ?` has used since it was written:

```
sw1(config-if)#switchport trunk ?
% Usage: switchport trunk native vlan <id> | switchport trunk allowed vlan <list|all>
sw1(config-if)#switchport trunk allowed vlan ?
% Usage: switchport trunk allowed vlan <list|all>
```

And a word the console does not know is quoted on its own, without the key:

```
sw1(config-if)#switchport frobnicate ?
% Unrecognized switchport command: frobnicate
```

The key is read before any value is parsed, so no position can hand it to a VLAN or address parser again. A `no`
line is left alone: `_noHelpKeyRefusal()` has answered the key at the end of every `no` line since #1694, with a
sentence written for the branch it stopped, and one rule for every undo is worth more than a menu in one of them.

## What is inferred

* **That the four-word menu is the right menu for *this* console.** The captures show 4, 12 and 13 words on three
  platforms, so "how long is the menu" is a per-image fact; what is fixed is the shape (keyword, description,
  `<cr>`) and the descriptions. A console that models four of the words prints four.
* **That `<cr>` belongs in the answer.** Every capture ends with it, and it says "the line you have already typed
  is complete", which is true here.
* **That the descriptions are the vendor's words rather than this console's.** They are identical across the
  three captures, which is what makes them safe to print as a quotation; the order is not, and is not treated as
  one. The order printed here is the captures' common one (`access`, `mode`, `trunk`, `voice`).

## What remains unresolved

1. **The menu for the deeper positions.** No capture of `switchport trunk ?`, `switchport access ?` or
   `switchport voice ?` was found, so those answer with a `% Usage:` line rather than a keyword menu. If a
   capture shows the box prints a menu there too, the two shapes should be unified.
2. **Whether every image prints `<cr>`.** All three captures do, and none of them is a 2960-X; the 2960-X books
   document `switchport` as taking no arguments at all.
3. **Whether the unimplemented words should be listed as "not modelled".** `switchport nonegotiate` still answers
   `% Unrecognized switchport command: nonegotiate`, which calls a real IOS command a typo. `docs/CLI.md` draws
   the distinction ("A misspelling is now `Unknown`, a real IOS sub-command this model does not implement is
   `not modelled`") and this command family does not follow it yet. That is a separate question from the help
   key, and it was left alone to keep this run to one.
4. **What a box prints for `switchport ?` on a router's switch module**, where the port may be routed and the
   word list shorter. This console refuses `switchport` on a box with no `l2-forward` before the key is ever
   read, which is the answer `test/switchport-help-key.test.js` pins.

## What would settle it

* **One capture per position, on one image**: `switchport ?`, `switchport trunk ?`, `switchport access ?`,
  `switchport voice ?` and `switchport mode ?` from the same session, with `show version` above them. Five
  screens settle every shape question above.
* **The same five on a 2960-X LAN Base**, which would settle whether that family prints the four-word menu (the
  2950 is the closest analogue found) and whether it prints `<cr>`.
