package com.mbaliga.alloy;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;

/**
 * The triangles that are drawn for a model. A phone draws about two hundred thousand of them smoothly and some files have ten times as
 * many. Leaving triangles out would show holes that the model does not have, so a large model gets points that lie close together joined
 * instead: every face stays, and the surface is as closed as it was. Only for the screen; what is sliced is always the model itself.
 */
final class DrawnMesh {
    private DrawnMesh() { }

    /** The model itself when it is small enough, or one that looks the same with at most this many triangles and the same parts. */
    static MeshModel of(MeshModel model, int most) {
        if (model == null || model.triangles.length / 3 <= most) return model;
        float width = model.maxX - model.minX, depth = model.maxY - model.minY, height = model.maxZ - model.minZ;
        float span = Math.max(width, Math.max(depth, height));
        if (!(span > 0f) || Float.isInfinite(span)) return model;
        // A surface that is cut into squares has two triangles in each.
        double area = area(model), cell = Math.max(span / 4_000d, Math.sqrt(2d * area / most) * 0.7d);
        for (int attempt = 0; attempt < 24; attempt++, cell *= 1.25d) {
            MeshModel joined = joined(model, cell, most);
            if (joined != null) return joined;
        }
        return model;
    }

    private static double area(MeshModel model) {
        double sum = 0d;
        for (int corner = 0; corner + 2 < model.triangles.length; corner += 3) sum += twice(model.vertices, model.triangles[corner], model.triangles[corner + 1], model.triangles[corner + 2]);
        return sum / 2d;
    }

    private static double twice(float[] points, int a, int b, int c) {
        double ux = points[b * 3] - points[a * 3], uy = points[b * 3 + 1] - points[a * 3 + 1], uz = points[b * 3 + 2] - points[a * 3 + 2];
        double vx = points[c * 3] - points[a * 3], vy = points[c * 3 + 1] - points[a * 3 + 1], vz = points[c * 3 + 2] - points[a * 3 + 2];
        double nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, length = Math.sqrt(nx * nx + ny * ny + nz * nz);
        return length > 0d && length < Double.POSITIVE_INFINITY ? length : 0d;
    }

    /** Null when that still leaves too many. */
    private static MeshModel joined(MeshModel model, double cell, int most) {
        int points = model.vertices.length / 3;
        int[] triangles = new int[most * 3];
        int[] group = new int[points];
        Cells cells = new Cells(Math.min(points, most));
        double[] sums = new double[Math.min(points, most) * 3];
        int[] members = new int[sums.length / 3];
        int filled = 0, groups = 0;
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        ArrayList<Integer> vanished = new ArrayList<>();
        Arrays.fill(group, -1);
        for (int index = 0; index < model.parts.length; index++) {
            MeshModel.Part part = model.parts[index];
            int first = filled, from = part.triangleStart * 3, to = from + part.triangleCount * 3;
            cells.clear();
            for (int corner = from; corner < to; corner += 3) {
                int[] now = {0, 0, 0};
                for (int side = 0; side < 3; side++) {
                    int point = model.triangles[corner + side];
                    long key = key(model, point, cell);
                    int found = cells.find(key);
                    if (found < 0) {
                        if (groups == members.length) {
                            sums = Arrays.copyOf(sums, Math.max(48, sums.length * 2));
                            members = Arrays.copyOf(members, sums.length / 3);
                        }
                        found = groups++;
                        cells.put(key, found);
                    }
                    // A point of several triangles counts once for its place, and parts that share one do not share the joined one.
                    if (group[point] != found) {
                        group[point] = found;
                        for (int axis = 0; axis < 3; axis++) sums[found * 3 + axis] += model.vertices[point * 3 + axis];
                        members[found]++;
                    }
                    now[side] = found;
                }
                if (now[0] == now[1] || now[1] == now[2] || now[0] == now[2]) continue;
                if (filled == most) return null;
                for (int side = 0; side < 3; side++) triangles[filled * 3 + side] = now[side];
                filled++;
            }
            if (filled == first) vanished.add(index);
            parts.add(new MeshModel.Part(part.name, first, filled - first));
        }
        float[] vertices = new float[groups * 3];
        for (int point = 0; point < groups; point++) for (int axis = 0; axis < 3; axis++) vertices[point * 3 + axis] = (float) (sums[point * 3 + axis] / members[point]);
        triangles = Arrays.copyOf(triangles, filled * 3);
        try {
            // A part that is smaller than one cell still shows where it is, as its box.
            if (!vanished.isEmpty()) return withBoxes(model, vertices, triangles, parts, vanished);
            return MeshModel.generated(model.displayName, vertices, triangles, parts);
        } catch (IOException impossible) {
            return null;
        }
    }

    private static long key(MeshModel model, int point, double cell) {
        long x = (long) ((model.vertices[point * 3] - model.minX) / cell), y = (long) ((model.vertices[point * 3 + 1] - model.minY) / cell);
        long z = (long) ((model.vertices[point * 3 + 2] - model.minZ) / cell);
        return x << 42 | y << 21 | z;
    }

    private static final int[][] BOX = {{0, 2, 1}, {0, 3, 2}, {4, 5, 6}, {4, 6, 7}, {0, 1, 5}, {0, 5, 4}, {1, 2, 6}, {1, 6, 5}, {2, 3, 7}, {2, 7, 6}, {3, 0, 4}, {3, 4, 7}};

    private static MeshModel withBoxes(MeshModel model, float[] vertices, int[] triangles, ArrayList<MeshModel.Part> parts, ArrayList<Integer> vanished) throws IOException {
        float[] points = Arrays.copyOf(vertices, vertices.length + vanished.size() * 24);
        int[] faces = new int[triangles.length + vanished.size() * 36];
        ArrayList<MeshModel.Part> now = new ArrayList<>();
        int filled = 0, next = vertices.length / 3;
        for (int index = 0; index < parts.size(); index++) {
            MeshModel.Part part = parts.get(index);
            int first = filled;
            if (part.triangleCount > 0) {
                System.arraycopy(triangles, part.triangleStart * 3, faces, filled * 3, part.triangleCount * 3);
                filled += part.triangleCount;
            } else {
                MeshModel.PartBounds box = model.partBounds(index);
                float[] x = {box.minX, box.maxX, box.maxX, box.minX}, y = {box.minY, box.minY, box.maxY, box.maxY};
                for (int corner = 0; corner < 8; corner++) {
                    points[(next + corner) * 3] = x[corner % 4];
                    points[(next + corner) * 3 + 1] = y[corner % 4];
                    points[(next + corner) * 3 + 2] = corner < 4 ? box.minZ : box.maxZ;
                }
                for (int[] face : BOX) {
                    for (int side = 0; side < 3; side++) faces[filled * 3 + side] = next + face[side];
                    filled++;
                }
                next += 8;
            }
            now.add(new MeshModel.Part(part.name, first, filled - first));
        }
        return MeshModel.generated(model.displayName, points, faces, now);
    }

    /** Numbers by key, without an object for each. */
    private static final class Cells {
        private long[] keys;
        private int[] values;
        private int used;

        Cells(int expected) { keys = new long[Integer.highestOneBit(Math.max(1_024, expected)) * 4]; values = new int[keys.length]; Arrays.fill(values, -1); }

        void clear() { if (used > 0) Arrays.fill(values, -1); used = 0; }

        private int slot(long key) {
            long mixed = key * 0x9E3779B97F4A7C15L;
            int slot = (int) (mixed >>> 32) & keys.length - 1;
            while (values[slot] >= 0 && keys[slot] != key) slot = slot + 1 & keys.length - 1;
            return slot;
        }

        int find(long key) { return values[slot(key)]; }

        void put(long key, int value) {
            if (++used * 2 > keys.length) {
                long[] had = keys;
                int[] were = values;
                keys = new long[had.length * 2];
                values = new int[keys.length];
                Arrays.fill(values, -1);
                for (int index = 0; index < had.length; index++) if (were[index] >= 0) { int slot = slot(had[index]); keys[slot] = had[index]; values[slot] = were[index]; }
            }
            int slot = slot(key);
            keys[slot] = key;
            values[slot] = value;
        }
    }
}
