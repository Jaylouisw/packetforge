# Does a static NAT rule hold a row before any packet crosses it?

**Question (one, narrow).** `ip nat inside source static 192.168.10.50 203.0.113.5` on an otherwise idle box:
does `show ip nat translations` already list a translation for it, and does `show ip nat statistics` count it -
or does the table stay empty until the first packet is translated? It was left open by
`research/show-ip-nat-translations-total.md` ("Unused static rules do not appear in this model's table ... a
capture of `show ip nat translations` on a box with one static rule configured and no traffic since boot, plus
the same command after one packet" would settle it).

**Verdict: the row is there before any packet, and the statistics count it.** A static rule is configuration,
not state: the box builds the half translation - `--- <inside global> <inside local> --- ---` - when the rule is
entered, and `show ip nat statistics` reads `Total active translations: 1 (1 static, 0 dynamic; 0 extended)`
with `Hits: 0 Misses: 0`, because nothing has been translated yet. A dynamic or PAT rule is the opposite: its
row waits for a flow.

## What the vendor publishes

| Source | Says |
| --- | --- |
| [Cisco, *Configure and Verify NAT on Catalyst 9000 Switches*](https://www.cisco.com/c/en/us/support/docs/switches/catalyst-9300-series-switches/217419-configure-and-verify-nat-on-catalyst-900.html) | Under **Verify Static NAT**: the `show ip nat translations` capture carries `--- 172.16.10.10 192.168.1.100 --- ---` annotated **"static NAT translation added as a result of the configuration"**, and the text above the next capture says **"It is expected to see half of a translation with static NAT when there is no active flow translated."** The `show ip nat statistics` capture that follows reads `Total active translations: 1 (1 static, 0 dynamic; 0 extended)` over `Hits: 0 Misses: 0` - one static translation, zero hits. Under **Verify Dynamic NAT** the same page says the reverse: **"Notice with dynamic NAT it does not create any entries with only the configuration. An active flow needs to be created before the translation table is populated."** |
| [Cisco, *Verify and Troubleshoot Basic NAT Connectivity* (221481)](https://www.cisco.com/c/en/us/support/docs/ip/network-address-translation-nat/221481-8605-13.html) | The configuration holds `ip nat inside source static 10.10.10.4 172.16.6.14` and no traffic has crossed it. Troubleshooting step 1 asks `show ip nat translations` and prints the row `--- 172.16.6.14 10.10.10.4 --- ---` under `Total number of translations: 1`. Step 4 clears the statistics, and the `show ip nat statistics` printed before any ping reads `Total active translations: 1 (1 static, 0 dynamic; 0 extended)` with `Hits: 0 Misses: 0`. |
| [Cisco, *IP Addressing: NAT Configuration Guide 12.4T - Monitoring and Maintaining NAT*](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr_nat/configuration/12-4t/nat-12-4t-book/iadnat-monmain.html) | The statistics field table defines the first number as "the total number of translations active in the system ... incremented each time a translation is created and decremented each time a translation is cleared or times out" - a count of the table, which is why a configured static rule is in it before it is used. Its sample also shows the older wording of the same line (`Total translations: 2 (0 static, 2 dynamic; 0 extended)`). |
| [Cisco, *Catalyst 9800 configuration guide - NAT*](http://cisco.com/c/en/us/td/docs/wireless/controller/9800/26-1/configuration-guide/wl-26-1-cg/layer-3-access/information-about-nat.html) | A third release train with the same shape: `Total active translations: 1 (1 static, 0 dynamic; 0 extended)` for a lone static rule, and `1 (0 static, 1 dynamic; 1 extended)` once a dynamic flow exists. |

Three independent pages, two of them hands-on verification walkthroughs, agree: the static row exists at
configuration time, the counters do not move, and the dynamic row does not.

## What the model did

`natLib.recordStatic()` was the only thing that ever created a static row, and it sits on the data path - the
first outbound packet from the mapped host, or the first inbound packet to the mapped address. So on a box that
had just been given the rule and had carried nothing:

```
% show ip nat translations
No translations: no packet needing NAT has crossed this device
Total number of translations: 0
% show ip nat statistics
...
Active translations: 0 (nothing has needed translating yet)
```

That is a claim about traffic where the truth was a rule, and the count disagreed with the box's own (the same
box prints `1 (1 static, 0 dynamic; 0 extended)`).

## What changed

* `engine/nat.js`: `findStaticEntry()` and `staticEntryFor()` are now the row's one definition, shared by
  `recordStatic()` (data path) and the new `seedStaticTranslations()` (a static rule with no row gets one, and
  no hit is counted). Exported.
* `engine/simulator.js` `_natTableOf()`: after the existing `pruneStaticTranslations()` - which already dropped
  a row whose rule had gone - `seedStaticTranslations()` puts back the row for every static rule still in the
  config. The two halves read the same rule set from the same place, so the table cannot list a rule the config
  no longer holds, or miss one it does.
* `engine/cli.js` `_natTableAt()`: a device with no table is still read as "nothing has crossed" **unless** a
  static rule is configured, in which case the table is built and seeded. `_natHasStaticRule()` reads the same
  two config fields `_natTableOf()` does. A rule set with no static rule keeps the old sentence and still does
  not create a table.
* `test/nat-static-row-before-traffic.test.js`: 29 checks - the half translation straight after configuration,
  the statistics count, one row (not two) after traffic with hits on it, the row following the rule when it is
  moved, two rules = two rows, the dynamic-only box unchanged, and the library's seeding being idempotent and
  hit-free.

## What is inference, not capture

* **`extended` is untouched.** Every capture above shows the third number counting port-translating entries
  (`0` for a lone static rule, `1` beside `1 dynamic` once a flow has a port). This model still prints its own
  `Active translations: N` line rather than the vendor's parenthetical. The *number* agreed then; the wording
  was settled afterwards in `research/extended-translations-count.md`, which reads `extended` as the rows that
  carry a port.
* **A static PAT rule** (`ip nat inside source static tcp ... 80 ... 80`, the port-forward form a box lists as
  `tcp 203.0.113.5:80 192.168.10.50:80 --- ---` before traffic) cannot be configured through this console at
  all - it refuses the `tcp` word as a bad address - so nothing was seeded for it and no capture of that form was
  needed. `_natHasStaticRule()` does read `config.nat.portForwards`, so a lab file that carries one is not
  missed.
* **What `clear ip nat translation *` does to a static row** was not established: this console has no clear
  command, and the row is re-seeded from the rule on the next read. No capture in hand, so nothing is claimed.

## What remains unresolved

1. ~~The vendor's first line of `show ip nat statistics` ... and the rule behind its third number.~~ Settled:
   `research/extended-translations-count.md` reads `extended` as the rows that carry a port, and the console now
   prints `Total active translations: N (S static, D dynamic; E extended)` instead of its own `Active
   translations: N`. A lone static rule reads `1 (1 static, 0 dynamic; 0 extended)`, which is the capture above.
2. Whether a static row's `create` clock starts when the rule is entered or when the row is first read - the
   model stamps it at the instant the table is built, and the verbose form (`create 00:09:47`) is the only place
   a box shows it.
