# What do `Hits:` and `Misses:` count in `show ip nat statistics`?

**Question (one, narrow).** Under its two interface lines a box prints one line of two counters:

```
Hits: 4  Misses: 1
```

What moves each of them - a packet, a flow or a rule - and does the packet that *creates* a translation count as a
hit or as a miss? Left open by `research/extended-translations-count.md`, which recorded the rest of the block
(`Outside interfaces:` / `Inside interfaces:` / `Hits:` / `Misses:` / `Expired translations:` / `Dynamic
mappings:`) as unmodelled.

**Verdict.** Both count **packets on the inside-to-outside path**. A hit is a lookup that found a translation
already in the table; a miss is a lookup that matched a rule, found nothing, and had to try to build one - so the
first packet of a dynamic or PAT flow is a **miss**, and every later packet of that flow is a hit. A static row is
configuration, so its packets are hits from the first and it can never miss. The return direction appears not to
be counted at all; that one is inferred from the only capture whose arithmetic can be checked, and the note marks
it as an inference.

## What the vendor publishes

| Source | Says |
| --- | --- |
| [12.4T, *Monitoring and Maintaining NAT*](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr_nat/configuration/12-4t/nat-12-4t-book/iadnat-monmain.html) | The field list, in order, defines the pair: "The number of times the software does a translations table lookup and finds an entry" and "The number of times the software does a translations table lookup, fails to find an entry, and must try to create one". Its sample: `Hits: 135 Misses: 5` over `Total translations: 2 (0 static, 2 dynamic; 0 extended)`. |
| [IOS XE 16.x / 17.x, *Monitoring and Maintaining NAT*](https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/ip-addressing/b-ip-addressing/m_iadnat-monmain-xe.html) | Same two bullets, word for word, and the same sample block: `Hits: 3228980 Misses: 3` under `3 (0 static, 3 dynamic; 3 extended)`, then `CEF Translated packets: 0, CEF Punted packets: 0`, then `Expired translations: 0`. |
| [Cat8000 troubleshooting, 226027](https://www.cisco.com/c/en/us/support/docs/ip/network-address-translation-nat/226027-troubleshoot-nat-on-cat8000-platforms.html) | Restates the pair for the datapath and in packets, which is what the count is: "**Hits**: Displays the number of packets that matched an existing NAT translation entry" and "**Misses**: Displays the number of packets that did not match an existing NAT translation entry at lookup time. In dynamic NAT/PAT, this commonly occurs on the first packet of a new flow before the translation is created." Its captures read `Hits: 11094661606 Misses: 10` and `Hits: 32525856687 Misses: 293948584`. |
| [221481, *Verify and Troubleshoot Basic NAT Connectivity*](https://www.cisco.com/c/en/us/support/docs/ip/network-address-translation-nat/221481-8605-13.html) | The capture the arithmetic below is read from: one static rule and one dynamic rule, `clear ip nat statistics`, then `Hits: 0  Misses: 0`; after a five-echo ping `Hits: 4  Misses: 1`; after a second, answered five-echo ping `Hits: 9  Misses: 1`. |
| [Catalyst 9000, *Configure and Verify NAT*, 217419](https://www.cisco.com/c/en/us/support/docs/switches/catalyst-9300-series-switches/217419-configure-and-verify-nat-on-catalyst-900.html) | Disagrees in one sentence and agrees in another: "The NAT hit counter increments when a flow matches a NAT rule and is created. The NAT miss counter increments when traffic matches a rule but we are unable to create the translation." Its captures: `Hits: 0 Misses: 0` for a lone static rule, and `Hits: 3793 Misses: 0` beside `3793 dynamic` translations. |
| [HP ProCurve 9300, ch. 11](https://ftp.hp.com/pub/networking/software/Bk2_Ch11_NAT.pdf) | A third vendor with the same two counters and the same meaning: "Hits: The number of times NAT searched the translation table for a NAT entry and found the needed entry. Misses: The number of times NAT did not find a needed entry in the translation table." Its sample: `Hits: 10 Misses: 1` over ten translations. |

## The arithmetic that settles the creating packet

221481 is the only page whose counters can be checked against a packet count, because it prints the same box
before and after each of two pings and says how many echoes were sent.

| what happened | packets translated | `Hits:` | `Misses:` |
| --- | --- | --- | --- |
| nothing yet (one static rule seeded) | 0 | 0 | 0 |
| first ping: 5 echoes, none answered, so 5 translated | 5 | 4 | 1 |
| second ping: 5 echoes **and 5 replies**, so 10 translated | 15 in all | 9 | 1 |

* Five echoes produced four hits and one miss, so the packet that creates the translation counts as the **miss**,
  not as a hit. If creation were a hit the pair would read `1 ... 0`, and if the pair were per flow it would read
  `1 0` - neither matches.
* The second ping moved the counter by five while ten packets crossed it, so the **return direction is not
  counted**. Counting the lookup a returning packet makes would read `Hits: 14`. The page's own prose says "a
  total of ten hits" for that ping, which is the author counting packets rather than reading the capture the
  page prints two lines above; the capture is the evidence, the prose is not.
* One static rule on the same box contributed nothing to either counter before traffic (`0 0` with `1 (1 static,
  0 dynamic; 0 extended)`), and Cisco's Catalyst 9000 verification and 221481 both capture that shape. A static
  row exists because a rule says so, so the first packet through it finds it: a hit, never a miss.

## Where the two modern pages disagree, and why the older ones win

* 217419's sentence ("the hit counter increments when a flow matches a NAT rule and is created") describes
  creation as a hit, which 221481's `4 1` rules out. Its numbers - `3793` hits beside `3793` dynamic rows - cannot
  decide it either way, because a scale test that opens 3,793 flows and sends one packet each produces exactly
  that pair under *either* reading. The sentence is the only statement in its favour.
* 226027's numbers cannot be reconciled with its own field list. Its first capture reads `Expired translations:
  1412` beside `Misses: 10`: if every creation were a lookup miss, the misses could not be smaller than the
  entries that were created and expired. Its pool line in the same capture is no better - `misses 3559386331` and
  `In-to-out drops: 3559337007` beside a NAT `Misses: 10`. That page's explanation of the fields is usable; its
  captures are not.
* The same page's *wording* is the best statement of the rule, and it agrees with 12.4T, IOS XE and 221481: the
  unit is the **packet**, and the miss is the first packet of a new flow. Only its arithmetic is unreliable.

## Spacing

`Hits: 0  Misses: 0` - two spaces - is what the raw text of 221481 carries, and the same two spaces survive in
its PDF. The two 2026-era pages print one space (`Hits: 0 Misses: 0`), which reads as a transcription of a block
rather than a capture of one. The console prints two, from the older document.

## What changed

* `engine/nat.js`: `createNatTable()` gives the table a `counters: { hits, misses }` pair that outlives the rows
  it describes, and `bumpCounter()` is the only thing that moves it. `translateOutbound()` counts a hit for a
  static rule's packet; `translatePat()` and `translateDynamic()` count a hit when they reuse a row and a miss
  when they have to create one (including the pool-exhausted and port-exhausted drops, where the lookup missed
  and the attempt failed). `translateInbound()` counts nothing - it still touches the entry, so ageing is
  unchanged. `statisticsCounters()` and `formatStatisticsCounters()` are the rule and the line.
* `engine/cli.js`: `show ip nat statistics` prints the pair directly under `Total active translations: ...`, on a
  box with no table as well (`Hits: 0  Misses: 0`).
* `test/nat-hits-misses.test.js`: 26 checks - the 221481 pair after one ping and after two, the static rule that
  never misses, a no-overload dynamic rule, the counters surviving an aged-out table, the views not moving them,
  the pool-exhausted miss, and the inbound packet that moves neither.

## What is inference, not capture

* **The return direction is not counted.** Read off the 5-to-9 arithmetic above, not off a field list. A
  consequence this model now prints: a box whose only NAT traffic is an outside-initiated session to a static
  port forward would read `Hits: 0`. No capture was found either way on that shape, and this console cannot be
  used to produce one - it has no ARP alias for a static global, so an outside host's echo to `203.0.113.5`
  never reaches the rule at all (`% Echoes lost: 5 drops (no ARP reply from 203.0.113.5)`).
* **The exhaustive drop is a miss.** 12.4T's "must try to create one" and 217419's "unable to create the
  translation" both describe the failed attempt; no capture with a non-zero miss and a full pool was found, so
  the rule is read off the words.
* **`clear ip nat statistics` is not modelled.** The counters are since boot, and nothing in this console resets
  them. 221481 uses the command to zero the pair before its first ping.
* **`Expired translations:` is still unmodelled**, although the simulator already counts expiries
  (`Simulator._natExpired`). It sits between this pair and `Dynamic mappings:` and is the natural next line.

## What would settle the rest

A capture from a box whose only NAT traffic is inbound to a static port forward, with the pair before and after
(`clear ip nat statistics`, ping in from outside, `show ip nat statistics`) - that decides whether the return
direction is genuinely uncounted or whether 221481's ping moved by five for some other reason. And a capture of a
pool that is full with traffic still arriving, showing `Misses:` climb while `Total active translations:` does
not, would turn the exhausted-drop inference into a reading.
