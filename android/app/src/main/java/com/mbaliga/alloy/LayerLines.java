package com.mbaliga.alloy;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;

/**
 * The paths of one layer as lines to draw. They are made once when the layer, or where the model stands, changes, and not for every
 * picture while the view turns.
 */
final class LayerLines {
    /** Place and colour of each end of a line. */
    static final int STRIDE = 7;
    private static final float[] WALL = {.38f, .86f, .70f}, SUPPORT = {.95f, .64f, .22f}, INSIDE = {.30f, .62f, .96f};

    private final int most;
    private Slicer.Layer layer;
    private float x, y, z;
    private FloatBuffer lines;

    /** @param most how many lines of a kind are drawn at the most */
    LayerLines(int most) { this.most = most; }

    /** @param move from where the file has the model to where it stands on screen */
    FloatBuffer of(Slicer.Layer wanted, float[] move) {
        if (lines != null && wanted == layer && move[0] == x && move[1] == y && move[2] == z) return lines;
        layer = wanted;
        x = move[0];
        y = move[1];
        z = move[2];
        List<Slicer.Segment> walls = some(wanted.perimeterSegments), supports = some(wanted.supportSegments), all = some(wanted.segments), rest = all;
        if (!walls.isEmpty() || !supports.isEmpty()) {
            HashSet<Slicer.Segment> named = new HashSet<>(walls);
            named.addAll(supports);
            rest = new ArrayList<>();
            for (Slicer.Segment segment : all) if (!named.contains(segment)) rest.add(segment);
        } else {
            walls = all;
            rest = new ArrayList<>();
        }
        int count = Math.min(most, walls.size()) + Math.min(most, supports.size()) + Math.min(most, rest.size());
        lines = ByteBuffer.allocateDirect(count * 2 * STRIDE * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
        // Supports lie a little above the walls, and the inside a little below, so that none hides in another.
        put(walls, wanted.z + .35f, WALL);
        put(supports, wanted.z + .45f, SUPPORT);
        put(rest, wanted.z + .30f, INSIDE);
        lines.flip();
        return lines;
    }

    private static List<Slicer.Segment> some(ArrayList<Slicer.Segment> segments) { return segments == null ? new ArrayList<>() : segments; }

    private void put(List<Slicer.Segment> segments, float height, float[] color) {
        int count = Math.min(most, segments.size());
        for (int index = 0; index < count; index++) {
            Slicer.Segment segment = segments.get(index);
            if (segment == null || segment.a == null || segment.b == null) continue;
            for (Slicer.Point end : new Slicer.Point[]{segment.a, segment.b})
                lines.put(end.x + x).put(end.y + y).put(height + z).put(color[0]).put(color[1]).put(color[2]).put(1f);
        }
    }
}
