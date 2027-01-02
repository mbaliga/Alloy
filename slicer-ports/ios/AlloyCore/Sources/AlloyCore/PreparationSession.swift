// SPDX-License-Identifier: AGPL-3.0-only
// Pure, UI-free state for the iOS preparation/inspection companion. Kept in the
// portable core so it is machine-tested on Linux; the SwiftUI shell only renders it.
import Foundation

public struct ImportedModel: Equatable, Identifiable, Sendable {
    public let id: Int
    public let name: String
    public let mesh: TriangleMesh
    public var bounds: MeshBounds { mesh.bounds }
}

/// A file that was read and is not on the plate yet, or why it could not be read.
public struct ReadModel: Equatable, Sendable {
    public let name: String
    public let mesh: TriangleMesh?
    public let problem: String?
}

public struct Printer: Equatable, Sendable {
    public let name: String
    public let volume: BuildVolume

    /// The printers the Android app plans for, the A1 mini first.
    public static var all: [Printer] {
        [Printer(name: "A1 mini", volume: BuildVolume()), Printer(name: "A1", volume: .a1), Printer(name: "P1S", volume: .p1s)].map { printer -> Printer in
            var volume = printer.volume
            volume.notesMovesBeside = true
            return Printer(name: printer.name, volume: volume)
        }
    }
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
    /// Which of `Printer.all` the plate belongs to.
    public private(set) var printer = 0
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
        add(files.map { Self.read(name: $0.name, $0.read) })
    }

    /// The slow half of an import. It touches no session, so it may run anywhere; `add` is the quick half.
    public static func read(name: String, _ data: () throws -> [UInt8]) -> ReadModel {
        do { return ReadModel(name: name, mesh: try mesh(name, data), problem: nil) }
        catch { return ReadModel(name: name, mesh: nil, problem: error.localizedDescription) }
    }

    /// Puts on the plate what was read, and says for each of the others, by name, why not.
    public mutating func add(_ files: [ReadModel]) -> [String] {
        var problems: [String] = []
        for file in files {
            if let mesh = file.mesh {
                do { try put(file.name, mesh) } catch { problems.append("\(file.name): \(error.localizedDescription)") }
            } else {
                problems.append("\(file.name): \(file.problem ?? "It could not be read.")")
            }
        }
        return problems
    }

    /// The plate and the limits of this one from now on; a number that names none changes nothing.
    public mutating func choosePrinter(_ index: Int) {
        guard Printer.all.indices.contains(index) else { return }
        printer = index
        volume = Printer.all[index].volume
    }

    private static func mesh(_ name: String, _ data: () throws -> [UInt8]) throws -> TriangleMesh {
        guard name.lowercased().hasSuffix(".stl") else { throw ImportError.unsupportedFormat(name) }
        let bytes = try data()
        do { return try StlReader.read(bytes) } catch let e as StlError { throw ImportError.stl(e) }
    }

    @discardableResult
    private mutating func put(_ name: String, _ mesh: TriangleMesh) throws -> ImportedModel {
        guard models.count < PreparationSession.maxModels else { throw ImportError.tooManyModels }
        let model = ImportedModel(id: nextId, name: name, mesh: mesh)
        nextId += 1
        models.append(model)
        return model
    }

    /// Only STL is supported on iOS today (OBJ/3MF/STEP readers exist only on Android).
    @discardableResult
    public mutating func importModel(name: String, data: [UInt8]) throws -> ImportedModel {
        try put(name, try Self.mesh(name) { data })
    }

    public mutating func remove(id: Int) { models.removeAll { $0.id == id } }

    /// What keeps one model off the plate, whatever else is on it. The planner knows its parts by number only.
    private func alone(_ m: ImportedModel) -> String? {
        let width = m.bounds.width, depth = m.bounds.depth, height = m.bounds.height
        if width <= 0 || depth <= 0 || height <= 0 { return "\(m.name) is flat, so there is nothing to print" }
        if height > volume.bedZ { return "\(m.name) is taller than the \(Int(volume.bedZ)) mm build height" }
        func fits(_ roomX: Float, _ roomY: Float) -> Bool {
            let spare = PlateArrangementPlanner.epsilon
            return width <= roomX + spare && depth <= roomY + spare || depth <= roomX + spare && width <= roomY + spare
        }
        if !fits(volume.bedX, volume.bedY) { return "\(m.name) is larger than the \(Int(volume.bedX)) x \(Int(volume.bedY)) mm build plate" }
        return regions.contains { fits($0.width, $0.depth) } ? nil : "\(m.name) reaches into the corner that this printer keeps free"
    }

    /// The whole plate, or what is left of it beside and behind a corner that the printer keeps free. The first one that holds everything is used.
    private var regions: [(x: Float, y: Float, width: Float, depth: Float)] {
        let right = Float(volume.noPrint.map(\.right).max() ?? 0), back = Float(volume.noPrint.map(\.back).max() ?? 0)
        if right <= 0 || back <= 0 { return [(0, 0, volume.bedX, volume.bedY)] }
        return [(right, 0, volume.bedX - right, volume.bedY), (0, back, volume.bedX, volume.bedY - back)]
    }

    /// What the model is called on the plate drawing: its number in the list, and whether it was turned.
    public static func plateLabel(_ sourceIndex: Int, turned: Bool) -> String { "\(sourceIndex + 1)\(turned ? " (90\u{00B0})" : "")" }

    /// The model in the list, with the same number before its name.
    public func listTitle(_ sourceIndex: Int) -> String { "\(Self.plateLabel(sourceIndex, turned: false)). \(models[sourceIndex].name)" }

    /// Footprint check against the plate. Never changes tilt/upright orientation.
    public func review() -> PlateReview {
        guard !models.isEmpty else { return PlateReview(placements: [], error: "No models yet. Add an STL file to see how it fits the plate.") }
        var parts: [PlateArrangementPlanner.Part] = []
        for (slot, m) in models.enumerated() {
            if let problem = alone(m) { return PlateReview(placements: [], error: problem) }
            parts.append(.init(sourceIndex: slot, width: m.bounds.width, depth: m.bounds.depth))
        }
        var problem: String?
        for room in regions {
            do {
                let plan = try PlateArrangementPlanner.plan(parts, bedWidth: room.width, bedDepth: room.depth, clearanceMm: clearanceMm)
                return PlateReview(placements: plan.map { $0.moved(room.x, room.y) }, error: nil)
            } catch let e as PlateArrangementPlanner.PlanError {
                problem = e.message
            } catch { problem = String(describing: error) }
        }
        return PlateReview(placements: [], error: problem)
    }
}
