package com.mbaliga.alloy;

/** Whether two triangles come within a distance of each other. Each is nine numbers, corner by corner. */
final class TriangleDistance {
    private TriangleDistance() { }

    static boolean within(float[] a, float[] b, float distance) {
        double most = (double) distance * distance;
        for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) if (edges(a, i, b, j) <= most) return true;
        for (int i = 0; i < 3; i++) if (corner(a, i, b, most) || corner(b, i, a, most)) return true;
        // Edges that pass through the middle of the other triangle.
        for (int i = 0; i < 3; i++) if (pierces(a, i, b) || pierces(b, i, a)) return true;
        return false;
    }

    private static double[] between(float[] from, int i, float[] to, int j) {
        return new double[]{to[j * 3] - from[i * 3], to[j * 3 + 1] - from[i * 3 + 1], to[j * 3 + 2] - from[i * 3 + 2]};
    }

    private static double dot(double[] a, double[] b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

    private static double[] cross(double[] a, double[] b) {
        return new double[]{a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]};
    }

    private static double clamp(double value) { return Math.max(0d, Math.min(1d, value)); }

    /** Squared distance between two edges. */
    private static double edges(float[] a, int i, float[] b, int j) {
        double[] u = between(a, i, a, (i + 1) % 3), v = between(b, j, b, (j + 1) % 3), w = between(b, j, a, i);
        double uu = dot(u, u), vv = dot(v, v), uv = dot(u, v), uw = dot(u, w), vw = dot(v, w), area = uu * vv - uv * uv;
        double s = area > 1e-12 * uu * vv ? clamp((uv * vw - uw * vv) / area) : 0d;
        double t = vv > 0d ? clamp((uv * s + vw) / vv) : 0d;
        s = uu > 0d ? clamp((uv * t - uw) / uu) : 0d;
        double sum = 0d;
        for (int axis = 0; axis < 3; axis++) { double gap = w[axis] + s * u[axis] - t * v[axis]; sum += gap * gap; }
        return sum;
    }

    /** Whether a corner lies over the inside of the other triangle, close enough. */
    private static boolean corner(float[] of, int i, float[] triangle, double most) {
        double[] normal = cross(between(triangle, 0, triangle, 1), between(triangle, 0, triangle, 2));
        double size = dot(normal, normal), height = dot(between(triangle, 0, of, i), normal);
        return size > 0d && height * height <= most * size && inside(between(triangle, 0, of, i), triangle, normal);
    }

    private static boolean pierces(float[] of, int i, float[] triangle) {
        double[] normal = cross(between(triangle, 0, triangle, 1), between(triangle, 0, triangle, 2));
        double[] from = between(triangle, 0, of, i), to = between(triangle, 0, of, (i + 1) % 3);
        double start = dot(from, normal), end = dot(to, normal);
        if (start == end || start > 0d == end > 0d) return false;
        double t = start / (start - end);
        return inside(new double[]{from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t}, triangle, normal);
    }

    /** The point is measured from the triangle's first corner. */
    private static boolean inside(double[] point, float[] triangle, double[] normal) {
        for (int edge = 0; edge < 3; edge++) {
            double[] start = between(triangle, 0, triangle, edge);
            double[] to = {point[0] - start[0], point[1] - start[1], point[2] - start[2]};
            if (dot(cross(between(triangle, edge, triangle, (edge + 1) % 3), to), normal) < 0d) return false;
        }
        return true;
    }
}
