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
        XCTAssertEqual(PreparationSession().review().error, "No models yet. Add an STL file to see how it fits the plate.")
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
    private func slab(_ width: Int, _ depth: Int) -> [UInt8] {
        Array("solid c\nvertex 0 0 0\nvertex \(width) 0 0\nvertex 0 \(depth) 20\nendsolid\n".utf8)
    }
    func testThePlateFollowsThePrinter() throws {
        XCTAssertEqual(Printer.all.map(\.name), ["A1 mini", "A1", "P1S"])
        var s = PreparationSession()
        try s.importModel(name: "tall.stl", data: cube(200))
        XCTAssertNotNil(s.review().error)
        s.choosePrinter(1)
        XCTAssertNil(s.review().error); XCTAssertEqual(s.volume.bedX, 256); XCTAssertEqual(s.volume.bedLimit, 100)
        s.choosePrinter(7)
        XCTAssertEqual(s.printer, 1)
    }
    func testTheCornerThatAP1SKeepsFreeStaysFree() throws {
        var s = PreparationSession()
        s.choosePrinter(2)
        for side in [30, 60, 90] { try s.importModel(name: "part.stl", data: cube(Float(side))) }
        XCTAssertNil(s.review().error)
        for p in s.review().placements { XCTAssertTrue(p.x >= 18 || p.y >= 28) }
        var deep = PreparationSession()
        deep.choosePrinter(2)
        try deep.importModel(name: "deep.stl", data: slab(230, 250))
        XCTAssertGreaterThanOrEqual(try XCTUnwrap(deep.review().placements.first).x, 18)
        var most = PreparationSession()
        most.choosePrinter(2)
        try most.importModel(name: "most.stl", data: slab(250, 250))
        XCTAssertEqual(most.review().error, "most.stl reaches into the corner that this printer keeps free")
    }
    func testReadingNeedsNoSessionAndAddingKeepsTheOrder() {
        let good = PreparationSession.read(name: "good.stl") { self.cube(40) }
        let bad = PreparationSession.read(name: "x.3mf") { XCTFail("nothing to read in it"); return [] }
        var s = PreparationSession()
        XCTAssertEqual(s.add([bad, good]), ["x.3mf: Only STL models open on iPhone and iPad."])
        XCTAssertEqual(s.models.map(\.name), ["good.stl"])
        XCTAssertEqual(s.add(Array(repeating: good, count: PreparationSession.maxModels)), ["good.stl: There is room for 64 models. Remove one first."])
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
