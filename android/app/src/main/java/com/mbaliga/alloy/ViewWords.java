package com.mbaliga.alloy;

import java.util.Locale;

/** What the 3D view shows, in words: for the layer line on screen, and for people who have the screen read out. */
final class ViewWords {
    private ViewWords() { }

    /** "Layer 12 of 200  ·  2.4 mm", and where the preview ends if the file holds more paths than fit in memory. */
    static String layer(Slicer.Result result, int selected) {
        int count = result.layers.size(), at = Math.max(0, Math.min(count - 1, selected));
        Slicer.Layer layer = result.layers.get(at);
        String text = String.format(Locale.US, "Layer %d of %d  ·  %s mm", at + 1, count, FieldValues.text(layer.z, 2));
        String note = previewEnd(result);
        return note.length() == 0 ? text : text + "  ·  " + note;
    }

    /** Empty when every layer can be looked at. */
    static String previewEnd(Slicer.Result result) {
        if (result.previewLayers < 0) return "";
        return result.previewLayers == 0 ? "the picture stops in layer 1, the file is complete"
                : "the picture stops after layer " + result.previewLayers + ", the file is complete";
    }

    static String description(MeshModel model, Slicer.Result result, int selected, boolean pathsOnly) {
        if (model == null) return "3D view. No model is open.";
        String text = String.format(Locale.US, "3D view of %s, %.0f by %.0f by %.0f millimetres.", model.displayName,
                model.maxX - model.minX, model.maxY - model.minY, model.maxZ - model.minZ);
        if (result == null || result.layers == null || result.layers.isEmpty() || selected < 0) return text;
        Slicer.Layer layer = result.layers.get(Math.min(selected, result.layers.size() - 1));
        text += String.format(Locale.US, " %s layer %d of %d, %.2f millimetres above the plate.", pathsOnly ? "Seen from above:" : "With the paths of",
                layer.index + 1, result.layers.size(), layer.z);
        String note = previewEnd(result);
        return note.length() == 0 ? text : text + " The " + note + ".";
    }
}
