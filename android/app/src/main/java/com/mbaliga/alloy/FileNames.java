package com.mbaliga.alloy;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Locale;

/** Names of model files that have to fit in a list or a project. */
final class FileNames {
    private static final String[] ENDINGS = {".3mf", ".stl", ".obj", ".step", ".stp"};

    private FileNames() { }

    /** A long name loses its middle, never its ending: the ending says what the file is. */
    static String shortened(String name, int limit) {
        if (name.length() <= limit) return name;
        String lower = name.toLowerCase(Locale.US);
        for (String ending : ENDINGS) if (lower.endsWith(ending)) {
            String tail = name.substring(name.length() - ending.length());
            return cut(name, limit - ending.length()) + tail;
        }
        return cut(name, limit);
    }

    /** What a file of a model is called, for a list of several. */
    static String withoutEnding(String name) {
        String lower = name.toLowerCase(Locale.US);
        for (String ending : ENDINGS) if (lower.endsWith(ending) && name.length() > ending.length()) return name.substring(0, name.length() - ending.length());
        return name;
    }

    /** The name of a part or a model on screen: letters of every language stay, and so does what a file was called. */
    static String forPart(String name, String fallback) {
        String value = name == null ? "" : name.replaceAll("[\\p{Cntrl}/\\\\]+", " ").trim();
        return value.isEmpty() ? fallback : value.length() > 120 ? cut(value, 120) : value;
    }

    /** The name a file from Alloy is offered under, without the ending of the model it is made from. Letters of every language stay. */
    static String forSaving(String name) { return forSaving(name, 150); }

    private static String forSaving(String name, int bytes) {
        String value = name == null ? "" : name.replaceAll("[^\\p{L}\\p{M}\\p{N}._-]+", "_").replaceAll("(?i)(\\.(stl|obj|3mf|step|stp|gcode))+$", "")
                .replaceAll("^[._-]+|[_-]+$", "");
        // A file system counts bytes, and room is left for the ending.
        while (value.getBytes(StandardCharsets.UTF_8).length > bytes) value = cut(value, value.length() - 1);
        return value.isEmpty() ? "Alloy" : value;
    }

    /** The model of a plate that is called "Plate 2  ·  lid.stl", short enough to stand in the name of its file with more beside it; empty for a plate without one. */
    static String ofPlate(String plate) {
        String model = plate == null ? "" : plate.trim().replaceFirst("^Plate [0-9]+(\\s+·\\s+)?", "");
        return model.isEmpty() ? "" : forSaving(model, 80);
    }

    /** A project is called after its first model, and says how many plates it has when there are more: "Plate 1" would be the name of them all. */
    static String forProject(ArrayList<PlateStore.Plate> plates) {
        PlateStore.Plate first = null;
        int filled = 0;
        if (plates != null) for (PlateStore.Plate plate : plates) {
            if (plate == null || plate.names.isEmpty()) continue;
            if (first == null || plate.index < first.index) first = plate;
            filled++;
        }
        if (first == null) return "Alloy-project";
        return forSaving(first.names.get(0)) + (filled > 1 ? "-" + filled + "-plates" : "");
    }

    /** Never half of a letter that takes two places. */
    private static String cut(String name, int length) {
        return name.substring(0, Character.isHighSurrogate(name.charAt(length - 1)) ? length - 1 : length);
    }
}
