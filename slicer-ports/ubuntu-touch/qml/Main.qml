// SPDX-License-Identifier: AGPL-3.0-only
// Alloy for Ubuntu Touch: preparation and inspection companion (not a slicer).
// Plain QtQuick.Controls 2 on purpose: on Ubuntu Touch it picks up the system (Suru) style, and it lets this UI be
// loaded and rendered headless in CI/containers, which Lomiri.Components cannot be.
import QtQuick 2.12
import QtQuick.Controls 2.12
import QtQuick.Layouts 1.12

ApplicationWindow {
    id: window
    visible: true
    width: 360
    height: 720
    title: "Alloy"
    Look { id: look }

    header: ToolBar {
        implicitHeight: look.touch + look.gap
        Label {
            anchors.verticalCenter: parent.verticalCenter
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.margins: look.edge
            elide: Text.ElideRight
            text: tabs.currentIndex === 0 ? qsTr("Models")
                : tabs.currentIndex === 1 ? qsTr("Plate of the %1").arg(backend.printerName)
                : tabs.currentIndex === 2 ? qsTr("G-code check") : qsTr("About")
            font.pixelSize: look.title
            Accessible.role: Accessible.Heading
        }
    }

    footer: TabBar {
        id: tabs
        objectName: "tabs"
        currentIndex: 0
        TabButton { implicitHeight: look.touch; text: qsTr("Models") }
        TabButton { implicitHeight: look.touch; text: qsTr("Plate") }
        TabButton { implicitHeight: look.touch; text: qsTr("G-code") }
        TabButton { implicitHeight: look.touch; text: qsTr("About") }
    }

    StackLayout {
        anchors.fill: parent
        currentIndex: tabs.currentIndex
        ModelsPage { }
        PlatePage { }
        GcodePage { }
        AboutPage { }
    }
}
