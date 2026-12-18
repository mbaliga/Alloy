# Raspberry Pi Zero 2 W sample

Source: Raspberry Pi Ltd, "Raspberry Pi Zero 2 W mechanical drawing"
https://datasheets.raspberrypi.com/rpizero2/raspberry-pi-zero-2-w-mechanical-drawing.pdf
(the Zero 2 W product brief and datasheet are on the same site). Raspberry Pi publishes the board hardware
documents openly; the mechanical drawing carries no explicit open-source licence text, so only the numbers
(facts) are used here and the drawing itself is not copied. No logos or artwork are included. The sample
itself is part of Alloy and uses the [Alloy Paid Commercial Licence](../../LICENSE).

## Verified from the drawing (all dimensions in mm)

| Value | Used as |
|---|---|
| 65 x 30 board | outline, x = -32.5..32.5, z = -15..15 |
| 3.5 hole offset from each edge | four mounting holes at (+/-29, +/-11.5), i.e. 58 x 23 spacing |
| 29 from left hole to header centre line | GPIO footprint centred on the board length |
| 12.4 / 41.4 / 54 from the left edge | centres of the mini HDMI, USB data and USB power connectors |

The drawing was read as a rendered image and the extracted dimension text; positions were cross-checked by
scale (4.3 px per mm). Re-check against the PDF before manufacturing anything.

## Assumptions (not on the drawing, mark before relying on them)

- Mounting hole diameter 2.75 mm (M2.5 clearance as commonly quoted; the drawing gives only the offsets).
- Board thickness 1.6 mm, standoff 2 mm under the board.
- Connector bodies: mini HDMI 11.2 wide x 3.2 high x 6.5 deep, micro USB 7.5 wide x 3 high x 6 deep.
- GPIO header: 2 x 20 at 2.54 mm pitch, 5.1 mm body, 8.5 mm tall above the board (the Zero 2 W ships
  unpopulated; this is a keep-out for a soldered header).
- Header row position along the 30 mm width (3.5 mm from the long edge) is read from the picture.
- The microSD socket and the camera connector are not dimensioned in the drawing: this pcb block leaves them out, and
  the starter board (below) places them where they are assumed to be. Add keep-outs and cutouts for them in the pcb block before printing.
- The tapered (bullet) style used to cut across the board corners and fail the exact check; its snout is now an addition in front of the straight body (12 mm longer), and all three styles pass on this board (`test_occt.mjs`, "starter board").

## Flipper Zero Wi-Fi Developer Board (ESP32-S2)

Not included. The public documentation (docs.flipper.net) gives no mechanical dimensions, the Flipper
Devices repository has only a blank external-module model (GPL-3.0), and the forum states there is no
official CAD. Rather than invent numbers, it was left out until a dimensioned drawing is published.

## Starter board (src/starter.js)

Forge opens on a Pi Zero-size board in this same form factor, built in code from the numbers above (nothing downloaded, no vendor model
copied, no third-party CAD). It is a fully detailed board, each part a named solid with its own role and keep-out, as an imported board's:

| Part | Size (mm) | Place | From |
|---|---|---|---|
| BOARD | 65 x 30 x 1.6, corners rounded r 3 | x -32.5..32.5, y -15..15 | outline: drawing; corner radius: assumed |
| 4 mounting holes | 2.75 through | (+/-29, +/-11.5), on the asset as its holes | positions: drawing; diameter: assumed |
| RP3A0 SoC | 12 x 12 x 1.3 | centre (-2, 1) | assumed |
| MINI_HDMI | 11.2 x 6.5 x 3.2 | centre 12.4 from the left end, on the long edge | centre: drawing; body: assumed |
| USB_DATA, USB_POWER (micro USB) | 7.5 x 6 x 3 | centres 41.4 and 54 from the left end | centres: drawing; bodies: assumed |
| MICRO_SD_SOCKET (push-push) | 11.5 x 11.5 x 1.4 | left end, y -4..7.5 | assumed |
| CAMERA_CONNECTOR (22-way 0.5 mm FPC, CSI) | 4.2 x 17 x 1.2 | right end, centred | assumed |
| GPIO_HEADER (assumed height): 2 x 20 at 2.54 mm, fitted | 50.8 x 5.08 x 8.5 | centred on the length, centre line 3.5 from the long edge | line: drawing; height: assumed (the board ships without a header, so this is its keep-out) |
| RUN_PADS, TV_PADS (two holes each, bare copper) | 1.8 x 3.8 x 0.1 | near the right and left of the board | assumed |

Designed with the defaults, the mini HDMI, both micro USB, the microSD socket and the camera connector get openings; the chip, the
header and the test pads stay inside. Every style and architecture passes the exact check on it (`test_starter.mjs`, `test_occt.mjs`).
The chip size and place, the part heights, the microSD, camera connector and test pad places and the 1.5 W (assumed typical load) are not
from the drawing: re-check against the PDF before making anything. The Flipper Zero Wi-Fi developer board was looked at again for the
starter and is still not used: Flipper's documentation has schematics but no mechanical dimensions, and retailer listings give
conflicting sizes.
