package com.mbaliga.alloy;

import android.content.ContentResolver;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;

/**
 * The one way from the files of a plate to the triangles an engine gets. Opening a file, going back a step, reopening a project,
 * slicing one plate and slicing all of them come through here, so none of them can measure a model differently from the others.
 */
final class PlateModel {
    private PlateModel() { }

    /** One file as it is in the file, with the name the person knows it by. */
    static MeshModel read(ContentResolver resolver, ModelStore.Materialized file, String name) throws IOException { return read(resolver, file, name, false); }

    /** @param piecesApart as the plate has it, see {@link PlateStore.Plate#piecesApart} */
    static MeshModel read(ContentResolver resolver, ModelStore.Materialized file, String name, boolean piecesApart) throws IOException {
        try (InputStream input = resolver.openInputStream(file.uri)) {
            if (input == null) throw new IOException("Could not open " + name);
            // By the kind of file that was found in it, whatever its name ends in.
            return MeshModel.read(ModelStore.parserName(name, file.extension), input, piecesApart);
        }
    }

    /** The files of a plate side by side, each repaired by itself when the plate asks for it. */
    static MeshModel together(String name, ArrayList<MeshModel> files, ArrayList<String> names, boolean repair, float packingWidth) throws IOException {
        ArrayList<MeshModel> sources = files;
        if (repair) {
            sources = new ArrayList<>();
            for (int index = 0; index < files.size(); index++) sources.add(files.get(index).repair(names.get(index)).mesh);
        }
        return sources.size() == 1 ? sources.get(0) : MeshModel.combine(name, sources, null, packingWidth);
    }

    /** What the engine gets: every triangle with corners of its own, in the same order, as a slice request keeps them. */
    static MeshModel forEngine(MeshModel placed) throws IOException {
        float[] corners = new float[placed.triangles.length * 3];
        for (int corner = 0; corner < placed.triangles.length; corner++)
            System.arraycopy(placed.vertices, placed.triangles[corner] * 3, corners, corner * 3, 3);
        ArrayList<MeshModel.Part> parts = new ArrayList<>(java.util.Arrays.asList(placed.parts));
        return MeshModel.separateTriangles(placed.displayName, corners, parts);
    }
}
