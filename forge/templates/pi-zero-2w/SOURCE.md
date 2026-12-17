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
- The microSD socket and the camera connector are not modelled (positions are not dimensioned in the drawing).
  Add keep-outs and cutouts for them in the pcb block before printing.
- The tapered (bullet) style used to cut across the board corners and fail the exact check; its snout is now an addition in front of the straight body (12 mm longer), and all three styles pass on this board (`test_occt.mjs`, "starter board").

## Flipper Zero Wi-Fi Developer Board (ESP32-S2)

Not included. The public documentation (docs.flipper.net) gives no mechanical dimensions, the Flipper
Devices repository has only a blank external-module model (GPL-3.0), and the forum states there is no
official CAD. Rather than invent numbers, it was left out until a dimensioned drawing is published.

## Starter board (src/starter.js)

Forge opens on this same board as six boxes built in code (board, a 12 x 12 mm chip, mini HDMI, two micro-USB, the header footprint). The Flipper Zero Wi-Fi developer board was looked at again for the starter and is still not used: Flipper's documentation has schematics but no mechanical dimensions, and retailer listings give conflicting sizes. The chip size and place (assumed), the part heights and the 1.5 W (assumed typical load) are not from the drawing.
