# Plan: a device cannot say what domain it is in, so `ping www` is NXDOMAIN

Status: forward plan, no code. Measured on `81829409`, 2026-12-09, with two `generic-router`s cabled
`Gi0/0`-`Gi0/0` through `Topology`/`Simulator`/`runCommands`. Closes **no** open issue - the tracker
holds zero open issues and zero open PRs at 2026-12-09T00:37Z. Step 2 is a resolver change (no new
word); steps 1, 3 and 4 add command surface and **need Jay's approval** on the spelling; step 5 is
docs only. Distinct from `docs/plans/dns-resolver-choice.md`, which owns *which server* is asked
(and the cache and `show ip dns cache`): this owns *which name* is asked for, and does not touch
`resolveName()`'s candidate walk.

The console resolves a name only exactly as typed. Cisco's rule is the other one: `ip domain name`
"defines a default domain name that the Cisco IOS software will use to complete unqualified
hostnames", and "any hostname that does not contain a complete domain name will have the default
domain name you specify appended to it before the name is looked up" (IP Addressing: DNS
Configuration Guide,
<https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr_dns/configuration/15-mt/dns-15-mt-book/dns-config-dns.html>;
command reference, `ip domain name`,
<https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/ipaddr/command/ipaddr-cr-book/ipaddr-i3.html>).
Measured, with zone `lab` holding `www A 10.0.0.2` and `ip name-server 10.0.0.2`:

```
Router-d1(config)# ip domain-name lab
% Unrecognized config command: ip domain-name lab
Router-d1# ping www.lab repeat 2
Translating "www.lab"...domain server (10.0.0.2) [OK]
Success rate is 100 percent (2/2), round-trip min/avg/max = 0.002/0.002/0.002 ms
Router-d1# ping www repeat 2
Translating "www"...domain server (10.0.0.2)
% Could not resolve "www": NXDOMAIN - no zone any server here hosts contains that name
Router-d1# traceroute www
% Could not resolve "www": NXDOMAIN - no zone any server here hosts contains that name
Router-d1# show hosts
% Invalid show command: hosts
```

## What exists today

| fact | evidence |
|---|---|
| the resolver asks the name as typed, nothing appended | `resolveName(src, qname, family)` `engine/simulator.js:338`; `qname` used unchanged at the zone walk (`dnsLib.resolve(zone, qname, asked)`, `:358`) |
| a lookup result already carries server, status and qtype | `{ok, address, status, server, serverIp, rcode, answers, qtype}` `engine/simulator.js:373-375`; the three failures at `:403`, `:408`, `:414-419` |
| the client side is configurable by one command only | `ip name-server` branch `engine/cli.js:2631` (one to six addresses, all-or-nothing), default `config.dnsServers: []` `engine/device.js:291`, printed `engine/cli.js:10382`, saved `:1657`, restored `:1831` |
| no domain anywhere in the tree | `grep -rn "domainName" engine/ server/ web/ test/` finds nothing; `ip domain-name` answers "Unrecognized config command" |
| no static host table | no `config.hosts` in `engine/device.js:275-330`; `ip host` is not in the `ip` chain of `_configMode()` (`engine/cli.js:2631` onward) |
| nothing prints the client side | `show ip dns` prints zones, then `Name servers this device asks:` (`engine/cli.js:7427`, `:7461`, `:7473`); `show hosts` falls through to `% Invalid show command` (`:10722`) |
| the console's index has no row for it | `show ?` table `engine/cli.js:1212` lists version, interfaces, running-config, vlan, spanning-tree, etherchannel, lldp, access-lists, vrrp, arp, mac address-table, power inline |
| the docs record the resolver, not the gap | `docs/SIMULATION.md:641` (Approximate row: server selection only); `docs/CLI.md:39` (`show ip dns`) and `:391-396` (DNS zones, name servers) never mention a default domain |

## What is missing, ranked

| rank | gap | cost |
|---|---|---|
| 1 | no default domain, so a bare name can never resolve | the one typing a student already knows is refused, and the failure blames the zone (`% Could not resolve "www": NXDOMAIN`), which sends the reader to the server for a client mistake |
| 2 | no `show hosts` | the client-side resolution config (domain, lookup method, servers, static entries) has no view; `show ip dns` answers the *server* question and prints servers only as an aside |
| 3 | no static host table | `ip host` is the first lookup a box does, before DNS; here every name must live in somebody's zone, so a one-off `www` entry needs a whole zone |
| 4 | the gap is written down nowhere | §5.7 labels server selection *Approximate* and says nothing about suffixes, so the next reader re-derives this measurement |

## Ordered steps (one PR each)

1. **S - `ip domain-name <name>` / `no ip domain-name`** (**needs Jay's approval**). Validate as a DNS
   name: labels 1-63, whole name at most 253, no leading or trailing dot, no space (the vendor says "do
   not include the initial period"). Store `config.domainName: null` beside `dnsServers`
   (`engine/device.js:291`), receipt `Default domain: lab`, the `no` form restores null and says so.
   Print it in `show running-config` immediately above `ip name-server` (`engine/cli.js:10382`); save
   and restore it with `dnsServers` (`:1657`, `:1831`) so a reopened lab keeps it.
2. **M - the suffix search, in `resolveName()`.** When `qname` has no dot, ask `qname` first and then
   `qname + '.' + config.domainName`; stop at the first server that answers either, and return
   `askedNames: ['www','www.lab']` and `resolvedName: 'www.lab'` alongside today's fields. A qualified
   query takes exactly today's path. `ping` and `traceroute` keep quoting what was typed, and the
   failure tail (`_resolveFailureLines()`, `engine/cli.js:7031`) gains `- tried "www" and "www.lab"`
   only when a domain is configured, so a lab with none reads exactly as it does now.
3. **S - `show hosts`.** Four fixed lines in the vendor's wording, then the table header:
   `Default domain is lab` (or `Default domain is not set`), `Name/address lookup uses domain service`,
   `Name servers are 10.0.0.2` (or `255.255.255.255`, the broadcast fallback `_domainServersFor()`
   already names at `:6972`), then `Host Flags Age Type Address(es)` with no rows until step 4. One
   branch in `_show()` beside `show ip dns`, one row in the `show ?` index (`:1212`). Vendor shape:
   <https://www.cisco.com/c/en/us/td/docs/ios-xml/ios/fundamentals/command/xe3se/3850/fundamentals-xe-3se-3850-cr-book/show-commands-xe-3se.pdf>
   (**needs Jay's approval** - a new view).
4. **S - `ip host <name> <address>` / `no ip host <name>`** (**needs Jay's approval**). A map
   `config.hosts = {name: address}`, consulted first in `resolveName()` and reported as
   `resolvedName`, `status: 'OK'`, `server: 'static'`; printed in running-config above `ip domain-name`
   and as `(perm, OK) 0 IP <addr>` rows in `show hosts`. A name typed twice replaces, and the receipt
   says which. `no ip host <name>` removes one, bare `no ip host` clears the map.
5. **S - docs.** The `docs/CLI.md` DNS row (`:391`) gains `ip domain-name` and `ip host`; a `ping www`
   transcript lands beside the NXDOMAIN ones (`:2051`); the Approximate row at `docs/SIMULATION.md:641`
   becomes "no search list, one suffix; no recursion"; `show hosts` joins the `show` table at
   `docs/CLI.md:39`.

## Risks, tests, sizes

- **The one behaviour change is a name that used to fail and now resolves.** No test asserts a
  *dotless* NXDOMAIN today - every failure fixture is qualified (`test/dns-console.test.js:98`
  `nope.lab`, `:109` `only-txt.lab`, `test/ping-ipv6-name.test.js:153` `nosuchname.lab`) - but add the
  guard case explicitly: a device with no `ip domain-name` must print byte-identical output for
  `ping www` before and after.
- The result shape is read by the console and by tests (`test/dns-wire.test.js:81`,
  `test/protocol-regression.test.js:1307`); the two new fields are additive and nothing is renamed.
- Both families: `ping ipv6 www` must resolve `www.<domain>` as an AAAA query and report NODATA (not
  NXDOMAIN) when only the A record exists - reuse the case at `test/ping-ipv6-name.test.js:173-185`.
- Do not touch the candidate walk, so `dns-resolver-choice.md` steps 2-5 apply unchanged; the suffix
  search happens before a server is chosen, on the query string.
- `show hosts` must not become a second `show ip dns`: no zone records, no cache, no `clear`.
- New `test/dns-domain-name.test.js`: validator refusals (`a..b`, a 64-character label, a leading dot,
  a name over 253), the running-config round trip (paste into a fresh device, compare the file), the
  suffix hit, the dotless miss with no domain, `ip host` beating a zone that also holds the name, and
  the four `show hosts` lines.
- Sizes: step 1 S, step 2 M, steps 3-5 S.

## Deliberately left out

- `ip domain list` (up to six suffixes tried in turn) and `ip domain-lookup` (turning resolution off) -
  one suffix is the case measured above, and a list changes the failure tail's wording again.
- The DHCP pool's `domain-name` option: that is a server *handing out* a suffix, the opposite
  direction, and `research/dhcp-pool-keyword-abbreviation.md:78` already records it unimplemented.
- The DNS answer cache, `show ip dns cache` and `clear ip dns cache`: `dns-resolver-choice.md` steps
  5-6 own them, and `show hosts` here prints the static table only.
- `ip host`'s IPv6 spelling, several addresses per name, and its use as an SSH/crypto name.
- A second translation line naming the qualified query: no vendor transcript has one, so the qualified
  name appears in the failure tail and in `show hosts` only.

## Issues this would close

None. The tracker holds zero open issues at 2026-12-09T00:37Z; this plan does not invent a number.
