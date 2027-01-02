// SPDX-License-Identifier: AGPL-3.0-only
// Swift port of android/app/src/main/java/com/mbaliga/alloy/GcodeSafetyValidator.java
// (Alloy-authored, no engine-derived code). Behavioural parity is pinned by
// Tests/AlloyCoreTests/GcodeSafetyValidatorTests.swift, which mirrors the
// Android instrumentation cases in AndroidPipelineTest.java.
import Foundation

/// Build volume used by the strict preflight. Defaults are the Bambu A1 Mini
/// plate that `Slicer.Config` uses on Android (180 x 180 x 180 mm).
public struct BuildVolume: Equatable, Sendable {
    public var bedX: Float
    public var bedY: Float
    public var bedZ: Float
    public var nozzle: Float = 0.4
    public var filamentDiameter: Float = 1.75
    /// The hottest the printer goes, and the coldest nozzle that still lays plastic whatever the recipe says, in °C.
    public var nozzleLimit: Double = 300
    public var bedLimit: Double = 80
    public var coldestPrint: Double = 150
    /// The highest the first line may lie. A file of another slicer does not say which recipe it is from, so this allows any
    /// ordinary first layer and only refuses a print that starts in the air.
    public var firstLayerHeight: Float = 1
    /// False for a material that is printed on a cold bed.
    public var heatsBed = true
    public var noPrint: [NoPrintRectangle] = []
    /// Whether a printer whose reach is not known gets a note about the moves beside its plate, and not a fault for each. Every start G-code
    /// of a maker leaves the plate to clean the nozzle, so a check of somebody's own files has to; only Alloy's own files keep to the plate.
    public var notesMovesBeside = false
    public init(bedX: Float = 180, bedY: Float = 180, bedZ: Float = 180) {
        self.bedX = bedX; self.bedY = bedY; self.bedZ = bedZ
    }

    public static var a1: BuildVolume {
        var plate = BuildVolume(bedX: 256, bedY: 256, bedZ: 256)
        plate.bedLimit = 100
        return plate
    }

    /// The plate of a P1S. Its front left corner is the bed_exclude_area of "Bambu Lab P1S 0.4 nozzle.json" of Bambu Studio at the
    /// revision that the Android app's P1S profiles name (da8b44ee34dd349f2ae0df3f1cbae366df482354).
    public static var p1s: BuildVolume {
        var plate = BuildVolume(bedX: 256, bedY: 256, bedZ: 250)
        plate.bedLimit = 100
        plate.noPrint = [NoPrintRectangle(left: 0, front: 0, right: 18, back: 28)]
        return plate
    }

    /// Of these printers only the A1 mini has a plate of this size.
    var reach: HeadReach? { bedX == 180 && bedY == 180 && bedZ == 180 ? .a1Mini : nil }
}

/// A part of the plate where the printer cannot print, although the head can go there, in millimetres from the front left of the plate.
public struct NoPrintRectangle: Equatable, Sendable {
    public var left, front, right, back: Double
    public init(left: Double, front: Double, right: Double, back: Double) {
        self.left = left; self.front = front; self.right = right; self.back = back
    }

    /// Whether a straight line comes further into it than this.
    func crossedBy(_ fromX: Double, _ fromY: Double, _ toX: Double, _ toY: Double, _ slack: Double) -> Bool {
        let from = [fromX, fromY], way = [toX - fromX, toY - fromY]
        let low = [left <= 0 ? -Double.infinity : left + slack, front <= 0 ? -Double.infinity : front + slack]
        let high = [right - slack, back - slack]
        var enter = 0.0, leave = 1.0
        for axis in 0..<2 {
            if way[axis] == 0 {
                if from[axis] <= low[axis] || from[axis] >= high[axis] { return false }
                continue
            }
            let one = (low[axis] - from[axis]) / way[axis], other = (high[axis] - from[axis]) / way[axis]
            enter = max(enter, min(one, other))
            leave = min(leave, max(one, other))
            if enter >= leave { return false }
        }
        return true
    }
}

/// How far the head goes past the plate while it does not print: to purge, to wipe and to park. The numbers are the furthest moves in the
/// start, layer and end G-code of Bambu Studio's own export for the A1 mini. No other printer's export is at hand, so how far their heads go is not known.
struct HeadReach {
    static let a1Mini = HeadReach(left: -13.5, right: 187, front: -4, back: 186, low: -1.01)
    /// What is left over when moves that are given as differences are added up.
    private static let roundingMm = 0.05
    let left, right, front, back, low: Double

    func holds(_ x: Double, _ y: Double) -> Bool {
        x >= left - HeadReach.roundingMm && x <= right + HeadReach.roundingMm
            && y >= front - HeadReach.roundingMm && y <= back + HeadReach.roundingMm
    }

    func goesDownTo(_ z: Double) -> Bool { z >= low - HeadReach.roundingMm }
}

public struct GcodeSafetyReport: Equatable, Sendable {
    public let errors: [String]
    /// What was found and not judged, in words for the screen. It changes nothing about the verdict.
    public var notes: [String] = []
    public let hasAbsolutePositioning: Bool
    public let hasExtrusionMode: Bool
    public let hasStopTemperature: Bool
    public let hasStopBed: Bool
    public let hasHoming: Bool
    public let hasMotion: Bool
    public let hasPrintableMotion: Bool

    public var isValid: Bool { errors.isEmpty }
    /// Whether there was any G-code to check.
    public var holdsGcode: Bool {
        hasAbsolutePositioning || hasExtrusionMode || hasStopTemperature || hasStopBed || hasHoming || hasMotion
    }
    public var summary: String { errors.first ?? "G-code passed safety preflight" }

    /// The scanner stops writing errors down at a number of them.
    static let mostErrors = 64

    /// The errors in words for the screen: each thing once, with the line where it is first and how often it comes again.
    public var findings: [String] {
        var all: [(words: String, line: String?, count: Int)] = []
        for error in errors {
            let at = error.range(of: " at line ", options: .backwards)
            let plain = GcodeSafetyReport.plain(String(error[..<(at?.lowerBound ?? error.endIndex)]))
            if let known = all.firstIndex(where: { $0.words == plain }) {
                all[known].count += 1
            } else {
                all.append((words: plain, line: at.map { String(error[$0.upperBound...]) }, count: 1))
            }
        }
        let least = errors.count >= GcodeSafetyReport.mostErrors ? "at least " : ""
        return all.map { found -> String in
            var said = found.words
            if let line = found.line { said += ", at line \(line)" }
            if found.count > 1 { said += " and \(least)\(found.count - 1) more" }
            return said + "."
        }
    }

    /// What the errors of the scanner mean to somebody with a file. They keep their own form, because the Java class and both ports are held to the same one.
    private static let words: [String: String] = [
        "G-code is missing a G90 command": "It never says that places are counted from the corner of the plate (G90)",
        "G-code is missing an M82 or M83 command": "It never says how filament is counted (M82 or M83)",
        "G-code is missing an M104 S0 command": "The nozzle is not switched off at the end (M104 S0)",
        "G-code is missing an M140 S0 bed shutdown command": "The bed is not switched off at the end (M140 S0)",
        "G-code is missing a G28 homing command": "The printer is never told to find its corner first (G28)",
        "G-code prints before the G28 homing command": "It prints before the printer has found its corner (G28)",
        "G-code contains no movement command": "Nothing moves in it",
        "G-code contains no printable extrusion move": "It lays no plastic",
        "G-code leaves the nozzle heater on at the end": "The nozzle is still heated at the end",
        "G-code leaves the bed heater on at the end": "The bed is still heated at the end",
        "G-code moves outside the configured Z range": "It moves below the plate, or higher than the printer can",
        "G-code radius arcs cannot be bounded safely": "It gives arcs by their radius (R), which cannot be checked",
        "G-code contains a command that cannot be read": "A command in it cannot be read",
        "G-code output is empty": "The file is empty",
        "G-code exceeds the 128 MB safety limit": "The file is larger than 128 MB, which is more than can be checked"
    ]

    private static func plain(_ error: String) -> String {
        if let known = words[error] { return known }
        guard error.hasPrefix("G-code ") else { return error }
        let rest = String(error.dropFirst("G-code ".count))
        if rest.hasPrefix("arc ") { return "An " + rest }
        if rest.hasPrefix("line ") { return "L" + rest.dropFirst() }
        return "It " + rest
    }

    static func error(_ message: String) -> GcodeSafetyReport {
        GcodeSafetyReport(errors: [message], hasAbsolutePositioning: false, hasExtrusionMode: false,
                          hasStopTemperature: false, hasStopBed: false, hasHoming: false,
                          hasMotion: false, hasPrintableMotion: false)
    }
}

public enum GcodeSafetyError: Error, Equatable {
    case invalidChunk
    case tooLarge
    case preflightFailed(String)
}

public enum GcodeSafetyValidator {
    static let maxGcodeChars = 128 * 1024 * 1024
    static let maxLineChars = 1 * 1024 * 1024

    /// Non-strict inspection (format-level checks only).
    public static func inspect(_ gcode: String?) -> GcodeSafetyReport {
        guard let gcode = gcode, !gcode.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return .error("G-code output is empty")
        }
        let units = Array(gcode.utf16)
        if units.count > maxGcodeChars { return .error("G-code exceeds the 128 MB safety limit") }
        let scanner = Scanner(strict: nil)
        scanner.accept(units)
        return scanner.finish()
    }

    /// Strict artifact preflight: homing before printing, the first line on
    /// the plate and not in the air above it, both heaters within
    /// their limits, hot through the last extrusion and off after it, no more
    /// plastic than the lines can hold, every line (including arc extrema) on
    /// the plate, outside the part of it that the printer keeps free, and every other move where the head of the printer can go.
    public static func inspect(_ gcode: String?, volume: BuildVolume?) -> GcodeSafetyReport {
        guard let volume = volume else { return inspect(gcode) }
        if !volume.bedX.isFinite || !volume.bedY.isFinite || !volume.bedZ.isFinite
            || volume.bedX <= 0 || volume.bedY <= 0 || volume.bedZ <= 0 {
            return .error("G-code safety build volume is invalid")
        }
        guard let gcode = gcode, !gcode.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return .error("G-code output is empty")
        }
        let units = Array(gcode.utf16)
        if units.count > maxGcodeChars { return .error("G-code exceeds the 128 MB safety limit") }
        let scanner = Scanner(strict: volume)
        scanner.accept(units)
        return scanner.finish()
    }

    public static func requireSafe(_ gcode: String?, volume: BuildVolume? = nil) throws {
        let report = inspect(gcode, volume: volume)
        if !report.isValid { throw GcodeSafetyError.preflightFailed("G-code safety preflight failed: " + report.summary) }
    }

    /// Incremental scanner so a large G-code entry is never held in full.
    public final class Stream {
        private let scanner: Scanner
        private var totalBytes = 0
        public init(volume: BuildVolume? = nil) { scanner = Scanner(strict: volume) }

        public func accept(_ bytes: [UInt8], offset: Int, length: Int) throws {
            guard offset >= 0, length >= 0, offset <= bytes.count - length else { throw GcodeSafetyError.invalidChunk }
            if length > GcodeSafetyValidator.maxGcodeChars - totalBytes { throw GcodeSafetyError.tooLarge }
            totalBytes += length
            let text = String(decoding: bytes[offset..<(offset + length)], as: UTF8.self)
            scanner.accept(Array(text.utf16))
        }
        public func finish() -> GcodeSafetyReport { scanner.finish() }
    }

    // MARK: - Scanner

    final class Scanner {
        private var errors: [String] = []
        private var pending: [UInt16] = []
        private let strict: BuildVolume?
        private var hasAbsolutePositioning = false, hasExtrusionMode = false
        private var hasStopTemperature = false, hasStopBed = false, hasHoming = false
        private var hasMotion = false, hasPrintableMotion = false
        // What would go wrong at the printer: a first layer on a cold bed, a cold nozzle, a finished top scraped by the park move.
        /// What each heater was last told; NaN until the file says anything about it.
        private var bedTarget = Double.nan, nozzleTarget = Double.nan
        private var bedReached = false, nozzleReached = false, printsOff = false, isTooHot = false
        private var unhomedLine = 0, unreadable = false
        private var moved = 0.0, printedLength = 0.0, printedFilament = 0.0
        private var floods = false, printsWhereItCannot = false
        /// Filament for one millimetre of a line one nozzle wide and one nozzle high.
        private let fullLine: Double
        /// Plastic for each millimetre of path, in squares of the nozzle: a normal line is about half of one, a purge line many.
        private static let mostInAll = 5.0, mostInOneMove = 20.0
        /// Filament that may come out while the nozzle stands still over a print, beyond what was pulled back before: a drop, and no more.
        private static let mostInOneSpotMm = 10.0
        /// The same while it is held well clear of the print, where some files prime again after a pause.
        private static let mostInTheAirMm = 100.0, clearOfThePrintMm = 2.0
        /// Filament that was pulled back and is still to be pushed forward again, and what came out in one spot beyond that.
        private var pulled = 0.0, blob = 0.0
        /// `lastPrintZ` is the height of the last line on the plate; NaN until there is one. What is laid down beside the plate before that is purged.
        private var printsCold = false, lastPrintZ = Double.nan, dragged = 0.0, airLine = 0
        /// How much higher than the first layer the first line may lie: no more than what rounding makes of it.
        private static let firstLineSlackMm = 0.05
        /// A wipe at the end of the last line is normal; anything longer at that height is the park move.
        private static let maxEndWipeMm = 12.0
        /// Where the head of a printer is not known to stop: no printer of this size goes further past its plate, or down beside it, than this.
        private static let mostBesideMm = 60.0, mostBelowMm = 5.0
        /// The turn with which Bambu Studio and OrcaSlicer lift the nozzle is this wide at most, from its middle, and may pass the edge of the plate.
        private static let maxLiftTurnMm = 3.0
        private var absoluteXYZ = true, absoluteE = true
        /// Where the head is on the machine, which G92 does not change; what the file calls that place is less by the offset.
        private var x = 0.0, y = 0.0, z = 0.0, e = 0.0
        private var offsetX = 0.0, offsetY = 0.0, offsetZ = 0.0
        /// Whether the printer has found this end of the axis, and has held its motor since.
        private var homedX = false, homedY = false, homedZ = false, inThePlate = false
        /// What M221 makes of every length of filament.
        private var flow = 1.0
        /// No first layer is this thin: a line at this height or below it is one with the nozzle in the plate.
        private static let lowestLineMm = 0.01
        private var lineNumber = 0
        private var finished = false, afterReturn = false
        /// How far the head went beside a plate whose surroundings are not known, and where first.
        private var farthestBeside = 0.0, besideLine = 0

        init(strict: BuildVolume?) {
            self.strict = strict
            let volume = strict ?? BuildVolume()
            fullLine = Double(volume.nozzle) * Double(volume.nozzle)
                / (Double.pi / 4 * Double(volume.filamentDiameter) * Double(volume.filamentDiameter))
        }

        func accept(_ text: [UInt16]) {
            if finished { return }
            for value in text {
                // A line ends with \n, \r\n or, as a printer takes it too, \r alone.
                let sameEnd = value == 0x0A && afterReturn
                afterReturn = value == 0x0D
                if sameEnd { continue }
                if value == 0x0A || value == 0x0D {
                    scanLine(pending)
                    pending.removeAll(keepingCapacity: true)
                } else {
                    if pending.count < GcodeSafetyValidator.maxLineChars { pending.append(value) }
                    if pending.count >= GcodeSafetyValidator.maxLineChars && errors.isEmpty {
                        errors.append("G-code line \(lineNumber + 1) exceeds the 1 MB limit")
                    }
                }
            }
        }

        func finish() -> GcodeSafetyReport {
            if !finished {
                if !pending.isEmpty { scanLine(pending) }
                finished = true
                if !hasAbsolutePositioning { errors.append("G-code is missing a G90 command") }
                if !hasExtrusionMode { errors.append("G-code is missing an M82 or M83 command") }
                if !hasStopTemperature { errors.append("G-code is missing an M104 S0 command") }
                if !hasMotion { errors.append("G-code contains no movement command") }
                if !hasPrintableMotion { errors.append("G-code contains no printable extrusion move") }
                if strict != nil {
                    if !hasHoming { errors.append("G-code is missing a G28 homing command") }
                    else if unhomedLine > 0 { errors.append("G-code prints before the G28 homing command at line \(unhomedLine)") }
                    if airLine > 0 { errors.append("G-code starts printing in the air, higher than the first layer, at line \(airLine)") }
                    if !hasStopBed { errors.append("G-code is missing an M140 S0 bed shutdown command") }
                    if hasStopTemperature && nozzleTarget > 0 { errors.append("G-code leaves the nozzle heater on at the end") }
                    if hasStopBed && bedTarget > 0 { errors.append("G-code leaves the bed heater on at the end") }
                    if !floods && printedFilament > 10 && printedFilament > printedLength * fullLine * Scanner.mostInAll {
                        errors.append("G-code extrudes far more plastic than its lines can hold")
                    }
                    if dragged > Scanner.maxEndWipeMm {
                        errors.append("G-code drags the nozzle across the finished print before it lifts")
                    }
                }
            }
            var notes: [String] = []
            if besideLine > 0 {
                notes.append("The head goes up to \(Int(farthestBeside.rounded(.up))) mm past the plate, furthest at line \(besideLine). "
                    + "How far it may go on this printer is not known here, so that was not checked.")
            }
            return GcodeSafetyReport(errors: errors, notes: notes, hasAbsolutePositioning: hasAbsolutePositioning,
                                     hasExtrusionMode: hasExtrusionMode, hasStopTemperature: hasStopTemperature,
                                     hasStopBed: hasStopBed, hasHoming: hasHoming, hasMotion: hasMotion,
                                     hasPrintableMotion: hasPrintableMotion)
        }

        private static let sLetters: Set<UInt16> = [0x53]
        /// Waiting commands name the temperature with S, or with R when they also wait for cooling.
        private static let waitLetters: Set<UInt16> = [0x53, 0x52]
        private static let eLetters: Set<UInt16> = [0x45]
        private static let xyLetters: Set<UInt16> = [0x58, 0x59]
        private static let axisLetters: Set<UInt16> = [0x58, 0x59, 0x5A, 0x45, 0x46]
        private static let arcLetters: Set<UInt16> = [0x49, 0x4A, 0x52]

        private func temperature(_ line: [UInt16], letters: Set<UInt16> = Scanner.sLetters) -> Double? {
            guard let text = GcodeScan.prefixedParameter(line, letters: letters) else { return nil }
            return Double(text)
        }

        private func scanLine(_ raw: [UInt16]) {
            lineNumber += 1
            let line = Scanner.words(raw)
            let command = GcodeScan.command(line)
            if command.unreadable { cannotRead() }
            guard let code = command.code else { return }
            // S1e2 is 1 to one printer and 100 to another.
            let moves = code == "G0" || code == "G1" || code == "G2" || code == "G3"
            let heats = code == "M104" || code == "M109" || code == "M140" || code == "M190"
            if moves || heats, line.filter({ $0 == 0x45 || $0 == 0x65 }).count > (moves ? 1 : 0) { cannotRead() }
            switch code {
            case "G20": addError("G-code measures in inches, which cannot be checked, at line \(lineNumber)")
            case "G90": hasAbsolutePositioning = true; absoluteXYZ = true
            case "G91": absoluteXYZ = false
            case "M82", "M83": hasExtrusionMode = true; absoluteE = (code == "M82")
            case "M104":
                if let t = temperature(line) {
                    if t.isFinite && abs(t) <= 0.0001 { hasStopTemperature = true }
                    heatNozzle(t)
                }
            case "M140":
                if let t = temperature(line) {
                    if t.isFinite && abs(t) <= 0.0001 { hasStopBed = true }
                    heatBed(t)
                }
            // Waiting for a cold heater waits for nothing.
            case "M190":
                if let t = temperature(line, letters: Scanner.waitLetters) { heatBed(t) }
                bedReached = !(bedTarget <= 0)
            case "M109":
                if let t = temperature(line, letters: Scanner.waitLetters) { heatNozzle(t) }
                nozzleReached = !(nozzleTarget < coldest)
            case "G28":
                hasHoming = true
                let xa = Scanner.hasWord(line, 0x58), ya = Scanner.hasWord(line, 0x59), za = Scanner.hasWord(line, 0x5A)
                let all = !xa && !ya && !za
                if all || xa { x = 0; offsetX = 0; homedX = true }
                if all || ya { y = 0; offsetY = 0; homedY = true }
                if all || za { z = 0; offsetZ = 0; homedZ = true }
            case "M18", "M84":
                // With S this sets how long the motors wait before they let go, and with E alone only the filament goes loose.
                let axis = Scanner.hasWord(line, 0x58) || Scanner.hasWord(line, 0x59) || Scanner.hasWord(line, 0x5A)
                if axis || !Scanner.hasWord(line, 0x53) && !Scanner.hasWord(line, 0x45) { homedX = false; homedY = false; homedZ = false }
            case "M221":
                if let share = temperature(line) { flow = max(0, share / 100) }
            case "G92":
                if strict != nil { updatePosition(line, reset: true, arc: false, ccw: false, prints: false) }
            case "G0", "G1", "G2", "G3":
                hasMotion = true
                var prints = false
                var filament = 0.0
                // An arc without X and Y is a whole turn.
                let turns = (code == "G2" || code == "G3") && !GcodeScan.axisMatches(line, letters: Scanner.arcLetters).isEmpty
                let travels = turns || GcodeScan.hasPrefixedParameter(line, letters: Scanner.xyLetters)
                if let et = GcodeScan.prefixedParameter(line, letters: Scanner.eLetters), let ev = Double(et) {
                    filament = absoluteE ? ev - e : ev
                    prints = travels && (absoluteE ? ev > e : ev > 0)
                    if travels && ev > 0 { hasPrintableMotion = true }
                }
                let fromX = x, fromY = y
                if strict != nil {
                    updatePosition(line, reset: false, arc: code == "G2" || code == "G3", ccw: code == "G3", prints: prints)
                    checkSpot(filament)
                    if prints {
                        if !homedZ && unhomedLine == 0 { unhomedLine = lineNumber }
                        checkHeat()
                        checkFlow(filament)
                    }
                    if prints && !purges(fromX, fromY) {
                        if !inThePlate && z <= Scanner.lowestLineMm {
                            inThePlate = true
                            addError("G-code prints with the nozzle in the build plate at line \(lineNumber)")
                        }
                        if lastPrintZ.isNaN, let first = strict?.firstLayerHeight, z > Double(first) + Scanner.firstLineSlackMm {
                            airLine = lineNumber
                        }
                        lastPrintZ = z
                        dragged = 0
                    } else if !prints && !lastPrintZ.isNaN && z <= lastPrintZ + 0.05 {
                        dragged += moved
                    }
                }
            default: break
            }
        }

        private func addError(_ message: String) { if errors.count < GcodeSafetyReport.mostErrors { errors.append(message) } }

        private var coldest: Double { strict?.coldestPrint ?? 150 }

        private func cannotRead() {
            if !unreadable { addError("G-code contains a command that cannot be read at line \(lineNumber)") }
            unreadable = true
        }

        private func heatNozzle(_ value: Double) {
            nozzleTarget = value
            if value < coldest { nozzleReached = false }
            if let limit = strict?.nozzleLimit, value > limit { tooHot("nozzle", limit) }
        }

        private func heatBed(_ value: Double) {
            bedTarget = value
            if value <= 0 { bedReached = false }
            if let limit = strict?.bedLimit, value > limit { tooHot("bed", limit) }
        }

        private func tooHot(_ heater: String, _ limit: Double) {
            if isTooHot { return }
            isTooHot = true
            addError("G-code heats the \(heater) above the printer's limit of \(Scanner.fmt(Float(limit))) \u{00B0}C at line \(lineNumber)")
        }

        /// A line needs both heaters on and waited for. A bed that is never spoken of, or that is meant to be cold, is left alone.
        private func checkHeat() {
            let bedOff = bedTarget <= 0 && (strict?.heatsBed ?? false), nozzleOff = nozzleTarget < coldest
            if !printsOff && (bedOff || nozzleOff) {
                printsOff = true
                addError("G-code prints while the \(nozzleOff ? "nozzle" : "bed") heater is off at line \(lineNumber)")
            }
            let coldBed = bedTarget > 0 && !bedReached, coldNozzle = nozzleTarget >= coldest && !nozzleReached
            if !printsCold && (coldBed || coldNozzle) {
                printsCold = true
                addError("G-code prints before the \(coldBed ? "bed" : "nozzle") is hot at line \(lineNumber)")
            }
        }

        private func checkFlow(_ given: Double) {
            let filament = given * flow
            printedLength += moved
            printedFilament += filament
            if floods || filament <= 5 || filament <= moved * fullLine * Scanner.mostInOneMove { return }
            floods = true
            addError("G-code extrudes far more plastic than its line can hold at line \(lineNumber)")
        }

        /// What comes out while the head stands still. Before the first line and beside the plate it is purged.
        private func checkSpot(_ given: Double) {
            guard let cfg = strict else { return }
            let filament = given * flow
            if moved > 1 { blob = 0 }
            if filament < 0 { pulled -= filament; return }
            let extra = max(0, filament - pulled)
            pulled = max(0, pulled - filament)
            if moved > 0.001 || lastPrintZ.isNaN || outsideBed(x, y, 0.5, cfg) { return }
            blob += extra
            if floods || blob <= (z > lastPrintZ + Scanner.clearOfThePrintMm ? Scanner.mostInTheAirMm : Scanner.mostInOneSpotMm) { return }
            floods = true
            addError("G-code lays a blob of plastic in one spot at line \(lineNumber)")
        }

        private func updatePosition(_ line: [UInt16], reset: Bool, arc: Bool, ccw: Bool, prints: Bool) {
            guard let cfg = strict else { return }
            let startX = x, startY = y
            var i = Double.nan, j = Double.nan
            var radiusArc = false
            if arc {
                for m in GcodeScan.axisMatches(line, letters: Scanner.arcLetters) {
                    guard let value = Double(m.value) else {
                        addError("G-code contains an invalid arc parameter at line \(lineNumber)"); continue
                    }
                    if !value.isFinite || abs(value) > 1_000_000 {
                        addError("G-code contains an unsafe arc parameter at line \(lineNumber)")
                    } else if m.axis == 0x49 { i = value }
                    else if m.axis == 0x4A { j = value }
                    else if m.axis == 0x52 { radiusArc = true }
                }
                if radiusArc { addError("G-code radius arcs cannot be bounded safely at line \(lineNumber)") }
                // A printer takes the one that is left out as 0.
                if i.isNaN { i = 0 }
                if j.isNaN { j = 0 }
            }
            let centred = arc && !radiusArc
            let startZ = z
            var named = false
            for m in GcodeScan.axisMatches(line, letters: Scanner.axisLetters) {
                let axis = Character(UnicodeScalar(UInt8(m.axis)))
                guard let value = Double(m.value) else {
                    addError("G-code contains an invalid \(axis) coordinate at line \(lineNumber)"); continue
                }
                if !value.isFinite || abs(value) > 1_000_000 {
                    addError("G-code contains an unsafe \(axis) coordinate at line \(lineNumber)"); continue
                }
                if m.axis != 0x46 { named = true }
                if reset { rename(m.axis, value); continue }
                switch m.axis {
                case 0x58: x = absoluteXYZ ? value + offsetX : x + value
                case 0x59: y = absoluteXYZ ? value + offsetY : y + value
                case 0x5A: z = absoluteXYZ ? value + offsetZ : z + value
                case 0x45: e = absoluteE ? value : e + value
                default: break
                }
            }
            if reset {
                // Alone it calls every axis 0.
                if !named { for axis: UInt16 in [0x58, 0x59, 0x5A, 0x45] { rename(axis, 0) } }
                return
            }
            moved = hypot(x - startX, y - startY)
            // From a spot back to the same spot is a whole turn.
            let wholeTurn = centred && moved < 0.001
            if centred {
                let from = atan2(-j, -i), to = atan2(y - startY - j, x - startX - i)
                let sweep = Scanner.normalize(ccw ? to - from : from - to)
                moved = hypot(i, j) * (wholeTurn ? Double.pi * 2 : sweep)
            }
            let tolerance = 0.5
            // Only a move that lays nothing on the plate may leave it.
            let reach = cfg.reach
            let leaves = reach != nil || Scanner.unknownBeside(cfg), free = leaves && (!prints || purges(startX, startY))
            if !allowed(x, y, tolerance, free, cfg) || leaves && prints && !free && outsideBed(startX, startY, tolerance, cfg) {
                addError("G-code moves outside the \(Scanner.fmt(cfg.bedX)) \u{00D7} \(Scanner.fmt(cfg.bedY)) mm build plate at line \(lineNumber)")
            }
            let lifts = wholeTurn && !prints && z > startZ && hypot(i, j) <= Scanner.maxLiftTurnMm
            if centred && !lifts {
                checkArcEnvelope(startX, startY, x, y, i, j, ccw, wholeTurn, tolerance, free, cfg)
            }
            if prints && !free && !printsWhereItCannot && !cfg.noPrint.isEmpty
                && crossesNoPrint(startX, startY, centred ? i : Double.nan, centred ? j : Double.nan, ccw, tolerance, cfg) {
                printsWhereItCannot = true
                addError("G-code prints in the part of the plate that the printer keeps free at line \(lineNumber)")
            }
            // A small positive Z park after the final layer is normal.
            let low = z < -tolerance && !(((Scanner.unknownBeside(cfg) && z >= -Scanner.mostBelowMm) || (reach?.goesDownTo(z) ?? false)) && beside(startX, startY, x, y, cfg))
            if low || z > Double(cfg.bedZ) + 5 {
                addError("G-code moves outside the configured Z range at line \(lineNumber)")
            }
        }

        /// Whether a word starts with this letter, with or without a number behind it: G28 X homes one axis.
        private static func hasWord(_ line: [UInt16], _ wanted: UInt16) -> Bool { line.contains { $0 == wanted || $0 == wanted + 0x20 } }

        /// G92 gives the place where the head is another number. Before the printer knows that place, the number is all there is to go by.
        private func rename(_ axis: UInt16, _ value: Double) {
            switch axis {
            case 0x58: offsetX = homedX ? x - value : 0; x = value + offsetX
            case 0x59: offsetY = homedY ? y - value : 0; y = value + offsetY
            case 0x5A: offsetZ = homedZ ? z - value : 0; z = value + offsetZ
            case 0x45: e = value
            default: break
            }
        }

        /// An arc is followed in steps of a millimetre.
        private func crossesNoPrint(_ startX: Double, _ startY: Double, _ i: Double, _ j: Double, _ ccw: Bool, _ tol: Double, _ cfg: BuildVolume) -> Bool {
            func crossed(_ fromX: Double, _ fromY: Double, _ toX: Double, _ toY: Double) -> Bool {
                cfg.noPrint.contains { $0.crossedBy(fromX, fromY, toX, toY, tol) }
            }
            if i.isNaN || j.isNaN { return crossed(startX, startY, x, y) }
            let steps = Int(max(1, min(4096, moved.rounded(.up))))
            let radius = hypot(i, j), sweep = radius > 0 ? moved / radius : 0, first = atan2(-j, -i)
            var fromX = startX, fromY = startY
            for step in 1...steps {
                let angle = first + (ccw ? sweep : -sweep) * Double(step) / Double(steps)
                let toX = step == steps ? x : startX + i + radius * cos(angle), toY = step == steps ? y : startY + j + radius * sin(angle)
                if crossed(fromX, fromY, toX, toY) { return true }
                fromX = toX
                fromY = toY
            }
            return false
        }

        private func outsideBed(_ px: Double, _ py: Double, _ tol: Double, _ cfg: BuildVolume) -> Bool {
            px < -tol || px > Double(cfg.bedX) + tol || py < -tol || py > Double(cfg.bedY) + tol
        }

        /// The printer's surroundings are not known, and that is said instead of guessed.
        private static func unknownBeside(_ cfg: BuildVolume) -> Bool { cfg.reach == nil && cfg.notesMovesBeside }

        private func allowed(_ px: Double, _ py: Double, _ tol: Double, _ free: Bool, _ cfg: BuildVolume) -> Bool {
            if !outsideBed(px, py, tol, cfg) { return true }
            if !free || !Scanner.unknownBeside(cfg) { return free && (cfg.reach?.holds(px, py) ?? false) }
            let past = max(-px, px - Double(cfg.bedX), -py, py - Double(cfg.bedY))
            if past > Scanner.mostBesideMm + tol { return false }
            if past > farthestBeside {
                farthestBeside = past
                besideLine = lineNumber
            }
            return true
        }

        /// Both ends lie beyond the same edge of the plate, so the way between them does not cross it.
        private func beside(_ fromX: Double, _ fromY: Double, _ toX: Double, _ toY: Double, _ cfg: BuildVolume) -> Bool {
            let tol = 0.5
            return max(fromX, toX) < -tol || min(fromX, toX) > Double(cfg.bedX) + tol
                || max(fromY, toY) < -tol || min(fromY, toY) > Double(cfg.bedY) + tol
        }

        /// Whether the move from there to here lays its plastic beside the plate, before anything lies on it.
        private func purges(_ fromX: Double, _ fromY: Double) -> Bool {
            guard let cfg = strict, cfg.reach != nil || Scanner.unknownBeside(cfg), lastPrintZ.isNaN else { return false }
            return beside(fromX, fromY, x, y, cfg)
        }

        private func checkArcEnvelope(_ sx: Double, _ sy: Double, _ ex: Double, _ ey: Double,
                                      _ i: Double, _ j: Double, _ ccw: Bool, _ wholeTurn: Bool, _ tol: Double, _ free: Bool, _ cfg: BuildVolume) {
            let cx = sx + i, cy = sy + j
            let radius = hypot(i, j)
            if !radius.isFinite || radius <= 1e-9 {
                addError("G-code contains an invalid arc radius at line \(lineNumber)"); return
            }
            if !allowed(sx, sy, tol, free, cfg) { return }
            for quadrant in 0..<4 {
                let angle = Double(quadrant) * Double.pi / 2
                let px = cx + radius * cos(angle), py = cy + radius * sin(angle)
                if (wholeTurn || Scanner.onArcSweep(sx, sy, ex, ey, cx, cy, angle, ccw)) && !allowed(px, py, tol, free, cfg) {
                    addError("G-code arc leaves the \(Scanner.fmt(cfg.bedX)) \u{00D7} \(Scanner.fmt(cfg.bedY)) mm build plate at line \(lineNumber)")
                    return
                }
            }
        }

        static func onArcSweep(_ sx: Double, _ sy: Double, _ ex: Double, _ ey: Double,
                               _ cx: Double, _ cy: Double, _ candidateAngle: Double, _ ccw: Bool) -> Bool {
            let start = normalize(atan2(sy - cy, sx - cx))
            let end = normalize(atan2(ey - cy, ex - cx))
            let candidate = normalize(candidateAngle)
            if ccw {
                return normalize(candidate - start) <= normalize(end - start) + 1e-9
            }
            return normalize(start - candidate) <= normalize(start - end) + 1e-9
        }

        /// Java `%` on doubles is fmod (sign of dividend), then shift negatives.
        static func normalize(_ angle: Double) -> Double {
            let n = fmod(angle, Double.pi * 2)
            return n < 0 ? n + Double.pi * 2 : n
        }

        /// Java `String.format("%.0f")` rounds half up.
        static func fmt(_ v: Float) -> String { String(Int(Double(v).rounded(.toNearestOrAwayFromZero))) }

        private static func isLetter(_ c: UInt16) -> Bool { (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A) }

        /// The words of a line, without comments and checksum. A letter starts a word wherever it stands, as it does for a printer:
        /// G1X5E2 is G1 X5 E2.
        static func words(_ raw: [UInt16]) -> [UInt16] {
            var result: [UInt16] = []
            result.reserveCapacity(raw.count + 8)
            var paren = false
            for c in raw {
                if c == 0x3B || c == 0x2A { break }
                if c == 0x28 { paren = true; continue }
                if c == 0x29 { paren = false; continue }
                if paren { continue }
                if isLetter(c), let last = result.last, last != 0x20 { result.append(0x20) }
                result.append(c)
            }
            return result
        }
    }
}
