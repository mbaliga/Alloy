package com.mbaliga.alloy;

import java.util.HashMap;

/** Which closed shells of a mesh lie inside which, and which of them are hollows: turned the other way round than the solid around them. */
final class ShellNesting {
    /** Beyond this many shells the file is a texture or a point cloud, not an assembly. */
    static final int MAX_SHELLS = 2_000;
    private final float[] vertices;
    private final int[] triangles;
    private final int[][] shells;
    /** Six times the enclosed volume, negative when the shell is inside out, zero when it is not closed. */
    private final double[] volumes;
    private final float[][] boxes;
    private final int[] around;
    private final int[] voids;

    /** Each shell is a list of triangle numbers. */
    ShellNesting(float[] vertices, int[] triangles, int[][] shells) {
        this.vertices = vertices;
        this.triangles = triangles;
        this.shells = shells;
        volumes = new double[shells.length];
        boxes = new float[shells.length][];
        around = new int[shells.length];
        voids = new int[shells.length];
        for (int shell = 0; shell < shells.length; shell++) {
            around[shell] = -1;
            boxes[shell] = box(shells[shell]);
        }
        if (shells.length < 2 || shells.length > MAX_SHELLS) return;
        // Most assemblies have no shell within another; the exact questions are only asked where the boxes allow it.
        boolean[] measured = new boolean[shells.length];
        for (int inner = 0; inner < shells.length; inner++) for (int outer = 0; outer < shells.length; outer++) {
            if (inner == outer || !boxInside(boxes[inner], boxes[outer])) continue;
            for (int shell : new int[]{inner, outer}) if (!measured[shell]) { measured[shell] = true; volumes[shell] = volume(shells[shell]); }
            if (volumes[inner] == 0 || volumes[outer] == 0 || Math.abs(volumes[outer]) <= Math.abs(volumes[inner])) continue;
            if (around[inner] >= 0 && Math.abs(volumes[around[inner]]) <= Math.abs(volumes[outer])) continue;
            if (inside(inner, outer)) around[inner] = outer;
        }
    }

    /** The smallest shell this one lies in, or -1. */
    int around(int shell) { return around[shell]; }

    /** The smallest other shell whose box holds the whole box of this one, or -1. */
    int boxAround(int shell) {
        int found = -1;
        for (int outer = 0; outer < shells.length; outer++)
            if (outer != shell && boxInside(boxes[shell], boxes[outer]) && !boxInside(boxes[outer], boxes[shell])
                    && (found < 0 || boxInside(boxes[outer], boxes[found]))) found = outer;
        return found;
    }

    boolean isClosed(int shell) {
        if (volumes[shell] == 0) volumes[shell] = volume(shells[shell]);
        return volumes[shell] != 0;
    }

    /** Facing inwards; only a closed shell can be. */
    boolean insideOut(int shell) { return isClosed(shell) && volumes[shell] < 0; }

    /** A hollow in the solid around it. A solid that lies in a hollow is not one, and neither is a body that fills up another. */
    boolean isVoid(int shell) {
        if (voids[shell] == 0) {
            int outer = around[shell];
            voids[shell] = outer >= 0 && volumes[shell] < 0 != volumes[outer] < 0 && !isVoid(outer) ? 1 : -1;
        }
        return voids[shell] > 0;
    }

    /**
     * Cuts into a larger body: turned the other way round than that one and partly within it, like a drill hole that was saved as a body
     * of its own and sticks out at both ends.
     */
    boolean isCut(int shell) {
        if (around[shell] >= 0 || !isClosed(shell)) return false;
        for (int outer = 0; outer < shells.length; outer++) {
            if (outer == shell || !boxesMeet(boxes[shell], boxes[outer]) || !isClosed(outer) || volumes[shell] < 0 == volumes[outer] < 0
                    || Math.abs(volumes[outer]) <= Math.abs(volumes[shell]) || isVoid(outer)) continue;
            if (shareInside(shell, outer, 24) >= 0.25) return true;
        }
        return false;
    }

    private static boolean boxesMeet(float[] first, float[] second) {
        for (int axis = 0; axis < 3; axis++) if (first[axis] >= second[axis + 3] || second[axis] >= first[axis + 3]) return false;
        return true;
    }

    private float[] box(int[] shell) {
        float[] box = {Float.MAX_VALUE, Float.MAX_VALUE, Float.MAX_VALUE, -Float.MAX_VALUE, -Float.MAX_VALUE, -Float.MAX_VALUE};
        for (int triangle : shell) for (int corner = 0; corner < 3; corner++) for (int axis = 0; axis < 3; axis++) {
            float value = vertices[triangles[triangle * 3 + corner] * 3 + axis];
            box[axis] = Math.min(box[axis], value);
            box[axis + 3] = Math.max(box[axis + 3], value);
        }
        return box;
    }

    private static boolean boxInside(float[] inner, float[] outer) {
        for (int axis = 0; axis < 3; axis++) if (inner[axis] < outer[axis] || inner[axis + 3] > outer[axis + 3]) return false;
        return true;
    }

    private double volume(int[] shell) {
        HashMap<Long, Integer> corners = new HashMap<>();
        HashMap<Long, Integer> edges = new HashMap<>();
        double volume = 0;
        int first = triangles[shell[0] * 3] * 3;
        for (int triangle : shell) {
            int[] ids = new int[3];
            double[][] at = new double[3][3];
            for (int corner = 0; corner < 3; corner++) {
                int offset = triangles[triangle * 3 + corner] * 3;
                long key = 17;
                for (int axis = 0; axis < 3; axis++) {
                    at[corner][axis] = (double) vertices[offset + axis] - vertices[first + axis];
                    key = key * 0x9E3779B97F4A7C15L + Math.round(vertices[offset + axis] * 100_000d);
                }
                Integer known = corners.putIfAbsent(key, corners.size());
                ids[corner] = known == null ? corners.size() - 1 : known;
            }
            for (int corner = 0; corner < 3; corner++) {
                int from = ids[corner], to = ids[(corner + 1) % 3];
                // One way up, the other way down: a closed shell whose triangles all face the same side ends at nothing.
                if (from != to) edges.merge((long) Math.min(from, to) << 32 | Math.max(from, to), from < to ? 1 : -1, Integer::sum);
            }
            volume += at[0][0] * (at[1][1] * at[2][2] - at[1][2] * at[2][1])
                    - at[0][1] * (at[1][0] * at[2][2] - at[1][2] * at[2][0])
                    + at[0][2] * (at[1][0] * at[2][1] - at[1][1] * at[2][0]);
        }
        for (int left : edges.values()) if (left != 0) return 0;
        return volume;
    }

    /** Asks for the middles of a few triangles, so that one unlucky spot does not decide. */
    private boolean inside(int inner, int outer) { return shareInside(inner, outer, 5) > 0.5; }

    private double shareInside(int inner, int outer, int most) {
        int[] shell = shells[inner];
        int samples = Math.min(most, shell.length), in = 0;
        for (int sample = 0; sample < samples; sample++) {
            int triangle = shell[(int) ((long) sample * shell.length / samples)] * 3;
            int a = triangles[triangle] * 3, b = triangles[triangle + 1] * 3, c = triangles[triangle + 2] * 3;
            if (turns(shells[outer], (vertices[a] + (double) vertices[b] + vertices[c]) / 3, (vertices[a + 1] + (double) vertices[b + 1] + vertices[c + 1]) / 3,
                    (vertices[a + 2] + (double) vertices[b + 2] + vertices[c + 2]) / 3) != 0) in++;
        }
        return in / (double) samples;
    }

    /** Whether a spot lies in the solid that a shell encloses. */
    boolean holds(int shell, double x, double y, double z) { return turns(shells[shell], x, y, z) != 0; }

    /** How often the shell goes round a spot: the faces right above it, seen from there, each counted by the way it faces. */
    private int turns(int[] shell, double x, double y, double z) {
        int turns = 0;
        for (int triangle : shell) {
            int side = 0;
            double sum = 0, total = 0;
            for (int corner = 0; corner < 3; corner++) {
                int from = triangles[triangle * 3 + corner] * 3, to = triangles[triangle * 3 + (corner + 1) % 3] * 3, off = triangles[triangle * 3 + (corner + 2) % 3] * 3;
                double fromX = vertices[from], fromY = vertices[from + 1], toX = vertices[to], toY = vertices[to + 1];
                double area = (fromX - x) * (toY - y) - (toX - x) * (fromY - y);
                sum += area * vertices[off + 2];
                total += area;
                // An edge counts at its lower end only and is worked out the same way for both of its triangles.
                if (fromY <= y == toY <= y) continue;
                boolean up = toY > fromY;
                double lowX = up ? fromX : toX, lowY = up ? fromY : toY, highX = up ? toX : fromX, highY = up ? toY : fromY;
                if (lowX + (y - lowY) * (highX - lowX) / (highY - lowY) > x) side += up ? 1 : -1;
            }
            if (side != 0 && total != 0 && sum / total > z) turns += side;
        }
        return turns;
    }
}
