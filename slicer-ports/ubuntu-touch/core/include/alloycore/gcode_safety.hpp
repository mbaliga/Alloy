// SPDX-License-Identifier: AGPL-3.0-only
// C++17 port of android/app/src/main/java/com/mbaliga/alloy/GcodeSafetyValidator.java
// (Alloy-authored, no engine-derived code, no Qt). Behavioural parity with the
// Java class is pinned by tests/parity_test.cpp against the JVM-generated
// golden corpus in slicer-ports/ios/AlloyCore/Tests/AlloyCoreTests/Fixtures.
#pragma once
#include <cstddef>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace alloy {

/// How far the head goes past the plate while it does not print: to purge, to wipe and to park. The numbers are the furthest moves in the
/// start, layer and end G-code of Bambu Studio's own export for the A1 mini. No other printer's export is at hand, so how far their heads go is not known.
struct HeadReach {
    double left = -13.5, right = 187, front = -4, back = 186, low = -1.01;

    bool holds(double x, double y) const {
        return x >= left - kRoundingMm && x <= right + kRoundingMm && y >= front - kRoundingMm && y <= back + kRoundingMm;
    }
    bool goesDownTo(double z) const { return z >= low - kRoundingMm; }

private:
    /// What is left over when moves that are given as differences are added up.
    static constexpr double kRoundingMm = 0.05;
};

/// A part of the plate where the printer cannot print, although the head can go there, in millimetres from the front left of the plate.
struct NoPrintRectangle {
    double left = 0, front = 0, right = 0, back = 0;
    /// Whether a straight line comes further into it than this.
    bool crossedBy(double fromX, double fromY, double toX, double toY, double slack) const;
};

/// Build volume for the strict preflight. Defaults are the Bambu A1 Mini plate (180 mm cube).
struct BuildVolume {
    float bedX = 180.0f;
    float bedY = 180.0f;
    float bedZ = 180.0f;
    float nozzle = 0.4f;
    float filamentDiameter = 1.75f;
    /// The hottest the printer goes, and the coldest nozzle that still lays plastic whatever the recipe says, in degrees C.
    double nozzleLimit = 300;
    double bedLimit = 80;
    double coldestPrint = 150;
    /// The highest the first line may lie. A file of another slicer does not say which recipe it is from, so this allows any
    /// ordinary first layer and only refuses a print that starts in the air.
    float firstLayerHeight = 1.0f;
    /// False for a material that is printed on a cold bed.
    bool heatsBed = true;
    std::vector<NoPrintRectangle> noPrint;
    /// Whether a printer whose reach is not known gets a note about the moves beside its plate, and not a fault for each. Every start G-code
    /// of a maker leaves the plate to clean the nozzle, so a check of somebody's own files has to; only Alloy's own files keep to the plate.
    bool notesMovesBeside = false;

    static BuildVolume a1() {
        BuildVolume plate;
        plate.bedX = plate.bedY = plate.bedZ = 256;
        plate.bedLimit = 100;
        return plate;
    }

    /// The plate of a P1S. Its front left corner is the bed_exclude_area of "Bambu Lab P1S 0.4 nozzle.json" of Bambu Studio at the
    /// revision that the Android app's P1S profiles name (da8b44ee34dd349f2ae0df3f1cbae366df482354).
    static BuildVolume p1s() {
        BuildVolume plate;
        plate.bedX = plate.bedY = 256;
        plate.bedZ = 250;
        plate.bedLimit = 100;
        plate.noPrint = {{0, 0, 18, 28}};
        return plate;
    }

    /// Of these printers only the A1 mini has a plate of this size.
    std::optional<HeadReach> reach() const {
        return bedX == 180.0f && bedY == 180.0f && bedZ == 180.0f ? std::optional<HeadReach>(HeadReach{}) : std::nullopt;
    }
};

struct GcodeSafetyReport {
    std::vector<std::string> errors;
    /// What was found and not judged, in words for the screen. It changes nothing about the verdict.
    std::vector<std::string> notes;
    bool hasAbsolutePositioning = false;
    bool hasExtrusionMode = false;
    bool hasStopTemperature = false;
    bool hasStopBed = false;
    bool hasHoming = false;
    bool hasMotion = false;
    bool hasPrintableMotion = false;

    bool isValid() const { return errors.empty(); }
    std::string summary() const { return errors.empty() ? "G-code passed safety preflight" : errors.front(); }
};

constexpr std::size_t kMaxGcodeChars = 128u * 1024u * 1024u;  // UTF-16 code units, like Java String.length()
constexpr std::size_t kMaxGcodeLineChars = 1u * 1024u * 1024u;

/// Non-strict inspection (format-level checks only). `nullopt` behaves like Java null.
GcodeSafetyReport inspectGcode(const std::optional<std::string>& utf8);
/// Strict inspection: homing before printing, the first line on the plate and not in the air above it, both heaters within their limits, hot through the last extrusion and off
/// after it, no more plastic than the lines can hold, every line (incl. arc extrema) on the plate, outside the part of it that the printer keeps free, and every other move where the head can go.
/// A `nullopt` volume falls back to the non-strict inspection, as Java does for a null config.
GcodeSafetyReport inspectGcode(const std::optional<std::string>& utf8, const std::optional<BuildVolume>& volume);

/// The errors in words for the screen: each thing once, with the line where it is first and how often it comes again.
std::vector<std::string> findings(const GcodeSafetyReport& report);

/// Whether a file that begins like this is a ZIP, as a .gcode.3mf is.
bool isPackage(std::string_view firstBytes);
/// Why a file gets no verdict, because what it holds is not G-code; empty when it is. Errors about missing commands would blame the print.
std::string notGcode(std::string_view firstBytes, const GcodeSafetyReport& report);

/// Incremental scanner so a large G-code file is never held in memory in full.
/// Bytes may be split anywhere, including inside a UTF-8 sequence.
class GcodeStream {
public:
    explicit GcodeStream(std::optional<BuildVolume> volume = std::nullopt);
    ~GcodeStream();
    GcodeStream(const GcodeStream&) = delete;
    GcodeStream& operator=(const GcodeStream&) = delete;
    /// Returns false (and records nothing) once the 128 MB limit would be exceeded.
    bool accept(const char* bytes, std::size_t length);
    GcodeSafetyReport finish();
private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

// Exposed for tests.
std::u16string utf8ToUtf16(std::string_view utf8, bool* incompleteTail = nullptr, std::size_t* consumed = nullptr);

}  // namespace alloy
