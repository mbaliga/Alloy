// SPDX-License-Identifier: AGPL-3.0-only
// STL reader ported from MeshModel.readStl (binary + ASCII) with the same
// bounds. It yields a triangle soup and axis-aligned bounds for inspection
// and plate arrangement. It does NOT repair, slice or infer parts.
import Foundation

public struct MeshBounds: Equatable, Sendable {
    public var minX: Float, maxX: Float, minY: Float, maxY: Float, minZ: Float, maxZ: Float
    public var width: Float { maxX - minX }
    public var depth: Float { maxY - minY }
    public var height: Float { maxZ - minZ }
}

public struct TriangleMesh: Equatable, Sendable {
    /// xyz-interleaved, three vertices per triangle (triangle soup).
    public let vertices: [Float]
    public var triangleCount: Int { vertices.count / 9 }
    public var bounds: MeshBounds {
        var b = MeshBounds(minX: .infinity, maxX: -.infinity, minY: .infinity, maxY: -.infinity,
                           minZ: .infinity, maxZ: -.infinity)
        var i = 0
        while i + 2 < vertices.count {
            b.minX = min(b.minX, vertices[i]); b.maxX = max(b.maxX, vertices[i])
            b.minY = min(b.minY, vertices[i + 1]); b.maxY = max(b.maxY, vertices[i + 1])
            b.minZ = min(b.minZ, vertices[i + 2]); b.maxZ = max(b.maxZ, vertices[i + 2])
            i += 3
        }
        return b
    }
}

public enum StlError: LocalizedError, Equatable {
    case lineTooLong(Int)
    case invalidVertex(Int)
    case invalidTriangle(Int)
    case tooLarge
    case cutOff(Int, of: Int)
    case noTriangles

    public var errorDescription: String? {
        switch self {
        case .lineTooLong(let line): return "Line \(line) is too long, so this is not an STL model."
        case .invalidVertex(let line): return "The corner on line \(line) is not three numbers, so the file is damaged."
        case .invalidTriangle(let triangle): return "Triangle \(triangle) has a corner that is not a number, so the file is damaged."
        case .tooLarge: return "It has more than \(StlReader.maxVertices / 3_000_000) million triangles, which is too much for this app. Export it with fewer."
        case .cutOff(let whole, let count): return "It breaks off after \(whole) of \(count) triangles. Save or download it again."
        case .noTriangles: return "There is no whole triangle in it, so it is empty, cut off or not an STL model."
        }
    }
}

public enum StlReader {
    static let maxLineChars = 1 * 1024 * 1024
    /// Mirrors MeshModel.MAX_VERTICES (6_000_000).
    public static let maxVertices = 6_000_000

    public static func read(_ data: [UInt8]) throws -> TriangleMesh {
        if data.count >= 84 {
            let count = UInt32(data[80]) | UInt32(data[81]) << 8 | UInt32(data[82]) << 16 | UInt32(data[83]) << 24
            let whole = 84 + Int(count) * 50 <= data.count
            // Text holds no zero byte, so with one the four bytes are a number, also when the file is cut off.
            if Int(count) > maxVertices / 3 && (whole || data[83] == 0) { throw StlError.tooLarge }
            if count > 0 && !whole && data[83] == 0 { throw StlError.cutOff((data.count - 84) / 50, of: Int(count)) }
            if count > 0 && whole {
                var out = [Float](); out.reserveCapacity(Int(count) * 9)
                var p = 84
                for triangle in 0..<Int(count) {
                    p += 12
                    for _ in 0..<9 {
                        let bits = UInt32(data[p]) | UInt32(data[p + 1]) << 8 | UInt32(data[p + 2]) << 16 | UInt32(data[p + 3]) << 24
                        let value = Float(bitPattern: bits)
                        guard value.isFinite else { throw StlError.invalidTriangle(triangle + 1) }
                        out.append(value); p += 4
                    }
                    p += 2
                }
                return TriangleMesh(vertices: withoutStrayFacets(out))
            }
        }
        var vs = [Float]()
        var lineStart = 0, lineNumber = 0
        var index = 0
        while index <= data.count {
            // Lines end with \n, \r\n or, from an old Mac, \r alone.
            if index < data.count && data[index] != 0x0A && (data[index] != 0x0D || index + 1 < data.count && data[index + 1] == 0x0A) {
                index += 1
                continue
            }
            var lineEnd = index
            if lineEnd > lineStart && data[lineEnd - 1] == 0x0D { lineEnd -= 1 }
            if lineEnd - lineStart > maxLineChars { throw StlError.lineTooLong(lineNumber + 1) }
            let line = String(decoding: data[lineStart..<lineEnd], as: UTF8.self)
                .trimmingCharacters(in: .whitespacesAndNewlines)
            lineNumber += 1
            if line.lowercased().hasPrefix("vertex") {
                let p = line.split(whereSeparator: { $0 == " " || $0 == "\t" })
                if p.count >= 4 && p[0].count == 6 {
                    guard let x = Float(p[1]), let y = Float(p[2]), let z = Float(p[3]),
                          x.isFinite, y.isFinite, z.isFinite else { throw StlError.invalidVertex(lineNumber) }
                    vs.append(contentsOf: [x, y, z])
                    if vs.count > maxVertices * 3 { throw StlError.tooLarge }
                }
            }
            lineStart = index + 1
            index += 1
        }
        let vertexCount = vs.count / 3
        if vertexCount < 3 || vertexCount % 3 != 0 { throw StlError.noTriangles }
        return TriangleMesh(vertices: withoutStrayFacets(vs))
    }

    /// Whether the triangle that starts at `at` has no area to speak of, as MeshModel.zeroArea says it.
    private static func zeroArea(_ c: [Float], _ at: Int) -> Bool {
        let ux = c[at + 3] - c[at], uy = c[at + 4] - c[at + 1], uz = c[at + 5] - c[at + 2]
        let vx = c[at + 6] - c[at], vy = c[at + 7] - c[at + 1], vz = c[at + 8] - c[at + 2]
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
        guard nx.isFinite && ny.isFinite && nz.isFinite else { return true }
        let u = [Double(ux), Double(uy), Double(uz)], v = [Double(vx), Double(vy), Double(vz)], n = [Double(nx), Double(ny), Double(nz)]
        func squared(_ side: [Double]) -> Double { side[0] * side[0] + side[1] * side[1] + side[2] * side[2] }
        let longest = max(squared(u), squared(v), squared([u[0] - v[0], u[1] - v[1], u[2] - v[2]]))
        return squared(n) <= longest * longest * 1e-12
    }

    /// Without the facets that have no area and lie outside everything that has: some programs leave one behind at the origin, and it would
    /// count as the lowest point of the model although nothing is printed there.
    private static func withoutStrayFacets(_ vs: [Float]) -> [Float] {
        var low: [Float] = [.infinity, .infinity, .infinity], high: [Float] = [-.infinity, -.infinity, -.infinity]
        var empty = [Int]()
        for first in stride(from: 0, to: vs.count - 8, by: 9) {
            if zeroArea(vs, first) { empty.append(first); continue }
            for k in 0..<9 {
                low[k % 3] = min(low[k % 3], vs[first + k])
                high[k % 3] = max(high[k % 3], vs[first + k])
            }
        }
        if empty.isEmpty || low[0] > high[0] { return vs }
        let stray = empty.filter { first in (0..<9).contains { vs[first + $0] < low[$0 % 3] || vs[first + $0] > high[$0 % 3] } }
        if stray.isEmpty { return vs }
        var kept = [Float]()
        kept.reserveCapacity(vs.count - stray.count * 9)
        var from = 0
        for first in stray {
            kept.append(contentsOf: vs[from..<first])
            from = first + 9
        }
        kept.append(contentsOf: vs[from...])
        return kept
    }
}
