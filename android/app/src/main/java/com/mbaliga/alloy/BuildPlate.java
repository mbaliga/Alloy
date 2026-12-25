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
        if (name.contains("cool")) return "cool_plate_temp" + suffix;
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

    /** Keeps a chosen temperature with its plate, where the recipe names plates at all. */
    static void keep(Map<String, String> settings, String plate, boolean firstLayer, float value) {
        String key = key(plate, firstLayer);
        String old = settings.get(key);
        if (old == null && !settings.containsKey("curr_bed_type") || FieldValues.first(old, Float.NaN) == value) return;
        settings.put(key, FieldValues.replaced(old, value));
    }
}
