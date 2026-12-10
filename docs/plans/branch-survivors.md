# Plan: 77 heads no predicate can judge - the branch residue the merge setting cannot reach

Status: forward plan, no code. Re-measures and rewrites **#2119**: at this tree the growth has stopped, the
seven heads it names are gone, and the one-line substitute it proposes would delete **none** of what
remains. Measured 2026-12-10 18:37-18:55 GMT on `cf5355ec` (then `b043420b`), against the GitHub API,
604 merged pull requests and `git ls-remote`. No file under `docs/plans/` covered this before; three plans
(`poe-not-in-the-payload.md:6`, `show-logging.md:5,:120`, `port-channel-block.md`) name #2119 only to
declare it out of scope.

## What exists today

| fact | evidence |
|---|---|
| the repository deletes a head on merge, by setting rather than by workflow | `gh api repos/jaylouisw/packetforge` -> `delete_branch_on_merge: true`; `ci.yml` merges with `gh pr merge ... --squash` `:2082`, `:2116` and contains **no** `--delete-branch` (`grep -c delete-branch` = 0) |
| and it works: **603 of 604** merged PRs' heads no longer exist | join of `/pulls?state=closed` (604 merged, 2026-11-08 -> 2026-12-10) against `git ls-remote --heads`; the single survivor is `rev/1210-1742`, merged 18:45:11Z, eight minutes before the read |
| the seven heads #2119 lists are all deleted | `catalogue/1209-0652`, `catalogue/1209-0822`, `ci/1209-0627`, `docs/1209-0847`, `docs/1209-0947`, `plan/1209-0637`, `plan/1209-0937` -> 0 refs each |
| **77** heads besides `main` remain, oldest 32 days | `git ls-remote --heads origin`; `fix/contributing-exemption`, `fix/stale-github-urls`, `gh/1438`, `gh/1442` all at 2026-11-08 |
| none of the 77 has a merged PR, so none is residue the setting was meant to catch | 46 have no GitHub PR at all (43 Nov, 3 Dec), 30 have a PR GitHub closed **unmerged**, 1 has an open PR (#2302, merged mid-measurement) |
| `git cherry`, the predicate #2119 proposes, finds **0** patch-equivalent heads | the loop over all 77 prints no zero-`+` head; the proposal would shrink the backlog by nothing |
| and patch-id is unsound in both directions | `git cherry origin/main origin/ci/1208-0228` prints `+` for a **one-commit** head whose PR #1958 is closed; and PR numbers collide across the move - main's `(#2134)` is a 2026-11-19 commit, GitHub's #2134 is 2026-12-09 |
| no file states who deletes a branch | `AGENTS.md:25` says "One issue, one branch, one PR" and stops; `docs/CI.md:23-26` lists the workflows and no lifecycle; `grep -rn "ancestry-merged"` finds only the three plan docs above |

By stream the survivors are 17 `fix/`, 12 `rev/`, 7 `catalogue/`, 5 `ci/`, 4 `docs/`, 2 `plan/`, 6 `land-all*`,
and the rest named by hand (`devices/*`, `feat/*`, `gh/*`, `build/ts-gates`).

## What is missing, ranked

1. **The rule, written down.** The lifecycle is a repository setting nobody can read from the tree, so the
   rule is re-derived every few days and keeps coming out wrong. A worker cannot tell a disposable head from
   a live one by looking at `origin`.
2. **A census anyone can run.** This measurement took joins across `/pulls`, `ls-remote`, `git cherry` and
   the log; a plan should not be the only place the answer exists.
3. **An adjudication for the 46 pre-move heads.** Their PRs lived on the Forgejo archive - which this stream
   may not read - so GitHub holds no record of whether the work landed. This is the class where deleting
   blind could discard work.
4. **The 30 closed-unmerged heads.** Some are superseded (`rev/*` re-files an issue rather than landing a
   fix); at least one is not: `rev/1210-0213` adds `test/acl-entry-not-restored.test.js` (236 lines,
   `engine/topology.js` and nine more files), and that path does not exist on `main`.
5. **A guard against a sweep that is faster than `git worktree list`.** The Dec-9 census already had to
   exclude two parked loop heads (`docs/1209-1447`, `plan/1209-1237`); `rev/1210-1742` held the only open PR
   when today's read began.

## Ordered steps

1. **S** - Write the lifecycle where a worker will read it: two sentences in `AGENTS.md`'s "The working loop"
   after `:25` (a merged head is deleted for you; never delete a head you did not push), and one sentence in
   `docs/CI.md`'s *Merging* section naming the setting as the deleter. Docs only.
2. **S** - `scripts/branch-survivors.js`: read-only, no network beyond `git ls-remote`, one line per head -
   `date`, `pr` (`none` / `#N open` / `#N closed-unmerged`), `added-files-missing-on-main`,
   `worktree-parked`, and a **class**, never a verdict. Exit 0 whether or not anything is found.
3. **S** - Close #2119 down to the sentence that survives (77 heads, none mergeable residue) and open the
   backlog as its own issue carrying step 2's first table. The growth half of #2119 is answered by the
   setting; leaving it open keeps inviting the `git cherry` one-liner, which is a no-op here.
4. **M** - The 30 closed-unmerged heads: per-head verdict *superseded* or *lost*, read from the branch's own
   diff. File an issue for anything holding a file `main` lacks (starting with `rev/1210-0213`); delete the
   rest. **needs Jay's approval** - deletion is irreversible.
5. **M** - The 46 PR-less heads, 43 of them pre-move: same treatment in date order, oldest first, one group
   per stream. **needs Jay's approval** for the same reason.

## Test strategy

There is nothing to unit-test: the deliverable is a decision. Step 2's script is the only executable, and
its test is a fixture tree plus the exit code; the real gate is the printed table, a literal list of refs,
and `git worktree list` showing none of them checked out before anything is deleted. Every deletion goes
through one command, recorded in the issue with its `gh api -X DELETE repos/.../git/refs/heads/<branch>` line.

## Risks

- **Deleting live work.** Loops park worktrees on their own heads; a remote sweep cannot see them. Step 2
  must print the parked flag and steps 4-5 must require it clear.
- **Trusting a predicate.** Ancestry (dead at squash), `git cherry` (0/77, and a false `+` on a closed head),
  PR-number-in-log (collides across the move), added-file-existence
  (`fix/enable-required-and-empty-pipe-help` reports 946 "missing" added files because its base predates a
  tree reshuffle). All four are recorded here so none is re-proposed as *the* answer.
- **Scope at the archive.** What the Forgejo PRs say is deliberately not read; that is why step 5 is an
  adjudication and not a script.

## Deliberately left out

Any sweeper workflow or scheduled deletion job: the setting already covers the only case a workflow could
safely automate, and the rest is exactly what steps 4-5 gate behind Jay's approval. Also left out: the
Forgejo archive's PR state, and whether a branch should carry a retention period - that is a policy answer,
not a measurement.

## Issues

- **#2119** - re-measured here; its growth claim and its `git cherry` substitute are both dead. Steps 1-3
  close it; steps 4-5 are the backlog it leaves.
- **#2302** (merged 18:45 while this was measured) closed #2298's next-hop slot, so the erase-door plan
  `no-object-surplus-word.md` now has no open successor.
