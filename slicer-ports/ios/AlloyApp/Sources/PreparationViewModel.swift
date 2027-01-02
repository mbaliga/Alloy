// SPDX-License-Identifier: AGPL-3.0-only
import SwiftUI
import UniformTypeIdentifiers
import AlloyCore

@MainActor
final class PreparationViewModel: ObservableObject {
    @Published private(set) var session = PreparationSession()
    @Published var review = PreparationSession().review()
    /// One line for each file that did not open.
    @Published var importErrors: [String] = []
    @Published var gcode: GcodeCheck?
    /// Files are read and checked away from the main thread, so the screen stays alive under a large one.
    @Published private(set) var importing = false
    @Published private(set) var checking = false

    static let stlType = UTType(filenameExtension: "stl") ?? .data
    /// Packages too: a grey name in the picker says nothing, and the check says what to open instead.
    static let gcodeTypes: [UTType] = [UTType(filenameExtension: "gcode") ?? .plainText, .plainText, UTType(filenameExtension: "3mf") ?? .zip]

    /// Reads a user-picked file under security scope. Size-capped before reading.
    private nonisolated static func read(_ url: URL, limit: Int) throws -> Data {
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
            importing = true
            Task {
                let found = await Task.detached(priority: .userInitiated) {
                    urls.map { url in PreparationSession.read(name: url.lastPathComponent) { [UInt8](try Self.read(url, limit: 200 * 1024 * 1024)) } }
                }.value
                importErrors = session.add(found)
                review = session.review()
                importing = false
            }
        }
    }

    /// The plate is laid out for it, and a verdict that was about another printer goes.
    func choosePrinter(_ index: Int) {
        guard index != session.printer else { return }
        session.choosePrinter(index)
        review = session.review()
        gcode = nil
    }

    func remove(_ id: Int) { session.remove(id: id); review = session.review() }

    func inspectGcode(_ result: Result<[URL], Error>) {
        switch result {
        case .failure(let e): gcode = GcodeCheck(failure: e)
        case .success(let urls):
            guard let url = urls.first else { return }
            let volume = session.volume, printer = session.printer
            checking = true
            Task {
                let check = await Task.detached(priority: .userInitiated) {
                    GcodeCheck(name: url.lastPathComponent, volume: volume) { try Self.read(url, limit: 128 * 1024 * 1024) }
                }.value
                if printer == session.printer { gcode = check }
                checking = false
            }
        }
    }
}
