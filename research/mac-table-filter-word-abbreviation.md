# The word after `show mac address-table`: `i` was refused, `s` was refused, and a box takes one and calls the other ambiguous

**Question (one).** `show mac address-table <filter>` takes a view or filter word, and this console matched it
against two literals - `interface` and `int` - so `show mac address-table i Fa0/1` (the shortest spelling a box
accepts, since `interface` is the only word there beginning with `i`) was refused as a word the command does not
have, and `show mac address-table s` was refused the same way even though `s` begins two of the image's words and
a box answers `% Ambiguous command`. Meanwhile `d`/`dyn`/`dynamic` were already matched by prefix, so the console
was inconsistent with itself. Which spellings does the image actually leave unique, and which are ambiguous?

**Verdict: twelve words, six unique single letters, three prefixes with two words each. `i`, `c`, `d`, `l`, `n`
and `v` are accepted by a box; `a` (`address`/`aging-time`), `m` (`move`/`multicast`) and `s`
(`secure`/`static`) are `% Ambiguous command`; a spelling one character longer than each of those three settles
it. The console now resolves the word that way and refuses only the views it does not print.**

## What is known

**1. The rule is the same one every other slot follows.** IOS states it for keywords, not just for the first word
of a line:

> You need to enter only enough characters for the switch to recognize the command as unique.

* Consolidated Platform Command Reference, Cisco IOS Release 15.2(7)E (Catalyst 2960-X), *Using the Command-Line
  Interface* - https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_7_e/command_reference/b_1527_2960x_cr/using_the_command_line_interface.html
* and the error table beside it defines the refusal a shortened keyword draws: `% Ambiguous command: "show con"`
  - "You did not enter enough characters for your switch to recognize the command."

**2. The image's word list, twelve entries, in the reference's own order.** The 2960-X 15.2(7)E index lists a
page for each of: `address`, `aging-time`, `count`, `dynamic`, `interface`, `learning`, `move` (`move update`),
`multicast`, `notification`, `secure`, `static`, `vlan` -
https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15-2_7_e/command_reference/b_1527_2960x_cr/1527_2960x_cr_CLT_chapter.html

**3. A real box prints the same twelve for `show mac address-table ?`.** A 3560-class switch pasted into a Cisco
Learning Network thread answers:

```
INE-SW1#show mac address-table ?
 address      Address to lookup in the table
 aging-time   MAC address table aging parameters
 count        Number of MAC addresses in the table
 dynamic      List dynamic MAC addresses
 interface    List MAC adresses on a specific interface
 learning     Display learning on VLAN or interface
 move         MAC Move information
 multicast    List multicast MAC addresses
 notification MAC notification parameters and history table
 secure       List secure MAC addresses
 static       List static MAC addresses
 vlan         List MAC addresses on a specific vlan
 |            Output modifiers
 <cr>
```

https://learningnetwork.cisco.com/s/question/0D53i00000Kt34SCAR/show-mac-addresstable-show-macaddresstable

The same post shows the neighbouring position, which this note deliberately leaves alone: `show mac ?` lists
`access-group` and `address-table`, so `show mac a` is ambiguous on that image while `show mac ad` is not - the
rival set at the `show mac` position is `access-group | address-table`, not the "address vs address-table" a CCNA
lab text gives as the reason for its own `sh mac add` refusal (https://www.hsmpress.ca/ccna-v11/4.php).

**4. Prefix arithmetic over those twelve words.** An exact word resolves to itself; otherwise:

| typed | words it begins | what a box does |
| --- | --- | --- |
| `a` | address, aging-time | `% Ambiguous command` |
| `ad` / `ag` | address / aging-time | accepted |
| `c` | count | accepted |
| `d` ... `dynamic` | dynamic | accepted |
| `i` ... `interface` | interface | accepted |
| `l` | learning | accepted |
| `m` | move, multicast | `% Ambiguous command` |
| `mo` / `mu` | move / multicast | accepted |
| `n` | notification | accepted |
| `s` | secure, static | `% Ambiguous command` |
| `se` / `st` | secure / static | accepted |
| `v` | vlan | accepted |

## What PacketForge did about it

`engine/cli.js` carries the twelve words as `MAC_TABLE_WORDS` and resolves the filter word with
`resolveMacTableWord()` - exact match, then a unique prefix, then `rivals` - the same shape
`resolveShowIpViewWord()` uses one command family over:

* `i`, `in`, `int`, `inte`, ... `interface` now reach the port filter, and print the brief table for that port.
* `d`, `dy`, `dyn`, ... still reach the dynamic view, unchanged.
* `a`, `m`, `s` answer `% Ambiguous command "show mac address-table a": address | aging-time (type more
  characters)` - the console's existing ambiguity sentence - before the port form is read, so `s Fa0/1` is not
  reported as a missing socket.
* A word the console does not print (`count`, `learning`, `move`, `multicast`, `notification`, `secure`,
  `static`, `vlan`, and every shortening of them) keeps the existing sentence naming the two views it does print.
  That sentence is unchanged on purpose: this run is about the prefix, not about rewording a refusal.

Test: `test/show-mac-table-filter-abbreviation.test.js`, 71 checks - nine spellings of `interface`, six of
`dynamic`, the three ambiguous prefixes (with and without a trailing port), the six one-more-character
settlements, the four unique letters the console does not print, an unknown word, the unfiltered table and its
total, a shortened `i` with no port and with a bad port, and case-insensitivity both ways.

## What is unresolved

1. **`secure` is not on every image.** The 2960 12.2(53)SE1 configuration guide's Table 5-4 lists nine words and
   no `secure`; the 2960-L command reference dates `show mac address-table secure` to 15.2(5)E. On a pre-15.2(5)E
   image `s` is therefore unique and prints the static block, not an ambiguity. This console imitates the
   15.2(7)E image it cites everywhere else (its MAC table format, its reserved CPU rows), so it follows that
   image's list; a `show mac address-table ?` from a 12.2(53)SE switch would say which of the two the console's
   own static block belongs to.
2. **`move update` is two words.** Only the first token stands in this position, so the list carries `move`; no
   capture read here shows `show mac address-table mo` in either direction.
3. **The `show mac ?` position is still refused.** The capture in item 3 gives the rival set
   (`access-group | address-table`) for a 3560-class image, which would make `show mac ad` valid and `show mac a`
   ambiguous. It is not applied here: the CCNA lab's `sh mac add` refusal implies an image whose list is
   different again, and this run left that position as it was rather than pick between two captures.
