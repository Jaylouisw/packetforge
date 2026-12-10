# Continuous integration and delivery

The gates run on **GitHub Actions**: `.github/workflows/ci.yml`, on
`github.com/jaylouisw/packetforge`. That file is the pipeline of record, and it has one
companion of its own: `.github/workflows/ci-watch.yml`, which never runs a check and only
dispatches `ci.yml` on a head that has none (*The workflows*, below). The workflow
of the same name in `.forgejo/workflows/` is kept as a **read-only archive** — it is
where the measurements quoted on this page were taken, and it still runs if the
Forgejo repository is ever un-archived, but it gates nothing today.

This page explains what runs, what a red check means, and what to do when a run does
not start. It is written from the files in `.github/workflows/`, so if they disagree the
workflow is right and this page is a bug.

Nothing here is about the simulator itself — see [`ARCHITECTURE.md`](ARCHITECTURE.md)
for that. If a *push*, an API call or a dispatch produces no run at all, that is a
different failure from a red check: the last section of this page separates the two.

## The workflows

| File | Trigger | What it does |
|---|---|---|
| `.github/workflows/ci.yml` | pull request to `main`, push to `main`, manual dispatch | The matrix — the suite on Node 22 and 24, each leg split across eight runners and gated by a job of the leg's own name — a `Typecheck` job, a live server smoke test, a Docker build — and, on an open pull request, a final `Arm auto-merge` job that merges it once every other check has reported green — and, for a green head that is behind `main`, updates the branch and gets the new head verified — by approving the run its own push starts, or by dispatching `ci.yml` when that run cannot be approved — before it merges (#1725, #1612, #1679, #1650) |
| `.github/workflows/ci-watch.yml` | `schedule` every 30 minutes, manual dispatch with an optional pull-request number | Asks, of every open pull request's head, whether CI has ever run on that commit (`actions/runs?head_sha=`), and where the answer is zero dispatches `ci.yml` on the head branch — the one failure `ci.yml` cannot report, since every job in it is started by the run that is missing (#2105, #2102). Drafts, forks and deleted branches are skipped, one sweep runs at a time, and five dispatches is a fire's ceiling; the checks land on the commit branch protection evaluates, and the pull request's own rollup stays short until the author pushes again |
| `.forgejo/workflows/ci.yml` | *(archive)* | The same four checks, written for the self-hosted Forgejo runner. Kept for its comments; never named by a branch protection rule |
| `.forgejo/workflows/auto-rebase.yml` | *(archive)* | Rebases open pull requests onto current `main` and re-arms auto-merge only for a head whose reported checks are all green (#1508, #2180). The green half now lives in `ci.yml`'s `Arm auto-merge`, which updates the branch and approves the held run its push starts, dispatching `ci.yml` on the new head only when that approval is refused (#1612, #1679); the half that touched a head whose checks were not green has not come over |
| `.forgejo/workflows/pr-rebase.yml` | *(archive)* | The rebase that used to run on every push to a pull request. Not ported yet (`CONTRIBUTING.md` says what a contributor does instead) |
| `.forgejo/workflows/closed-audit.yml` | *(archive)* | Matches recently closed requests against the catalogue; a report, never a red build. Not ported yet |
| `.forgejo/workflows/close-merged-issues.yml` | *(archive)* | The issue sweep described under *What a merge closes*. Not ported, and the half the move to GitHub was supposed to inherit needed a permission rather than a workflow: the platform closes a linked `Fixes #N` issue, but only once the merging job held `issues: write`, which it did not for 33 merges (§ *The close the platform does not make*). The `[Device]:` sweep is the half still to bring over |
| `.forgejo/workflows/main-health.yml` | *(archive)* | Opens one tracking issue per red `main`. Not ported yet |
| `.forgejo/workflows/wiki-sync.yml` | *(archive)* | Mirrors `docs/wiki/*.md` into the separate wiki repository. Not ported yet |

`.github/workflows/` was deleted in #1059 and came back with this port. While it was
gone the GitHub workflow that used to live there ran on Forgejo too — and failed every
time with `docker: command not found`, because that runner had no Docker-in-Docker.
Two pipelines, one of which could never pass. The reason is now inverted: the
self-hosted runner's copy is the one nothing runs, and `ubuntu-latest` provides the
daemon the Docker job needs.


## What a pull request goes through

Four verification checks on a code change, all of which must be green before a merge. A **data-only** diff is gated on the two test legs and the typecheck only — `Server smoke and Docker build` reports success without building anything. The last of the four is one job, not two (#2219): the smoke client runs beside the image build in the same slot, and the job's `::error` titles still name which of the two checks went red. One more job status sits alongside them and is not a check on the diff: `Arm auto-merge`, which is the merge decision itself (*Merging*, below). There is no classifier job: the data-only question is asked inside the job that spends its answer, the first step of `Server smoke and Docker build`, and the test legs run for every diff (`What runs, and why a device PR runs less of it`, below, says why):

| Check | Catches |
|---|---|
| `Test (Node 22)` | Syntax or API that only works on newer Node. The floor is 22.18 and this is the leg that holds it — the oldest runtime that can run a `.ts` file with no build step (`docs/TYPESCRIPT.md`) |
| `Test (Node 24)` | Behaviour that regressed on the newest runtime in the window |
| `Typecheck` | A `.js` file the Node 22 parser rejects, an API newer than the Node 18 surface, a non-canonical project URL, an image-building job that does not bound its disk, a type error, an `any`, or a `require()` CommonJS cannot resolve (`tsc --noEmit`, `scripts/check-no-any.ts`, `scripts/check-module-paths.ts`, and the parse sweep plus the three static scans that used to ride beside the suite, #1716). One answer about one tree, so one job — not a copy per Node version |
| `Server smoke and Docker build` | A server that boots but cannot serve (every API route, the catalogue, WebSocket upgrade) **or** a `Dockerfile` that does not build. One status, two checks: the smoke client runs beside the image build in the same job, and the failure titles still separate them. Runs on the Node 22 line `actions/setup-node` provides and asserts the 22.18 floor against it (`scripts/check-node-floor.js`) — a runtime below that line cannot load `engine/segment.ts` (#2488). Present as a build-syntax proxy, not a full image test |

Each `Test (Node …)` check is a **gate job**, not the leg itself (#1736). The leg is eight
jobs — `Test (Node 22) shard 1/8` through `shard 8/8` — on eight runners, and the
job that carries the check's name (`test22-gate`, `test24-gate`) reports green only when every
shard did: a leg that is seven shards green is not green, and a leg whose last shard was
cancelled is not green either. The required check names did not change, because the gate job
took the old job's name; it is the shards that are named `shard 1/8` … `shard 8/8`. The count
and the names both come from the matrix (`shard ${{ matrix.shard }}/${{ strategy.job-total }}`,
and `SHARDS: ${{ strategy.job-total }}` for the split), so a job cannot be added without the
split moving with it.

The shards are a partition of the suite by the **first character of the suite's file name** —
or, for a bucket that is heavier than an even eighth of the tree, by its **first two**: a bucket is
indivisible at one character, so the shard carrying it can never be lighter than the bucket, and
handing it out as its two-character prefixes (`s` as `sh`, `st`, `se`, …) is the only thing that
lowers that floor. At eight shards two buckets are over it — `s` at 18.9 s and `c` at 15.5 s
against a 14.7 s share on Node 22 — so both are handed out as prefixes. One character or two is
the finest cut `scripts/run-tests.js --filter=` can express — a substring match on the path, not a
regex. Each unit is weighted by what a measured run
spent in it: the seconds per suite recorded for that key in
`.github/workflows/test-shard-rates.txt` — 134 ms a suite for a key the file does not name, and a
two-character piece the file does not name is worth its parent bucket's rate — times the suites the
tree actually holds, and it goes to whichever shard is lightest at run time, so a suite added to a
bucket rebalances the split instead of drifting from a hand-written list. A count is not that
weight: run 47707862113 split 551 suites 139/138/137/137 whose own timings summed to 86.3, 66.1,
62.6 and 57.1 s — 51 % more work on one shard — so where the count split poles at 27.2 s against
15.0 s the rates, on the four-shard split this replaced, predicted 19.2 s (18.9/19.2/19.0/19.2)
from the same buckets. Every shard then compares the suites the runner reported against the number
its own units are worth and fails on any difference, and every discovery path has to be a flat
`test/<name>.test.js|.ts`, so a suite no unit would claim fails the shard instead of going unrun.
One shard cannot report the leg's coverage.

The extra boxes are the only thing that shortened the leg. The suite is CPU-bound — one process
per suite on the four cores a hosted runner has — and eight-way concurrency on the same four
cores measured 90.5 s against 72.5 s at four-way, so there was no overlap left inside one box.
On run 46125732014 `Test (Node 22)` spent 89.3 s in the suite against `Test (Node 24)`'s
55.2 s on the same commit (per-suite sums 345 s and 209 s): each leg was one box doing all of
the work, and that box was the pole. Three boxes flattened the bucket boundaries — on run
47697014614 `Test (Node 22) shard 1/3` ran 182 of 546 suites whose own timings sum to 36.1 s,
36 s on the clock at four-way, while its six bucket sums were 22.6, 4.2, 2.5, 4.4, 2.0 and
0.4 s, so the boundaries cost 0.1 s — so a fourth box divides the work again and takes that
pole to about 27 s.

Four boxes then exposed the next pole, and it was a bucket rather than a boundary. On four
shards this model predicted 19.3, 19.5, 19.4 and 19.0 s, and run 47722378273 measured those
shards at 25.3, 15.6, 22.9 and 15.4 s — a 64 % spread under a split that was supposed to be
flat. The cause is a bucket no box count can divide: `s` is 109 of the 558 suites and 13.1 s
of the model, so the shard carrying it can never be lighter than `s`, and the greedy split
piles the small buckets onto that same shard to keep the others level (`c` at 61 suites and
10.3 s, `w` at 6 suites and 5.2 s, are the same shape a shade smaller — `w` is one suite that
waits on a socket). Six boxes did not settle it. Run 47735412942 measured the six shards' own
bucket walls at 19.6 s for `s` alone, 20.6 s for `c f t`, then 14.0, 12.8, 12.6 and 11.7 s,
against a 15.2 s even share (91.3 s of bucket wall over 562 suites), where the model had predicted
about 13 s apiece: `s` is simply more than a sixth of the work, and no assignment can make the
shard carrying it lighter. A seventh box buys nothing — it cannot take work off `s` — so the
bucket is cut in two instead, and each piece is weighted by what it measured rather than by its
share of the bucket (run 47736265602: `st`'s 28 suites cost 10.1 s, `se`'s 12 cost 5.9 s and `sh`'s
49 cost 4.3 s, so a count-weighted cut would have given the shard that drew `se` five times the
work of the one that drew `sh`).

The leg sat at six shards until 2026-12-10, when the eighth box came back measured on the suite
step rather than on the whole run (#2281). Nine green runs at 695–697 suites had the twelve
shard jobs spending 46.5–89.2 s of suite time each — a 1.9× spread under a split the rates
predicted flat at 20.0 s — and the pole was always the shard holding `c`: at six shards an even
share (19.6 s) sits above the 15.5–19.4 s `c` costs as one unit, so that bucket was never cut. At
eight the share is 14.7 s on Node 22 and 13.6 s on Node 24, under `c` on both, so `c` and `s` are
both cut and the piece holding `test/ci-merge-gate.test.js` (10.9–11.5 s) goes to a box of its
own. Replaying those nine runs' per-suite timings through the split they would have been given,
the pole goes 22.7 s mean and 25.4 s worst to 18.1 and 19.9 on Node 22, and 21.1 / 24.6 to 17.0 /
19.0 on Node 24 — better on all 18 leg-runs. On the clock, two dispatch runs of that branch
(48573189549, 48573557673) measured a 30 and 28 s pole and a 24 s median shard, against 32–33 and
27–28 s on main's 48567445784, 48562721524 and 48561714881; the suite step lost the 5 s the model
predicted and the pole lost 3, because the pole is now as often the box that spent 12–15 s before
its first suite as the box with the most work.

Each shard of a leg runs its eighth of the suite, the three audits in front of it, and the
example labs (`ci.yml`, the `test22` and `test24` jobs):

- the four commands of `npm test` — `audit:ports`, then `audit:devices`, then `check:bytes`,
  then `scripts/run-tests.js` with `--filter=test/<unit>`, once per unit — a one-character bucket
  or a two-character piece of one — the shard was assigned, instead of over the whole tree. That is
  how a shard runs its share, and between the eight shards it covers **every** `test/*.test.js`
  **and** `test/*.test.ts` that `scripts/run-tests.js` discovers. The three audits start as the
  suite starts and are waited on at the end of the same step, so they cost no wall clock. The step
  first checks that `package.json`'s `scripts.test` is still that four-command chain; if that chain
  has drifted it runs the three audits one after another rather than beside the suite, and says so
  in the log, because the overlap is only sound while the chain it copies is the chain `npm test`
  runs;
- `examples/build-examples.js`, then `scripts/missing-devices.js examples --no-issues`, which
  cross-checks every model the built labs name.

Four checks that used to ride beside the suite now run in `Typecheck` (#1716), on the Node 22
runtime the floor names: the `node --check` sweep over every
`*.js` file (`scripts/syntax-check.js` is the local superset, which parses the `.ts` files too),
`scripts/check-node-surface.js` — no API newer than Node 18, stricter than the declared 22.18
floor on purpose, in every `.js`, `.mjs`, `.cjs` and `.ts` file because `node` runs all four —
`scripts/check-canonical-urls.js` — every project URL points at the project's canonical home —
and `scripts/check-ci-disk-hygiene.js` — every job that builds an image bounds what it writes.
The sweep used to start beside the suite on `Test (Node 22)`; on run 46116368231 the same 524
suites took 73.7 s on that leg and 63.4 s on `Test (Node 24)`, which carried neither, because the
sweep starts eight `node --check` processes on the four cores the suite is already using. A job
of its own (#1634) had been tried and reverted (#1636) when an earlier A/B put the cost at about
3 s (run 46065441339: suite alone 68 s and 72 s, sweep alone 7 s, both 71 s); `Typecheck` is not
a new VM, it is the job that already parses the tree on Node 22 and finishes in seconds.

The `typecheck` job also runs `tsc --noEmit` over the TypeScript the repository has written,
`scripts/check-no-any.ts` over the same files, and `scripts/check-module-paths.ts` over every
`require()` in the tree. All of them are properties of one tree, so they are one job and one
answer, not a copy per Node version; the resolver is there rather than in a test leg for the same
reason `tsc` is. The resolver prints one note every run — `engine/lag.ts:131 require('./iface-name')`, which
resolves today and breaks the day `iface-name.js` becomes `.ts` — and exits 0 on it, so the step
asserts *0 unresolvable specifiers* and leaves the latent one visible on every pull request.
`Typecheck` is the only job in this workflow that installs anything — `typescript` and
`@types/node` are the repository's only devDependencies, and `dependencies` is empty, so none of
it reaches the running program. What that toolchain is, and why there is no build step, is
[`TYPESCRIPT.md`](TYPESCRIPT.md); it is the page to read before writing a line of it.

This paragraph used to name only the suite, `audit:ports`/`check:bytes`, the syntax check and the
canonical-URL check, and it omitted `audit:devices` — a script `CHANGELOG.md` has advertised since
it was written but that no job ran (`docs/plans/catalogue-audit-agreement.md`). It left out the Node-surface, disk-hygiene, example-lab and catalogue steps, and
its silence on the disk-hygiene check contradicted the shared-disk section below, which named that
script "a step in the test job". Since #1716 the sweep and the three static scans run in
`Typecheck`, for the measurement above.

### Running the same checks locally

```bash
npm test                                # audit:ports, audit:devices, check:bytes, then every suite — what CI runs
npm run syntax                          # syntax-check across every JS and TS file
npm run typecheck                       # tsc --noEmit, then the scan that bans `any`
npm run check:no-any                    # just the `any` scan
npm run check:module-paths              # every require() resolves the way CommonJS will
node scripts/check-node-surface.js      # no API newer than the Node 18 floor
node scripts/check-canonical-urls.js    # every project URL points at the project's canonical home
npm run check:ci-disk                   # every image-building job bounds what it writes
npm run examples                        # build & verify the example labs
npm run missing:devices                 # every model those labs name exists in the catalogue
npm run smoke                           # starts the server, exercises every route, shuts down
docker build -t pf .                    # exactly what the Docker job does
npm run audit:ports                     # per-port type audit
npm run audit:devices                   # cage/optics accuracy over the whole catalogue
```

Two suites are randomised on purpose, and both are seeded so a failure reproduces exactly:

- `test/property-validator.test.js` — builds topologies from the real catalogue and asserts the
  connection validator never throws, that `ok` means exactly "no errors", that A→B and B→A agree,
  and that a refused `connect()` leaves nothing behind.
- `test/fuzz-importer.test.js` — mutates a real device spec four hundred ways and asserts the
  loader never throws and never invents ports.

Both print the seed with every failure. To reproduce one, use that seed in the generator at the
top of the file; nothing about the run depends on wall-clock time or on the order of the
surrounding suites.

If `npm test` is green locally and CI is red, check the Node version: CI runs 22 and 24, and
a newer-than-22 API — `Promise.try`, `RegExp.escape`, `Error.isError` — is the usual culprit.
`scripts/check-node-surface.js` runs in `Typecheck` (#1716), which is a required check, so that
failure is named once rather than once per leg and still stops the merge. It bans everything newer
than **Node 18**, which is now stricter than the declared floor rather than equal to it: the floor moved to 22.18 for type
stripping, and the surface guard was deliberately not loosened with it, because a gate that
widens whenever a number changes is not a gate.

If a `.ts` file behaves differently under `node` than under `tsc` says it should, that is the
`Typecheck` job's business, not the matrix's: the two run the same file through different
readers. See [`TYPESCRIPT.md`](TYPESCRIPT.md).

## Concurrency: what gets cancelled and what does not

```yaml
concurrency:
  group: ci-${{ github.workflow }}-${{ github.event.pull_request.number || github.sha }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

Two runs of **one pull request** are the same question asked twice, so a rebase or
amend cancels the run it superseded. Without this, every force-push leaves a dead
run in the queue that still executes and still reports on a commit nobody will
merge.

Two runs **on `main`** are different questions — each verifies a different commit —
so they are grouped by commit and never cancel one another. This matters more than
it sounds: grouping pushes by branch instead, which is what `github.ref` gives you,
meant that a burst of merges cancelled its own verification and `main` went
untested. See #1076.

Every job also carries a `timeout-minutes` bound — 5 on `arm`, 10 on `test`,
`Typecheck` and `Server smoke and Docker build`. On GitHub-hosted runners that bound
is enforced: a job that runs past it is killed and shows up as `cancelled`. That is
still not the bound the checks rely on, for two reasons. A hard kill takes the log
with it, so the job-level number buys the cost of an unexplained red rather than a
diagnosis; and on the self-hosted Forgejo runner this replaced, the same key was a
label rather than a bound — measured on 2026-11-17, task 12980 (run 5238, pull #1851)
reported `Failing after 13m48s` under a five-minute job, task 10860 (run 4596) 12m45s
and task 2694 (run 1342) 27,702 s, and every second of each held all five jobs of that
pull request at `Blocked by required conditions`.

So the bound that names the failure is in the step, and there is one on the thing that
can wait. The test leg's suite gets `timeout 300`, the Docker build `timeout 180`, the
smoke client `timeout 180` (it is 11 s median and 30 s at its slowest green run, so a
slow-but-working run still passes and a hung one stops holding the job), the
`node --check` sweep in `Typecheck` `timeout 120` and each static scan `timeout 60`. Each of those
bounds carries its own `::error title=…`, so a stalled step says which check died
instead of leaving a killed job with no log. A stalled server costs three minutes, not
an afternoon.

The step that merges is bounded on three clocks of its own (#2095, #2142), and they are
the same idea at three sizes. Every read the arm makes is `timeout 20` and asked four
times three seconds apart; every call that *writes* — the merge, the dispatch, the
comment, `PUT .../update-branch`, the approval — is `timeout 30`; and once the step is
180 s old it starts no further read, poll or merge attempt (`STEP_ALLOWANCE`, `spent()`).
One deadline rather than a maximum each is what the job's five minutes needs, because the
step spends its bounds one after another: three reads answering at 19 s, eight rollup polls
and three 30 s merge attempts add up past 300 s, and a job killed there writes no
not-merging line, no reason and no comment — the one failure every bound in this step
exists to prevent. A merge the 30 s bound stops is not a verdict on the change — the call
may have landed — so it is asked again, up to three attempts, and the repeat asks the forge
whether that merge is already there (`already_merged`). Measured on the extracted step
(`test/ci-merge-gate.test.js`) with a `gh` that answers every read green and never answers
the merge: still on its first merge call when the harness killed it at 320 s before #2142,
and `exit 1` at 97 s after it, with `the merge call was still running after 30 s and was
stopped` and the comment on the pull request. The normal path is 2–27 s — 12 s median,
27 s worst over 36 runs — so none of these bounds fires on it.

## Merging

Merge commits are not used. One pull request becomes one commit on `main`, and the
decision to make that commit belongs to `ci.yml`'s **`Arm auto-merge`** job - the one
job that runs after the checks it reads.

Until #1725 every gate in this repository was an *arm*. The rebase workflows POSTed
`{"Do":"squash","merge_when_checks_succeed":true}` immediately after the force-push
that rebased the branch, and the forge evaluated that flag against the checks that
existed at the moment of the call. For a head pushed seconds earlier that set is
empty, and "all checks succeeded" over nothing is true. Measured on 2026-11-16 over the
25 most recently merged pull requests (`/commits/{sha}/status`): all 25 merged before
any of their seven checks reported, 15 of them with no status at all on the head commit
at the moment of the merge. #1719 armed at 19:59:43, merged at 19:59:54, and its own
first test leg did not finish until 20:00:46 — 52 s after the commit it was testing was
on `main`. That is why an arm is never the thing that decides.

`Arm auto-merge` takes `needs: [test22, test24, docker, typecheck]` for ordering — the
shard matrices, not the two leg gates: since #1947 the gates run in the same wave as this
job, because putting them between the shards and the merge gate made the merge wait for a
cold start that decided nothing. The verdict still comes from `gh pr checks`: at least one
check has reported, nothing in the set is anything but `pass`, and both `Test (Node …)`
legs are among them — a rollup that has not grown them yet is waited out
(`pending_verdict`, eight polls a second apart) rather than stood down on, while a `fail`
is a verdict on the first read. The job's own check is excluded, because it is `pending`
while it runs. It
re-reads `head.sha` before arming and stands down if the head moved, so a run
against a commit that has since been rebased away cannot merge a tree this run never
tested. A head that is green and **conflicts** with `main` cannot be merged by anybody, and no number
of green checks changes that: `mergeable_state` answers `dirty` on the same read that answers the draft
flag, and the step refuses there, before the merge call, with a comment naming the branch, the base and the
rebase that clears it (#2160, #2170). Spending the call instead only answers GitHub's `the merge commit
cannot be cleanly created`, which names neither the conflict nor the person who has to resolve it. `unknown`,
the value the API returns while it is still computing mergeability, falls through to the merge call as
before, so a slow computation is not read as a conflict.

A head that is green and *behind* `main` is not left for a person either:
`mergeable_state` is `behind`, a state no number of green checks clears, so the job calls
`PUT .../update-branch` — with `expected_head_sha`, so a head that moved is a 422
rather than an update of a tree nobody judged. The run that push starts is held for
an approval nobody gives (#1612), so the step waits for it — up to 90 s, polled every
6 s — and approves it (`approve_held_run()`, `ci.yml:1570`): that run's checks are the pull
request's, which is the set branch protection reads, and no dispatch is spent. Both waits
on this path are capped by what is left of the step's 180 s (`allowance_for()`,
`ci.yml:1157`), so a forge that answers every call just under its own bound cannot spend
the job's five minutes here. A dispatch of `ci.yml` on the head ref is the fallback for a
run that never appears or cannot be approved; the dispatched run carries no pull request,
resolves one from the branch, and merges. Since #1650 it may update the branch a second
time, because the base can move during the ~100 s it takes to verify the new head: the
count travels with the dispatch as `-f updates=<n>` and the cap is `MAX_UPDATES: "2"`
(`ci.yml:1096`). A dispatch that arrives without a count keeps the old one-update refusal (a manual
dispatch gains nothing), and a branch still behind at the cap goes red with the reason
on the pull request.

Arming is `gh pr merge --squash --auto`, which is the closest GitHub has to
`merge_when_checks_succeed`: it defers to branch protection's required checks and
reviews instead of merging through them. Everything it reads has already reported, so
on a repository with no extra requirements it merges at once; where auto-merge is not
enabled in the repository settings, the job says so and merges directly, because the
decision to merge has already been made.

One platform fact is worth knowing before reading a merge as verified. A merge made
with the run's own `GITHUB_TOKEN` does not start the `push` run on `main` — GitHub does
not create workflow runs for events authored by that token. Set the repository secret
`PF_AUTOMERGE_TOKEN` (a PAT) to have the arm merge as a person, which does start it;
without it the job merges and prints a `::notice::` saying that `main` has to be
verified by dispatching `ci.yml` on the merge commit. If the required checks in branch
protection are set to exactly the four names above, the platform refuses to merge
before they are green anyway — the job reads them first so that a repository without
that protection is not merged through.

A green check on a stale base still proves nothing: let CI re-run against the current
tree, then merge. That is what the gate does now rather than merging on the old run's
verdict — the behind branch is updated and the updated head is verified by the run
that update starts, which the gate approves (#1612, #1679). #776 merged green off a
stale base and took `main` red for hours.

## What a merge closes

> **Archived behaviour.** This section describes `close-merged-issues.yml`, which still
> lives in `.forgejo/workflows/` and has not been ported to GitHub Actions yet. Nothing here
> runs today. It is kept because the rule it encodes is the part that matters, and because
> `scripts/check-closing-keywords.js` — the guard you run before pushing — is unchanged. What
> changes on GitHub is the first mechanism, *a merged pull request body containing `Fixes #N`
> closes the issue on the platform, without a workflow* — which it did not, for 33 merges,
> until the token that merges held `issues: write` (§ *The close the platform does not make*).
> The `[Device]:` sweep is the half still to port.

In the archive, the forge closed an issue when a merged pull request body contained
`Fixes #N` — #1635 closed #1526 that way — but only if somebody remembered to write it, and
never for a `[Device]:` request whose device lands in a later, unrelated pull request. On GitHub
the keyword half does not happen at all (§ *The close the platform does not make*), and the
`[Device]:` sweep is still not ported.
`close-merged-issues.yml` runs `scripts/close-merged-issues.js` on every push to `main`
and finishes the job:

| | what it does |
|---|---|
| Keyword sweep | reads the commits in this push from the compare API, takes the ones a closing keyword cites (`fix`/`fixes`/`fixed`, `close`/`closes`/`closed`, `resolve`/`resolves`/`resolved`, then `#N`), adds the merged pull request body where the squash subject names one, and closes any of those issues still open — commenting first with the commit SHA and the pull request |
| Device sweep | asks, for every open `[Device]:` request, whether `devices/` now has the model, using the same matcher `scripts/sweep-device-requests.js` uses (its normaliser, candidate generator and guards are imported, not reimplemented); a hit is commented with the spec path and model and closed |

What it will **not** close, and why:

- **A number that is only mentioned.** `see #12 for context` claims nothing, and neither
  does a keyword that does not open a line or a sentence. The three real pull request
  bodies that made this rule necessary: #1867's *"Does **not** close #743"*, #1873's
  *"Refs #742 - this PR records measurements; it does **not** close the issue"* and its
  heading *"## What would close #742"*. All three name a number next to a keyword, none
  claims a fix, and #742/#743 are still open. That is not evidence about Forgejo's parser —
  see *The forge's own parser, and the sentence it cannot read*, below.
- **An issue that is already closed**, or a number that belongs to a pull request: it
  never reopens and never re-closes.
- **A device that is only nearly the same product.** `OptiXtrans E6616X` is not the
  catalogued `OptiXtrans E6616`, `RUT951 POE+` is not a `RUT951`, and a request for a
  shield "for NanoBeam NBE-M5-19" is not a request for the radio. `closed-audit.yml` is
  the opposite guard, and a close that contradicted the catalogue would show up there.
- **Anything a human reopened on purpose.** Every comment carries a marker naming the
  commit or the device it closed; if the marker is already there and the issue is open
  again, the sweep leaves it alone and says so. A second run can therefore not repeat
  itself, which is what makes it safe to run on every merge.

### The forge's own parser, and the sentence it cannot read

The sweep above reads a negation: *does not close #N* is not a claim, and `--explain` says so. The
forge does not always agree, and it has now closed three `[Device]:` requests on their own
disclaimers — two a few hours apart on 2026-11-18, the third two days later:

| pull request | the words | the request | what happened |
|---|---|---|---|
| #2000 | *"Refs #803 — does not close it"* and, further down, *"Why it cannot close #803:"* | #803 | `closed` at 16:04:48Z, two seconds after the merge, with no comment |
| #2005 | *"This PR does not close #130 — UDW-PRO still has no Ubiquiti source"* | #130 | `closed` at 18:00:05Z, also two seconds after the merge, no comment |
| #2301 | *"Does not close #130 or #803 — the two open device requests are blocked on their vendors"* | #130 | `closed` at 19:08:37Z, three seconds after the merge, no comment; **#803 stayed open** |

None of the three closes was this sweep: it posts a comment carrying its marker *before* it changes
state, and none of the issues carries one. All three were reopened by hand, the third at 21:24Z the
same day, which is where the cost is — a request that leaves the queue has to be found and put
back, and the next reader of the queue cannot see that it happened.

The third close pins the shape down a little further. #2301 named two requests in one disclaimer
and the forge closed exactly one: `or` is not a separator in its run, so the keyword bound to the
number directly after it and the second reference was ignored. The risk is therefore not "a number
near a keyword" but "the number adjacent to it" — a two-request disclaimer loses one request while
the body reads as if it protected both. It was also written after this section existed, which is
the argument for running `scripts/check-closing-keywords.js` before pushing rather than trusting
the rule to be remembered.

The identical shape in #1867 (*"Does **not** close #743"*) and #1873 (*"it does **not** close the
issue"*) closed nothing. So the forge's rule is not something that can be learned from outside, and
the conclusion is not "write a better negation" — it is **stop putting a closing keyword in a
sentence about a request you are not answering**. Two shapes are safe, and both were in use before
this was written down:

- **`Refs #N`** — a reference with no closing keyword anywhere in the sentence around it;
- **`issue N`**, or the model name — no `#`, so there is nothing for either parser to read.

`scripts/check-closing-keywords.js` checks a body for the first shape failing:

```bash
node scripts/check-closing-keywords.js --file body.md              # or --text "...", or from a pipe
node scripts/check-closing-keywords.js --file - < commit-msg.txt   # git log -1 --format=%B | ...
FORGEJO_TOKEN=... node scripts/check-closing-keywords.js --pr 2005 # the body and its commits
```

It prints every keyword-plus-number the forge could read as a close and this repository's rule
would not, with the reason (`negated`, `mid-sentence`, `hypothetical`) and a `--strict` exit code
of 1. It is deliberately not wired into CI: it is a check you run before pushing, and a careful
sentence should not be able to turn somebody else's merge red. `test/closing-keywords.test.js`
holds it in step with `parseClosingKeywords()`, so the two cannot drift into disagreeing about the
same body.

It never fails the build: a missing token, a refused write or a timeout is a
`::warning::` with the reason, and nothing is left half-closed (the comment is posted
before the state change, so a failure between them leaves an open issue with a note on
it rather than a closed one with no explanation).

### Seeing what it would do today, without closing anything

The script is dry-run by default and a manual dispatch keeps that: `dry_run` defaults to
`true`, and only the push run applies.

```bash
# what would this close, over the last 25 merges?
FORGEJO_TOKEN=... node scripts/close-merged-issues.js --limit 25 --explain

# the commits of a specific push, the way the workflow passes them
FORGEJO_TOKEN=... node scripts/close-merged-issues.js --from <before> --to <sha> --explain

# one sweep at a time, or actually apply (what the push run does)
FORGEJO_TOKEN=... node scripts/close-merged-issues.js --device-only
FORGEJO_TOKEN=... node scripts/close-merged-issues.js --apply
```

`--explain` names each `[Device]:` request it left open and the subject it compared, so
"nothing to do" is a reading rather than a silence. Set `FORGEJO_URL` to point it at an
instance other than the default address.

### The close the platform does not make

The port skipped the keyword sweep on the argument that GitHub does it: *a merged pull request
body containing `Fixes #N` closes the issue on the platform, without a workflow*. Measured on
2026-12-10 (`main` at `444de6d3`), it does not. The platform reads the claim and records the
link, and then the issue stayed open — 33 merges in a row, until the scope below was granted:

| what was measured | reading |
|---|---|
| 120 pull requests merged 2026-12-09T01:58:53Z → 2026-12-10T05:27:00Z | 33 of them open their body with a closing keyword |
| `PullRequest.closingIssuesReferences` on #2233, #2211, #2206, #2088 | `[2229]`, `[2209]`, `[2204]`, `[2082]` — the keyword parsed, every time |
| the repository's last 296 `closed` events, 2026-12-07T23:25 → 2026-12-10T05:27 | 244 are pull requests closing themselves at merge, all `github-actions[bot]`, all `__typename: PullRequest`; the other 52 are `Jaylouisw`'s closes |
| issues closed by `github-actions[bot]` | none — 244 of the 244 bot closes answer `PullRequest` |
| #2229 / #2209 / #2204 | merged 04:43:07 / 00:38:22 / 2026-12-09 23:15:02; closed by hand 04:45:48 / 00:59:38 / 00:59:45 |

```bash
# what the platform made of the keyword
gh api graphql -f query='{repository(owner:"jaylouisw",name:"packetforge"){pullRequest(number:2233){closingIssuesReferences(first:10){nodes{number}}}}}'
# who closed the issue, and when - a commit_id here would be the platform's close
gh api repos/jaylouisw/packetforge/issues/2229/timeline --paginate --jq '.[] | select(.event=="closed") | "\(.created_at) \(.actor.login)"'
```

**The cause is the identity the merge runs as.** `merged_by` is `github-actions[bot]` on every
merge this repository makes, so the actor is the run's own `GITHUB_TOKEN`; the platform closes a
linked issue *as the identity that merged it*, and the `arm` job in `ci.yml` declared
`contents: write`, `pull-requests: write`, `checks: read`, `statuses: read` and `actions: write` —
no `issues` key, which GitHub defaults to `none`. The 33 merges above were made with that token,
so the close had no `issues` write to spend. Proved by spending one: #2238 carries `issues: write`
and merged at 05:47:32, and #2237 was closed at 05:47:34 by `github-actions[bot]` with commit
`dfee7c27` on its timeline — the first platform close in this repository's GitHub history, against
33 consecutive merges without the scope that closed nothing.

**A close is still a person's when the platform cannot make it** — a `[Device]:` request whose
device lands in a later pull request, an issue the body only mentions — so the run that merges
closes what it answered, in the same run, with the reason on the record:
`gh issue close <n> --comment "Shipped in #<pr>."`. A pull request that answers no issue still says
`Refs #N`, and `scripts/check-closing-keywords.js` still checks the adjacency rule, because the
keyword now *does* fire: it over-closed silently on the forge, and the three pull requests under
*The forge's own parser* are what that costs.

## The runners

`runs-on: ubuntu-latest`, one fresh VM per job, and no queue to manage: GitHub starts
each job on its own host and discards it afterwards. Nothing is shared between jobs,
which is why the checks, and every shard of each test leg, run in parallel without the
second slot's contention penalty, and why no step in `ci.yml` has to ask what else is
running on the host.

The self-hosted runner this replaced was a container on the forge host with
`capacity: 2` — two jobs at a time, and that number was the throughput ceiling of the
entire project. Measured on the same host, same day:

| capacity | job starts | mean job duration | effective throughput |
|---|---|---|---|
| 1 | ~1.1 / min | ~50 s | 1.0× |
| 2 | ~2.2 / min | ~63 s | ~1.6× |

Those numbers are kept for one reason: they are why the job boundaries in `ci.yml` are
where they are. Splitting `Typecheck` out of the test legs, folding the smoke client
into the Docker job (#2219) and folding the classifier into the job that spends it were
all decisions about a scarce slot. They are still the right boundaries — one answer per
tree, and the checks that share a tree share a job — but nobody has to pay for them with
a queue any more. The archive copy of the workflow still carries the per-run
measurements, if you want to see what a slot cost.

## The disk the jobs share

Each GitHub-hosted job gets its own VM, its own filesystem and its own Docker daemon,
and the VM is destroyed with the job. The `docker` job still bounds what it writes, and
`scripts/check-ci-disk-hygiene.js` still enforces it, because the rule was never really
about one host: a step that builds an image is a promise to clean up after itself, and
32 GB of runner disk is not large enough to pretend otherwise.

The incident that put the rule there happened on the shared runner, where the bound was
not cleanliness but survival. The runner was a container on the forge host, the `docker`
job built against the **host daemon** through the mounted `/var/run/docker.sock`, and
its layers, intermediate images and build cache therefore lived on the same volume as
Forgejo's database and repositories.

On 2026-11-12 that volume filled. The forge did not report "disk full" — it reported
three things that look unrelated to each other:

| What you see | What it actually is |
|---|---|
| `git push` → `error: couldn't set 'refs/heads/<branch>'` / `failed to update ref` | git cannot write a loose ref |
| API file write → `500` with `could not write config file .../local-repo/upload.git.../config: No space left on device` | the server cannot stage your commit |
| A pull request whose `Test (Node …)` jobs never appear at all | the task rows for jobs with `needs:` were never created, so the checks it is armed against cannot exist |

The third one is the expensive one: the pull request looks armed and healthy, and
nothing will ever run. A push does not fix it either — two force-pushes produced no
run, while a `workflow_dispatch` on the same branch created only the job that has no
`needs:`.

So the `docker` job leaves its disk as it found it: it removes the image it built, bounds
the builder cache with `--keep-storage 2GB` (falling back to a plain prune on docker
20.10, which has no such flag), and prints `docker system df` both **before** and
**after** the build so a growing disk reads as a trend in a log instead of being
discovered by a failed push. The cleanup step carries `if: always()`, because the failure
case — a build that dies half way — is the one that leaves the most behind, and a cleanup
written without it would be skipped exactly then.

`scripts/check-ci-disk-hygiene.js` (also `npm run check:ci-disk`, and a step in
`Typecheck`) enforces the rule against every workflow file it can find —
`.github/workflows/` and `.forgejo/workflows/` both: a step that runs
`docker build` obliges the same job to prune, in a step that carries `if: always()`,
and to report `docker system df`. Prose in a comment does not count — the checker strips
full-line comments first, so documenting the rule cannot trip it.

Bounding the job stops the *next* fill; it cannot reclaim what is already gone, and on
the shared host a full volume took the forge down in four ways that looked unrelated.
Those four, and what to run on the host, are in
[`FORGE_TROUBLESHOOTING.md`](FORGE_TROUBLESHOOTING.md#when-the-volume-is-full-every-retry-leaves-another-half-clone)
— historical now that the jobs run on their own VMs, but it is the incident the rule came
from.

## Troubleshooting

| Symptom | Cause | What to do |
|---|---|---|
| Checks say *Queued* or *Waiting* for a long time | The run is waiting for a `concurrency` slot: one run per pull request, and `ci.yml` cancels the superseded one rather than queueing it | Nothing to fix; a new push to the same pull request replaces it |
| A run says *cancelled* immediately | A newer commit to the same pull request superseded it | Expected. The newest run is the one that counts |
| A run on `main` says *cancelled* | Should not happen: `cancel-in-progress` is `true` only for `pull_request` (#1076) | Open an issue — this is the bug that fix exists to prevent |
| A pull request has no CI checks at all — not red, not queued, absent | No run was ever created for its head, so every job in `ci.yml` is missing with the run that would have started it. A push does not fix it: the pipeline, not the commit, is what is broken | `CI watch` dispatches `ci.yml` on that head within the half hour (*The workflows*, above); to do it now, `gh workflow run ci.yml --repo jaylouisw/packetforge --ref <branch>`. The commit then carries the checks, while the pull request's rollup stays short until the author pushes again |
| A merge went in and there is no run on `main` for it | The merge was made with the run's own `GITHUB_TOKEN`, and GitHub does not start workflows for events authored by that token | Set `PF_AUTOMERGE_TOKEN`, or dispatch `ci.yml` on the merge commit (*Merging*, above) |
| `Arm auto-merge` is green and the pull request is unmerged | It read the checks before the last of them reported, or the head moved; the log names which | Nothing to fix; the run for the new head arms it. A `::warning::` naming a check means that check is not green |
| `Arm auto-merge` is red and the pull request is unmerged | The job refused: a check is not green, a test leg has not reported, the head moved, the head conflicts with the base, the branch could not be updated, the merge itself was declined, a merge that was already in flight had not landed 20 s later, or the step's own 180 s ran out with reads, polls or merge attempts still to make | The comment on the pull request names which; fix that and the next run decides. It is not a required check, so nothing is blocked — which is why a red here is the only signal that the queue has stopped |
| A check fails only in CI | Node version, or a path that differs on Linux | Run `npm test` on Node 22; check case-sensitivity in file paths |
| A job was killed at its `timeout-minutes` with no log | The hard job-level bound fired before any step's own bound did | Look for the last step that started; every long step carries its own `timeout` and an `::error title=` precisely so this cannot be the only evidence |

## Known gaps

- **The Forgejo-only workflows do not run at all.** `auto-rebase`, `pr-rebase`,
  `closed-audit`, `close-merged-issues`, `main-health` and `wiki-sync` are archived in
  `.forgejo/workflows/`; nothing updates a head whose checks are *not* green, closes a
  `[Device]:` request after a merge, tracks a red `main` in an issue, or mirrors the wiki
  until each one is ported. A green head that is behind `main` is the one case covered,
  by `Arm auto-merge` itself (#1612); the rest is still something a person does.
- **`main` is verified only when the merge produces a `push` run.** A merge made with
  the run's own token does not start one (*Merging*, above). Set `PF_AUTOMERGE_TOKEN` or
  dispatch `ci.yml` by hand after a bot merge; the job prints a `::notice::` when this
  applies.
- **Nothing enforces the required checks yet.** The four names above — `Test (Node 22)`,
  `Test (Node 24)`, `Typecheck`, `Server smoke and Docker build` — are stable so that a
  branch protection rule can name them, but a rule has to be created for that to mean
  anything; until then the merge decision is `Arm auto-merge` alone, which is why it
  reads the checks itself rather than trusting the platform to.
- **A stale pull request costs more than a fresh one.** Its head carries the workflow
  files of the day it was pushed, so a run against it tests an older `ci.yml`. Rebase
  before trusting a red or a green on a branch that has been open a while.
- **Only badge a workflow this repository still has.** A badge for a workflow file that
  does not exist on the default branch renders as `failure` forever — it is not a red
  build, it is a link to a file that is not there, on the page every visitor lands on
  first. The README carried one until #1470 for exactly that reason. `.github/workflows/`
  holds `ci.yml` and its dispatch-only companion `ci-watch.yml`; `.forgejo/workflows/`
  holds the archive.

## Reporting a problem with CI itself

Open an issue with the workflow run URL, and include:

```bash
# the runs for a branch or a commit, newest first
gh run list --repo jaylouisw/packetforge --limit 10

# why one run did what it did, including a job that never started
gh run view <run-id> --repo jaylouisw/packetforge --log
```

The run summary page is not enough on its own: a run that never started looks
identical to a run that is waiting for its `concurrency` group, and only the difference
tells you which bug you have.

## The automation token

`ci.yml` needs nothing but the run's own token. It declares `contents: read` and
`pull-requests: read` for the verification jobs. `Arm auto-merge` raises three:
`contents: write`, because a merge is a push to the base and `PUT .../update-branch` is
a write as well; `pull-requests: write`, for `gh pr merge` and the comment it posts
when it cannot; and `actions: write`, for the `ci.yml` dispatch that verifies a merge
made with the run's own token. There is no long-lived secret in the merge path, and a
missing token cannot fail a build: an unreadable answer from the API means "run the
job", never "stand it down".

There is one optional secret, **`PF_AUTOMERGE_TOKEN`** (*Settings → Secrets and
variables → Actions*), and it changes exactly one thing: a merge made with the run's own
token does not start the `push` run on `main`, because GitHub does not create workflow
runs for events authored by `GITHUB_TOKEN`. A PAT merges as a person, and that push run
happens. Without it the merge still happens and the job prints a `::notice::` saying
`main` has to be verified by dispatching `ci.yml` on the merge commit.

```yaml
env:
  GH_TOKEN: ${{ secrets.PF_AUTOMERGE_TOKEN || github.token }}
```

The archived `.forgejo/workflows/` files still read `FORGEJO_TOKEN` with the same
fallback shape; they are not wired to anything, and the name means nothing on GitHub.

### When a maintenance job goes red

A red ✗ on a pull request means "this change is broken". The rebase job failing means "the
automation could not do its housekeeping", which is not the contributor's problem and which they
cannot act on. So every failure path in the archived `pr-rebase.yml` printed a `::warning::` and
exited 0 — and `Arm auto-merge` copied that, which is the mistake #1610 names: a refusal printed
the same tick as a merge, so a queue that merged nothing looked healthy for a migration. The
outcomes are split now:

| situation | what happens |
|---|---|
| the head moved while the run was in flight | warns, exits green — the run for the new head decides |
| the pull request was closed or merged meanwhile | exits green, nothing left to arm |
| a merge of this pull request is already in flight — the forge answers `Merge already in progress` (#2058) | waits up to 20 s in ten polls for it to land on the head this run verified, and reports the merge the forge made: green. The identity decides the dispatch — a merge by `github-actions[bot]` starts no `push` run, so `ci.yml` is dispatched on `main`, while a push-capable identity's merge has already started that run (#2073) |
| that in-flight merge lands under a different head, or has not landed 20 s later | green and unarmed for the other head — its own run decides; **red**, with the API's answer, for the one that never landed |
| a check is not green, or a test leg has not reported | warns, exits green, unmerged |
| the head is green and conflicts with `main` — `mergeable_state: dirty` | **red**, with a comment naming the branch, the base and the rebase that clears it; no merge call is spent and nothing is written to the branch (#2170). `unknown` is not this case: it falls through to the merge call |
| the head is green and behind `main` | updates the branch, approves the held run its push started (falling back to a `ci.yml` dispatch), exits green |
| the branch cannot be updated, or is still behind after the update budget (two) | **red**, with the reason on the pull request |
| the merge call does not answer inside its own 30 s bound | the call is stopped rather than left to the job's five-minute kill, and a stopped merge is not a refusal of the change — it may have landed — so it is asked again, three attempts, each repeat first asking whether the merge it may have made is already there (`already_merged`): green if it is, **red** with `the merge call was still running after 30 s and was stopped` if none of the three answers (#2142) |
| `main` moved between the read that said `clean` and the merge call — `GraphQL: Base branch was modified. Review and try the merge again.` (#2249, #2255) | the state is read again, and that answer decides: `clean` means the refusal was a lock on the base, so the merge is asked again and lands — green; `behind` takes the update path above — green; `dirty` means the retry meets a real conflict — **red**, with the reason on the pull request. A base that moves on all three attempts ends in the same red. Four cases in `test/ci-merge-gate.test.js` pin all four answers |
| an `arm` or `merge` the step cannot answer by merging directly is refused, the in-flight case above excepted | **red**, with the API's answer on the pull request |
| no `PF_AUTOMERGE_TOKEN` | merges with the run's own token, dispatches `ci.yml` on `main`, says so in a `::notice::` |

The rule is the one the gate can defend: a green tick means the queue did what it set out to do.
Anything that stopped it is red, and it says why in the log, in a `::warning title=Auto-merge::`,
and as a comment on the pull request.

### Reading a failure when the logs are behind a login

Run logs on a public repository are public, so a red check is its own bug report: the
`::error title=` lines in `ci.yml` exist to make it one, and every check names the
thing that failed rather than printing a bare exit code. On a private repository (or a
fork whose runs are not visible to you) the log needs a session login, which is why the
`Arm auto-merge` job comments its reason on the pull request instead of trusting the log
to be readable — same reason the archived `pr-rebase.yml` posted its note as a comment.

## What runs, and why a device PR runs less of it

`Server smoke and Docker build` asks one question about itself before it builds: can
this diff change runtime behaviour? It diffs the pull request against its base with
`scripts/classify-change.js`, in the first step of the job that spends the answer. There
is no separate classifier job — there used to be, and it cost a runner slot on every run
to publish one API call's worth of answers that every consumer now asks for itself.

| the diff touches | `Test (Node 22/24)` and `Typecheck` | `Server smoke and Docker build` |
|---|---|---|
| only `devices/**/*.json`, `docs/*.md`, `research/*.json`, top-level `*.md` | two legs, one typecheck | skipped |
| anything else (scripts, tests, workflows, server, engine, web, config) | two legs, one typecheck | yes |

Only the last column differs, and that is deliberate: there is no such thing as a data-only
test leg.

`npm test` still runs for a data-only change, and on **both** Node versions: the diff
teaches the suite nothing, so cutting the matrix would buy speed with coverage the leg never had.
The `test22`/`test24` jobs carry that history in their own comment — a data-only `if:` that read
`matrix.node` was evaluated before the matrix existed, so every leg died about two seconds in (runs
1398, 1401, 1402), and a matrix built from an expression collapses to a single unnamed leg that
runs the suite once and reports it three times. Two versions, always. What the classifier still
saves is the job where the time actually goes: `Server smoke and Docker build` skips a
JSON-only diff entirely, up to ten minutes of a runner against roughly a minute for the suite. A
device spec cannot change how the server boots or whether the image builds.

The classifier is deliberately hostile to the "skip" answer (`scripts/classify-change.js`):

- an **empty** diff is a code change — nothing to inspect is not evidence of safety;
- an **unknown base sha** (shallow clone, force-push, new branch) is a code change;
- only `<vendor>/<model>.json` under `devices/` counts as data — `devices/registry.js` and
  `devices/cisco/README.md` do not;
- `test/`, `scripts/`, `.github/` and `.forgejo/` are never data, because those are the changes
  that can make CI lie about itself.

`test/classify-change.test.js` asserts each of those, including the mixed-diff case.

## Known issue: some pushes create no workflow runs at all

Observed on the Forgejo instance on 2026-11-09, unresolved there, and recorded because a
log nobody can read is not a report. On GitHub the same symptom has a documented cause —
see the last subsection. The measurement is kept because it is the reason `ci.yml`
prefers `PF_AUTOMERGE_TOKEN` for the merge and why a merge without a `push` run is not a
mystery any more.

### What happens

Pull requests opened and merged through the API, from a branch pushed over HTTPS with a
repository token, produce **no workflow runs and no task rows**. Not "queued forever", not
"started and failed" — nothing is created. The commit statuses on the pull request stay
`pending` for every check, because nothing ever reports them.

At the same time, pushes from another writer on the same repository, same account and same
two-runner host dispatch normally and finish in about a minute.

### What was ruled out

| hypothesis | how it was tested | result |
|---|---|---|
| runner starvation | `actions/tasks` during the window | **ruled out** — 0 waiting, 2 running, jobs starting within seconds |
| the concurrency group | runs from the same period on other branches | **ruled out** — they dispatch under the same group key |
| a multi-clause `if:` guard | reverted it in #1172 | **no change** — still nothing dispatched |
| data-only gating (`changes` job) | the probe PRs predate and postdate #1174 | **ruled out** — an empty-commit probe also produced nothing |
| pull-request `head` format | probe opened with `jaylouisw:branch` and without | **ruled out** — identical result |
| the workflow files themselves | identical files run fine for other branches | **ruled out** |
| only pull requests affected | checked the merge of #1175 to `main` | **no push run either** — so it is every event from this credential |
| token-authenticated pushes being skipped | `ssh -T forgejo` reports `Hi there, jaylouisw! ... key named jay-laptop` | **ruled out** — the pushes are over **SSH with a named user key**, not an HTTP token, and the key maps to the same account whose other pushes dispatch |

### What that leaves

The event is created for other writers and not for this one, on the same repository, with the
same workflow files and the same runners, over the same protocol as some of them.

**The obvious suspect was wrong.** The first version of this page blamed token-authenticated
pushes being skipped for recursion - every CI system has a version of that rule, and it would
explain a whole credential going silent. It was checked rather than assumed:

```
$ ssh -T forgejo
Hi there, jaylouisw! You've successfully authenticated with the key named jay-laptop, ...
```

The pushes are over **SSH with a named user key**, not an HTTP token, and the key maps to the same
account whose other pushes do dispatch. So the recursion rule does not apply here, and the
remaining suspects are narrower:

1. **A repository or user setting** that suppresses runs for this actor - testable only in the UI.
2. **Something about the branch itself** - worth trying: push a commit onto a branch that
   currently *does* produce runs, and see whether the new commit runs. That single test separates
   "this credential" from "these branches", and it is the next thing to try.

### How to confirm in one look

Open any affected pull request in the web UI and look at the checks list. Then open
*Actions → CI*:

- **no run row at all** → the event never created a run: settings or credential, not the workflow;
- **a run row stuck at "Queued"** → the runner label is wrong or the account is out of
  Actions minutes, not a workflow bug.

### The same symptom on GitHub, and its documented cause

On GitHub this shape is not a mystery: **a push made with `GITHUB_TOKEN` does not start a
workflow run.** Every Actions implementation has a recursion guard of that shape, and on
GitHub it is documented rather than discovered — which is why the archived Forgejo
instance's behaviour above was never explained while this one is.

Two consequences for this pipeline, and they are the reason the merge gate prefers a PAT:

- the `Arm auto-merge` job merges with whichever token it was given. With the run's own
  token the merge is authored by `github-actions[bot]`, so the `push` run on `main` does
  not start and the merge commit is unverified until somebody dispatches `ci.yml`;
- a push made by an automation using `GITHUB_TOKEN` (a bot commit, a scheduled job's
  write) does not trigger CI either. A push made by a person with their own credential
  does. `gh run list --commit <sha>` is how you tell the two apart in one look.

A red check is never the explanation for this: if nothing reports, nothing ran.
