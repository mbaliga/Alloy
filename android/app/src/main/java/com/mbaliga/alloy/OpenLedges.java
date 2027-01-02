package com.mbaliga.alloy;

import java.util.Locale;

/**
 * Flat places between the lowest and the highest layers. Only those are printed solid, so a step or the floor of a tray shows the open
 * pattern of the infill. A slope has none of these: there the walls of the next layer lie over the edge.
 */
final class OpenLedges {
    private static final double LOOK_MM = 2, NOTABLE_MM2 = 60;
    private final int first, last;
    private final double walls;
    private int layer = -1;
    private LayerOutline below;
    private double largest;
    private float at;
    private int places;
    /** Without infill, the first solid layer of the top has only the walls to lie on. */
    private final boolean hollow;
    private boolean roof;

    OpenLedges(Slicer.Config config, int layers) {
        first = config.infill > 0.99f ? layers : config.bottomLayers;
        last = layers - config.topLayers;
        walls = config.perimeters * config.nozzle;
        hollow = config.infill < 0.001f && config.topLayers > 0;
    }

    /** Takes the layers from the bottom up; {@code bottom} is where this one starts. */
    void next(float bottom, LayerOutline outline) {
        layer++;
        if (layer > 0 && below.closed && outline.closed) {
            // The top of the layer below where nothing lies on it, and the underside of this one where nothing is under it.
            if (layer - 1 >= first && layer - 1 < last) look(below, outline, bottom);
            if (layer >= first && layer < last) look(outline, below, bottom);
            if (hollow && layer == last && layer > first) roof(outline);
        }
        below = outline;
    }

    private void look(LayerOutline here, LayerOutline cover, float height) {
        int open = 0;
        for (double y = here.minY() + LOOK_MM / 2; y < here.maxY(); y += LOOK_MM) for (double x = here.minX() + LOOK_MM / 2; x < here.maxX(); x += LOOK_MM)
            if (!cover.inside(x, y) && here.inside(x, y) && AirStarts.far(cover, x, y, walls) && AirStarts.far(here, x, y, walls)) open++;
        double area = open * LOOK_MM * LOOK_MM;
        if (area < NOTABLE_MM2) return;
        places++;
        if (area > largest) { largest = area; at = height; }
    }

    private void roof(LayerOutline here) {
        double half = walls + AirStarts.BRIDGE_MM / 2;
        for (double y = here.minY() + LOOK_MM / 2; !roof && y < here.maxY(); y += LOOK_MM) for (double x = here.minX() + LOOK_MM / 2; x < here.maxX(); x += LOOK_MM)
            if (here.inside(x, y) && below.inside(x, y) && AirStarts.far(below, x, y, half)) { roof = true; break; }
    }

    /** What a person is told about a top that lies on nothing, or null. */
    String roofNote() { return roof ? "With 0% infill the top is printed over nothing, and where it is wider than 10 mm it sags. Set infill to 10% or more." : null; }

    /** What a person is told, or null when there are none. */
    String note() {
        return places == 0 ? null : String.format(Locale.US, places == 1
                ? "The flat place at %.1f mm is printed with open infill, because only the top and bottom of the model are solid. Set infill to 100%% to close it."
                : "Flat places below the top, the largest at %.1f mm, are printed with open infill, because only the top and bottom of the model are solid. Set infill to 100%% to close them.", at);
    }
}
