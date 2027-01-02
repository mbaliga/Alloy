// SPDX-License-Identifier: AGPL-3.0-only
import Foundation
import XCTest
@testable import AlloyCore

final class GcodeCheckTests: XCTestCase {
    private struct Unreadable: LocalizedError { var errorDescription: String? { "The file is larger than 128 MB." } }

    func testAFileThatIsReadGetsAVerdictAndNoError() {
        let good = "G28\nG90\nM83\nG92 E0\nG1 Z0.2\nG1 X10 Y10 E0.4\nM104 S0\nM140 S0\n"
        let check = GcodeCheck(name: "good.gcode", volume: BuildVolume()) { Data(good.utf8) }
        XCTAssertEqual(check.name, "good.gcode")
        XCTAssertEqual(check.report?.isValid, true)
        XCTAssertNil(check.error)
        XCTAssertEqual(GcodeCheck(name: "bad.gcode", volume: BuildVolume()) { Data("G1 X900".utf8) }.report?.isValid, false)
    }

    func testWhatIsNotGcodeGetsNoVerdict() {
        let package = GcodeCheck(name: "part.gcode.3mf", volume: BuildVolume()) { Data([0x50, 0x4B, 0x03, 0x04, 0x14, 0x00]) }
        XCTAssertNil(package.report)
        XCTAssertEqual(package.error, "It is a package, made like a ZIP. Open the G-code inside it.")
        for other in ["solid c\nvertex 0 0 0\nendsolid c\n", "; only a comment\n", "", "hello"] {
            let check = GcodeCheck(name: "part.stl", volume: BuildVolume()) { Data(other.utf8) }
            XCTAssertNil(check.report, other)
            XCTAssertEqual(check.error?.contains("no G-code"), true, other)
        }
        for some in ["G1 X900", "G28\n", "M104 S0\n"] {
            XCTAssertEqual(GcodeCheck(name: "part.gcode", volume: BuildVolume()) { Data(some.utf8) }.report?.isValid, false, some)
        }
    }

    func testAFileThatCannotBeReadSaysWhyAndHasNoVerdict() {
        let check = GcodeCheck(name: "huge.gcode", volume: BuildVolume()) { throw Unreadable() }
        XCTAssertNil(check.report)
        XCTAssertEqual(check.error, "The file is larger than 128 MB.")
        XCTAssertEqual(GcodeCheck(failure: Unreadable()).error, "The file is larger than 128 MB.")
    }

    private let start = "M140 S60\nM104 S220\nM190 S60\nM109 S220\nG28\nG90\nM83\n", end = "G1 Z40 F600\nM104 S0\nM140 S0\n"
    private let first = "G0 X20 Y20 F9000\nG1 Z0.2 F600\nG1 X90 Y20 E2.5\n"

    func testMovesBesideAPlateWhoseSurroundingsAreNotKnownAreNoFault() {
        for printer in Printer.all {
            let known = printer.name == "A1 mini", side = "G0 X-48.2 F9000\nG0 Y265\nG0 X-60\n"
            for file in [start + "G0 Z5\n" + side + first + end, start + first + "G0 Z5\n" + side + end] {
                let report = GcodeSafetyValidator.inspect(file, volume: printer.volume)
                XCTAssertEqual(report.isValid, !known, printer.name + ": " + report.summary)
                XCTAssertEqual(report.notes.count, known ? 0 : 1, printer.name)
                // The line is that of the furthest move, which is the third of these.
                let line = file.hasPrefix(start + first) ? "14." : "11."
                if !known { XCTAssertTrue(report.notes[0].contains("up to 60 mm past the plate, furthest at line " + line), report.notes[0]) }
            }
            // No printer of this size reaches this far, whatever else is not known about it.
            for line in ["G0 X-644\n", "G0 Y330\n", "G0 X-20\nG0 Z-30\n"] {
                let report = GcodeSafetyValidator.inspect(start + first + "G0 Z5\n" + line + "G0 Z5\n" + end, volume: printer.volume)
                XCTAssertTrue(!report.isValid && report.summary.contains("G-code moves outside"), printer.name + ": " + line + report.summary)
            }
            for line in ["G1 X270 Y30 E5\n", "G0 X-20\nG1 X90 Y30 E5\n", "G0 Z-3\n"] {
                XCTAssertFalse(GcodeSafetyValidator.inspect(start + first + line + end, volume: printer.volume).isValid, line)
            }
            XCTAssertEqual(GcodeSafetyValidator.inspect(start + first + end, volume: printer.volume).notes, [])
        }
        XCTAssertFalse(GcodeSafetyValidator.inspect(start + "G0 Y265\n" + first + end, volume: .p1s).isValid)
    }

    func testEachThingIsSaidOnceAndInWords() {
        let out = "G0 X300\nG0 X20\n"
        let few = GcodeSafetyValidator.inspect(start + first + "G0 Z5\n" + String(repeating: out, count: 5) + "G1 Z40\nM140 S0\n", volume: BuildVolume())
        XCTAssertEqual(few.findings, ["It moves outside the 180 \u{00D7} 180 mm build plate, at line 12 and 4 more.", "The nozzle is not switched off at the end (M104 S0)."])
        let many = GcodeSafetyValidator.inspect(start + first + "G0 Z5\n" + String(repeating: out, count: 85) + end, volume: BuildVolume())
        XCTAssertEqual(many.findings, ["It moves outside the 180 \u{00D7} 180 mm build plate, at line 12 and at least 63 more."])
        for words in GcodeSafetyValidator.inspect("G1 X900 E1", volume: BuildVolume()).findings { XCTAssertFalse(words.contains("G-code"), words) }
    }

    func testEveryWayToEndALineIsRead() {
        for ending in ["\n", "\r\n", "\r"] {
            let good = (start + first + end).replacingOccurrences(of: "\n", with: ending)
            XCTAssertTrue(GcodeSafetyValidator.inspect(good, volume: BuildVolume()).isValid)
            let bad = (start + first + "; G1 X1\nG1 X999\n" + end).replacingOccurrences(of: "\n", with: ending)
            XCTAssertTrue(GcodeSafetyValidator.inspect(bad, volume: BuildVolume()).summary.contains("at line 12"))
        }
    }
}
