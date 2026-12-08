# The UniFi AI shelf: twelve cameras, one class-shaped silence

Read date: 2026-12-08. Source: `techspecs.ui.com`, one page per model, the
"Hardware" block of each. Every row below was read off the rendered page, not a
datasheet PDF, and every page prints the same three labels: **Max. Power
Consumption**, **Supported Voltage Range**, **Power Method**.

| Model | Slug | Max. Power Consumption | Power Method | Voltage | `poeIn` before | `poeIn` now |
|---|---|---|---|---|---|---|
| UVC-AI-360 | `uvc-ai-360` | 8.64W | PoE | 37—57V DC | none | 8.64 |
| UVC-AI-Dome | `uvc-ai-dome` | 10W | PoE | 42.5–57V DC | none | 10 |
| UVC-AI-DSLR | `uvc-ai-dslr` | 17.77W (With lens working) | PoE+ | 37—57V DC | none | 17.77 |
| UVC-AI-LPR | `uvc-ai-lpr` | 25.5W | PoE+ | 42.5–57V DC | none | 25.5 |
| UVC-AI-MS-2 | `uvc-ai-ms-2` | 25W | PoE+ | 42.5–57V DC | none | 25 |
| UVC-AI-MS-4 | `uvc-ai-ms-4` | 34.6W | PoE++ | 42.5–57V DC | none | 34.6 |
| UVC-AI-Pro | `uvc-ai-pro` | 11W (22W with Enhancer) | PoE | 37-57V DC | 11 | 11 |
| UVC-AI-PTZ | `uvc-ai-ptz` | 51W | PoE++ | 42.5–57V DC | none | 51 |
| UVC-AI-PTZ-Precision | `uvc-ai-ptz-precision` | 51W | PoE++ | 42.5–57V DC | none | 51 |
| UVC-AI-Theta | `uvc-ai-theta` | 12.5W | PoE | 37—57V DC | none | 12.5 |
| UVC-AI-Theta-Pro | `uvc-ai-theta-pro` | 12.5W | PoE | 37—57V DC | none | 12.5 |
| UVC-AI-Turret | `uvc-ai-turret` | 20W | PoE+ | 42.5–57V DC | none | 20 |

## What the silence cost

`engine/media.js` `derivePortHardware()` fills a port with no `poeIn` from
`isPoePd()`, which answers yes for `category: "camera"` and books **12.95 W** -
802.3af Class 3's allotment at the powered device. Twelve cameras therefore
asked for 12 × 12.95 + the AI Pro's stated 11 W = **153.45 W**, against the
**279.51 W** their own pages print. The error is not one-directional: the AI 360
was over-billed 4.31 W, the PTZ under-billed 38.05 W, and the two cancel on a
shelf that holds both - which is exactly how a wrong per-port figure survives a
right-looking total.

## The three shapes on this shelf

1. **PoE (af), a few watts to 12.5 W.** AI 360, AI Dome, Theta, Theta Pro. The
   guess was the right class and the wrong camera; 12.5 W sits 0.45 W inside the
   12.95 W af envelope, so the Theta pair is the one case where the class
   allotment was nearly the answer.
2. **PoE+ (at), 17.77 W to 25 W.** AI DSLR, AI LPR, AI MS-2, AI Turret. All four
   fit a 30 W Type 2 port with room, and all four were booked at 12.95 W - below
   what a Type 2 port must reserve.
3. **PoE++ (bt), 34.6 W and 51 W.** AI MS-4, AI PTZ, AI PTZ Precision. Past the
   30 W a Type 2 port puts on the cable, so these are the only three that cannot
   run off an at switch at all. 51 W is Type 3's PD ceiling exactly; the two PTZ
   rows are 51 W for different cameras (22x and 31x optical), which is the one
   place on the shelf where an identical figure is not a copy-paste.

## Notes that decide a figure

- **AI DSLR: "17.77W (With lens working)".** The qualifier is Ubiquiti's. A body
  with no lens is not a camera, so the lens-fitted figure is the draw, and 17.77
  is recorded without rounding.
- **AI LPR: 25.5W.** Read as a class reservation on sight, and it is not one:
  Ubiquiti prints 25.5 W for this camera, which happens to be 802.3at Type 2's
  allotment at the PD. The difference from the epmp 3000 case is only attribution
  - there the 25.5 W was ours, here it is the vendor's.
- **AI Pro: 11 W / 22 W.** The Enhancer is a clip-on IR illuminator, billed where
  it is fitted, so the inlet keeps 11 W (already true; `test/camera-class4-
  ceiling-watts.test.js` pins it). What was missing was the capability pair: the
  sheet said "A PoE+ 802.3at device" in prose and its `capabilities` array held
  neither `poe-pd` nor `802.3at`. Both are there now.
- **Theta and Theta Pro: 12.5 W each.** The camera is a hub plus a tethered lens;
  the RJ45 is the hub's, and the sheet's powering rows name no second socket. One
  inlet per file, and the lens is not a port the simulator cables.
