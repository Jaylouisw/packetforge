# Plan: a citation is a claim, and the checker cannot see the pages that make the most of them

Status: forward plan, no code. Written 2026-11-24 on `1cbf747e`; re-measured 2026-12-09 on `58c7e978`.
**No step of this plan has landed**: `documentationFiles()` (111) still reads `docs/*.md` top level
only, `check:citations` is still a lone `package.json:54` script with no CI step, and neither
`test/check-doc-citations.test.js` nor a baseline file exists. What has changed is the size of the
blind spot — 62 citations when it was written, **833** at the re-measurement, **1,356** now, in 73
plans rather than 45 — and the fact that the TypeScript conversion both deletes the files those
citations name and hides the 32 `.ts` citations the tree now carries instead.

## What exists today

The tool is unchanged: `DRIFT = 40` (44), `REF` (46), `CALL` (47), `resolve()` (65),
`definitionLine()` (73), `judgeLine()` (132), `run()` (159), `documentationFiles()` (111).

`node scripts/check-doc-citations.js` today (`58c7e978`):

```
Citations in docs: 447 — 42 judged against a unique definition, 284 lines left to a reader
No judged citation is more than 40 lines from the code it names.
```

The one suspect this plan was written against was repaired by hand, not by the tool: #2529 chased the
`ip default-gateway` citations five lines down, `engine/device.js:1161` to `:1166`. The docs corpus
now reports no suspect at all, while judging 42 citations instead of 24.

The same `run()` pointed at the plan corpus (`run({files: docs/plans/*.md})`, 2026-12-09):

```
1,356 references — 130 judged (10%), 1,058 lines left to a reader, 77 suspects in 33 of 73 plans
worst plans: ipv6-visibility 8, scion-visibility 6, ospf-hello-interval 5, vrrp-track 5, dhcp-relay 4
```

On 2026-11-16 that call reported 62 references and 1 suspect. The corpus gained 41 plans in eight
days — this stream writes one a run — and has gained 28 more since; its citations now outnumber the
docs' by more than three to one (1,356 to 447).

Two classes the tool cannot report at all:

* **A converted file makes its citations vanish.** `REF` (46) lists `js|json|md|yml|html|css` and
  not `ts`, so `engine/lag.ts:131` is not a citation as far as the checker is concerned: not
  counted, not judged, not skipped, not suspected. That hides 19 citations in `docs/*.md` and 13 in
  the plans today. The conversion plan (`typescript-conversion-order.md`, step 6) leaves 27 engine
  modules on `.js`, and the plans cite `engine/cli.js` 233 times, `engine/simulator.js` 122 and
  `engine/device.js` 87 — so the tool's own reference total will **fall** as the tree converts, and
  a falling total reads as improvement.
* **A citation whose file is gone is skipped, not flagged.** Eleven citations in six plans name a
  file that no longer exists: `engine/segment.js` three times in `dhcp-relay.md`, `engine/lag.js` four
  times in `lag-min-links.md` (90, 98, 99, 427), `scripts/canonical.js` in `changelog-discipline.md`
  and once in this plan, `scripts/gh-bridge.js` in `batch-merge-gate.md`, `scripts/forgejo-api.js` in
  `wiki-publishing.md`. `resolve()` returns null, `judgeLine()` returns null, and the line lands in
  `skipped` — the same bucket as prose that names no symbol. Three of them became TypeScript
  (`engine/segment.ts`, `engine/lag.ts`, `scripts/canonical.ts`: #2483, #2504 and #2484 chased those
  citations), one became `scripts/github-api.ts` when the tracker client was ported to GitHub's REST
  API (#1609), and one has no successor — `scripts/gh-bridge.js` was retired with the bridge it
  served (#1607), so `batch-merge-gate.md` cites a tool this tree no longer has.

Also: 63 of 73 plans carry "Measured on `<sha>`" and 10 carry none (`acl-binding-path`,
`doc-citations`, `missing-value-is-not-a-wrong-value`, `no-form-receipts`, `ospf-elections`,
`poe-budget-variants`, `server-exposure`, `show-help-key`, `static-route-statement`,
`undo-granularity`), so a worker cannot tell which tree those numbers were true on.
`docs/MAINTAINING.md` has been re-measured since: it now prints the tool's own line — "at this tree 42
of 447 citations are judged" — with "run the command rather than trust this sentence" beside it,
which is step 10's second half. The 348-citation sentence is still quoted there, now labelled
`ed62d76c`, and the "25 of 380" one is gone.

## What is missing or weak, ranked

1. **`REF` cannot see a `.ts` file** (46). Conversion is the one change that moves cited lines en
   masse, and it makes those citations disappear from the count rather than fail it.
2. **A dangling target is invisible.** Eleven today, in six plans; every conversion of a cited
   module adds more, and the reader who follows one arrives at a path that does not exist.
3. **The corpus is unscanned.** 1,356 references, 77 judged-wrong, 33 of 73 plans affected, and
   `documentationFiles()` (111) does not open one of them.
4. **Coverage: 130 of 1,356 judged (10%).** The rule needs one citation and one call on the same line;
   docs wrap at 100 columns, so 1,058 lines are skipped.
5. **No "measured at".** Ten plans name no commit at all.
6. **Nothing fails on drift.** `--strict` is opt-in and invoked nowhere; there is no baseline file.
7. **The judge has a fixture, not a suite.** `test/doc-citations.test.js` (#2092) drives
   `judgeLine()` (132) over one call-site case; nothing covers a dangling target, a `.ts` citation
   or a wrapped sentence.
8. **Prose counts are outside its remit** — #2517 is the current example and still a human read.

## Ordered steps

| # | step | size | closes |
|---|---|---|---|
| 1 | Teach `REF` (46) `ts`. Fix the regex, not the resolver: the 32 `.ts` citations already in the tree are the fixture, and the reference count must rise by exactly them. | S | 1 |
| 2 | Report a target that does not resolve as its own count (`dangling`), printed beside judged and skipped, naming the near-miss (`engine/lag.js` to `engine/lag.ts`) without resolving to it. Expect 11. | S | 2 |
| 3 | Walk `docs/` recursively: `docs/plans` in, `docs/wiki` explicitly out (0 citations, and those pages are published where a line number means nothing). Print a per-directory count so a directory that appears later is visible rather than silently unscanned. | S | 3 |
| 4 | Judge the sentence, not the line: join continuation lines until a blank line, a bullet or a table row. Print judged-before and judged-after on the same totals line. | S | 4 |
| 5 | `test/check-doc-citations.test.js` over a fixture tree: in-range ok; 41 lines off a suspect; two symbols on one line skipped; a wrapped sentence judged only after step 4; a `.ts` citation counted; a dangling target reported. `run`, `judgeLine` and `definitionLine` are already exported. | S | 7 |
| 6 | Repair the eleven dangling citations to the new name — four of them in one plan and one in this plan, so one commit. | S | 2 |
| 7 | Repair the 77 plan suspects, worst plan first: `ipv6-visibility` (8), `scion-visibility` (6), `ospf-hello-interval` (5), `vrrp-track` (5), then the 4s and 3s. A plan's citation is a briefing, so a worker starting from one must land on the code. | S/M | 3 |
| 8 | A "Measured on" header on every plan, and a test that the sha it names exists in history. Ten files need one written; the other sixty-three are the fixture. | S | 5 |
| 9 | Baseline and gate: `scripts/doc-citations-baseline.json`, `--strict` fails on anything not in it, and the report prints the baseline size with the `.ts` and dangling counts on every run. One CI step beside the existing static checks. | S/M | 6 |
| 10 | The rule, written down: `CONTRIBUTING.md` gets "a citation names a symbol", and `docs/MAINTAINING.md`'s measurement paragraph is replaced by the command output rather than a second copy of the numbers. | S | 6 |
| 11 | **needs Jay to approve** — extend the derive-it rule `regen-registry-doc.js` already applies to one page into a checker for prose counts (models, cages, media, show forms). Same failure, different shape, and a doc-ownership decision rather than a defect fix. | M | 8 |

Steps 1 and 2 come before 3 on purpose: the walk changes what is scanned, so the counts have to be
honest first — otherwise the 1,356 arrives with 32 citations already missing and eleven more silently
skipped. Step 6 comes before 7 because a dangling citation repaired by hand returns at the next
conversion; the durable fix is the new name plus step 1.

## Risks and test strategy

* **False accusations.** Keep the guards that make the tool trustworthy — one citation, one symbol,
  and a unique definition in the cited file — and never judge a sentence naming two functions.
* **A rename and a wrong path look alike.** Step 1 adds an extension; it must not add a fallback
  that resolves `lag.js` to `lag.ts`, or a genuinely wrong citation is pardoned forever.
* **A baseline becomes a hiding place.** Print its size in every run and require it to shrink, never
  grow, in a docs PR.
* **Line endings.** Docs are LF in `.gitattributes`; strip CR before matching, or a host that
  skipped normalisation reads every citation as drifted.

The fixture suite is the test for the checker. For the corpus the measure is the tool's own output:
references must rise from 447 to about 1,830 (1,356 plan citations plus the 32 `.ts` ones: 19 in
`docs/*.md`, 13 in the plans), judged must rise beyond 130, `dangling` must reach 0 after step 6
(eleven today) and suspects 0 before step 9's baseline lands (77 today). `npm test`,
`node scripts/syntax-check.js` and `npm run typecheck` stay clean throughout; the CI step is proved
on a throwaway branch with a deliberately stale citation before it is trusted.

Left out on purpose: anchors or links instead of line numbers (the number is what a reader can check
in a terminal at the commit they hold); wrong-prose detection of the #1571 class (a regex cannot
tell a stale number from a wrong sentence, and keeping that a human read is the point of a narrow
tool);
`docs/wiki`, published to a separate repository; the counts checker, fenced as a decision.

## What this would close

No open issue. #2517 is a stale count in `docs/CLI.md`, which belongs to the doc-counts family, not
this one. The plan addresses the family that produced #1481 (the checker itself), and the seven
pages repaired by hand before it: #1571, #1578, #1582, #1587, #1621, #1628 and #1637.
