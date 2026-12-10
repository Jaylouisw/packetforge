# Plan: `no <object> <surplus word>` - what shipped, and the two doors the gate never reached

Status: steps 1, 2 and 4 are code (`_readRouteTail()`, the pool refusal before the lookup, the erase-side
distance range); steps 3 (two rows in the sweep) and 5 (the two page rows) are still open. Covers **#2285**
(the successor of #2262, fixed in #2273, and of #2276's missing-operand half, #2279). Measured on `a797d3a6`, 2026-12-10, on an `ISR 4331` via `CliSession`.
Distinct from `docs/plans/no-form-receipts.md` (what a `no` line that moved nothing *says*),
`docs/plans/undo-granularity.md` (what a `no` does to the container) and `docs/plans/word-after-a-value.md`
(the word after a value on the **set** side). This is the word after the operand on the **erase** side.

## What shipped

`_noSurplusLine(form, what, extra, tail)` (`engine/cli.js:11406`) is called from four branches - `no vlan`
`:2469`, `no access-list` `:2635`, `no ip dhcp pool` `:2723`, `no dns zone` `:2738` - and `no hostname`
`:2443` / `no scion` `:2762` / `no ospf` `:2959` use the "takes no argument" shape. `test/no-surplus-word-erase.test.js`
(222 lines, 14 cases) pins the refusal, the object surviving it, and the right line still acting; `no access-list`
with no operand is `% Incomplete command` rather than `Access list undefined removed`.

Two doors were missed, and this plan was written against them:

```
r1(config)#ip route 10.0.0.0 255.0.0.0 192.168.1.1
r1(config)#no ip route 10.0.0.0 255.0.0.0 192.168.1.1 flurbish   -> Route removed      (routes: 1 -> 0)
r1(config)#ip route 10.9.0.0 255.255.0.0 Fa0/0 10.0.0.254 200
r1(config)#no ip route 10.9.0.0 255.255.0.0 Fa0/0 10.0.0.254 200 flurbish
                                                                  -> Route removed      (fully specified order)
r1(config)#ip nat pool P1 10.0.0.1 10.0.0.10 netmask 255.255.255.0
r1(config)#no ip nat pool P1 flurbish                             -> NAT pool "P1" removed  (pools: 0)
```

Both are closed now, and none of those six lines prints a receipt any more. `ip route` and `no ip route` read
their tail with one function, `_readRouteTail()`, so the erase door refuses a word the grammar has no slot
for in the positive form's own sentences - `no interface called "flurbish"`, `a route takes one next hop, and
10.1.1.9 is already it`, `administrative distance 9999 must be 1-255 (the default is 1)` - and the erase side
keeps the set side's range check. `no ip nat pool` reads `tokens.slice(5)` before the lookup and answers
through `_noSurplusLine()`, so a pool that does not exist is answered about the line rather than with `% No
NAT pool called`. `test/no-route-and-pool-surplus-word.test.js` holds thirteen cases (40 checks, eight red
before the change).

## Why these two

| fact | evidence |
|---|---|
| the gate is **opt-in per branch**, so it cannot see a branch that never calls it | `_noSurplusLine` `:11406`, four call sites; no call from `:3142` or `:2362` |
| the form table knows a row's *syntax* and not its *length*, so nothing can ask "how many tokens does this take" | `NO_FORMS` `:1372-1421` (`syntax`, `effect`, `undo`); `noFormFor()` `:1431` |
| `no ip nat pool` reads the name and looks it up with the rest untouched | `const name = tokens[4]` `:2365`, lookup `:2371`, `delete nat.pools[name]` `:2379` |
| `no ip route` **cannot** use a token count: its tail is port, hop and distance in either order, distance optional | `for (const tok of tokens.slice(6))` `:3165` accepts an IP or `/^\d+$/` and **drops everything else** |
| the positive form already speaks the three sentences a bad tail needs | `:3046-3070`: `no interface called "x"`, `a route takes one next hop`, `administrative distance must be 1-255` |
| and the erase side skips the range check the set side keeps | `no ip route 10.7.0.0 255.255.0.0 192.168.1.9 9999` -> `% Route not found`; the set form refuses `9999` at `:3057` |
| the sweep's table has 25 refuse rows and **no erase door** | `test/no-command-swallows-a-word.test.js` `TAIL` `:204-249`; its size is read back from `docs/CLI.md:5599` |
| `no ip nat pool P9 flurbish` answers a membership question about a line fault | measured: `% No NAT pool called "P9"`, while `no ip dhcp pool P9 flurbish` refuses the line first at `:2723` |

## Ranked gaps

1. **`no ip route` drops the word** - the destructive one: the route is gone and the receipt is the right one's.
2. **`no ip nat pool <name> <word>` erases the pool** - and with a wrong name it reports a missing pool rather
   than the line, so the operator retypes the line instead of the word.
3. **The erase side is absent from the sweep**, so the third such door lands silently.
4. **The distance slot on the erase side is unvalidated** - `9999` is answered as an absent route.
5. **`docs/CLI.md:713` and `:3087-3093` describe both forms without saying a tail is refused.**

## Steps

**1. One route-tail reader, two doors - M.** Extract the slot loop at `:3046-3070` into
`_readRouteTail(tokens, from, prefix)` returning `{iface, gw, distance}` or the sentence, and call it from both
`ip route` and `no ip route`. The erase door then refuses `flurbish` in the positive form's own words (it names
the slot) rather than `_noSurplusLine`'s count sentence - a route's tail is not a count, which is exactly why a
count-based gate could not be applied here. Keep `no ip route <dest> <mask>` (no hop) removing that prefix's
routes: measured, `no ip route 10.0.0.0 255.0.0.0` -> `Route removed`, and `docs/CLI.md:713` spells the optional
slots. Tests: `test/no-surplus-word-erase.test.js` gains two cases (bare and fully specified, asserting the route
survives and `show ip route` still prints it), plus a case that the correct line still removes it.

**2. `no ip nat pool`: refuse before the lookup - S.** Read `tokens.slice(5)` first and answer through
`_noSurplusLine('no ip nat pool', 'the pool name', surplus, 'pool ' + name + ' was not removed')`, ahead of the
`:2371` lookup and the `:2375` in-use check - the order `no ip dhcp pool` already keeps (`:2718-2723`). Then
`no ip nat pool P9 flurbish` is an answer about the line, not `% No NAT pool called "P9"`. Tests: one case with
the pool present and one with it absent, both asserting the pools map is untouched (measured today: the pool with
its name is gone in the first case).

**3. Two rows in the sweep - S.** Add `no ip route ... WORD` and `no ip nat pool P1 WORD` to `TAIL` (setup
creating the route and the pool), `class: 'refuse'`, which makes the table the only place a future erase door is
measured without a new file. Two numbers move with them: the hardcoded `refuseRows.length === 25` assertion, and
nothing on the page - `docs/CLI.md:5599` quotes `CASES` (the sweep's families, `:80`) and the `ok()` tally, which
a `TAIL` row does not touch. This is the row pair that would have caught both doors.

**4. The distance slot on the erase side - S.** Reuse the set form's check so `no ip route ... 9999` refuses with
`administrative distance 9999 must be 1-255 (the default is 1)` instead of `% Route not found`; a second number
past the distance is refused by the same reader. Step 1 gives this for free - keep it as its own PR only if the
reader extraction slips.

**5. The two page rows - S, docs only.** `docs/CLI.md:713` (`no ip route`) and `:3087-3093` (`no ip nat pool`)
state that a word past the last slot is refused, nothing is removed, with the sentence as typed.

## Risks

- **The wildcard removal is documented behaviour.** `no ip route <dest> <mask>` removing that prefix's routes
  must survive step 1; a reader that demands a hop would break `docs/CLI.md:713` and the "delete one route by
  its words" rule the surrounding comments defend.
- **`no ip nat inside source <words>` keeps its words on purpose** - `test/positional-config-tail.test.js:151`
  pins that a rule line after `source` reaches the rule handler, so step 2 sits inside the `rest[0] === 'pool'`
  arm only.
- **Free-text tails must not be caught**: `no vlan <id> name <text>` is pinned by
  `test/no-form-help-key.test.js:216-225`, and step 3 adds rows to a table whose free-text exceptions are
  written down next to the refusals on purpose.
- **Ordering against "not found".** Refusing before the lookup means a nonexistent pool gets the syntax answer,
  as a box does - it parses the whole line before executing any of it.

## Deliberately left out

`no ip route <dest> <mask> flurbish` - a junk **next hop in the fifth slot** answers `% Route not found` and
leaves the route alone: a wrong value reported as a missing object, truthful about the table and a separate
question from a surplus word. `no ip nat inside source` rule *matching* (a rule form, not a tail). The VLAN list
form (`no vlan 2-1024`, own plan) and anything about what a `no` *does*. No engine, test or workflow edit in this
plan's own stream.

Closes **#2285**; nothing else in the open queue is in scope here.
