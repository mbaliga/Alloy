package com.mbaliga.alloy;

import android.content.ContentResolver;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.CancellationException;

/** Finished slices: which one is on screen, what stays on the phone, and what is said before and after one. test_app_files.py runs these one by one. */
public final class AppJobsCheck {
    private static final String MINI = "Bambu Lab A1 Mini · 0.4 mm · PLA Basic";
    static final byte[] PNG = {(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4};

    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppJobsCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    // ---- one result on screen

    static void comingBackToTheAppReadsNothingAgain() throws Exception {
        ShownSlice shown = new ShownSlice();
        long ticket = shown.begin("job", false);
        require(ticket != 0L, "the finished slice is not opened");
        require(shown.begin("job", false) == 0L, "read twice at the same time");
        require(shown.arrived(ticket), "the answer was thrown away");
        require(shown.begin("job", false) == 0L && shown.begin("job", true) == 0L, "read again although it is on screen");
        require(!shown.arrived(ticket), "shown twice");
    }

    static void aResultThatWasPutAwayComesBackOnlyWhenAsked() throws Exception {
        ShownSlice shown = new ShownSlice();
        require(shown.arrived(shown.begin("job", false)), "opened");
        require(!shown.canComeBack(), "offered while it is on screen");
        shown.putAway();
        require(shown.canComeBack(), "nothing leads back to it");
        require(shown.begin("job", false) == 0L, "returning to the app brought it back unasked");
        require(shown.arrived(shown.begin("job", true)) && !shown.canComeBack(), "it does not come back when asked for");
        shown.putAway();
        require(shown.begin("next job", false) != 0L, "a newer slice is not opened");
    }

    static void anAnswerThatNoLongerFitsIsDropped() throws Exception {
        ShownSlice shown = new ShownSlice();
        long old = shown.begin("first", true);
        shown.dropped();
        require(!shown.arrived(old) && !shown.failed(old), "a slice of the model before the change");
        long first = shown.begin("first", true), second = shown.begin("second", true);
        require(!shown.arrived(first) && shown.arrived(second), "the older of two answers");
        shown.dropped();
        require(!shown.canComeBack(), "a slice of another model is offered");
        long failed = shown.begin("third", true);
        require(shown.failed(failed) && shown.begin("third", true) != 0L, "a failed reading can be tried again");
    }

    private static SliceJobStore finished(MeshModel model, Slicer.Config config, String job) throws Exception {
        SliceJobStore store = new SliceJobStore(new MemoryPreferences());
        store.begin(job, "part", SliceRequestStore.write(AppFilesCheck.folder, job, model, config, "part"));
        store.markRunning(job);
        Slicer.Result result = AppFilesCheck.slice(model, config);
        SliceResultStore.write(SliceRequestStore.jobDirectory(AppFilesCheck.folder, job), result);
        store.complete(job, ArtifactStore.stage(AppFilesCheck.folder, model, result, config, "part", null), "Slice complete");
        return store;
    }

    static void aSliceComesBackOnlyForItsOwnModelAndRecipe() throws Exception {
        MeshModel box = AppFilesCheck.box20();
        Slicer.Config config = new Slicer.Config();
        SliceJobStore.Job job = finished(box, config, SliceRequestStore.newJobId()).load();
        SliceRestore.Found found = SliceRestore.single(AppFilesCheck.folder, job, box, config);
        require(found != null && found.slice.layers.size() == 50 && found.artifact.sha256.equals(job.artifactSha256), "its own slice");
        Slicer.Config other = config.copy();
        other.infill += 0.1f;
        require(SliceRestore.single(AppFilesCheck.folder, job, box, other) == null, "a slice with another recipe");
        require(SliceRestore.single(AppFilesCheck.folder, job, AppFilesCheck.twoBoxes(), config) == null, "a slice of another model");
        Thread.currentThread().interrupt();
        try {
            SliceRestore.single(AppFilesCheck.folder, job, box, config);
            throw new AssertionError("a cancelled reading goes on to the end");
        } catch (CancellationException expected) { require(Thread.interrupted(), "still cancelled"); }
    }

    // ---- what stays on the phone

    private static File job(String root, String name) throws IOException {
        File folder = new File(new File(AppFilesCheck.folder, root), name), inside = new File(folder, "results/plate-01");
        require(inside.mkdirs(), "folder");
        Files.write(new File(inside, "result.gcode").toPath(), new byte[1_000]);
        Files.write(new File(folder, "request.json").toPath(), "{}".getBytes(StandardCharsets.UTF_8));
        return folder;
    }

    static void onlyJobsStillNeededStay() throws Exception {
        String[] ids = new String[6];
        for (int index = 0; index < ids.length; index++) ids[index] = SliceRequestStore.newJobId();
        File old = job("slice-jobs", ids[0]), shown = job("slice-jobs", ids[1]), running = job("batch-slice-jobs", ids[2]), oldBatch = job("batch-slice-jobs", ids[3]);
        File notOurs = job("slice-jobs", "keep me"), project = job("projects", ids[4]), models = job("models", ids[5]);
        File saved = new File(AppFilesCheck.folder, "part.gcode.3mf"), outside = new File(AppFilesCheck.folder, "outside");
        Files.write(saved.toPath(), new byte[10]);
        require(outside.mkdirs(), "folder");
        File kept = new File(outside, "kept.stl"), link = new File(old, "link"), linkedJob = new File(old.getParentFile(), SliceRequestStore.newJobId());
        Files.write(kept.toPath(), new byte[10]);
        Files.createSymbolicLink(link.toPath(), outside.toPath());
        Files.createSymbolicLink(linkedJob.toPath(), outside.toPath());
        int gone = JobFolders.clear(AppFilesCheck.folder, Arrays.asList(null, "", ids[1].toUpperCase(java.util.Locale.US), ids[2]));
        require(gone == 2 && !old.exists() && !oldBatch.exists(), gone + " folders went");
        for (File stays : new File[]{shown, running, notOurs, project, models, saved, kept, new File(shown, "results/plate-01/result.gcode")})
            require(stays.exists(), stays + " is gone");
    }

    static void anOldBatchNoLongerHoldsOnToItsModels() throws Exception {
        File file = AppFilesCheck.modelFile("part.stl", 20f);
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        plates.add(AppFilesCheck.plate(0, new ArrayList<>(), false, file));
        String job = BatchSliceRequestStore.newJobId();
        BatchSliceRequestStore.write(AppFilesCheck.folder, new ContentResolver(), job, plates, new Slicer.Config(), "batch");
        java.util.HashSet<String> held = new java.util.HashSet<>();
        BatchSliceRequestStore.addProtectedModelPaths(AppFilesCheck.folder, held);
        require(held.size() == 1, "a batch that can still run holds its model");
        JobFolders.clear(AppFilesCheck.folder, new ArrayList<>());
        held.clear();
        BatchSliceRequestStore.addProtectedModelPaths(AppFilesCheck.folder, held);
        require(held.isEmpty(), "" + held);
    }

    static void aBatchKeepsOnlyNumbersOfItsPlates() throws Exception {
        // Some 30 MB for each plate, and several times that for a large one: eight of them do not fit side by side.
        File folder = AppFilesCheck.folder;
        Slicer.Config config = new Slicer.Config();
        config.layerHeight = 0.12f;
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        for (int plate = 0; plate < 3; plate++) {
            File file = new File(folder, "vase-" + plate + ".stl");
            AppLimitsCheck.vase(file, 30_000, 120f + plate, 34f);
            plates.add(AppFilesCheck.plate(plate, new ArrayList<>(), false, file));
        }
        String job = BatchSliceRequestStore.newJobId();
        BatchSliceRequestStore.write(folder, new ContentResolver(), job, plates, config, "batch");
        BatchSliceRequestStore.Request request = BatchSliceRequestStore.read(folder, job);
        File batch = BatchSliceRequestStore.jobDirectory(folder, job);
        BatchSliceJobController.BatchResult made = BatchSliceJobController.run(new ContentResolver(), folder, request.plates, request.config,
                new LegacyOfflineEngine(), (plate, done, total) -> BatchSliceResultStore.record(folder, batch, plate), null);
        BatchSliceJobController.BatchResult read = BatchSliceResultStore.read(folder, new ContentResolver(), request, batch);
        require(read.plates.size() == 3 && read.totalLayers() == made.totalLayers() && read.totalLayers() > 800, read.totalLayers() + " layers");
        require(read.totalFilamentMm() > 1_000f, "filament " + read.totalFilamentMm());
        for (BatchSliceJobController.BatchResult batchResult : Arrays.asList(made, read)) for (BatchSliceJobController.PlateResult plate : batchResult.plates)
            require(plate.model == null && plate.slice.gcode.isEmpty() && plate.slice.layers.isEmpty(), "a whole plate is still held");
        SliceRestore.Found opened = SliceRestore.plate(folder, job, 2);
        require(opened.slice.layers.size() == read.plates.get(2).layers && !opened.slice.layers.get(100).segments.isEmpty(), "the plate on screen has no paths");
        require(SliceRestore.plate(folder, job, 9) == null, "a plate that is not there");
    }

    // ---- the package

    static void aPackageIsMadeAgainOnlyWhenItHasChanged() throws Exception {
        MeshModel box = AppFilesCheck.box20();
        Slicer.Config config = new Slicer.Config();
        Slicer.Result result = AppFilesCheck.slice(box, config);
        int[] pictures = {0};
        PackageFile.Picture picture = () -> { pictures[0]++; return PNG; };
        PrinterTransport.Artifact bare = ArtifactStore.stage(AppFilesCheck.folder, box, result, config, "part", null);
        PrinterTransport.Artifact ready = PackageFile.ready(AppFilesCheck.folder, box, result, config, "part", bare, picture);
        require(pictures[0] == 1 && ArtifactStore.hasThumbnail(ready.sourceFile), "a package without its picture");
        require(PackageFile.ready(AppFilesCheck.folder, box, result, config, "part", ready, picture) == ready && pictures[0] == 1, "made again for nothing");
        try (RandomAccessFile file = new RandomAccessFile(ready.sourceFile, "rw")) { file.seek(200); file.write(77); }
        PrinterTransport.Artifact again = PackageFile.ready(AppFilesCheck.folder, box, result, config, "part", ready, picture);
        require(pictures[0] == 2, "a damaged package goes out");
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        PackageFile.copy(again, out);
        require(Arrays.equals(out.toByteArray(), Files.readAllBytes(again.sourceFile.toPath())), "the copy differs");
        Thread.currentThread().interrupt();
        try {
            PackageFile.ready(AppFilesCheck.folder, box, result, config, "part", null, picture);
            throw new AssertionError("a cancelled export goes on");
        } catch (CancellationException expected) { require(Thread.interrupted(), "still cancelled"); }
    }

    static void aPackageWrittenOverALongerOneIsFound() throws Exception {
        Slicer.Config config = new Slicer.Config();
        MeshModel small = AppFilesCheck.box20(), large = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", 90f, 90f, 30f);
        File first = ArtifactStore.stage(AppFilesCheck.folder, large, AppFilesCheck.slice(large, config), config, "large", null).sourceFile;
        File second = ArtifactStore.stage(AppFilesCheck.folder, small, AppFilesCheck.slice(small, config), config, "small", null).sourceFile;
        byte[] longer = Files.readAllBytes(first.toPath()), shorter = Files.readAllBytes(second.toPath());
        require(longer.length > shorter.length + 1_000, "sizes");
        GcodePackageValidator.validate(second, config);
        System.arraycopy(shorter, 0, longer, 0, shorter.length);
        File mixed = new File(AppFilesCheck.folder, "mixed.gcode.3mf");
        Files.write(mixed.toPath(), longer);
        try {
            GcodePackageValidator.validate(mixed, config);
            throw new AssertionError("the end of the older file was not noticed");
        } catch (IOException expected) { require(expected.getMessage().contains("damaged"), expected.getMessage()); }
    }

    // ---- what is said before a slice

    private static PreparationValidator.Report review(String printer, String filament, float nozzle, float bed) throws Exception {
        Slicer.Config config = new Slicer.Config();
        config.printer = printer;
        config.filament = filament;
        config.nozzleTemperature = config.firstLayerNozzleTemperature = nozzle;
        config.bedTemperature = config.firstLayerBedTemperature = bed;
        return PreparationValidator.validate(AppFilesCheck.box20(), config, null);
    }

    static void aMistypedNozzleTemperatureStopsBeforeTheSlice() throws Exception {
        for (float slip : new float[]{0f, 22f, 100f, 140f, 149f, 301f}) {
            List<String> errors = review(MINI, "PLA", slip, 60f).errors;
            require(errors.size() == 1 && errors.get(0).contains("150 to 300 °C"), slip + ": " + errors);
        }
        require(review(MINI, "PLA", 220f, 60f).errors.isEmpty(), "an ordinary recipe");
        String low = "" + review(MINI, "PETG", 190f, 70f).warnings;
        require(low.contains("190 °C, but PETG is usually printed at 215 to 280 °C"), low);
        require(!("" + review(MINI, "PLA", 220f, 60f).warnings).contains("usually printed"), "a warning for an ordinary recipe");
    }

    static void aColdFileIsRefusedWhateverTheRecipeSays() throws Exception {
        for (float slip : new float[]{22f, 100f, 140f}) {
            Slicer.Config config = new Slicer.Config();
            config.nozzleTemperature = config.firstLayerNozzleTemperature = slip;
            Slicer.Result result = AppFilesCheck.slice(AppFilesCheck.box20(), config);
            require(!GcodeSafetyValidator.inspect(result.gcode, config).isValid(), "a file for a nozzle at " + slip + " °C passes");
        }
    }

    static void theBedLimitIsThePrintersOwn() throws Exception {
        PrinterCapabilityCatalog catalog = PrinterCapabilityCatalog.parse(Files.readAllBytes(new File("app/src/main/assets/capabilities/bambu-initial-v1.json").toPath()));
        int checked = 0;
        for (File file : new File("app/src/main/assets/profiles").listFiles()) {
            ProfileCatalog.Profile profile;
            try (java.io.InputStream input = new java.io.FileInputStream(file)) { profile = ProfileCatalog.load(input); }
            Slicer.Config config = new Slicer.Config();
            profile.applyTo(config);
            PrinterCapabilityCatalog.Printer printer = catalog.forProfile(profile);
            float limit = Float.parseFloat(printer.bed.replaceAll("[^0-9.]", ""));
            require(GcodeSafetyValidator.bedLimit(config) == limit, file.getName() + ": the check allows " + GcodeSafetyValidator.bedLimit(config) + ", the record " + limit);
            PreparationValidator.Report own = PreparationValidator.validate(AppFilesCheck.box20(), config, profile);
            require(own.errors.isEmpty() && !("" + own.warnings).contains("°C"), file.getName() + ": " + own.errors + own.warnings);
            config.bedTemperature = limit + 10f;
            List<String> errors = PreparationValidator.validate(AppFilesCheck.box20(), config, profile).errors;
            require(errors.size() == 1 && errors.get(0).contains(String.format(java.util.Locale.US, "up to %.0f °C", limit)), file.getName() + ": " + errors);
            checked++;
        }
        require(checked == 12, checked + " profiles");
        for (String name : new String[]{"Bambu PETG HF @BBL A1M", "Bambu Lab A1 mini 0.4 nozzle"}) require(GcodeSafetyValidator.bedLimit(name) == 80d, name);
        for (String name : new String[]{"Bambu Lab X1 Carbon", "", null}) require(GcodeSafetyValidator.bedLimit(name) == 120d, "" + name);
    }

    static void aColdBedIsMentionedForMaterialsThatNeedHeat() throws Exception {
        String petg = "" + review(MINI, "Bambu PETG Basic", 240f, 0f).warnings;
        require(petg.contains("The bed is set to 0 °C, but PETG needs about 50 °C"), petg);
        require(!("" + review(MINI, "PLA", 220f, 0f).warnings).contains("The bed is set"), "PLA holds on a cold plate");
        require(!("" + review("Bambu Lab P1S", "Bambu PETG Basic", 240f, 70f).warnings).contains("°C"), "an ordinary PETG recipe");
    }

    static void aPartAsTallAsThePrinterIsRefusedBeforeTheSlice() throws Exception {
        Slicer.Config config = new Slicer.Config();
        MeshModel full = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "tower", 10f, 10f, 180f), most = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "tower", 10f, 10f, 179.8f);
        List<String> errors = PreparationValidator.validate(full, config, null).errors;
        require(errors.size() == 1 && errors.get(0).contains("180.0 mm tall") && errors.get(0).endsWith("is 179.8 mm."), "" + errors);
        require(PreparationValidator.validate(most, config, null).errors.isEmpty(), "" + PreparationValidator.validate(most, config, null).errors);
        GcodeSafetyValidator.requireSafe(AppFilesCheck.slice(most, config).gcode, config);
        try { AppFilesCheck.slice(full, config); throw new AssertionError("sliced anyway"); }
        catch (IllegalArgumentException expected) { require(expected.getMessage().equals(errors.get(0)), expected.getMessage()); }
    }

    static void movingTheOnlyPartChangesNothingSoItIsNotOffered() throws Exception {
        MeshModel box = AppFilesCheck.box20();
        Slicer.Config config = new Slicer.Config();
        MeshModel moved = box.transformedPart("box", 0, 1f, 0f, 0f, 0f, 30f, -20f);
        require(AppFilesCheck.slice(box, config).gcode.equals(AppFilesCheck.slice(moved, config).gcode), "the engine follows it after all");
        require(!PartPlacement.canMove(box) && PartPlacement.canMove(AppPlacementCheck.parts(new float[]{0, 20, 0, 20, 0, 20}, new float[]{50, 70, 0, 20, 0, 20})), "offered for the wrong models");
    }

    // ---- what is said after a slice

    static void aFinishedSliceLeavesAWord() throws Exception {
        require(JobNotice.of("RUNNING", "Slicing", false) == null && JobNotice.of("CANCELLED", "Slice cancelled", false) == null, "news about nothing");
        require(JobNotice.of("COMPLETED", "Slice complete", false).title.equals("Slice ready"), "ready");
        JobNotice failed = JobNotice.of("FAILED", "Slice failed: The model has holes", false);
        require(failed.title.equals("The model was not sliced") && failed.text.equals("The model has holes"), failed.title + " / " + failed.text);
        require(JobNotice.of("FAILED", "Batch slice failed: Plate 2 is empty", true).text.equals("Plate 2 is empty"), "batch");
        require(JobNotice.onScreen("The plates could not be sliced: Plate 2 is empty", true).equals("The plates were not sliced: Plate 2 is empty"), "said once");
        require(JobNotice.onScreen("Slice failed: The model has holes", false).equals("Not sliced: The model has holes"), JobNotice.onScreen("Slice failed: The model has holes", false));
    }

    // ---- opening files

    static void aDownloadWithManyPicturesOpens() throws Exception {
        ArrayList<String> entries = new ArrayList<>();
        for (int index = 0; index < 200; index++) { entries.add("photos/" + index + ".jpg"); entries.add("x"); }
        String stl = "solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 %d\nendloop\nendfacet\nendsolid a\n";
        for (int index = 0; index < 64; index++) { entries.add("parts/" + index + ".stl"); entries.add(String.format(stl, index)); }
        require(ModelBundleExtractor.extract(AppFilesCheck.folder, new ByteArrayInputStream(AppFilesCheck.zip(entries.toArray(new String[0])))).size() == 64, "models");
        entries.add("parts/64.stl");
        entries.add(String.format(stl, 64));
        try {
            ModelBundleExtractor.extract(AppFilesCheck.folder, new ByteArrayInputStream(AppFilesCheck.zip(entries.toArray(new String[0]))));
            throw new AssertionError("65 models were opened");
        } catch (IOException expected) { require(expected.getMessage().contains("more than 64 models"), expected.getMessage()); }
    }

    static void aFileWithTwoMillionTrianglesIsTakenIn() throws Exception {
        long bytes = 84L + 50L * MeshModel.MAX_TRIANGLES;
        require(bytes <= ModelStore.MAX_MODEL_BYTES, "a binary STL of " + bytes + " bytes is refused at " + ModelStore.MAX_MODEL_BYTES);
        File file = new File(AppFilesCheck.folder, "large.stl");
        try (RandomAccessFile out = new RandomAccessFile(file, "rw")) {
            out.setLength(bytes);
            out.seek(80);
            out.writeInt(Integer.reverseBytes(MeshModel.MAX_TRIANGLES));
        }
        ModelStore.Materialized taken = ModelStore.materialize(AppFilesCheck.folder, new ContentResolver(), android.net.Uri.parse("file://" + file), "large.stl");
        require(taken.file.length() == bytes, "size");
        try (java.io.InputStream input = new java.io.FileInputStream(taken.file)) {
            MeshModel.read("large.stl", input);
            throw new AssertionError("a phone with 256 MB cannot hold it");
        } catch (IOException expected) { require(expected.getMessage().contains("too large for this phone"), expected.getMessage()); }
    }

    static void everyPlateIsSlicedWithItsOwnRecipe() throws Exception {
        File folder = AppFilesCheck.folder;
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        for (int plate = 0; plate < 2; plate++) plates.add(AppFilesCheck.plate(plate, new ArrayList<>(), false, AppFilesCheck.modelFile("part" + plate + ".stl", 20f)));
        Slicer.Config thin = new Slicer.Config(), thick = new Slicer.Config();
        thin.layerHeight = 0.1f;
        thick.layerHeight = 0.25f;
        PlateRecipes recipes = PlateRecipes.one(thin).put(1, new PlateRecipes.Recipe(thick, null));
        String job = BatchSliceRequestStore.newJobId();
        String hash = BatchSliceRequestStore.write(folder, new ContentResolver(), job, plates, recipes, "batch");
        require(hash.equals(BatchSliceRequestStore.fingerprint(plates, recipes)) && !hash.equals(BatchSliceRequestStore.fingerprint(plates, thin)), "the recipe of one plate does not count");
        BatchSliceRequestStore.Request request = BatchSliceRequestStore.read(folder, job);
        File batch = BatchSliceRequestStore.jobDirectory(folder, job);
        BatchSliceJobController.BatchResult made = BatchSliceJobController.run(new ContentResolver(), folder, request.plates, request.recipes,
                new LegacyOfflineEngine(), (plate, done, total) -> BatchSliceResultStore.record(folder, batch, plate), null);
        require(made.plates.get(0).layers > 2 * made.plates.get(1).layers, made.plates.get(0).layers + " and " + made.plates.get(1).layers + " layers");
        require(BatchSliceResultStore.read(folder, new ContentResolver(), request, batch).totalLayers() == made.totalLayers(), "read back");
        // A job that an earlier version wrote holds one recipe for all.
        File file = new File(batch, "request.json");
        org.json.JSONObject older = new org.json.JSONObject(new String(java.nio.file.Files.readAllBytes(file.toPath()), "UTF-8"));
        for (int plate = 0; plate < 2; plate++) older.getJSONArray("plates").getJSONObject(plate).remove("recipe");
        try {
            java.nio.file.Files.write(file.toPath(), older.toString().getBytes("UTF-8"));
            BatchSliceRequestStore.read(folder, job);
            throw new AssertionError("a job without a recipe was taken");
        } catch (java.io.IOException expected) { }
        java.nio.file.Files.write(file.toPath(), older.put("recipe", BatchSliceRequestStore.encodeConfig(thick)).toString().getBytes("UTF-8"));
        PlateRecipes one = BatchSliceRequestStore.read(folder, job).recipes;
        require(one.config(0).layerHeight == 0.25f && one.config(1).layerHeight == 0.25f, "an older job");
    }
}
