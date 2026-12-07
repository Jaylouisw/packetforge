# Plan: four number doors still read a typo as a number

Status: forward plan, no code. Measured on `ab2d83f8`, 2026-12-07, a `generic-switch` and a
`generic-router` driven through `CliSession` after `enable` / `configure terminal`. Closes **no** open
issue — the tracker held zero on 2026-12-07. Boundaries: `#1409` swept the VLAN doors, `#1207` the
`ip access-group` binding, `#1868` the VRRP vrid and priority, `#1874` the BGP AS. Each fixed one sweep
and stopped; this plan owns the four doors those sweeps did not reach. It changes only the CLI read —
no engine, validator or web change.

## What exists today

| fact | evidence |
|---|---|
| one rule for a typed number | `wholeNumberIn()` `engine/cli.js:89` — trims, `/^[0-9]+$/`, integer, range; the rule is stated at `:84`, "a number in a line is digits and nothing else" |
| the rule is used in six places, all VRRP/BGP | `:2317`, `:3065`, `:4099`, `:4132`, `:5431`, `:5483` |
| the VLAN id has a second, equivalent test | `_vlanIdRefusal()` `:1548`, regex at `:1555`, called by `vlan`, `no vlan`, and the three `switchport … vlan` setters |
| the ACL *binding* has a third | `aclNumber` closure in `_accessGroup()` `:5320`, pinned by `test/access-group-direction-slot.test.js:168-173` |
| the ACL *definition* has none | `_accessList()` `:5289`, `parseInt(tokens[0], 10)` at `:5292` |
| the subinterface number is safe by construction | `/^(.+)\.(\d+)$/` at `:2172` cannot capture a non-digit |
| the route distance is guarded | `/^\d+$/` at `:2528` and `:2641` |
| 22 `parseInt` calls remain in `cli.js` | four read a typed word with no digit test (`:3584`, `:3690`, `:4719`, `:5292`); the rest sit behind `_vlanIdRefusal`, a digit regex, or a sort comparator |

Measured, this branch — `Fa0/2` in access VLAN 30 with voice VLAN 40, and a fresh `Gi0/0.10`:

```
s1(config)#no switchport access vlan 31
% Fa0/2 access VLAN is 30, not 31
s1(config)#no switchport access vlan 30abc
Access VLAN 30 removed from Fa0/2 (back to 1)
s1(config)#no switchport voice vlan 999
Voice VLAN 40 removed from Fa0/2
s1(config)#access-list 101abc permit ip any any
Extended access list 101: permit entry added
r1(config-subif)#encapsulation dot1q 10abc
Subinterface Gi0/0.10 encapsulation dot1q 10
r1(config-subif)#encapsulation dot1q
% VLAN out of range:
r1(config-subif)#ipv6 address 2001:db8::1/64abc
IPv6 address 2001:db8::1/64 on Gi0/0.10
```

## What is missing, ranked

1. **The `no switchport … vlan` no-form: three spellings, three behaviours.** The access branch reads
   the id with `parseInt` (`:4719`) and then compares it, so `30abc` truncates to 30, matches, and
   *removes the setting*; the native and voice branches (`:4730`, `:4744`) never compare the number at
   all, so `999` clears voice VLAN 40 and says nothing about the mismatch. Two defects in one door: the
   truncation is unambiguously wrong, while the missing comparison is the project's own rule — the access
   form refuses a wrong-but-clean number (`% Fa0/2 access VLAN is 30, not 31`, pinned at
   `test/switchport-negation.test.js:146`) and the other two do not. Whatever the rule, a *word* must be
   named, never dropped.
2. **The ACL definition** (`:5292`). `access-list 101abc permit ip any any` adds the entry to 101, while
   the binding that would apply list 101 refuses the same token (`aclNumber`, `:5320`). One of the two
   doors is right, and a test pins it.
3. **`encapsulation dot1q <vid>`** (`:3584`). Applies 10 from `10abc` and 4094 from `4094x`; `0x10` is
   refused only because `parseInt` answers `NaN` and the range test rejects `NaN`. A missing value is
   answered `% VLAN out of range: ` — a range sentence quoting an empty string for a value that is
   absent, not out of range.
4. **The IPv6 prefix length** (`:3690`). `parseInt(parts[1])` turns `/64abc` into `/64` and prints a
   success receipt for a prefix nobody typed; `/999` is refused only because the truncated number
   happens to be out of range.
5. **`ip ospf priority` prints the wrong sentence** (`:4393-4399`). The word is refused, so nothing is
   applied, but `% Priority must be 0..255` never quotes `5abc` — the vocabulary every other door uses
   is `% Invalid … "WORD"`. Ranked last on purpose: correct behaviour, weak sentence.

## Ordered steps

1. **S — the no-form, all three fields.** Read the id with `_vlanIdRefusal`'s rule in `:4719`, and add
   the comparison the native and voice branches are missing: `no switchport voice vlan 999` refuses
   with the stored value, the typed word, and the setting left alone — matching the access form's rule
   unless Jay prefers the vendor's lenient reset, in which case a non-numeric word is still refused.
   Extend `test/switchport-negation.test.js` (`:146` already pins the access mismatch) with `30abc`, `30.5`,
   `+30`, `1e2` across access, native and voice, asserting the stored value after each line.
2. **S — the ACL definition.** Route `:5292` through `wholeNumberIn`/`aclNumber`; the refusal is
   `% Invalid access list number: 101abc`, the sentence the binding already prints. `test/acl.test.js`
   asserts no entry appears under 101.
3. **S — `encapsulation dot1q`.** Digits-only, a quoted refusal for the word, `% Incomplete command`
   for the absent value, and `0x10` refused by the rule rather than by a `NaN` comparison.
   `test/encapsulation-dot1q-native.test.js` gains the three forms and asserts `encapVid` unchanged.
4. **S — the IPv6 prefix length.** Guard and quote the word; `test/ipv6.test.js` gains `/64abc`.
5. **M — the sweep.** A table-driven test in the spirit of `test/vlan-id-argument.test.js`: one row per
   numeric slot, one typo form per row, run through `runCommands`, so a new `parseInt` door fails a
   named assertion instead of shipping. No production code here — it is the net under steps 1-4 and
   under the next door. Any row that fails after step 4 gets its own PR, not a widened step 5.

Do **not** unify `_vlanIdRefusal`, `aclNumber` and `wholeNumberIn` into one sentence-builder in this
plan. Three sentences are pinned by tests, the merge buys nothing behavioural, and it would hide the
four real doors behind a refactor.

## Risks and test strategy

- **Step 1 is the only one that changes state the operator cannot see.** It lands first and alone; every
  other step can only add a refusal.
- **Sentence churn is the trap.** Step 3 adds a refusal for a *word*; it must not touch the refusal for
  a *number* out of range, which is pinned byte for byte as `% VLAN out of range: 5000` at
  `test/subinterface-number.test.js:92-93` and tested loosely at `test/l3.test.js:153`. If either moves,
  step 3 rewrote a sentence it was only supposed to route around.
- **Missing is not out of range.** `dot1q` alone must say "Incomplete"; `dot1q 0` must say the range.
  One guard must not collapse the two, which is the current bug in the opposite direction.
- **`parseInt` on an already-validated value is harmless** (`:1838`, `:1995`, `:4774` sit behind
  `_vlanIdRefusal`). Leave them; the sweep guards them, churn does not.
- **`+30`, `-30`, `1e2`, `0x10`** are all "not a whole number" by the rule. Keep them refused with the
  word quoted so the sweep table keeps one shape.
- **Test strategy:** the four suites above, `npm test` and `npm run syntax`, then replay the transcript
  at the top of this file: every line must move from applied/removed to a refusal, and
  `show running-config` must be byte-identical before and after each refused line.

## Intentionally out of scope

- `no encapsulation dot1q` does not exist at all (`% Unrecognized interface command`) — a missing verb,
  a feature, **needs Jay's approval**, not a typo fix.
- `interface Gi0/0.10`'s number (`:2172`), the route distance (`:2528`, `:2641`), the RA lifetimes
  (`:3791`, `:3885`) — already guarded; step 5 covers them as rows, not rewrites.
- The `ip ospf priority` sentence (`:4393`) — ranked, not scheduled.
- Anything under `engine/` or `web/`: `validatePortConfig` and `aclKind` already validate what is
  stored; only the read is wrong.
