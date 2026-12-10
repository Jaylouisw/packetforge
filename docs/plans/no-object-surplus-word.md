# Plan: `no <object> <surplus word>` reads nothing after the object and erases it anyway

Status: forward plan, no code. Measured on `19922045`, 2026-12-10, on a `C2960X-24TS-L` and an `ISR 4331`
driven through `CliSession`. Closes **#2262**. Distinct from `docs/plans/no-form-receipts.md` (what a `no`
line that moved nothing *says*), `docs/plans/undo-granularity.md` (what a `no` *does* to the container that
holds a setting) and `docs/plans/word-after-a-value.md` (the word after a value on the **set** side): this is
the word after the operand on the **erase** side, where what is lost is the object itself.

Measured today, six lines, six receipts shaped exactly like the right ones, and nothing on screen about the
word:

```
sw1(config)#no vlan 30 flurbish             -> VLAN 30 removed
sw1(config)#no hostname flurbish            -> Hostname cleared (device is now Catalyst 2960X-24TS-L-d1)
sw1(config)#no access-list 101 flurbish     -> Access list 101 removed   (the list bound to Fa0/0 went too)
r1(config)#no ip dhcp pool LAN flurbish     -> DHCP pool LAN removed
r1(config)#no dns zone example.com flurbish -> DNS zone example.com removed
r1(config)#no scion flurbish                -> SCION membership removed
```

## What exists today

| fact | evidence |
|---|---|
| a pre-branch gate per mode is already the house pattern, for the `?` key | `_noHelpKeyRefusal()` `engine/cli.js:1881`, called before any branch at `:2047` (config), `:3444` (interface), `:6695` (DHCP pool) |
| the `no` grammar is a table, longest match wins, 41 rows, and a row knows its **syntax** but not its **length** | `NO_FORMS` `engine/cli.js:1368-1421`; `noFormFor()` `:1425`; rows carry `syntax`, `effect`, `undo` only |
| one surplus-word sentence, one function, eight call sites | `unexpectedWord()` `:99`, which prints `% Unexpected word "w": <form> has no slot for it; nothing was changed` |
| the nearest erase door already refuses it | `no router bgp <as> flurbish` answers through `:2742` with that function; measured |
| the other sentence in use names what still holds, and is written per branch | `no spanning-tree priority` `:2379`, `ip dhcp pool` `:2627`, `no channel-group` `:5964`, `ipv6 route` (`docs/CLI.md:1041`) |
| the rule is stated, and promised to be measured | `docs/CLI.md:5492` ("A word the console does not know is never swallowed"), `:5554` (the sweep "runs the whole sweep as a guard") |
| the sweep's table has 28 rows and **not one erase door** | `test/no-command-swallows-a-word.test.js` `TAIL` `:191-249`; it covers `speed`, `duplex`, `switchport mode`, `channel-group`, the pool body lines, `spanning-tree priority` |
| the sweep rereads its own size out of the page and fails on a mismatch | `test/no-command-swallows-a-word.test.js:280-294` |
| one suite per door is the pattern already used | `test/no-shutdown-surplus-word.test.js`, `test/no-description-surplus-word.test.js`, `test/ipv6-route-surplus-word.test.js` |
| `no vlan <id> name <text>` is accepted today and pinned | `docs/CLI.md:5859`, `test/no-form-help-key.test.js:215-225` (`no vlan 42 name lab?1` answers `VLAN 42 removed`) |
| a missing operand answers with the value it used as a name | `no access-list` answers `Access list undefined removed`; `engine/cli.js:2598-2610` reads `tokens[2]` and checks nothing |
| and one door answers with a trailing space | `no interface` answers `% Interface not found: `, `:2541` |
| two more object doors have the same hole | `no ip nat pool P1 flurbish` answers `NAT pool "P1" removed` (`:2330-2336`); `no ip route ... flurbish` answers `Route removed` (`:3061-3074`) |

## What is missing, ranked

1. **The surplus word on the six erase doors.** A box parses the whole line before running any of it, so the
   word must be read *before* the lookup: `no vlan 77 flurbish` is a syntax error about `flurbish`, not a
   report that VLAN 77 is missing.
2. **The missing operand.** `no access-list` with no number deletes `acls[undefined]` and says so.
3. **The length of a form is not in the table.** Nothing can enforce (1) while `NO_FORMS` says what a line
   *looks like* and not how many tokens it *takes*.
4. **The sweep does not cover the erase side**, so the next such door lands silently.
5. **The page never prints the rule for erase doors**, only for the values beside them.

## Steps

**1. `takes` on five rows, one gate, one suite - S.** Add `takes: <max tokens>` to the `hostname`, `vlan`,
`access-list`, `ip dhcp pool` and `dns zone` rows, and a `_noSurplusLine(tokens, mode)` beside
`_noHelpKeyRefusal()` (`:1881-1898`), called on the line after it at `:2012`. It fires only on a row that carries
`takes`, so the other 36 rows are untouched, and it refuses through `unexpectedWord(word, form.syntax)` - the
function the neighbouring erase door already uses - so the console keeps one sentence for one fault rather
than a seventh (`docs/CLI.md:5057`). Two exceptions go in the rows, not in the gate: `no vlan <id> [name
<text>]`, whose tail is free text and is pinned by `no-form-help-key.test.js:215-225`, and any head the table
does not know. Tests: new `test/no-surplus-word-erase.test.js`, one case per door, each asserting the word is
quoted, the success receipt is absent and the object survives; plus a case that the right line still acts,
and one that `no vlan 42 name lab` still removes. **Decision for Jay:** if the `takes ... and nothing after
it` shape is preferred over `unexpectedWord`, extend that one function with an optional state clause instead
of writing six sentences.

**2. `no scion` - S.** The same gate with `takes: 2`. The console publishes the erase form as taking nothing
(`engine/cli.js:11292`, `scion <isd-as> | no scion`), so this step is the console agreeing with its own index.

**3. The missing operand - S.** `no access-list` returns `% Incomplete command: no access-list <number>`
before the delete, and `no interface` with no name returns `% Incomplete command: no interface <name>`
instead of `% Interface not found: `. Two lines, two cases in the same suite, both measured above.

**4. The last two object doors - M.** `no ip nat pool <name>` is a fixed tail (`takes: 4`). `no ip route
<prefix> <mask> <next-hop|iface> [distance]` needs a rule rather than a count: `:3061-3067` already reads a
trailing bare number as administrative distance and an address as the gateway, so the surplus is exactly the
word that is neither - refuse it and leave the two modelled slots alone. Land both as one PR: it is the same
`extra` check on the same kind of branch.

**5. The sweep and the page - S.** Three rows in `TAIL` (`no vlan`, `no access-list`, `no dns zone`), a
section in `docs/CLI.md` beside `:5793` carrying the six measured lines and their refusals, and the counts at
`:5554` updated in the same commit - the suite reads that sentence back and goes red otherwise.

## Risks and test strategy

- **Blast radius is the whole risk.** The gate runs on every config-mode `no` line, so one wrong `takes`
  refuses working commands. Mitigate with a table-driven case that every `NO_FORMS` row carrying `takes`
  still accepts its own minimal line, and by adding the field to six rows only until step 4 has its tests.
- **Order matters twice:** the `?` gate stays first (114 checks in `no-form-help-key.test.js`), and the
  surplus gate runs before any lookup, or `no vlan 77 flurbish` reports a missing VLAN instead of a syntax
  error.
- **`no interface` cannot be gated by count** - its name is the whole rest of the line, spaces included
  (`docs/CLI.md`: Ubiquiti's `Port 1`, and the comment at `:2578-2582`) - so that door stays out of the table.
- **Replay:** no printer emits a surplus word, so `test/config-roundtrip.test.js` should not move; run it
  anyway, it is the cheapest detector of a gate that widened too far.
- **Test strategy:** the new suite is 13 cases with 7 red before the fix (six doors plus `undefined`); the
  full run adds `npm run syntax` and `npm test`'s audits, and no step touches `tsconfig` or the workflows.

## What this leaves out

`no vlan 2-1024` and `no vlan 10,20` (the list form, `_vlanListRefusal()`, `docs/plans/vlan-list-argument.md`),
`no interface range` (its own refusal, `:2535-2537`), any change to what a `no` line *does*, and any
forwarding, engine or workflow edit. No open issue other than **#2262** is about this: #2217 is the set-side
VLAN name space, #2202 the ACL operands, #2119 branch hygiene, and #2249 was fixed in #2255.
