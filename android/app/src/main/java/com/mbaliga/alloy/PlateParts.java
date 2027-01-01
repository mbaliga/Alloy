package com.mbaliga.alloy;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;

/** One plate with a model more, or with a part less. What is there already keeps its shape, its names and its places to each other. */
final class PlateParts {
    private PlateParts() { }

    /** Both side by side, as they will be printed. */
    static MeshModel with(String name, MeshModel there, MeshModel added, float bedWidth) throws IOException {
        MeshModel together = MeshModel.combine(name, new ArrayList<>(Arrays.asList(there, added)), null, bedWidth);
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        HashSet<String> used = new HashSet<>();
        for (int index = 0; index < together.parts.length; index++) {
            MeshModel from = index < there.parts.length ? there : added;
            String wanted = from == added && added.parts.length == 1 ? added.displayName : from.parts[from == there ? index : index - there.parts.length].name, free = wanted;
            for (int number = 2; !used.add(free); number++) free = wanted + " " + number;
            parts.add(new MeshModel.Part(free, together.parts[index].triangleStart, together.parts[index].triangleCount));
        }
        return MeshModel.generated(name, together.vertices, together.triangles, parts);
    }

    static MeshModel without(String name, MeshModel model, int part) throws IOException {
        if (model.parts.length < 2) throw new IOException("It is the only part on the plate");
        int[] places = new int[model.vertices.length / 3];
        float[] vertices = new float[model.vertices.length];
        int[] triangles = new int[model.triangles.length - 3 * model.parts[part].triangleCount];
        int corners = 0, at = 0;
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        for (int index = 0; index < model.parts.length; index++) {
            if (index == part) continue;
            MeshModel.Part each = model.parts[index];
            parts.add(new MeshModel.Part(each.name, at / 3, each.triangleCount));
            for (int corner = 3 * each.triangleStart; corner < 3 * (each.triangleStart + each.triangleCount); corner++) {
                int vertex = model.triangles[corner];
                if (places[vertex] == 0) {
                    System.arraycopy(model.vertices, 3 * vertex, vertices, 3 * corners, 3);
                    places[vertex] = ++corners;
                }
                triangles[at++] = places[vertex] - 1;
            }
        }
        return MeshModel.generated(name, Arrays.copyOf(vertices, 3 * corners), triangles, parts);
    }
}
