package com.mbaliga.alloy;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

/**
 * The parts of a model Alloy made itself, written after the triangles of its STL. An STL has no place for them, and reading the solids
 * back out of the triangles gives other parts, in another order, with other names. Every reader stops after the last triangle.
 */
final class StoredParts {
    private static final byte[] MARK = "\nAlloy parts 1\n".getBytes(StandardCharsets.US_ASCII);
    private static final int MAX_BYTES = 1024 * 1024;

    private StoredParts() { }

    static byte[] append(byte[] stl, MeshModel model) throws IOException {
        if (model.parts.length < 2) return stl;
        StringBuilder list = new StringBuilder();
        for (MeshModel.Part part : model.parts) list.append(part.triangleCount).append(' ').append(part.name.replaceAll("[\\r\\n]+", " ")).append('\n');
        byte[] text = list.toString().getBytes(StandardCharsets.UTF_8);
        if (text.length > MAX_BYTES || stl.length + (long) MARK.length + text.length > ModelStore.MAX_MODEL_BYTES) return stl;
        byte[] all = java.util.Arrays.copyOf(stl, stl.length + MARK.length + text.length);
        System.arraycopy(MARK, 0, all, stl.length, MARK.length);
        System.arraycopy(text, 0, all, stl.length + MARK.length, text.length);
        return all;
    }

    /** The parts, or null when there are none or they do not cover the triangles exactly. */
    static ArrayList<MeshModel.Part> read(byte[] stl, int triangles) {
        int from = 84 + triangles * 50;
        if (stl.length <= from + MARK.length || stl.length - from > MARK.length + MAX_BYTES) return null;
        for (int index = 0; index < MARK.length; index++) if (stl[from + index] != MARK[index]) return null;
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        int start = 0;
        from += MARK.length;
        for (String line : new String(stl, from, stl.length - from, StandardCharsets.UTF_8).split("\n")) {
            int space = line.indexOf(' ');
            int count;
            try { count = Integer.parseInt(space < 0 ? line : line.substring(0, space)); } catch (NumberFormatException damaged) { return null; }
            if (count <= 0 || count > triangles - start) return null;
            parts.add(new MeshModel.Part(space < 0 ? "" : line.substring(space + 1), start, count));
            start += count;
        }
        return start == triangles ? parts : null;
    }
}
