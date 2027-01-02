// SPDX-License-Identifier: AGPL-3.0-only
// Mirrors slicer-ports/ios/AlloyCore unit tests (themselves mirroring AndroidPipelineTest / PlateArrangementPlannerTest).
#include <cstring>
#include <cstdint>
#include <cmath>
#include <optional>

#include "alloycore/gcode_safety.hpp"
#include "alloycore/plate_planner.hpp"
#include "alloycore/preparation_session.hpp"
#include "alloycore/stl_reader.hpp"
#include "check.hpp"

using namespace alloy;

static std::optional<std::string> S(const std::string& s) { return s; }
static std::string replaceAll(std::string s, const std::string& a, const std::string& b) {
    for (std::size_t p = s.find(a); p != std::string::npos; p = s.find(a, p + b.size())) s.replace(p, a.size(), b);
    return s;
}

static void gcodeTests() {
    auto commentsOnly = inspectGcode(S("; G90\n; M83\n; M104 S0\n; G1 X1 Y1 E1\n"));
    CHECK(!commentsOnly.isValid());
    CHECK(contains(commentsOnly.summary(), "G90"));
    auto valid = inspectGcode(S("N1 G90*11\nM83\nG1 X1 Y1 E0.25\nM104 S0\n"));
    CHECK_MSG(valid.isValid(), valid.summary());
    CHECK(valid.hasAbsolutePositioning && valid.hasExtrusionMode && valid.hasStopTemperature && valid.hasPrintableMotion);

    CHECK_EQ(inspectGcode(std::nullopt).summary(), std::string("G-code output is empty"));
    CHECK_EQ(inspectGcode(S("  \n\t")).summary(), std::string("G-code output is empty"));

    // What is not G-code gets no verdict about the print.
    const std::string package("PK\x03\x04 and more", 13);
    CHECK_EQ(notGcode(package, inspectGcode(S(package), BuildVolume{})), std::string("it is a package, made like a ZIP. Open the G-code inside it."));
    CHECK(isPackage(package) && !isPackage("PK"));
    for (const char* other : {"solid c\nvertex 0 0 0\nendsolid c\n", "; only a comment\n", "hello"})
        CHECK_MSG(contains(notGcode(other, inspectGcode(S(other), BuildVolume{})), "no G-code in it"), other);
    for (const char* some : {"G1 X900", "G28\n", "M104 S0\n", "N1 G90*11\n"}) CHECK_MSG(notGcode(some, inspectGcode(S(some), BuildVolume{})).empty(), some);

    const std::string strictValid = "G28\nG90\nM83\nG92 E0\nG1 Z0.2\nG1 X10 Y10 E0.4\nM104 S0\nM140 S0\n";
    BuildVolume v;
    auto ok = inspectGcode(S(strictValid), v);
    CHECK_MSG(ok.isValid(), ok.summary());
    CHECK(ok.hasHoming && ok.hasStopBed);
    auto outside = inspectGcode(S(replaceAll(strictValid, "X10 Y10", "X180.6 Y10")), v);
    CHECK(!outside.isValid());
    CHECK_MSG(contains(outside.summary(), "build plate"), outside.summary());
    CHECK(contains(outside.summary(), "180 \xC3\x97 180 mm"));
    auto missing = inspectGcode(S(replaceAll(strictValid, "M140 S0\n", "")), v);
    CHECK(!missing.isValid() && contains(missing.summary(), "M140 S0"));
    CHECK(inspectGcode(S(replaceAll(strictValid, "X10 Y10", "X180.5 Y10")), v).isValid());  // tolerance edge

    const std::string prefix = "G28\nG90\nM83\nG1 Z0.2\nG1 X10 Y90\n";
    CHECK(inspectGcode(S(prefix + "G3 X90 Y90 I40 J0 E0.4\nM104 S0\nM140 S0\n"), v).isValid());
    auto arcOut = inspectGcode(S("G28\nG90\nM83\nG1 Z0.2\nG1 X10 Y110\nG2 X170 Y110 I80 J0 E0.4\nM104 S0\nM140 S0\n"), v);
    CHECK(!arcOut.isValid() && contains(arcOut.summary(), "arc"));
    auto radius = inspectGcode(S(prefix + "G3 X90 Y90 R40 E0.4\nM104 S0\nM140 S0\n"), v);
    CHECK(!radius.isValid() && contains(radius.summary(), "radius arcs"));

    // `G1 X160 Y90` and then one more command, on a plate of 180 x 180 mm.
    auto after160 = [&](const std::string& line) {
        return inspectGcode(S("G28\nG90\nM83\nG1 Z0.2\nG1 X160 Y90 E1\n" + line + "\nM104 S0\nM140 S0\n"), v);
    };
    auto says = [&](std::initializer_list<const char*> lines, const char* words) {
        for (const char* line : lines) {
            auto report = after160(line);
            CHECK_MSG(*words ? contains(report.summary(), words) : report.isValid(), std::string(line) + ": " + report.summary());
        }
    };
    says({"G2 X160 Y90 I60 J0 E2", "G3 I60 J0 E2", "G3 I60 E2", "G2 I60", "G2 J95"}, "arc leaves");
    says({"G2 X160 Y90 I-60 J0 E2", "G3 I-60 E2", "G1 Z1\nG3 J15"}, "");
    // The turn that lifts the nozzle beside the edge is how Bambu Studio leaves a finished line.
    says({"G1 Z0.4\nG0 X179.5 Y90\nG2 Z0.8 I1.217 J0 P1 F60000"}, "");
    says({"G0 X179.5 Y90\nG2 I1.217 J0 E1"}, "arc leaves");
    says({"G1X260Y90E3", "G01 X260 Y90 E3", "g01x260y90e3", "G1 X260Y90 E3", "N7G1X260Y90E3", "G1.0 X260 Y90 E3"}, "moves outside");
    says({"G1,X260 Y90 E3", "X260 Y90 E3", "G1.5 X260", "M104 S1e3"}, "cannot be read");
    says({"G20"}, "inches");
    says({"G1X20Y90E3", "M1002 gcode_claim_action : 2", "G29.1 Z-0.02", "T1000", "M620 S0A", "TIMELAPSE_FRAME", "M117 X260"}, "");
    // G92 calls the place where the head is by another number; the head stays where it is.
    says({"G92 X0\nG1 X100 E2", "G92 Y-50\nG1 Y50 E2"}, "moves outside");
    says({"G1 Z10\nG92 Z100\nG1 Z5"}, "Z range");
    says({"G1 Z10\nG92\nG1 Z-10.5\nG1 X-60 E2", "G1 Z-0.45\nG1 X100 E2", "G1 Z0\nG1 X100 E2", "G28\nG1 X100 Y90 E2"}, "in the build plate");
    says({"M84\nG1 X100 E2", "M18 X Y Z\nG28 X\nG1 X100 E2"}, "before the G28");
    says({"M221 S900\nG1 X100 E10"}, "far more plastic");
    // Standing still, the nozzle may push out what it pulled back and a drop, no more.
    says({"G1 E500 F300", "G1 Z0.21 E500", "G1 E-2\nG1 E13", "G1 E6\nG1 E6", "G1 Z0.4 E4\nG1 E4\nG1 X160 Y90 E4", "G1 Z20\nG1 E101", "M82\nG92 E0\nG1 E11"}, "blob of plastic");
    says({"G1 E-0.8\nG1 X20 Y90 E1\nG1 E0.8", "G1 E9", "G1 E-60\nG1 E68", "G1 E8\nG1 X20 Y90 E2\nG1 E8", "G1 Z20\nG1 E50\nG1 E-1", "G1 X150 Y90 E-3\nG1 E12", "M82\nG92 E0\nG1 E-20\nG1 E0\nG1 E9"}, "");
    says({"G92 E0\nG1 X100 E2", "G92 X0 Y0\nG1 X-60 Y-30 E2", "G1 Z10\nG92 Z0\nG1 Z-9.8\nG1 X100 E2", "G92 X0\nG28 X\nG1 X100 E2", "M84 S600\nG1 X100 E2", "M84 E\nG1 X100 E2", "M84\nG28\nG1 Z0.2\nG1 X100 Y90 E2", "M221 S95\nG1 X100 E2", "G1 Z0.05\nG1 X100 E2"}, "");
    const std::string whole = "G90\nM83\nG1 Z0.2\nG1 X60 Y90 E1\nG1 X160 Y90 E2\nM104 S0\nM140 S0\n";
    for (const char* home : {"G28 X\n", "G28 X Y\n", "G28 Y0\n"}) CHECK(contains(inspectGcode(S(home + whole), v).summary(), "before the G28"));
    for (const char* home : {"G28\n", "G28 X\nG28 Z P0 T300\n", "G28 T145\n", "G28 W\n", "G28 X Y Z\n"}) CHECK(inspectGcode(S(home + whole), v).isValid());

    const std::string heated = "M140 S60\nM104 S220\nM190 S60\nM109 S220\n" + strictValid;
    CHECK(inspectGcode(S(heated), v).isValid());
    auto coldNozzle = inspectGcode(S(replaceAll(heated, "S220", "S145")), v);
    CHECK_MSG(contains(coldNozzle.summary(), "nozzle heater is off"), coldNozzle.summary());
    auto hotBed = inspectGcode(S(replaceAll(heated, "S60", "S90")), v);
    CHECK_MSG(contains(hotBed.summary(), "limit of 80"), hotBed.summary());

    CHECK_EQ(inspectGcode(S(strictValid), BuildVolume{0, 180, 180}).summary(), std::string("G-code safety build volume is invalid"));
    CHECK_EQ(inspectGcode(S(strictValid), BuildVolume{std::nanf(""), 180, 180}).summary(),
             std::string("G-code safety build volume is invalid"));

    // The first line lies on the plate; lifting before it is fine as long as the nozzle comes down again.
    auto floating = inspectGcode(S(replaceAll(strictValid, "G1 X10 Y10", "G1 Z5.2 F600\nG1 X10 Y10")), v);
    CHECK(!floating.isValid() && contains(floating.summary(), "starts printing in the air"));
    CHECK(inspectGcode(S(replaceAll(strictValid, "G1 X10 Y10", "G1 Z5 F600\nG1 X9 Y9\nG1 Z0.28 F600\nG1 X10 Y10")), v).isValid());

    // The A1 mini purges, wipes and parks beside its plate; lines stay on it.
    const std::string start = "M140 S60\nM104 S220\nM190 S60\nM109 S220\nG28\nG90\nM83\n", end = "G1 Z40 F600\nM104 S0\nM140 S0\n";
    const std::string first = "G0 X20 Y20 F9000\nG1 Z0.2 F600\nG1 X90 Y20 E2.5\n";
    const std::string purge = "G1 X-13.5 F3000\nG0 X85 Y185 F9000\nG0 Z-1.01\nG0 Z5\nG0 X68 Y-4\nG0 Z0.3\nG0 X88 E10\nG0 X113 E1.2\nG0 Z5\n";
    CHECK_MSG(inspectGcode(S(start + purge + first + end), v).isValid(), inspectGcode(S(start + purge + first + end), v).summary());
    CHECK(!inspectGcode(S(start + first + purge + end), v).isValid());
    CHECK(!inspectGcode(S(start + first + "G0 X-14 F3000\n" + end), v).isValid());
    CHECK(!inspectGcode(S(start + first + "G1 X182 E3 F3000\n" + end), v).isValid());
    CHECK(!inspectGcode(S(start + purge + first + end), BuildVolume{256, 256, 256}).isValid());

    // A P1S keeps the front left corner of its plate free: the head may go there, lines may not.
    const std::string there = "G0 X30 Y30 F9000\nG1 Z0.2 F600\n";
    auto on = [&](const std::string& body) { return inspectGcode(S(start + there + body + end), BuildVolume::p1s()); };
    CHECK_MSG(on("G1 X90 Y30 E2.5\nG0 X5 Y5\nG0 X30 Y30\nG1 X30 Y5 E1\n").isValid(), on("G1 X90 Y30 E2.5\n").summary());
    for (const char* line : {"G1 X10 Y10 E1\n", "G0 X-0.2 Y40\nG1 X40 Y-0.2 E2\n", "G0 X30 Y5\nG3 X5 Y35 I-25 J5 E2\nG0 X30 Y20\nG2 X30 Y20 I-14 J0 E3\n"})
        CHECK_MSG(contains(on(line).summary(), "the printer keeps free at line"), on(line).summary());
    CHECK(inspectGcode(S(start + there + "G1 X10 Y10 E1\n" + end), v).isValid());

    // How far the heads of the other two go beside their plates is in no source here: that is said, and is no fault. Lines stay on the plate all the same.
    for (const auto& printer : PreparationSession::printers()) {
        const bool known = printer.name == "A1 mini";
        const std::string side = "G0 X-48.2 F9000\nG0 Y265\nG0 X-60\n";
        for (const std::string& file : {start + "G0 Z5\n" + side + first + end, start + first + "G0 Z5\n" + side + end}) {
            auto report = inspectGcode(S(file), printer.volume);
            CHECK_MSG(report.isValid() == !known && report.notes.size() == (known ? 0u : 1u), printer.name + ": " + report.summary());
            // The line is that of the furthest move, which is the third of these.
            const std::string line = file.find(side) < file.find(first) ? "11." : "14.";
            if (!known) CHECK_MSG(contains(report.notes[0], ("up to 60 mm past the plate, furthest at line " + line).c_str()) && contains(report.notes[0], "not checked"), report.notes[0]);
        }
        // No printer of this size reaches this far, whatever else is not known about it.
        for (const char* line : {"G0 X-644\n", "G0 Y330\n", "G0 X-20\nG0 Z-30\n"}) {
            auto report = inspectGcode(S(start + first + "G0 Z5\n" + line + "G0 Z5\n" + end), printer.volume);
            CHECK_MSG(!report.isValid() && contains(report.summary(), "G-code moves outside"), printer.name + ": " + line + report.summary());
        }
        for (const char* line : {"G1 X270 Y30 E5\n", "G0 X-20\nG1 X90 Y30 E5\n", "G0 Z-3\n"}) CHECK_MSG(!inspectGcode(S(start + first + line + end), printer.volume).isValid(), line);
        CHECK(inspectGcode(S(start + first + end), printer.volume).notes.empty());
    }
    CHECK(!inspectGcode(S(start + "G0 Y265\n" + first + end), BuildVolume::p1s()).isValid());

    // On the screen each thing is said once, in words.
    std::string often = "G0 Z5\n";
    for (int n = 0; n < 5; ++n) often += "G0 X300\nG0 X20\n";
    auto said = findings(inspectGcode(S(start + first + often + "G1 Z40\nM140 S0\n"), v));
    CHECK_EQ(said.size(), std::size_t(2));
    CHECK_MSG(said.size() == 2 && said[0] == "It moves outside the 180 \xC3\x97 180 mm build plate, at line 12 and 4 more." && said[1] == "The nozzle is not switched off at the end (M104 S0).", said.empty() ? "" : said[0]);
    for (int n = 0; n < 80; ++n) often += "G0 X300\nG0 X20\n";
    said = findings(inspectGcode(S(start + first + often + end), v));
    CHECK_MSG(said.size() == 1 && contains(said[0], "at line 12 and at least 63 more."), said.empty() ? "" : said[0]);
    for (const auto& words : findings(inspectGcode(S("G1 X900 E1"), v))) CHECK_MSG(words.find("G-code") == std::string::npos && words.back() == '.', words);

    // Every way to end a line.
    for (const char* ending : {"\n", "\r\n", "\r"}) {
        CHECK_MSG(inspectGcode(S(replaceAll(start + first + end, "\n", ending)), v).isValid(), "line ends");
        CHECK(contains(inspectGcode(S(replaceAll(start + first + "; G1 X1\nG1 X999\n" + end, "\n", ending)), v).summary(), "at line 12"));
    }

    auto hot = inspectGcode(S("G90\nM83\nG1 X1 Y1 E1\nM104 S200\n"));
    CHECK(!hot.hasStopTemperature);

    auto rel = inspectGcode(S("G28\nG90\nM83\nG1 Z0.2\nG1 X170 Y10 E0.1\nG91\nG1 X20 E0.1\nG90\nM104 S0\nM140 S0\n"), v);
    CHECK(!rel.isValid() && contains(rel.summary(), "build plate"));

    auto z = inspectGcode(S("G28\nG90\nM83\nG1 Z186 E0.1 (X999 comment)\nG1 X5 Y5 E0.1\nM104 S0\nM140 S0\n"), v);
    bool zRange = false, plate = false;
    for (auto& e : z.errors) { zRange |= contains(e, "Z range"); plate |= contains(e, "build plate"); }
    CHECK(zRange && !plate);

    // Streaming: one byte at a time, including a multi-byte UTF-8 character in a comment.
    const std::string text = "; caf\xC3\xA9 \xE2\x82\xAC \xF0\x9F\x98\x80\nG90\nM83\nG1 X2 Y3 E0.4\nM104 S0\n";
    GcodeStream st;
    for (char c : text) CHECK(st.accept(&c, 1));
    auto sr = st.finish();
    CHECK_MSG(sr.isValid(), sr.summary());
    CHECK_EQ(inspectGcode(S(text)).errors.size(), sr.errors.size());

    // UTF-8 decoding: invalid bytes become U+FFFD, valid sequences round-trip to UTF-16.
    auto u = utf8ToUtf16(std::string("a\xFF" "b\xC3\xA9\xF0\x9F\x98\x80"));
    CHECK_EQ(u.size(), std::size_t(6));
    CHECK(u[1] == 0xFFFD && u[3] == 0xE9 && u[4] == 0xD83D && u[5] == 0xDE00);
}

static std::vector<std::uint8_t> binaryStl(const std::vector<std::vector<float>>& tris) {
    std::vector<std::uint8_t> d(80, 0);
    std::uint32_t n = static_cast<std::uint32_t>(tris.size());
    for (int i = 0; i < 4; ++i) d.push_back(static_cast<std::uint8_t>(n >> (8 * i)));
    for (auto& t : tris) {
        d.insert(d.end(), 12, 0);
        for (float f : t) { std::uint32_t b; std::memcpy(&b, &f, 4); for (int i = 0; i < 4; ++i) d.push_back(static_cast<std::uint8_t>(b >> (8 * i))); }
        d.push_back(0); d.push_back(0);
    }
    return d;
}
static std::vector<std::uint8_t> bytes(const std::string& s) { return {s.begin(), s.end()}; }

static void stlTests() {
    auto m = readStl(binaryStl({{0, 0, 0, 20, 0, 0, 0, 10, 5}}));
    CHECK(m.ok); CHECK_EQ(m.mesh.triangleCount(), std::size_t(1));
    auto b = m.mesh.bounds();
    CHECK(b.minX == 0 && b.maxX == 20 && b.maxY == 10 && b.maxZ == 5 && b.width() == 20);

    auto a = readStl(bytes("solid t\r\nfacet normal 0 0 1\r\nouter loop\r\nvertex 0 0 0\r\nvertex 1.5 0 0\r\nvertex 0 2e1 3\r\nendloop\r\nendfacet\r\nendsolid\r\n"));
    CHECK(a.ok); CHECK(a.mesh.bounds().maxY == 20 && a.mesh.bounds().maxZ == 3);

    auto tabs = readStl(bytes("solid t\nvertex\t0\t0\t0\n\tVERTEX \t1 0 0\nvertex 0 1\t0\nvertexes 9 9 9\nendsolid\n"));
    CHECK(tabs.ok && tabs.mesh.vertices == (std::vector<float>{0, 0, 0, 1, 0, 0, 0, 1, 0}));
    auto mac = readStl(bytes("solid t\rvertex 0 0 0\rvertex 1 0 0\rvertex 0 1 2\rendsolid\r"));
    CHECK(mac.ok && mac.mesh.triangleCount() == 1 && mac.mesh.bounds().maxZ == 2);
    // A facet without area at the origin, as some programs leave one, is no part of a model that stands elsewhere. One within the model stays.
    for (const char* text : {"solid t\nvertex 100 100 50\nvertex 120 100 50\nvertex 100 130 60\nvertex 0 0 0\nvertex 0 0 0\nvertex 0 0 0\n",
                             "solid t\nvertex 0 0 0\nvertex 1 1 1\nvertex 2 2 2\nvertex 100 100 50\nvertex 120 100 50\nvertex 100 130 60\n"}) {
        auto stray = readStl(bytes(text));
        CHECK(stray.ok && stray.mesh.triangleCount() == 1 && stray.mesh.bounds().width() == 20 && stray.mesh.bounds().minZ == 50);
    }
    auto strayBinary = readStl(binaryStl({{0, 0, 0, 0, 0, 0, 0, 0, 0}, {100, 100, 50, 120, 100, 50, 100, 130, 60}, {110, 110, 55, 110, 110, 55, 110, 110, 55}}));
    CHECK(strayBinary.ok && strayBinary.mesh.triangleCount() == 2 && strayBinary.mesh.bounds().minX == 100);
    auto bad = readStl(bytes("solid x\nvertex 0 0 nan\nvertex 1 1 1\nvertex 2 2 2\n"));
    CHECK(!bad.ok && contains(bad.error, "corner on line 2"));
    CHECK(!readStl(bytes("solid x\nendsolid\n")).ok);
    CHECK(!readStl(bytes("solid x\nvertex 0 0 0\nvertex 1 1 1\n")).ok);
    auto broken = readStl(binaryStl({{0, 0, 0, 20, 0, 0, 0, 10, 5}, {0, 0, 0, 1, std::nanf(""), 0, 0, 1, 1}}));
    CHECK(!broken.ok && contains(broken.error, "Triangle 2"));
    auto trunc = binaryStl({{0, 0, 0, 1, 0, 0, 0, 1, 0}});
    trunc.resize(trunc.size() - 10);
    CHECK_EQ(readStl(trunc).error, std::string("The file breaks off after 0 of 1 triangles. Save or download it again."));
    // A large one is said to be too large, whole or cut off, and is not taken for a text with a line that never ends.
    std::vector<std::uint8_t> large(84 + 2000001u * 50u, 0);
    large[80] = 0x81; large[81] = 0x84; large[82] = 0x1E;
    CHECK_EQ(readStl(large).error, std::string("The model has 2000001 triangles, and this app opens up to 2000000. Export it with fewer."));
    large.resize(3000000);
    CHECK(contains(readStl(large).error, "2000001 triangles"));
    large[80] = 0x80;
    CHECK_EQ(readStl(large).error, std::string("The file breaks off after 59998 of 2000000 triangles. Save or download it again."));
    CHECK(!readStl(bytes("solid x\nvertex 1 2 3\nvertex 1 inf 3\nvertex 0 0 1\n")).ok);  // non-finite rejected
}

static void planTests() {
    auto r = planPlate({{0, 66, 34}, {1, 34, 66}, {2, 24, 24}}, 100, 100, 2);
    CHECK(r.ok && r.placements.size() == 3);
    for (auto& p : r.placements) {
        CHECK(p.x >= 0 && p.y >= 0 && p.maxX() <= 100.0001f && p.maxY() <= 100.0001f);
        CHECK(p.rotationDegrees == 0 || p.rotationDegrees == 90);
    }
    for (std::size_t i = 0; i < r.placements.size(); ++i)
        for (std::size_t j = i + 1; j < r.placements.size(); ++j) {
            auto &l = r.placements[i], &q = r.placements[j];
            bool sepX = l.maxX() + 1.9999f <= q.x || q.maxX() + 1.9999f <= l.x;
            bool sepY = l.maxY() + 1.9999f <= q.y || q.maxY() + 1.9999f <= l.y;
            CHECK_MSG(sepX || sepY, "packed parts must not overlap");
        }
    auto order = planPlate({{7, 12, 12}, {2, 60, 20}, {5, 20, 60}}, 100, 100, 2);
    CHECK(order.ok && order.placements[0].sourceIndex == 2 && order.placements[1].sourceIndex == 5 && order.placements[2].sourceIndex == 7);
    auto big = planPlate({{0, 101, 10}}, 100, 100, 2);
    CHECK(!big.ok && contains(big.error, "larger"));
    PlanPart p{1, 10, 10};
    CHECK(!planPlate({p, p}, 100, 100, 0).ok);
    CHECK(!planPlate({}, 100, 100, 0).ok);
    CHECK(!planPlate({p}, std::nanf(""), 100, 0).ok);
    CHECK(!planPlate({p}, 100, 100, -1).ok);
    auto shelf = planPlate({{0, 60, 30}, {1, 60, 30}}, 65, 100, 2);
    CHECK(shelf.ok && shelf.placements[0].y == 0 && shelf.placements[1].y == 32);
    CHECK(!planPlate({{0, 60, 60}, {1, 60, 60}}, 100, 100, 2).ok);
}

static std::vector<std::uint8_t> tri(float s) {
    return bytes("solid c\nvertex 0 0 0\nvertex " + std::to_string(s) + " 0 0\nvertex 0 " + std::to_string(s) + " " + std::to_string(s) + "\nendsolid\n");
}

static void sessionTests() {
    PreparationSession s;
    CHECK(s.importModel("a.stl", tri(40)).ok);
    auto b = s.importModel("B.STL", tri(60));
    CHECK(b.ok);
    auto rv = s.review();
    CHECK(rv.ok() && rv.placements.size() == 2);
    // The list has the numbers that the plate drawing shows.
    for (auto& p : rv.placements)
        CHECK_EQ(s.listTitle(p.sourceIndex), PreparationSession::plateLabel(p.sourceIndex, false) + ". " + s.models()[p.sourceIndex].name);
    CHECK_EQ(s.listTitle(1), std::string("2. B.STL"));
    CHECK_EQ(PreparationSession::plateLabel(1, true), std::string("2 (90\xC2\xB0)"));
    s.remove(b.id);
    CHECK_EQ(s.models().size(), std::size_t(1));

    PreparationSession t;
    CHECK(!t.importModel("x.3mf", {}).ok);
    CHECK(t.importModel("tall.stl", tri(200)).ok);
    CHECK(contains(t.review().error, "taller"));
    PreparationSession u;
    for (int i = 0; i < 3; ++i) CHECK(u.importModel("p" + std::to_string(i) + ".stl", tri(100)).ok);
    CHECK(!u.review().ok());  // three 100x100 parts cannot share 180x180

    // A model that does not fit is called by its name: the numbers of the planner start at 0 and mean nothing to people.
    PreparationSession wide;
    CHECK(wide.importModel("small.stl", tri(40)).ok);
    CHECK(wide.importModel("table top.stl", bytes("solid c\nvertex 0 0 0\nvertex 200 0 0\nvertex 0 20 20\nendsolid\n")).ok);
    CHECK_EQ(wide.review().error, std::string("table top.stl is larger than the 180 x 180 mm build plate"));
    PreparationSession exact;
    CHECK(exact.importModel("exact.stl", tri(180)).ok);
    CHECK(exact.review().ok());
    PreparationSession flat;
    CHECK(flat.importModel("sheet.stl", bytes("solid c\nvertex 0 0 0\nvertex 0 20 0\nvertex 0 20 20\nendsolid\n")).ok);
    CHECK(contains(flat.review().error, "sheet.stl is flat"));
    CHECK_EQ(PreparationSession().review().error, std::string("No models yet. Add an STL file to see how it fits the plate."));
}

static void printerTests() {
    CHECK_EQ(PreparationSession::printers().size(), std::size_t(3));
    PreparationSession s;
    CHECK_EQ(s.printer(), 0);
    CHECK_EQ(s.volume.bedX, 180.0f);
    CHECK(s.importModel("tall.stl", tri(200)).ok);
    CHECK(!s.review().ok());
    s.choosePrinter(1);
    CHECK(s.review().ok() && s.volume.bedX == 256.0f && s.volume.bedLimit == 100);
    s.choosePrinter(7);
    CHECK_EQ(s.printer(), 1);
    // The corner that a P1S keeps free stays free, whichever way the parts go round it.
    s.choosePrinter(2);
    for (float side : {30.0f, 60.0f, 90.0f}) CHECK(s.importModel("part.stl", tri(side)).ok);
    s.remove(0);
    auto rv = s.review();
    CHECK_MSG(rv.ok(), rv.error);
    for (auto& p : rv.placements) CHECK_MSG(p.x >= 18 || p.y >= 28, "a part stands in the corner");
    PreparationSession wide, deep, most;
    for (PreparationSession* each : {&wide, &deep, &most}) each->choosePrinter(2);
    CHECK(wide.importModel("wide.stl", bytes("solid c\nvertex 0 0 0\nvertex 250 0 0\nvertex 0 220 20\nendsolid\n")).ok);
    CHECK(wide.review().ok() && (wide.review().placements[0].y >= 28 || wide.review().placements[0].x >= 18));
    CHECK(deep.importModel("deep.stl", bytes("solid c\nvertex 0 0 0\nvertex 230 0 0\nvertex 0 250 20\nendsolid\n")).ok);
    CHECK(deep.review().ok() && deep.review().placements[0].x >= 18);
    CHECK(most.importModel("most.stl", bytes("solid c\nvertex 0 0 0\nvertex 250 0 0\nvertex 0 250 20\nendsolid\n")).ok);
    CHECK_EQ(most.review().error, std::string("most.stl reaches into the corner that this printer keeps free"));
}

/// What fits one by one still has to fit together, and a larger plate has room that a smaller one has not.
static void togetherTests() {
    PreparationSession s;
    for (float side : {40.0f, 60.0f, 170.0f}) CHECK(s.importModel("part.stl", tri(side)).ok);
    CHECK_EQ(s.review().error, std::string("The parts do not fit together on the build plate"));
    s.choosePrinter(1);
    CHECK_MSG(s.review().ok(), s.review().error);
    CHECK(s.importModel("large.stl", tri(200)).ok);
    CHECK(!s.review().ok() && s.review().placements.empty());
}

/// Reading needs no session, so another thread can do it; what it found is added later, in order.
static void readTests() {
    ReadModel good = PreparationSession::read("good.stl", tri(40)), bad = PreparationSession::read("x.3mf", {});
    CHECK(good.error.empty() && good.mesh.triangleCount() == 1);
    CHECK(contains(bad.error, "only STL"));
    PreparationSession s;
    CHECK(!s.add(bad).ok && s.models().empty());
    CHECK(s.add(good).ok && s.models().size() == 1);
    for (std::size_t i = 1; i < PreparationSession::kMaxModels; ++i) CHECK(s.add(good).ok);
    CHECK(contains(s.add(good).error, "there is room for 64 models"));
}

int main() {
    gcodeTests(); stlTests(); planTests(); sessionTests(); printerTests(); togetherTests(); readTests();
    std::printf("unit_test: %d checks, %d failures\n", g_checks, g_failures);
    return g_failures == 0 ? 0 : 1;
}
