// SPDX-License-Identifier: AGPL-3.0-only
import QtQuick 2.12
import QtQuick.Controls 2.12
import QtQuick.Layouts 1.12

Page {
    Look { id: look }
    Flickable {
        anchors.fill: parent
        // The height the column has, not the one it would like: asking a layout for that one lays it out again.
        contentHeight: col.height + 2 * look.edge
        clip: true
        ScrollBar.vertical: ScrollBar {}
        ColumnLayout {
            id: col
            x: look.edge; y: look.edge
            width: parent.width - 2 * look.edge
            spacing: look.gap
            Label { text: qsTr("What this is"); font.pixelSize: look.title; Accessible.role: Accessible.Heading }
            Label { Layout.fillWidth: true; wrapMode: Text.WordWrap; font.pixelSize: look.body; lineHeight: 1.3; opacity: 0.8; text: backend.aboutText }
            Label { Layout.topMargin: look.group - look.gap; text: qsTr("Privacy"); font.pixelSize: look.title; Accessible.role: Accessible.Heading }
            Label { objectName: "privacyText"; Layout.fillWidth: true; wrapMode: Text.WordWrap; font.pixelSize: look.body; lineHeight: 1.3; opacity: 0.8; text: backend.privacyText }
        }
    }
}
