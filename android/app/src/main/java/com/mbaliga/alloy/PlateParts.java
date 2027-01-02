package com.mbaliga.alloy;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;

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
        return rooms(there, java.util.Collections.singletonList(added), bedX, bedY, noPrint).get(0);
    }

    /** As above for several models, each beside those before it: what has no room is null, and the next one is tried all the same. */
    static ArrayList<float[]> rooms(MeshModel there, List<MeshModel> added, float bedX, float bedY, NoPrintArea noPrint) {
        ArrayList<float[]> boxes = new ArrayList<>(), places = new ArrayList<>();
        float right = there.maxX - there.minX, back = there.maxY - there.minY;
        // Hundreds of pieces are one thing with pieces, and no gap in it is worth the time.
        if (there.parts.length > PlateStore.MAX_MODELS) boxes.add(new float[]{0f, 0f, right, back});
        else for (int part = 0; part < there.parts.length; part++) {
            MeshModel.PartBounds at = there.partBounds(part);
            boxes.add(new float[]{at.minX - there.minX, at.minY - there.minY, at.maxX - there.minX, at.maxY - there.minY});
        }
        for (MeshModel next : added) {
            float width = next.maxX - next.minX, depth = next.maxY - next.minY;
            float[] place = room(boxes, right, back, width, depth, bedX, bedY, noPrint);
            boolean turned = place == null && width != depth;
            if (turned) place = room(boxes, right, back, depth, width, bedX, bedY, noPrint);
            places.add(place == null ? null : new float[]{place[0], place[1], turned ? 1f : 0f});
            if (place == null) continue;
            float wide = turned ? depth : width, deep = turned ? width : depth, left = Math.min(0f, place[0]), front = Math.min(0f, place[1]);
            boxes.add(new float[]{place[0], place[1], place[0] + wide, place[1] + deep});
            // The next place counts from the corner of them all.
            for (float[] box : boxes) for (int side = 0; side < 4; side++) box[side] -= side % 2 == 0 ? left : front;
            right = Math.max(right, place[0] + wide) - left;
            back = Math.max(back, place[1] + deep) - front;
        }
        return places;
    }

    private static float[] room(ArrayList<float[]> there, float right, float back, float width, float depth, float bedX, float bedY, NoPrintArea noPrint) {
        final int count = there.size();
        float[][] boxes = there.toArray(new float[count + 1][]);
        // To the right and behind first, as files are laid out that are opened together.
        java.util.Comparator<Float> order = java.util.Comparator.<Float, Boolean>comparing(at -> at < 0f).thenComparing(at -> Math.abs(at));
        java.util.TreeSet<Float> across = new java.util.TreeSet<>(order), along = new java.util.TreeSet<>(order);
        across.add(0f); along.add(0f);
        for (int part = 0; part < count; part++) {
            float[] box = boxes[part];
            across.add(box[0]); across.add(box[2] + GAP_MM); across.add(box[0] - GAP_MM - width);
            along.add(box[1]); along.add(box[3] + GAP_MM); along.add(box[1] - GAP_MM - depth);
        }
        boolean covered = covers(noPrint, boxes, count, bedX, bedY);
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
            if (!covered && covers(noPrint, boxes, boxes.length, bedX, bedY)) continue;
            best = new float[]{x, y};
            shallowest = deep;
            narrowest = wide;
        }
        return best;
    }

    /** Whether parts, with the middle of them all on the middle of the plate, come over the area that the printer keeps free. */
    private static boolean covers(NoPrintArea noPrint, float[][] boxes, int count, float bedX, float bedY) {
        ArrayList<double[]> things = new ArrayList<>();
        for (int part = 0; part < count; part++) things.add(new double[]{boxes[part][0], boxes[part][1], boxes[part][2], boxes[part][3]});
        return !noPrint.leaves(things, bedX, bedY, true);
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
            boolean old = index < there.parts.length;
            String own = old ? there.parts[index].name : added.parts[index - there.parts.length].name;
            // Files that are opened together are told apart the same way.
            String wanted = old || added.parts.length > 1 && own.startsWith(added.displayName) ? own : added.parts.length == 1 ? added.displayName : added.displayName + " · " + own, free = wanted;
            for (int number = 2; !used.add(free); number++) free = wanted + " " + number;
            parts.add(new MeshModel.Part(free, together.parts[index].triangleStart, together.parts[index].triangleCount));
        }
        return MeshModel.generated(name, vertices, together.triangles, parts);
    }

    /** A body of one part, and that part, under the name it is known by on the plate. */
    static MeshModel named(MeshModel body, String name) throws IOException {
        if (body.parts.length != 1) return body;
        ArrayList<MeshModel.Part> part = new ArrayList<>();
        part.add(new MeshModel.Part(name, 0, body.parts[0].triangleCount));
        return MeshModel.generated(name, body.vertices, body.triangles, part);
    }

    static MeshModel without(String name, MeshModel model, int part) throws IOException {
        if (model.parts.length < 2) throw new IOException("It is the only part on the plate");
        ArrayList<Integer> others = new ArrayList<>();
        for (int index = 0; index < model.parts.length; index++) if (index != part) others.add(index);
        return only(name, model, others);
    }

    /** What a plate with these parts is called: by the first three, so that the plates of a large kit can be told apart. */
    static String called(MeshModel model, List<Integer> chosen) {
        if (chosen.size() == 1) return model.parts[chosen.get(0)].name;
        StringBuilder name = new StringBuilder();
        int shown = chosen.size() == 4 ? 4 : Math.min(3, chosen.size());
        for (int index = 0; index < shown; index++) {
            String part = model.parts[chosen.get(index)].name;
            name.append(index == 0 ? "" : index == chosen.size() - 1 ? " and " : ", ").append(FileNames.withoutEnding(part));
        }
        return chosen.size() == shown ? name.toString() : name + " and " + (chosen.size() - shown) + " more";
    }

    /** The parts with these numbers, where they are. */
    static MeshModel only(String name, MeshModel model, List<Integer> chosen) throws IOException {
        int[] places = new int[model.vertices.length / 3];
        float[] vertices = new float[model.vertices.length];
        int count = 0;
        for (int index : chosen) count += model.parts[index].triangleCount;
        int[] triangles = new int[3 * count];
        int corners = 0, at = 0;
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        for (int index : chosen) {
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
