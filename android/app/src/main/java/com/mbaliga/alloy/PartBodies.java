package com.mbaliga.alloy;

import java.util.Arrays;

/**
 * Which parts of a model are one solid. Many programs write a solid of several materials as several parts, each only a piece of the
 * skin: such a part is open where the next one goes on, and apart from each other they hold nothing. Two whole solids that touch, even
 * with a side in common, stay two.
 */
final class PartBodies {
    private PartBodies() { }

    /** For each part the first part of its solid. */
    static int[] of(MeshModel mesh) {
        int[] body = new int[mesh.parts.length];
        for (int part = 0; part < body.length; part++) body[part] = part;
        if (body.length < 2) return body;
        int[] points = points(mesh);
        long[][] open = new long[body.length][];
        int total = 0;
        for (int part = 0; part < body.length; part++) total += (open[part] = openEdges(mesh.parts[part], points)).length;
        // An edge that is open in two parts is where one goes on as the other.
        long[] all = new long[total];
        int filled = 0;
        for (long[] edges : open) { System.arraycopy(edges, 0, all, filled, edges.length); filled += edges.length; }
        Arrays.sort(all);
        boolean any = false;
        for (int index = 1; index < all.length && !any; index++) any = all[index] == all[index - 1];
        if (!any) return body;
        int[] first = new int[all.length];
        Arrays.fill(first, -1);
        for (int part = 0; part < open.length; part++) for (long edge : open[part]) {
            int at = Arrays.binarySearch(all, edge);
            while (at > 0 && all[at - 1] == edge) at--;
            if (first[at] < 0) first[at] = part;
            else if (body[first[at]] != body[part]) join(body, first[at], part);
        }
        return body;
    }

    static int pieces(int[] body, int part) {
        int count = 0;
        for (int other : body) if (other == body[part]) count++;
        return count;
    }

    private static void join(int[] body, int one, int other) {
        int keep = Math.min(body[one], body[other]), change = Math.max(body[one], body[other]);
        for (int part = 0; part < body.length; part++) if (body[part] == change) body[part] = keep;
    }

    private static long edge(int a, int b) { return (long) Math.min(a, b) << 32 | Math.max(a, b); }

    /** The edges that only one triangle of the part has, in order. */
    private static long[] openEdges(MeshModel.Part part, int[] points) {
        long[] edges = new long[part.triangleCount * 3];
        int count = 0;
        for (int first = part.triangleStart * 3; first < (part.triangleStart + part.triangleCount) * 3; first += 3) for (int side = 0; side < 3; side++) {
            int from = points[first + side], to = points[first + (side + 1) % 3];
            if (from != to) edges[count++] = edge(from, to);
        }
        Arrays.sort(edges, 0, count);
        int open = 0;
        for (int index = 0; index < count; index++) {
            int next = index + 1;
            while (next < count && edges[next] == edges[index]) next++;
            if (next == index + 1) edges[open++] = edges[index];
            index = next - 1;
        }
        return Arrays.copyOf(edges, open);
    }

    /** A number for the place of each corner, the same for corners in the same place. */
    private static int[] points(MeshModel mesh) {
        int size = Integer.highestOneBit(Math.max(4, mesh.vertices.length / 3)) * 4;
        int[] table = new int[size], place = new int[mesh.vertices.length / 3];
        for (int vertex = 0; vertex < place.length; vertex++) {
            int hash = 0;
            // A zero may have a sign, and is the same place.
            for (int axis = 0; axis < 3; axis++) hash = hash * 0x01000193 + Float.floatToIntBits(mesh.vertices[vertex * 3 + axis] + 0f);
            hash ^= hash >>> 15;
            int slot = hash * 0x9E3779B9 >>> 7 & size - 1;
            while (table[slot] != 0 && !same(mesh.vertices, table[slot] - 1, vertex)) slot = slot + 1 & size - 1;
            if (table[slot] == 0) table[slot] = vertex + 1;
            place[vertex] = table[slot] - 1;
        }
        int[] points = new int[mesh.triangles.length];
        for (int corner = 0; corner < points.length; corner++) points[corner] = place[mesh.triangles[corner]];
        return points;
    }

    private static boolean same(float[] vertices, int a, int b) {
        for (int axis = 0; axis < 3; axis++) if (vertices[a * 3 + axis] != vertices[b * 3 + axis]) return false;
        return true;
    }
}
