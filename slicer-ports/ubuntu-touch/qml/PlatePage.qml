// SPDX-License-Identifier: AGPL-3.0-only
import QtQuick 2.12
import QtQuick.Controls 2.12
import QtQuick.Layouts 1.12

Page {
    id: page
    Look { id: look }
    Flickable {
        id: scroll
        objectName: "plateScroll"
        anchors.fill: parent
        // The height the column has, not the one it would like: asking a layout for that one lays it out again.
        contentHeight: column.height + 2 * look.edge
        clip: true
        ScrollBar.vertical: ScrollBar {}
        ColumnLayout {
            id: column
            x: look.edge; y: look.edge
            width: parent.width - 2 * look.edge
            spacing: look.edge
            HonestyBanner { Layout.fillWidth: true }
            ComboBox {
                objectName: "printerChoice"
                implicitHeight: look.touch
                font.pixelSize: look.body
                Layout.fillWidth: true
                model: backend.printers
                currentIndex: backend.printer
                onActivated: backend.choosePrinter(index)
                Accessible.name: qsTr("Printer")
            }
            Label {
                objectName: "plateError"
                visible: backend.plateError.length > 0
                Layout.fillWidth: true
                wrapMode: Text.WordWrap
                font.pixelSize: look.body
                text: backend.plateError
            }
            Canvas {
                id: canvas
                objectName: "plateCanvas"
                Layout.fillWidth: true
                // The whole plate shows at once, also when the screen lies on its side.
                Layout.preferredHeight: Math.min(width * backend.bedY / backend.bedX, Math.max(160, scroll.height - 2 * look.edge))
                Accessible.name: qsTr("Plate preview: %1 part(s) on the build plate").arg(backend.placements.length)
                property var parts: backend.placements
                property real bedX: backend.bedX
                onBedXChanged: requestPaint()
                onPartsChanged: requestPaint()
                onWidthChanged: requestPaint()
                onHeightChanged: requestPaint()
                onPaint: {
                    var ctx = getContext("2d")
                    ctx.reset()
                    var scale = Math.min(width / backend.bedX, height / backend.bedY)
                    var frameW = backend.bedX * scale, frameH = backend.bedY * scale
                    ctx.translate((width - frameW) / 2, 0)
                    ctx.lineWidth = 2
                    ctx.strokeStyle = String(page.palette.windowText)
                    ctx.fillStyle = String(page.palette.windowText)
                    ctx.setLineDash([])
                    ctx.globalAlpha = 0.4
                    ctx.strokeRect(1, 1, frameW - 2, frameH - 2)
                    ctx.globalAlpha = 1
                    ctx.font = "14px sans-serif"
                    ctx.textAlign = "center"
                    ctx.textBaseline = "middle"
                    for (var i = 0; i < parts.length; ++i) {
                        var p = parts[i]
                        var rx = p.x * scale, ry = frameH - (p.y + p.depth) * scale
                        var rw = p.width * scale, rh = p.depth * scale
                        // Colour never carries meaning alone: rotated parts get a dashed stroke AND a "(90°)" label.
                        ctx.strokeStyle = String(page.palette.highlight)
                        ctx.setLineDash(p.rotated ? [6, 3] : [])
                        ctx.strokeRect(rx, ry, rw, rh)
                        ctx.fillStyle = String(page.palette.windowText)
                        ctx.fillText(p.label, rx + rw / 2, ry + rh / 2)
                    }
                }
            }
            RowLayout {
                Layout.fillWidth: true
                visible: backend.placements.length > 0
                spacing: look.gap
                Label {
                    Layout.fillWidth: true
                    wrapMode: Text.WordWrap
                    font.pixelSize: look.body
                    opacity: 0.8
                    text: backend.placements.length === 1 ? qsTr("The part fits") : qsTr("All %1 parts fit").arg(backend.placements.length)
                }
                Tip {
                    about: qsTr("How parts are laid out")
                    words: qsTr("By the room they take on the plate. They are never tilted or stood up. A dashed outline and (90°) mean that a part is turned on the plate.")
                }
            }
            Repeater {
                model: backend.placements
                Label {
                    Layout.fillWidth: true
                    elide: Text.ElideMiddle
                    text: modelData.label + ": " + modelData.name
                    font.pixelSize: look.small
                    opacity: 0.8
                }
            }
        }
    }
}
