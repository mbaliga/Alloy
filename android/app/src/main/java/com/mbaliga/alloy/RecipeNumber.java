package com.mbaliga.alloy;

import java.util.Map;

/** The numbers of the recipe screen that a profile keeps as text. Untouched ones stay exactly as the profile has them. */
enum RecipeNumber {
    IRONING_FLOW("ironing_flowrate", 10f, 0f, 100f, false),
    BRIDGE_SPEED("bridge_speed", 30f, 1f, 1_000f, false),
    DEFAULT_ACCELERATION("default_acceleration", 5_000f, 1f, 100_000f, false),
    SUPPORT_TOP_LAYERS("support_material_interface_layers", 2f, 0f, 20f, true),
    SUPPORT_BOTTOM_LAYERS("support_material_bottom_interface_layers", 2f, 0f, 20f, true),
    SUPPORT_XY_DISTANCE("support_material_xy_spacing", 0.35f, 0.01f, 5f, false),
    SUPPORT_TOP_GAP("support_material_contact_distance", 0.2f, 0f, 2f, false),
    SUPPORT_BOTTOM_GAP("support_material_bottom_contact_distance", 0.2f, 0f, 2f, false),
    SUPPORT_SPACING("support_material_spacing", 2.5f, 0.5f, 10f, false),
    SUPPORT_SPEED("support_material_speed", 150f, 1f, 1_000f, false),
    SUPPORT_INTERFACE_SPEED("support_material_interface_speed", 80f, 1f, 1_000f, false),
    TREE_ANGLE("support_tree_angle", 45f, 0f, 89f, false),
    TREE_DISTANCE("support_tree_branch_distance", 5f, 0.1f, 100f, false),
    TREE_DISTANCE_ORGANIC("support_tree_branch_distance_organic", 1f, 0.1f, 100f, false),
    TREE_DIAMETER("support_tree_branch_diameter", 5f, 0.5f, 10f, false),
    TREE_DIAMETER_ORGANIC("support_tree_branch_diameter_organic", 2f, 0.5f, 10f, false),
    TREE_THICKENING("support_tree_branch_diameter_angle", 5f, 0f, 89f, false),
    TREE_WALLS("support_tree_branch_diameter_double_wall", 0f, -1f, 4f, true);

    final String key;
    final float usual, min, max;
    final boolean whole;

    RecipeNumber(String key, float usual, float min, float max, boolean whole) {
        this.key = key;
        this.usual = usual;
        this.min = min;
        this.max = max;
        this.whole = whole;
    }

    static RecipeNumber treeDistance(String style) {
        return "organic".equalsIgnoreCase(style) ? TREE_DISTANCE_ORGANIC : TREE_DISTANCE;
    }

    static RecipeNumber treeDiameter(String style) {
        return "organic".equalsIgnoreCase(style) ? TREE_DIAMETER_ORGANIC : TREE_DIAMETER;
    }

    /** What the box shows. */
    String shown(Map<String, String> settings) {
        return FieldValues.text(FieldValues.first(settings.get(key), usual), 5);
    }

    /** Puts what the box says into the edited settings, when it no longer says what it was opened with. */
    void read(String typed, Map<String, String> opened, Map<String, String> edited) throws FieldValues.Mistake {
        if (typed.trim().equals(shown(opened))) return;
        float value = whole ? FieldValues.whole(typed, (int) min, (int) max) : FieldValues.number(typed, min, max);
        edited.put(key, FieldValues.replaced(opened.get(key), value));
    }
}
