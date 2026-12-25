package com.mbaliga.alloy;

import java.util.ArrayList;

/**
 * Finds what would be printed in mid-air: a wall that has neither the layer below it nor support under it. It looks at the lines the
 * nozzle draws and not at the model, so it holds for every shape: a loose part, a finger that hangs down, the edge of a tilted plate.
 */
final class AirStarts {
    /** A support line ends this many layers under what it holds, at most. */
    private static final int SUPPORT_LAYERS = 3;
    private final double reach, half;
    private final ArrayList<ArrayList<Slicer.Segment>> supports = new ArrayList<>();
    private LayerOutline below, wallsBelow;
    /** False after a layer whose outline has gaps, because nobody can tell what it holds. */
    private boolean known;
    /** Longer than this, a stretch of wall beside what holds it sags. */
    private static final double TAIL_MM = 2;
    /** Stretches of this layer's walls that stand on something at one end and hang free from there on. */
    ArrayList<Slicer.Segment> tails = new ArrayList<>();
    private final boolean findTails;
    int count;
    float lowest;

    AirStarts(double nozzle, boolean findTails) {
        this.findTails = findTails;
        reach = nozzle * 1.5;
        half = nozzle * 0.5;
    }

    /** Takes the layers from the bottom up and gives the outer walls of this one that hang free, each as one closed line. */
    ArrayList<ArrayList<Slicer.Segment>> next(float bottom, LayerOutline outline, ArrayList<Slicer.Segment> outerWall, ArrayList<Slicer.Segment> support) {
        ArrayList<ArrayList<Slicer.Segment>> free = new ArrayList<>();
        tails = new ArrayList<>();
        ArrayList<ArrayList<Slicer.Segment>> loops = outline.closed ? loops(outerWall) : new ArrayList<>();
        // A sharp tip starts with a speck shorter than the nozzle is wide. It is no start in the air, and it only holds what is above it if it is held.
        ArrayList<ArrayList<Slicer.Segment>> specks = new ArrayList<>(loops);
        specks.removeIf(loop -> length(loop) >= half * 2);
        loops.removeIf(loop -> length(loop) < half * 2);
        ArrayList<Slicer.Segment> walls = new ArrayList<>();
        for (ArrayList<Slicer.Segment> loop : loops) walls.addAll(loop);
        if (known && outline.closed) {
            LayerOutline held = findTails ? supportBelow() : null;
            if (findTails) for (Slicer.Segment line : walls) hanging(line, held);
            for (ArrayList<Slicer.Segment> loop : loops) {
                if (standsOnTheLayerBelow(loop)) continue;
                if (held == null) held = supportBelow();
                if (near(loop, held) || holds(loop, held.segments()) || holds(loop, wallsBelow.segments()) || isHole(loop, loops)) continue;
                free.add(loop);
                if (count++ == 0) lowest = bottom;
            }
        }
        if (known && !specks.isEmpty()) {
            LayerOutline held = supportBelow();
            for (ArrayList<Slicer.Segment> speck : specks) {
                double x = speck.get(0).a.x, y = speck.get(0).a.y;
                if (onSolid(x, y) || touches(wallsBelow, x, y) || touches(held, x, y)) walls.addAll(speck);
            }
        }
        known = outline.closed || outline.isEmpty();
        below = outline;
        wallsBelow = LayerOutline.lines(walls);
        supports.add(support);
        if (supports.size() > SUPPORT_LAYERS) supports.remove(0);
        return free;
    }

    private boolean standsOnTheLayerBelow(ArrayList<Slicer.Segment> loop) {
        if (near(loop, wallsBelow)) return true;
        return onSolid(loop.get(0).a.x, loop.get(0).a.y);
    }

    /** Inside the solid below, and far enough in that there is a line to stand on. */
    private boolean onSolid(double x, double y) {
        return below.closed && below.inside(x, y) && !below.clear(x - 0.01, y, x + 0.01, y, half).isEmpty();
    }

    private LayerOutline supportBelow() {
        ArrayList<Slicer.Segment> lines = new ArrayList<>();
        for (ArrayList<Slicer.Segment> layer : supports) lines.addAll(layer);
        return LayerOutline.lines(lines);
    }

    private void hanging(Slicer.Segment line, LayerOutline held) {
        for (double[] far : wallsBelow.clear(line.a.x, line.a.y, line.b.x, line.b.y, TAIL_MM)) for (double[] free : held.clear(far[0], far[1], far[2], far[3], TAIL_MM)) {
            double x = (free[0] + free[2]) / 2, y = (free[1] + free[3]) / 2;
            boolean fine = onSolid(x, y);
            // The two sides of a thin edge lie so close together that one line holds both.
            for (Slicer.Segment tail : tails) fine |= Math.hypot(tail.a.x - x, tail.a.y - y) < half || Math.hypot(tail.b.x - x, tail.b.y - y) < half
                    || Math.hypot((tail.a.x + tail.b.x) / 2 - x, (tail.a.y + tail.b.y) / 2 - y) < half * 3;
            if (!fine) tails.add(new Slicer.Segment(new Slicer.Point((float) free[0], (float) free[1]), new Slicer.Point((float) free[2], (float) free[3])));
        }
    }

    private boolean near(ArrayList<Slicer.Segment> loop, LayerOutline lines) {
        if (lines.isEmpty()) return false;
        for (Slicer.Segment line : loop) {
            double length = Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y), left = 0;
            for (double[] piece : lines.clear(line.a.x, line.a.y, line.b.x, line.b.y, reach)) left += Math.hypot(piece[2] - piece[0], piece[3] - piece[1]);
            if (length > 0.05 && left < length - 0.02) return true;
        }
        return false;
    }

    private boolean touches(LayerOutline lines, double x, double y) { return !lines.isEmpty() && lines.clear(x - 0.01, y, x + 0.01, y, reach).isEmpty(); }

    private static double length(ArrayList<Slicer.Segment> lines) {
        double length = 0;
        for (Slicer.Segment line : lines) length += Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y);
        return length;
    }

    private static boolean holds(ArrayList<Slicer.Segment> loop, ArrayList<Slicer.Segment> lines) {
        for (Slicer.Segment line : lines) if (around(loop, (line.a.x + line.b.x) / 2d, (line.a.y + line.b.y) / 2d)) return true;
        return false;
    }

    /** The inner side of a ring stands wherever the ring does. */
    private static boolean isHole(ArrayList<Slicer.Segment> loop, ArrayList<ArrayList<Slicer.Segment>> loops) {
        boolean hole = false;
        for (ArrayList<Slicer.Segment> other : loops) if (other != loop) hole ^= around(other, loop.get(0).a.x, loop.get(0).a.y);
        return hole;
    }

    private static boolean around(ArrayList<Slicer.Segment> loop, double x, double y) {
        boolean inside = false;
        for (Slicer.Segment line : loop)
            if (line.a.y > y != line.b.y > y && line.a.x + (y - line.a.y) * (line.b.x - line.a.x) / (line.b.y - line.a.y) > x) inside = !inside;
        return inside;
    }

    /** Lines that follow each other, as {@link LayerOutline#wall} gives them. */
    private static ArrayList<ArrayList<Slicer.Segment>> loops(ArrayList<Slicer.Segment> lines) {
        ArrayList<ArrayList<Slicer.Segment>> loops = new ArrayList<>();
        Slicer.Point end = null;
        for (Slicer.Segment line : lines) {
            if (end == null || Math.hypot(line.a.x - end.x, line.a.y - end.y) > 0.1) loops.add(new ArrayList<>());
            loops.get(loops.size() - 1).add(line);
            end = line.b;
        }
        return loops;
    }
}
