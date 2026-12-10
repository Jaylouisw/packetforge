'use strict';

// #1610: the `Arm auto-merge` job reported success on every pull request and merged
// almost none of them. Two faults, each fatal on its own:
//
//   1. `gh pr merge --auto` is refused under the run's own GITHUB_TOKEN. The job treated
//      that as "auto-merge is off, merge now instead" - and the immediate merge is the
//      path that meets fault 2.
//   2. `main` requires branches to be up to date (`strict: true`). A pull request whose
//      base moved - which is nearly all of them, because the sibling loops push
//      continuously - is BLOCKED however green it is, `gh pr merge --squash` answers
//      "the head branch is not up to date", and the job warned, commented, and exited 0.
//
// A gate that cannot gate must not print the same tick as one that merged. So these tests
// run the real step from `.github/workflows/ci.yml` - extracted, not copied - against a
// stub `gh` that answers each of those refusals, and assert on what the step did and what
// it exited with. The sweep is over the *workflow file*, so a future edit that loses the
// update-branch path or turns a refusal green fails here rather than in the queue.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { jobBlocks, steps } = require('../scripts/check-ci-disk-hygiene');

const ROOT = path.join(__dirname, '..');
const NUMBER = '1608';
const HEAD = '6d6a0ec4aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

// CI runs these on ubuntu; a developer on Windows gets git-bash. A host with neither
// cannot execute a shell step, and skipping beats a false red.
const HAVE_BASH = (function () {
  const r = spawnSync('bash', ['-c', 'exit 0']);
  return r.status === 0;
})();

function armStep() {
  const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  const job = jobBlocks(yml).find(function (j) { return j.name === 'arm'; });
  assert.ok(job, 'ci.yml must still have the `arm` job');
  const step = steps(job.lines).find(function (s) {
    return /Merge once every check has reported green/.test(s.text);
  });
  assert.ok(step, 'the arm job must still have its merge step');
  const lines = step.text.split('\n');
  const at = lines.findIndex(function (l) { return /^\s+run:\s*\|/.test(l); });
  assert.notStrictEqual(at, -1, 'the merge step must carry a `run: |` block');
  const body = [];
  for (let i = at + 1; i < lines.length; i++) {
    if (lines[i].trim() === '') { body.push(''); continue; }
    if (!/^ {10}/.test(lines[i])) break;
    body.push(lines[i].slice(10));
  }
  assert.ok(body.some(function (l) { return /gh pr merge/.test(l); }), 'the extracted block looks empty');
  return body.join('\n');
}

// #2237: the merge this job makes is performed by `github-actions[bot]`, so the platform
// closes a linked `Fixes #N` issue *as* that identity - and the job's `permissions:` block is
// what that identity holds. It listed contents, pull-requests, checks, statuses and actions,
// and no `issues`: 33 of 120 merged pull requests carried a closing keyword, the platform
// linked every one of them (`closingIssuesReferences`), and not one issue was closed by it
// (docs/CI.md, *The close the platform does not make*). The scope is one line and its absence
// is silent, so the absence is what this test fails on rather than the presence.
test('the merging job carries the scope a linked issue is closed with', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  const job = jobBlocks(yml).find(function (j) { return j.name === 'arm'; });
  assert.ok(job, 'ci.yml must still have the `arm` job');
  const at = job.lines.findIndex(function (l) { return /^ {4}permissions:\s*$/.test(l); });
  assert.notStrictEqual(at, -1, 'the arm job must declare its own `permissions:` block');
  const block = [];
  for (let i = at + 1; i < job.lines.length; i++) {
    if (job.lines[i].trim() === '') continue;
    if (!/^ {6}\S/.test(job.lines[i])) break;
    block.push(job.lines[i]);
  }
  assert.ok(block.length > 0, "the arm job's permissions block reads empty");
  assert.match(block.join('\n'), /^ {6}issues: write$/m,
    'the arm job must hold `issues: write`: the platform closes a linked issue as the merger, ' +
    'and without the scope the `Fixes #N` it just merged closes nothing (#2237)');
});

const GREEN = JSON.stringify([
  { name: 'Test (Node 22)', state: 'SUCCESS', bucket: 'pass' },
  { name: 'Test (Node 24)', state: 'SUCCESS', bucket: 'pass' },
  { name: 'Typecheck', state: 'SUCCESS', bucket: 'pass' },
  { name: 'Server smoke and Docker build', state: 'SUCCESS', bucket: 'pass' },
  { name: 'Arm auto-merge', state: 'PENDING', bucket: 'pending' }
]);

const PENDING = JSON.stringify([
  { name: 'Test (Node 22)', state: 'PENDING', bucket: 'pending' },
  { name: 'Test (Node 24)', state: 'PENDING', bucket: 'pending' },
  { name: 'Typecheck', state: 'PENDING', bucket: 'pending' },
  { name: 'Arm auto-merge', state: 'PENDING', bucket: 'pending' }
]);

// Answers what `gh` answers on each of the four paths, and records every call.
const STUB = [
  '#!/bin/sh',
  'echo "$*" >> "$GH_LOG"',
  'cmd="$*"',
  'case "$cmd" in',
  '  *update-branch*)',
  '    if [ "${FAKE_UPDATE:-ok}" = "ok" ]; then echo "{\\"message\\":\\"Updating pull request branch.\\"}"; exit 0; fi',
  '    echo "X Pull request #${NUMBER} cannot be updated: merge conflict" >&2; exit 1 ;;',
  '  *"pr list"*) printf "%s" "${FAKE_PR_LIST:-}"; exit 0 ;;',
  '  *"pr comment"*) exit 0 ;;',
  '  *"pr checks"*) printf "%s" "$FAKE_CHECKS"; exit 0 ;;',
  '  *"pr merge"*)',
  '    case "$cmd" in',
  '      *--auto*)',
  '        case "${FAKE_AUTO:-refused}" in',
  '          allowed) echo squashed; exit 0 ;;',
  '          denied) echo "GraphQL: Resource not accessible by integration (mergePullRequest)" >&2; exit 1 ;;',
  '          *) echo "X Pull request #${NUMBER} is not mergeable: Auto-merge is not allowed" >&2; exit 1 ;;',
  '        esac ;;',
  '      *)',
  '        n=0; [ -f "$GH_LOG.merges" ] && n=$(cat "$GH_LOG.merges")',
  '        n=$((n + 1)); echo "$n" > "$GH_LOG.merges"',
  '        case "${FAKE_SQUASH:-ok}" in',
  '          ok) echo squashed; exit 0 ;;',
  '          behind) echo "X Pull request #${NUMBER} is not mergeable: the head branch is not up to date with the base branch" >&2; exit 1 ;;',
  '          basemoved) echo "GraphQL: Base branch was modified. Review and try the merge again." >&2; exit 1 ;;',
  '          basemoved-once) if [ "$n" -eq 1 ]; then echo "GraphQL: Base branch was modified. Review and try the merge again." >&2; exit 1; fi; echo squashed; exit 0 ;;',
  '          basemoved-conflict) if [ "$n" -eq 1 ]; then echo "GraphQL: Base branch was modified. Review and try the merge again." >&2; exit 1; fi; echo "X Pull request #${NUMBER} is not mergeable: merge conflict" >&2; exit 1 ;;',
  '          *) echo "X Pull request #${NUMBER} is not mergeable: merge conflict" >&2; exit 1 ;;',
  '        esac ;;',
  '    esac ;;',
  '  *"workflow run"*) echo dispatched; exit 0 ;;',
  '  *"repos/"*"pulls/"*)',
  '    case "$cmd" in',
  '      *"--jq .state"*) echo "${FAKE_STATE:-open}" ;;',
  '      *"--jq .head.sha"*) echo "${FAKE_HEAD:-$HEAD_SHA}" ;;',
  '      *draft*mergeable_state*) echo "${FAKE_DRAFT:-false},${FAKE_MERGE_STATE:-clean}" ;;',
  '      *mergeable_state*)',
  '        if [ -n "${FAKE_MERGE_STATE_2:-}" ]; then echo "$FAKE_MERGE_STATE_2"; else echo "${FAKE_MERGE_STATE:-clean}"; fi ;;',
  '      *) echo "{}" ;;',
  '    esac; exit 0 ;;',
  '  *) echo "fake gh: unhandled: $cmd" >&2; exit 97 ;;',
  'esac',
  ''
].join('\n');

function runStep(env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arm-gate-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'gh'), STUB);
  fs.chmodSync(path.join(bin, 'gh'), 0o755);
  const script = path.join(dir, 'step.sh');
  fs.writeFileSync(script, armStep());
  const log = path.join(dir, 'gh.log');
  fs.writeFileSync(log, '');
  const runner = path.join(dir, 'runner');
  fs.mkdirSync(runner);
  const r = spawnSync('bash', [script], {
    cwd: dir,
    encoding: 'utf8',
    env: Object.assign({}, process.env, {
      PATH: bin + path.delimiter + process.env.PATH,
      GH_LOG: log,
      GITHUB_REPOSITORY: 'jaylouisw/packetforge',
      NUMBER: NUMBER,
      HEAD_SHA: HEAD,
      RUNNER_TEMP: runner,
      HAVE_PAT: 'false',
      FAKE_STATE: 'open',
      FAKE_HEAD: HEAD,
      FAKE_MERGE_STATE: 'clean',
      FAKE_CHECKS: GREEN,
      FAKE_AUTO: 'refused',
      FAKE_SQUASH: 'ok',
      GITHUB_HEAD_REF: 'fix/1127-1732',
      DISPATCHED: 'false',
      MERGE_RETRY_SECONDS: '0',
      GH_TOKEN: 'stub'
    }, env)
  });
  return {
    status: r.status,
    out: (r.stdout || '') + (r.stderr || ''),
    calls: fs.readFileSync(log, 'utf8')
  };
}

function calls(result, pattern) {
  return result.calls.split('\n').filter(function (l) { return pattern.test(l); });
}

test('a green pull request that is behind its base is updated, not left for a human', { skip: !HAVE_BASH }, () => {
  // Every check green, the base moved: the old step tried `--squash`, was told the head
  // was not up to date, and exited 0. Nothing merged and nothing ran.
  const r = runStep({ FAKE_MERGE_STATE: 'behind', FAKE_SQUASH: 'behind' });
  assert.strictEqual(r.status, 0, 'updating the branch is progress, not a failure: ' + r.out);
  assert.strictEqual(calls(r, /update-branch/).length, 1,
    'the step must ask GitHub to update the branch when it is behind\n' + r.out);
  assert.strictEqual(calls(r, /pr merge/).length, 0,
    'a merge attempted before the update is the refusal this path exists to avoid\n' + r.out);
  assert.match(r.out, /updated it/i, 'the log has to say what happened: ' + r.out);
  // The push the update is made with is GITHUB_TOKEN's, and GitHub holds the run it starts
  // for an approval nobody gives (#1612: 46044715475, action_required, zero jobs). So the
  // new head is verified by a dispatch instead, and that run merges.
  assert.strictEqual(calls(r, /workflow run ci\.yml --repo \S+ --ref fix\/1127-1732/).length, 1,
    'the new head needs a run that is not held for approval\n' + r.out);
});

test('a refusal is not a green tick', { skip: !HAVE_BASH }, () => {
  // Green and up to date, and the merge is refused anyway - a conflict that appeared
  // between the checks and the merge, a protection rule this run cannot read. The step
  // used to warn, comment and exit 0: the tick that hid this for a whole migration.
  const r = runStep({ FAKE_MERGE_STATE: 'clean', FAKE_SQUASH: 'conflict' });
  assert.notStrictEqual(r.status, 0, 'a merge that did not happen must not report success\n' + r.out);
  assert.strictEqual(calls(r, /pr comment/).length, 1,
    'the reason still goes on the pull request, not only into the log\n' + r.out);
});

test('a stale clean verdict still recovers by updating the branch', { skip: !HAVE_BASH }, () => {
  // `mergeable_state` is computed asynchronously and lags a push; the squash then answers
  // "not up to date". That answer is checked for before it is treated as final.
  const r = runStep({ FAKE_MERGE_STATE: 'clean', FAKE_SQUASH: 'behind' });
  assert.strictEqual(r.status, 0, 'the fallback turned a refusal into progress: ' + r.out);
  assert.strictEqual(calls(r, /update-branch/).length, 1, 'the fallback must update the branch\n' + r.out);
});

test('a branch that cannot be updated goes red, with the reason on the pull request', { skip: !HAVE_BASH }, () => {
  const r = runStep({ FAKE_MERGE_STATE: 'behind', FAKE_UPDATE: 'conflict' });
  assert.notStrictEqual(r.status, 0, "an unupdatable branch is a person's problem, not a green tick\n" + r.out);
  assert.strictEqual(calls(r, /pr comment/).length, 1, 'and the comment says why\n' + r.out);
  assert.match(r.out, /cannot be updated|merge conflict/i, r.out);
});

test('a merge made with the run token asks for main to be verified', { skip: !HAVE_BASH }, () => {
  // GitHub starts no `push` run for a merge authored by GITHUB_TOKEN, so without a PAT the
  // new commit on main is the one commit nothing tested. An armed merge has the same
  // problem twice over: it lands after this step exits, so nothing here can follow it. The
  // merge is therefore made directly, and the step dispatches the matrix itself.
  const r = runStep({ FAKE_MERGE_STATE: 'clean', FAKE_SQUASH: 'ok' });
  assert.strictEqual(r.status, 0, r.out);
  assert.strictEqual(calls(r, /--squash --auto$/).length, 0,
    'nothing may arm a merge this step cannot see finish\n' + r.out);
  assert.strictEqual(calls(r, /--squash$/).length, 1, 'the merge is made directly instead\n' + r.out);
  assert.strictEqual(calls(r, /workflow run ci\.yml/).length, 1,
    'and main is verified afterwards, without needing a secret\n' + r.out);
});

test('a PAT that cannot arm still merges directly', { skip: !HAVE_BASH }, () => {
  // `GraphQL: Resource not accessible by integration (mergePullRequest)`: the wording the
  // job log of #1612 actually carried. It is not "auto-merge is not enabled", and the old
  // step did not recognise it - it refused, warned and exited 0 without ever trying.
  const r = runStep({ HAVE_PAT: 'true', FAKE_AUTO: 'denied', FAKE_MERGE_STATE: 'clean', FAKE_SQUASH: 'ok' });
  assert.strictEqual(r.status, 0, r.out);
  assert.strictEqual(calls(r, /--squash$/).length, 1,
    'a refused arm must still reach the direct merge\n' + r.out + '\nCALLS:\n' + r.calls);
  assert.match(r.out, /merged 6d6a0ec4/, r.out);
});

test('with a PAT the merge is armed and the matrix is not dispatched twice', { skip: !HAVE_BASH }, () => {
  const r = runStep({ HAVE_PAT: 'true', FAKE_AUTO: 'allowed' });
  assert.strictEqual(r.status, 0, r.out);
  assert.strictEqual(calls(r, /pr merge .*--auto/).length, 1, 'it must arm first\n' + r.out);
  assert.strictEqual(calls(r, /workflow run/).length, 0,
    'an armed merge has not happened yet, and its own push run verifies main\n' + r.out);
});

test('checks that have not reported are still not merged', { skip: !HAVE_BASH }, () => {
  const r = runStep({ FAKE_CHECKS: PENDING });
  assert.strictEqual(r.status, 0, r.out);
  assert.strictEqual(calls(r, /pr merge/).length, 0, 'nothing merges before the checks report\n' + r.out);
  assert.strictEqual(calls(r, /update-branch/).length, 0, 'and there is nothing to update yet\n' + r.out);
});

test('a head that moved while the run was in flight is left to its own run', { skip: !HAVE_BASH }, () => {
  const r = runStep({ FAKE_HEAD: 'ffffffffffffffffffffffffffffffffffffffff' });
  assert.strictEqual(r.status, 0, r.out);
  assert.strictEqual(calls(r, /pr merge/).length, 0, r.out);
});

test('a merged or closed pull request is stood down', { skip: !HAVE_BASH }, () => {
  const r = runStep({ FAKE_STATE: 'closed' });
  assert.strictEqual(r.status, 0, r.out);
  assert.strictEqual(calls(r, /pr merge/).length, 0, r.out);
});

test('a dispatch on a pull request branch finds its pull request and merges it', { skip: !HAVE_BASH }, () => {
  // The run the behind path dispatches carries no pull request of its own; it is the same
  // matrix on the same head, so the arm step has to find the PR by branch or the update it
  // just made would be verified by a run that refuses to act on the result.
  const r = runStep({ NUMBER: '', DISPATCHED: 'true', FAKE_PR_LIST: NUMBER });
  assert.strictEqual(r.status, 0, r.out);
  assert.strictEqual(calls(r, /pr list/).length, 1, 'it must resolve the request by branch\n' + r.out);
  assert.strictEqual(calls(r, /--squash --auto$/).length, 0,
    'an armed merge happens after this step exits, so its own commit on main can never be dispatched\n' + r.out);
  assert.strictEqual(calls(r, /--squash$/).length, 1, 'the merge is made directly instead\n' + r.out);
  assert.match(r.out, /this dispatch is for #1608/, r.out);
});

test('a dispatch on main has no pull request and stands down', { skip: !HAVE_BASH }, () => {
  const r = runStep({ NUMBER: '', DISPATCHED: 'true', FAKE_PR_LIST: '' });
  assert.strictEqual(r.status, 0, r.out);
  assert.strictEqual(calls(r, /pr merge/).length, 0, r.out);
  assert.match(r.out, /nothing to merge/, r.out);
});

test('a dispatched run does not update the branch a second time', { skip: !HAVE_BASH }, () => {
  // One update, one advertised dispatch. A dispatch that finds the branch behind again
  // must say so and stop: the alternative is a run that updates and a run that verifies,
  // forever, with nobody approving either.
  const r = runStep({ NUMBER: '', DISPATCHED: 'true', FAKE_PR_LIST: NUMBER, FAKE_MERGE_STATE: 'behind' });
  assert.notStrictEqual(r.status, 0, 'the second update is a person\'s decision\n' + r.out);
  assert.strictEqual(calls(r, /update-branch/).length, 0, r.out);
  assert.match(r.out, /PF_AUTOMERGE_TOKEN/, 'the refusal has to name the way out: ' + r.out);
});

// #2249 / #2255: `GraphQL: Base branch was modified. Review and try the merge again.` is the
// forge's optimistic check on the base, not a verdict on the change. #2255 gave it a predicate
// (`base_moved`) and reopened the retry the comment above the merge call describes - and its
// commit message said four cases pinned it, while the diff was `ci.yml` only and this file was
// still at 13. These are those four: the state is read again after the refusal, and the answer
// to that second read is what decides. Without them a regression in `base_moved` reintroduces
// exactly the fault it fixes - a green head reddened by a base that moved under the call - and
// nothing here fails.
test('a base that moved under the merge is read again, and a still-clean head is merged', { skip: !HAVE_BASH }, () => {
  // The measured instance (#2248, run 48497597122): every check green, the merge answered
  // `Base branch was modified`, main had advanced one second earlier, and the same call
  // succeeded on the retry. One refusal, one comment on the pull request, exit 1 - for a
  // change that was already on main.
  const r = runStep({ FAKE_SQUASH: 'basemoved-once' });
  assert.strictEqual(r.status, 0, 'a base that moved is not a refusal of the change: ' + r.out);
  assert.strictEqual(calls(r, /pr merge/).length, 2,
    'the merge must be asked again after the state is re-read\n' + r.out + '\nCALLS:\n' + r.calls);
  assert.strictEqual(calls(r, /pr comment/).length, 0,
    'nothing goes on the pull request for a merge that went through\n' + r.out);
  assert.match(r.out, /merged 6d6a0ec4/, 'the log has to report the merge it made: ' + r.out);
  assert.match(r.out, /still clean against main/, 'and name why it asked again: ' + r.out);
});

test('a base that moved and left the head behind goes down the update path', { skip: !HAVE_BASH }, () => {
  // The second read says `behind`: the base is not only locked, it has moved past this head.
  // That is the update path, not a retry - a fresh base, a new head, a run that verifies it.
  const r = runStep({ FAKE_SQUASH: 'basemoved-once', FAKE_MERGE_STATE_2: 'behind' });
  assert.strictEqual(r.status, 0, 'updating the branch is progress: ' + r.out);
  assert.match(r.out, /is behind main now/, 'the step has to say the base moved past the head: ' + r.out);
  assert.strictEqual(calls(r, /update-branch/).length, 1, 'and update it\n' + r.out);
  assert.strictEqual(calls(r, /workflow run ci\.yml/).length, 1,
    'the new head needs its own run\n' + r.out);
  assert.strictEqual(calls(r, /pr comment/).length, 0, 'no comment for a branch it fixed: ' + r.out);
});

test('a base that moved and now conflicts is a verdict, and goes red with the reason', { skip: !HAVE_BASH }, () => {
  // The second read says `dirty`: the retry is honest to make, and the conflict it meets is a
  // verdict. What must not happen is the conflict being read as the lock and retried forever.
  const r = runStep({ FAKE_SQUASH: 'basemoved-conflict', FAKE_MERGE_STATE_2: 'dirty' });
  assert.notStrictEqual(r.status, 0, "a conflict is a person's problem, not a green tick\n" + r.out);
  assert.match(r.out, /now conflicts with 6d6a0ec4/, 'the step has to name the conflict it found: ' + r.out);
  assert.strictEqual(calls(r, /pr merge/).length, 2,
    'one retry against the new base, then the refusal is final\n' + r.out + '\nCALLS:\n' + r.calls);
  assert.strictEqual(calls(r, /pr comment/).length, 1, 'the reason still goes on the pull request\n' + r.out);
  assert.strictEqual(calls(r, /update-branch/).length, 0,
    'a conflicting head cannot be updated, so it must not be tried\n' + r.out);
});

test('a base that keeps moving is refused after MERGE_ATTEMPTS, not retried forever', { skip: !HAVE_BASH }, () => {
  const r = runStep({ FAKE_SQUASH: 'basemoved' });
  assert.notStrictEqual(r.status, 0, 'a merge that never happened is not a green tick\n' + r.out);
  assert.strictEqual(calls(r, /pr merge/).length, 3,
    'three attempts and no more (MERGE_ATTEMPTS defaults to 3)\n' + r.out + '\nCALLS:\n' + r.calls);
  assert.strictEqual(calls(r, /pr comment/).length, 1, 'and the last refusal goes on the pull request\n' + r.out);
  assert.match(r.out, /asked again/, r.out);
});
