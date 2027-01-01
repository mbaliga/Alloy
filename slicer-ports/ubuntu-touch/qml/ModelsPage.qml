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
            pickerId: "model"
            buttonText: qsTr("Import STL")
            onPicked: backend.importModels(urls)
        }
        BusyIndicator { running: backend.importing; visible: backend.importing; Layout.alignment: Qt.AlignHCenter; Accessible.name: qsTr("Reading the models") }
        Label {
            objectName: "importError"
            visible: backend.importError.length > 0
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            // Colour never carries meaning alone: the text itself says it is an error.
            text: qsTr("Not opened: ") + backend.importError
            font.pixelSize: look.body
            Accessible.role: Accessible.AlertMessage
        }
        Label {
            visible: backend.models.length === 0 && !backend.importing
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            font.pixelSize: look.body
            opacity: 0.8
            text: qsTr("No models yet. Add an STL file to see how it fits the plate.")
        }
        ListView {
            id: list
            objectName: "modelList"
            Layout.fillWidth: true
            Layout.fillHeight: true
            clip: true
            model: backend.models
            delegate: ItemDelegate {
                width: list.width
                padding: 0
                contentItem: RowLayout {
                    spacing: look.gap
                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: 2
                        Label { text: modelData.title; font.pixelSize: look.body; elide: Text.ElideMiddle; Layout.fillWidth: true }
                        Label {
                            text: qsTr("%1 × %2 × %3 mm  ·  %4 triangles")
                                .arg(modelData.width.toFixed(1)).arg(modelData.depth.toFixed(1))
                                .arg(modelData.height.toFixed(1)).arg(modelData.triangles)
                            font.pixelSize: look.small
                            opacity: 0.8
                        }
                    }
                    ToolButton {
                        implicitHeight: look.touch
                        font.pixelSize: look.body
                        text: qsTr("Remove")
                        onClicked: backend.removeModel(modelData.id)
                        Accessible.name: qsTr("Remove %1").arg(modelData.name)
                    }
                }
            }
        }
    }
}
