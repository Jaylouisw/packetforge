# What do the three numbers of `show ip nat statistics` count?

**Question (one, narrow).** A box opens `show ip nat statistics` with

```
Total active translations: 3 (1 static, 2 dynamic; 2 extended)
```

What is counted in each of the three - and in particular the third, `extended`, which no field list defines? It
was left open by `research/show-ip-nat-translations-total.md` ("the vendor's first line ... and the rule behind
its third number") and by `research/nat-static-row-before-traffic.md` ("the model still prints its own `Active
translations: N` line rather than the vendor's parenthetical").

**Verdict.** All three count **rows in the table**, not rules. `N` is the table size; the second is that size
split into static rows and dynamic rows, with **a PAT row counted as dynamic**; and `extended` counts the rows
that carry Layer 4 - a protocol and a port. An address-only translation is not extended, so a portless static
half translation reads `0 extended` and a PAT flow reads `1 extended`.

## What the vendor publishes

| Source | Says |
| --- | --- |
| [Cat8000 troubleshooting, 226027](http://cisco.com/c/en/us/support/docs/ip/network-address-translation-nat/226027-troubleshoot-nat-on-cat8000-platforms.html) | The only page found that **defines** the third number: "**28741 extended:** Indicates that all dynamic entries are extended translations, meaning they include Layer 4 information such as protocol and port numbers. This is typical for PAT traffic." Its own table is the proof: three `--- 203.0.113.3 192.0.2.10 --- ---` rows beside three `icmp 203.0.113.5:0 192.0.2.12:0 ...` rows, `Total number of translations: 6`, and the statistics line `Total active translations: 6 (0 static, 6 dynamic; 3 extended)` - the three rows that name a protocol are the three extended, the three that print `---` are not. The same page's second capture (`29477 (736 static, 28741 dynamic; 28741 extended)`) shows a PAT-heavy box where every dynamic row is extended. |
| [Catalyst 9000, *Configure and Verify NAT*, 217419](https://www.cisco.com/c/en/us/support/docs/switches/catalyst-9300-series-switches/217419-configure-and-verify-nat-on-catalyst-900.html) | Static rule, no traffic: `Total active translations: 1 (1 static, 0 dynamic; 0 extended)` over `Hits: 0` - a portless static row is static and **not** extended. Its overload section: `1 (0 static, 1 dynamic; 1 extended)` for one PAT flow - a PAT row is **dynamic**, not a third bucket. Its dynamic section: `3794 (1 static, 3793 dynamic; 3793 extended)`. |
| [Cat9800 configuration guide - NAT](http://cisco.com/c/en/us/td/docs/wireless/controller/9800/26-1/configuration-guide/wl-26-1-cg/layer-3-access/information-about-nat.html) | A third release train, same shapes: `1 (1 static, 0 dynamic; 0 extended)` for a lone static rule and `1 (0 static, 1 dynamic; 1 extended)` once a flow exists. |
| [12.4T, *Monitoring and Maintaining NAT*](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr_nat/configuration/12-4t/nat-12-4t-book/iadnat-monmain.html) | The older wording of the same line, and the case that decides the rule: the plain table in the same module prints two rows `--- 192.168.2.1 192.168.2.12 --- ---` ("Without overloading, two inside hosts are exchanging packets"), and the statistics sample reads `Total translations: 2 (0 static, 2 dynamic; 0 extended)`. Two address-only dynamic rows, **zero** extended. |
| [IOS XE 17.x, *Monitoring and Maintaining NAT*](https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/ip-addressing/b-ip-addressing/m_iadnat-monmain-xe.html) | Defines only the total ("the total number of translations active in the system. This number is incremented each time a translation is created and is decremented each time a translation is cleared or times out"). `extended` appears in its field list as a *translation flag* in the verbose table ("extended - Extended translation"), never as a definition of the count - which is why the count had to be read off the samples. |
| [221481, *Verify and Troubleshoot Basic NAT Connectivity*](https://www.cisco.com/c/en/us/support/docs/ip/network-address-translation-nat/221481-8605-13.html) | Static rule before any ping: `Total active translations: 1 (1 static, 0 dynamic; 0 extended)`, `Hits: 0 Misses: 0`. |

## The rule the samples agree on

| row | static | dynamic | extended |
| --- | --- | --- | --- |
| `--- 203.0.113.5 192.168.10.50 --- ---` (a static half translation) | 1 | 0 | 0 |
| `icmp 203.0.113.1:1024 192.168.10.50 203.0.113.9 203.0.113.9` (a PAT flow) | 0 | 1 | 1 |
| `--- 203.0.113.1 192.168.10.50 --- ---` (a dynamic address handed out, no port rewrite) | 0 | 1 | 0 |
| `tcp 203.0.113.5:80 192.168.10.50:80 --- ---` (a static port-forward) | 1 | 0 | 1 |

The test is the **port**, and it lines up with the table a reader can see: every sample's non-extended row is the
one whose protocol cell reads `---`, and every extended row is one that names a protocol and carries a port. The
one case not directly captured is the fourth row - a static port-forward (`ip nat inside source static tcp ...`)
before its first packet - which is inferred from the other three, since it is the only kind of static row that
carries L4 information.

## What the model did

`show ip nat statistics` ended with a line in this console's own words:

```
Active translations: 1
```

One number, no split by kind and no place for the extended flag, so a portless static rule and a PAT flow read
exactly alike - the first comparison a reader makes when a rule is not doing what they expect. The number did agree
with the table after `research/nat-static-row-before-traffic.md`; the wording did not.

## What changed

* `engine/nat.js`: `translationCounts()` is the rule - total rows, static rows, dynamic rows (PAT included) and
  extended rows (a port is rewritten) - and `formatStatisticsTotal()` is the line, so the wording lives beside the
  rule that decides the numbers. Both exported.
* `engine/cli.js`: the statistics branch prints `natLib.formatStatisticsTotal(this._natTableAt())` as its last
  line, and keeps the model's own sentence about nothing having crossed as a trailing clause on the zero case
  (` - nothing has needed translating yet`), because three zeros cannot explain themselves on a box that holds
  rules.
* `test/nat-extended-count.test.js`: 30 checks - the four captured shapes, extended going down with an aged-out
  row, one line printed once and last, the two views agreeing on the total, and the library rule on rows built by
  hand (including the static port-forward the console cannot configure, and a row that names a protocol without
  a port).
* `test/nat-ageing.test.js`, `test/nat-cli.test.js`, `test/nat-translations-total.test.js` and
  `test/nat-static-row-before-traffic.test.js` were updated to the new wording, not to new expectations.
* `docs/CLI.md`: a subsection under NAT with the line, the three counts and the four shapes.

## What is inference, not capture

* **`extended` = a rewritten port** is the model's test. The vendor's words are "include Layer 4 information
  such as protocol and port numbers"; a row could in principle name a protocol and carry no port, and this model
  has exactly that case (a dynamic translation stores the first flow's protocol). The captures say such a row is
  not extended - 12.4T reads two dynamic and zero extended - so the port decides, not the protocol.
* **Adjacent, not changed.** That same row prints `icmp` in this model's protocol column, where the 12.4T capture
  prints `---` for a dynamic translation with no port rewrite. Fixing that column would make the table and the
  extended count agree on their face; nothing about the count depends on it, and it was not this run's question.
* **A box may hold more rows than this model does.** In the 226027 capture three translated hosts produce six
  rows - a `---` row *and* an `icmp` row per host - and 12.4T's `clear` section speaks of "a single dynamic
  half-entry ... cleared only if it does not have any child translations". This model has one row per flow and no
  parent/child split, so a total of 3 here against 6 there is not a disagreement about traffic, only about
  granularity. Nothing was changed for it.
* **The rest of the block is not modelled**: `Outside interfaces:`, `Inside interfaces:`, `Hits:`, `Misses:`,
  `Expired translations:`, `Dynamic mappings:`. The counts line is now the vendor's; the lines around it are still
  this console's (`Ports:`, `Inside source rules:`, `Address pools:`, `Timeouts (seconds):`), and a box prints the
  counts **first** where this console prints them last.

## What remains unresolved

1. A captured `show ip nat statistics` on a box holding a static **port-forward** (`ip nat inside source static
   tcp ... 80 ... 80`) and nothing else: the inference above says `1 (1 static, 0 dynamic; 1 extended)`, and no
   sample in hand prints one.
2. Whether the first number counts table rows or sessions on a platform that holds half entries and children (the
   226027 shape) - the field list says "translations", and that capture counts both halves.
3. `Hits:` / `Misses:` / `Expired translations:`, the three counters that follow the counts, are still unmodelled;
   `Hits: 0` on an unused static rule is the one this model already has the data for.
