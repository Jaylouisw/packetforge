# Plan: `show running-config` echoes the typed port operand, so the file and the table name one rule two ways

Status: forward plan. Measured on `6651ec74`, 2026-12-09. Closes **#2197**. One engine line, one
assertion. Nothing here changes an allocation rule, a test suite's subject, or a workflow.

## What exists today

`show access-lists` prints the operand by the platform's name for it. `show running-config` prints the
text that was typed. Measured on `6651ec74` with a `generic-router`, one rule per box, config line and
table row side by side:

| typed | `show running-config` | `show access-lists` |
|---|---|---|
| `access-list 100 permit tcp any any eq 80` | `... eq 80` | `10 permit tcp any any eq www` |
| `access-list 100 permit tcp any any eq http` | `... eq http` | `10 permit tcp any any eq www` |
| `access-list 130 permit udp any any eq dns` | `... eq dns` | `10 permit udp any any eq domain` |
| `access-list 140 permit tcp any any eq 514` | `... eq 514` | `10 permit tcp any any eq 514` |
| `access-list 120 10 permit tcp any any eq 80` | `... 120 10 permit ... eq 80` | `10 permit tcp any any eq www` |

The two views are two code paths over the same entry:

- `engine/acl.js:187-201` - `spellPorts(line)` rewrites the operand after `eq`/`gt`/`lt` and nothing
  else, so address form, padding and the `log` flag survive. Exported at `engine/acl.js:641`.
- `engine/cli.js:9516` - the table calls it, on top of `aclLib.displayBody()` (`acl.js:468`).
- `engine/cli.js:10586` - the config printer does not: `out.push('access-list ' + id + ' ' +
  (e.line || e.action))`, inside the `running-config` branch of `_show()` (`cli.js:10441`). `e.line` is
  the trimmed typed text, stored by `parseEntry` at `engine/acl.js:277` and `:322`.

The gap is recorded, not guessed. `research/show-access-lists-port-names.md:116` calls the
running-config half **unresolved** and says "the day the evidence arrives the change is one line and one
assertion"; `test/show-access-lists-port-names.test.js:20,168-175` pins today's echo
(`access-list 110 permit tcp any host 10.0.2.80 eq 80`) as the behaviour to keep until then;
`CHANGELOG.md:34-37` states the same open half.

The evidence has arrived, in #2197:

- Cisco Networking Academy lab 4.4.2.11 (IOS 15.4, 1941): typed `eq 80`, and the lab's own corrected
  `show run` appendix reads `access-list 121 permit tcp any host 192.168.4.1 eq www`, with `eq 443` and
  `eq 22` left numeric in the same file.
- Cisco Community td-p/339126 (1760, IOS 12.2): typed `deny tcp any 128.121.0.0 255.255.0.0 eq 80`,
  reads back `10 deny tcp any 0.0.0.0 255.255.0.0 eq www`.

A box regenerates that file from its parse tree, which is why both captures show a rewrite. This console
already has the parse tree; it prints the input instead.

## What is missing, ranked

| rank | gap | evidence needed | size |
|---|---|---|---|
| 1 | the config's port operand is typed text, not the platform's name | none - two captures in #2197 | **S** |
| 2 | the standard-entry address form is typed too: `access-list 10 deny host 10.1.1.1`, where the table prints `deny   10.1.1.1` (pinned at `test/show-access-lists-action-column.test.js:143-151`) | one `show run` capture of a standard list; td-p/339126 covers an extended line only | **S** after evidence |
| 3 | a typed sequence number is echoed into the line: `access-list 120 10 permit ...` (`cli.js:10586`) | whether a box prints the seq in a numbered list's config line at all | **S** after evidence |
| 4 | the source address is not network-normalised, though td-p/339126 shows `128.121.0.0` -> `0.0.0.0`, the signature of a rebuilt line | a second capture - one article is not a rule | **M**, and needs Jay's approval: it changes what a pasted config means |

Rank 1 is the whole plan; 2-4 are why it stays one line wide.

## Ordered steps

1. **S - the config printer spells the operand.** At `engine/cli.js:10586`, send the entry through the
   helper the table already uses: `out.push('access-list ' + id + ' ' + aclLib.spellPorts(e.line ||
   e.action))`. No `displayBody()`: the table's rendering (`deny   10.1.1.1`, `10.0.0.0, wildcard bits
   0.0.0.255`) is a display form no box prints in its file, and rank 2 stays open until a capture says
   otherwise. `spellPorts` leaves a standard entry byte-identical (no `eq` operand), so this touches
   extended lines only. One line; `aclLib` is already in scope in that branch.
2. **S - flip the pin and widen it.** `test/show-access-lists-port-names.test.js`: replace the `still
   echoes` assertion at `:168-175` with the rewritten line, and add the cases the table already owns -
   `eq http` -> `eq www`, `eq dns` -> `eq domain`, `eq 22`/`443`/`514` unchanged, a standard list
   untouched. Better than spelling each row twice: for one list with five rules, parse both views and
   compare the operands pairwise, so the two printers cannot drift again without failing a test.
3. **S - the record stops calling it open.** `research/show-access-lists-port-names.md:116-124`: move the
   running-config half from *Unresolved* to *Known*, name both captures and their releases, keep the "one
   line and one assertion" sentence as what was done. `docs/CLI.md:35` and the `show running-config`
   section each gain one sentence: the port operand is printed by the platform's name in both views.
   `CHANGELOG.md`: one bullet under the ACL heading.
4. **needs a capture - rank 2.** If a `show run` capture of a standard list drops `host`, print
   `e.action + ' ' + address(wildcard)` for standard entries and flip
   `test/show-access-lists-action-column.test.js:143-151`. Not on inference: a `host` keyword in a config
   file is one keystroke from a lab that was copied wrong.
5. **needs a capture - rank 3.** Whether `access-list 120 10 permit ...` is what a box prints for a
   sequenced numbered list. If not, drop `e.sequence` from the config line (the table's `slot.seq` is
   already a separate field).

## Risks

- **Counter keys.** Matches are keyed by the typed text (`tally.entries[key]`, `cli.js:9508`).
  `spellPorts` is display-only and returns a new string, so nothing moves - assert it rather than assume:
  step 2 keeps the existing three-match flow check green.
- **Paste-back.** `test/config-roundtrip.test.js:80,185-193` requires a printed config to replay and to be
  byte-identical afterwards. Replaying `eq www` stores `permit tcp any any eq www` as `e.line`, so the
  next print is the same line and the file is stable after one round - but that round now differs from
  the typed text, which is the point. Confirm the catalogue-wide loop at `:185` still matches.
- **Names this console accepts and the platform does not** (`http`, `dns`, `ssh`, `rdp`). The config will
  print `www`/`domain` where `http`/`dns` was typed. That is the capture's behaviour and it replays,
  because `parsePort` (`acl.js:163`) accepts both spellings.
- **514.** `cmd` and `syslog` both name it and no capture picks one, so it keeps its number in both
  views (`PORT_DISPLAY_NAMES`). Step 2 pins that deliberately.

## Test strategy

`npm test`, then the three suites this touches: `show-access-lists-port-names`,
`show-access-lists-action-column`, `config-roundtrip`. `acl-data` and `access-group-direction-slot` read
the config text and would notice a stray space. Manual: type one rule with `eq 80` and one with
`eq http`, print both views, paste the config into a fresh box and print again - the second file must
equal the first.

## Issues this would close

#2197 - `show running-config` saves the port as `eq 80` while the table prints `eq www`. Step 1 is the
fix; step 3 is the evidence trail the issue points at.

## Deliberately left out

Ranks 2-4: each needs a capture this repository does not have, and 4 changes what a pasted config means,
so it needs Jay's approval. Named-list config form (`ip access-list extended NAME`) is not modelled at
all - a different plan. The two port operators this console lacks, `neq` and `range`, are a third plan and a
bigger one (grammar, match arm, printer): `research/acl-range-and-neq.md` settles how a box prints them and
leaves the operator itself for a scope decision. The wiki build, `show access-lists` column widths and the
implicit-deny counter (`research/acl-implicit-deny-counter.md`) are untouched.
