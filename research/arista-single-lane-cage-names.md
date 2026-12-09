# A cage is `Ethernet5` or `Ethernet5/1` because of what the cage *is*, not how many faces it shows

**Question (one, narrow).** On a fixed EOS box, when does a QSFP cage print as `Ethernet5` and when as
`Ethernet5/1`? This is the question behind issue #2156: the 7260QX-64's 64 QSFP+ cages are named flat
`Ethernet1`..`Ethernet64` in `devices/arista/`, and that was the last port name in `devices/arista/`
resting on an assumption rather than a reading.

**Verdict.** Arista defines the two port types, and the naming rule hangs off the *port's* type, not off
how many interfaces it is currently displaying:

> "**Single-lane** (or "fixed-lane") ports are always modeled as a single interface within EOS. While the
> speed of the interface may be configurable, the physical port can never be broken out into multiple
> lower-speed interfaces.
> Single-lane ports use the following naming scheme: `Ethernet <port #>` (for fixed switches);
> `Ethernet <module #>/<port #>` (for modular switches).
> **Multi-lane** (or "flexible lane") ports are made up of multiple parallel lanes, each served by its own
> laser. Multi-lane ports can be configured to combine the lanes and operate as a single native high-speed
> interface (a 40GbE or 100GbE interface), or to operate each lower-speed interface independently (four
> 10GbE or 25GbE interfaces).
> Multi-lane ports use the following naming scheme: `Ethernet <port #>/<lane #>` (for fixed switches);
> `Ethernet <module #>/<port #>/<lane #>` (for modular switches)."

The section is 10.5.5 *Referencing Multi-lane Ports* of the EOS 4.18.2F User Manual
(<https://www.arista.com/assets/data/docs/Manuals/EOS-4.18.2F-Manual.pdf>), unchanged in 4.17.2F and
4.18.3F, and still present in the current manual under "Ethernet Configuration Procedures" ->
"Referencing Multi-lane Ports" (<https://www.arista.com/en/um-eos/eos-ethernet-ports>).

Two consequences, and the second corrects a line of reasoning that issue #2156 and
`research/arista-7060x-7260x-census.md` were both using:

1. **A multi-lane port keeps the suffix even when it runs as one interface.** The same chapter's breakout
   procedures configure a single 100G interface "on the port's `/1` lane (the primary lane)", and the lane
   table in the current manual lists "single high-speed interface" as a *state* of a multi-lane port whose
   secondary lanes are errdisabled. So `Et5/1` is the only spelling of a flexible-lane port in either
   state. The old argument on the flat side - "a port that exposes exactly one interface has no lane to
   address" - does not survive the vendor's own text.
2. **What decides it is whether the cage can be broken out at all.** "Can never be broken out" is the
   definition of single-lane, and the naming rule for single-lane ports has no slash in it.

## What that means for the 7260QX-64

The cage question is a hardware question, and the 7060X/7260X documents answer it twice, both already
cited in `research/arista-7060x-7260x-census.md`:

| source | says |
| --- | --- |
| 7060X/7260X Q&A <https://www.arista.com/assets/data/pdf/7060X_7260X_QA.pdf> | "Each QSFP+ interface supports dedicated 40GbE mode." Beside it, the 7060CX-32S gets the flexible-lane sentence: "Multi-purpose QSFP+ ports can be used as either four 10GbE ports or a single 40GbE port" |
| 7060X/7260X data sheet <https://www.arista.com/assets/data/pdf/Datasheets/7060X_7260X_DS.pdf> | `Max 10GbE Ports` = **2** for the 7260QX-64, against 258 for the 100G 7260CX-64; the 2 are the SFP+ pair |

A cage the datasheet gives no 10G ports to cannot be broken out, so by the vendor's definition it is
single-lane, so its name is `Ethernet <port #>`: `Ethernet1`..`Ethernet64`, with the SFP+ pair continuing
`Ethernet65`/`Ethernet66` - a pair is single-lane on every platform, which is why the 7060CX-32S prints
`Ethernet33`/`34` next to `Ethernet1/1` ("The pair is flat because it is not a cage", the census note).

## The disagreement in the census note was not a disagreement

The census note recorded the two readings as pulling opposite ways: Arista's community note gives a 40G
port as `Eth1/1`, while SONiC's map types the 7260QX-64 flat. Under the rule above those are two different
cages. The community note's worked example is the **7050QX-32**, whose QSFP+ ports are multi-purpose ("can
be used as either four 10GbE ports or a single 40GbE port", 7050X Q&A) and whose 40G procedure enters
`interface ethernet 3/1`, i.e. "lane 1 of the physical port". A flexible-lane 40G port prints `Et3/1`; a
fixed-lane 40G port prints `Et3`. Both sources are right about the box they describe.

## SONiC's table, read as a whole rather than one row at a time

The 7260QX row (`ansible/module_utils/port_utils.py:512`, commit `ca52c906`) is the only Arista entry in
that file written in the abbreviated `Et` form, and the only one with no lane suffix anywhere:

| hwsku | alias shape |
| --- | --- |
| `Arista-7260CX3-Q64`, `-C64`, `-Q44`, `Arista-7170-64C` | `Ethernet1/1`..`Ethernet64/1` |
| `Arista-7060CX-32S-{C32,Q32}`, `-7050CX3-*`, `-7170-32CD-C32` | `Ethernet1/1`..`Ethernet32/1` |
| `Arista-7060DX5-64S` | `Ethernet1/1`..`Ethernet64/1`, eight lanes per cage |
| `Arista-7050-QX32` | **mixed**: `Ethernet1/1`..`24/1`, then `Ethernet25`..`Ethernet32` flat |
| `Arista-7050QX-32S`, `-7050QX32S-Q32` | **mixed**: four flat, then `6/1`..`28/1`, then flat |
| `Arista-7260QX-64` | `Et1`..`Et66`, no suffix anywhere |

The mixed rows are the load-bearing ones: the same author, in the same file, switches spelling *inside one
platform*, at the boundary between cages that divide and cages that do not. That is not a script that
forgot to add `/1`; it is a table that knows the distinction. Read against the vendor rule, every row in
it agrees with `devices/arista/`.

One smaller witness, and it pins only the pair: Arista's EOS 4.30.8.1M release notes carry a fast-boot
caveat scoped to `DCS-7260QX-64-F/-R/-SSD-F/-SSD-R` that names "Ethernet65, Ethernet66"
(<https://www.scribd.com/document/906187967/RN-4-30-8-1M-v0-1>, a copy of the Arista PDF). It shows the
SKU's namespace running to 66 with no suffix in it, which the rule already predicts.

## What changed, and what did not

**Nothing in `devices/arista/`.** The catalogue already names the 64 cages `Ethernet1`..`Ethernet64` and
the pair `Ethernet65`/`Ethernet66`, which is what the rule produces, so this note confirms the stored names
rather than correcting them. What changes is the *reason*: the flat names were "the last guess in the
family" and are now the output of a vendor definition applied to a vendor capability statement.

`research/arista-7060x-7260x-census.md` is amended where it called the two sources a tie, so the repo
holds one account of this and not two.

## What is still unresolved

A derivation is not a paste. No public source in hand shows a 7260QX-64 printing its own interface list,
and no rule can exclude the possibility that this image appends `/1` to a fixed-lane QSFP+ for some other
reason. The capture that would settle it - six lines of `show interfaces status` from a `DCS-7260QX-64` on
any EOS 4.2x/4.3x, showing `Et1`, `Et2`, `Et65`, `Et66` or `Et1/1`, `Et2/1`, `Et65`, `Et66` - is the one
issue #2156 already asks for. If it comes back with a slash the change is mechanical: expand
`portTemplate` into 64 `EthernetN/1` interfaces, leave `Ethernet65`/`Ethernet66` flat, and
`test/arista-cage-lane-names.test.js` gains the fifth panel.

Also unread: the 7250QX-64, the box this one replaces, which *does* do 4x10G on its 64 QSFP+ ports. The
rule predicts `Eth1/1` there. Nothing here depends on it; it is simply the cheapest second test of the
rule itself, one paste from a platform a generation older than this one.
