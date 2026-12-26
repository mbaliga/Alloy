// SPDX-License-Identifier: AGPL-3.0-only
import XCTest
@testable import AlloyCore

final class StlReaderTests: XCTestCase {
    private func binaryStl(_ tris: [[Float]]) -> [UInt8] {
        var d = [UInt8](repeating: 0, count: 80)
        var n = UInt32(tris.count).littleEndian
        withUnsafeBytes(of: &n) { d.append(contentsOf: $0) }
        for t in tris {
            d.append(contentsOf: [UInt8](repeating: 0, count: 12))
            for f in t { var b = f.bitPattern.littleEndian; withUnsafeBytes(of: &b) { d.append(contentsOf: $0) } }
            d.append(contentsOf: [0, 0])
        }
        return d
    }

    func testBinaryStlBounds() throws {
        let m = try StlReader.read(binaryStl([[0, 0, 0, 20, 0, 0, 0, 10, 5]]))
        XCTAssertEqual(m.triangleCount, 1)
        XCTAssertEqual(m.bounds, MeshBounds(minX: 0, maxX: 20, minY: 0, maxY: 10, minZ: 0, maxZ: 5))
        XCTAssertEqual(m.bounds.width, 20)
    }

    func testAsciiStlBoundsAndCRLF() throws {
        let s = "solid t\r\nfacet normal 0 0 1\r\nouter loop\r\nvertex 0 0 0\r\nvertex 1.5 0 0\r\nvertex 0 2e1 3\r\nendloop\r\nendfacet\r\nendsolid\r\n"
        let m = try StlReader.read(Array(s.utf8))
        XCTAssertEqual(m.triangleCount, 1)
        XCTAssertEqual(m.bounds.maxY, 20); XCTAssertEqual(m.bounds.maxZ, 3)
    }

    func testAnyWhitespaceAfterVertex() throws {
        let mesh = try StlReader.read(Array("solid t\nvertex\t0\t0\t0\n\tVERTEX \t1 0 0\nvertex 0 1\t0\nvertexes 9 9 9\nendsolid\n".utf8))
        XCTAssertEqual(mesh.vertices, [0, 0, 0, 1, 0, 0, 0, 1, 0])
    }

    func testLinesMayEndAsTheyDidOnAnOldMac() throws {
        let mesh = try StlReader.read(Array("solid t\rvertex 0 0 0\rvertex 1 0 0\rvertex 0 1 2\rendsolid\r".utf8))
        XCTAssertEqual(mesh.vertices, [0, 0, 0, 1, 0, 0, 0, 1, 2])
    }

    /// Some programs leave a facet without area at the origin. It is no part of a model that stands elsewhere; one within the model stays.
    func testAFacetLeftBehindAtTheOriginDoesNotCount() throws {
        let side: [Float] = [100, 100, 50, 120, 100, 50, 100, 130, 60], dot = [Float](repeating: 0, count: 9)
        let within: [Float] = [110, 110, 55, 110, 110, 55, 110, 110, 55]
        XCTAssertEqual(try StlReader.read(binaryStl([dot, side, within])).vertices, side + within)
        XCTAssertEqual(try StlReader.read(binaryStl([side, dot])).vertices, side)
        XCTAssertEqual(try StlReader.read(binaryStl([dot])).vertices, dot)
        let text = "solid t\nvertex 0 0 0\nvertex 1 1 1\nvertex 2 2 2\nvertex 100 100 50\nvertex 120 100 50\nvertex 100 130 60\n"
        XCTAssertEqual(try StlReader.read(Array(text.utf8)).vertices, side)
    }

    func testRejectsInvalidAndEmpty() {
        XCTAssertThrowsError(try StlReader.read(binaryStl([[0, 0, 0, 20, 0, 0, 0, 10, 5], [0, 0, 0, 1, .nan, 0, 0, 1, 1]]))) {
            XCTAssertEqual($0 as? StlError, .invalidTriangle(2))
        }
        XCTAssertThrowsError(try StlReader.read(Array("solid x\nvertex 0 0 nan\nvertex 1 1 1\nvertex 2 2 2\n".utf8))) {
            XCTAssertEqual($0 as? StlError, .invalidVertex(2))
        }
        XCTAssertThrowsError(try StlReader.read(Array("solid x\nendsolid\n".utf8))) {
            XCTAssertEqual($0 as? StlError, .noTriangles)
        }
        XCTAssertThrowsError(try StlReader.read(Array("solid x\nvertex 0 0 0\nvertex 1 1 1\n".utf8)))
    }

    func testTruncatedBinaryFallsBackToAsciiPathAndFailsClosed() {
        var d = binaryStl([[0, 0, 0, 1, 0, 0, 0, 1, 0]]); d.removeLast(10)
        XCTAssertThrowsError(try StlReader.read(d)) { XCTAssertEqual($0 as? StlError, .cutOff(0, of: 1)) }
    }

    /// A large one is said to be too large, whole or cut off, and is not taken for a text with a line that never ends.
    func testLargeBinaryIsSaidToBeTooLargeOrCutOff() {
        var d = [UInt8](repeating: 0, count: 84 + 2_000_001 * 50)
        d[80] = 0x81; d[81] = 0x84; d[82] = 0x1E
        XCTAssertThrowsError(try StlReader.read(d)) { XCTAssertEqual($0 as? StlError, .tooLarge) }
        d.removeLast(d.count - 3_000_000)
        XCTAssertThrowsError(try StlReader.read(d)) { XCTAssertEqual($0 as? StlError, .tooLarge) }
        d[80] = 0x80
        XCTAssertThrowsError(try StlReader.read(d)) { XCTAssertEqual($0 as? StlError, .cutOff(59_998, of: 2_000_000)) }
    }
}
