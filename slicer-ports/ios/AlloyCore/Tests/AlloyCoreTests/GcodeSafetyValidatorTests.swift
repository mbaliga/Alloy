// SPDX-License-Identifier: AGPL-3.0-only
// Mirrors AndroidPipelineTest.java gcodeSafety* cases one-for-one, plus extra
// tokenizer edge cases that pin regex-equivalence.
import XCTest
@testable import AlloyCore

final class GcodeSafetyValidatorTests: XCTestCase {
    func testIgnoresCommentTokensAndRequiresPrintableCommands() {
        let commentsOnly = GcodeSafetyValidator.inspect("; G90\n; M83\n; M104 S0\n; G1 X1 Y1 E1\n")
        XCTAssertFalse(commentsOnly.isValid)
        XCTAssertTrue(commentsOnly.summary.contains("G90"))

        let valid = GcodeSafetyValidator.inspect("N1 G90*11\nM83\nG1 X1 Y1 E0.25\nM104 S0\n")
        XCTAssertTrue(valid.isValid, valid.summary)
        XCTAssertTrue(valid.hasAbsolutePositioning)
        XCTAssertTrue(valid.hasExtrusionMode)
        XCTAssertTrue(valid.hasStopTemperature)
        XCTAssertTrue(valid.hasPrintableMotion)
    }

    func testEmptyAndNilFailClosed() {
        XCTAssertEqual(GcodeSafetyValidator.inspect(nil).summary, "G-code output is empty")
        XCTAssertEqual(GcodeSafetyValidator.inspect("  \n\t").summary, "G-code output is empty")
    }

    private let strictValid = "G28\nG90\nM83\nG92 E0\nG1 Z0.2\nG1 X10 Y10 E0.4\nM104 S0\nM140 S0\n"

    func testStrictBoundsRawMovesAndRequiresSafeShutdown() {
        let v = BuildVolume()
        let valid = GcodeSafetyValidator.inspect(strictValid, volume: v)
        XCTAssertTrue(valid.isValid, valid.summary)
        XCTAssertTrue(valid.hasHoming)
        XCTAssertTrue(valid.hasStopBed)

        let outside = GcodeSafetyValidator.inspect(strictValid.replacingOccurrences(of: "X10 Y10", with: "X180.6 Y10"), volume: v)
        XCTAssertFalse(outside.isValid)
        XCTAssertTrue(outside.summary.contains("build plate"), outside.summary)

        let missing = GcodeSafetyValidator.inspect(strictValid.replacingOccurrences(of: "M140 S0\n", with: ""), volume: v)
        XCTAssertFalse(missing.isValid)
        XCTAssertTrue(missing.summary.contains("M140 S0"), missing.summary)
    }

    func testTemperaturesThePrinterCannotUseAreRefused() {
        let v = BuildVolume()
        let heated = "M140 S60\nM104 S220\nM190 S60\nM109 S220\n" + strictValid
        XCTAssertTrue(GcodeSafetyValidator.inspect(heated, volume: v).isValid)
        let cold = GcodeSafetyValidator.inspect(heated.replacingOccurrences(of: "S220", with: "S145"), volume: v)
        XCTAssertTrue(cold.summary.contains("nozzle heater is off"), cold.summary)
        let hot = GcodeSafetyValidator.inspect(heated.replacingOccurrences(of: "S60", with: "S90"), volume: v)
        XCTAssertTrue(hot.summary.contains("limit of 80"), hot.summary)
    }

    func testAPrintThatStartsInTheAirIsRefused() {
        let v = BuildVolume()
        let floating = strictValid.replacingOccurrences(of: "G1 X10 Y10", with: "G1 Z5.2 F600\nG1 X10 Y10")
        let report = GcodeSafetyValidator.inspect(floating, volume: v)
        XCTAssertTrue(report.summary.contains("starts printing in the air"), report.summary)
        let lowered = strictValid.replacingOccurrences(of: "G1 X10 Y10", with: "G1 Z5 F600\nG1 X9 Y9\nG1 Z0.28 F600\nG1 X10 Y10")
        XCTAssertTrue(GcodeSafetyValidator.inspect(lowered, volume: v).isValid)
    }

    func testToleranceBoundaryAcceptsHalfMillimetre() {
        let v = BuildVolume()
        let atEdge = strictValid.replacingOccurrences(of: "X10 Y10", with: "X180.5 Y10")
        XCTAssertTrue(GcodeSafetyValidator.inspect(atEdge, volume: v).isValid)
    }

    /// The A1 mini purges, wipes and parks beside its plate; lines stay on it.
    func testHeadMayLeaveThePlateToPurgeWipeAndPark() {
        let start = "M140 S60\nM104 S220\nM190 S60\nM109 S220\nG28\nG90\nM83\n"
        let first = "G0 X20 Y20 F9000\nG1 Z0.2 F600\nG1 X90 Y20 E2.5\n", end = "G1 Z40 F600\nM104 S0\nM140 S0\n"
        let purge = "G1 X-13.5 F3000\nG0 X85 Y185 F9000\nG0 Z-1.01\nG0 Z5\nG0 X68 Y-4\nG0 Z0.3\nG0 X88 E10\nG0 X113 E1.2\nG0 Z5\n"
        XCTAssertEqual(GcodeSafetyValidator.inspect(start + purge + first + end, volume: BuildVolume()).errors, [])
        XCTAssertFalse(GcodeSafetyValidator.inspect(start + first + purge + end, volume: BuildVolume()).isValid)
        XCTAssertFalse(GcodeSafetyValidator.inspect(start + first + "G0 X-14 F3000\n" + end, volume: BuildVolume()).isValid)
        XCTAssertFalse(GcodeSafetyValidator.inspect(start + first + "G1 X182 E3 F3000\n" + end, volume: BuildVolume()).isValid)
        XCTAssertFalse(GcodeSafetyValidator.inspect(start + purge + first + end, volume: BuildVolume(bedX: 256, bedY: 256, bedZ: 256)).isValid)
    }

    /// A P1S keeps the front left corner of its plate free: the head may go there, lines may not.
    func testLinesStayOutOfTheCornerThatThePrinterKeepsFree() {
        let start = "M140 S60\nM104 S220\nM190 S60\nM109 S220\nG28\nG90\nM83\nG0 X30 Y30 F9000\nG1 Z0.2 F600\n", end = "G1 Z40 F600\nM104 S0\nM140 S0\n"
        let beside = "G1 X90 Y30 E2.5\nG0 X5 Y5\nG0 X30 Y30\nG1 X30 Y5 E1\n"
        XCTAssertEqual(GcodeSafetyValidator.inspect(start + beside + end, volume: .p1s).errors, [])
        for line in ["G1 X10 Y10 E1\n", "G0 X-0.2 Y40\nG1 X40 Y-0.2 E2\n", "G0 X30 Y5\nG3 X5 Y35 I-25 J5 E2\nG0 X30 Y20\nG2 X30 Y20 I-14 J0 E3\n"] {
            let report = GcodeSafetyValidator.inspect(start + line + end, volume: .p1s)
            XCTAssertTrue(report.summary.contains("the printer keeps free at line"), report.summary)
        }
        XCTAssertTrue(GcodeSafetyValidator.inspect(start + "G1 X10 Y10 E1\n" + end, volume: BuildVolume()).isValid)
    }

    func testArcExtremaAndRadiusArcs() {
        let v = BuildVolume()
        let prefix = "G28\nG90\nM83\nG1 Z0.2\nG1 X10 Y90\n"
        let safe = prefix + "G3 X90 Y90 I40 J0 E0.4\nM104 S0\nM140 S0\n"
        let safeReport = GcodeSafetyValidator.inspect(safe, volume: v)
        XCTAssertTrue(safeReport.isValid, safeReport.summary)

        let outside = "G28\nG90\nM83\nG1 Z0.2\nG1 X10 Y110\nG2 X170 Y110 I80 J0 E0.4\nM104 S0\nM140 S0\n"
        let outsideReport = GcodeSafetyValidator.inspect(outside, volume: v)
        XCTAssertFalse(outsideReport.isValid)
        XCTAssertTrue(outsideReport.summary.contains("arc"), outsideReport.summary)

        let radius = prefix + "G3 X90 Y90 R40 E0.4\nM104 S0\nM140 S0\n"
        let radiusReport = GcodeSafetyValidator.inspect(radius, volume: v)
        XCTAssertFalse(radiusReport.isValid)
        XCTAssertTrue(radiusReport.summary.contains("radius arcs"), radiusReport.summary)
    }

    func testStreamHandlesChunkBoundaries() throws {
        let stream = GcodeSafetyValidator.Stream()
        let gcode = Array("G90\nM83\nG1 X2 Y3 E0.4\nM104 S0\n".utf8)
        for i in 0..<gcode.count { try stream.accept(gcode, offset: i, length: 1) }
        let report = stream.finish()
        XCTAssertTrue(report.isValid, report.summary)
        XCTAssertThrowsError(try stream.accept(gcode, offset: 5, length: gcode.count))
    }

    /// `G1 X160 Y90` and then one more command, on a plate of 180 x 180 mm.
    private func after160(_ line: String) -> GcodeSafetyReport {
        GcodeSafetyValidator.inspect("G28\nG90\nM83\nG1 Z0.2\nG1 X160 Y90 E1\n" + line + "\nM104 S0\nM140 S0\n", volume: BuildVolume())
    }

    func testAWholeTurnStaysOnThePlate() {
        for line in ["G2 X160 Y90 I60 J0 E2", "G3 I60 J0 E2", "G3 I60 E2", "G2 I60", "G2 J95"] {
            XCTAssertTrue(after160(line).summary.contains("arc leaves"), line + ": " + after160(line).summary)
        }
        for line in ["G2 X160 Y90 I-60 J0 E2", "G3 I-60 E2", "G1 Z1\nG3 J15"] { XCTAssertTrue(after160(line).isValid, line + ": " + after160(line).summary) }
        // The turn that lifts the nozzle beside the edge is how Bambu Studio leaves a finished line.
        XCTAssertTrue(after160("G1 Z0.4\nG0 X179.5 Y90\nG2 Z0.8 I1.217 J0 P1 F60000").isValid)
        XCTAssertFalse(after160("G0 X179.5 Y90\nG2 I1.217 J0 E1").isValid)
    }

    /// G92 calls the place where the head is by another number; the head stays where it is.
    func testTheHeadIsFollowedThroughEveryCommand() {
        let refused: [(String, [String])] = [
            ("moves outside", ["G92 X0\nG1 X100 E2", "G92 Y-50\nG1 Y50 E2"]),
            ("Z range", ["G1 Z10\nG92 Z100\nG1 Z5"]),
            ("in the build plate", ["G1 Z10\nG92\nG1 Z-10.5\nG1 X-60 E2", "G1 Z-0.45\nG1 X100 E2", "G1 Z0\nG1 X100 E2", "G28\nG1 X100 Y90 E2"]),
            ("before the G28", ["M84\nG1 X100 E2", "M18 X Y Z\nG28 X\nG1 X100 E2"]),
            ("far more plastic", ["M221 S900\nG1 X100 E10"]),
        ]
        for (words, lines) in refused {
            for line in lines { XCTAssertTrue(after160(line).summary.contains(words), line + ": " + after160(line).summary) }
        }
        for line in ["G92 E0\nG1 X100 E2",
                     "G92 X0 Y0\nG1 X-60 Y-30 E2",
                     "G1 Z10\nG92 Z0\nG1 Z-9.8\nG1 X100 E2",
                     "G92 X0\nG28 X\nG1 X100 E2",
                     "M84 S600\nG1 X100 E2",
                     "M84 E\nG1 X100 E2",
                     "M84\nG28\nG1 Z0.2\nG1 X100 Y90 E2",
                     "M221 S95\nG1 X100 E2",
                     "G1 Z0.05\nG1 X100 E2"] {
            XCTAssertTrue(after160(line).isValid, line + ": " + after160(line).summary)
        }
        let whole = "G90\nM83\nG1 Z0.2\nG1 X60 Y90 E1\nG1 X160 Y90 E2\nM104 S0\nM140 S0\n"
        for home in ["G28 X\n", "G28 X Y\n", "G28 Y0\n"] {
            XCTAssertTrue(GcodeSafetyValidator.inspect(home + whole, volume: BuildVolume()).summary.contains("before the G28"), home)
        }
        for home in ["G28\n", "G28 X\nG28 Z P0 T300\n", "G28 T145\n", "G28 W\n", "G28 X Y Z\n"] {
            XCTAssertTrue(GcodeSafetyValidator.inspect(home + whole, volume: BuildVolume()).isValid, home)
        }
    }

    func testPlasticStaysOutOfOneSpot() {
        for line in ["G1 E500 F300", "G1 Z0.21 E500", "G1 E-2\nG1 E13", "G1 E6\nG1 E6", "G1 Z0.4 E4\nG1 E4\nG1 X160 Y90 E4", "G1 Z20\nG1 E101",
                     "M82\nG92 E0\nG1 E11"] {
            XCTAssertTrue(after160(line).summary.contains("blob of plastic"), line + ": " + after160(line).summary)
        }
        for line in ["G1 E-0.8\nG1 X20 Y90 E1\nG1 E0.8", "G1 E9", "G1 E-60\nG1 E68",
                     "G1 E8\nG1 X20 Y90 E2\nG1 E8", "G1 Z20\nG1 E50\nG1 E-1", "G1 X150 Y90 E-3\nG1 E12", "M82\nG92 E0\nG1 E-20\nG1 E0\nG1 E9"] {
            XCTAssertTrue(after160(line).isValid, line + ": " + after160(line).summary)
        }
    }

    func testEveryWayToWriteAMoveIsRead() {
        for line in ["G1X260Y90E3", "G01 X260 Y90 E3", "g01x260y90e3", "G1 X260Y90 E3", "N7G1X260Y90E3", "G1.0 X260 Y90 E3"] {
            XCTAssertTrue(after160(line).summary.contains("moves outside"), line + ": " + after160(line).summary)
        }
        for line in ["G1,X260 Y90 E3", "X260 Y90 E3", "G1.5 X260", "M104 S1e3"] {
            XCTAssertTrue(after160(line).summary.contains("cannot be read"), line + ": " + after160(line).summary)
        }
        XCTAssertTrue(after160("G20").summary.contains("inches"))
        for line in ["G1X20Y90E3", "M1002 gcode_claim_action : 2", "G29.1 Z-0.02", "T1000", "M620 S0A", "TIMELAPSE_FRAME", "M117 X260"] {
            XCTAssertTrue(after160(line).isValid, line + ": " + after160(line).summary)
        }
    }

    func testInvalidBuildVolumeIsRejected() {
        XCTAssertEqual(GcodeSafetyValidator.inspect(strictValid, volume: BuildVolume(bedX: 0)).summary,
                       "G-code safety build volume is invalid")
        XCTAssertEqual(GcodeSafetyValidator.inspect(strictValid, volume: BuildVolume(bedX: .nan)).summary,
                       "G-code safety build volume is invalid")
    }

    func testRequireSafeThrowsWithPrefix() {
        XCTAssertThrowsError(try GcodeSafetyValidator.requireSafe("G1 X1")) { error in
            guard case GcodeSafetyError.preflightFailed(let m) = error else { return XCTFail() }
            XCTAssertTrue(m.hasPrefix("G-code safety preflight failed: "))
        }
    }

    // Regex-equivalence edge cases (java.util.regex semantics).
    func testCommandTokenizerEdgeCases() {
        let c = { (s: String) in GcodeScan.command(GcodeSafetyValidator.Scanner.words(Array(s.utf16))).code }
        let unreadable = { (s: String) in GcodeScan.command(GcodeSafetyValidator.Scanner.words(Array(s.utf16))).unreadable }
        XCTAssertEqual(c("G1 X1"), "G1")
        XCTAssertEqual(c("  g 1 X1"), "G1")
        XCTAssertEqual(c("N12 G90"), "G90")
        // A printer reads a command without spaces, with zeros in front and with .0 behind it.
        for line in ["N12G1X5", "G1X5", "G01 X5", "g001x5", "G1.0 X5", "G1. X5"] { XCTAssertEqual(c(line), "G1", line) }
        XCTAssertEqual(c("M104"), "M104")
        XCTAssertEqual(c("X1 G1"), nil)
        XCTAssertEqual(c("T0"), "T0")
        for line in ["G1,X5", "G1.5 X5", "G-1", "X5 Y5", "N3 Z2", "T0:1"] {
            XCTAssertNil(c(line), line)
            XCTAssertTrue(unreadable(line), line)
        }
        for line in ["G29.1 Z-0.02", "M201.2 K1", "T1_LOAD", "TIMELAPSE", "Z_UP 5", "T?", "N3", ""] {
            XCTAssertNil(c(line), line)
            XCTAssertFalse(unreadable(line), line)
        }
    }

    func testNumberTokenizerBoundaryAndBacktracking() {
        let n = { (s: String) -> String? in
            let u = Array(s.utf16)
            return GcodeScan.number(u, at: 0).map { String(decoding: u[0..<$0], as: UTF16.self) }
        }
        XCTAssertEqual(n("12.5 "), "12.5")
        XCTAssertEqual(n("-.5"), "-.5")
        XCTAssertEqual(n("5."), "5")               // '5.' fails \b at end, backtracks to '5'... then '.' non-word boundary ok
        XCTAssertEqual(n("1e5"), "1e5")
        XCTAssertEqual(n("1e"), nil)               // 'e' is a word char: no boundary after '1'
        XCTAssertEqual(n("12abc"), nil)
        XCTAssertNil(n("abc"))
    }

    func testPrefixedParameterNeedsSpaceOrLineStart() {
        let s = { (t: String) in GcodeScan.prefixedParameter(Array(t.utf16), letters: [0x53]) }
        XCTAssertEqual(s("M104 S0"), "0")
        XCTAssertEqual(s("M104 S 0.0"), "0.0")
        XCTAssertNil(s("M104X S"))
        XCTAssertNil(s("M104S0"))                  // no preceding whitespace
    }

    func testNonZeroTemperatureDoesNotCountAsShutdown() {
        let r = GcodeSafetyValidator.inspect("G90\nM83\nG1 X1 Y1 E1\nM104 S200\n")
        XCTAssertFalse(r.hasStopTemperature)
        XCTAssertTrue(r.errors.contains("G-code is missing an M104 S0 command"))
    }

    func testRelativePositioningAccumulates() {
        let g = "G28\nG90\nM83\nG1 Z0.2\nG1 X170 Y10 E0.1\nG91\nG1 X20 E0.1\nG90\nM104 S0\nM140 S0\n"
        let r = GcodeSafetyValidator.inspect(g, volume: BuildVolume())
        XCTAssertFalse(r.isValid)                  // 170 + 20 = 190 > 180.5
        XCTAssertTrue(r.summary.contains("build plate"))
    }

    func testZRangeAndParenComments() {
        let g = "G28\nG90\nM83\nG1 Z186 E0.1 (X999 comment)\nG1 X5 Y5 E0.1\nM104 S0\nM140 S0\n"
        let r = GcodeSafetyValidator.inspect(g, volume: BuildVolume())
        XCTAssertFalse(r.isValid)
        XCTAssertTrue(r.errors.contains { $0.contains("Z range") })
        XCTAssertFalse(r.errors.contains { $0.contains("build plate") }, "parenthetical comment must be ignored")
    }
}
