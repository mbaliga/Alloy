package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

/**
 * The recipe after another printer or material was chosen. How the part is built stays as the person set it: layers, infill, walls,
 * supports, surfaces and the plate. Temperatures, speeds and cooling belong to the plastic and the machine, so they come with the new
 * profile, and whatever somebody had set there is named before it goes.
 */
final class RecipeChange {
    final ProfileCatalog.Profile profile;
    final Slicer.Config config = new Slicer.Config();
    /** What the person had set and another plastic or printer cannot take over, in words. */
    final List<String> left;

    /** @param before the profile the recipe was made from, or null where nobody knows it
     *  @param heat what was entered for the plates of a material earlier, or null */
    RecipeChange(ProfileCatalog.Profile before, Slicer.Config now, ProfileCatalog.Profile after, PlateHeat heat) {
        profile = after;
        after.applyTo(config);
        LinkedHashSet<String> gone = new LinkedHashSet<>();
        left = new ArrayList<>();
        if (before == null) return;
        Slicer.Config was = new Slicer.Config();
        before.applyTo(was);
        float least = LayerHeights.least(config), most = LayerHeights.most(config);
        if (other(now.layerHeight, was.layerHeight)) config.layerHeight = Math.max(least, Math.min(most, now.layerHeight));
        if (other(now.firstLayerHeight, was.firstLayerHeight)) config.firstLayerHeight = Math.max(least, Math.min(most, now.firstLayerHeight));
        if (other(now.infill, was.infill)) config.infill = now.infill;
        if (now.perimeters != was.perimeters) config.perimeters = now.perimeters;
        if (now.topLayers != was.topLayers) config.topLayers = now.topLayers;
        if (now.bottomLayers != was.bottomLayers) config.bottomLayers = now.bottomLayers;
        if (now.supports != was.supports) config.supports = now.supports;
        if (other(now.supportAngle(), was.supportAngle())) config.supportThresholdDegrees = now.supportThresholdDegrees;
        if (other(now.nozzleTemperature, was.nozzleTemperature) || other(now.firstLayerNozzleTemperature, was.firstLayerNozzleTemperature)) gone.add("nozzle temperature");
        boolean sameBed = !other(now.bedTemperature, was.bedTemperature) && !other(now.firstLayerBedTemperature, was.firstLayerBedTemperature);
        // What was entered for a plate the old recipe knew nothing about is kept for that material.
        String on = now.nativeSettings.get("curr_bed_type");
        boolean kept = heat != null && on != null && !BuildPlate.key(on, false).startsWith("hot") && Float.isNaN(BuildPlate.own(was.nativeSettings, on, false));
        if (!sameBed && !kept) gone.add("plate temperature");
        if (other(now.travelSpeed, was.travelSpeed) || other(now.outerWallSpeed, was.outerWallSpeed) || other(now.innerWallSpeed, was.innerWallSpeed)
                || other(now.infillSpeed, was.infillSpeed) || other(now.initialLayerSpeed, was.initialLayerSpeed)) gone.add("speeds");
        if (other(now.extrusionMultiplier, was.extrusionMultiplier) || other(now.maxVolumetricSpeed, was.maxVolumetricSpeed)) gone.add("flow");
        if (other(now.fanMinPercent, was.fanMinPercent) || other(now.fanMaxPercent, was.fanMaxPercent)) gone.add("fan");
        for (Map.Entry<String, String> setting : now.nativeSettings.entrySet()) {
            String key = setting.getKey();
            if (setting.getValue().equals(was.nativeSettings.get(key)) || key.contains("_plate_temp")) continue;
            if (key.equals("curr_bed_type")) continue;
            if (BUILD.contains(key)) config.nativeSettings.put(key, setting.getValue());
            else gone.add(key.contains("speed") || key.contains("acceleration") ? "speeds" : "other settings");
        }
        if (heat != null) heat.addTo(after.id, config.nativeSettings);
        String plate = config.nativeSettings.get("curr_bed_type");
        if (on != null && !on.equals(plate)) {
            BuildPlate.change(config.nativeSettings, plate == null ? BuildPlate.DEFAULT : plate, config.bedTemperature, config.firstLayerBedTemperature, on);
            config.nativeSettings.put("curr_bed_type", plate = on);
        }
        if (plate != null) {
            config.bedTemperature = BuildPlate.temperature(config.nativeSettings, plate, false, config.bedTemperature);
            config.firstLayerBedTemperature = BuildPlate.temperature(config.nativeSettings, plate, true, config.firstLayerBedTemperature);
        }
        left.addAll(gone);
    }

    /** Settings that shape the part, whatever it is printed in. */
    private static final java.util.Set<String> BUILD = new java.util.HashSet<>(java.util.Arrays.asList("top_fill_pattern", "bottom_fill_pattern", "seam_position", "ironing",
            "ironing_flowrate", "support_material_style", "support_material_interface_layers", "support_material_bottom_interface_layers", "support_material_xy_spacing",
            "support_material_contact_distance", "support_material_bottom_contact_distance", "support_material_spacing", "support_tree_angle", "support_tree_branch_distance",
            "support_tree_branch_distance_organic", "support_tree_branch_diameter", "support_tree_branch_diameter_organic", "support_tree_branch_diameter_angle",
            "support_tree_branch_diameter_double_wall"));

    private static boolean other(float one, float two) { return Math.abs(one - two) > 0.0005f; }

    /** What goes, in one line, or null. */
    String lost() {
        return left.isEmpty() ? null : "The recipe for " + MaterialWords.name(profile.filamentName) + " brings its own " + MeshModel.leftOutText(left)
                + ", in place of what you set. Layers, infill, walls, supports and plate stay.";
    }

    /** True when the plate that stays chosen has no temperature in the new recipe. */
    boolean asksForThePlate() { return BuildPlate.borrowed(config.nativeSettings); }

    /** The same material among those of another printer: by its name, else of its kind; null where there is none. */
    static ProfileCatalog.Profile material(List<ProfileCatalog.Profile> choices, ProfileCatalog.Profile now) {
        if (now == null) return null;
        String name = MaterialWords.name(now.filamentName);
        ProfileCatalog.Profile kind = null;
        for (ProfileCatalog.Profile choice : choices) {
            if (MaterialWords.name(choice.filamentName).equals(name)) return choice;
            if (kind == null && choice.material.equalsIgnoreCase(now.material)) kind = choice;
        }
        return kind;
    }
}
