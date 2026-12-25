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
        for (int part = 0; part < Math.min(transforms.size(), changed.length); part++) {
            MeshModel.PartTransform t = transforms.get(part);
            if (isIdentity(t)) continue;
            any = changed[part] = true;
            placed = placed.transformedPart(name, part, t.scale, t.rotationDegrees, t.tiltXDegrees, t.tiltYDegrees, t.offsetX, t.offsetY);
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
    static ArrayList<MeshModel.PartTransform> carried(List<MeshModel.PartTransform> transforms, float[] from, float[] to) {
        double[][] was = turn(from[1], from[2], from[3]), is = turn(to[1], to[2], to[3]), change = times(is, flipped(was));
        double size = (double) to[0] / from[0];
        boolean upright = from[2] == to[2] && from[3] == to[3];
        ArrayList<MeshModel.PartTransform> next = new ArrayList<>();
        for (MeshModel.PartTransform t : transforms) {
            if (isIdentity(t)) { next.add(MeshModel.PartTransform.identity()); continue; }
            float[] angles = {t.rotationDegrees, t.tiltXDegrees, t.tiltYDegrees};
            boolean turned = angles[0] != 0f || angles[1] != 0f || angles[2] != 0f;
            // Two turns around the same upright axis do not disturb each other.
            if (turned && (!upright || from[1] != to[1] && (angles[1] != 0f || angles[2] != 0f)))
                angles = angles(times(change, times(turn(angles[0], angles[1], angles[2]), flipped(change))));
            next.add(new MeshModel.PartTransform(t.scale, angles[0], angles[1], angles[2],
                    (float) (size * (change[0][0] * t.offsetX + change[0][1] * t.offsetY)),
                    (float) (size * (change[1][0] * t.offsetX + change[1][1] * t.offsetY))));
        }
        return next;
    }

    /** Packs the parts side by side on a bed, each turned by a quarter at most, and gives the settings that put them there. */
    static ArrayList<MeshModel.PartTransform> arranged(MeshModel source, float[] plate, List<MeshModel.PartTransform> transforms,
                                                       float bedX, float bedY, float margin) throws IOException {
        MeshModel base = source.transformed(source.displayName, plate[0], plate[1], plate[2], plate[3]);
        ArrayList<PlateArrangementPlanner.Part> parts = new ArrayList<>();
        ArrayList<MeshModel.PartTransform> now = new ArrayList<>();
        for (int part = 0; part < base.parts.length; part++) {
            MeshModel.PartTransform t = part < transforms.size() && transforms.get(part) != null ? transforms.get(part) : MeshModel.PartTransform.identity();
            now.add(t);
            MeshModel.PartBounds bounds = turned(base, part, t, t.rotationDegrees).partBounds(part);
            parts.add(new PlateArrangementPlanner.Part(part, bounds.width(), bounds.depth()));
        }
        ArrayList<MeshModel.PartTransform> next = new ArrayList<>(now);
        for (PlateArrangementPlanner.Placement place : PlateArrangementPlanner.plan(parts, bedX - margin * 2f, bedY - margin * 2f, margin)) {
            MeshModel.PartTransform t = now.get(place.sourceIndex);
            float rotation = MeshModel.withinOneTurn(t.rotationDegrees + place.rotationDegrees);
            MeshModel.PartBounds bounds = turned(base, place.sourceIndex, t, rotation).partBounds(place.sourceIndex);
            next.set(place.sourceIndex, new MeshModel.PartTransform(t.scale, rotation, t.tiltXDegrees, t.tiltYDegrees,
                    margin + place.x + place.width / 2f - (bounds.minX + bounds.maxX) / 2f,
                    margin + place.y + place.depth / 2f - (bounds.minY + bounds.maxY) / 2f));
        }
        return next;
    }

    private static MeshModel turned(MeshModel base, int part, MeshModel.PartTransform t, float rotation) throws IOException {
        return base.transformedPart(base.displayName, part, t.scale, rotation, t.tiltXDegrees, t.tiltYDegrees, 0f, 0f);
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
            float x0 = lowest(mesh, triangle, 0) - TOUCH_MM, x1 = highest(mesh, triangle, 0) + TOUCH_MM;
            float y0 = lowest(mesh, triangle, 1) - TOUCH_MM, y1 = highest(mesh, triangle, 1) + TOUCH_MM;
            float z0 = lowest(mesh, triangle, 2) - TOUCH_MM, z1 = highest(mesh, triangle, 2) + TOUCH_MM;
            int start = java.util.Arrays.binarySearch(order, ((long) Math.floor((x0 - widest) * 1000d) - 1) << 32);
            corners(mesh, triangle, a);
            for (int at = start < 0 ? -start - 1 : start; at < order.length && (order[at] >> 32) / 1000f <= x1 + 0.001f; at++) {
                int second = other[(int) order[at]];
                if (++pairs > MAX_PAIRS) return true;
                if (highest(mesh, second, 0) < x0 || lowest(mesh, second, 1) > y1 || highest(mesh, second, 1) < y0
                        || lowest(mesh, second, 2) > z1 || highest(mesh, second, 2) < z0) continue;
                corners(mesh, second, b);
                if (TriangleDistance.within(a, b, TOUCH_MM)) return true;
            }
        }
        // One within the other without touching it: a hollow, a loose body in a cage. The file means it that way.
        return within(bounds[left], bounds[right]) || within(bounds[right], bounds[left]);
    }

    private static float lowest(MeshModel mesh, int triangle, int axis) {
        return Math.min(mesh.vertices[mesh.triangles[triangle * 3] * 3 + axis], Math.min(mesh.vertices[mesh.triangles[triangle * 3 + 1] * 3 + axis], mesh.vertices[mesh.triangles[triangle * 3 + 2] * 3 + axis]));
    }

    private static float highest(MeshModel mesh, int triangle, int axis) {
        return Math.max(mesh.vertices[mesh.triangles[triangle * 3] * 3 + axis], Math.max(mesh.vertices[mesh.triangles[triangle * 3 + 1] * 3 + axis], mesh.vertices[mesh.triangles[triangle * 3 + 2] * 3 + axis]));
    }

    private static void corners(MeshModel mesh, int triangle, float[] to) {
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
    private static int[] near(MeshModel mesh, int part, MeshModel.PartBounds box) {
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
