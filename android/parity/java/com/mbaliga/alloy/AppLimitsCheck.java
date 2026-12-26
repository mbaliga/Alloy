package com.mbaliga.alloy;

import android.content.ContentResolver;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;

/** The largest models, the widest beds and the longest runs, through every step to a saved file. test_app_files.py runs these one by one. */
public final class AppLimitsCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppLimitsCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    /** A fluted vase shape of about so many triangles, written straight to an STL file. */
    static int vase(File file, int triangles, float size, float height) throws IOException {
        int rings = (int) Math.sqrt(triangles / 4.0), around = triangles / (2 * rings);
        float[][] corner = new float[(rings + 1) * around][];
        for (int ring = 0; ring <= rings; ring++) for (int step = 0; step < around; step++) {
            double z = height * ring / rings, angle = 2 * Math.PI * step / around;
            double radius = size / 2 * (0.75 + 0.15 * Math.sin(z * 0.35) + 0.08 * Math.sin(9 * angle + z * 0.2));
            corner[ring * around + step] = new float[]{(float) (radius * Math.cos(angle)), (float) (radius * Math.sin(angle)), (float) z};
        }
        float[] below = {0f, 0f, 0f}, above = {0f, 0f, height};
        int count = 2 * rings * around + 2 * around;
        java.nio.ByteBuffer out = java.nio.ByteBuffer.allocate(84 + count * 50).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        out.position(80);
        out.putInt(count);
        for (int ring = 0; ring < rings; ring++) for (int step = 0; step < around; step++) {
            int a = ring * around + step, b = ring * around + (step + 1) % around;
            triangle(out, corner[a], corner[b], corner[b + around]);
            triangle(out, corner[a], corner[b + around], corner[a + around]);
        }
        for (int step = 0; step < around; step++) {
            int next = (step + 1) % around, top = rings * around;
            triangle(out, below, corner[next], corner[step]);
            triangle(out, above, corner[top + step], corner[top + next]);
        }
        Files.write(file.toPath(), out.array());
        return count;
    }

    private static void triangle(java.nio.ByteBuffer out, float[]... corners) {
        out.position(out.position() + 12);
        for (float[] corner : corners) for (float value : corner) out.putFloat(value);
        out.putShort((short) 0);
    }

    /** Open, review, hand to the slicing service, slice, store, save as a batch and as a project, and open that project again. */
    private static void everyStep(int triangles, float size, float height) throws Exception {
        File folder = AppFilesCheck.folder, file = new File(folder, "vase.stl");
        int count = vase(file, triangles, size, height);
        Slicer.Config config = new Slicer.Config();
        config.bedX = config.bedY = config.bedZ = 256f;
        MeshModel model;
        try (InputStream input = new FileInputStream(file)) { model = MeshModel.read("vase.stl", input); }
        model = model.transformed("vase", 1f, 0f).leveledOnBed("vase");
        require(model.triangles.length / 3 == count, "opened " + model.triangles.length / 3 + " of " + count);
        PreparationValidator.Report report = PreparationValidator.validate(model, config, null);
        require(report.errors.isEmpty(), "" + report.errors);
        String job = SliceRequestStore.newJobId();
        SliceRequestStore.write(folder, job, model, config, "vase");
        SliceRequestStore.Request request = SliceRequestStore.read(folder, job);
        Slicer.Result result = new Slicer().slice(request.model, request.config, null);
        File jobFolder = SliceRequestStore.jobDirectory(folder, job);
        SliceResultStore.write(jobFolder, result);
        PrinterTransport.Artifact artifact = ArtifactStore.stage(folder, request.model, result, request.config, "vase", null);
        request = null;
        result = null;
        ArtifactStore.recover(folder, artifact.displayName, artifact.sizeBytes, artifact.sha256, config);
        Slicer.Result stored = SliceResultStore.read(jobFolder, config);
        require(stored.layers.size() > 100, "layers");

        PlateStore.Plate plate = AppFilesCheck.plate(0, new ArrayList<>(), false, file);
        ArrayList<BatchSliceJobController.PlateResult> plates = new ArrayList<>();
        plates.add(new BatchSliceJobController.PlateResult(plate, model, stored, artifact));
        File batch = new File(folder, "batch.zip"), project = new File(folder, "project.zip");
        try (OutputStream output = new FileOutputStream(batch)) { BatchArtifactArchive.write(output, new BatchSliceJobController.BatchResult(plates)); }
        BatchArtifactArchive.validate(batch);
        plates.clear();
        stored = null;

        ArrayList<PlateStore.Plate> all = new ArrayList<>();
        all.add(plate);
        try (OutputStream output = new FileOutputStream(project)) { ProjectArchive.write(output, 0, all, config, AppFilesCheck.files()); }
        ProjectArchive.ImportedProject opened;
        try (InputStream input = new FileInputStream(project)) { opened = ProjectArchive.read(input, new File(folder, "opened")); }
        MeshModel again = BatchSliceJobController.loadPlate(new ContentResolver(), folder, opened.plates.get(0), config);
        require(SliceRequestStore.fingerprint(again).equals(SliceRequestStore.fingerprint(model)), "the project gives back another model");
    }

    static void theLargestModelGoesAllTheWay() throws Exception {
        int limit = MeshModel.triangleLimit(Runtime.getRuntime().maxMemory());
        require(limit >= 600_000, "limit " + limit);
        everyStep(limit - 4_000, 60f, 48f);
    }

    static void anOrdinaryDetailedModelGoesAllTheWay() throws Exception { everyStep(225_790, 60f, 48f); }

    static void aWideBedIsCheckedAsAWideBed() throws Exception {
        Slicer.Config wide = new Slicer.Config();
        wide.bedX = wide.bedY = wide.bedZ = 256f;
        MeshModel box = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", 200f, 40f, 2f);
        Slicer.Result result = AppFilesCheck.slice(box, wide);
        PrinterTransport.Artifact artifact = ArtifactStore.stage(AppFilesCheck.folder, box, result, wide, "wide", null);
        require(ArtifactStore.recover(AppFilesCheck.folder, artifact.displayName, artifact.sizeBytes, artifact.sha256, wide).sha256.equals(artifact.sha256), "recovered");
        try {
            ArtifactStore.recover(AppFilesCheck.folder, artifact.displayName, artifact.sizeBytes, artifact.sha256, new Slicer.Config());
            throw new AssertionError("a 200 mm part was accepted for a 180 mm bed");
        } catch (IOException expected) { /* the check still checks */ }
    }

    static void manyDifferentSlicesKeepTheNewest() throws Exception {
        Slicer.Config config = new Slicer.Config();
        MeshModel box = AppFilesCheck.box20();
        Slicer.Result result = AppFilesCheck.slice(box, config);
        PrinterTransport.Artifact last = null;
        for (int run = 0; run < 30; run++) {
            PrinterTransport.Artifact before = last;
            last = ArtifactStore.stage(AppFilesCheck.folder, box, result, config, "part-" + run, null);
            // Distinct times, as slices made one after the other have.
            require(last.sourceFile.setLastModified(1_700_000_000_000L + run * 1_000L), "file time");
            require(last.sourceFile.isFile() && (before == null || before.sourceFile.isFile()), "slice " + run + " removed the one before it");
        }
        File[] kept = last.sourceFile.getParentFile().listFiles();
        require(kept != null && kept.length < 30, "old files stay for good");
        // A batch of plates over an old store: none of them may push out another.
        Set<String> batch = new HashSet<>();
        ArrayList<PrinterTransport.Artifact> plates = new ArrayList<>();
        for (int plate = 0; plate < PlateStore.MAX_PLATES; plate++) {
            PrinterTransport.Artifact artifact = ArtifactStore.stage(AppFilesCheck.folder, box, result, config, "plate-" + plate, null, batch);
            require(artifact.sourceFile.setLastModified(1_600_000_000_000L + plate), "file time");
            batch.add(artifact.displayName);
            plates.add(artifact);
        }
        for (PrinterTransport.Artifact plate : plates) require(plate.sourceFile.isFile(), "a plate of the running batch is gone: " + plate.displayName);
    }

    /** Saving the plates one by one makes a second file of each; the first ones still belong to "Export all plates". */
    static void platesSavedOneByOneCanStillBeSavedTogether() throws Exception {
        Slicer.Config config = new Slicer.Config();
        MeshModel box = AppFilesCheck.box20();
        Slicer.Result result = AppFilesCheck.slice(box, config);
        Set<String> batch = new HashSet<>();
        ArrayList<BatchSliceJobController.PlateResult> plates = new ArrayList<>();
        for (int plate = 0; plate < PlateStore.MAX_PLATES; plate++) {
            PrinterTransport.Artifact artifact = ArtifactStore.stage(AppFilesCheck.folder, box, result, config, "Plate " + plate, null, batch);
            require(artifact.sourceFile.setLastModified(1_600_000_000_000L + plate), "file time");
            batch.add(artifact.displayName);
            plates.add(new BatchSliceJobController.PlateResult(new PlateStore.Plate(plate, "Plate " + plate, new ArrayList<>(), new ArrayList<>(), 1f, 0f, 0f, 0f, -1, new ArrayList<>(), false), box, result, artifact));
        }
        // Under names of their own, and under the very name the batch gave.
        for (String name : new String[]{"dragon-plate-", "Plate "}) for (int plate = 0; plate < PlateStore.MAX_PLATES; plate++) {
            PrinterTransport.Artifact saved = PackageFile.ready(AppFilesCheck.folder, box, result, config, name + plate, plates.get(plate).artifact, batch, () -> AppJobsCheck.PNG);
            require(!batch.contains(saved.displayName) && saved.sourceFile.isFile(), "saved over a plate of the batch: " + saved.displayName);
            BatchArtifactArchive.write(new java.io.ByteArrayOutputStream(), new BatchSliceJobController.BatchResult(plates));
        }
        require(plates.get(3).artifact.sourceFile.delete(), "take one away");
        try {
            BatchArtifactArchive.write(new java.io.ByteArrayOutputStream(), new BatchSliceJobController.BatchResult(plates));
            throw new AssertionError("a batch without one of its files was saved");
        } catch (IOException expected) {
            require(expected.getMessage().contains("Plate 3") && expected.getMessage().contains("Slice all plates again"), expected.getMessage());
        }
    }

    /** What the review before slicing lets through is sliced, and what it stops would not be: rods that stand on an edge or a corner. */
    static void theReviewAndTheSliceAgree() throws Exception {
        int stopped = 0, sliced = 0;
        for (int sides : new int[]{3, 6, 24}) for (int tilt = 1; tilt < 90; tilt += 4) for (float nozzle : new float[]{0.2f, 0.4f, 0.8f}) for (float radius : new float[]{1.3f, 3.1f}) {
            ArrayList<Float> vertices = new ArrayList<>();
            ArrayList<Integer> triangles = new ArrayList<>();
            double cos = Math.cos(Math.toRadians(tilt)), sin = Math.sin(Math.toRadians(tilt));
            for (int end = 0; end < 2; end++) for (int side = 0; side <= sides; side++) {
                double x = side == sides ? 0 : radius * Math.cos(2 * Math.PI * side / sides), y = side == sides ? 0 : radius * Math.sin(2 * Math.PI * side / sides), z = end * 8;
                java.util.Collections.addAll(vertices, (float) (x * cos + z * sin), (float) y, (float) (z * cos - x * sin));
            }
            int up = sides + 1;
            for (int side = 0; side < sides; side++) {
                int next = (side + 1) % sides;
                java.util.Collections.addAll(triangles, sides, next, side, up + sides, up + side, up + next, side, next, up + next, side, up + next, up + side);
            }
            MeshModel rod = MeshModel.generated("rod", vertices, triangles, null);
            Slicer.Config config = new Slicer.Config();
            config.nozzle = nozzle;
            config.layerHeight = config.firstLayerHeight = nozzle / 2;
            String said = Slicer.refusal(rod, config), refused = null;
            try { new Slicer().slice(rod, config, null); } catch (IllegalArgumentException error) { refused = error.getMessage(); }
            require(java.util.Objects.equals(said, refused), sides + " sides at " + tilt + "°, nozzle " + nozzle + ": before “" + said + "”, then “" + refused + "”");
            if (said == null) sliced++; else stopped++;
        }
        require(stopped > 20 && sliced > 100, stopped + " stopped, " + sliced + " sliced");
    }

    static void tooMuchIsRefusedInWords() throws Exception {
        Slicer.Config thin = new Slicer.Config();
        thin.bedZ = 5_000f;
        thin.layerHeight = 0.01f;
        MeshModel tower = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "tower", 20f, 20f, 200f);
        String refusal = Slicer.refusal(tower, thin);
        require(refusal != null && refusal.contains("layer"), "" + refusal);
        require(Slicer.refusal(AppFilesCheck.box20(), new Slicer.Config()) == null, "an ordinary model");
        LongText text = new LongText();
        StringBuilder plain = new StringBuilder("; head\n");
        for (int line = 0; line < 200_000; line++) {
            text.now.append("G1 X").append(line).append('\n');
            text.tidy();
            plain.append("G1 X").append(line).append('\n');
        }
        require(plain.toString().equals(text.finish("; head\n")), "a long file loses nothing");
    }
}
