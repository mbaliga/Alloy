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

    func testAFileThatCannotBeReadSaysWhyAndHasNoVerdict() {
        let check = GcodeCheck(name: "huge.gcode", volume: BuildVolume()) { throw Unreadable() }
        XCTAssertNil(check.report)
        XCTAssertEqual(check.error, "The file is larger than 128 MB.")
        XCTAssertEqual(GcodeCheck(failure: Unreadable()).error, "The file is larger than 128 MB.")
    }
}
