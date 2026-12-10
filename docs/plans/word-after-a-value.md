# Plan: six handlers read their value and eat the word after it, and one of them stores it as the value

Status: forward plan; **step 1 (part A), steps 2, 4, 5 and 6 have landed** (2026-12-08 - the DHCP pool sub-mode, `channel-group`, and
the three positional config doors; change notes at the end of this file). Measured on `85d9f623`, 2026-12-08, driven through `CliSession` on a
`Catalyst2960`, an `ISR 4331`, and a `generic-router`/`generic-pc` pair for the DHCP run. Closes **no open
issue** - the tracker holds one (#1988, `host <ip> <mac>` typed at `(config)#` renaming the box), which is the
config-mode twin of a command this plan touches but a different fault. Steps 1, 2, 4, 5 and 6 only refuse lines
a box already refuses, so they invent no surface; step 3 adds a failure reason to a published payload and
step 7 changes an accepted spelling, so both are **needs Jay's approval**.

`docs/CLI.md:5054` states the rule ("A word the console does not know is never swallowed") and `:5095` makes a
promise about it: the sweep behind that section "runs the whole sweep as a guard ... so the next command that
accepts a word it does not know is caught by measurement rather than by someone noticing". The promise holds for
the *first* word of a line. It does not hold for the word after a value, and the failure is not cosmetic: one
pool line with a stray word stops the pool serving, and the operator is told about a DNS server they never typed.

## What exists today

| fact | evidence |
|---|---|
| the sweep's first-word table, 34 rows | `test/no-command-swallows-a-word.test.js` `CASES` `:79-116` |
| the word-after-a-value table: **eight** rows at plan time, covering only `speed`, `duplex`, `switchport mode` | `TAIL` `:191-203`, asserted `:211` - 26 rows today, see the step 1 change note |
| the rule for an acceptable refusal is already coded | `NAMES_CAPABILITY` / `LISTS_ALTERNATIVES` `:85-86` |
| the sentence this plan copies already exists, on the `no` side of one of the same handlers | `% no channel-group takes the group number and nothing after it: the word "..." was not used, and nothing was changed` `engine/cli.js:5629-5635` |
| DHCP pool sub-mode's seven value lines | `network` `:6253`, `default-router` `:6276`, `dns-server` `:6279`, `range` `:6282`, `excluded-address` `:6286`, `lease` `:6292`, `host` `:6321` |
| `dns-server` joins every token; `excluded-address` concatenates every token | `:6281` `pool.dns = tokens.slice(1).join(' ')`; `:6290` `const addrs = tokens.slice(from).filter(Boolean)` |
| `lease` keeps only the tokens that are numbers | `:6315` - so `lease 1 2 3 4` drops the fourth number too |
| an invalid pool is skipped in silence by the data path | `engine/simulator.js:1423` `if (!check.ok) continue;` |
| and the client is told the *other* fault | `:1439` `reason: 'no-pool'`, detail "the address of 10.0.0.1 is in none of the server pools" - which `docs/SIMULATION.md:474` defines as "a server is present, but its own address is in none of its pools" |
| the console already has the honest sentence for the same pool | `engine/cli.js:7354` `% this pool is not serving yet: <why>` |
| the validator already names the fault | `engine/dhcp.js:512` `E_DHCP_BAD_DNS` |

## Measured

A pool whose `dns-server` line carries one stray word. The control rows - the same lab without the word - ACK
and address the host, so the word is the whole difference:

```
R1(config)#ip dhcp pool lan
R1(dhcp-config)#network 10.0.0.0 255.255.255.0
R1(dhcp-config)#range 10.0.0.100 10.0.0.110
R1(dhcp-config)#dns-server 8.8.8.8 flurbish
R1(dhcp-config)#exit
R1(config)#end
R1#show ip dhcp pool lan
% this pool is not serving yet: DHCP pool lan: DNS server "flurbish" is not a valid IPv4 address.
```

`PC1` then stays unaddressed and the exchange is `failed:no-pool`, whose detail blames the server's address.
`excluded-address 10.0.0.105 flurbish` does the same (`excluded: ["10.0.0.105","flurbish"]`); `lease 1 flurbish`,
`host 10.0.0.5 00:11:22:33:44:55 flurbish`, `default-router 10.0.0.1 flurbish`, `range ... flurbish` and
`network 10.0.0.0 255.255.0.0 flurbish` drop the word and configure what was asked - no witness, but no damage.

The rest of the measurement, each line run on the device kind that owns it, with the state read afterwards:

| typed | handler | what happened |
|---|---|---|
| `dns-server 8.8.8.8 flurbish` | `:6281` | `dns: "8.8.8.8 flurbish"` - **pool invalid, host unaddressed** |
| `excluded-address 10.0.0.105 flurbish` | `:6290` | `excluded: ["10.0.0.105","flurbish"]` - **pool invalid** |
| `default-router 10.0.0.1 flurbish` | `:6278` | `gateway: "10.0.0.1"` |
| `range 10.0.0.10 10.0.0.20 flurbish` | `:6284` | range stored |
| `lease 1 flurbish` | `:6292` | `leaseSec: "86400"` |
| `host 10.0.0.5 00:11:22:33:44:55 flurbish` | `:6345` | reservation stored |
| `ip dhcp pool P1 flurbish` | `engine/cli.js:2423` | pool created |
| `ip nat pool P1 10.0.0.1 10.0.0.9 netmask 255.255.255.0 flurbish` | `:8032`, `:8050` | pool created |
| `spanning-tree priority 4096 flurbish` | `:1936`, `:1960` | `Bridge priority set to 4096` - the root election moved |
| `channel-group 5 flurbish`, `channel-group 5 mode active flurbish` | `:5623-5633`, receipt `:5729` | `Interface Fa0/2 added to channel group 5 (mode active)` |
| `ip nat inside flurbish` | `:3334` | `natRole: "inside"` |

Twelve lines, six handlers. Three value positions are deliberately free text and are **not** on this list:
`description` (spaces are the point), `hostname` (`engine/cli.js:1968-1971` joined the remainder on purpose, #19),
and `vlan <id> [name] [<text>]` (`docs/CLI.md:1652` documents the optional keyword).

## What is missing, ranked

1. **Two lines corrupt the value, and the pool stops serving.** `dns-server` and `excluded-address` take lists,
   so a second token is legitimate - which is why neither validates it, and why a typo becomes a server or an
   excluded address. The consequence is not local: every host on that subnet stays unaddressed, and the reason
   they are given (`no-pool`) names a fault the lab does not have.
2. **The console and the data path disagree about the same pool.** `show ip dhcp pool` says "not serving yet:
   DNS server "flurbish" is not a valid IPv4 address" (`:7314`); the run says `no-pool`
   (`engine/simulator.js:1439`). The first sentence is actionable; the second sends the operator to look at the
   server's address.
3. **Four other handlers change forwarding or membership on a typo**: the root priority, a bundle, a NAT role,
   and a pool that then serves. None of them prints anything about the word.
4. **The sweep would not catch the seventh.** It proves eight tail positions out of the roughly forty the
   console has, and `test/no-command-swallows-a-word.test.js:211` pins that number at eight - so a fix that
   loses a row is caught while a position nobody added is not.

## Ordered steps

Each is one PR by one worker.

1. **S - the table.** **Part A landed 2026-12-08** (change note at the end): replace `TAIL` (`test/no-command-swallows-a-word.test.js:191`) with rows of
   `{label, device, setup, line, class}`, `class` being `refuse`, `capability` or `free-text`, and assert a
   refusal quotes the word *as a whole token*. The setup column is not decoration: measured, `ip ospf cost 10
   flurbish` refuses correctly only after `ip ospf 1 area 0`, and before it the answer is `% OSPF is not
   enabled` - a row without its precondition passes for the wrong reason. The free-text rows carry their reason
   in the same table, so the exception list cannot silently grow. Red today on eleven rows.
2. **S - DHCP pool sub-mode, all seven lines.** **Landed 2026-12-08** (see the change note at the end): `dns-server` and `excluded-address` validate *each* token rather
   than dropping the tail (`dns-server 1.1.1.1 8.8.8.8` is a two-server pool - `test/dhcp-in-path.test.js:74`);
   the other five refuse a token past their last value. Highest value here: this is the pair that takes a pool
   out of service.
3. **S - say which fault it is.** `engine/simulator.js:1423` skips an invalid pool without recording why, so
   `:1439` reports `no-pool`. Carry the validator's own `E_DHCP_BAD_*` message into the event as a fifth reason
   (`pool-invalid`), so the run and `show ip dhcp pool` tell one story. **needs Jay's approval**: the reason set
   is a published payload (`docs/SIMULATION.md:474`).
4. **S - `channel-group`.** **Landed 2026-12-08** (change note at the end): any word past the id, or past
   `mode <mode>`, is refused in the same shape as the sentence the `no` side already prints (`:5589-5595`), and
   a bare `mode` is an incomplete line rather than `mode active`. Both spellings, both device kinds.
5. **S - `spanning-tree priority <p> <word>`.** One check before `dev.config.stpPriority = p` (`:1960`), so the
   election cannot move on a typo.
6. **S - the three positional config handlers.** `ip dhcp pool <name>` (`:2383`), `ip nat pool ... netmask <mask>`
   (`:8032`/`:8050`) and `ip nat inside|outside` (`:3334`). One PR: same shape, same sentence, no state written.
7. **M - `vlan <id> <word>`.** Today any word that is not `name` becomes the VLAN's name
   (`VLAN 20 created (name: flurbish)`), because the keyword is optional (`:2024-2025`). Making `name` mandatory
   contradicts `docs/CLI.md:1652` and `test/command-answers-the-question.test.js:132-133` ("`vlan 20 lab` still
   stores "lab" (the documented form)"), so the docs move first. **needs Jay's approval**.

## Risks and test strategy

- **A row can pass for the wrong reason.** Two classes are already accepted (capability; list of alternatives,
  `:85-86`) and one of them hides the word: `spanning-tree portfast flurbish` refuses because the tunable is not
  modelled, not because of the word. New rows assert the word is quoted; a row whose refusal is a capability
  sentence is marked `capability` and cannot be counted as a quote.
- **A refusal that quotes the wrong token passes.** `switchport trunk allowed vlan 10 flurbish` answers
  `% cannot parse VLAN token "10flurbish"` - the word is in the sentence and the token was never typed. Matching
  the word as a whole token is what catches this one; where the gluing belongs is `research/vlan-list-argument.md`,
  and it is not a step here.
- **Refusing a legitimate list.** Check every list-taking command before tightening it: `dns-server` (many),
  `excluded-address` (many), `range` (exactly two), `host` (exactly two, either order).
- **Guards that must stay green**: `test/dhcp-in-path.test.js` (the control rows still ACK),
  `test/no-command-swallows-a-word.test.js`, `test/no-form-help-key.test.js`, `test/dhcp-leases-survive-save.test.js`,
  and `test/docs-cli-transcript.test.js` if the new refusals are quoted in `docs/CLI.md`.
- **Docs**: one subsection under `docs/CLI.md:5054` naming the free-text positions (`description`, `hostname`,
  `banner`, `vlan <id> <text>`) and the sentence every other value position prints.

## Left out deliberately

`vlan <id> <word>` (step 7, needs Jay's decision); `description`, `hostname` and `banner` free text (by design,
with the tests that pin them cited above); `ip helper-address`, `ip tcp adjust-mss`, `storm-control`,
`load-interval` and `power inline`, which answer `% Unrecognized interface command: <the whole line>` - refused,
but without naming the word, which is the dispatcher's line-level answer and a separate question from this one;
`switchport trunk allowed vlan`'s glued token (a defect of the list parser, not of a tail); and `lease 1 2 3 4`,
whose dropped fourth number belongs inside step 2 only if step 2's table row is written for it.

**Closes:** no open issue.

## Change note - step 2 landed, 2026-12-08

`engine/cli.js` `_dhcpPoolMode()`: a `wordPast()` helper next to the mode's other helpers, and one call per
single-value line (`network` in both spellings, `default-router`, `range`, `host`), the sentence the interface
handlers already print. `dns-server` and `excluded-address` validate *each* token where it is typed
(`net.isIp()`, and `a-b` split for an exclusion range) and leave the list untouched when one is bad. `lease`
refuses a token that is not a number and names a fourth number instead of filtering both out.

`test/dhcp-pool-line-ends-at-its-value.test.js` (63 checks): the seven lines and the two-word `excluded address`
spelling, the refusal's wording, the untouched pool after each, the valid forms that must survive (two servers,
two exclusions, the `a-b` range, `lease 0 12 0`, `lease infinite`, `/prefix`, a MAC-first reservation), and one
end-to-end run where a host is still ACKed after a refused `dns-server` line - with the pool a swallowed word
*would* have made failing validation `E_DHCP_BAD_DNS`, so the fault this closes is pinned by name.

`test/dhcp-pool-keyword-abbreviation.test.js` had one check asserting `lease xyz` reads as
`% Incomplete command` - this change makes it a wrong value quoted back, and the check moved with it.

Left for later steps: 1 (the sweep table), 3 (the `pool-invalid` reason, needs Jay), 5, 6, 7.

## Change note - step 4 landed, 2026-12-08

`engine/cli.js` `_channelGroup()`: the mode is read positionally instead of with `indexOf('mode')`. A word after
the id that is not (an abbreviation of) `mode` is refused, a `mode` with no word after it answers
`% Incomplete command: channel-group <id> mode active|passive|on`, and a word after the mode is refused - read
*after* the mode is validated, so a PAgP mode still gets `% Invalid mode: auto`, the fault that matters on that
line. Nothing is written in any of the three cases, which is what makes the typo harmless: before this,
`channel-group 5 flurbish` printed the creation receipt and joined the port.

The vendor's grammar is one closed line - `channel-group channel-group-number mode {active | auto [non-silent] |
desirable [non-silent] | on | passive}`, Catalyst 9600 17.2.x command reference - and the only word it admits
after a mode is `non-silent`, bound to the two PAgP modes this console refuses, so no `non-silent` line here is
one a box would take. `channel-group 5 mo active` is still accepted, because `mode` is the only keyword in that
position and a box abbreviates it. `research/channel-group-tail-grammar.md` carries the pages and the before/after
transcripts; of its two open questions, `non-silent` on an LACP mode remains open, and the bare form was
settled afterwards in `research/channel-group-needs-a-mode.md` (`% Incomplete command.`, not `mode active`).

`test/channel-group-takes-a-mode-and-nothing-after.test.js` (48 checks): the three refusals and the incomplete
line on a 2960-X, a 48-port Catalyst and a `generic-switch`; the state left behind after each (no group, no
receipt, no member, running-config unchanged, an existing group's mode and members intact); the forms that must
keep working (`channel-group 8 mode active`, `mode passive`, `mo active` abbreviation, `mode static`, the top of
the range); the undo side's own sentence; and the capability sentence on a device that cannot bundle, so the
check order cannot silently flip.

## Change note - step 6 landed, 2026-12-08

`engine/cli.js`, one check at each of three doors: `ip dhcp pool <name>` (`_configMode`, after the name is
validated and before the pool exists), `ip nat pool <name> <start> <end> netmask <mask>` (`_natConfig`, after the
mask is checked and before "already exists"), and `ip nat inside|outside` (the interface branch) with its undo
(the `no ip nat inside|outside` port branch, whose guard used to require nothing after the side and therefore
handed `no ip nat inside flurbish` to the pool/rule usage line). Each says which word it did not use and that
nothing was created or changed.

`test/positional-config-tail.test.js` (36 checks; 24 fail on the pre-fix tree): each refusal quoted and in one
line; the pool not created and the sub-mode not entered (`network` still answered as a config-mode line); the
running-config clean; the parse error ahead of "already exists" but behind a bad address and a non-contiguous
mask; the port's side untouched by `ip nat inside flurbish`, by `ip nat outside flurbish` and by the undo, while
`no ip nat inside` still clears it and `no ip nat inside source ...` still reaches the rule handler; a switch
still told it has no `nat` capability; and the whole `config` object byte-identical after the four refusals.

Left for later steps: 1 (the sweep table), 3 (the `pool-invalid` reason, needs Jay), 5, 7.

## Change note - step 1, part A landed, 2026-12-08

`test/no-command-swallows-a-word.test.js` section 4. `TAIL` is now rows of `{label, who, setup, line, class}`
rather than `[label, who, cmds]`: 23 `refuse` rows and 3 `free-text` rows, asserted as two counts so both halves
are visible on every run.

Two things the old eight rows could not say. **`setup`** is the mode the line needs, and it runs *on its own*
first, so the "nothing was changed" check compares the session against the same session without the line under
test - otherwise every pool row reads as a write, because the pool the setup created did not exist in the
baseline. **`class`** is `refuse` or `free-text`: a refusal has to quote the word (`lease 1 2 3 4` quotes `4`,
the fourth number `lease` used to filter away), a free-text row has to be accepted *and* store its text, read
back out of the device by a per-row function (`description`, `hostname`, `vlan <id> <name>`). The exceptions sit
in the same table as the refusals, so one cannot be added without the other noticing.

The rows cover every door steps 2, 4 and 6 closed: the six `speed`/`duplex` directions, the two `switchport
mode` spellings, `channel-group` (the id and the mode), the three positional doors (`ip dhcp pool <name>`,
`ip nat pool ... netmask <mask>`, `ip nat inside`/`outside`), and the pool sub-mode's seven lines in both the
mask and `/prefix` spellings. Step 5's two rows are deliberately absent: `spanning-tree priority 4096 flurbish`
still writes on `main` until #2047 lands, and a row for a door that is still open fails the table for the wrong
reason. They are a two-line addition to this table, in that PR's wake.

The table is load-bearing, measured rather than assumed: loosening the `ip nat inside|outside` guard in
`engine/cli.js` from `tokens.length > 3` to `> 99` turns two rows red, quoting
`Interface Gi0/0/0 is now the inside interface for NAT` - the fault, not a missing row.

Still open on step 1: the plan wanted the roughly forty value positions the console has, and this table proves
23 of them plus three exceptions. It now grows one door per PR, which is the shape the step asked for.

## Change note - step 5 landed, 2026-12-08

`engine/cli.js`, the `spanning-tree` branch of `_configMode` and its `no` twin in `_ifaceMode`. The setting form
read `tokens[2]` and dropped the rest, so `spanning-tree priority 4096 flurbish` set the priority; the undo read
the verb and nothing after it, so `no spanning-tree priority flurbish` cleared a priority nobody asked to clear.
Both refuse now, quote the whole tail, and name the value that did not move - the priority in force, or the default
when none is set. `no spanning-tree priority <value>` still clears, because that is `no` in front of the line
`show running-config` prints and is how an operator pastes one back out; only a word past that value is refused.

`test/stp-priority.test.js` (17 new checks; 14 fail on the pre-fix tree): the refusal quoting the word and the form
typed; nothing stored and the root unmoved; a longer tail quoted whole; a held priority named in the refusal; the
router answering in the same words (it has no election to lose, which is why the old silence looked harmless there);
the undo refused with the priority still in place and the tree unchanged; the printed value still accepted by the
undo; and the off-ladder table and the range still answering ahead of the word. Two rows join the sweep's
table in `test/no-command-swallows-a-word.test.js`, in the `{label, who, setup, line, class}` shape #2049 landed:
`spanning-tree priority 4096 flurbish`, and `no spanning-tree priority flurbish` against a baseline that has the
priority set - which is what makes the old undo's clearing a write the row can see.

Left for later steps: 3 (the `pool-invalid` reason, needs Jay), 7 (`vlan <id> <word>`, needs Jay).
