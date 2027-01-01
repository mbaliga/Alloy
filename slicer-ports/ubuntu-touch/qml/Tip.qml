// SPDX-License-Identifier: AGPL-3.0-only
// An i that says more when it is tapped, so that the page itself stays short.
import QtQuick 2.12
import QtQuick.Controls 2.12

ToolButton {
    id: tip
    property string about: ""
    property string words: ""
    Look { id: look }
    implicitWidth: look.touch
    implicitHeight: look.touch
    text: "i"
    font.family: "monospace"
    font.bold: true
    onClicked: more.open()
    Accessible.name: about

    Popup {
        id: more
        parent: Overlay.overlay
        readonly property real roomX: parent ? parent.width : 0
        readonly property real roomY: parent ? parent.height : 0
        x: Math.round((roomX - width) / 2)
        y: Math.round((roomY - height) / 2)
        width: Math.min(roomX - 2 * look.edge, 420)
        padding: look.group
        modal: true
        background: Rectangle { color: tip.palette.window; radius: look.corner }
        contentItem: Column {
            spacing: look.gap
            Label { width: parent.width; wrapMode: Text.WordWrap; text: tip.about; font.pixelSize: look.title }
            Label { width: parent.width; wrapMode: Text.WordWrap; text: tip.words; font.pixelSize: look.body; opacity: 0.8 }
        }
    }
}
