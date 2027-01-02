// SPDX-License-Identifier: AGPL-3.0-only
#include "alloycore/preparation_session.hpp"

#include <algorithm>
#include <cctype>
#include <utility>

namespace alloy {

namespace {

std::string mm(float value) { return std::to_string(static_cast<int>(value)); }

/// A rectangle of the plate to lay parts out in.
struct Region { float x, y, width, depth; };

/// The whole plate, or what is left of it beside and behind a corner that the printer keeps free. The first one that holds everything is used.
std::vector<Region> regions(const BuildVolume& volume) {
    float right = 0, back = 0;
    for (const auto& corner : volume.noPrint) {
        right = std::max(right, static_cast<float>(corner.right));
        back = std::max(back, static_cast<float>(corner.back));
    }
    if (right <= 0 || back <= 0) return {{0, 0, volume.bedX, volume.bedY}};
    return {{right, 0, volume.bedX - right, volume.bedY}, {0, back, volume.bedX, volume.bedY - back}};
}

bool fits(float width, float depth, float roomX, float roomY) { return width <= roomX + kPlanTolerance && depth <= roomY + kPlanTolerance; }

/// What keeps one model off the plate, whatever else is on it, or nothing. The planner knows its parts by number only.
std::string alone(const ImportedModel& m, const BuildVolume& volume) {
    const float width = m.bounds.width(), depth = m.bounds.depth(), height = m.bounds.height();
    if (width <= 0 || depth <= 0 || height <= 0) return m.name + " is flat, so there is nothing to print";
    if (height > volume.bedZ) return m.name + " is taller than the " + mm(volume.bedZ) + " mm build height";
    if (!fits(width, depth, volume.bedX, volume.bedY) && !fits(depth, width, volume.bedX, volume.bedY))
        return m.name + " is larger than the " + mm(volume.bedX) + " x " + mm(volume.bedY) + " mm build plate";
    for (const Region& room : regions(volume))
        if (fits(width, depth, room.width, room.depth) || fits(depth, width, room.width, room.depth)) return "";
    return m.name + " reaches into the corner that this printer keeps free";
}

}  // namespace

ReadModel PreparationSession::read(const std::string& name, const std::vector<std::uint8_t>& data) {
    ReadModel r;
    r.name = name;
    std::string lower = name;
    std::transform(lower.begin(), lower.end(), lower.begin(), [](unsigned char c) { return std::tolower(c); });
    if (lower.size() < 4 || lower.compare(lower.size() - 4, 4, ".stl") != 0) {
        r.error = name + ": only STL files open here. OBJ, 3MF and STEP open in the Android app.";
        return r;
    }
    StlResult stl = readStl(data);
    if (!stl.ok) r.error = name + ": " + stl.error;
    else r.mesh = std::move(stl.mesh);
    return r;
}

ImportResult PreparationSession::add(ReadModel model) {
    ImportResult r;
    r.error = model.error;
    if (!r.error.empty()) return r;
    if (models_.size() >= kMaxModels) { r.error = model.name + ": there is room for " + std::to_string(kMaxModels) + " models. Remove one first."; return r; }
    ImportedModel m;
    m.id = nextId_++;
    m.name = std::move(model.name);
    m.bounds = model.mesh.bounds();
    m.mesh = std::move(model.mesh);
    r.ok = true;
    r.id = m.id;
    models_.push_back(std::move(m));
    return r;
}

ImportResult PreparationSession::importModel(const std::string& name, const std::vector<std::uint8_t>& data) { return add(read(name, data)); }

const std::vector<Printer>& PreparationSession::printers() {
    static const std::vector<Printer> all = [] {
        std::vector<Printer> list = {{"A1 mini", BuildVolume()}, {"A1", BuildVolume::a1()}, {"P1S", BuildVolume::p1s()}};
        for (Printer& printer : list) printer.volume.notesMovesBeside = true;
        return list;
    }();
    return all;
}

void PreparationSession::choosePrinter(int index) {
    if (index < 0 || index >= static_cast<int>(printers().size())) return;
    printer_ = index;
    volume = printers()[static_cast<std::size_t>(index)].volume;
}

void PreparationSession::remove(int id) {
    models_.erase(std::remove_if(models_.begin(), models_.end(), [id](const ImportedModel& m) { return m.id == id; }),
                  models_.end());
}

std::string PreparationSession::plateLabel(int sourceIndex, bool turned) {
    return std::to_string(sourceIndex + 1) + (turned ? " (90\xC2\xB0)" : "");
}

std::string PreparationSession::listTitle(int sourceIndex) const {
    return plateLabel(sourceIndex, false) + ". " + models_.at(static_cast<std::size_t>(sourceIndex)).name;
}

PlateReview PreparationSession::review() const {
    PlateReview out;
    if (models_.empty()) { out.error = "No models yet. Add an STL file to see how it fits the plate."; return out; }
    std::vector<PlanPart> parts;
    for (std::size_t slot = 0; slot < models_.size(); ++slot) {
        const auto& m = models_[slot];
        out.error = alone(m, volume);
        if (!out.error.empty()) return out;
        parts.push_back({static_cast<int>(slot), m.bounds.width(), m.bounds.depth()});
    }
    for (const Region& room : regions(volume)) {
        PlanResult plan = planPlate(parts, room.width, room.depth, clearanceMm);
        if (!plan.ok) { out.error = plan.error; continue; }
        for (auto& placed : plan.placements) { placed.x += room.x; placed.y += room.y; }
        out.error.clear();
        out.placements = std::move(plan.placements);
        return out;
    }
    return out;
}

}  // namespace alloy
