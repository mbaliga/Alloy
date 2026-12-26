package com.mbaliga.alloy;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.PrintStream;
import java.util.Locale;

/** Opens each file as the app does and prints what came of it: test_linux_companion.py holds the Linux tool against this. */
public final class ReadFiles {
    public static void main(String[] args) throws Exception {
        PrintStream out = new PrintStream(System.out, true, "UTF-8");
        for (String path : args) {
            try (InputStream input = new FileInputStream(path)) {
                MeshModel model = MeshModel.read(new File(path).getName(), input);
                out.println(String.format(Locale.US, "%d|%.3f %.3f %.3f|%s", model.triangles.length / 3, model.maxX - model.minX, model.maxY - model.minY,
                        model.maxZ - model.minZ, String.join(", ", model.leftOut)));
            } catch (java.io.IOException refused) {
                out.println("refused");
            }
        }
    }
}
