// SPDX-License-Identifier: AGPL-3.0-only
// Shown on every screen that could be mistaken for slicing output.
import QtQuick 2.12
import QtQuick.Controls 2.12

Label {
    objectName: "honestyBanner"
    Look { id: look }
    wrapMode: Text.WordWrap
    font.pixelSize: look.small
    opacity: 0.8
    text: backend.notice
    Accessible.name: qsTr("Notice: %1").arg(text)
}
