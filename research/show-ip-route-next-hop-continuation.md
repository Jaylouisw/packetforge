# `show ip route`: where does a second next hop for one prefix go?

**Question (one, narrow).** When the routing table holds more than one equal-cost next hop for the same
prefix, how is the row laid out - does the first hop stay on the destination line, where do the remaining
hops start, and when does the destination get a line to itself?

This is the bullet the two previous notes measured around and then closed with "not modelled":
[show-ip-route-field-separator.md](show-ip-route-field-separator.md) ("a continuation row's indent ... is
not printed at all, because this table never emits two next hops for one prefix") and
[show-ip-route-code-field-width.md](show-ip-route-code-field-width.md) ("the continuation row ... starts
under the previous row's bracket, not at a fixed column"). The captures below say both readings are half
right: there are **two** continuation shapes, and which one a row takes is decided by width, not by the
number of hops.

**Verdict.**

1. **Every hop after the first goes on its own line**, with no code and no destination, and the whole
   sentence repeated - `[d/m] via <hop>, <age>, <iface>` or `is directly connected, <iface>`. No capture
   in either corpus puts two hops on one line.
2. **Two shapes.** *Inline*: the first hop stays on the destination line and the later ones are indented
   under it. *Destination-alone*: the destination ends its line and **all** hops, the first included, are
   indented on the lines below.
3. **Destination-alone is a width decision, not a hop-count one.** A row with a single hop takes it when
   the composed line would be too long, and rows with two hops stay inline when it fits.
4. **Its indent is column 11, in both trains** - 9-character code field on IOS-XE, 8 on IOS 12.4, same
   column.
5. **Inline's indent is the code field plus the destination field**: `len(net/len) + 1`, or **8** when the
   destination is printed without a length (the single-mask classful groups of
   [show-ip-route-subnetted-header.md](show-ip-route-subnetted-header.md)). That is why the continuation
   normally sits exactly under the `[` - and why it does not when a bare address is longer than 8
   characters: the bracket moves right with the text, the indent does not.

## Evidence

Raw text only, so the whitespace survives - HTML pages re-flow these columns (the NCS 520 page below
prints the same shape with indents 17 and 21 that cannot both be right for its own destination widths,
so it is cited for the *shape*, not for the columns).

| Corpus | File | What it shows |
| --- | --- | --- |
| Genie parser, IOS-XE `ShowIpRoute` goldens (every `*_output.txt` in the directory, fourteen files) | <https://github.com/CiscoTestAutomation/genieparser/tree/master/src/genie/libs/parser/iosxe/tests/ShowIpRoute/cli/equal> | 20 rows with 2+ hops: 5 inline (`golden_output1` x4, `golden_output4` x1) and 15 destination-alone (`golden_output6` x14, `golden_output8` x1) |
| ntc-templates, IOS 12.4 capture | <https://github.com/networktocode/ntc-templates/blob/master/tests/cisco_ios/show_ip_route/cisco_ios_show_ip_route.raw> | 4 rows with 2+ hops: 2 inline (`S 1.1.1.1`, `O E2 192.168.12.0/27`), 2 destination-alone (`D 192.168.10.168`, `D 10.63.184.0/23`) |
| Cisco, *IPv4 Routing Configuration Guide, IOS XE 17 (NCS 520), Configuring IPv4 Unicast Routing ECMP* | <https://www.cisco.com/c/en/us/td/docs/routers/ncs5xx/ncs520/configuration/guide/iproute/17-1-1/b-ipv4-routing-xe-17-1-1-ncs520/m-ipv4-unicast-routing-ecmp.html> | vendor prose for the feature ("If there are more than one next hop ... an ECMP group is created", four paths maximum) and a `show ip route` sample in the same two shapes: `O 10.0.0.1 [110/2] via 192.168.13.4, 1d01h, BDI210` over `[110/2] via 192.0.2.4, 1d01h, BDI111` |

Counted over all 24 rows (29 hop lines): 7 inline, 17 destination-alone.

### Shape A - inline

`golden_output1` (IOS-XE, code field 9, destination column 9):

```
S        10.16.2.2 [1/0] via 10.186.2.2, GigabitEthernet0/1
                 [1/0] via 10.1.2.2, GigabitEthernet0/0
S        10.36.3.3 is directly connected, GigabitEthernet0/3
                 is directly connected, GigabitEthernet0/2
```

A static with two outgoing *interfaces* repeats the whole predicate, `is directly connected, <port>`, on
the continuation line - the second line is not a comma-list appended to the first.

### Shape B - destination alone

`golden_output6` (IOS-XE), where the interface name is long:

```
i L2     172.20.2.32/27
           [115/5565] via 172.20.190.110, 5w6d, TenGigabitEthernet1/1/4
           [115/5565] via 172.20.190.101, 5w6d, TenGigabitEthernet1/1/3
i L1     172.20.2.253/32
           [115/20] via 172.20.190.101, 5w6d, TenGigabitEthernet1/1/3
```

The second example carries a **single** hop and still takes the shape - the tell that the choice is made on
the width of the line the hop would have produced, not on how many hops there are.

The same shape in the 12.4 capture, with an 8-character code field and the same column 11:

```
D       192.168.10.168
           [110/20] via 7.7.7.170, 12:54:35, TenGigabitEthernet7/4
```

## The numbers

Composed widths are `code field + destination + 1 + first hop sentence`, i.e. what the line would have
measured had the hop stayed inline (trailing whitespace excluded).

| Row | Code field | Destination | Inline indent | Rule `cf + (len+1 or 8)` | Continuation under the bracket? |
| --- | --- | --- | --- | --- | --- |
| `golden_output1` `S 10.16.2.2` | 9 | 9, no length | 17 | 9 + 8 = **17** | no, 2 columns left (bracket 19) |
| `golden_output1` `S 10.36.3.3` | 9 | 9, no length | 17 | **17** | no, 2 left (`is directly` at 19) |
| `golden_output1` `O 10.2.3.0/24` | 9 | 11 | 21 | 9 + 12 = **21** | yes, column 21 |
| `golden_output1` `i L1 10.151.22.22` | 9 | 12, no length | 17 | **17** | no, 5 left (bracket 22) |
| `golden_output4` `i ia 10.12.6.14/32` | 9 | 13 | 24 | 9 + 14 = 23 | one column **past** it (bracket 23) |
| `ntc` `S 1.1.1.1` | 8 | 7, no length | 16 | 8 + 8 = **16** | yes, column 16 |
| `ntc` `O E2 192.168.12.0/27` | 8 | 15 | 24 | 8 + 16 = **24** | yes, column 24 |

So the rule fits 6 of 7 rows exactly; the seventh (`golden_output4`, the only row in the corpus inside a
variably-subnetted group with a `/32`) is one column further right than the formula and one column past
its own bracket.

Every destination-alone row indents at **11**, all 17 of them, 22 hop lines, two trains, code fields of 9
and 8 - so 11 is a constant here, not `cf + 2`.

**Wrap threshold.** The seven inline rows measure 35, 59, 60, 62, 73, 74 and 75 columns. The seventeen
rows that wrapped would have measured 78 to 85. Nothing observed falls in between, so the cutoff is
bracketed to 76-78 columns and not pinned.

## What is inferred, not observed

* That the wrap test is on the composed line, including the age and the interface. No counter-example in
  24 rows, but the corpus has no row where a long age sits with a short interface (or the reverse).
* That the inline indent is computed from a **nominal** destination field rather than the printed text -
  the only reading that explains an 8 used for a 9- and a 12-character address in the same table while an
  11-character `net/len` gets 12.
* That 11 in the destination-alone shape is a constant of the printer rather than of these particular
  interface names, which are all long (`TenGigabitEthernet1/1/4`, `Port-channel202`).

## What remains unresolved

* **The exact wrap column** - 76, 77 or 78; the corpus straddles it with a three-column gap.
* **The one-column excess** in `golden_output4` (`i ia 10.12.6.14/32`, indent 24, bracket 23). It is the
  only row of its kind in either corpus, so it cannot be told from a build style and a stray space.
* **Three or more hops.** Every row here has two. The XE guide states a four-path ceiling, but no capture
  in hand shows whether a third hop lines up with the second or shifts.
* **Whether the inline indent ever follows the *table's* widest prefix** rather than the row's own
  destination. In these captures the two readings coincide except on the maskless rows, which is the
  reading the "nominal field" bullet above prefers.

## What would settle it

A `show ip route` from a single image with (a) two equal-cost hops over **short** interface names, (b) one
route whose composed line lands on exactly 76, 77 and 78 columns, and (c) a three- or four-path ECMP group.
`terminal width 80` and `terminal width 132` on the same table would separate "wraps at a fixed column"
from "wraps at the terminal width".

## Consequence for this console

None - and that is the finding. `show ip route` here prints one next hop per prefix (`routeTo()` returns a
single hop), so neither shape is reachable and no row of this table can be diffed against an ECMP capture.
Modelling the second hop would be a new feature (a route with a next-hop set), not a fidelity fix, so this
note stops at the evidence rather than changing `engine/cli.js`.
