# `switchport mode access` in `show running-config`: what puts the line there?

**Question (one, narrow).** On a Catalyst, which ports print a `switchport mode access` line in
`show running-config` - every port that carries a non-default access VLAN, or only a port whose mode somebody
actually chose? The second half of the same question: does `switchport access vlan 20` on a factory port make
it an access port in the configuration, or does it leave the mode alone?

**Verdict: the mode line records a chosen mode, and an access VLAN is not a mode.** A Catalyst boots with
`switchport mode dynamic auto` on every Ethernet interface, and `show running-config` does not print defaults,
so a port configured with `switchport access vlan 50` alone prints that line and nothing else - its
administrative mode is still dynamic auto. `switchport mode access` typed on a factory port is a change (the
default is not access), so *that* line is printed, even on a port whose access VLAN is still 1.

PacketForge had this backwards in both directions, which is how the two halves were found: `switchport access
vlan 20` made the printer invent a `switchport mode access` line nobody typed, and `switchport mode access`
typed on a clean port was accepted with a receipt and then printed nowhere, because the printer keyed the line
off the access VLAN instead of off the mode having been chosen.

## The evidence

| Source | Says |
| --- | --- |
| [Catalyst 9300 VLAN Configuration Guide, IOS XE 17.15, Configuring VLAN Trunks](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9300/software/release/17-15/configuration_guide/vlan/b_1715_vlan_9300_cg/configuring_vlan_trunks.html) | The mode table: "**switchport mode dynamic auto** - Makes the interface able to convert the link to a trunk link ... **The default switchport mode for all Ethernet interfaces is dynamic auto.**" |
| [Catalyst 9500 VLAN Configuration Guide, IOS XE 17.15, Configuring VLAN Trunks](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst9500/software/release/17-15/configuration_guide/vlan/b_1715_vlan_9500_cg/configuring_vlan_trunks.html) | The same sentence in a second platform book, under the same heading. |
| [Catalyst 2960-XR 15.2(3)E consolidated configuration guide, Configuring VLAN Trunks](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960xr/software/15-2_3_e/consolidated_guide/b_1523e_consolidated_2960xr_cg/b_1522e_consolidated_2960xr_cg_chapter_0110101.html) | The chapter's own defaults table: "Interface mode - **switchport mode dynamic auto**", beside "Default VLAN (for access ports) - VLAN 1". So the model's own family is covered, not only the 9000s. |
| [Cisco Learning Network, "Why is 'switchport mode dynamic auto' missing?"](https://learningnetwork.cisco.com/s/question/0D53i00000Kt3DLCAZ/why-is-switchport-mode-dynamic-auto-missing) | The printing rule, from two answers on one thread: defaults are not shown, and "the switchport mode statement would also show up ... because the switchport mode is explicitly set to access, which is ***not*** the default. The switchport mode command was not visible ... because it was dynamic auto, which was the default on his switch." |
| [networklessons, "Trunking on Cisco IOS Switch"](https://networklessons.com/network-fundamentals/how-to-configure-trunk-on-cisco-catalyst-switch) | The observation that the access VLAN does not set the mode: after `interface fa0/2` / `switchport access vlan 50` on one switch, `show interfaces fa0/14 switchport` prints "**Administrative Mode: dynamic auto**" and "Operational Mode: static access", with "Access Mode VLAN: 50". |
| [Cisco Learning Network, "about trunk in switch"](https://learningnetwork.cisco.com/s/question/0D53i00000Kt2QbCAJ/about-trunk-in-switch) | The same fact in words: the access VLAN line "will be in running config but it doesn't affect the port in trunk mode", and a port can hold `switchport access vlan x` while its mode is something else. |
| [Cisco Press, CCNA 200-301 Official Cert Guide library, ch. 4 "Inter-VLAN Routing", Example 4-33](https://www.ciscopress.com/articles/article.asp?p=3089357&seqNum=7) | A printed capture of the other direction: `show interface fa0/6 switchport` reports "Administrative Mode: static access" and "Access Mode VLAN: 1 (default)", and `show running-config interface fa0/6` then prints exactly one switchport line - "`switchport mode access`" - under a `description`. The chosen mode is printed on a port that has no access VLAN line at all, which is the proxy rule's opposite. |
| [Catalyst 2960-X 15.2(5)E Layer 2 command reference, `switchport mode`](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_5_e/command_reference/b_1525e_consolidated_2960x_cr/b_1525e_consolidated_2960x_cr_chapter_0100.html) | The value set and the default: "dynamic auto - ... **This is the default switchport mode.**" So `access` is a value a port only holds because someone chose it. |

## What is known, inferred, unresolved

**Known.** The factory VLAN-membership mode on the Catalyst families this model imitates is dynamic auto, stated
as a default in the 9300, 9500 and 2960-XR books; `show running-config` omits defaults; an explicitly set
`switchport mode access` is therefore printed, and a port configured only with an access VLAN still reports
`Administrative Mode: dynamic auto`. All six claims have a source above; three of them are vendor command
references, two are live-session observations, and one is a published `show running-config interface`
capture of a chosen access mode at VLAN 1 (the row for Example 4-33) - so the "a line the operator
typed is printed" half of this note is measured rather than chained.

**Inferred.** One half only: that a port with an access VLAN and no `switchport mode` prints no mode line.
No `show running-config` capture of exactly that port is in hand - the inference chains the three known facts
(default is dynamic auto, defaults are omitted, the access VLAN does not change the mode). The chain is short
and each link is sourced, but it is a chain. The mirror-image case - a chosen access mode on a port whose VLAN
is still 1 - was inferred by the same reasoning and is now measured: Example 4-33 above prints the mode line
and nothing else, on a port with `Access Mode VLAN: 1 (default)`. That one capture is what rules out the
access-VLAN proxy outright, since the proxy predicts no mode line exactly where the device printed one.

**Unresolved, and what would settle it.** A `show running-config interface <port>` from a box where the only
line ever typed was `switchport access vlan 20` closes the remaining inference. A platform whose default mode *is* access
would behave differently again - NX-OS is the usual example - but this model imitates Catalyst IOS, and the
NX-OS question would be a separate note.

## What the model was doing, and why

`engine/vlan.js` folds every non-trunk mode into `access`, because the simulator does not model DTP or
dynamic auto; `mode` is then the data plane's answer to "does this port tag its frames", and `normalizePortConfig()`
fills it for any port that has a config object at all. The printer had no way to tell a port that *chose* access
from one that simply defaulted to it, so it used the nearest proxy - a non-default access VLAN:

```
if (spMode === 'trunk' || spAccess !== 1) out.push(' switchport mode ' + spMode);
```

That proxy is wrong in both directions, and each direction is a defect class this project has already closed
elsewhere: a line nobody typed appears in the configuration (the class `switchport trunk native vlan` was fixed
for on an access port), and a line somebody typed disappears from it (the class the voice VLAN was fixed for).

## What changed

* `engine/vlan.js` - `normalizePortConfig()` carries `modeSet`: true only when the operator chose the mode. It is
  provenance, not a setting; `mode` alone still decides forwarding, and nothing in the data plane reads it.
* `engine/cli.js` - `switchport mode <access|trunk>` sets it; `no switchport mode` clears it (so an
  explicitly-access port returns to the factory mode rather than keeping a line the operator just removed, with
  the receipt saying so); the running-config printer writes the mode line when the mode is trunk **or** was
  chosen.
* `engine/device.js` - the port document carries `modeSet` when it is true and restores it on load, in the same
  optional-field style as `voiceVlan`, so a saved lab comes back with the same running-config.
* `test/running-config-switchport-mode-line.test.js` - 17 assertions: an access VLAN alone prints no mode line;
  a chosen access mode prints one even at VLAN 1; the two lines come out in the vendor's order; a trunk still
  prints its line; `no switchport mode` removes a chosen access line and a second one writes nothing; a trunk
  taken back to access prints nothing; the backup replays byte for byte; the document round-trips the flag and a
  factory port grows no key.
* `test/switchport-mode.test.js` and `test/vlan.test.js` - two expectations that pinned the old shape (four
  switchport lines under an access port, and two lines for an access port with a non-default VLAN) and three
  `deepStrictEqual` shapes now name `modeSet`.

## What remains unresolved

* The direct capture above (access VLAN only) - the one observation that would turn the inference into a
  measurement.
* `no switchport mode` on a box whose mode is already the default: this console still refuses with "already in
  access mode" and writes nothing, which is what a box does in effect (no configuration change) but not
  necessarily in words. No capture in hand shows that line.
