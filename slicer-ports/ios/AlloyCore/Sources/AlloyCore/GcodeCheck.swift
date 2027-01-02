// SPDX-License-Identifier: AGPL-3.0-only
// What the G-code screen shows for the file that was picked last: a verdict, or why the file could not be read.
import Foundation

public struct GcodeCheck: Equatable, Sendable {
    public let name: String
    public let report: GcodeSafetyReport?
    /// Why there is no verdict. Shown on the G-code screen, where the file was picked.
    public let error: String?

    public init(name: String, volume: BuildVolume, read: () throws -> Data) {
        var found: GcodeSafetyReport?
        var problem: String?
        do {
            let data = try read()
            // A .gcode.3mf is a ZIP. Errors about missing commands would blame the print.
            if data.starts(with: [0x50, 0x4B, 0x03, 0x04]) {
                problem = "It is a package. Open the G-code inside it, or check the package with Alloy for Android."
            } else {
                let report = GcodeSafetyValidator.inspect(String(decoding: data, as: UTF8.self), volume: volume)
                if report.holdsGcode { found = report } else { problem = "There is no G-code in it that can be read, so it is another kind of file." }
            }
        } catch {
            problem = error.localizedDescription
        }
        self.name = name
        self.report = found
        self.error = problem
    }

    /// The picker itself failed, so there is no file.
    public init(failure: Error) {
        name = "G-code"
        report = nil
        error = failure.localizedDescription
    }
}
