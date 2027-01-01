// SPDX-License-Identifier: AGPL-3.0-only
// The few sizes of this app, the same as in the other Alloy apps. Colours come from the system's own theme, light or dark.
import QtQuick 2.12

QtObject {
    // From the edge of a page, between things that belong together, and between groups.
    readonly property int edge: 16
    readonly property int gap: 8
    readonly property int group: 24
    readonly property int corner: 20
    readonly property int touch: 48
    // What is read first, what is read, and what stands beside it.
    readonly property int title: 20
    readonly property int body: 14
    readonly property int small: 12
}
