# A value slot with nothing in it: `% Invalid ...: (none)`, or `% Incomplete command.`?

**Question (one, narrow).** Six lines in this console end where a value is due - `clock rate`, `ip access-group`,
`vrrp`, `vrrp <vrid> priority`, `ping`, `traceroute`. Each answered with an *invalid value* sentence and filled the
empty slot with the word `(none)`:

```
Router(config-if)#ip access-group
% Invalid access list number: (none)
```

Is that what a box says? Or is a line that stops early a different fault from a line that carries a wrong value?

**Verdict: a different fault.** The vendor's own error table has a row for exactly this - `% Incomplete command.`,
"You did not enter all of the keywords or values required by this command" - and none of the six sits in the
`% Invalid input` row. This console already speaks that row in its own house shape (`% Incomplete command: <syntax>
(<what is unchanged>)`, the shape `ip route`, `hostname`, `channel-group` and `vlan` all use); the six survivors
were the last places where a **missing** value was reported as a **wrong** one, with a value the operator never
typed printed back at them. Two of the six (`ping`, `traceroute`) are a third thing again: a real box prints no
error at all and opens the extended dialog. See "The two dialog commands" below.

## What a box answers a short line

Every IOS and IOS XE CLI chapter carries the same three rows:

| answer | when | caret? |
|---|---|---|
| `% Ambiguous command: "show con"` | not enough characters to recognise the command | no |
| `% Incomplete command.` | "You did not enter all of the keywords or values required by this command." | no |
| `% Invalid input detected at '^' marker.` | "You entered the command incorrectly. The caret (^) marks the point of the error." | yes |

* Catalyst 2960-X 15.2(6)E, *Using the Command-Line Interface*, Common CLI Error Messages -
  http://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15_2_6_e/command_reference/b_1526_2960x_cr/using_the_command_line_interface.html
* Catalyst 9300 17.15.x, same chapter and table -
  https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-15/command_reference/b_1715_9300_cr/using_the_command_line_interface.html
* Catalyst 9200 17.12.x, same table -
  https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9200/software/release/17-12/command_reference/b_1712_9200_cr/using_the_command_line_interface.html
* Cisco IOS Software Basic Skills, Table A-3 -
  https://www.cisco.com/en/US/docs/routers/access/800/850/software/configuration/guide/baskills.html

The sentence is the same on a router image, and it is what a serial port prints for a bare `clock rate` - two
independent transcripts:

```
Router(config-if)#clock rate
% Incomplete command.
Router(config-if)#clock rate 64000
```

* https://www.scribd.com/document/184788857/Configuracion-Del-Router-Con-DCE - `clock rate` alone, then
  `clock rate 64000`, in one lab transcript.
* https://www.scribd.com/document/864712467/ROUTAGE-dynamique - the same pair:
  `R1(config-if)#clock rate% Incomplete command.R1(config-if)#clock rate 64000`.

A third transcript shows the same row on an EXEC command with a missing operand (`Router#clock set 10:30:10` ->
`% Incomplete command.`) and states the rule in words: "the command string is not done"
(http://old-eclass.uop.gr/modules/document/file.php/TST144/%CE%95%CF%81%CE%B3%CE%B1%CF%83%CF%84%CE%AE%CF%81%CE%B9%CE%BF/lab1_support.pdf).

## The two dialog commands: `ping` and `traceroute`

For these two a box does not answer at all - it asks. Cisco's extended ping/traceroute note: "In order to use this
feature, enter `ping` at the command line and press Return. You are prompted for the fields"
(https://www.cisco.com/c/en/us/support/docs/ip/routing-information-protocol-rip/13730-ext-ping-trace.html), and its
traceroute example opens `RouterA#traceroute` / `Protocol [ip]:`. The IOS Configuration Fundamentals command
reference states it as a rule: "If you enter the `ping` command without any keywords or argument values, an
interactive system dialog prompts you for the additional syntax appropriate to the protocol you specify"
(http://www.cisco.com/c/en/us/td/docs/ios/fundamentals/command/reference/cf_book/cf_m1.html).

So the real answer to a bare `ping` is a prompt loop, which this console does not have: one line in, one answer
out, no continuation. Neither `% Invalid ping target: (none)` nor `% Incomplete command.` is what the box prints.
The honest sentence is the one this console already gives the same command when the family is typed and the target
is not (`ping ip` -> `% Incomplete command: ping ip needs an address or a name (...)`): name the missing half, say
what a box would have done with it, and change nothing.

## What was wrong here, line by line

| typed | before | now |
|---|---|---|
| `clock rate` (serial) | `% Invalid clock rate: (none) (give bits per second, e.g. 64000)` | `% Incomplete command: clock rate <bps> (give bits per second, e.g. 64000)` |
| `ip access-group` | `% Invalid access list number: (none)` | `% Incomplete command: ip access-group <acl> in|out` |
| `vrrp` | `% Invalid virtual router id "(none)": ...` | `% Incomplete command: vrrp <vrid> ip <address>` |
| `vrrp 1 priority` (group exists) | `% Invalid priority "(none)": ...` | `% Incomplete command: vrrp <vrid> priority <1-254>` |
| `ping` | `% Invalid ping target: (none)` | `% Incomplete command: ping needs an address or a name (<usage>)` |
| `traceroute` | `% Invalid traceroute target: (none)` | `% Incomplete command: traceroute <address|name> [max <1-255>]` |
| `link state` | `% No such link: (none)` | `% Incomplete command: link state <linkId>` |
| `link down l1 at` | `% Invalid time: (none)` | `% Incomplete command: link down <linkId> at <ms>` |

The last two are this console's own words rather than a box's (`link` has no IOS parent), and they are the same
defect: the id or the instant was never typed, so there is nothing there to call invalid. `link down` already
answers a missing id with `% Incomplete command: link down <linkId>`; these two branches were the ones that did not.

A **typed, wrong** value keeps its invalid-value sentence, which is the row the box uses for it: `clock rate
banana`, `ip access-group 101abc`, `vrrp flurbish`, `vrrp 1 priority 300`, `traceroute 10.0.9.999` and `link down
l1 at -5` are all unchanged, and so is `% No such link: l9` for an id that was typed and is not there.

## Why the six survived the earlier sweep

`docs/CLI.md`, "A short line is not a wrong value", fixed fifteen bare lines that *did something* or answered a
question nobody asked (#1497): `hostname` erasing the name, `description` clearing the text, `vrrp 1 ip` with no
address. Those were cases where the value slot was optional-looking and the command had a default to fall into.
The six here are the other half: commands with no default, which therefore could not silently succeed, and which
answered a missing value with the invalid-value sentence because that was the branch the empty string fell into.
`(none)` was the tell - it is the placeholder the code printed when a string was absent, not a word any box has
ever printed.

## What changed

* `engine/cli.js`: the six branches answer `% Incomplete command: <syntax>` (plus the two `link` branches). Every
  one of them refuses before writing anything, so no state changes; the invalid-value path for a typed word is
  untouched, and is still what `test/acl-number-argument.test.js`, `test/ospf-priority.test.js` and
  `test/serial-links.test.js` pin.
* `test/empty-value-slot-is-incomplete.test.js`: one check per line - the sentence, that nothing was stored, that a
  typed wrong value keeps the invalid sentence, and that `ping ip` (which already spoke this way) is unchanged.
* `docs/CLI.md`: a subsection under "A short line is not a wrong value" recording the rule and the table above.

## Unresolved

1. **What a box prints for a bare `vrrp` / `ip access-group`** is inferred from the error table, not witnessed:
   neither command appears in a transcript here with its operand missing. The table's row is the vendor's own
   statement of what a short line gets, on four platforms, and the two `clock rate` transcripts show it firing on
   a config-if line; the inference is that the row is the image's parser answer, not a command-specific one.
2. **Whether an image without the extended dialog answers a bare `ping`** with `% Incomplete command.` or with
   something else. Nothing in hand shows a box refusing a bare `ping` with a sentence, so the console's answer here
   is its own voice, chosen to name the missing half rather than to imitate a prompt loop it cannot run.
3. **The trailing full stop.** A box prints `% Incomplete command.`; this console prints
   `% Incomplete command: <syntax>` with no full stop, on every one of its incomplete sentences. That is the
   established house shape (`docs/CLI.md` uses it throughout, e.g. `% Incomplete command: a pipe takes ...`), so
   these six were made to match it rather than to match the box's punctuation - a console-wide question, not this
   run's.

## The slot this sweep missed: `traceroute ... max` (second pass, #2052)

The table above says "no `(none)` remains"; that was true of six value slots and not of the seventh. The hop cap
kept a parser branch of its own (`_traceroute()`'s `max` scan), so it was never one of the six, and it carried both
halves of the defect at once:

```
r1#traceroute 10.0.3.9 max
% Invalid hop limit: "max" needs a number from 1 to 255
r1#traceroute 10.0.3.9 max 2 max
% the hop limit was given twice (max 2, then max (none))
```

The first calls a hop limit **nobody typed** an invalid one - the same fault, one keyword deeper. The second prints
`(none)`, the placeholder this console used for an absent string, back at the operator; it was also the only `%`
line in the console that began in lower case.

**Verdict: the same row, at the second keyword as well as the first, and the order is the parser's.** A parser reads
left to right. At `... max` it has a keyword it knows and no value: the line stopped early, which is `% Incomplete
command.` - "You did not enter all the keywords or values required by this command" (Catalyst 9300 17.15.x, "Using
the Command-Line Interface", Table 3; the same table in 15.2(7)E and 9420/9500 17.11-17.15). At `... max 2 max` it
has the same short line: the second `max` is recognised and its value is missing, so nothing later on the line is
reached and the double never becomes the question. At `... max 2 max abc` there *is* a value and it cannot be read,
so the value's own sentence is the one the operator can act on. Only `... max 2 max 3` - two caps, both readable -
is the double, and that one is this console's own refusal (a box may well take the second and ignore the first;
see below), now worded in the shape the neighbouring `ping` already uses for the same shape of mistake
(`% Count given twice: "3" and "repeat 2"`).

That `traceroute`'s options are parser keywords rather than a free-form argument string is visible in the help key:
`R1#traceroute 192.168.3.1 ?` prints the keyword list, `numeric / port / probe / source / timeout / ttl / <cr>`
(https://networklessons.com/system-management/traceroute), which is the same `?` mechanism whose miss is the
`% Ambiguous command` / `% Incomplete command` pair. The hop cap is spelled `ttl` in IOS and `max-hop` in the 220
Series small-business grammar (`traceroute {ipv4-address | hostname} [max-hop hop-count]`, "Range: 2 to 255,
default: 30", https://www.cisco.com/c/en/us/td/docs/switches/csbss/sf220_sg220/command_line_reference/1_1_0_x/220_CLI_Guide.pdf);
either spelling is a keyword followed by one number, which is the shape this note is about. `max` remains this
console's spelling (`research/traceroute-hop-cap.md`).

| typed | before | now |
|---|---|---|
| `traceroute 10.0.3.9 max` | `% Invalid hop limit: "max" needs a number from 1 to 255` | `% Incomplete command: traceroute <address|name> max <1-255>` |
| `traceroute 10.0.3.9 max 2 max` | `% the hop limit was given twice (max 2, then max (none))` | `% Incomplete command: traceroute <address|name> max <1-255>` |
| `traceroute 10.0.3.9 max 2 max 3` | `% the hop limit was given twice (max 2, then max 3)` | `% Hop limit given twice: "max 2" and "max 3" (traceroute <address|name> [max <1-255>])` |
| `traceroute 10.0.3.9 max 2 max abc` | `% the hop limit was given twice (max 2, then max abc)` | `% Hop limit must be a whole number from 1 to 255 (asked for abc)` |

`test/traceroute-max-incomplete.test.js` (29 checks) pins all four, that no probe leaves the box on any of them, that
every `%` line is capitalised, that no `(none)` appears, and that a capped walk afterwards still stops where it says.
`test/traceroute-max-hops.test.js` (34) held the two old sentences and now holds the new ones.

### Unresolved in this slot

1. **Whether a box refuses a repeated keyword at all.** IOS-family parsers generally accept a repeated keyword and
   let the last value win, which would make `... max 2 max 3` a legal two-cap line answered with the second cap -
   not the refusal this console prints. No transcript in hand shows either outcome for a repeated `ttl` (or `max`),
   so the refusal is kept (it is the console's long-standing, tested decision, #1484's branch) and merely re-worded.
2. **Whether the second `max` would get a caret.** A parser that treats the second `max` as a word out of place,
   rather than as a keyword waiting for its value, would print `% Invalid input detected at '^' marker.` instead of
   `% Incomplete command.` Both are one-line refusals and this console prints neither caret nor full stop; the
   choice here follows the value-missing reading, which is what the first row certainly is.
3. **The `max` slot on the platform the keyword came from.** NFVIS is the reference that spells the cap `max`
   (`[max max]`); no NFVIS capture shows `traceroute <ip> max` with the number left off.

### What evidence would settle them

A capture of `traceroute <ip> ttl` (keyword, no value) on IOS or IOS XE - one line, plus whether a caret appears -
would confirm row 1 above as the box's own words; a capture of `traceroute <ip> ttl 2 ttl 3` would settle whether the
second cap is accepted (last wins) or refused, and in which words; and an NFVIS run of `traceroute <ip> max` would
settle the spelling this console actually implemented.
