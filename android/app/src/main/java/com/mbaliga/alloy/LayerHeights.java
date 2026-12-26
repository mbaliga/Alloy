package com.mbaliga.alloy;

/** How thin and how thick a layer may be in the recipe screen. That follows from the nozzle: 0.4 mm is much for a 0.2 mm nozzle and little for a 0.8 mm one. */
final class LayerHeights {
    /** A line is still laid evenly down to a fifth of the nozzle, and holds on the one below up to a whole one. */
    private static final float THINNEST = 0.2f, THICKEST = 1f;

    private LayerHeights() { }

    /** Where the printer profile allows more, that counts. It says 0 where it says nothing. */
    static float least(Slicer.Config config) {
        float own = FieldValues.first(config.nativeSettings.get("min_layer_height"), 0f), usual = config.nozzle * THINNEST;
        return rounded(own > 0f ? Math.min(own, usual) : usual);
    }

    static float most(Slicer.Config config) {
        float own = FieldValues.first(config.nativeSettings.get("max_layer_height"), 0f), usual = config.nozzle * THICKEST;
        return rounded(Math.max(own, usual));
    }

    private static float rounded(float height) { return Math.max(0.01f, Math.min(2f, Math.round(height * 1000f) / 1000f)); }
}
