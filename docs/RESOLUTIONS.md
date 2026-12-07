Never resolve a device request by declaring it impossible

A device that cannot be modelled *yet* is still a real device that a real person asked for. Closing
that request deletes the interest and throws away the evidence that someone wanted it, in exchange
for a tidier backlog - a bad trade, and one this document previously encouraged.

The rule, in the place a maintainer will look for it: **no request is closed as unbuildable, not a
packet device, or impossible.** It is either in the catalogue, or it stays open with the exact thing
that is missing written down.

Three cases that used to end in a close, and what happens instead:

- **No conventional port count** - optical transport hides its ports behind a card complement; the
  answer is a *stated* configuration in the label (`OptiXtrans E6616 (14x B1LDCD)`, `OptiXtrans E6608
  (6x B1LDCD, DC chassis)`), not a refusal. Same for a modular chassis and for a licence-gated SKU.
- **No Ethernet ports at all** - an RF radio, a mesh extender, a cellular modem. These are still
  devices on a packet lab's bench, and "it has no Ethernet port" is a fact about the box, not a
  reason to forget the request.
- **Source unreachable today** - the issue keeps the note about which table was missing and where
  the search stopped, so the next attempt starts where this one ended.

When a request does close, it is because the catalogue answers it - and the comment names the file
that does. That is the only close this project uses for a device request.

## How a bad close gets caught

Nothing checked a closure against the catalogue until six requests had been closed as impossible
while their devices were already in `devices/`. The sweeper only looks at **open** issues, so a
close - right or wrong - leaves every automated view at once.

`scripts/check-closed-issues.js` reads the other side of the ledger: closed requests matched against
the catalogue, with the closing comments checked for the file they name. It prints four counts —
answered with evidence, possibly answered with none, closed while still listed in
`research/open-device-requests.json`, and nothing in the catalogue — and lists the two middle
groups, because those are the shapes a wrong close has. The third is the sharper one: that file is
this project's own record of the requests the vendor will not let us model, so a close there
contradicts the ledger instead of answering it. Two requests, #742 and #743, closed that way on
2026-11-17 with nothing built — the tracker reads a close keyword followed by a number anywhere in a
pull request body, so a sentence disclaiming the close and a heading naming what *would* close the
issue were both executed as instructions to close it. The audit reads the closed list
most-recently-updated first for the same reason: the tracker's default order is by issue number, and
a close on an old request sits a thousand rows below any practical window. It never reopens, closes
or fails a build: it is a report. Nothing runs it on its own any more. The workflow that fired on
every push to `main` - `.forgejo/workflows/closed-audit.yml` - went into the archive with the move
back to GitHub and has not been ported, so until it is the audit is a line somebody runs by hand:
`FORGEJO_TOKEN=... node scripts/check-closed-issues.js`. Its API base is the archive's by
default, which is right: the pre-move closed history exists only there (`docs/MIRRORING.md`).
`docs/CI.md` files that workflow beside `auto-rebase`, `pr-rebase`, `close-merged-issues`,
`main-health` and `wiki-sync` under *Known gaps*: "The Forgejo-only workflows do not run at
all." `CONTRIBUTING.md` says the same thing from the other side - the script "reports a close
that contradicts `research/open-device-requests.json`, but only after it has happened; nothing
prevents it".

A close whose comment names no file is not automatically wrong. It is *uncheckable*, which for the
next person is the same thing.
