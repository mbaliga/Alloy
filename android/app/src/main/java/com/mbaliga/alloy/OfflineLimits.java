package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * What a recipe can ask for that the offline engine does not do. Every setting a recipe may hold has its place here: the engine
 * uses it, it says nothing about the paths, or it belongs to a line that is shown when the recipe asks for it. Keep it in step with
 * {@link Slicer#slice}: a setting leaves its line only when the paths follow it.
 */
final class OfflineLimits {
    /** Settings whose value the engine takes, by way of the recipe's own numbers. */
    static final Set<String> USED = keys("curr_bed_type cool_plate_temp cool_plate_temp_initial_layer eng_plate_temp eng_plate_temp_initial_layer "
            + "hot_plate_temp hot_plate_temp_initial_layer supertack_plate_temp supertack_plate_temp_initial_layer textured_cool_plate_temp "
            + "textured_cool_plate_temp_initial_layer textured_plate_temp textured_plate_temp_initial_layer filament_max_volumetric_speed printer_model bed_exclude_area");

    /** Settings that describe the printer or the material, or matter only to a print with several filaments, which this engine never makes. */
    static final Set<String> NO_PATHS = keys("printer_variant filament_cost filament_density filament_vendor filament_soluble gcode_flavor max_layer_height "
            + "min_layer_height silent_mode single_extruder_multi_material standby_temperature_delta filament_minimal_purge_on_wipe_tower "
            + "wipe_tower_no_sparse_layers retract_length_toolchange retract_restart_extra_toolchange support_interface_not_for_body");

    /** One line of the list, and the settings it stands for. */
    enum Line {
        BRIM("Brim", "a brim", "brim_type brim_width brim_object_gap brim_separation") {
            @Override boolean asked(Map<String, String> settings) {
                String type = value(settings, "brim_type");
                return number(settings, "brim_width") > 0f && !type.isEmpty() && !type.equals("no_brim") || type.equals("brim_ears") || type.equals("painted");
            }
        },
        RAFT("Raft", "a raft", "raft_layers"),
        VASE("Vase mode (one wall that climbs without a seam)", "vase mode", "spiral_vase"),
        ONE_BY_ONE("Printing one part after the other", null, "complete_objects"),
        LAYER_TIME("Minimum layer time (small layers are not slowed down and may stay soft)", null, "slowdown_below_layer_time min_print_speed"),
        INFILL("Infill pattern and direction (straight lines, crosswise in every other layer)", null, "fill_pattern fill_angle infill_overlap infill_anchor infill_anchor_max "
                + "solid_infill_below_area interface_shells") {
            @Override boolean asked(Map<String, String> settings) {
                String pattern = value(settings, "fill_pattern"), angle = value(settings, "fill_angle");
                return !pattern.isEmpty() && !PLAIN_INFILL.contains(pattern) || !angle.isEmpty() && number(settings, "fill_angle") % 90f != 0f
                        || any(settings, "infill_overlap", "infill_anchor", "infill_anchor_max", "solid_infill_below_area", "interface_shells");
            }
        },
        SURFACES("Top and bottom surface pattern", null, "top_fill_pattern bottom_fill_pattern internal_solid_infill_pattern top_one_perimeter_type "
                + "top_solid_min_thickness bottom_solid_min_thickness"),
        SEAM("Seam position", null, "seam_position"),
        BRIDGES("Bridge speed, flow and fan", null, "bridge_speed bridge_flow_ratio bridge_fan_speed dont_support_bridges"),
        ACCELERATION("Acceleration and jerk", null, "default_acceleration external_perimeter_acceleration first_layer_acceleration "
                + "initial_layer_acceleration initial_layer_travel_acceleration infill_acceleration perimeter_acceleration travel_acceleration inner_wall_acceleration "
                + "outer_wall_acceleration sparse_infill_acceleration top_surface_acceleration internal_solid_infill_acceleration top_solid_infill_acceleration "
                + "outer_wall_jerk inner_wall_jerk infill_jerk top_surface_jerk initial_layer_jerk travel_jerk machine_max_acceleration_e "
                + "machine_max_acceleration_extruding machine_max_acceleration_retracting machine_max_acceleration_travel machine_max_acceleration_x "
                + "machine_max_acceleration_y machine_max_acceleration_z machine_max_feedrate_e machine_max_feedrate_x machine_max_feedrate_y machine_max_feedrate_z "
                + "machine_max_jerk_e machine_max_jerk_x machine_max_jerk_y machine_max_jerk_z machine_min_extruding_rate machine_min_travel_rate"),
        FAN("Minimum fan and fan by layer time (the fan runs at the maximum after the first layer)", null, "fan_below_layer_time full_fan_speed_layer"),
        IRONING("Ironing", null, "ironing ironing_flowrate ironing_spacing ironing_speed") {
            @Override boolean asked(Map<String, String> settings) { return asks(value(settings, "ironing")); }
        },
        WIDTHS("Line widths (every line is as wide as the nozzle)", null, "extrusion_width external_perimeter_extrusion_width first_layer_extrusion_width "
                + "infill_extrusion_width perimeter_extrusion_width solid_infill_extrusion_width top_infill_extrusion_width thin_walls perimeter_generator"),
        SPEEDS("Speeds of solid infill, gaps, overhangs and small holes", null, "solid_infill_speed top_solid_infill_speed gap_fill_speed small_perimeter_speed "
                + "initial_layer_infill_speed overhang_speed_0 overhang_speed_1 overhang_speed_2 overhang_speed_3 enable_dynamic_overhang_speeds travel_speed_z"),
        FLOWS("Flow of single kinds of line", null, "print_flow_ratio first_layer_flow_ratio outer_wall_flow_ratio inner_wall_flow_ratio overhang_flow_ratio "
                + "sparse_infill_flow_ratio internal_solid_infill_flow_ratio gap_fill_flow_ratio top_solid_infill_flow_ratio bottom_solid_infill_flow_ratio "
                + "set_other_flow_ratios"),
        RETRACTION("Retraction, wipe and lift (always " + FieldValues.text(Slicer.RETRACT_MM, 2) + " mm, without a lift)", null, "retract_before_travel retract_before_wipe retract_length retract_lift "
                + "retract_lift_above retract_lift_below retract_restart_extra retract_layer_change retract_speed deretract_speed reduce_infill_retraction z_hop_types "
                + "travel_slope wipe wipe_distance"),
        SKIRT("Skirt", null, "skirts skirt_distance skirt_height draft_shield") {
            @Override boolean asked(Map<String, String> settings) { return any(settings, "skirts", "draft_shield"); }
        },
        FIRST_LAYER("Elephant foot compensation", null, "elefant_foot_compensation"),
        MOVES("Arc moves and path resolution", null, "arc_fitting resolution"),
        CHAMBER("Chamber temperature", null, "chamber_temperature"),
        SUPPORT("Support style, spacing, speeds and interface layers", null, "support_material_buildplate_only support_material_bottom_interface_layers "
                + "support_material_interface_layers support_material_interface_pattern support_material_interface_spacing support_material_interface_speed "
                + "support_material_extrusion_width support_material_speed support_material_pattern support_material_spacing support_material_style "
                + "support_interface_spacing support_bottom_interface_spacing support_remove_small_overhang"),
        SUPPORT_GAPS("Support contact gaps", null, "support_material_bottom_contact_distance support_material_contact_distance support_material_xy_spacing "
                + "support_object_first_layer_gap"),
        SUPPORT_TREES("Tree support geometry", null, "support_tree_angle support_tree_branch_diameter support_tree_branch_distance support_tree_branch_distance_organic "
                + "support_tree_branch_diameter_angle support_tree_branch_diameter_organic support_tree_branch_diameter_double_wall");

        final String says;
        /** How the review before slicing calls it, for what a person would miss at once on the plate. */
        final String missed;
        final Set<String> keys;

        Line(String says, String missed, String keys) { this.says = says; this.missed = missed; this.keys = keys(keys); }

        boolean asked(Map<String, String> settings) { return any(settings, keys.toArray(new String[0])); }

        boolean ofSupports() { return this == SUPPORT || this == SUPPORT_GAPS || this == SUPPORT_TREES; }
    }

    private static final Set<String> PLAIN_INFILL = keys("rectilinear line zig-zag alignedrectilinear");
    private static final Set<String> NOTHING = keys("false none no_brim no disabled nil default");

    private OfflineLimits() { }

    private static Set<String> keys(String text) { return new HashSet<>(Arrays.asList(text.split(" "))); }

    private static String value(Map<String, String> settings, String key) {
        String value = settings.get(key);
        return value == null ? "" : value.trim().toLowerCase(Locale.US);
    }

    private static float number(Map<String, String> settings, String key) { return FieldValues.first(value(settings, key), 0f); }

    /** Whether a value asks for something at all: not empty, not a word for nothing and not zero. */
    private static boolean asks(String value) {
        return !value.isEmpty() && !NOTHING.contains(value) && FieldValues.first(value, 1f) != 0f;
    }

    private static boolean any(Map<String, String> settings, String... keys) {
        for (String key : keys) if (asks(value(settings, key))) return true;
        return false;
    }

    /** In the recipe screen's words, what a print of the offline engine is without. */
    static ArrayList<String> unused(Slicer.Config config) {
        ArrayList<String> unused = new ArrayList<>();
        for (Line line : Line.values()) {
            if (line.ofSupports() ? !config.supports : !ALWAYS.contains(line) && !line.asked(config.nativeSettings)) continue;
            unused.add(line.says);
        }
        if (config.topLayers > 0 || config.bottomLayers > 0) unused.add("Solid layers on ledges and under roofs (only the very top and bottom are solid)");
        return unused;
    }

    /** Lines that hold for any recipe, because the recipe screen offers them. */
    private static final Set<Line> ALWAYS = new HashSet<>(Arrays.asList(Line.SURFACES, Line.SEAM, Line.BRIDGES, Line.ACCELERATION, Line.FAN));

    /** Said before slicing, or null: the parts of the recipe whose absence would spoil the print. */
    static String warning(Slicer.Config config) {
        ArrayList<String> words = new ArrayList<>();
        for (Line line : Line.values()) if (line.missed != null && line.asked(config.nativeSettings)) words.add(line.missed);
        if (words.isEmpty()) return null;
        return "This recipe asks for " + MeshModel.leftOutText(words) + ", which this version cannot print. The model is printed without "
                + (words.size() == 1 ? "it." : "them.");
    }
}
