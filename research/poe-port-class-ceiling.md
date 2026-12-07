# A 15.4 W socket cannot book 21 W: the PSE port's class is a ceiling

**Question (one, narrow).** A powered device whose inlet states more than 15.4 W - an 802.3at, Class 4
device such as a 21 W access point or the 18 W Hikvision PTZ - is plugged into an **802.3af** PSE port.
Does the switch refuse it, power it at the af maximum, or power it and book the device's own figure?

**Verdict: it powers it, and the PSE books its own class maximum - 15.4 W on an af socket.** A PSE does not
refuse a Class 4 device because the port is af; it under-provisions it. And what it *reserves* is a class
bucket, not the device's printed draw:

> "The initial allocation for Class 0, Class 3, and Class 4 powered devices is 15.4 W. When a device starts
> up and uses CDP or LLDP to send a request for more than 15.4 W, it can be allocated up to the maximum of
> 30 W."
> - *Software Configuration Guide, Cisco IOS Release 15.2(4)E (Catalyst 3750-X and 3560-X)*, Configuring PoE,
>   <https://www.cisco.com/c/en/us/td/docs/switches/lan/catalyst3750x_3560x/software/release/15-2_4_e/configurationguide/b_1524e_consolidated_3750x_3560x_cg/b_1524e_consolidated_3750x_3560x_cg_chapter_010010.html>
>   (the same note, word for word, in the Catalyst 9300 16.6, 16.12, 17.15 and 17.18 guides, and in the
>   Catalyst Digital Building 15.2(7)E guide)

and the case where 30 W is booked without any negotiation:

> "When a class 4 device gets detected, Cisco IOS allocates 30W without any CDP or LLDP negotiation. ...
> Power budget allocation for a class-4 device is 30W if 2-event classification is enabled on the port,
> else it is 15.4W."
> - *Troubleshoot Power over Ethernet on Catalyst 9000 Switches*, Cisco document 215636 (updated 2024-09-05),
>   <https://www.cisco.com/c/en/us/support/docs/switches/catalyst-9200-series-switches/215636-troubleshooting-power-over-ethernet-poe.html>

The per-type figures the buckets come from:

| PoE type | Class | PSE budget | PD receives |
|---|---|---|---|
| Type 1, 802.3af | 0-3 | 15.4 W | 12.95 W |
| Type 2, 802.3at | 4 | 30 W | 25.5 W |
| Type 3, 802.3bt | 5, 6 | 60 W | 51 W |
| Type 4, 802.3bt | 7, 8 | 90 W | 71 W |

- *Cisco UPOE+: The Catalyst for Expanded IT-OT Convergence* (white paper), Table 1,
  <https://www.cisco.com/c/en/us/solutions/collateral/enterprise-networks/nb-06-upoe-plus-it-ot-wp-cte-en.html>

So on an af socket there is no bucket above 15.4 W to book: the port powers the device and reserves 15.4 W,
and the device either negotiates itself down, sheds features, or browns out. That last part is the device's
problem, not a refusal by the PSE.

## What this model did, and what changed

`Simulator.computePoe()` walked the PSE ports in port order, read the powered device's `poeIn`, and billed
that figure against the budget. It never read the **serving** port's own wattage (`poeOut`, which the
catalogue states per socket: 15.4 / 30 / 60 / 90). A 21 W UniFi U7 Pro on a UDM-SE Port 3 - a 15.4 W 802.3af
socket, per Ubiquiti's own "Max. PoE wattage per port by PSE PoE: 15.4W / PoE+: 30W" - was booked 21 W of a
port that can only source 15.4 W: 5.6 W of budget spent on a promise the hardware cannot keep, and a Power
cell in `show power inline` no af PSE could print.

Changed:

* `engine/simulator.js`: `poePortCeiling(iface)` returns the socket's declared wattage, and the allocation is
  `min(poeIn, poeOut)`. **The budget test still runs against the device's ask, not the capped booking**, which
  is what keeps every existing refusal: a 32 W device on a 26 W jack (Planet POE-E201) and a 25.5 W AP on a
  15 W jack (Teltonika OTD140) are still denied, with the ask in the sentence - "32 W requested, 26 W left" -
  instead of silently becoming a 26 W fit. A box denies a port when the power it must reserve exceeds what is
  left; the ask is the honest upper bound on that reserve, and the booking that follows is the capped figure.
  The port entry keeps the device's ask as `requested` when the two differ, so the state payload can say
  "asked 21 W, given 15.4 W" without recomputing the ceiling.
* `web/app.js`: the panel's `poeSummary()` is a display mirror of the same walk and carries the same ceiling;
  `test/ui-render.test.js` already asserts the two agree.
* `test/poe-port-class-ceiling.test.js` (22 assertions): UDM-SE Port 3 (15.4 W af) + U7 Pro (21 W) books
  15.4 W, stays `on`, prints `Port 3  auto  on  15.4  UniFi U7 Pro-AP1` and `Used:15.4(w)`; the same device on
  Port 1 (30 W at) books 21 W; an inferred 15.4 W on the Aruba CX 6000 (a Class 4 PoE switch that prints its
  budget but no per-port figure) does not cap it, because a guess is not a hardware limit; and a
  `poeOut: true` socket - hardware that says it sources power but states no wattage - keeps the printed-draw
  bill, because a silence is not a 15.4 W claim.

Three kinds of port are left uncapped on purpose:

* `poeOut: true` states that a socket sources power but no wattage - the catalogue uses that form on 1645
  declarations (893 of them beside `poeOutClass: "PoE+"`), and turning "sources power" into "15.4 W" would be
  an invention.
* `poeOutDeclared: false` marks a port whose 15.4 W the engine inferred for a switch that never printed a
  per-port figure: that guess is a default, not a hardware limit, and enforcing it turned every templated
  802.3at switch into an 802.3af one - the Aruba CX 6000 "370 W Class 4 PoE" could no longer fund the 21 W AP
  it exists for (the suite caught this).
* **60 W and above is left alone.** The evidence covers Type 1/2: the class-0/3/4 bucket and its 15.4 W
  initial allocation. Whether a 60 W Type 3 PSE may power a 90 W Class 8 PD is 802.3bt's mutual-identification
  rule, not the Cisco guide quoted above, and nothing in hand states it. So a 60 W outlet keeps the plain bill
  and the existing refusal - `test/uacc-lr-endpoint-poe-out.test.js` pins "90 W requested, 60 W left" on the
  UACC-LR-Endpoint, and it still holds. A declared number below 60 W is a ceiling; a guess is not.

Two existing tests encoded the old rule and were corrected with the engine: `test/ubiquiti-g6-ptz-poe.test.js`
asserted that a 24.5 W PTZ on a 15.4 W UDW outlet was "billed the full 24.5 W" - the bug, stated as a
requirement - and now asserts the 15.4 W ceiling with the 24.5 W ask beside it.

## What is known, inferred, and unresolved

* **Known:** the class buckets and the initial 15.4 W allocation for class 0/3/4; 30 W only with 2-event
  classification or after LLDP/CDP negotiation; the type/class/PSE/PD wattage table (sources above).
* **Inferred:** that an af PSE powers a class-4 device rather than refusing it. Cisco's guides describe the
  allocation for class 4 on af-capable hardware and name no refusal path; the 9000 troubleshooting document
  also lists an `INVALID IEEE CLASS` syslog variant, whose body could not be retrieved from the rendered page,
  so a refusal mode may exist on some platforms for a *malformed* class rather than a class-4 signature.
  What would settle it: a capture of `show power inline` on an af-only Catalyst with a class-4 PD attached -
  `auto on 15.4 ... 4 15.4` would confirm, `faulty` / `power-deny` would refute.
* **Unresolved - and the reason this is a ceiling, not a class model:** a real PSE books *by class*, so a
  Class 3 PD drawing 12.95 W is still reserved 15.4 W, and a Class 4 PD on an at port without 2-event is
  reserved 15.4 W even though this model bills 18 W there. Modelling that needs a PD-side class
  (`poeInClass`) which the schema does not have, plus a per-port 2-event flag. That is a data-model feature,
  deliberately not taken here.
* **Unresolved:** the device's fate when under-provisioned. This model keeps the port `on` and the device up;
  a real 21 W AP on 15.4 W may boot with its radios disabled, and the 18 W PTZ may drop its IR illuminator.
  A degradation model needs vendor statements per device, not a rule.
* **Unresolved:** `power inline port 2-event`, `power inline static max`, and power policing (the cutoff power
  that turns a port off when the draw exceeds the allocation) are not modelled; the 9000 document's
  "SHUT OVERDRAWN" syslog is their visible half.
