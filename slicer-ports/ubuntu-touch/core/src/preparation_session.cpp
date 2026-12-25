// SPDX-License-Identifier: AGPL-3.0-only
#include "alloycore/preparation_session.hpp"

#include <algorithm>
#include <cctype>

namespace alloy {

namespace {

std::string mm(float value) { return std::to_string(static_cast<int>(value)); }

/// What keeps one model off the plate, whatever else is on it, or nothing. The planner knows its parts by number only.
std::string alone(const ImportedModel& m, const BuildVolume& volume) {
    const float width = m.bounds.width(), depth = m.bounds.depth(), height = m.bounds.height();
    if (width <= 0 || depth <= 0 || height <= 0) return m.name + " is flat, so there is nothing to print";
    if (height > volume.bedZ) return m.name + " is taller than the " + mm(volume.bedZ) + " mm build height";
    auto fits = [&volume](float w, float d) { return w <= volume.bedX + kPlanTolerance && d <= volume.bedY + kPlanTolerance; };
    if (!fits(width, depth) && !fits(depth, width))
        return m.name + " is larger than the " + mm(volume.bedX) + " x " + mm(volume.bedY) + " mm build plate";
    return "";
}

}  // namespace

ImportResult PreparationSession::importModel(const std::string& name, const std::vector<std::uint8_t>& data) {
    ImportResult r;
    std::string lower = name;
    std::transform(lower.begin(), lower.end(), lower.begin(), [](unsigned char c) { return std::tolower(c); });
    if (lower.size() < 4 || lower.compare(lower.size() - 4, 4, ".stl") != 0) {
        r.error = name + ": only STL import is supported on Ubuntu Touch (OBJ, 3MF and STEP are Android-only)";
        return r;
    }
    if (models_.size() >= kMaxModels) { r.error = name + ": there is room for " + std::to_string(kMaxModels) + " models. Remove one first."; return r; }
    StlResult stl = readStl(data);
    if (!stl.ok) { r.error = name + ": " + stl.error; return r; }
    ImportedModel m;
    m.id = nextId_++;
    m.name = name;
    m.bounds = stl.mesh.bounds();
    m.mesh = std::move(stl.mesh);
    r.ok = true;
    r.id = m.id;
    models_.push_back(std::move(m));
    return r;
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
    if (models_.empty()) { out.error = "No models imported"; return out; }
    std::vector<PlanPart> parts;
    for (std::size_t slot = 0; slot < models_.size(); ++slot) {
        const auto& m = models_[slot];
        out.error = alone(m, volume);
        if (!out.error.empty()) return out;
        parts.push_back({static_cast<int>(slot), m.bounds.width(), m.bounds.depth()});
    }
    PlanResult plan = planPlate(parts, volume.bedX, volume.bedY, clearanceMm);
    if (!plan.ok) { out.error = plan.error; return out; }
    out.placements = std::move(plan.placements);
    return out;
}

}  // namespace alloy
