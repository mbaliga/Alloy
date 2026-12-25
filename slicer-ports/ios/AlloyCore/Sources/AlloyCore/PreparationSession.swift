// SPDX-License-Identifier: AGPL-3.0-only
// Pure, UI-free state for the iOS preparation/inspection companion. Kept in the
// portable core so it is machine-tested on Linux; the SwiftUI shell only renders it.
import Foundation

public struct ImportedModel: Equatable, Identifiable {
    public let id: Int
    public let name: String
    public let mesh: TriangleMesh
    public var bounds: MeshBounds { mesh.bounds }
}

public struct PlateReview: Equatable {
    public let placements: [PlateArrangementPlanner.Placement]
    public let error: String?

    public init(placements: [PlateArrangementPlanner.Placement], error: String?) {
        self.placements = placements
        self.error = error
    }
}

public struct PreparationSession: Equatable {
    public static let maxModels = 64
    public var volume: BuildVolume
    public var clearanceMm: Float
    public private(set) var models: [ImportedModel] = []
    private var nextId = 0

    public init(volume: BuildVolume = BuildVolume(), clearanceMm: Float = 2) {
        self.volume = volume; self.clearanceMm = clearanceMm
    }

    public enum ImportError: LocalizedError, Equatable {
        case unsupportedFormat(String), tooManyModels, stl(StlError), fileTooLarge(megabytes: Int)

        public var errorDescription: String? {
            switch self {
            case .unsupportedFormat: return "Only STL models open on iPhone and iPad."
            case .tooManyModels: return "There is room for \(PreparationSession.maxModels) models. Remove one first."
            case .stl(let error): return error.errorDescription
            case .fileTooLarge(let megabytes): return "It is larger than \(megabytes) MB, the most this app opens."
            }
        }
    }

    /// Imports every file it can, and says for each of the others, by name, why not.
    public mutating func importModels(_ files: [(name: String, read: () throws -> [UInt8])]) -> [String] {
        var problems: [String] = []
        for file in files {
            do { try importModel(name: file.name, data: try file.read()) }
            catch { problems.append("\(file.name): \(error.localizedDescription)") }
        }
        return problems
    }

    /// Only STL is supported on iOS today (OBJ/3MF/STEP readers exist only on Android).
    @discardableResult
    public mutating func importModel(name: String, data: [UInt8]) throws -> ImportedModel {
        guard name.lowercased().hasSuffix(".stl") else { throw ImportError.unsupportedFormat(name) }
        guard models.count < PreparationSession.maxModels else { throw ImportError.tooManyModels }
        let mesh: TriangleMesh
        do { mesh = try StlReader.read(data) } catch let e as StlError { throw ImportError.stl(e) }
        let model = ImportedModel(id: nextId, name: name, mesh: mesh)
        nextId += 1
        models.append(model)
        return model
    }

    public mutating func remove(id: Int) { models.removeAll { $0.id == id } }

    /// What keeps one model off the plate, whatever else is on it. The planner knows its parts by number only.
    private func alone(_ m: ImportedModel) -> String? {
        let width = m.bounds.width, depth = m.bounds.depth, height = m.bounds.height
        if width <= 0 || depth <= 0 || height <= 0 { return "\(m.name) is flat, so there is nothing to print" }
        if height > volume.bedZ { return "\(m.name) is taller than the \(Int(volume.bedZ)) mm build height" }
        let spare = PlateArrangementPlanner.epsilon
        let straight = width <= volume.bedX + spare && depth <= volume.bedY + spare
        let turned = depth <= volume.bedX + spare && width <= volume.bedY + spare
        return straight || turned ? nil : "\(m.name) is larger than the \(Int(volume.bedX)) x \(Int(volume.bedY)) mm build plate"
    }

    /// What the model is called on the plate drawing: its number in the list, and whether it was turned.
    public static func plateLabel(_ sourceIndex: Int, turned: Bool) -> String { "\(sourceIndex + 1)\(turned ? " (90\u{00B0})" : "")" }

    /// The model in the list, with the same number before its name.
    public func listTitle(_ sourceIndex: Int) -> String { "\(Self.plateLabel(sourceIndex, turned: false)). \(models[sourceIndex].name)" }

    /// Footprint check against the plate. Never changes tilt/upright orientation.
    public func review() -> PlateReview {
        guard !models.isEmpty else { return PlateReview(placements: [], error: "No models imported") }
        var parts: [PlateArrangementPlanner.Part] = []
        for (slot, m) in models.enumerated() {
            if let problem = alone(m) { return PlateReview(placements: [], error: problem) }
            parts.append(.init(sourceIndex: slot, width: m.bounds.width, depth: m.bounds.depth))
        }
        do {
            let p = try PlateArrangementPlanner.plan(parts, bedWidth: volume.bedX, bedDepth: volume.bedY, clearanceMm: clearanceMm)
            return PlateReview(placements: p, error: nil)
        } catch let e as PlateArrangementPlanner.PlanError {
            return PlateReview(placements: [], error: e.message)
        } catch { return PlateReview(placements: [], error: String(describing: error)) }
    }
}
