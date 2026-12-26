package com.mbaliga.alloy;

import java.util.HashMap;

/** Which triangles of a mesh face the wrong way because the body they belong to was saved inside out. */
final class FaceDirections {
    /** Above this many triangles bodies are not told apart; each part of the model is judged as one. */
    private static final int MAX_TRIANGLES = 250_000;
    /** An open body has no volume, but one that encloses this much of its box faces one way all the same. */
    private static final double CLEARLY = 0.1;

    private FaceDirections() { }

    /** The model with every body facing outwards and every hollow and cut inwards; the model itself when it already is that way. */
    static MeshModel outwards(MeshModel mesh) {
        boolean[] turned = turned(mesh);
        return turned == null ? mesh : mesh.turned(turned);
    }

    /** One entry for each triangle, or null when all face the right way. */
    static boolean[] turned(MeshModel mesh) {
        int count = mesh.triangles.length / 3;
        boolean[] turned = null;
        if (count > MAX_TRIANGLES) {
            for (MeshModel.Part part : mesh.parts) turned = turnAsOne(mesh, part.triangleStart, part.triangleCount, turned);
            return turned;
        }
        int[][] bodies = bodies(mesh, count);
        // With so many bodies nothing tells the pores of a sponge from grains of sand, so they stay as they are to each other.
        if (bodies.length > ShellNesting.MAX_SHELLS) return turnAsOne(mesh, 0, count, null);
        boolean any = false;
        for (int index = 0; index < bodies.length && !any; index++) any = facesInwards(mesh, bodies[index]);
        // A hollow in a solid that is itself inside out faces outwards, but then the solid does not.
        if (!any) return null;
        ShellNesting nesting = new ShellNesting(mesh.vertices, mesh.triangles, bodies);
        for (int index = 0; index < bodies.length; index++) if (wrong(mesh, nesting, bodies, index)) turned = turn(turned, count, bodies[index]);
        return turned;
    }

    private static boolean[] turnAsOne(MeshModel mesh, int start, int length, boolean[] turned) {
        int[] body = new int[length];
        for (int item = 0; item < length; item++) body[item] = start + item;
        return volume(mesh, body) < 0 ? turn(turned, mesh.triangles.length / 3, body) : turned;
    }

    private static boolean wrong(MeshModel mesh, ShellNesting nesting, int[][] bodies, int index) {
        if (nesting.isClosed(index)) return nesting.insideOut(index) != (nesting.isVoid(index) || nesting.isCut(index));
        // A body with a gap in it that lies within another may be a hollow of that one, so the two stay as they are to each other.
        int outer = nesting.boxAround(index);
        return outer >= 0 ? wrong(mesh, nesting, bodies, outer) : facesInwards(mesh, bodies[index]);
    }

    private static boolean[] turn(boolean[] turned, int count, int[] body) {
        boolean[] result = turned == null ? new boolean[count] : turned;
        for (int triangle : body) result[triangle] = true;
        return result;
    }

    private static boolean facesInwards(MeshModel mesh, int[] body) {
        double share = volume(mesh, body);
        // A thin body fills little of its box, so what is left open there is asked once more.
        return share < -CLEARLY || share < 0 && new ShellNesting(mesh.vertices, mesh.triangles, new int[][]{body}).isClosed(0);
    }

    /** The volume a body encloses as a share of its box, seen from the middle of that so that a hole matters little. Negative is inside out. */
    private static double volume(MeshModel mesh, int[] body) {
        double[] low = {Double.MAX_VALUE, Double.MAX_VALUE, Double.MAX_VALUE}, high = {-Double.MAX_VALUE, -Double.MAX_VALUE, -Double.MAX_VALUE};
        for (int triangle : body) for (int corner = 0; corner < 3; corner++) for (int axis = 0; axis < 3; axis++) {
            float value = mesh.vertices[mesh.triangles[triangle * 3 + corner] * 3 + axis];
            low[axis] = Math.min(low[axis], value);
            high[axis] = Math.max(high[axis], value);
        }
        double[] at = new double[9];
        double volume = 0;
        for (int triangle : body) {
            for (int corner = 0; corner < 3; corner++) for (int axis = 0; axis < 3; axis++)
                at[corner * 3 + axis] = mesh.vertices[mesh.triangles[triangle * 3 + corner] * 3 + axis] - (low[axis] + high[axis]) / 2;
            volume += at[0] * (at[4] * at[8] - at[5] * at[7]) - at[1] * (at[3] * at[8] - at[5] * at[6]) + at[2] * (at[3] * at[7] - at[4] * at[6]);
        }
        double box = (high[0] - low[0]) * (high[1] - low[1]) * (high[2] - low[2]);
        return box <= 0 ? 0 : volume / 6 / box;
    }

    /** The triangles of each body: those that share corners. */
    private static int[][] bodies(MeshModel mesh, int count) {
        int[] parent = new int[count];
        for (int index = 0; index < count; index++) parent[index] = index;
        HashMap<MeshModel.VertexKey, Integer> owners = new HashMap<>();
        for (int triangle = 0; triangle < count; triangle++) for (int corner = 0; corner < 3; corner++) {
            int offset = mesh.triangles[triangle * 3 + corner] * 3;
            Integer owner = owners.putIfAbsent(new MeshModel.VertexKey(mesh.vertices[offset], mesh.vertices[offset + 1], mesh.vertices[offset + 2]), triangle);
            if (owner == null) continue;
            int first = root(parent, owner), second = root(parent, triangle);
            // The lower number leads, so bodies keep the order of the file.
            if (first < second) parent[second] = first; else parent[first] = second;
        }
        int[] sizes = new int[count], numbers = new int[count];
        int bodies = 0;
        for (int triangle = 0; triangle < count; triangle++) {
            int root = root(parent, triangle);
            if (sizes[root]++ == 0) numbers[root] = bodies++;
        }
        int[][] result = new int[bodies][];
        int[] filled = new int[bodies];
        for (int triangle = 0; triangle < count; triangle++) {
            int root = root(parent, triangle), body = numbers[root];
            if (result[body] == null) result[body] = new int[sizes[root]];
            result[body][filled[body]++] = triangle;
        }
        return result;
    }

    private static int root(int[] parent, int value) {
        while (parent[value] != value) value = parent[value] = parent[parent[value]];
        return value;
    }
}
