package com.mbaliga.alloy;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;

/** Writes one of every file the app hands to a computer, with the app's own writers. test_linux_companion.py opens them with the Linux tool. */
public final class LinuxFiles {
    public static void main(String[] args) throws Exception {
        File folder = AppFilesCheck.folder = new File(args[0]);
        Slicer.Config config = new Slicer.Config();
        java.io.ByteArrayOutputStream png = new java.io.ByteArrayOutputStream();
        png.write(new byte[]{(byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 0});

        MeshModel model = MeshModel.combine("Box & lid", new ArrayList<>(Arrays.asList(AppPlacementCheck.parts(new float[]{0, 30, 0, 20, 0, 10}),
                AppPlacementCheck.parts(new float[]{0, 30, 0, 20, 0, 3}))));
        Slicer.Result result = new Slicer().slice(model, config, null);
        try (OutputStream output = new FileOutputStream(new File(folder, "box.gcode.3mf"))) { GcodePackageWriter.write(model, result, config, output, png.toByteArray()); }
        GcodePackageValidator.validate(new File(folder, "box.gcode.3mf"));

        ArrayList<BatchSliceJobController.PlateResult> plates = new ArrayList<>();
        for (int index : new int[]{0, 3}) {
            PlateStore.Plate plate = AppFilesCheck.plate(index, new ArrayList<>(), false, AppFilesCheck.modelFile("plate" + index + ".stl", 20f + index));
            plate = new PlateStore.Plate(index, plate.name + "  ·  " + plate.names.get(0), plate.uris, plate.names, 1f, 0f, -1, plate.partTransforms);
            PrinterTransport.Artifact artifact = ArtifactStore.stage(folder, model, result, config, "plate " + index, null);
            plates.add(new BatchSliceJobController.PlateResult(plate, model, result, artifact).madeFrom(config, null));
        }
        File batch = new File(folder, "plates.alloy-batch.zip");
        try (OutputStream output = new FileOutputStream(batch)) { BatchArtifactArchive.write(output, new BatchSliceJobController.BatchResult(plates)); }
        BatchArtifactArchive.validate(batch);

        // Forty models, one of them twice, an empty plate, and an Undo step whose model is on no plate any more.
        File[] files = new File[41];
        for (int index = 0; index < 40; index++) files[index] = AppFilesCheck.modelFile("part" + index + ".stl", 10f + index);
        files[40] = files[0];
        File wrapped = new File(folder, "wrapped.3mf");
        try (java.util.zip.ZipFile zip = new java.util.zip.ZipFile(new File(folder, "box.gcode.3mf")); java.util.zip.ZipOutputStream output = new java.util.zip.ZipOutputStream(new FileOutputStream(wrapped))) {
            for (String name : new String[]{"[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model", "3D/_rels/3dmodel.model.rels", "3D/Objects/object_1.model"}) {
                output.putNextEntry(new java.util.zip.ZipEntry(name));
                output.write(zip.getInputStream(zip.getEntry(name)).readAllBytes());
                output.closeEntry();
            }
        }
        ArrayList<PlateStore.Plate> project = new ArrayList<>(Arrays.asList(AppFilesCheck.plate(0, new ArrayList<>(), true, files), PlateStore.Plate.empty(1),
                AppFilesCheck.plate(2, AppFilesCheck.parts(2, 3f), false, wrapped)));
        ModelHistoryStore history = new ModelHistoryStore(new MemoryPreferences());
        history.resetDocument(2, AppFilesCheck.plate(2, new ArrayList<>(), false, AppFilesCheck.modelFile("before.stl", 77f)), "Opened");
        history.append(2, project.get(2), "Opened another");
        // A plate that a step made and Undo took away again.
        history.setMade(2, 1, new ArrayList<>(Arrays.asList(AppFilesCheck.plate(3, new ArrayList<>(), false, AppFilesCheck.modelFile("rest.stl", 33f)))));
        ProfileCatalog.Profile profile;
        try (java.io.FileInputStream input = new java.io.FileInputStream(System.getProperty("profile"))) { profile = ProfileCatalog.load(input); }
        File archive = new File(folder, "project.alloy.zip");
        try (OutputStream output = new FileOutputStream(archive)) {
            Slicer.Config other = config.copy();
            other.infill = 0.55f;
            other.supports = true;
            other.printer = "Bambu Lab P1S";
            PlateRecipes recipes = new PlateRecipes(new PlateRecipes.Recipe(config, profile)).put(2, new PlateRecipes.Recipe(other, null));
            ProjectArchive.write(output, 0, project, recipes, AppFilesCheck.files(), new org.json.JSONArray(), png.toByteArray(), history.exportTimelines());
        }
        try (java.io.InputStream input = Files.newInputStream(archive.toPath())) { ProjectArchive.read(input, new File(folder, "opened")); }
        System.out.println("ok");
    }
}
