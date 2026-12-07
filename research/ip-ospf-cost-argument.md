# `ip ospf cost`: one slot, and the slot is an unsigned integer

**Question.** The command documents a single `interface-cost`. What does the console do with a word after
that cost, a token glued to digits (`12abc`), and a line with no cost at all — and what does the `no` form
do with a word that is not a cost?

## What the vendor publishes

Both the IOS and the IOS XE blocks are one line wide, and the argument is a number, not free text:

```
ip ospf cost interface-cost
no ip ospf cost interface-cost
```

> `interface-cost` — Unsigned integer value expressed as the link-state metric. It can be a value in the
> range from 1 to 65535.

- Cisco IOS XE Catalyst SD-WAN Qualified Command Reference, *IP Routing: OSPF Commands*, `ip ospf cost`
  — https://www.cisco.com/c/en/us/td/docs/routers/sdwan/command/iosxe/qualified-cli-command-reference-guide/m-ip-ospf-commands.html
- Cisco IOS IP Routing: OSPF Command Reference, `ip ospf cost` (p. 91 of the PDF)
  — https://www.dcc.fc.up.pt/~rprior/1920/AR/CiscoDocs/iro-cr-book.pdf

Two properties follow from that block and from nothing else: the line has **one** argument (so a second
word is surplus), and the argument is an **unsigned integer** (so `12abc` is not a cost, and neither is
`1.5`, `1e3` or `-5`).

## What this console did

Measured on `main` at `ae14c904` (ISR 4331, `Gi0/0/0`, OSPF enabled):

```
r1(config-if)#ip ospf cost 10 flurbish
OSPF cost 10 on Gi0/0/0                  <- the surplus word went nowhere, and nothing said so
r1(config-if)#ip ospf cost 12abc
OSPF cost 12 on Gi0/0/0                  <- parseInt stops at the first non-digit
r1(config-if)#ip ospf cost 010
OSPF cost 10 on Gi0/0/0                  <- 10, which is right, and stays right after the fix
r1(config-if)#ip ospf cost
% Cost must be 1..65535                  <- a range error about a line whose argument never arrived
r1(config-if)#no ip ospf cost frobnicate
OSPF cost reset on Gi0/0/0               <- the typo cleared the setting it was meant to name
```

Every line but the fourth changed the stored cost (the fourth changed nothing and said something false). The
first, second and fifth are the silent-surplus/lenient-parse
class this mode closed elsewhere (`speed 100 flurbish`, `switchport mode trunk access`, `ip default-gateway
10.0.0.1 10.0.0.2`); the fourth is a *misdiagnosis* — the line is incomplete, not out of range.

## What a box says

Cisco's own CLI error table (`Cisco IOS Software Basic Skills`, Table A-3,
https://www.cisco.com/en/US/docs/routers/access/800/850/software/configuration/guide/baskills.html) is the
authority on which sentence each case earns:

| case | vendor sentence | table's gloss |
|---|---|---|
| `ip ospf cost 10 flurbish` | `% Invalid input detected at '^' marker.` | "You entered the command incorrectly. The error occurred where the caret mark (^) appears." |
| `ip ospf cost 12abc` | `% Invalid input detected at '^' marker.` | same |
| `ip ospf cost` | `% Incomplete command.` | "You did not enter all of the keywords or values required by this command." |

The caret line is the part this console does not print, by design and for every command
(`research/parse-error-caret.md`: a made-up `^` would claim a parser nobody can see). So each refusal is a
sentence instead: it quotes the offending word, states the range, and says the setting did not move.

## What changed, and what the sentences are

`engine/cli.js`, `_ipOspf`, `cost` branch. Nothing is written until the whole line has been read:

```
r1(config-if)#ip ospf cost 10 flurbish
% ip ospf cost 10 takes one cost and nothing after it: the word "flurbish" was not used, and the cost on
  Gi0/0/0 is unchanged (1, the rate's own at 1G)

r1(config-if)#ip ospf cost 12abc
% Invalid cost "12abc": an interface cost is an unsigned integer, 1-65535 (nothing changed; the cost on
  Gi0/0/0 is 1, the rate's own at 1G)

r1(config-if)#ip ospf cost
% Incomplete command: ip ospf cost <1-65535> (the cost on Gi0/0/0 is 20, configured)

r1(config-if)#no ip ospf cost frobnicate
% Invalid cost "frobnicate": an interface cost is an unsigned integer, 1-65535 (nothing changed; the cost on
  Gi0/0/0 is 20, configured)
```

The undo validates its one word the same way — `no ip ospf cost frobnicate` and `no ip ospf cost 0` both
refuse and leave the cost alone; only the question of whether a *valid* value has to match the cost in force
is left open (below).

The surplus-word shape is the one `speed`, `switchport mode` and `no speed` already use, and the
`Invalid <thing> "<word>": <what it is>` shape is the one `channel-group 4097` uses. The range refusal keeps
the sentence it had (`% Cost must be 1..65535`, the one `docs/CLI.md`'s range table quotes) and gains the
same "nothing changed" tail, because after a refused write the one thing an operator needs is the value that
is still there: configured costs are named `configured`, derived ones as `the rate's own at 1G`, matching how
`show ip ospf interface` labels the `Cost from` column.

`010` is still 10. IOS integers are decimal; the leading zero is not read as octal, and `0x20` is refused
rather than read as 32 — the second half is inference (no capture of `ip ospf cost 0x20`), but both readings
refuse nothing that a decimal reader would accept.

## Unresolved

1. **Where the caret sits for `12abc`.** One bad token, or `12` followed by a stray `abc`? Every capture in
   hand shows the caret under a whole word; none shows a digit/letter splice. Both readings refuse the line
   and change nothing, which is why the outcome is modelled and the position is not.
2. **Whether the `no` form's value must match the cost in force.** `no ip ospf cost 20` over a configured
   12: this console resets (unchanged from before). IOS documents the value in the `no` syntax, and its
   siblings disagree — `no ip address 10.0.0.9 255.255.255.0` refuses when the port holds a different
   address (`engine/cli.js`, `no ip address`), while `no vlan 30` is not asked to name a VLAN the box holds.
   What would settle it: a transcript of `no ip ospf cost <other value>` on a real box with a cost set.
3. **`ip ospf cost 0` on a platform that accepts 0.** The range is vendor-stated as 1-65535 and enforced as
   such; nothing in hand suggests a platform where 0 means "derive", and if one existed the refusal would be
   a lie. A capture of `ip ospf cost 0` on IOS XE would settle it.

## Test

`test/ip-ospf-cost-arguments.test.js` — 71 checks: the surplus word (with and without a cost configured),
six glued/malformed tokens, the leading zero, the bare line, the four range edges, the undo's argument, and
the undo's own range (0 and 65536 refused there too, since it names the same argument).
