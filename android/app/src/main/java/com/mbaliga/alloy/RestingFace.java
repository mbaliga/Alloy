package com.mbaliga.alloy;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Random;

/**
 * Finds the face a model rests on best. A model can only stand on its convex hull, so that is where the faces are looked for: the ones
 * inside a hollow or behind a rim never touch the bed, and feet that touch it together are one face.
 */
final class RestingFace {
    /** Corners this close to the bed count as touching it. */
    private static final double TOUCH_MM = 0.01;
    private static final double SAME_DIRECTION = Math.cos(Math.toRadians(1));
    private static final int MAX_CANDIDATES = 256;

    private final float[] vertices;
    private final int[] triangles;
    private ArrayList<Facet> hull;
    /** The model's corners that are on its hull. */
    private int[] corners;

    private RestingFace(float[] vertices, int[] triangles) { this.vertices = vertices; this.triangles = triangles; }

    /** The direction that has to point down, as x y z of length one; null when the model has no volume. */
    static double[] find(float[] vertices, int[] triangles) { return new RestingFace(vertices, triangles).best(); }

    private double[] best() {
        hull = hull();
        if (hull == null) return null;
        boolean[] seen = new boolean[vertices.length / 3];
        int count = 0;
        for (Facet facet : hull) for (int corner : facet.corners) if (!seen[corner]) { seen[corner] = true; count++; }
        corners = new int[count];
        count = 0;
        for (int vertex = 0; vertex < seen.length; vertex++) if (seen[vertex]) corners[count++] = vertex;
        double[] centre = centreOfMass();

        ArrayList<Contact> contacts = new ArrayList<>();
        ArrayList<Facet> facets = new ArrayList<>(hull);
        facets.sort((first, second) -> Double.compare(second.area, first.area));
        for (Facet facet : facets) {
            if (contacts.size() == MAX_CANDIDATES) break;
            boolean known = false;
            for (Contact contact : contacts) if (contact.holds(facet)) { known = true; break; }
            if (!known) contacts.add(new Contact(facet));
        }
        contacts.sort((first, second) -> Double.compare(second.footprint, first.footprint));
        Contact best = null;
        for (boolean stable : new boolean[]{true, false}) {
            double bestScore = 0;
            for (Contact contact : contacts) {
                if (contact.footprint * 1.5 < bestScore * 0.999) break;
                if (stable && !contact.under(centre)) continue;
                // The outline of what touches decides; between the bottom of an open box and its rim, the side that really lies on the bed.
                double score = contact.footprint + 0.5 * touching(contact);
                // Equal faces: leave the model the way it stands.
                boolean equal = best != null && Math.abs(score - bestScore) <= bestScore * 0.001;
                if (best == null || (equal ? contact.nz < best.nz - 1e-6 : score > bestScore)) { best = contact; bestScore = Math.max(score, bestScore); }
            }
            if (best != null) return new double[]{best.nx, best.ny, best.nz};
        }
        return null;
    }

    /** The area of the model's own faces that lie on the bed. */
    private double touching(Contact contact) {
        double area = 0;
        for (int triangle = 0; triangle < triangles.length; triangle += 3) {
            int a = triangles[triangle], b = triangles[triangle + 1], c = triangles[triangle + 2];
            if (contact.above(a) > TOUCH_MM || contact.above(b) > TOUCH_MM || contact.above(c) > TOUCH_MM) continue;
            double[] normal = cross(a, b, c);
            double length = length(normal);
            if (length > 0 && Math.abs(normal[0] * contact.nx + normal[1] * contact.ny + normal[2] * contact.nz) >= length * SAME_DIRECTION) area += length / 2;
        }
        return area;
    }

    /** Of the volume the triangles enclose, or of the hull when they enclose none. */
    private double[] centreOfMass() {
        double[] own = centre(null), whole = centre(hull);
        double[] used = Math.abs(own[3]) > Math.abs(whole[3]) * 0.001 && Math.abs(own[3]) <= Math.abs(whole[3]) * 1.001 ? own : whole;
        return new double[]{used[0] / used[3], used[1] / used[3], used[2] / used[3]};
    }

    private double[] centre(ArrayList<Facet> facets) {
        double[] sum = new double[4];
        int count = facets == null ? triangles.length / 3 : facets.size();
        double ox = vertices[corners[0] * 3], oy = vertices[corners[0] * 3 + 1], oz = vertices[corners[0] * 3 + 2];
        for (int index = 0; index < count; index++) {
            int a, b, c;
            if (facets == null) { a = triangles[index * 3]; b = triangles[index * 3 + 1]; c = triangles[index * 3 + 2]; }
            else { int[] of = facets.get(index).corners; a = of[0]; b = of[1]; c = of[2]; }
            double[] normal = cross(a, b, c);
            a *= 3; b *= 3; c *= 3;
            double volume = (vertices[a] - ox) * normal[0] + (vertices[a + 1] - oy) * normal[1] + (vertices[a + 2] - oz) * normal[2];
            sum[0] += volume * (ox + vertices[a] + vertices[b] + (double) vertices[c]) / 4;
            sum[1] += volume * (oy + vertices[a + 1] + vertices[b + 1] + (double) vertices[c + 1]) / 4;
            sum[2] += volume * (oz + vertices[a + 2] + vertices[b + 2] + (double) vertices[c + 2]) / 4;
            sum[3] += volume;
        }
        return sum;
    }

    private double[] cross(int a, int b, int c) {
        a *= 3; b *= 3; c *= 3;
        double ux = (double) vertices[b] - vertices[a], uy = (double) vertices[b + 1] - vertices[a + 1], uz = (double) vertices[b + 2] - vertices[a + 2];
        double vx = (double) vertices[c] - vertices[a], vy = (double) vertices[c + 1] - vertices[a + 1], vz = (double) vertices[c + 2] - vertices[a + 2];
        return new double[]{uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx};
    }

    private static double length(double[] value) { return Math.sqrt(value[0] * value[0] + value[1] * value[1] + value[2] * value[2]); }

    /** Everything that touches the bed when one side of the hull lies on it. */
    private final class Contact {
        double nx, ny, nz, level;
        /** The outline of what touches, on the bed. */
        private double[][] outline;
        double footprint;
        private final double[] u = new double[3], v = new double[3];

        Contact(Facet facet) {
            lookAlong(facet.nx, facet.ny, facet.nz);
            // One narrow triangle of a flat side is a poor measure of its direction; all of its triangles together are a good one.
            double sumX = 0, sumY = 0, sumZ = 0;
            for (Facet other : hull) if (holds(other)) {
                sumX += other.nx * other.area; sumY += other.ny * other.area; sumZ += other.nz * other.area;
            }
            double length = Math.sqrt(sumX * sumX + sumY * sumY + sumZ * sumZ);
            if (length > 0) lookAlong(sumX / length, sumY / length, sumZ / length);
            ArrayList<double[]> points = new ArrayList<>();
            boolean alongX = Math.abs(nx) < 0.7;
            double sx = alongX ? 1 : 0, sy = alongX ? 0 : 1, dot = sx * nx + sy * ny;
            double lengthU = Math.sqrt(1 - dot * dot);
            u[0] = (sx - dot * nx) / lengthU; u[1] = (sy - dot * ny) / lengthU; u[2] = -dot * nz / lengthU;
            v[0] = ny * u[2] - nz * u[1]; v[1] = nz * u[0] - nx * u[2]; v[2] = nx * u[1] - ny * u[0];
            for (int corner : corners) if (above(corner) <= TOUCH_MM)
                points.add(flat(vertices[corner * 3], vertices[corner * 3 + 1], vertices[corner * 3 + 2]));
            outline = around(points);
            for (int index = 0; index < outline.length; index++) {
                double[] from = outline[index], to = outline[(index + 1) % outline.length];
                footprint += ((from[0] - outline[0][0]) * (to[1] - outline[0][1]) - (to[0] - outline[0][0]) * (from[1] - outline[0][1])) / 2;
            }
        }

        private void lookAlong(double x, double y, double z) {
            nx = x; ny = y; nz = z;
            level = Double.NEGATIVE_INFINITY;
            for (int corner : corners) level = Math.max(level, along(corner));
        }

        private double along(int corner) { return vertices[corner * 3] * nx + vertices[corner * 3 + 1] * ny + vertices[corner * 3 + 2] * nz; }
        double above(int corner) { return level - along(corner); }
        private double[] flat(double x, double y, double z) { return new double[]{x * u[0] + y * u[1] + z * u[2], x * v[0] + y * v[1] + z * v[2]}; }

        boolean holds(Facet facet) {
            return above(facet.corners[0]) <= TOUCH_MM && above(facet.corners[1]) <= TOUCH_MM && above(facet.corners[2]) <= TOUCH_MM;
        }

        /** Whether the weight is over the outline, so the model stays the way it is put down. */
        boolean under(double[] centre) {
            if (outline.length < 3) return false;
            double[] at = flat(centre[0], centre[1], centre[2]);
            for (int index = 0; index < outline.length; index++) {
                double[] from = outline[index], to = outline[(index + 1) % outline.length];
                if ((to[0] - from[0]) * (at[1] - from[1]) - (to[1] - from[1]) * (at[0] - from[0]) < 0) return false;
            }
            return true;
        }
    }

    /** The convex outline of flat points, counter-clockwise. */
    private static double[][] around(ArrayList<double[]> points) {
        points.sort((first, second) -> first[0] != second[0] ? Double.compare(first[0], second[0]) : Double.compare(first[1], second[1]));
        double[][] line = new double[points.size() * 2][];
        int count = 0;
        for (int pass = 0; pass < 2; pass++) {
            int start = count;
            for (int index = 0; index < points.size(); index++) {
                double[] point = points.get(pass == 0 ? index : points.size() - 1 - index);
                while (count >= start + 2 && (line[count - 1][0] - line[count - 2][0]) * (point[1] - line[count - 2][1])
                        - (line[count - 1][1] - line[count - 2][1]) * (point[0] - line[count - 2][0]) <= 0) count--;
                line[count++] = point;
            }
            count--;
        }
        return Arrays.copyOf(line, Math.max(count, 1));
    }

    private static final class Facet {
        final int[] corners;
        final Facet[] neighbours = new Facet[3];
        double nx, ny, nz, level, area;
        int[] outside = new int[8];
        int outsideCount, farthest = -1;
        double farthestDistance;
        boolean gone;
        Facet(int a, int b, int c) { corners = new int[]{a, b, c}; }
    }

    // The hull, built out from four corners: the corner farthest outside a facet replaces every facet it can see.

    private double[] x, y, z;
    private double margin;

    private ArrayList<Facet> hull() {
        int count = vertices.length / 3;
        x = new double[count]; y = new double[count]; z = new double[count];
        double size = 0;
        for (int vertex = 0; vertex < vertices.length; vertex++) size = Math.max(size, Math.abs((double) vertices[vertex] - vertices[vertex % 3]));
        if (!(size > 0)) return null;
        // Corners of one flat side are never exactly level. Moving each by far less than a printer can show settles which are outside.
        margin = Math.max(size * 1e-6, 1e-5);
        Random random = new Random(1);
        for (int vertex = 0; vertex < count; vertex++) {
            // Triangles of an STL file each bring their own copy of a corner; copies move together.
            random.setSeed(Float.floatToIntBits(vertices[vertex * 3]) * 73_856_093L ^ Float.floatToIntBits(vertices[vertex * 3 + 1]) * 19_349_663L
                    ^ Float.floatToIntBits(vertices[vertex * 3 + 2]) * 83_492_791L);
            x[vertex] = vertices[vertex * 3] + (random.nextDouble() - 0.5) * margin * 8;
            y[vertex] = vertices[vertex * 3 + 1] + (random.nextDouble() - 0.5) * margin * 8;
            z[vertex] = vertices[vertex * 3 + 2] + (random.nextDouble() - 0.5) * margin * 8;
        }
        int[] first = simplex(count);
        if (first == null) return null;
        ArrayList<Facet> facets = new ArrayList<>();
        int a = first[0], b = first[1], c = first[2], d = first[3];
        for (int[] face : new int[][]{{a, b, c}, {a, d, b}, {b, d, c}, {c, d, a}}) facets.add(facet(face[0], face[1], face[2]));
        for (Facet facet : facets) for (Facet other : facets) if (facet != other) connect(facet, other);
        for (int vertex = 0; vertex < count; vertex++) assign(vertex, facets);
        ArrayDeque<Facet> open = new ArrayDeque<>(facets);
        while (!open.isEmpty()) {
            Facet facet = open.poll();
            if (facet.gone || facet.outsideCount == 0) continue;
            int eye = facet.farthest;
            ArrayList<Facet> seen = new ArrayList<>();
            ArrayList<Object[]> horizon = new ArrayList<>();
            facet.gone = true;
            seen.add(facet);
            for (int index = 0; index < seen.size(); index++) {
                Facet lit = seen.get(index);
                for (int side = 0; side < 3; side++) {
                    Facet next = lit.neighbours[side];
                    if (next.gone) continue;
                    if (distance(next, eye) > 0) { next.gone = true; seen.add(next); }
                    else horizon.add(new Object[]{lit.corners[side], lit.corners[(side + 1) % 3], next});
                }
            }
            ArrayList<Facet> added = new ArrayList<>(horizon.size());
            java.util.HashMap<Integer, Facet> byFirst = new java.util.HashMap<>();
            for (Object[] edge : horizon) {
                if (((Facet) edge[2]).gone) return null;
                Facet built = facet((Integer) edge[0], (Integer) edge[1], eye);
                connect(built, (Facet) edge[2]);
                connect((Facet) edge[2], built);
                added.add(built);
                if (byFirst.put(built.corners[0], built) != null) return null;
            }
            for (Facet built : added) {
                Facet next = byFirst.get(built.corners[1]);
                if (next == null) return null;
                built.neighbours[1] = next;
                next.neighbours[2] = built;
            }
            for (Facet old : seen) {
                for (int index = 0; index < old.outsideCount; index++) if (old.outside[index] != eye) assign(old.outside[index], added);
                old.outside = null;
            }
            facets.addAll(added);
            for (Facet built : added) if (built.outsideCount > 0) open.add(built);
        }
        ArrayList<Facet> result = new ArrayList<>();
        for (Facet facet : facets) if (!facet.gone) result.add(facet);
        x = y = z = null;
        return result;
    }

    /** Four corners that span a volume, the first three counter-clockwise from outside; null when the model is flat. */
    private int[] simplex(int count) {
        int a = 0, b = 0, c = -1, d = -1;
        for (int vertex = 0; vertex < count; vertex++) if (x[vertex] < x[a]) a = vertex;
        double farthest = 0;
        for (int vertex = 0; vertex < count; vertex++) {
            double far = square(x[vertex] - x[a]) + square(y[vertex] - y[a]) + square(z[vertex] - z[a]);
            if (far > farthest) { farthest = far; b = vertex; }
        }
        if (farthest <= square(margin * 100)) return null;
        double ux = x[b] - x[a], uy = y[b] - y[a], uz = z[b] - z[a], length = Math.sqrt(farthest);
        farthest = 0;
        for (int vertex = 0; vertex < count; vertex++) {
            double vx = x[vertex] - x[a], vy = y[vertex] - y[a], vz = z[vertex] - z[a];
            double far = Math.sqrt(square(uy * vz - uz * vy) + square(uz * vx - ux * vz) + square(ux * vy - uy * vx)) / length;
            if (far > farthest) { farthest = far; c = vertex; }
        }
        if (farthest <= margin * 100) return null;
        Facet base = facet(a, b, c);
        farthest = 0;
        for (int vertex = 0; vertex < count; vertex++) {
            double far = Math.abs(distance(base, vertex));
            if (far > farthest) { farthest = far; d = vertex; }
        }
        if (farthest <= margin * 20) return null;
        return distance(base, d) > 0 ? new int[]{a, c, b, d} : new int[]{a, b, c, d};
    }

    private static double square(double value) { return value * value; }

    private Facet facet(int a, int b, int c) {
        Facet facet = new Facet(a, b, c);
        double ux = x[b] - x[a], uy = y[b] - y[a], uz = z[b] - z[a], vx = x[c] - x[a], vy = y[c] - y[a], vz = z[c] - z[a];
        double nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, length = Math.sqrt(nx * nx + ny * ny + nz * nz);
        facet.area = length / 2;
        if (length > 0) { facet.nx = nx / length; facet.ny = ny / length; facet.nz = nz / length; }
        facet.level = facet.nx * x[a] + facet.ny * y[a] + facet.nz * z[a];
        return facet;
    }

    private double distance(Facet facet, int vertex) { return facet.nx * x[vertex] + facet.ny * y[vertex] + facet.nz * z[vertex] - facet.level; }

    private static void connect(Facet facet, Facet other) {
        for (int side = 0; side < 3; side++) for (int back = 0; back < 3; back++)
            if (facet.corners[side] == other.corners[(back + 1) % 3] && facet.corners[(side + 1) % 3] == other.corners[back]) facet.neighbours[side] = other;
    }

    private void assign(int vertex, ArrayList<Facet> facets) {
        for (Facet facet : facets) {
            double distance = distance(facet, vertex);
            if (distance <= margin) continue;
            if (facet.outsideCount == facet.outside.length) facet.outside = Arrays.copyOf(facet.outside, facet.outsideCount * 2);
            facet.outside[facet.outsideCount++] = vertex;
            if (distance > facet.farthestDistance) { facet.farthestDistance = distance; facet.farthest = vertex; }
            return;
        }
    }
}
