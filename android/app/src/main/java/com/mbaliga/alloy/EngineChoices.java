package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * The names the native engine has for the choices in a recipe. A name it does not have would become
 * its default without a word, so the importer says so, and the adapter passes every other name on.
 */
final class EngineChoices {
    private static final String[] SURFACES = {"monotonic", "monotonicline", "rectilinear", "alignedrectilinear", "concentric", "hilbertcurve",
            "archimedeanchords", "octagramspiral"};

    private static final class Choice {
        final String what, instead;
        final Set<String> names;

        Choice(String what, String instead, String... names) {
            this.what = what;
            this.instead = instead;
            this.names = new LinkedHashSet<>(Arrays.asList(names));
        }
    }

    /** By the name of the setting in a recipe. */
    private static final Map<String, Choice> CHOICES = new LinkedHashMap<>();
    static {
        CHOICES.put("fill_pattern", new Choice("infill pattern", "grid", "rectilinear", "alignedrectilinear", "zigzag", "crosszag", "lockedzag", "line", "grid",
                "triangles", "tri-hexagon", "cubic", "adaptivecubic", "quartercubic", "supportcubic", "lightning", "honeycomb", "3dhoneycomb", "lateral-honeycomb",
                "lateral-lattice", "crosshatch", "tpmsd", "tpmsfk", "gyroid", "concentric", "hilbertcurve", "archimedeanchords", "octagramspiral"));
        CHOICES.put("top_fill_pattern", new Choice("top surface pattern", "monotonicline", SURFACES));
        CHOICES.put("bottom_fill_pattern", new Choice("bottom surface pattern", "monotonic", SURFACES));
        CHOICES.put("internal_solid_infill_pattern", new Choice("pattern for solid layers inside", "monotonic", SURFACES));
        CHOICES.put("seam_position", new Choice("seam position", "aligned", "nearest", "aligned", "aligned_back", "back", "random"));
        CHOICES.put("ironing", new Choice("kind of ironing", "no ironing", "no ironing", "top", "topmost", "solid"));
        CHOICES.put("perimeter_generator", new Choice("wall generator", "classic", "classic", "arachne"));
        CHOICES.put("brim_type", new Choice("kind of brim", "no_brim", "auto_brim", "brim_ears", "painted", "outer_only", "inner_only", "outer_and_inner", "no_brim"));
        CHOICES.put("support_material_style", new Choice("support style", "default", "default", "grid", "snug", "organic", "tree_slim", "tree_strong", "tree_hybrid"));
        CHOICES.put("support_material_pattern", new Choice("support pattern", "default", "default", "rectilinear", "rectilinear-grid", "honeycomb", "lightning", "hollow"));
        CHOICES.put("support_material_interface_pattern", new Choice("pattern where supports touch the model", "auto", "auto", "rectilinear", "concentric",
                "rectilinear_interlaced", "grid"));
    }

    private EngineChoices() { }

    static Set<String> settings() { return CHOICES.keySet(); }

    static Set<String> names(String setting) { return CHOICES.get(setting).names; }

    /** The engine's name for a value of a recipe or of a file, or null when it has none. */
    static String known(String setting, String value) {
        String name = value == null ? "" : value.trim().toLowerCase(Locale.US);
        if (setting.endsWith("fill_pattern") || "internal_solid_infill_pattern".equals(setting)) {
            // Older files; the engine reads these names the same way.
            if ("zig-zag".equals(name)) name = "rectilinear";
            if ("monotoniclines".equals(name)) name = "monotonicline";
        } else switch (setting) {
            case "seam_position":
                if ("rear".equals(name)) name = "back";
                break;
            case "ironing":
                // Recipes say 0 or 1 where the engine tells apart which surfaces are ironed.
                if ("1".equals(name) || "true".equals(name) || "yes".equals(name)) name = "top";
                if ("0".equals(name) || "false".equals(name) || "no".equals(name)) name = "no ironing";
                break;
            case "support_material_style":
                if ("tree".equals(name)) name = "tree_slim";
                if ("tree_organic".equals(name)) name = "organic";
                if ("rectilinear".equals(name) || "rectilinear-grid".equals(name)) name = "grid";
                break;
            case "support_material_pattern":
                if ("none".equals(name)) name = "hollow";
                break;
            default:
                break;
        }
        return CHOICES.get(setting).names.contains(name) ? name : null;
    }

    /** What the engine is told. */
    static String used(String setting, String value) {
        String known = known(setting, value);
        return known == null ? CHOICES.get(setting).instead : known;
    }

    /** The same for a whole recipe. One that was saved before its names were checked may still hold such a value. */
    static List<String> unknown(Slicer.Config config) {
        ArrayList<String> said = new ArrayList<>();
        for (String setting : CHOICES.keySet()) {
            String unknown = unknown(setting, config.nativeSettings.get(setting));
            if (unknown != null) said.add(unknown);
        }
        return said;
    }

    /** What to say about a value from a file that the engine has no name for, or null when there is nothing to say. */
    static String unknown(String setting, String value) {
        if (!CHOICES.containsKey(setting) || value == null || value.trim().isEmpty() || known(setting, value) != null) return null;
        String name = value.trim(), instead = CHOICES.get(setting).instead;
        return "Alloy does not know the " + CHOICES.get(setting).what + " “" + (name.length() > 40 ? name.substring(0, 40) + "…" : name) + "”, so it uses "
                + ("no_brim".equals(instead) ? "no brim" : "default".equals(instead) ? "the usual one" : "“" + instead + "”") + " instead. Check it before you print.";
    }
}
