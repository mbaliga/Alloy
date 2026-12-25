// SPDX-License-Identifier: AGPL-3.0-only
import SwiftUI
import UniformTypeIdentifiers
import AlloyCore

@MainActor
final class PreparationViewModel: ObservableObject {
    @Published private(set) var session = PreparationSession()
    @Published var review = PlateReview(placements: [], error: "No models imported")
    /// One line for each file that did not open.
    @Published var importErrors: [String] = []
    @Published var gcode: GcodeCheck?

    static let stlType = UTType(filenameExtension: "stl") ?? .data
    static let gcodeTypes: [UTType] = [UTType(filenameExtension: "gcode") ?? .plainText, .plainText]

    /// Reads a user-picked file under security scope. Size-capped before reading.
    private func read(_ url: URL, limit: Int) throws -> Data {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let size = (try url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        guard size <= limit else { throw PreparationSession.ImportError.fileTooLarge(megabytes: limit / (1024 * 1024)) }
        return try Data(contentsOf: url)
    }

    func importModels(_ result: Result<[URL], Error>) {
        switch result {
        case .failure(let e): importErrors = [e.localizedDescription]
        case .success(let urls):
            importErrors = session.importModels(urls.map { url in
                (name: url.lastPathComponent, read: { [UInt8](try self.read(url, limit: 200 * 1024 * 1024)) })
            })
            review = session.review()
        }
    }

    func remove(_ id: Int) { session.remove(id: id); review = session.review() }

    func inspectGcode(_ result: Result<[URL], Error>) {
        switch result {
        case .failure(let e): gcode = GcodeCheck(failure: e)
        case .success(let urls):
            guard let url = urls.first else { return }
            gcode = GcodeCheck(name: url.lastPathComponent, volume: session.volume) { try read(url, limit: 128 * 1024 * 1024) }
        }
    }
}
