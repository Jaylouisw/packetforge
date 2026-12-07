# Plan: `interface range` is a mode a box has, and this console answers a paste with a refusal

Status: forward plan, no code. Measured on `d2d27619`, 2026-12-07, one `generic-switch` (8 ports, `Fa0/1`-`Fa0/8`)
driven through `CliSession`. Closes **no** open issue - the tracker holds zero open issues on 2026-12-07 - and it is
not a defect report: the refusal is a deliberate, documented decision (`research/interface-range-refusal.md`,
`docs/CLI.md:612-633`). Steps 2 and 5 turn that refusal into a capability, so they **need Jay's approval**. No
device, field, server or browser surface is added: the mode, the prompt and the "a range is session state, not
configuration" rule are the vendor's (`interface range {port-range | macro macro_name}`, `(config-if-range)#`).

Boundary with `docs/plans/no-form-receipts.md`: that plan owns what a `no` line prints; this one only has to
decide how many receipts a range prints. The sibling refusal `vlan 10-12` (`engine/cli.js:1560`,
`research/vlan-list-argument.md`) is **not** in scope: same shape, different object, and it needs no mode.

## What exists today

| fact | evidence |
|---|---|
| the range keyword is refused by name, at both doors and at both depths | `interfaceRangeRefusal()` `engine/cli.js:71`; called from the positive door `:2122`, the `no` door `:2083`, and reached from inside `(config-if)#` too |
| one port per line is the whole mode design | `MODE_IFACE` `:11`, `this.iface` set at `:2156-2157`, prompt at `:1351-1368`, dispatch at `:1388-1391` |
| every line in the mode reads that one port | `_ifaceMode()` `:2873`, `const iface = this.device.interfaces.get(this.iface)` `:2875` |
| a mode line may be a mode switch | `interface <name>` inside `(config-if)#` steps down to config mode and back up, restoring the mode if the name is refused (`:2925-2945`) |
| receipts already name one port | the shut form answers `Fa0/2 administratively down`; `description` answers `Description set: ...` |
| the running-config is already per port, and a range is never saved | one `interface <name>` block per port (`:9221`); the vendor states that ranges "do not get saved to NVRAM" while the macro form is configuration with a `no` form |
| the refusal is pinned by phrase | `test/interface-range-refusal.test.js:46` (shape), `:80` (bare form), `:109` (`no` form); `test/command-answers-the-question.test.js:80` requires every refusal to contain `not modelled`; `docs/CLI.md:621-630` quotes it |

Measured, this box:

```
s1(config)#interface range Fa0/1 - 3
% interface range "Fa0/1 - 3" is not modelled: a box takes `interface range <first> - <last>` (or
  `interface range macro <name>`) and applies each line to every port in it, and this console opens one port per
  line - no port was opened
s1(config)#shut
% Unrecognized config command: shut
```

So a real switch config - `interface range GigabitEthernet1/0/1-24` followed by `shut`, `switchport mode access`,
`description uplink` - fails on the mode line **and every line under it**, in the wrong mode, one refusal per line.
The port-name door is not at fault: `interface Fa0/1 - 3` still answers `% Interface not found: Fa0/1 - 3`, which is
correct for a name nobody has.

## What is missing, ranked

1. **Nothing parses the range.** `resolvePortName()` (`engine/iface-name.js`) resolves one typed name; there is no
   function that turns `Fa0/1 - 3` or `Fa0/1 , Fa0/3` into member names, so step 2 has nothing to open.
2. **No session object for "these N ports".** The session holds one `this.iface` string (`:1345`); a range is a
   list for the life of a session and must not be stored on the device (the vendor says so).
3. **Receipts are per port and unknown in a range.** A 24-port `shut` would print 24 `administratively down` lines,
   or none if a suppression rule is invented. The vendor's own examples print nothing at all for `shut`, so neither
   number is checkable - the console's receipts are its own voice and must say which port changed.
4. **A member that does not exist is unhandled.** `interface range Fa0/1 - 9` on this 8-port switch: the research
   note records this as unresolved ("caret error for the whole line, or the members that exist"), and step 1 has to
   pick one and say why.
5. **`interface range macro` needs an object that does not exist.** `define interface-range <name> <range>` is a
   global config command with a `no` form; nothing in `engine/cli.js` knows the word, so the macro form cannot be
   resolved until it does.

## Ordered steps

Each is one PR by one worker. `S` unless marked.

1. **S/M - parse a range into member names.** Add `parseRange(device, text)` beside `resolvePortName()` in
   `engine/iface-name.js`: the hyphenated form repeats the first atom's type (`Fa0/1 - 3`), with spaces and without
   (`Fa0/1-3`) are the same words, comma lists repeat the type per atom (`Fa0/1 , Gi0/2`, up to five), and
   `Fa0/1 - Fa0/3` is accepted because the vendor's own guide prints both spellings. Refuse the **whole line**
   when any member is unknown, naming the first one (`% Interface not found: Fa0/9`) - a partial range is a config
   the operator did not type, and the note's unresolved case is answered conservatively here. Tests only; no door
   changes, so nothing in `test/interface-range-refusal.test.js` moves yet.
2. **M - the mode. Needs Jay's approval.** `MODE_IF_RANGE`, `this.range` (member names), prompt
   `<host>(config-if-range)#`, and a dispatch branch beside `:1388`: for each member in port order, set
   `this.iface`, call `_ifaceMode(tokens)`, collect the output. `exit` returns to config, `end` to enable, and the
   shut line prints one receipt per member. Keep the loop in one helper so a later "one receipt for the range"
   decision changes one function. The range is never written to `config`, never printed, and does not survive the
   session - which is why `show running-config` needs no change at all.
3. **S - the exits, the switch line and the refusal that is now false.** Inside the range, `interface <name>` opens
   that one port and leaves the range (the existing rule at `:2925`); `interface range ...` typed inside the range
   re-enters with the new members; `no interface range` must stop saying `is not modelled` and instead say the
   truth - a range is session state, so there is nothing in the configuration to remove. Rewrite
   `test/interface-range-refusal.test.js` down to what is still refused (an unknown member, a malformed atom, `?`) and
   keep `docs/CLI.md:612-633` in step with it; that section currently states the console "has no range mode".
4. **S - comma lists and mixed types.** Same parser, no new mode: `Fa0/1 , Fa0/3` and `Fa0/1 - 2 , Fa0/5` apply to
   the union in port order, with duplicates collapsed silently (`Fa0/1 , Fa0/1` is one member, one receipt).
   Mixed types need each atom to repeat its type; a list that does not is refused in the parser's words.
5. **S/M - the macro form. Needs Jay's approval.** `define interface-range <name> <range...>` stores the named list
   in `config` (this one *is* saved, and is printed in the running-config), `no define interface-range <name>`
   removes it, and `interface range macro <name>` resolves it through the step-1 parser. A macro naming a member
   the box lacks is refused when it is defined, so the mode never has to re-check.
6. **S - the property.** One suite that pastes a 24-port block (the same block twice), asserts every port is shut,
   `show running-config` prints 24 blocks and no `interface range` line, and pasting that output back reproduces
   it. Extend `test/config-roundtrip.test.js` rather than adding a fourth home for the same property.

## Risks and test strategy

- **The unresolved member.** Refusing the whole line is a choice, not a capture. One function in step 1 makes it
  reversible: if a 2960X/9200 transcript later shows partial application, only `parseRange()` and its tests move.
- **Receipt volume.** `shut` over 24 ports prints 24 lines; the vendor prints none. The console's receipt voice is
  already its own (`Fa0/2 administratively down`), so per-member is the honest reading, but it must be one helper
  (`_rangeApply`) so step 3 or a later decision can batch without touching twenty handlers.
- **The mode switch inside the loop.** `_ifaceMode` treats `interface X` as a mode change (`:2925`); the range
  loop must not re-apply that line to every member after the first. Detect a mode change (mode is no longer
  `MODE_IF_RANGE`) and stop the loop.
- **`spanning-tree` falls through to `_configMode`** (comment at `:277`). Inside a range it must still run once per
  member, or a 24-port `spanning-tree portfast` would touch one port and claim 24 - the loop, not the fallthrough,
  is what makes it per-port.
- **`show` inside the range.** `_ifaceMode` answers a bare `show` from the current port; `do show ...` is the
  operator's way out. Keep the current behaviour per member and do not invent a range-wide table.
- **Tests that must move:** `test/interface-range-refusal.test.js:46`, `:80`, `:109` (the last becomes a different
  sentence), `test/command-answers-the-question.test.js:80` if the `no` form no longer says `not modelled`. Pins
  that must not move: `test/config-roundtrip.test.js`, `test/interface-refusal-mode.test.js` (a refused *name*
  still leaves the cursor where it was), and every per-port receipt.
- **Test strategy:** one new `test/interface-range-mode.test.js` (parse forms, per-member receipts, overflow,
  exits, switch line, macro), the step-6 paste property, and `npm test` + `npm run syntax` before merge.

## Intentionally out of scope

`vlan 10-12` / `no vlan 2-1024` (`research/vlan-list-argument.md` - a sibling capability with no mode), batching a
range's receipts into one line, `default interface range`, per-member rollback when a later member refuses a line
(the vendor's "each command is executed as you enter it" makes this a semantic question, not a receipt question),
and any new `show` view: `show interfaces`, `show ip interface brief` and the running-config already report each
port separately and correctly.
