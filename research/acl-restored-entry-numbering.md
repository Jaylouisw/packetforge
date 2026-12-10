# What number does an entry keep when the entry in front of it is dropped?

**Question.** `restoreAcls()` (#2223) drops an access-list entry no packet can match and keeps the rest, and the
kept entries carry no `sequence` of their own - the engine numbers them by position (`sequenceOf()`,
`engine/acl.js`, "the first entry is assigned a sequence number of 10, and successive entries are incremented by
10"). So a document whose entries printed `10`, `20`, `30` comes back printing `10`, `20` when the middle one is
refused. Is that renumbering what a box does, or should the survivors keep the numbers the document showed?

**What the vendor says.**

* "For backward compatibility with previous releases, if entries with no sequence numbers are applied, the first
  entry is assigned a sequence number of 10, and successive entries are incremented by 10" - Security and VPN
  Configuration Guide, Cisco IOS XE 17.x, *IP Access List Entry Sequence Numbering*,
  https://www.cisco.com/c/en/us/td/docs/routers/ios/config/17-x/sec-vpn/b-security-vpn/m_sec-acl-seq-num.html
  (the same sentence is in the 12.4T and 15.2E Security Configuration Guides).
* "Sequence numbers are not nvgened. That is, the sequence numbers themselves are not saved. In the event that the
  system is reloaded, the configured sequence numbers revert to the default sequence starting number and increment
  from that number." - same page.
* Deleting an entry does not renumber its neighbours; moving them is a separate command,
  `ip access-list resequence <name> <start> <increment>` ("Resequences the specified IP access list using the
  starting sequence number and the increment of sequence numbers") - same page.

**What that means here.** The loader is a reload door, not a live session: a document is what a box was, written
down, and read back into a fresh board. A box that reloads *does* renumber from 10 by 10, because the numbers were
never in NVRAM. Numbering the survivors by their new position is therefore the same answer a reload gives, and
handing them the numbers the dropped entry's neighbours printed would be the answer a *session* gives - a different
door.

**Left alone, then.** No code change follows from this note. `restoreAcls()` keeps the entries it keeps and lets
`sequenceOf()` number them, which is what a box that was saved and reloaded prints. The neighbouring fault is
answered instead: an entry whose port *value* is not a port number was still being restored, because #2223's
`aclEntryProblem()` stops reading at the operator (see `test/acl-port-value-not-a-port.test.js`).

**Unresolved.** Two things this note cannot settle from documentation. (1) The engine does keep a `sequence` an
entry states explicitly, and a reload renumbers everything - so a document with typed numbers is not quite the
NVRAM the vendor describes; whether the document should behave like NVRAM or like a snapshot of a live session is a
product decision, not a vendor fact. (2) The nvgen statement is written for named lists in those guides; whether the
numbered lists this console models (`access-list 100 permit ...`) behave identically on every image is not stated
anywhere in `research/`. What would settle both: a transcript of a numbered list saved with `copy run start`,
reloaded, and printed by `show access-lists` - and the same list after `no 20` in a live session, for comparison.
