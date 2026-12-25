// SPDX-License-Identifier: AGPL-3.0-only
import XCTest
@testable import AlloyCore

final class PreparationSessionTests: XCTestCase {
    private func cube(_ s: Float) -> [UInt8] {
        let t = "solid c\nvertex 0 0 0\nvertex \(s) 0 0\nvertex 0 \(s) \(s)\nendsolid\n"
        return Array(t.utf8)
    }
    func testImportReviewAndRemove() throws {
        var s = PreparationSession()
        try s.importModel(name: "a.stl", data: cube(40))
        let b = try s.importModel(name: "B.STL", data: cube(60))
        let r = s.review()
        XCTAssertNil(r.error); XCTAssertEqual(r.placements.count, 2)
        // The list has the numbers that the plate drawing shows.
        for p in r.placements {
            XCTAssertEqual(s.listTitle(p.sourceIndex), PreparationSession.plateLabel(p.sourceIndex, turned: false) + ". " + s.models[p.sourceIndex].name)
        }
        XCTAssertEqual(s.listTitle(1), "2. B.STL")
        XCTAssertEqual(PreparationSession.plateLabel(1, turned: true), "2 (90\u{00B0})")
        s.remove(id: b.id)
        XCTAssertEqual(s.models.count, 1)
    }
    func testRejectsNonStlAndTooTallAndOverfull() throws {
        var s = PreparationSession()
        XCTAssertThrowsError(try s.importModel(name: "x.3mf", data: []))
        try s.importModel(name: "tall.stl", data: cube(200))
        XCTAssertTrue(s.review().error!.contains("taller"))
        var t = PreparationSession()
        for i in 0..<3 { try t.importModel(name: "p\(i).stl", data: cube(100)) }
        XCTAssertNotNil(t.review().error)    // three 100x100 parts cannot share 180x180
        XCTAssertEqual(PreparationSession().review().error, "No models imported")
    }
    func testAModelThatDoesNotFitIsCalledByItsName() throws {
        var s = PreparationSession()
        try s.importModel(name: "small.stl", data: cube(40))
        try s.importModel(name: "table top.stl", data: Array("solid c\nvertex 0 0 0\nvertex 200 0 0\nvertex 0 20 20\nendsolid\n".utf8))
        XCTAssertEqual(s.review().error, "table top.stl is larger than the 180 x 180 mm build plate")
        var exact = PreparationSession()
        try exact.importModel(name: "exact.stl", data: cube(180))
        XCTAssertNil(exact.review().error)
        var flat = PreparationSession()
        try flat.importModel(name: "sheet.stl", data: Array("solid c\nvertex 0 0 0\nvertex 0 20 0\nvertex 0 20 20\nendsolid\n".utf8))
        XCTAssertEqual(flat.review().error, "sheet.stl is flat, so there is nothing to print")
    }
    func testEveryFileThatDoesNotOpenIsNamedInWords() {
        var s = PreparationSession()
        let problems = s.importModels([
            (name: "part.3mf", read: { [] }),
            (name: "good.stl", read: { self.cube(40) }),
            (name: "text.stl", read: { Array("hello".utf8) }),
            (name: "bad.stl", read: { Array("solid x\nvertex 0 0 nan\n".utf8) }),
            (name: "huge.stl", read: { throw PreparationSession.ImportError.fileTooLarge(megabytes: 200) })
        ])
        XCTAssertEqual(s.models.map(\.name), ["good.stl"])
        XCTAssertEqual(problems, [
            "part.3mf: Only STL models open on iPhone and iPad.",
            "text.stl: There is no whole triangle in it, so it is empty, cut off or not an STL model.",
            "bad.stl: The corner on line 2 is not three numbers, so the file is damaged.",
            "huge.stl: It is larger than 200 MB, the most this app opens."
        ])
    }
}
