// SPDX-License-Identifier: AGPL-3.0-only
import QtQuick 2.12
import QtQuick.Controls 2.12
import QtQuick.Layouts 1.12

Page {
    Look { id: look }
    ColumnLayout {
        anchors.fill: parent
        anchors.margins: look.edge
        spacing: look.edge
        HonestyBanner { Layout.fillWidth: true }
        FilePicker {
            Layout.fillWidth: true
            pickerId: "gcode"
            several: false
            buttonText: qsTr("Open G-code")
            pathHint: "/home/phablet/Documents/part.gcode"
            onPicked: if (urls.length > 0) backend.inspectGcode(urls[0])
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: look.gap
            Label {
                Layout.fillWidth: true
                wrapMode: Text.WordWrap
                font.pixelSize: look.body
                opacity: 0.8
                text: qsTr("Checked for the %1").arg(backend.printerName)
            }
            Tip {
                about: qsTr("What is checked")
                words: qsTr("Homing, heaters that go off at the end, and every line and arc on the plate. How far the head may go beside the plate is known for the A1 mini only. The printer is chosen on the Plate tab. A file that passes is not approved for printing by that.")
            }
        }
        BusyIndicator { running: backend.busy; visible: backend.busy; Layout.alignment: Qt.AlignHCenter; Accessible.name: qsTr("Checking the file") }
        Label {
            objectName: "gcodeReadError"
            visible: backend.gcodeReadError.length > 0
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            font.pixelSize: look.body
            // Colour never carries meaning alone: the text itself says it is an error.
            text: qsTr("The file was not checked: ") + backend.gcodeReadError
            Accessible.role: Accessible.AlertMessage
        }
        ColumnLayout {
            visible: backend.gcodeChecked
            Layout.fillWidth: true
            spacing: 2
            Label {
                objectName: "gcodeVerdict"
                Layout.fillWidth: true
                wrapMode: Text.WordWrap
                font.pixelSize: look.title
                // Verdict is a word and a glyph, never colour alone.
                text: backend.gcodeValid ? "✓ " + qsTr("The checks passed") : "✗ " + qsTr("The checks found a problem")
            }
            Label { Layout.fillWidth: true; elide: Text.ElideMiddle; font.pixelSize: look.small; opacity: 0.8; text: backend.gcodeName }
        }
        ListView {
            objectName: "gcodeErrors"
            Layout.fillWidth: true
            Layout.fillHeight: true
            clip: true
            spacing: look.gap
            // What was found, and then what was not judged.
            model: backend.gcodeErrors.concat(backend.gcodeNotes)
            delegate: Label { width: ListView.view.width; wrapMode: Text.WordWrap; font.pixelSize: look.body; text: modelData }
        }
    }
}
