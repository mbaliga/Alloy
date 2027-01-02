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
        left = new ArrayList<>();
        if (before == null) {
            BuildPlate.use(config, BuildPlate.startsOn(after));
            return;
        }
        String on = now.nativeSettings.get("curr_bed_type");
        Slicer.Config was = start(before, on);
        // Nobody can look up what a profile from a file said, so all of how the part is built counts as chosen with it.
        boolean file = ProfileCatalog.isImported(before);
        float least = LayerHeights.least(config), most = LayerHeights.most(config);
        if (file || other(now.layerHeight, was.layerHeight)) config.layerHeight = Math.max(least, Math.min(most, now.layerHeight));
        if (file || other(now.firstLayerHeight, was.firstLayerHeight)) config.firstLayerHeight = Math.max(least, Math.min(most, now.firstLayerHeight));
        if (file || other(now.infill, was.infill)) config.infill = now.infill;
        if (file || now.perimeters != was.perimeters) config.perimeters = now.perimeters;
        if (file || now.topLayers != was.topLayers) config.topLayers = now.topLayers;
        if (file || now.bottomLayers != was.bottomLayers) config.bottomLayers = now.bottomLayers;
        if (file || now.supports != was.supports) config.supports = now.supports;
        if (file || other(now.supportAngle(), was.supportAngle())) config.supportThresholdDegrees = now.supportThresholdDegrees;
        for (Map.Entry<String, String> setting : now.nativeSettings.entrySet())
            if (BUILD.contains(setting.getKey()) && (file || !setting.getValue().equals(was.nativeSettings.get(setting.getKey())))) config.nativeSettings.put(setting.getKey(), setting.getValue());
        if (heat != null) heat.addTo(after, config.nativeSettings);
        // Nobody chose a plate so far, and another printer comes with another one.
        BuildPlate.use(config, on == null && !after.printerId.equals(before.printerId) ? BuildPlate.startsOn(after) : on);
        // What was entered for a plate the old recipe knew nothing about is kept for that material.
        boolean kept = heat != null && on != null && !BuildPlate.key(on, false).startsWith("hot") && Float.isNaN(BuildPlate.own(before.nativeSettings, on, false));
        left.addAll(gone(was, now, config));
        if (kept) left.remove(PLATE_HEAT);
    }

    private static final String PLATE_HEAT = "plate temperature";

    /** The recipe a profile gives on a plate before anybody changes it. */
    private static Slicer.Config start(ProfileCatalog.Profile profile, String plate) {
        Slicer.Config config = new Slicer.Config();
        profile.applyTo(config);
        BuildPlate.use(config, plate);
        return config;
    }

    /** What somebody had set in a recipe that the next one does not have, in words.
     *  @param before the profile the recipe was made from, or null where nobody knows it */
    static List<String> gone(ProfileCatalog.Profile before, Slicer.Config now, Slicer.Config next) {
        if (before == null) return new ArrayList<>();
        List<String> gone = gone(start(before, now.nativeSettings.get("curr_bed_type")), now, next);
        String on = BuildPlate.key(now.nativeSettings.get("curr_bed_type"), false), first = BuildPlate.startsOn(before);
        if (!on.equals(BuildPlate.key(first == null ? before.nativeSettings.get("curr_bed_type") : first, false))
                && !on.equals(BuildPlate.key(next.nativeSettings.get("curr_bed_type"), false))) gone.add("build plate");
        return gone;
    }

    private static List<String> gone(Slicer.Config was, Slicer.Config now, Slicer.Config next) {
        LinkedHashSet<String> gone = new LinkedHashSet<>();
        if (lost(was.layerHeight, now.layerHeight, next.layerHeight) || lost(was.firstLayerHeight, now.firstLayerHeight, next.firstLayerHeight)) gone.add("layer height");
        if (lost(was.infill, now.infill, next.infill)) gone.add("infill");
        if (lost(was.perimeters, now.perimeters, next.perimeters)) gone.add("walls");
        if (lost(was.topLayers, now.topLayers, next.topLayers) || lost(was.bottomLayers, now.bottomLayers, next.bottomLayers)) gone.add("solid layers");
        if (now.supports != was.supports && now.supports != next.supports || lost(was.supportAngle(), now.supportAngle(), next.supportAngle())) gone.add("supports");
        if (lost(was.nozzleTemperature, now.nozzleTemperature, next.nozzleTemperature)
                || lost(was.firstLayerNozzleTemperature, now.firstLayerNozzleTemperature, next.firstLayerNozzleTemperature)) gone.add("nozzle temperature");
        if (lost(was.bedTemperature, now.bedTemperature, next.bedTemperature) || lost(was.firstLayerBedTemperature, now.firstLayerBedTemperature, next.firstLayerBedTemperature)) gone.add(PLATE_HEAT);
        if (lost(was.travelSpeed, now.travelSpeed, next.travelSpeed) || lost(was.outerWallSpeed, now.outerWallSpeed, next.outerWallSpeed)
                || lost(was.innerWallSpeed, now.innerWallSpeed, next.innerWallSpeed) || lost(was.infillSpeed, now.infillSpeed, next.infillSpeed)
                || lost(was.initialLayerSpeed, now.initialLayerSpeed, next.initialLayerSpeed)) gone.add("speeds");
        if (lost(was.extrusionMultiplier, now.extrusionMultiplier, next.extrusionMultiplier) || lost(was.maxVolumetricSpeed, now.maxVolumetricSpeed, next.maxVolumetricSpeed)) gone.add("flow");
        if (lost(was.fanMinPercent, now.fanMinPercent, next.fanMinPercent) || lost(was.fanMaxPercent, now.fanMaxPercent, next.fanMaxPercent)) gone.add("fan");
        for (Map.Entry<String, String> setting : now.nativeSettings.entrySet()) {
            String key = setting.getKey(), value = setting.getValue();
            if (key.contains("_plate_temp") || key.equals("curr_bed_type") || value.equals(was.nativeSettings.get(key)) || value.equals(next.nativeSettings.get(key))) continue;
            gone.add(about(key));
        }
        return new ArrayList<>(gone);
    }

    /** Which part of a recipe a setting belongs to, in words. */
    private static String about(String key) {
        return key.contains("speed") || key.contains("acceleration") ? "speeds" : key.startsWith("support") ? "supports" : BUILD.contains(key) ? "surfaces" : "other settings";
    }

    /** How another recipe differs from the one in use, a line for each thing that a person can look for.
     *  @param same whether both are for the same printer and material; else temperatures and speeds are another matter and only how the part is built is listed */
    static List<String> between(Slicer.Config other, Slicer.Config now, boolean same) {
        LinkedHashSet<String> lines = new LinkedHashSet<>();
        number(lines, "Layers of %s mm", other.layerHeight, now.layerHeight, 3);
        number(lines, "First layer of %s mm", other.firstLayerHeight, now.firstLayerHeight, 3);
        if (other(other.infill * 100f, now.infill * 100f)) lines.add("Infill " + FieldValues.text(other.infill * 100f, 1) + "% instead of " + FieldValues.text(now.infill * 100f, 1) + "%");
        number(lines, "Walls: %s", other.perimeters, now.perimeters, 0);
        number(lines, "Solid layers on top: %s", other.topLayers, now.topLayers, 0);
        number(lines, "Solid layers at the bottom: %s", other.bottomLayers, now.bottomLayers, 0);
        if (other.supports != now.supports) lines.add(other.supports ? "Supports on instead of off" : "Supports off instead of on");
        else if (other.supports) number(lines, "Supports below %s\u00b0", other.supportAngle(), now.supportAngle(), 0);
        if (!same) return new ArrayList<>(lines);
        number(lines, "Nozzle %s \u00b0C", other.nozzleTemperature, now.nozzleTemperature, 0);
        number(lines, "Nozzle on the first layer %s \u00b0C", other.firstLayerNozzleTemperature, now.firstLayerNozzleTemperature, 0);
        number(lines, "Plate %s \u00b0C", other.bedTemperature, now.bedTemperature, 0);
        number(lines, "Plate on the first layer %s \u00b0C", other.firstLayerBedTemperature, now.firstLayerBedTemperature, 0);
        LinkedHashSet<String> rest = new LinkedHashSet<>();
        if (other(other.travelSpeed, now.travelSpeed) || other(other.outerWallSpeed, now.outerWallSpeed) || other(other.innerWallSpeed, now.innerWallSpeed)
                || other(other.infillSpeed, now.infillSpeed) || other(other.initialLayerSpeed, now.initialLayerSpeed)) rest.add("speeds");
        if (other(other.extrusionMultiplier, now.extrusionMultiplier) || other(other.maxVolumetricSpeed, now.maxVolumetricSpeed)) rest.add("flow");
        if (other(other.fanMinPercent, now.fanMinPercent) || other(other.fanMaxPercent, now.fanMaxPercent)) rest.add("fan");
        java.util.TreeSet<String> keys = new java.util.TreeSet<>(other.nativeSettings.keySet());
        keys.addAll(now.nativeSettings.keySet());
        for (String key : keys) if (!java.util.Objects.equals(other.nativeSettings.get(key), now.nativeSettings.get(key)))
            rest.add(key.equals("curr_bed_type") ? "build plate" : key.contains("_plate_temp") ? PLATE_HEAT : about(key));
        if (lines.isEmpty() && rest.isEmpty()) rest.add("settings");
        if (!rest.isEmpty()) lines.add("Other " + MeshModel.leftOutText(new ArrayList<>(rest)).replace("other settings", "settings"));
        return new ArrayList<>(lines);
    }

    private static void number(LinkedHashSet<String> lines, String words, float other, float now, int decimals) {
        if (other(other, now)) lines.add(String.format(java.util.Locale.US, words, FieldValues.text(other, decimals)) + " instead of " + FieldValues.text(now, decimals));
    }

    private static boolean lost(float was, float now, float next) { return other(now, was) && other(now, next); }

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

    /** The same material among those of another printer: by its name, else the one it builds on, else of its kind; null where there is none. */
    static ProfileCatalog.Profile material(List<ProfileCatalog.Profile> choices, ProfileCatalog.Profile now) {
        if (now == null) return null;
        for (String filament : new String[]{now.filamentName, now.filamentBase}) if (filament != null)
            for (ProfileCatalog.Profile choice : choices) if (MaterialWords.name(choice.filamentName).equals(MaterialWords.name(filament))) return choice;
        for (ProfileCatalog.Profile choice : choices) if (choice.material.equalsIgnoreCase(now.material)) return choice;
        return null;
    }

    /** That a recipe is for another printer than the one in use, in one sentence, or null. */
    static String otherPrinter(ProfileCatalog.Profile before, ProfileCatalog.Profile after) {
        if (before == null || before.bedX == after.bedX && before.bedY == after.bedY && before.buildZ == after.buildZ && before.nozzle == after.nozzle
                && MaterialWords.printer(before.name).equals(MaterialWords.printer(after.name))) return null;
        String was = MaterialWords.printer(before.name), now = MaterialWords.printer(after.name);
        return "It changes the printer" + (was.equals(now) ? "" : " from the " + was) + " to the " + now + ", " + after.buildVolumeLabel() + " with a " + FieldValues.text(after.nozzle, 2) + " mm nozzle.";
    }
}
