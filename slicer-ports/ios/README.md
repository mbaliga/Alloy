# Alloy for iPhone and iPad

**Not released.** A preparation and inspection companion: import STL models, see whether they fit the plate, check a G-code file.
It does not slice, and passing the check does not mean that a file is approved for printing.

```
AlloyCore/   Swift package without a screen: G-code check, plate layout, STL reader, session. Tested on Linux and macOS.
AlloyApp/    The SwiftUI app. Written without Xcode at hand: built only online, never run on a device.
parity/      Makes the test corpus from the Android app's own Java classes.
```

Models and G-code are read and checked away from the main thread. The printer (A1 mini, A1 or P1S) is chosen on the Plate tab, and the
G-code check follows it. How far the head may go beside the plate is known for the A1 mini only; for the others such moves are named and not judged. No network, no telemetry.

Status and decisions: [`../docs/IOS_PORT.md`](../docs/IOS_PORT.md). What to try on a device: [`OWNER_VERIFY.md`](OWNER_VERIFY.md).
