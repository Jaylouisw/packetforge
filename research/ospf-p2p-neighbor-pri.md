# `show ip ospf neighbor`: what the Pri column says on a point-to-point link

**Question.** On a link that holds no DR/BDR election, what does the box print in the `Pri` column of
`show ip ospf neighbor` - the priority the port is configured with, the one its Hello carries, or
nothing at all?

## What is known

* **The printed cell is `0`, and the Hello still carries the configured value.** networklessons'
  point-to-point lab is the capture that shows both halves on one page: IOS XE 17.12.1, two routers on
  an Ethernet segment with `ip ospf network point-to-point`, the table reading
  `2.2.2.2  0  FULL/ -  00:00:31  192.168.12.2  Ethernet0/1`, and the Wireshark dump of the Hello that
  built that row showing `Router Priority: 1`. Their prose: "the priority is zero ... the hello packets
  still carry the router priority (1 by default) ... but it isn't used".
  <https://networklessons.com/cisco/ccnp-encor-350-401/ospf-network-type-point-to-point>
* **The same zero in the detail form.** A four-router lab on Cisco IOL (IOS XE 17.16, CML) prints the
  p2p row as `0  FULL/ -` and the detail block as `Neighbor priority is 0, State is FULL` - the box
  stating the value in words, so the zero is not a formatting choice of the table.
  <https://goldfishnetworks.com/concepts/ospf-neighbor-states>
* **A machine-kept capture says the same three times over.** ntc-templates' raw CLI text for this
  command (`tests/cisco_ios/show_ip_ospf_neighbor/cisco_ios_show_ip_ospf_neighbor.raw`) is four rows,
  three of them point-to-point interfaces, all `0`:
  `10.0.0.1  0  FULL/  -  ...  Port-channel1`, `10.0.0.2  0  FULL/  -  ...  Port-channel2`,
  `10.0.0.3  0  FULL/  -  ...  Vlan1000`. Only the broadcast row on that box carries a real priority.
* **A course textbook, on p2p-over-Ethernet.** Cisco Press, *CCNA 200-301 Official Cert Guide*,
  Volume 2, Chapter 21, Example 21-8:
  `2.2.2.2  0  FULL/  -  00:00:39  10.1.12.2  GigabitEthernet0/0/0`, with the surrounding text
  explaining that the dash "acts as a reminder that the link does not use a DR/BDR".
  <https://ptgmedia.pearsoncmg.com/imprint_downloads/cisco/bookreg/9780135792735/keytopics/9780135792735_ch21_KeyTopics.pdf>
* **The standard CCNA serial labs print zero too**, on 15.x images: `2.2.2.2  0  FULL/  -` over
  `Serial0/0/0`, repeated across three routers.
  <https://ccna.ilkom.unsri.ac.id/6/course/files/7.1.4.8%20Lab%20-%20Configuring%20OSPFv2%20Advanced%20Features.pdf>
  and <https://is.muni.cz/el/1433/podzim2016/PV233/um/laby/tyden8/8.2.4.5_Lab_-_Configuring_Basic_Single-Area_OSPFv2.pdf>
* **One capture prints `1`, and it is old.** Cisco's own "Initial Configurations for OSPF over a
  Point-to-Point Link" (Document ID 13687, updated 2007, "Cisco IOS Software Release 12.2(27)",
  Cisco 2500s) reads `2.2.2.2  1  FULL/ -  00:00:32  1.1.1.1  Serial 0`.
  <https://www.cisco.com/c/en/us/support/docs/ip/open-shortest-path-first-ospf/13687-15.html>
  This is the page the earlier note in this directory cites for the shape of the row
  (`research/show-ospf-neighbor-state.md`), and the `1` travelled with it.
* **And 12.x did not agree with itself.** The community thread on exactly this question has one 12.x
  router printing `10.192.254.7  0  FULL/ -` over `Serial0/0` and the router at the other end of the
  same circuit printing `10.192.254.13  1  FULL/ -` over `Serial1/0/0:0`; the accepted answer says IOS
  "assigns them both local priorities of zero" and then corrects itself: "the priority on
  point-to-point links does not appear to be consistent ... On some, one end is set to zero and the
  other is set to 1 ... I am guessing that there are IOS version differences".
  <https://community.cisco.com/t5/routing/point-to-point-t1-neighbor-priority-0/td-p/428692>
* **The box's other view declines to report the field on a p2p port at all.** In
  `show ip ospf interface serial 0` the line is `Transmit Delay is 1 sec, State POINT_TO_POINT,` -
  the comma and then the next line - where a broadcast port reads `Transmit Delay is 1 sec, State DR,
  Priority 1` (13687-15, and the same omission on 17.12 in the networklessons capture). So on a p2p
  link the priority is neither printed as itself nor zeroed locally: it is dropped.

## Verdict

The cell holds `0` on a point-to-point adjacency, and that `0` is not the Hello's priority: a modern
box sends `Router Priority: 1` inside the Hello and prints `0` in the table, because the number the
column reports is the one the election would have used and no election runs there. The single
capture that prints `1` is IOS 12.2(27), from a version whose own two ends disagree; every 15.x, 16.x
and 17.x capture in hand - five independent ones, one of them a raw machine-kept file - prints `0`.
This console follows the modern image.

The rule is a *display* rule, so the neighbour record keeps the far port's real Hello priority: that
number is what an election on a broadcast segment compares, and zeroing it in the record would make
the console unable to explain its own `FULL/DR`. `engine/simulator.js` therefore stamps each row with
`p2p` and `engine/cli.js` prints `0` for a `p2p` row only (`test/show-ospf-p2p-pri.test.js`).

The console's own `show ip ospf interface` table keeps printing the port's configured priority on a p2p
port, and that is not a disagreement: its `Pri` column is the local Hello priority, the value the box
really does send, and IOS's own detail block handles the same asymmetry by omitting the field on a p2p
port rather than printing a zero.

## What is unresolved

* **Whether the zero survives a configured priority.** Every modern capture in hand is of a port at
  the default 1; none has `ip ospf priority 200` on the far end of a *point-to-point* link with the
  table beside it. This console prints `0` regardless (no election, no priority), which is how the 12.x
  thread describes the rule; one paste from a 17.x box with a non-default far-end priority would
  confirm it or break it.
* **Point-to-multipoint.** The p2mp network type also elects no DR, and captures of `FULL/ -` on it are
  common, but none in hand shows the `Pri` cell on a p2mp row. This model has no p2mp type, so the
  question cannot arise here yet.
* **The `FULL/  -` spacing** (two spaces before the dash in the ntc capture, one in Cisco's prose) is
  the untouched open item of `research/ospf-neighbor-table-layout.md`.
* **A p2p row on an interface whose network type was set by hand.** This model's only p2p link is a
  serial port (`isSerialPort()`); `ip ospf network point-to-point` is not a command it has, so the
  Ethernet captures above are evidence for the rule, not cases it can produce.
