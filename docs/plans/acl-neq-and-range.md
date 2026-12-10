# Plan: the two operators this console names and does not match

Status: forward plan, no code. Re-measured on `02ecae8b`, 2026-12-10: every refusal, `cloneEntry`'s dropped
`high` and the implicit deny below are unchanged from `e45be5b1`, and every line reference was re-checked at
this tree. Closes **#2202**, whose title is this
plan and whose body is something else entirely (see the last section). The refusal half is already shipped -
#2206 named every operand shape, #2198 made the saved file spell the port the table spells - so what is left
is the grammar itself, which `research/acl-range-and-neq.md:134-138` lines out and `:12` leaves "for a scope
decision". Steps 1-2 are that decision: **needs Jay's approval**.

Measured today on an ISR 4331:

```
r1(config)# access-list 100 permit tcp any any range 80 443
% `range 80 443` is not modelled: a box takes `range <low> <high>`, two ports, each printed by name on its
own; this console matches one destination port with eq, gt or lt, and nothing was added
r1(config)# access-list 100 permit tcp any any neq 443
% `neq 443` is not modelled: a box takes `neq <port>`, and up to ten ports after it in a named extended
list; this console matches one destination port with eq, gt or lt, and nothing was added
r1# show access-lists
Extended IP access list 100
    10 permit tcp any any eq www
```

## What exists today

| fact | evidence |
|---|---|
| three operators are modelled, as one destination port each | `PORT_OPS = ['eq', 'gt', 'lt']` `engine/acl.js:16`; the arms are `engine/acl.js:202-213` |
| the other two are named, with what a box does and what this console does | `UNMODELLED_PORT_OPS` `engine/acl.js:240`, the refusal at `:243`, the two call sites `:333` and `:364-370`; the operand is echoed as typed, `:247-251` |
| the match function has no arm for them, and returns `false` - not an error | `engine/acl.js:213`; measured on a hand-built entry, `evaluate()` answers `{"action":"deny","implicit":true}`, so a permitted frame would be dropped as "matched nothing" |
| a box prints both ends of a range through the name table, one at a time | `research/acl-range-and-neq.md:32-48` (`range domain 123`, `range www domain`, `range 137 445`); no new name is needed - 53 and 80 are in `PORT_DISPLAY_NAMES` `engine/acl.js:46-58`, 123 and 443 keep their numbers |
| the printer rewrites only `eq`, `gt`, `lt` | `spellPorts()` `engine/acl.js:187-199`, regex at `:191`; measured, `spellPorts('permit tcp any any range 80 443')` returns the line unchanged while `eq 80` becomes `eq www` |
| both printers go through it | table `engine/cli.js:9600`, running-config `engine/cli.js:10683` |
| counters are keyed by the typed line, not the printed one | `engine/simulator.js:3457-3459` (`entry.line`); the table strips the sequence from that same key, `engine/cli.js:9585` |
| the library's own contract knows one operand | `cloneEntry()` copies `{ op, value }` only `engine/acl.js:401`; `validateAcl()` refuses any operator outside `PORT_OPS` `:675-681` |
| the console's docs state the gap as a scope decision | `docs/CLI.md:5928-5941`; `CHANGELOG.md:13-20` |
| five shapes are pinned as refusals, so the change flips tests rather than deleting them | `test/acl-port-operand-refusal.test.js:54-70`, `:77-101`, `:104-112` |

## What is missing, ranked

1. **`neq` - the cheap one.** One operand, one missing comparison, and it proves the whole path (parse,
   validate, match, print, counter) on a shape with no second value to store.
2. **`range` - the one that touches the data model.** Two operands, so `cloneEntry`, `validateAcl` and
   `portMatches` each need a second value in the same PR, or the library contradicts itself.
3. **The printer for the two ends.** `spellPorts` is the one place both views get their spelling from; until it
   knows `range`, a modelled range would print numbers where a box prints names.
4. **The sentence in `docs/CLI.md` and the research doc's verdict.** Both currently end at "scope decision".

## Steps

**1. `neq` - S - needs Jay's approval.** Add `neq` to `PORT_OPS` (`acl.js:16`) and one arm at `:213`
(`port !== value`). The tail loop at `:347` then parses it as one operand; `UNMODELLED_PORT_OPS` (`:240`)
keeps only `range`, so the source-side check at `:333` still names it. Land the arm and the word in one
commit: grammar without a match arm is the silent implicit deny measured above. Tests: parse by name and by
number, a hit on 80 for `neq 443`, a miss on 443, the table prints `neq 443` (443 has no platform name), the
file prints the same, one frame through the list increments `(1 match)` under the line as typed.

**2. `range` - M - needs Jay's approval on two readings.** Grammar: two operands stored as
`{ op: 'range', value: <low>, high: <high> }`, the second refused by name when missing, non-numeric or over
65535 (the `E_PORT` code `:350` already uses). Three sites in the same PR: `portMatches()` `:202-213` gains
`value <= port <= high`; `cloneEntry()` `:401` copies `high`; `validateAcl()` `:675-681` accepts `range` and
checks both ends. The two readings with no capture behind them:

- **a descending range** (`range 443 80`) - `research/acl-range-and-neq.md:161` records it as unknown. The
  proposal is order-insensitive matching over the two typed ends, because the entry keeps the typed line and
  nothing in the capture set shows a box rejecting one; refusing it instead is equally defensible, and it is
  Jay's call.
- **the saved file's spelling** - `:158` records that no `show run` with a range has been read. The proposal is
  that the file prints what the table prints, as #2198 made it do for `eq`; one capture would settle it.

**3. The printer - S.** `spellPorts()` `acl.js:191` gains `neq` in the alternation and a `range` rule that
rewrites *both* following words, each independently through `displayPortName()`. It stays a replacement over
the text (`acl.js:180-186` says why) - the temptation is to tokenise, and the counters are keyed by the
unspelled line (`simulator.js:3457`), so a printer that parsed would be a parser that rewrites its own key.
Assertions straight from the captures: `range 80 443` becomes `range www 443`, `range domain 123` unchanged,
`neq 443` unchanged, and a line with `range` plus `log` keeps the flag.

**4. Docs, tests, changelog - S.** `docs/CLI.md:5928-5941`: the operator sentence becomes five words with the
range's two ends; `CHANGELOG.md:13-20` gains the Feature bullet under `Unreleased`. Rewrite, do not delete,
`test/acl-port-operand-refusal.test.js` - the `range`/`neq` rows at `:57-58` and `:80-83` move to a positive
test, while the source-side (`any eq 80 any`) and port-list (`eq 80 443`) rows stay refused, and `:77-101`
keeps asserting that a refused shape files nothing. New `test/acl-range-and-neq.test.js` for steps 1-3.

## Risks

- **Silent implicit deny.** `portMatches()` returns `false` for an operator it does not know (`:213`), so a
  `range` entry that parses but does not match drops permitted traffic with no counter and no refusal. Every
  test in steps 1-2 must assert a *forwarded frame*, not just an accepted line. The load door no longer opens on
  one: since #2219 a document entry with such an operator is dropped and reported as
  `E_ACL_ENTRY_NOT_RESTORED` (`engine/acl.js` `aclEntryProblem()`, `test/acl-entry-not-restored.test.js`), so the
  silent path is down to a list a caller builds in memory rather than one typed or loaded.
- **One second operand, three homes.** `cloneEntry` (`:401`) drops unknown fields silently - measured,
  `normalizeAcl()` on a `{op:'range', value:80, high:443}` entry returns `{op:'range', value:80}`. A topology
  saved after step 1 and loaded after step 2 must still validate; the `cloneEntry` / `validateAcl` /
  `portMatches` trio is the invariant to test together.
- **`neq` printing is an inference.** No capture in `research/` prints a `neq` line (`:155`); the rule predicts
  `neq www` beside `eq www`. It is the sibling-operator inference, and the changelog should say so rather than
  cite a capture it does not have.
- **The refusal sentence names the operators that work.** `portOperandRefusal()` `engine/acl.js:243-244` says "this
  console matches one destination port with eq, gt or lt", and `test/acl-port-operand-refusal.test.js:142-144`
  pins that sentence word for word. Each step that adds an operator must edit the sentence too, or the console
  tells a reader that `neq` is not modelled while `neq` filters.

## Test strategy

Per operator: a name, a number, a hit, a miss, and both boundaries (`range 80 443` matches 80 and 443, not 79
or 444; `neq 443` passes 442 and 444, blocks 443). Then the four views in one test: table spelling, the same
spelling in `show running-config`, a config pasted into a fresh device printing identically, and one frame
counted under the line as typed. `npm test`, then the suites this touches: `acl`, `acl-data`,
`show-access-lists-port-names`, `config-roundtrip`, `acl-port-operand-refusal`; `npm run check:citations` for
the two `research/` references.

## Left out

The **source-side operand** (`any eq 80 any`) and the **port list** (`eq 23 45 34 43`) stay refused: the list
is gated to named extended lists (`research/acl-range-and-neq.md:50-80`), a door this console does not have, and
a source-port match is a second field on the entry, not a second value on this one. `gt`/`lt` with more than
one value, ICMP type operators, and the named-list config form (`ip access-list extended NAME`) are untouched.
**#2204** does not need this plan: #2206 already named all four of its shapes, and it can be closed on its own
evidence. **#2209** (`show access-lists 101`, `show vlan id 20`) is `docs/plans/table-selectors.md`, a different
file.

## The issue this would close

**#2202** - title: `range` and `neq` are refused though a box takes both and prints a range's two operands by
name. Until 2026-12-10 its body described `POST /api/design/length` and
`engine.length.cableToBuyForRoute()`: no such route or function exists on `main` (`rg` over `engine/`,
`server/` and `test/` finds neither, and `server/index.js` has no `design` path), so the body belonged to
another repository. **The body was replaced on 2026-12-10** with the ACL text above - the refusals measured at
this tree, the captures, the three sites in the data model, and the two readings that need a decision - so the
issue now says what it is about. What remains before it can be closed is the one thing no run can supply on
its own: **approval of steps 1-2**, the grammar itself.
