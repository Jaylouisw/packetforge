# The Hikvision PTZ that printed 18 W and was billed 25.5 W

**Question (one, narrow).** `devices/hikvision/ds-2de4a425iw-de.json` (DS-2DE4A425IW-DE, the 4 MP
25x IR PTZ) carried `poeIn: 25.5` - the 802.3at Class 4 PD allotment - while its own `description`
said "draws up to 18 W" and its own `notes` said "25.5 W at the PSE, 18 W actual". Which figure does
Hikvision print for this camera, and which one should the allocator bill?

**Verdict: Hikvision prints 18 W, twice, and the inlet now draws 18 W.** The Class 4 current row
(0.6 A) is what produced 25.5 in the first place; it is the standard's current limit at the port's
minimum PoE voltage, not a consumption figure. The camera still needs an 802.3at port - 18 W is
above the 15.4 W an 802.3af PSE reserves - so the class requirement is real; it just is not the
wattage the port is billed.

## What the vendor prints

The catalogue's `sourceUrl` is the (S6) product page, whose datasheet
(<https://download.discomp.cz/hikvision/datasheets/DS-2DE4A425IW-DE_S6.pdf>, read 2026-12-07, HTTP
200) prints one power row and one Ethernet row:

```
General
Power        12 VDC, Max. 18 W; PoE (802.3at)
Interface
Ethernet Interface   1 RJ45 10M/100M self-adaptive Ethernet port
```

The earlier (B) revision of the same sheet
(<https://download.discomp.cz/hikvision/Datasheets/DS-2DE4A425IW-DE-B.pdf>, same day) splits the same
figure into the two rows that explain the confusion:

```
Power   12 VDC, 3.33 A & PoE (802.3 at), 42.5 to 57 VDC, 0.6 A, class4
        Max.:18 W, including max. 5W for IR
```

Three vendor-hosted copies of the older text print the same maximum against the same class:
Hikvision's own US datasheet
(`hikvision.com/content/dam/hikvision/ca/product/datasheet/vs_nip_ds-2de4a425iw-de_021420na.pdf`:
"12 VDC and PoE+ (802.3at, class 4), maximum:18 W (IR maximum: 5 W)"), an Eanixter-hosted copy
("12 VDC/PoE+, 18 W"), and the A1 Security copy ("Max.:18 W (IR Max.5 W)").

## Where 25.5 came from, and why it is the wrong column

802.3at Class 4 is a 30 W PSE port: 0.6 A is the class's maximum current, and 0.6 A x 42.5 V (the
lowest voltage a PoE+ PSE may present) is 25.5 W - the PD allotment every class-4 datasheet quotes.
So 25.5 W is arithmetic over the sheet's current row, and 18 W is the vendor's measured maximum. The
two answer different questions: what the standard lets this class of PD take, and what this box takes.
The catalogue's own schema settles which one `poeIn` holds - "watts this port draws"
(`docs/DEVICE_SCHEMA.md`, interface table) - and every other inlet corrected in this pass holds the
printed draw, not the allotment.

The 18 W is the whole box including the illuminator: the (B) sheet's parenthetical says "including
max. 5W for IR", so a night-time PTZ with the lamp at full is still inside 18 W. That retires the old
note's parting claim - "Pan/tilt burst current is the reason to leave headroom on the port": the
burst is inside the printed maximum, and a PSE resized on top of 18 W would reserve a figure no
Hikvision document prints.

## What the catalogue now says

* `poeIn: 18` on `eth0` (was 25.5).
* The notes name both revisions, quote both rows, and record that 25.5 W was the class-4 allotment
  so the next reader does not restore it as a correction.
* `description` is unchanged - it already said 18 W, which is exactly why the file contradicted
  itself.

`test/hikvision-ptz-draw.test.js` (40 checks) pins the socket, the derived hardware, the prose/field
agreement, and the ratchet on the same vendor's 8-port 110 W switch (`ds-3e0510p-e`): eight PTZs at
18 W fund six (108 W, two refused 2 W short); at the old 25.5 W they fund four (102 W, 8 W left
unspent). The refusal sentences are the engine's own, quoted port by port.

## What is inferred, not printed

1. **That the IR share is inside the maximum, not on top of it.** The (B) sheet's "including max.
   5W for IR" says so in words; the (S6) sheet drops the parenthetical and prints only "Max. 18 W".
   Reading the S6 row as "18 W plus IR" would need a second number on the page, and there is none.
2. **That PoE input is the inlet that matters.** The 12 VDC row is a separate supply; this model
   bills one active inlet per device, which is what the box does - it takes one or the other.
3. **That Class 4 is the detection class on every build.** The (S6) sheet prints "PoE (802.3at)"
   without the class word; the (B) sheet and both reseller copies print "class 4". Nothing in the
   engine reads a PD class today, so the distinction changes no number - it is recorded because the
   first class-aware allocator will want it.

## What remains unresolved

* **Whether an 802.3af port refuses this camera, in the vendor's words.** 18 W is above the 15.4 W
  an af PSE reserves, so the camera cannot be powered from one - but this model has no per-port
  class gate, so the engine funds it from any PSE with 18 W left, including an af-only box whose
  hardware would negotiate class 4 and fail. A capture of an af-only switch refusing this camera
  (or a Hikvision note naming the failure mode) would settle what the refusal should say.
* **The sibling PTZs.** `devices/hikvision/` holds this one PTZ; the 2-series and 6-series models
  are not in the catalogue. Each needs its own power row read the same way - the family habit is one
  maximum with the IR share in parentheses.
* **The door station.** `devices/hikvision/ds-kv8113-wme1-c.json` still sits at 12.95 W, the Class 3
  allotment. Its datasheet was not read in this pass; it is the next entry at this vendor with the
  same shape of question.

## Sources

* DS-2DE4A425IW-DE (S6) datasheet: <https://download.discomp.cz/hikvision/datasheets/DS-2DE4A425IW-DE_S6.pdf> (read 2026-12-07).
* DS-2DE4A425IW-DE (B) datasheet: <https://download.discomp.cz/hikvision/Datasheets/DS-2DE4A425IW-DE-B.pdf> (read 2026-12-07).
* Hikvision US datasheet, same model, older revision: <https://www.hikvision.com/content/dam/hikvision/ca/product/datasheet/vs_nip_ds-2de4a425iw-de_021420na.pdf>.
* Hikvision DS-3E0510P-E datasheet (the 110 W PSE used in the test): <https://assets.hikvision.com/prd/public/all/doc/m000008119/DS-3E0510P-E_Datasheet_20240308.pdf>.
* `docs/DEVICE_SCHEMA.md`, interface table: `poeIn` is "watts this port draws".
