# Plan: a cable has a medium, a length and a reach, and the console prints none of the three

Status: forward plan, no code. Measured on `379cdbed`, 2026-12-08. Closes no open issue - the queue holds one
request (#1942, `no ipv6 address <addr>/<len>`), unrelated. Steps 1-3 print facts the model already holds and move
no verdict; step 4 is a wording fix. All four are S.

## What exists today

| fact | evidence |
|---|---|
| a link carries `mediaId`, `lengthM`, `speedMbps`, `patchCord`, `negotiationFailed`, `state` | `addLink()` `engine/topology.js:677`; `setLinkLength()` `:694-718` |
| the medium table carries a name, a rated reach, a wavelength and a connector | `MEDIA['10gbase-lr']` `engine/media.js:172` - `10GBASE-LR`, `maxRangeM: 10000`, `1310 nm`, `lc` |
| validation prices the length against that reach | `W_DISTANCE` `engine/validation.js:870-878`; `W_COPPER_LONGRUN` `:880-886` |
| what the console prints of a cable | `_links()` `engine/cli.js:6670-6676`: id, `<a> <-> <b>`, state - three of six |
| what the port block prints | `engine/cli.js:9610-9662`: `<name> (<type>, <speed>), MAC`, status, ip, ipv6, peer, speed/duplex, switchport, counters. No cage, no medium, no length |
| the refusal that promises otherwise | `show interfaces transceiver` answers "The cage and its optics are in `show interfaces <port>`" `engine/cli.js:948` |
| `links` is the one table here that ignores the file's own cell rule | rule and helper `tableCell()` `engine/cli.js:105-112`, obeyed by the convergence table via `width()` `:6586-6593`; `_links()` uses raw `pad()` with a fixed 59 |
| how many sockets this is about | 9,268 optical-cage ports across 1,031 of 2,358 models (every spec expanded through `Topology`); `isOpticalCage()` `engine/media.js:419-422` already answers which |

Measured on two Arista 7280SR-48C6 boxes joined SFP+ to SFP+, `10gbase-lr`, `lengthM: 40000`:

```
Ethernet1 (ethernet, 10G), MAC 0200.0000.0000
  status: up, protocol: up
  ip: unassigned
  peer: d2/Ethernet2
  speed: 10Gb/s (auto), duplex: full
  switchport: access VLAN 1
```

The socket is an LC cage running 1310 nm single-mode over 40 km, and the block says `ethernet`. The same lab's
`links` table reads `...Ethernet2up` - the state glued to the endpoint - because the default device name is
`<label>-<id>` and overflows the fixed 59-wide column on most of the catalogue. Validation knows the run is four
times the optic's reach (`40000 m exceeds the 10000 m reach of 10GBASE-LR`), but that is a warning in the browser's
issue list and nowhere in the console.

## What is missing, ranked

1. **A port block cannot say what socket it is.** Fibre, copper, a cage and a combo port all print `ethernet`. The
   one view an operator opens first is silent about the half of the port that decides what cable fits.
2. **`links` prints half a cable, and overflows on the other half.** Medium, length, patch cord and negotiated rate
   are dropped; the endpoint column is the only fixed width in the file that is not derived.
3. **The reach verdict is a warning object, never a sentence.** The console can print `speed: 10Gb/s (auto)` about a
   link that will carry nothing.
4. Not in this plan: the optic part and its Rx/Tx power - no port carries either (see "left out").

## Steps

**1. `links` says what the cable is (S).** Add `Medium` (medium name, or `-`) and `Length` (`40000 m`, or `-`)
columns, and derive every width with the file's `width()` idiom (`:6588-6593`) so a long device name widens its
column instead of running into the next one. `test/link-state.test.js:320` only asserts the header, so nothing
breaks; add a case with a 40 km fibre link and a long default name, asserting no state cell is glued to an endpoint
and that each row's medium is that link's `mediaId`.

**2. `show interfaces <port>` names the cage and the medium (S).** One line, printed only when
`mediaLib.isOpticalCage(iface.cage)`: `media: SFP+ cage, 10GBASE-LR (LC, 1310 nm, rated 10 km)`. Cabled, the name,
wavelength and reach come from `MEDIA[link.mediaId]`; uncabled, the cage alone, because no port carries an installed
optic (`grep -rn opticPart engine/` is empty) and inventing one would be a claim. Copper cages print nothing, so
every existing block stays byte-identical.

**3. The reach sentence, from one helper (S).** `reachVerdict(mediaId, lengthM)` in `engine/media.js`, returning
`{ lengthM, ratedM, over, sentence }`; `W_DISTANCE` (`validation.js:875`) takes its message from it and the port
block prints the same sentence, so the console and the issue list cannot disagree. Guard with an agreement test over
the medium table: for every medium and a length either side of its reach, the printed sentence and the warning's
presence match.

**4. The signpost stops lying (S).** `INTERFACES_VIEW_KEYWORDS.transceiver` (`cli.js:948`) says the cage is in
`show interfaces <port>`; after step 2 that is true for the cage and the medium and stays untrue for the part, so
the sentence names the cage and the medium and drops "its optics". `test/show-interfaces-view-keywords.test.js`
already runs every command the table points at.

## Risks and tests

- **Byte-exact guards.** `test/report-sweep.test.js:63`, `test/replay-identical.test.js:177` and the
  counters-agreement suite read whole blocks. Step 2 must stay conditional on an optical cage and absent when the
  port has no cable; an unconditional line breaks five sweeps at once.
- **A medium name is not a part.** `10GBASE-LR` is what the cable declares, not what is plugged in, and the wording
  must not imply an optic inventory: `catalogue/optics/transceivers.json` holds 34 parts with `reachM` that only the
  picker reads (`engine/optical.js:203-213`).
- **Combo ports** (38 sockets) are not optical cages and get no line - deliberate, they are copper until a module is
  declared (`copperSfpModuleOf`).
- New tests: `test/links-columns.test.js`, a case added to `test/show-interfaces-view-keywords.test.js`, and a
  reach-agreement test beside the validation suite.

## Left out deliberately

- **Per-port optic part, and Rx/Tx power with it.** A port holds a cage and a medium, not a part; adding one is a
  model field and a picker, so **needs Jay's approval**. `ponBudget()` (`engine/optical.js:99-161`) is the only
  optical budget the engine has, and it is PON-only.
- **`show inventory`**, refused as an invalid command on the Arista above while the sweeps exercise it on generic
  devices - a vendor-coverage question, not a cable-fact one.
- **Patch-cord part and polish on the port block**: those are facts about the cable, so they belong in `links`
  (step 1) rather than duplicated under either end.
