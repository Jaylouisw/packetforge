# What a box says - and does - when `hostname` is given a name that breaks the host-label rule

**Question (one, narrow).** Every IOS-like `hostname` reference publishes a rule for the name (ARPANET
host names) and shows one name that breaks it. Does the box refuse the name, warn about it, or warn
*and rename anyway* - and does it keep the name?

**Verdict: it warns and renames anyway, and two breach classes are now witnessed that far.** The line is
`% Hostname contains one or more illegal characters.`, and the prompt that follows carries the name it
just complained about. This console renamed in total silence - the one behaviour no IOS sample shows - and
prints the vendor's sentence before taking the name, for an all-digit name and for a name holding a
character a host label has no room for. The remaining shapes (leading digit, underscore, leading or
trailing hyphen, interior space, length) are still left alone, because no sighting shows their outcome
and the catalogue's own default names breach the rule.

## What the vendor publishes

| Source | Says |
| --- | --- |
| [Cisco IOS Configuration Fundamentals Command Reference, F through K - `hostname`](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/fundamentals/command/cf_command_ref/F_through_K.html) | The rule: "They must start with a letter, end with a letter or digit, and have as interior characters only letters, digits, and hyphens. Names must be 63 characters or fewer." The outcome: "Creating an all numeric hostname is not recommended but **the name will be accepted after an error is returned**." Then the transcript: `Router(config)#hostname 123` / `% Hostname contains one or more illegal characters.` / `123(config)#`. |
| [Cisco IOS XE 17.7.x Catalyst 9600 Command Reference - System Management Commands](http://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9600/software/release/17-7/command_reference/b_177_9600_cr/system_management_commands.html) | The same paragraph word for word and the same `hostname 123` transcript, on a switch platform; default hostname `switch`. |
| [Cisco IOS XE 17.10.x Catalyst 9300 System Management Configuration Guide](http://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-10/configuration_guide/sys_mgmt/b_1710_sys_mgmt_9300_cg.pdf) | The rule restated in the procedure table ("Names can be up to 63 characters"), with no refusal path described. |
| [Cisco IOS XE 17.3.x Catalyst 9300 Command Reference](http://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-3/command_reference/b_173_9300_cr/system_management_commands.html) | The special-character note: `hostname \99` also answers `% Hostname contains one or more illegal characters.` - and the text stops there. No prompt, no running-config, no statement that the name was taken. |
| [Cisco IOS XE 17.11.x Catalyst 9500 Command Reference](http://cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/17-11/command_reference/b_1711_9500_cr/system_management_commands.html) | Same rule, same wording, same transcript - the behaviour is stable across the 16.x-17.x references sampled. |
| [Cisco 1900/2900/3900 Software Configuration Guide, Appendix A CLI](https://www.cisco.com/c/en/us/td/docs/routers/access/1900/software/configuration/guide/Software_Configuration/appendixAcli.html) | The rule restated for ISR G2, and the factory default name `Router` - which is legal, so a box's own config never contains a flagged name. |
| [Cisco Catalyst 1200/1300 CLI Guide - System Management Commands](http://www.cisco.com/c/en/us/td/docs/switches/campus-lan-switches-access/Catalyst-1200-and-1300-Switches/cli/C1200-cli/system-management-commands.html) | A different lineage (small-business CLI): the same start/end/interior rule, a shorter limit (1-58 characters), and **no error text published at all** - the wording is IOS/IOS XE's, not universal. |
| [Cisco ASA 9.20 General Operations CLI Configuration Guide - Basic Settings](https://www.cisco.com/c/en/us/td/docs/security/asa/asa920/configuration/general/asa-920-general-config/basic-hostname-pw.html) | ASA restates the rule ("must start and end with a letter or digit, and have only letters, digits, or a hyphen"), up to 63 characters, and publishes no refusal text either. |

## What is known, and how sure

* **The warning is advisory, not a refusal: documented, twice over.** The usage note says the name "will
  be accepted after an error is returned", and the sample transcript shows the prompt after the error
  carrying `123`. Router and switch platforms, 15.x and 17.x references.
* **The wording, trailing full stop included: documented verbatim, and printed here unaltered.** It is not
  wrapped in this console's `% Warning:` prefix, because recognising the line is the whole value of
  printing it.
* **The rule itself: quoted identically across seven vendor documents.** Start with a letter, end with a
  letter or digit, interior letters/digits/hyphens only - and one message for every violation shown.
* **A box's own default name never breaches it.** IOS defaults to `Router`, IOS XE to `switch`; the
  catalogue here defaults to a vendor model string, which is a fact about this repository, not about a
  device. That asymmetry is what makes the next section necessary.

## Why the numeric case was modelled first, and what widened it

The published rule is broader than the published *outcome*. When this note was written, only one breach
had the second half of the story - the name being taken anyway - and it was the numeric one. The `\99`
sample proved the message fires for a special character but stopped before the prompt. So the console
warned exactly where a transcript existed and stayed silent everywhere else.

Two sightings since then close that class:

| Source | Shows |
| --- | --- |
| [packetlevel.ch, "% Hostname contains one or more illegal characters."](https://www.packetlevel.ch/html/cisco/ciscohostname.html) | A Cisco 1803 on 12.4(20)T, full session and web-UI screenshots: `evil-router(config)#hostname <SCRIPT>alert("Hello_Cisco")</SCRIPT>` -> `% Hostname contains one or more illegal characters.` -> `<SCRIPT>alert("Hello(config)#`. The **prompt carries the name**, so a non-numeric breach is accepted, and the name is not cut at the first character the rule dislikes: `<`, `>`, `"`, `(` and `)` all survive into the prompt. |
| [Cisco Community, "Catalyst 2960 bootloader error"](https://community.cisco.com/t5/switching/catalyst-2960-bootloader-error/td-p/4990350) | A Catalyst 2960 on IOS 15.x: `Switch(config)#hostname thank_you_Leo_Laohoo!` -> `%Warning!` / `Hostname should contain at least one alphabet or '-' or '_' character` -> `thank_you_Leo_Laohoo(config)#`, then `%CNS-3-WARNING: CNS ID not changed: bad hostname`. Same outcome (name taken), **different sentence**, and the sentence names the underscore among the characters a name is expected to carry. |
| [Cisco Learning Network, "Hostname length"](https://learningnetwork.cisco.com/s/question/0D53i00000KsyjTCAR/hostname-length) | The same 15.x switch wording on another device: `Switch(config)#Hostname Why?Why?Why?` -> `%Warning!` / `Hostname should contain at least one alphabet or '-' or '_' character` -> `Why?Why?Why?(config)#`. |
| [GNS3 issue #3524](https://github.com/GNS3/gns3-gui/issues/3524) | "Underscores in Cisco IOS are perfectly valid (see screenshots above)", with the rule quoted in the same thread - the corroboration for treating `_` as a character a label may hold. |

The two sentences are not the same sentence, and that is the one thing this note cannot settle from
here: the router/IOS XE reference wording is `% Hostname contains one or more illegal characters.`, and
the 15.x Catalyst wording is the `%Warning!` pair. Both images take the name. The console prints the
reference's sentence, because the reference is the only source that also *documents* the rule it is
complaining about, and records the switch wording here rather than guessing which models would say it.

The mechanical reason the first pass was narrow still stands and had to be handled rather than ignored:
the catalogue's default device names are vendor model strings, and many breach the rule - `ZenWiFi ET8`
(space), `FRITZ!Box 7590` (`!` and space), `7280R3-48YC8` (leading digit). `show running-config` prints
`hostname <name>` and `test/config-roundtrip.test.js` replays every model's config back and asserts no
complaint, so a wider check warned on every replay of such a device. Two decisions keep that away:
a name containing a space is still never warned about (a box's answer to a space is uncaptured - open
question 3), and the 43 models whose model string carries a `+` (42 MikroTik, one Ubiquiti `U6+`) now get a
legal seeded name in that sweep, the same fixture-not-rule call it already makes for the four names past
63 characters.

## Open questions, and what would settle them

1. ~~**Is any non-numeric breach also accepted after the warning?**~~ *Answered after this note was
   written*: yes. The 1803 capture takes `<SCRIPT>alert("Hello_Cisco")</SCRIPT>` after the line, and the
   two 15.x switch captures take `thank_you_Leo_Laohoo!` and `Why?Why?Why?` after their own wording of it.
   The console now warns for a character outside letters, digits, the hyphen and the underscore, and takes
   the name whole. What a capture would still settle is whether the name is stored verbatim or cut at the
   offending character: the two forum prompts look cut (`<SCRIPT>alert("Hello` and
   `thank_you_Leo_Laohoo`), but the 1803 keeps `<`, `>`, `"`, `(` and `)` where the 2960 post loses `!`, so
   the cuts are not one rule - they read as the posts' trimming, and the console stores the name whole.
2. **What happens past 63 characters?** *Answered after this note was written*: a transcript of the
   boundary shows the 64-character name **refused**, in the sentence `% Hostname must have more than 1
   character and must not exceed the maximum 63 character length.`, with the old name still in the prompt.
   The console now refuses at that ceiling - `research/hostname-length-limit.md` carries the sources, the
   change and the half of that sentence (the lower bound) that no capture settles.
3. **What a real box does with a multi-word name** (`hostname core switch 1`). Not documented anywhere
   found. The console keeps every word (#19/#21) and stays silent, even when the name also carries an
   illegal character - the space question decides first, because it is the one that changes the shape of
   the line.
4. **Whether the warning repeats on re-typing the same name.** The console warns every time, because the
   check is on the name and not on a transition. No sample of a repeated entry exists.
5. **Platforms that word it differently.** Catalyst 1200/1300 and ASA publish the rule with no error text;
   the IOS 15.x Catalyst switch sentence is `%Warning!` / `Hostname should contain at least one alphabet or
   '-' or '_' character` (two captures), where the router and IOS XE references say `% Hostname contains
   one or more illegal characters.` Both take the name. Which images say which is not modelled: a capture
   per family would settle it, and the `%Warning!` pair is the shape to look for.
6. **The leading digit and the leading or trailing hyphen.** `hostname 9r1` and `hostname -edge` break the
   published rule ("must start with a letter") and print nothing here. No capture shows either being typed;
   one would settle whether the box complains, and in which words.

## What changed

*First pass (the numeric case only).* `engine/cli.js`: `hostnameIsAllNumeric(name)`, and the `hostname`
handler pushed the vendor's sentence *before* storing the name, then stored it exactly as before - no
early return, nothing skipped. `test/hostname-illegal-characters.test.js` (45 checks) pinned the line, the
prompt, the running-config and the silence of every uncaptured shape.

*Second pass (this one).* `engine/cli.js`: `hostnameHasIllegalCharacter(name)` - a character outside
letters, digits, the hyphen and the underscore - and `hostnameWarningLine(name)`, which returns the
sentence for either class and *null* for a name containing a space, so the multi-word question is decided
first and stays silent. The handler now asks that one function instead of the numeric test.
`test/hostname-illegal-characters.test.js` grew to 59 checks: the seven character-bearing names above
(each printed once, each stored whole), the multi-word name that carries `!` and stays silent, and the
untouched silent list (leading digit, underscore, leading hyphen). `test/config-roundtrip.test.js` seeds a
legal name for the 43 models whose model string carries a `+` (42 MikroTik, one Ubiquiti `U6+`) - the same
fixture-not-rule call it already made for the four names past 63 characters. `docs/CLI.md` and `CHANGELOG.md` carry the
before/after and the scope.
