package com.mbaliga.alloy;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Where the parts of a model stand once the plate and each part have been scaled, turned and moved. Parts that touch belong together.
 * What is moved, or loses the part it stood on, comes down to the bed; an assembly nobody touched stays the way its file has it.
 */
final class PartPlacement {
    /** Parts closer than this are one piece as far as standing goes: a printed layer closes the gap. */
    private static final float TOUCH_MM = 0.3f;
    private static final float ON_BED_MM = 0.1f;
    /** Beyond this many pairs of triangles, two parts whose boxes meet count as touching. */
    private static final long MAX_PAIRS = 40_000_000L;

    private PartPlacement() { }

    static boolean isIdentity(MeshModel.PartTransform transform) {
        return transform == null || transform.scale == 1f && transform.rotationDegrees == 0f && transform.tiltXDegrees == 0f
                && transform.tiltYDegrees == 0f && transform.offsetX == 0f && transform.offsetY == 0f;
    }

    /** Both engines put the middle of the model on the middle of the plate, so a part can only be moved against another one. */
    static boolean canMove(MeshModel model) { return model.parts.length > 1; }

    /** The model as it is shown, checked and sliced. */
    static MeshModel place(MeshModel source, String name, float scale, float rotation, float tiltX, float tiltY,
                           List<MeshModel.PartTransform> transforms) throws IOException {
        MeshModel base = source.transformed(name, scale, rotation, tiltX, tiltY), placed = base;
        boolean[] changed = new boolean[base.parts.length];
        boolean any = false;
        int[] bodies = null;
        for (int part = 0; part < Math.min(transforms.size(), changed.length); part++) {
            MeshModel.PartTransform t = transforms.get(part);
            if (isIdentity(t)) continue;
            any = changed[part] = true;
            if (bodies == null) bodies = PartBodies.of(base);
            placed = placed.transformedPart(name, part, centre(base, bodies, part), t.scale, t.rotationDegrees, t.tiltXDegrees, t.tiltYDegrees, t.offsetX, t.offsetY);
        }
        if (!any) return base;
        MeshModel.PartBounds[] before = bounds(base), after = bounds(placed);
        int[] stoodWith = groups(base, before), standsWith = groups(placed, after);
        float[] drop = new float[changed.length];
        for (int group = 0; group < drop.length; group++) {
            if (standsWith[group] != group) continue;
            boolean settle = false;
            for (int part = 0; part < drop.length; part++)
                if (standsWith[part] == group) settle |= changed[part] || lowest(stoodWith, before, stoodWith[part]) <= base.minZ + ON_BED_MM;
            if (settle) drop[group] = lowest(standsWith, after, group);
        }
        float[] corners = placed.vertices.clone();
        boolean[] done = new boolean[corners.length / 3];
        for (int part = 0; part < drop.length; part++) {
            float down = drop[standsWith[part]];
            MeshModel.Part range = placed.parts[part];
            for (int corner = range.triangleStart * 3; corner < (range.triangleStart + range.triangleCount) * 3; corner++) {
                int vertex = placed.triangles[corner];
                if (!done[vertex]) corners[vertex * 3 + 2] -= down;
                done[vertex] = true;
            }
        }
        return placed.moved(name, corners).leveledOnBed(name);
    }

    /** Parts that start above the bed with nothing under them, and how high: they would be printed in mid-air. */
    static float[] heightsInTheAir(MeshModel mesh) {
        MeshModel.PartBounds[] bounds = bounds(mesh);
        int[] groups = groups(mesh, bounds);
        float[] heights = new float[bounds.length];
        for (int part = 0; part < heights.length; part++) {
            float height = lowest(groups, bounds, groups[part]) - mesh.minZ;
            if (height > ON_BED_MM) heights[part] = height;
        }
        return heights;
    }

    /**
     * The part settings that keep the layout the same when the whole plate is scaled or turned: a row stays a row. Each plate is
     * { scale, turn, tilt X, tilt Y }.
     */
    static ArrayList<MeshModel.PartTransform> carried(MeshModel source, List<MeshModel.PartTransform> transforms, float[] from, float[] to) {
        double[][] was = turn(from[1], from[2], from[3]), is = turn(to[1], to[2], to[3]), change = times(is, flipped(was));
        double size = (double) to[0] / from[0];
        boolean upright = from[2] == to[2] && from[3] == to[3];
        ArrayList<MeshModel.PartTransform> next = new ArrayList<>();
        int[] bodies = null;
        for (int part = 0; part < transforms.size(); part++) {
            MeshModel.PartTransform t = transforms.get(part);
            if (isIdentity(t)) { next.add(MeshModel.PartTransform.identity()); continue; }
            float[] angles = {t.rotationDegrees, t.tiltXDegrees, t.tiltYDegrees};
            boolean turned = angles[0] != 0f || angles[1] != 0f || angles[2] != 0f;
            // Two turns around the same upright axis do not disturb each other.
            if (turned && (!upright || from[1] != to[1] && (angles[1] != 0f || angles[2] != 0f)))
                angles = angles(times(change, times(turn(angles[0], angles[1], angles[2]), flipped(change))));
            double[] shift = {0d, 0d};
            if ((turned || t.scale != 1f) && part < source.parts.length) {
                // What a part turns around is the middle of its box, and that is another point of it once the plate has turned.
                if (bodies == null) bodies = PartBodies.of(source);
                double[] old = middle(source, bodies, part, was, from[0]), now = middle(source, bodies, part, is, to[0]), apart = new double[3];
                for (int axis = 0; axis < 3; axis++) apart[axis] = size * (change[axis][0] * old[0] + change[axis][1] * old[1] + change[axis][2] * old[2]) - now[axis];
                double[][] own = turn(angles[0], angles[1], angles[2]);
                for (int axis = 0; axis < 2; axis++) shift[axis] = apart[axis] - t.scale * (own[axis][0] * apart[0] + own[axis][1] * apart[1] + own[axis][2] * apart[2]);
            }
            next.add(new MeshModel.PartTransform(t.scale, angles[0], angles[1], angles[2],
                    (float) (size * (change[0][0] * t.offsetX + change[0][1] * t.offsetY) + shift[0]),
                    (float) (size * (change[1][0] * t.offsetX + change[1][1] * t.offsetY) + shift[1])));
        }
        return next;
    }

    /** The middle of the box around a part, or around the solid it is a piece of, on a plate with this turn, from the middle of the model. */
    private static double[] middle(MeshModel source, int[] bodies, int piece, double[][] turn, double scale) {
        double[] low = {Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY}, high = {Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY};
        double x0 = ((double) source.minX + source.maxX) / 2d, y0 = ((double) source.minY + source.maxY) / 2d, z0 = ((double) source.minZ + source.maxZ) / 2d;
        for (int part = 0; part < bodies.length; part++) {
            if (bodies[part] != bodies[piece]) continue;
            MeshModel.Part range = source.parts[part];
            for (int corner = range.triangleStart * 3; corner < (range.triangleStart + range.triangleCount) * 3; corner++) {
                int at = source.triangles[corner] * 3;
                double x = source.vertices[at] - x0, y = source.vertices[at + 1] - y0, z = source.vertices[at + 2] - z0;
                for (int axis = 0; axis < 3; axis++) {
                    double value = turn[axis][0] * x + turn[axis][1] * y + turn[axis][2] * z;
                    low[axis] = Math.min(low[axis], value); high[axis] = Math.max(high[axis], value);
                }
            }
        }
        for (int axis = 0; axis < 3; axis++) low[axis] = scale * (low[axis] + high[axis]) / 2d;
        return low;
    }

    /**
     * Packs the parts side by side on a bed, each turned by a quarter at most, and gives the settings that put them there. The pieces
     * of one solid stay together, unless somebody changed one of them by itself.
     */
    static ArrayList<MeshModel.PartTransform> arranged(MeshModel source, float[] plate, List<MeshModel.PartTransform> transforms,
                                                       float bedX, float bedY, float margin) throws IOException {
        return arranged(source, plate, transforms, bedX, bedY, margin, NoPrintArea.NONE);
    }

    /** As above, and clear of the part of the plate that the printer keeps free, when the same rows seen from another side are. */
    static ArrayList<MeshModel.PartTransform> arranged(MeshModel source, float[] plate, List<MeshModel.PartTransform> transforms,
                                                       float bedX, float bedY, float margin, NoPrintArea noPrint) throws IOException {
        MeshModel base = source.transformed(source.displayName, plate[0], plate[1], plate[2], plate[3]);
        ArrayList<MeshModel.PartTransform> now = new ArrayList<>();
        for (int part = 0; part < base.parts.length; part++)
            now.add(part < transforms.size() && transforms.get(part) != null ? transforms.get(part) : MeshModel.PartTransform.identity());
        int[] bodies = PartBodies.of(base), together = bodies.clone();
        for (int part = 0; part < together.length; part++) {
            int with = 0;
            while (bodies[with] != bodies[part] || !same(now.get(with), now.get(part))) with++;
            together[part] = with;
        }
        // The planner numbers what it packs from 0, and there may be more pieces than it has numbers.
        ArrayList<PlateArrangementPlanner.Part> units = new ArrayList<>();
        ArrayList<Integer> parts = new ArrayList<>();
        final float roomX = bedX - margin * 2f, roomY = bedY - margin * 2f;
        for (int part = 0; part < together.length; part++) {
            if (together[part] != part) continue;
            float[] box = turned(base, bodies, together, part, now.get(part), now.get(part).rotationDegrees);
            float width = box[2] - box[0], depth = box[3] - box[1];
            if (Math.max(width, depth) > Math.max(roomX, roomY) + 0.0001f || Math.min(width, depth) > Math.min(roomX, roomY) + 0.0001f)
                throw new IOException(String.format(java.util.Locale.US, "“%s” is %.0f × %.0f mm, and between the margins the plate has room for %.0f × %.0f mm.",
                        base.parts[part].name, Math.ceil(width), Math.ceil(depth), Math.floor(roomX), Math.floor(roomY)));
            units.add(new PlateArrangementPlanner.Part(units.size(), width, depth));
            parts.add(part);
        }
        if (units.size() > PlateArrangementPlanner.MAX_PARTS) throw tooMany(units.size());
        ArrayList<MeshModel.PartTransform> next = new ArrayList<>(now);
        List<PlateArrangementPlanner.Placement> places = PlateArrangementPlanner.plan(units, roomX, roomY, margin);
        final int seen = side(noPrint, places, roomX, roomY, bedX, bedY);
        for (PlateArrangementPlanner.Placement place : places) {
            final int unit = parts.get(place.sourceIndex);
            MeshModel.PartTransform t = now.get(unit);
            float rotation = MeshModel.withinOneTurn(t.rotationDegrees + place.rotationDegrees);
            float[] box = turned(base, bodies, together, unit, t, rotation);
            MeshModel.PartTransform moved = new MeshModel.PartTransform(t.scale, rotation, t.tiltXDegrees, t.tiltYDegrees,
                    margin + left(place, seen, roomX) + place.width / 2f - (box[0] + box[2]) / 2f,
                    margin + front(place, seen, roomY) + place.depth / 2f - (box[1] + box[3]) / 2f);
            for (int part = 0; part < together.length; part++) if (together[part] == unit) next.set(part, moved);
        }
        return next;
    }

    /**
     * Which parts of a model, as it stands, go together on a plate: the numbers for each plate it takes, and one plate when they can all
     * be arranged on it. What is as wide as the plate has one to itself.
     */
    static List<List<Integer>> plates(MeshModel model, float bedX, float bedY, float margin, NoPrintArea noPrint) throws IOException {
        final float roomX = bedX - margin * 2f, roomY = bedY - margin * 2f;
        int[] bodies = PartBodies.of(model);
        ArrayList<PlateArrangementPlanner.Part> units = new ArrayList<>();
        ArrayList<Integer> bodyOf = new ArrayList<>(), alone = new ArrayList<>();
        for (int body = 0; body < bodies.length; body++) {
            if (bodies[body] != body) continue;
            float[] size = size(model, bodies, body);
            float width = size[0], depth = size[1];
            if (!(width <= bedX && depth <= bedY || depth <= bedX && width <= bedY)) throw new IOException(String.format(java.util.Locale.US,
                    "“%s” alone is %.1f × %.1f mm, and the plate is %.0f × %.0f mm", model.parts[body].name, width, depth, bedX, bedY));
            if (width <= roomX && depth <= roomY || depth <= roomX && width <= roomY) { units.add(new PlateArrangementPlanner.Part(units.size(), width, depth)); bodyOf.add(body); }
            else alone.add(body);
        }
        if (units.size() > PlateArrangementPlanner.MAX_PARTS) throw tooMany(units.size());
        ArrayList<ArrayList<Integer>> plates = new ArrayList<>();
        for (int body : alone) plates.add(new ArrayList<>(java.util.Collections.singletonList(body)));
        if (!units.isEmpty()) for (List<PlateArrangementPlanner.Placement> rows : PlateArrangementPlanner.spread(units, roomX, roomY, margin,
                rows -> side(noPrint, rows, roomX, roomY, bedX, bedY) < 4)) {
            ArrayList<Integer> plate = new ArrayList<>();
            for (PlateArrangementPlanner.Placement place : rows) plate.add(bodyOf.get(place.sourceIndex));
            plates.add(plate);
        }
        // The plate that holds the most comes first.
        plates.sort((one, other) -> other.size() - one.size());
        ArrayList<List<Integer>> all = new ArrayList<>();
        for (ArrayList<Integer> plate : plates) {
            ArrayList<Integer> parts = new ArrayList<>();
            for (int part = 0; part < bodies.length; part++) if (plate.contains(bodies[part])) parts.add(part);
            all.add(parts);
        }
        return all;
    }

    /** Width, depth and height of the solid that a part is a piece of, where it stands. */
    static float[] size(MeshModel model, int[] bodies, int piece) {
        float[] middle = new float[3], size = new float[3];
        box(model, bodies, piece, middle, size);
        return size;
    }

    /** The parts that {@link #plates} gave one plate, laid out on it. */
    static MeshModel laidOut(MeshModel model, float bedX, float bedY, float margin, NoPrintArea noPrint) throws IOException {
        // One alone stands in the middle, however wide it is.
        if (PartBodies.pieces(PartBodies.of(model), 0) == model.parts.length) return model.leveledOnBed(model.displayName);
        float[] asItIs = {1f, 0f, 0f, 0f};
        return place(model, model.displayName, 1f, 0f, 0f, 0f, arranged(model, asItIs, new ArrayList<>(), bedX, bedY, margin, noPrint));
    }

    private static IOException tooMany(int parts) {
        return new IOException("These are " + parts + " parts. Alloy arranges up to " + PlateArrangementPlanner.MAX_PARTS + " at a time. Save them as several files, and open those one by one.");
    }

    /** From which side the rows have to be seen so that none comes over the area the printer keeps free; 4 when one does from each. */
    private static int side(NoPrintArea noPrint, List<PlateArrangementPlanner.Placement> places, float roomX, float roomY, float bedX, float bedY) {
        // In the middle of the plate if that is possible from some side, and otherwise moved as far as it takes.
        for (boolean moved : new boolean[]{false, true}) for (int seen = 0; seen < 4; seen++) {
            ArrayList<double[]> things = new ArrayList<>();
            for (PlateArrangementPlanner.Placement place : places) {
                float x = left(place, seen, roomX), y = front(place, seen, roomY);
                things.add(new double[]{x, y, x + place.width, y + place.depth});
            }
            if (noPrint.leaves(things, bedX, bedY, moved)) return seen;
        }
        return 4;
    }

    private static float left(PlateArrangementPlanner.Placement place, int seen, float roomX) { return (seen & 1) == 0 ? place.x : roomX - place.x - place.width; }

    private static float front(PlateArrangementPlanner.Placement place, int seen, float roomY) { return (seen & 2) == 0 ? place.y : roomY - place.y - place.depth; }

    private static boolean same(MeshModel.PartTransform a, MeshModel.PartTransform b) {
        return a.scale == b.scale && a.rotationDegrees == b.rotationDegrees && a.tiltXDegrees == b.tiltXDegrees && a.tiltYDegrees == b.tiltYDegrees
                && a.offsetX == b.offsetX && a.offsetY == b.offsetY;
    }

    /** Left, front, right and back of parts that move together, with this turn and before they are moved. */
    private static float[] turned(MeshModel base, int[] bodies, int[] together, int unit, MeshModel.PartTransform t, float rotation) throws IOException {
        float[] box = {Float.POSITIVE_INFINITY, Float.POSITIVE_INFINITY, Float.NEGATIVE_INFINITY, Float.NEGATIVE_INFINITY};
        for (int part = 0; part < together.length; part++) {
            if (together[part] != unit) continue;
            MeshModel.PartBounds bounds = base.transformedPart(base.displayName, part, centre(base, bodies, part), t.scale, rotation, t.tiltXDegrees, t.tiltYDegrees, 0f, 0f).partBounds(part);
            box[0] = Math.min(box[0], bounds.minX); box[1] = Math.min(box[1], bounds.minY);
            box[2] = Math.max(box[2], bounds.maxX); box[3] = Math.max(box[3], bounds.maxY);
        }
        return box;
    }

    /** What a part turns, tilts and grows around: its middle, or for a piece of a solid the middle of that solid, so that pieces with the same settings stay one. */
    private static float[] centre(MeshModel base, int[] bodies, int piece) {
        float[] middle = new float[3];
        box(base, bodies, piece, middle, new float[3]);
        return middle;
    }

    private static void box(MeshModel base, int[] bodies, int piece, float[] middle, float[] size) {
        float[] low = {Float.POSITIVE_INFINITY, Float.POSITIVE_INFINITY, Float.POSITIVE_INFINITY}, high = {Float.NEGATIVE_INFINITY, Float.NEGATIVE_INFINITY, Float.NEGATIVE_INFINITY};
        for (int part = 0; part < bodies.length; part++) {
            if (bodies[part] != bodies[piece]) continue;
            MeshModel.PartBounds b = base.partBounds(part);
            low[0] = Math.min(low[0], b.minX); low[1] = Math.min(low[1], b.minY); low[2] = Math.min(low[2], b.minZ);
            high[0] = Math.max(high[0], b.maxX); high[1] = Math.max(high[1], b.maxY); high[2] = Math.max(high[2], b.maxZ);
        }
        for (int axis = 0; axis < 3; axis++) { middle[axis] = (low[axis] + high[axis]) / 2f; size[axis] = high[axis] - low[axis]; }
    }

    // Which parts touch

    private static MeshModel.PartBounds[] bounds(MeshModel mesh) {
        MeshModel.PartBounds[] bounds = new MeshModel.PartBounds[mesh.parts.length];
        for (int part = 0; part < bounds.length; part++) bounds[part] = mesh.partBounds(part);
        return bounds;
    }

    private static float lowest(int[] groups, MeshModel.PartBounds[] bounds, int group) {
        float lowest = Float.POSITIVE_INFINITY;
        for (int part = 0; part < groups.length; part++) if (groups[part] == group) lowest = Math.min(lowest, bounds[part].minZ);
        return lowest;
    }

    /** For each part the first part of the group that it touches, straight or through others. */
    private static int[] groups(MeshModel mesh, MeshModel.PartBounds[] bounds) {
        int[] group = new int[bounds.length];
        for (int part = 0; part < group.length; part++) group[part] = part;
        for (int left = 0; left < group.length; left++) for (int right = left + 1; right < group.length; right++) {
            if (group[left] == group[right] || !near(bounds[left], bounds[right]) || !touch(mesh, left, right, bounds)) continue;
            int keep = Math.min(group[left], group[right]), change = Math.max(group[left], group[right]);
            for (int part = 0; part < group.length; part++) if (group[part] == change) group[part] = keep;
        }
        return group;
    }

    private static boolean touch(MeshModel mesh, int left, int right, MeshModel.PartBounds[] bounds) {
        return anyPair(mesh, left, right, bounds, TOUCH_MM, (a, b) -> TriangleDistance.within(a, b, TOUCH_MM))
                // One within the other without touching it: a hollow, a loose body in a cage. The file means it that way.
                || within(bounds[left], bounds[right]) || within(bounds[right], bounds[left]);
    }

    interface Pair { boolean is(float[] a, float[] b); }

    /** Whether it is so for some triangle of one part and some of another whose boxes come within reach of each other, or there are too many to ask. */
    static boolean anyPair(MeshModel mesh, int left, int right, MeshModel.PartBounds[] bounds, float reach, Pair pair) {
        int[] near = near(mesh, left, bounds[right]), other = near(mesh, right, bounds[left]);
        // Swept along X, so that two fine meshes are not compared triangle by triangle.
        long[] order = new long[other.length];
        float widest = 0f;
        for (int index = 0; index < other.length; index++) {
            float from = lowest(mesh, other[index], 0);
            widest = Math.max(widest, highest(mesh, other[index], 0) - from);
            order[index] = (long) Math.round(from * 1000d) << 32 | index;
        }
        java.util.Arrays.sort(order);
        float[] a = new float[9], b = new float[9];
        long pairs = 0;
        for (int triangle : near) {
            float x0 = lowest(mesh, triangle, 0) - reach, x1 = highest(mesh, triangle, 0) + reach;
            float y0 = lowest(mesh, triangle, 1) - reach, y1 = highest(mesh, triangle, 1) + reach;
            float z0 = lowest(mesh, triangle, 2) - reach, z1 = highest(mesh, triangle, 2) + reach;
            int start = java.util.Arrays.binarySearch(order, ((long) Math.floor((x0 - widest) * 1000d) - 1) << 32);
            corners(mesh, triangle, a);
            for (int at = start < 0 ? -start - 1 : start; at < order.length && (order[at] >> 32) / 1000f <= x1 + 0.001f; at++) {
                int second = other[(int) order[at]];
                if (++pairs > MAX_PAIRS) return true;
                if (highest(mesh, second, 0) < x0 || lowest(mesh, second, 1) > y1 || highest(mesh, second, 1) < y0
                        || lowest(mesh, second, 2) > z1 || highest(mesh, second, 2) < z0) continue;
                corners(mesh, second, b);
                if (pair.is(a, b)) return true;
            }
        }
        return false;
    }

    private static float lowest(MeshModel mesh, int triangle, int axis) {
        return Math.min(mesh.vertices[mesh.triangles[triangle * 3] * 3 + axis], Math.min(mesh.vertices[mesh.triangles[triangle * 3 + 1] * 3 + axis], mesh.vertices[mesh.triangles[triangle * 3 + 2] * 3 + axis]));
    }

    private static float highest(MeshModel mesh, int triangle, int axis) {
        return Math.max(mesh.vertices[mesh.triangles[triangle * 3] * 3 + axis], Math.max(mesh.vertices[mesh.triangles[triangle * 3 + 1] * 3 + axis], mesh.vertices[mesh.triangles[triangle * 3 + 2] * 3 + axis]));
    }

    static void corners(MeshModel mesh, int triangle, float[] to) {
        for (int corner = 0; corner < 3; corner++) System.arraycopy(mesh.vertices, mesh.triangles[triangle * 3 + corner] * 3, to, corner * 3, 3);
    }

    private static boolean near(MeshModel.PartBounds a, MeshModel.PartBounds b) {
        return a.minX <= b.maxX + TOUCH_MM && b.minX <= a.maxX + TOUCH_MM && a.minY <= b.maxY + TOUCH_MM && b.minY <= a.maxY + TOUCH_MM
                && a.minZ <= b.maxZ + TOUCH_MM && b.minZ <= a.maxZ + TOUCH_MM;
    }

    private static boolean within(MeshModel.PartBounds inner, MeshModel.PartBounds outer) {
        return inner.minX >= outer.minX && inner.maxX <= outer.maxX && inner.minY >= outer.minY && inner.maxY <= outer.maxY
                && inner.minZ >= outer.minZ && inner.maxZ <= outer.maxZ;
    }

    /** The triangles of one part that come near the other's box. */
    static int[] near(MeshModel mesh, int part, MeshModel.PartBounds box) {
        int[] near = new int[16];
        int size = 0;
        MeshModel.Part range = mesh.parts[part];
        for (int triangle = range.triangleStart; triangle < range.triangleStart + range.triangleCount; triangle++) {
            if (lowest(mesh, triangle, 0) > box.maxX + TOUCH_MM || highest(mesh, triangle, 0) < box.minX - TOUCH_MM
                    || lowest(mesh, triangle, 1) > box.maxY + TOUCH_MM || highest(mesh, triangle, 1) < box.minY - TOUCH_MM
                    || lowest(mesh, triangle, 2) > box.maxZ + TOUCH_MM || highest(mesh, triangle, 2) < box.minZ - TOUCH_MM) continue;
            if (size == near.length) near = java.util.Arrays.copyOf(near, size * 2);
            near[size++] = triangle;
        }
        return java.util.Arrays.copyOf(near, size);
    }

    // Turns: around X first, then Y, then Z, as MeshModel applies them

    private static double[][] turn(double z, double x, double y) {
        double cx = Math.cos(Math.toRadians(x)), sx = Math.sin(Math.toRadians(x)), cy = Math.cos(Math.toRadians(y)), sy = Math.sin(Math.toRadians(y));
        double cz = Math.cos(Math.toRadians(z)), sz = Math.sin(Math.toRadians(z));
        return times(new double[][]{{cz, -sz, 0}, {sz, cz, 0}, {0, 0, 1}},
                times(new double[][]{{cy, 0, sy}, {0, 1, 0}, {-sy, 0, cy}}, new double[][]{{1, 0, 0}, {0, cx, -sx}, {0, sx, cx}}));
    }

    /** { turn, tilt X, tilt Y } of what has these already and is then laid on another side and turned. */
    static float[] then(float[] now, PlateRoom.Pose pose) {
        // A turn on the plate alone only adds to the one there is.
        if (!pose.lying()) return new float[]{MeshModel.withinOneTurn(now[0] + pose.turn), now[1], now[2]};
        return angles(times(turn(pose.turn, pose.tiltX, pose.tiltY), turn(now[0], now[1], now[2])));
    }

    private static float[] angles(double[][] m) {
        double y = Math.asin(Math.max(-1d, Math.min(1d, -m[2][0]))), x, z;
        if (Math.abs(m[2][0]) < 0.999999d) { x = Math.atan2(m[2][1], m[2][2]); z = Math.atan2(m[1][0], m[0][0]); }
        else { x = 0; z = Math.atan2(-m[0][1], m[1][1]); }
        return new float[]{(float) Math.toDegrees(z), (float) Math.toDegrees(x), (float) Math.toDegrees(y)};
    }

    private static double[][] times(double[][] a, double[][] b) {
        double[][] product = new double[3][3];
        for (int row = 0; row < 3; row++) for (int column = 0; column < 3; column++) for (int k = 0; k < 3; k++) product[row][column] += a[row][k] * b[k][column];
        return product;
    }

    private static double[][] flipped(double[][] m) {
        double[][] result = new double[3][3];
        for (int row = 0; row < 3; row++) for (int column = 0; column < 3; column++) result[row][column] = m[column][row];
        return result;
    }
}
