package com.mbaliga.alloy;

/**
 * Whether two parts of a model run into each other: whether there is a place, more than a hair deep, that belongs to both. Parts that only touch do not.
 * And whether two that do not run into each other still hang in each other.
 */
final class Overlap {
    private static final float DEPTH_MM = 0.05f;
    /** Spots of each part that are asked for when no face cuts through another. */
    private static final int SPOTS = 12;
    /** Places across, and as many along, that are looked at where one part may lie over the other. */
    private static final int PLACES = 200;

    private Overlap() { }

    /** How deep parts have to lie in each other; less in a small model, whose file may be in metres or inches. */
    private static float depth(MeshModel mesh) {
        return Math.min(DEPTH_MM, Math.max(mesh.maxX - mesh.minX, Math.max(mesh.maxY - mesh.minY, mesh.maxZ - mesh.minZ)) * 0.00125f);
    }

    static boolean of(MeshModel mesh, int left, int right, MeshModel.PartBounds[] bounds) {
        final float depth = depth(mesh);
        if (!bounds[left].intersects(bounds[right], depth)) return false;
        if (PartPlacement.anyPair(mesh, left, right, bounds, 0f, (a, b) -> cross(a, b, depth))) return true;
        // One within the other, or with sides in one plane.
        ShellNesting nesting = new ShellNesting(mesh.vertices, mesh.triangles, new int[][]{triangles(mesh.parts[left]), triangles(mesh.parts[right])});
        if (nesting.isVoid(0) || nesting.isVoid(1)) return false;
        return share(mesh, left, 0, bounds[right], 1, nesting, depth) || share(mesh, right, 1, bounds[left], 0, nesting, depth);
    }

    /**
     * Whether two parts are caught in each other, like the links of a chain, a pin in its hinge or a ball in its socket: one lies over the other in some
     * place and under it in another, so neither can be lifted off. A lid on its box and parts laid out close together are not.
     */
    static boolean hang(MeshModel mesh, int left, int right, MeshModel.PartBounds[] bounds) {
        final float depth = depth(mesh);
        MeshModel.PartBounds a = bounds[left], b = bounds[right];
        if (!a.intersects(b, depth)) return false;
        float[] field = {Math.max(a.minX, b.minX), Math.max(a.minY, b.minY), Math.min(a.maxX, b.maxX), Math.min(a.maxY, b.maxY)};
        float[][] one = heights(mesh, mesh.parts[left], field), other = heights(mesh, mesh.parts[right], field);
        boolean over = false, under = false;
        for (int place = 0; place < one[0].length && !(over && under); place++) {
            if (one[0][place] > one[1][place] || other[0][place] > other[1][place]) continue;
            over |= one[1][place] > other[0][place] + depth;
            under |= other[1][place] > one[0][place] + depth;
        }
        return over && under;
    }

    /** The lowest and the highest point of a part over each place of a field; where there is nothing the lowest is above the highest. */
    private static float[][] heights(MeshModel mesh, MeshModel.Part part, float[] field) {
        float[] low = new float[PLACES * PLACES], high = new float[PLACES * PLACES], t = new float[9];
        java.util.Arrays.fill(low, Float.POSITIVE_INFINITY);
        java.util.Arrays.fill(high, Float.NEGATIVE_INFINITY);
        double stepX = ((double) field[2] - field[0]) / PLACES, stepY = ((double) field[3] - field[1]) / PLACES;
        for (int triangle = part.triangleStart; triangle < part.triangleStart + part.triangleCount; triangle++) {
            PartPlacement.corners(mesh, triangle, t);
            int fromX = place(Math.min(t[0], Math.min(t[3], t[6])), field[0], stepX, true), toX = place(Math.max(t[0], Math.max(t[3], t[6])), field[0], stepX, false);
            int fromY = place(Math.min(t[1], Math.min(t[4], t[7])), field[1], stepY, true), toY = place(Math.max(t[1], Math.max(t[4], t[7])), field[1], stepY, false);
            if (fromX > toX || fromY > toY) continue;
            double ux = (double) t[3] - t[0], uy = (double) t[4] - t[1], vx = (double) t[6] - t[0], vy = (double) t[7] - t[1], area = ux * vy - uy * vx;
            if (Math.abs(area) < 1e-12) continue;
            for (int y = fromY; y <= toY; y++) for (int x = fromX; x <= toX; x++) {
                double px = field[0] + (x + 0.5d) * stepX - t[0], py = field[1] + (y + 0.5d) * stepY - t[1];
                double u = (px * vy - py * vx) / area, v = (ux * py - uy * px) / area;
                if (u < 0d || v < 0d || u + v > 1d) continue;
                float z = (float) (t[2] + u * ((double) t[5] - t[2]) + v * ((double) t[8] - t[2]));
                int at = y * PLACES + x;
                low[at] = Math.min(low[at], z);
                high[at] = Math.max(high[at], z);
            }
        }
        return new float[][]{low, high};
    }

    private static int place(float at, float from, double step, boolean first) {
        double place = ((double) at - from) / step - 0.5d;
        return first ? (int) Math.max(0d, Math.ceil(place)) : (int) Math.min(PLACES - 1d, Math.floor(place));
    }

    private static int[] triangles(MeshModel.Part part) {
        int[] all = new int[part.triangleCount];
        for (int index = 0; index < all.length; index++) all[index] = part.triangleStart + index;
        return all;
    }

    /** Whether a spot right behind a face of one part lies in both. */
    private static boolean share(MeshModel mesh, int part, int own, MeshModel.PartBounds box, int other, ShellNesting nesting, float depth) {
        int[] near = PartPlacement.near(mesh, part, box);
        float[] t = new float[9];
        for (int sample = 0, samples = Math.min(SPOTS, near.length); sample < samples; sample++) {
            PartPlacement.corners(mesh, near[(int) ((long) sample * near.length / samples)], t);
            double[] normal = normal(t);
            if (normal == null) continue;
            for (int way = -1; way <= 1; way += 2) {
                double[] spot = new double[3];
                for (int axis = 0; axis < 3; axis++) spot[axis] = ((double) t[axis] + t[3 + axis] + t[6 + axis]) / 3d + way * depth * normal[axis];
                if (nesting.holds(other, spot[0], spot[1], spot[2]) && nesting.holds(own, spot[0], spot[1], spot[2])) return true;
            }
        }
        return false;
    }

    /** Whether two triangles go through each other, on both sides and along more than a hair. */
    static boolean cross(float[] a, float[] b, float depth) {
        double[] na = normal(a), nb = normal(b);
        if (na == null || nb == null) return false;
        // Small triangles cut through each other by less.
        double least = Math.min(depth, 0.1d * Math.min(longest(a), longest(b)));
        double[] along = {na[1] * nb[2] - na[2] * nb[1], na[2] * nb[0] - na[0] * nb[2], na[0] * nb[1] - na[1] * nb[0]};
        double size = Math.sqrt(along[0] * along[0] + along[1] * along[1] + along[2] * along[2]);
        if (size < 1e-6) return false;
        for (int axis = 0; axis < 3; axis++) along[axis] /= size;
        double[] one = cut(a, b, nb, along, least), two = one == null ? null : cut(b, a, na, along, least);
        return two != null && Math.min(one[1], two[1]) - Math.max(one[0], two[0]) > least;
    }

    /** From where to where the plane of the other triangle cuts this one, along the line that both planes share; null when it does not clearly. */
    private static double[] cut(float[] t, float[] other, double[] normal, double[] along, double least) {
        double[] off = new double[3], at = new double[3];
        double low = 0d, high = 0d;
        for (int corner = 0; corner < 3; corner++) {
            for (int axis = 0; axis < 3; axis++) {
                double from = (double) t[corner * 3 + axis] - other[axis];
                off[corner] += from * normal[axis];
                at[corner] += from * along[axis];
            }
            low = Math.min(low, off[corner]);
            high = Math.max(high, off[corner]);
        }
        if (low > -least || high < least) return null;
        double[] range = {Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY};
        for (int corner = 0; corner < 3; corner++) {
            int next = (corner + 1) % 3;
            if (off[corner] > 0d == off[next] > 0d) continue;
            double spot = at[corner] + (at[next] - at[corner]) * off[corner] / (off[corner] - off[next]);
            range[0] = Math.min(range[0], spot);
            range[1] = Math.max(range[1], spot);
        }
        // Measured from a corner of the other triangle so far.
        double origin = other[0] * along[0] + other[1] * along[1] + other[2] * along[2];
        range[0] += origin;
        range[1] += origin;
        return range;
    }

    private static double longest(float[] t) {
        double most = 0d;
        for (int corner = 0; corner < 3; corner++) {
            double sum = 0d;
            for (int axis = 0; axis < 3; axis++) { double gap = (double) t[corner * 3 + axis] - t[(corner + 1) % 3 * 3 + axis]; sum += gap * gap; }
            most = Math.max(most, sum);
        }
        return Math.sqrt(most);
    }

    private static double[] normal(float[] t) {
        double ux = (double) t[3] - t[0], uy = (double) t[4] - t[1], uz = (double) t[5] - t[2], vx = (double) t[6] - t[0], vy = (double) t[7] - t[1], vz = (double) t[8] - t[2];
        double x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, size = Math.sqrt(x * x + y * y + z * z);
        return size > 0d ? new double[]{x / size, y / size, z / size} : null;
    }
}
