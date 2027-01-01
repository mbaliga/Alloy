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
            found = GcodeSafetyValidator.inspect(String(decoding: try read(), as: UTF8.self), volume: volume)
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
