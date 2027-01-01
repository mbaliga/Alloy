package com.mbaliga.alloy;

import java.util.Locale;
import java.util.Map;

/** Which of a recipe's bed temperatures belongs to the plate it is for. */
final class BuildPlate {
    static final String DEFAULT = "Hot Plate";

    /** The engine's name for the plate whose temperatures stand under a key. */
    static String engineName(String key) {
        if (key.startsWith("supertack")) return "Supertack Plate";
        if (key.startsWith("cool")) return "Cool Plate";
        if (key.startsWith("textured_cool")) return "Textured Cool Plate";
        if (key.startsWith("eng")) return "Engineering Plate";
        return key.startsWith("textured") ? "Textured PEI Plate" : "High Temp Plate";
    }

    private BuildPlate() { }

    /** The setting that holds the temperature of a named plate, or null for a name nobody knows. */
    static String knownKey(String plate, boolean firstLayer) {
        String name = plate == null ? "" : plate.trim().toLowerCase(Locale.US);
        String suffix = firstLayer ? "_initial_layer" : "";
        // "Cool Plate SuperTack" is the SuperTack one, so that name is looked for first.
        if (name.contains("supertack") || name.contains("super tack")) return "supertack_plate_temp" + suffix;
        if (name.contains("cool")) return (name.contains("textured") ? "textured_cool_plate_temp" : "cool_plate_temp") + suffix;
        if (name.startsWith("eng")) return "eng_plate_temp" + suffix;
        if (name.contains("textured")) return "textured_plate_temp" + suffix;
        if (name.contains("hot") || name.contains("high temp")) return "hot_plate_temp" + suffix;
        return null;
    }

    /** As above; a recipe that names no plate is for the hot plate. */
    static String key(String plate, boolean firstLayer) {
        String known = knownKey(plate, firstLayer);
        return known == null ? knownKey(DEFAULT, firstLayer) : known;
    }

    /** The plate's own temperature where the recipe has one, else the general one. */
    static float temperature(Map<String, String> settings, String plate, boolean firstLayer, float general) {
        float value = FieldValues.first(settings.get(key(plate, firstLayer)), general);
        return value >= 0f && value <= 150f ? value : general;
    }

    /** The temperature the recipe itself has for this plate; NaN where it has none, because then nobody but the user knows it. */
    static float own(Map<String, String> settings, String plate, boolean firstLayer) {
        float value = FieldValues.first(settings.get(key(plate, firstLayer)), Float.NaN);
        return value >= 0f && value <= 150f ? value : Float.NaN;
    }

    /** True when the recipe names a plate, has no temperature for it, and so heats the bed as for the hot plate. */
    static boolean borrowed(Map<String, String> settings) {
        String key = knownKey(settings.get("curr_bed_type"), false);
        return key != null && !key.startsWith("hot") && Float.isNaN(own(settings, settings.get("curr_bed_type"), false));
    }

    /** True when the recipe is for the plate it starts on and knows no other, as the profiles that come with the app do. */
    static boolean onlyForTheDefault(Map<String, String> settings) {
        if (!key(settings.get("curr_bed_type"), false).startsWith("hot")) return false;
        for (Map.Entry<String, String> setting : settings.entrySet())
            if (setting.getKey().contains("_plate_temp") && !setting.getKey().startsWith("hot")) return false;
        return true;
    }

    /** What the recipe screen shows when another plate is chosen: the plate's own temperature, or an empty box that has to be filled in. */
    static String shown(Map<String, String> settings, String plate, boolean firstLayer, String openedWith, float general) {
        float own = own(settings, plate, firstLayer);
        if (Float.isNaN(own) && key(plate, firstLayer).equals(key(openedWith, firstLayer))) own = general;
        return Float.isNaN(own) ? "" : FieldValues.text(own, 3);
    }

    static String ask(String plate) {
        return "This recipe has no bed temperature for the " + engineName(key(plate, false)) + ". Enter the one on the filament's label or its maker's page.";
    }

    /** Moves a recipe to another plate. What it had for the plate before stays with that one, so that choosing it again brings it back. */
    static void change(Map<String, String> settings, String from, float general, float firstGeneral, String to) {
        if (key(from, false).equals(key(to, false))) return;
        // A temperature that was only borrowed does not become the plate's own because another plate is chosen.
        boolean borrowed = borrowed(settings);
        settings.put("curr_bed_type", to);
        if (borrowed) return;
        if (Float.isNaN(own(settings, from, false))) settings.put(key(from, false), FieldValues.text(general, 5));
        if (Float.isNaN(own(settings, from, true))) settings.put(key(from, true), FieldValues.text(firstGeneral, 5));
    }

    /** Keeps a chosen temperature with its plate, where the recipe names plates at all. */
    static void keep(Map<String, String> settings, String plate, boolean firstLayer, float value) {
        String key = key(plate, firstLayer);
        String old = settings.get(key);
        if (old == null && !settings.containsKey("curr_bed_type") || FieldValues.first(old, Float.NaN) == value) return;
        settings.put(key, FieldValues.replaced(old, value));
    }
}
