// SPDX-License-Identifier: AGPL-3.0-only
// Pure, UI-free state for the Ubuntu Touch preparation/inspection companion.
// The QML shell only renders it. Mirrors slicer-ports/ios/AlloyCore PreparationSession.
#pragma once
#include <string>
#include <vector>
#include "alloycore/gcode_safety.hpp"
#include "alloycore/plate_planner.hpp"
#include "alloycore/stl_reader.hpp"

namespace alloy {

struct ImportedModel {
    int id = 0;
    std::string name;
    TriangleMesh mesh;
    MeshBounds bounds;
};

/// A file that was read and is not on the plate yet, or why it could not be read.
struct ReadModel {
    std::string name;
    TriangleMesh mesh;
    std::string error;  // empty when ok
};

struct Printer {
    std::string name;
    BuildVolume volume;
};

struct PlateReview {
    std::vector<Placement> placements;
    std::string error;  // empty when ok
    bool ok() const { return error.empty(); }
};

struct ImportResult {
    bool ok = false;
    int id = -1;
    std::string error;
};

class PreparationSession {
public:
    static constexpr std::size_t kMaxModels = 64;
    BuildVolume volume;
    float clearanceMm = 2.0f;

    /// Only STL is supported on Ubuntu Touch today (OBJ/3MF/STEP readers exist only on Android).
    ImportResult importModel(const std::string& name, const std::vector<std::uint8_t>& data);
    /// The slow half of an import. It touches no session, so it may run on any thread; add() is the quick half.
    static ReadModel read(const std::string& name, const std::vector<std::uint8_t>& data);
    ImportResult add(ReadModel model);
    /// The printers the Android app plans for, the A1 mini first.
    static const std::vector<Printer>& printers();
    int printer() const { return printer_; }
    /// The plate and the limits of this one from now on; a number that names none changes nothing.
    void choosePrinter(int index);
    void remove(int id);
    const std::vector<ImportedModel>& models() const { return models_; }
    /// What the model is called on the plate drawing: its number in the list, and whether it was turned.
    static std::string plateLabel(int sourceIndex, bool turned);
    /// The model in the list, with the same number before its name.
    std::string listTitle(int sourceIndex) const;
    /// Footprint check against the plate. Never changes tilt/upright orientation.
    PlateReview review() const;
private:
    std::vector<ImportedModel> models_;
    int nextId_ = 0;
    int printer_ = 0;
};

}  // namespace alloy
