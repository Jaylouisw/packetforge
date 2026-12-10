# Contributing to PacketForge

Thanks for helping out. PacketForge is built to be easy to extend — adding a piece
of hardware is a single JSON file with **no code changes**. This guide covers the
common paths.

## One door

PacketForge is developed in the open on **GitHub**, at
<https://github.com/jaylouisw/packetforge>. Clone it, browse the history, open an issue, open a pull
request — all of it happens there, and there is no second account to create anywhere.

| You want to | Do it |
|---|---|
| Read the code, browse history, download a release | <https://github.com/jaylouisw/packetforge> |
| Open an issue or a device request | <https://github.com/jaylouisw/packetforge/issues> |
| Send a fix or a new device | Fork and open a pull request |
| Watch CI | <https://github.com/jaylouisw/packetforge/actions> |

Until 2026-11-27 the project ran on its own Forgejo instance. That instance is kept as a **read-only
archive**: it holds the commits, issues and pull requests from the months the project spent there,
and nothing new is merged into it. If you find a link to it, it is an old link —
`docs/MIRRORING.md` records the move and what the archive is still good for.

Every contributor works the same way: fork, branch, pull request, CI, review, merge. A pull request
that answers an issue opens its body with `Fixes #N`, and GitHub closes the issue when it merges —
which it only started doing on 2026-12-10, once the merging job held `issues: write`
(`docs/CI.md`, *The close the platform does not make*). A device request whose device lands in a
later pull request has no keyword pointing at it, and is closed by hand.

## Ways to contribute

- **Add a hardware model** — the most common contribution (see below).
- **Fix a bug** in the engine, CLI, server, or web UI.
- **Improve documentation**.
- **Report a bug or request a device** via an issue.

## Ground rules

- Behave per the [Code of Conduct](CODE_OF_CONDUCT.md).
- One logical change per pull request.
- Keep the project **zero-dependency** — do not add npm packages without a strong
  reason and a discussion in the issue first.
- All checks must pass before merge (CI runs them automatically — what each one
  does, and what a red one means, is in [docs/CI.md](docs/CI.md)
- [docs/MAINTAINING.md](docs/MAINTAINING.md) - how a vendor gets from request to reviewed spec, and which source to trust).
- [docs/RESOLUTIONS.md](docs/RESOLUTIONS.md) - how a device request is resolved, and the one close this project does not use.
- [docs/DEVICE_SCHEMA.md](docs/DEVICE_SCHEMA.md) - every field a spec may use, and what the importer refuses
- [docs/BUG_REPORTS.md](docs/BUG_REPORTS.md) - what the app fills in for you, and the two things only you can write

## Development setup

There is no install step and no build step:

```bash
git clone https://github.com/jaylouisw/packetforge.git
cd packetforge
node server/index.js        # UI + JSON API on http://localhost:8000
```

Run the checks locally before submitting:

```bash
npm run syntax                    # syntax-check every JS and TS file
npm run test:engine               # engine tests
npm run test:cli                  # CLI tests
npm run examples                  # rebuild + verify the example labs
# or simply:
npm test
```

## Adding a hardware model

The catalog is pure JSON. Adding a model = adding one file:

1. Create `devices/<vendor>/<model>.json`.
2. Fill in the fields (schema in [docs/DEVICE_REGISTRY.md](docs/DEVICE_REGISTRY.md)).
3. Run `npm test` and `npm run syntax`.
4. Open a pull request.

Before adding a model, it is worth asking whether it is already here under a different spelling —
`node scripts/sweep-device-requests.js --limit 700` answers that against the live request queue,
and [docs/DEVICE_REQUEST_SWEEP.md](docs/DEVICE_REQUEST_SWEEP.md) explains what its guards do and
why each one exists.

Minimal example:

```json
{
  "vendor": "acme",
  "model": "AC-R9000",
  "label": "ACME Router 9000",
  "category": "router",
  "description": "Fictional 8-port gigabit router.",
  "capabilities": ["l3-forward", "cli", "nat", "dhcp-server"],
  "interfaces": [
    { "name": "eth0", "type": "ethernet", "speed": "1G" },
    { "name": "eth1", "type": "ethernet", "speed": "1G" }
  ],
  "icon": "router",
  "color": "#ff6600"
}
```

### Datasheet accuracy is mandatory

Port counts, speeds, and capabilities must match the manufacturer's datasheet.
Enumerate the **full** physical port complement — a "24-port switch" is almost
always 24×RJ45 **plus** 2–4×SFP(+). The headline number hides the uplinks. Never
model a representative subset; the project verifies specs against the datasheet.

### Categories and capabilities

- `category` is one of: `router, switch, l3-switch, firewall, ont, host, server,
  wireless, ptp, cloud`.
- `capabilities` are one or more of: `host, l2-forward, l3-forward, cli,
  dhcp-server, dhcp-client, nat, firewall, wireless, http-server`.

Adding a **new** category is a three-file change (`devices/registry.js`,
`web/app.js`, `web/canvas.js`) — call it out in the PR rather than doing it silently.

## Code style

- CommonJS modules, `'use strict';` at the top.
- 2-space indentation, single quotes, semicolons.
- Prefer plain functions and `Map`/`Set` over clever one-liners — the engine is
  meant to be read by students.

## Commit messages

Use a plain imperative subject line, e.g.:

- `Add airFiber 5XHD radio`
- `Fix CRS326-24G port count`
- `Add PTP radio category`

No trailing period, no scope prefixes.

### What a pull request body closes

The tracker read a close keyword followed by an issue number — `close`, `closes`, `closed`, `fix`,
`fixes`, `fixed`, `resolve`, `resolves`, `resolved` — anywhere in a pull request's body, and it did
not read the sentence around it. A sentence disclaiming the close, with the keyword and the number
adjacent, closed the issue. So did a heading asking what *would* close it. Both shapes shipped on
2026-11-17 and closed two device requests that had nothing built behind them. That parser is the
archive's in one respect only: GitHub reads the same keyword, ignores the sentence around it and
closes the issue too, but only while the job that merges holds `issues: write` — for 33 merges it
did not, and the branch protection that does the merge is not where anybody would look (`docs/CI.md`,
*The close the platform does not make*). The rest of this section stands unchanged: a keyword beside
a disclaimed request still names the wrong issue the moment anything reads it.

When the work records evidence and the issue must stay open, write `Refs #N`, and keep the number
away from those nine words everywhere else in the body — including headings, tables and quoted
issue comments. `scripts/check-closed-issues.js` reports a close that contradicts
`research/open-device-requests.json`, but only after it has happened; nothing prevents it.

## Review process

1. A maintainer reviews the PR.
2. CI must be green (tests, syntax check, example-lab build). [docs/CI.md](docs/CI.md)
   lists the four checks and how to run each of them locally.
3. For device additions, the maintainer cross-checks the datasheet.

Thank you for contributing!

## Exemptions have to be claimed

An invariant is only as strong as the classes of hardware it actually checks. Three separate bugs
in this repository came from the same sentence — a `continue` that quietly removed a group of ports
from a check because they were "special":

```js
if (isConsoleOnly(i.hardware)) continue;   // 163 console ports, each claiming a gigabit (#979)
if (!i.hardware.media.length) continue;    //  84 coax ports that could not be cabled at all (#1039)
const top = Math.max.apply(null, caps);    //  NaN for caps written "10G", so nothing was compared (#993)
```

Each was defensible on the day it was written, each had a comment explaining why, and none of them
appeared in the backlog. `test/skip-audit.test.js` now reads the test sources and requires every
skip that decides *a piece of hardware is outside a check* — by its type, its prose, its class or
its media — to carry one of:

```js
// #1234 - the issue that tracks this exemption, if it is a gap
if (isConsoleOnly(hw)) continue;

// not an exemption: this loop is looking for something that is not there
if (!spec) continue;

// A deliberate exemption: a device describing both PoE-in and PoE-out is a passthrough.
if (POE_IN.test(desc) && POE_OUT.test(desc)) continue;
```

The audit does not judge whether an exemption is *correct* — only that it is claimed, tracked and
findable. If you are adding a rule and a class of devices fails it, that is a decision about the
catalogue: either fix the devices, or open an issue and reference it.

## The Node floor is real, and it is 22.18

CI runs the suite on Node 22 and 24. The floor is **22.18**, and `package.json` declares exactly
that, because 22.18 is where Node runs a `.ts` file directly — no build step, no loader, no flag.
The repository writes TypeScript now ([`docs/TYPESCRIPT.md`](docs/TYPESCRIPT.md)), so a leg older
than that cannot execute a single converted script or suite: it fails on the first type annotation
with `SyntaxError: Missing initializer in const declaration`. Node 18 and 20 were dropped from the
matrix for that reason and not to save runner time.

If you develop on something newer, `npm test` can be green locally and the Node 22 leg can fail
twenty minutes later, which reads like a flaky runner rather than "you used a Node 24 API".
`scripts/check-node-surface.js` closes part of that gap statically, so it needs no second
interpreter installed:

```
node scripts/check-node-surface.js          # fails on any post-18 API
node scripts/check-node-surface.js --list   # what is banned, and what to write instead
```

It is deliberately more conservative than the floor: it still bans everything newer than Node 18,
so what it passes is safe on 22, and it was not loosened when the floor moved. It runs in CI as a
step of every matrix leg, ahead of the suite, so the leg that would have failed names the API
instead of failing somewhere inside `npm test`.

The rest of the rule — every new file is `.ts`, `any` appears nowhere, and a legacy `.js` file is
converted when it is touched rather than in a sweep — is in [`docs/TYPESCRIPT.md`](docs/TYPESCRIPT.md).
`npm run typecheck` is the whole toolchain: `tsc --noEmit`, then the scan that bans `any`.
