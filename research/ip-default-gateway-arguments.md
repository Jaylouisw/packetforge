# `ip default-gateway`: how many addresses, and what the undo names

**Question (one, narrow).** `ip default-gateway` is the L2 switch's way to a router. Its syntax block shows one
`ip-address` slot - so what does a box do with a **second address, a stray word, or no address at all**, and what
does `no ip default-gateway <word>` do when the word is not the gateway in force?

**Verdict: one address, nothing after it.** Both Cisco references that publish the command show the same two
lines and neither has a second slot, so every word past the address is surplus and a line with no address is
incomplete - neither may touch the setting. This console read `tokens[2]` and dropped the rest: a second address
was silently discarded, a bare `ip default-gateway` **cleared** the gateway, and `no ip default-gateway
frobnicate` cleared it too. All three now refuse and change nothing. The `no` over an unset gateway answers the
way its IPv6 sibling already did (`No default gateway is set, nothing changed`).

## What the vendor publishes

| Source | Says |
| --- | --- |
| [Cisco IOS IP Addressing Services Command Reference - `ip default-gateway`](https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr/command/ipaddr-cr-book/ipaddr-i1.html) | `ip default-gateway ip-address` / `no ip default-gateway ip-address`. One argument, `ip-address`, "IP address of the router". Default: disabled. Global configuration mode. |
| [Cisco IOS 12.x command reference - `ip default-gateway`](https://www.cisco.com/E-Learning/bulk/public/tac/cim/cib/using_cisco_ios_software/cmdrefs/ip_default-gateway.htm) | The same two lines, and the purpose in one sentence: "To define a default gateway (router) when IP routing is disabled". The usage note adds that a better-routeing gateway may answer with an ICMP redirect, and the only example is one address (`ip default-gateway 192.31.7.18`). |
| [Cisco Catalyst 2960 Software Configuration Guide 12.2(37)EY - Assigning the Switch IP Address and Default Gateway](https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960/software/release/12-2_37_ey/configuration/guide/scg/swipaddr.pdf) | Step 5: "**ip default-gateway** *ip-address* Enter the IP address of the next-hop router interface that is directly connected to the switch" - one address. And, for removal: "To remove the default gateway address, use the **no ip default-gateway** global configuration command" - the bare form. |
| [Cisco Catalyst 1200/1300 CLI Guide - IP Addressing Commands](https://www.cisco.com/c/en/us/td/docs/switches/campus-lan-switches-access/Catalyst-1200-and-1300-Switches/cli/C1200-cli/ip-addressing-commands.html) | A **different lineage**, and the one that makes the question worth asking: `no ip default-gateway [ip-address]`, where "use the `no ip default-gateway` *ip-address* command to delete one default gateway" and the bare form deletes **all** default gateways. Its `ip default-gateway` also "adds the default route with metric of 4 ... In-Band ... and 2 ... OOB", i.e. several gateways can exist there. |
| [Cisco Catalyst 2960-X 15.2 CLI chapter](http://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst2960x/software/15_2_6_e/command_reference/b_1526_2960x_cr/using_the_command_line_interface.html) | The error table the refusal shape follows: `% Invalid input detected at '^' marker.` is "you entered the command incorrectly", with the caret at the point of the error. This console prints no caret lines at all (`research/parse-error-caret.md`), so the surplus word is quoted in its own sentence instead. |

## What is known, and how sure

* **One address on IOS, documented twice, in two release trains.** Neither reference shows a second slot or an
  optional one; the 2960 guide's procedure step says "the IP address", singular. That is the whole evidence for
  refusing `ip default-gateway 10.0.0.1 10.0.0.2` rather than storing the first one quietly.
* **A missing argument is not a clear.** `ip default-gateway` with nothing after it cannot match the syntax
  line, and the `no` form is the documented way to remove the setting. The old behaviour - `ip default-gateway`
  printing `Default gateway: (none)` and wiping the field - was this console's own invention, the same shape as
  the missing-argument faults #1497 closed elsewhere.
* **The bare `no` form removes it**: the 2960 guide says exactly that, so an unset gateway plus `no ip
  default-gateway` is a no-op and the console says so (`No default gateway is set, nothing changed`, the words
  the IPv6 sibling has used since it shipped).
* **The no form's argument is the address**, so a word that is not an address cannot be it. The sibling
  `no ip address` branch answers such a line with the vendor's two words, `Invalid address`
  (`research/no-ip-address-named-form.md`), and this command reuses them rather than inventing a third spelling.
* **Several default gateways are a real feature - of another family.** The Catalyst 1200/1300 and CBS 250/350
  keep a list and delete one at a time; IOS does not. That is why the surplus-address refusal carries a
  parenthetical saying a box keeps one, and only when the surplus word is itself an address.

## What is inference, not capture

* **`no ip default-gateway 10.9.9.9` when the gateway is `10.0.0.1` clears nothing.** No transcript in hand shows
  a mismatched `no ip default-gateway`. The rule comes from the sibling undo in this console - `no ip address
  <ip> <mask>` refuses an address the port does not hold rather than removing the one it does, and the vendor's
  answer there is `Invalid address` - applied to a single-valued setting, where the alternative is that a typo
  removes the gateway.
* **The refusal sentence itself.** No capture of `ip default-gateway 10.0.0.1 10.0.0.2` exists in hand; the
  vendor's answer would be a caret line, which this console does not print. The words are its own surplus-word
  shape (`% <command> <words> takes one address and nothing after it: the word "..." was not used, and ...`),
  copied from `ipv6 route` so the two read alike.

## Open questions, and what would settle them

1. **What does a real box print for a second address?** A console capture of `ip default-gateway 10.0.0.1
   10.0.0.2` on IOS 12.4/15.x/17.x would confirm the caret position and that the whole line is rejected (no
   partial store). No such capture was found.
2. **Does a mismatched `no ip default-gateway <addr>` refuse, or clear regardless?** One capture on a box with
   `ip default-gateway 10.0.0.1` configured, running `no ip default-gateway 10.9.9.9` followed by `show
   running-config`, settles it.
3. **What does `ip default-gateway` do when `ip routing` is on?** The command is documented as the non-routing
   case; this console keeps it inert and answers the routed shape in `show ip route` -
   `research/ip-default-gateway-when-routing.md` carries that half.
4. **Zero (`0.0.0.0`).** Accepted as an address by the syntax check today. No document found says a box refuses
   it, and the field would then hold a gateway no packet can reach; a capture is the only way to know.

## What changed

* `engine/cli.js`: the `ip default-gateway` branch refuses a bare line (`% Incomplete command: ip
  default-gateway <address> (...)`) and any word past the address (`_gatewaySurplus`), storing nothing; the `no`
  branch reads its argument (`Invalid address` for a non-address, a refusal for an address the box does not
  hold), refuses a surplus word, and answers `No default gateway is set, nothing changed` over an unset gateway
  instead of claiming a clear.
* `test/ip-default-gateway-arguments.test.js`: 41 checks - the refused spellings and the state each leaves
  behind, the untouched single-address path, running-config before/after, and `show ip route`'s gateway line.
* `docs/CLI.md`, `CHANGELOG.md`.
