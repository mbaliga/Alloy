# iOS owner verification checklist (NEEDS-DEVICE-VALIDATION)

Nothing below has been run by anyone. Tick only what you saw on a device. Record the device, iOS version, and commit.

## Build
- [ ] `ios.yml` `app-macos` job is green (first run will likely fail on SwiftUI type errors; fix and re-run).
- [ ] Simulator build launches to the Models tab.

## Models / Plate
- [ ] Import a binary STL and an ASCII STL from Files; dimensions match your CAD to 0.1 mm.
- [ ] Import a >200 MB file: refused with a clear error, no crash.
- [ ] Two or three parts arranged on the plate of the A1 mini, and of the A1 and P1S after choosing them (nothing in the front left corner of the P1S); rotated parts show a dashed outline and "(90 deg)".
- [ ] A part taller than the chosen printer is reported, not silently accepted.
- [ ] Deleting a model by swipe updates the Plate tab.

## G-code
- [ ] A known-good Alloy/A1 Mini G-code passes; one with a move beyond 180.5 mm fails with a line number.
- [ ] A print of Bambu Studio for an A1 and one for a P1S pass, each with a note that the head goes past the plate. How far it goes there is the
  number this check lacks for both printers.
- [ ] A `.gcode.3mf` can be chosen and is refused with what it is, without a verdict.
- [ ] A large (50 MB+) G-code and a large STL do not crash or stall the screen (both are read on another thread), and a spinner shows meanwhile.
- [ ] Choosing another printer takes the verdict away; the same file checked again is judged by the new plate.

## Privacy
- [ ] Proxy/Little Snitch-style check: the app opens no connections.
- [ ] About screen text is accurate for how you distribute the build.

## Not testable yet (do not expect): slicing, 3MF/OBJ/STEP import, printer LAN, 3D viewport.
