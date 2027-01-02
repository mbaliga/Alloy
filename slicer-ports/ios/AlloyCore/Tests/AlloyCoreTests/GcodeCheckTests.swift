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
        XCTAssertEqual(package.error, "It is a package. Open the G-code inside it, or check the package with Alloy for Android.")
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
}
