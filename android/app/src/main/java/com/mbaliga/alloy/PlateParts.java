package com.mbaliga.alloy;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;

/** One plate with a model more, or with a part less. What is there already keeps its shape, its names and its places to each other. */
final class PlateParts {
    private PlateParts() { }

    /** Room between two parts, as between files that are opened together. */
    private static final float GAP_MM = 5f;

    /**
     * Where one more model has room beside the parts that are there, all of which stay where they are: { from the left and from the front of
     * those parts, and 1 when it has to be turned by a quarter }. It fills the rows that are there before it begins another. Null when
     * there is no room, or only where the printer keeps the plate free and nothing stands there yet.
     */
    static float[] room(MeshModel there, MeshModel added, float bedX, float bedY, NoPrintArea noPrint) {
        float width = added.maxX - added.minX, depth = added.maxY - added.minY;
        float[] place = room(there, width, depth, bedX, bedY, noPrint);
        if (place == null && width != depth) place = room(there, depth, width, bedX, bedY, noPrint);
        else if (place != null) return new float[]{place[0], place[1], 0f};
        return place == null ? null : new float[]{place[0], place[1], 1f};
    }

    private static float[] room(MeshModel there, float width, float depth, float bedX, float bedY, NoPrintArea noPrint) {
        // Hundreds of pieces are one thing with pieces, and no gap in it is worth the time.
        final int count = there.parts.length > PlateStore.MAX_MODELS ? 1 : there.parts.length;
        float[][] boxes = new float[count + 1][];
        // To the right and behind first, as files are laid out that are opened together.
        java.util.Comparator<Float> order = java.util.Comparator.<Float, Boolean>comparing(at -> at < 0f).thenComparing(at -> Math.abs(at));
        java.util.TreeSet<Float> across = new java.util.TreeSet<>(order), along = new java.util.TreeSet<>(order);
        float right = there.maxX - there.minX, back = there.maxY - there.minY;
        across.add(0f); along.add(0f);
        for (int part = 0; part < count; part++) {
            MeshModel.PartBounds at = there.partBounds(part);
            float[] box = boxes[part] = count < there.parts.length ? new float[]{0f, 0f, right, back}
                    : new float[]{at.minX - there.minX, at.minY - there.minY, at.maxX - there.minX, at.maxY - there.minY};
            across.add(box[0]); across.add(box[2] + GAP_MM); across.add(box[0] - GAP_MM - width);
            along.add(box[1]); along.add(box[3] + GAP_MM); along.add(box[1] - GAP_MM - depth);
        }
        boolean covered = covers(noPrint, boxes, count, 0f, 0f, right, back, bedX, bedY);
        float[] best = null;
        float shallowest = Float.POSITIVE_INFINITY, narrowest = Float.POSITIVE_INFINITY;
        for (float y : along) for (float x : across) {
            float left = Math.min(0f, x), front = Math.min(0f, y), wide = Math.max(right, x + width) - left, deep = Math.max(back, y + depth) - front;
            if (wide > bedX || deep > bedY || deep > shallowest + 0.001f || deep > shallowest - 0.001f && wide >= narrowest - 0.001f) continue;
            boolean taken = false;
            for (int part = 0; part < count && !taken; part++)
                taken = x < boxes[part][2] + GAP_MM - 0.001f && boxes[part][0] < x + width + GAP_MM - 0.001f
                        && y < boxes[part][3] + GAP_MM - 0.001f && boxes[part][1] < y + depth + GAP_MM - 0.001f;
            if (taken) continue;
            boxes[count] = new float[]{x, y, x + width, y + depth};
            if (!covered && covers(noPrint, boxes, boxes.length, left, front, left + wide, front + deep, bedX, bedY)) continue;
            best = new float[]{x, y};
            shallowest = deep;
            narrowest = wide;
        }
        return best;
    }

    /** Whether parts, with the middle of them all on the middle of the plate, come over the area that the printer keeps free. */
    private static boolean covers(NoPrintArea noPrint, float[][] boxes, int count, float left, float front, float right, float back, float bedX, float bedY) {
        if (noPrint.isEmpty()) return false;
        float x = (bedX - left - right) / 2f, y = (bedY - front - back) / 2f;
        for (int part = 0; part < count; part++) if (noPrint.under(boxes[part][0] + x, boxes[part][1] + y, boxes[part][2] + x, boxes[part][3] + y)) return true;
        return false;
    }

    /** Both as they will be printed, the new one on the place that {@link #room} found. */
    static MeshModel with(String name, MeshModel there, MeshModel added, float[] place) throws IOException {
        MeshModel joining = place[2] == 0f ? added : added.transformed(added.displayName, 1f, 90f, 0f, 0f);
        MeshModel together = MeshModel.combine(name, new ArrayList<>(Arrays.asList(there, joining)), null, 5_000f);
        float[] vertices = together.vertices.clone();
        float left = Float.POSITIVE_INFINITY, front = Float.POSITIVE_INFINITY;
        for (int at = there.vertices.length; at < vertices.length; at += 3) {
            left = Math.min(left, vertices[at]);
            front = Math.min(front, vertices[at + 1]);
        }
        for (int at = there.vertices.length; at < vertices.length; at += 3) {
            vertices[at] += place[0] - left;
            vertices[at + 1] += place[1] - front;
        }
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        HashSet<String> used = new HashSet<>();
        for (int index = 0; index < together.parts.length; index++) {
            MeshModel from = index < there.parts.length ? there : added;
            String wanted = from == added && added.parts.length == 1 ? added.displayName : from.parts[from == there ? index : index - there.parts.length].name, free = wanted;
            for (int number = 2; !used.add(free); number++) free = wanted + " " + number;
            parts.add(new MeshModel.Part(free, together.parts[index].triangleStart, together.parts[index].triangleCount));
        }
        return MeshModel.generated(name, vertices, together.triangles, parts);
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
