// SPDX-License-Identifier: AGPL-3.0-only
// File selection. Uses the Ubuntu Touch Content Hub when its QML module is present (ContentHubImporter.qml,
// loaded dynamically so this UI still loads where the module does not exist), and always offers a path field,
// which is also how the headless smoke test drives the UI.
import QtQuick 2.12
import QtQuick.Controls 2.12
import QtQuick.Layouts 1.12

ColumnLayout {
    id: root
    spacing: look.gap
    Look { id: look }
    property string pickerId: "file"
    property string buttonText: qsTr("Choose file")
    property string pathHint: "/home/phablet/Documents/part.stl"
    /// Whether more than one file can be chosen at once.
    property bool several: true
    signal picked(var urls)

    Loader {
        id: hub
        objectName: "contentHubLoader"
        source: "ContentHubImporter.qml"
        asynchronous: false
        onLoaded: {
            item.several = Qt.binding(function () { return root.several })
            item.accepted.connect(function (urls) { root.picked(urls) })
        }
    }
    readonly property bool hubAvailable: hub.status === Loader.Ready

    Button {
        objectName: root.pickerId + "Choose"
        visible: root.hubAvailable
        implicitHeight: look.touch
        font.pixelSize: look.body
        text: root.buttonText
        Layout.fillWidth: true
        onClicked: hub.item.open()
    }
    RowLayout {
        Layout.fillWidth: true
        spacing: look.gap
        visible: !root.hubAvailable
        TextField {
            id: pathField
            objectName: root.pickerId + "Path"
            Layout.fillWidth: true
            implicitHeight: look.touch
            font.pixelSize: look.body
            placeholderText: root.pathHint
            inputMethodHints: Qt.ImhNoPredictiveText | Qt.ImhUrlCharactersOnly
            onAccepted: addButton.clicked()
        }
        Button {
            id: addButton
            objectName: root.pickerId + "Button"
            text: root.buttonText
            implicitHeight: look.touch
            font.pixelSize: look.body
            enabled: pathField.text.length > 0
            onClicked: { root.picked([pathField.text]); pathField.clear() }
        }
    }
    Label {
        visible: !root.hubAvailable
        Layout.fillWidth: true
        wrapMode: Text.WordWrap
        font.pixelSize: look.small
        opacity: 0.8
        text: qsTr("There is no file picker here. Type where the file is.")
    }
}
