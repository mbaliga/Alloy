package com.mbaliga.alloy;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.ArrayList;

/** The small rules behind the screens, on a desktop Java; test_app_files.py runs these one by one. */
public final class AppHelpersCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppHelpersCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    static void untouchedBoxesKeepTheExactValue() throws Exception {
        float exact = 137.4567f;
        String shown = FieldValues.text(exact, 2);
        require("137.46".equals(shown), shown);
        require("37.4".equals(FieldValues.text(37.4f, 2)), FieldValues.text(37.4f, 2));
        require("0".equals(FieldValues.text(-0.001f, 2)), FieldValues.text(-0.001f, 2));
        require(FieldValues.read(" 137.46 ", shown, exact) == exact, "an untouched box changed the scale");
        require(FieldValues.read("137.4", shown, exact) == 137.4f, "an edited box is read as typed");
    }

    static void stepIsNamedOnlyWhereItOpens() throws Exception {
        require(ModelFormats.list(true).contains("STEP") && !ModelFormats.list(false).contains("STEP"), "file types");
        require(ModelFormats.isStep("Part.STP") && ModelFormats.isStep("part.step") && !ModelFormats.isStep("part.stl"), "endings");
        try { NativeStepImporter.convertTo3mf(AppFilesCheck.folder, null, null, "part.step"); }
        catch (IOException expected) { require(ModelFormats.NO_STEP.equals(expected.getMessage()), expected.getMessage()); return; }
        throw new AssertionError("a build without the native engine opened a STEP file");
    }

    static void triangleLimitFollowsTheMemory() throws Exception {
        require(MeshModel.triangleLimit(256L << 20) == 671_088, "" + MeshModel.triangleLimit(256L << 20));
        require(MeshModel.triangleLimit(4L << 30) == 2_000_000, "" + MeshModel.triangleLimit(4L << 30));
    }

    static void unusedSettingsAreListed() throws Exception {
        Slicer.Config config = new Slicer.Config();
        Slicer.Result result = AppFilesCheck.slice(AppFilesCheck.box20(), config);
        String unused = String.join("\n", Slicer.unusedSettings(config, result));
        require(unused.contains("Seam position") && unused.contains("Bridge speed"), unused);
        require(!unused.contains("Support") && !unused.toLowerCase(java.util.Locale.US).contains("perimeter"), unused);
        config.supports = true;
        require(String.join("\n", Slicer.unusedSettings(config, result)).contains("Support"), "support settings");
        Slicer.Result other = new Slicer.Result(result.gcode, result.layers, result.filamentMm, 0, "another-engine", true, -1f, -1f);
        require(Slicer.unusedSettings(config, other).isEmpty(), "another engine has its own rules");
    }

    static void droppedUndoStepsAreCounted() throws Exception {
        File file = AppFilesCheck.modelFile("box.stl", 20f);
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        ArrayList<ModelHistoryStore.Timeline> history = AppFilesCheck.longHistory(file, plates);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        int dropped = ProjectArchive.write(bytes, 0, plates, new Slicer.Config(), AppFilesCheck.files(), null, null, history);
        int kept = 0;
        for (ModelHistoryStore.Timeline timeline : ProjectArchive.read(new ByteArrayInputStream(bytes.toByteArray()),
                new File(AppFilesCheck.folder, "opened")).history) kept += timeline.entries.size();
        require(dropped > 0 && dropped + kept == 4 * 32, "dropped " + dropped + ", kept " + kept);
        ArrayList<PlateStore.Plate> small = new ArrayList<>();
        small.add(plates.get(0));
        require(ProjectArchive.write(new ByteArrayOutputStream(), 0, small, new Slicer.Config(), AppFilesCheck.files(), null, null, null) == 0, "nothing to drop");
    }

    static void previousProjectComesBackWhole() throws Exception {
        File file = AppFilesCheck.modelFile("box.stl", 20f);
        PlateStore plates = new PlateStore(new MemoryPreferences());
        ModelHistoryStore history = new ModelHistoryStore(new MemoryPreferences());
        ArrayList<MeshModel.PartTransform> parts = AppFilesCheck.parts(2, 5f);
        PlateStore.Plate first = AppFilesCheck.plate(0, parts, true, file), second = AppFilesCheck.plate(1, new ArrayList<>(), false, file);
        plates.save(first); plates.save(second); plates.setActiveIndex(1);
        history.resetDocument(0, AppFilesCheck.plate(0, new ArrayList<>(), true, file), "Opened");
        history.append(0, first, "Moved a part");
        Slicer.Config config = new Slicer.Config();
        config.perimeters = 4;
        PreviousProject previous = new PreviousProject(new MemoryPreferences());
        require(!previous.exists(), "nothing is kept at first");
        previous.keep("Lamp", plates, history, config, new org.json.JSONArray("[{\"id\":\"pla\"}]"), null);
        plates.clear(); history.clearAll();
        ProjectArchive.ImportedProject back = previous.load();
        require("Lamp".equals(previous.name()) && previous.exists(), "name");
        require(back.plates.size() == 2 && back.activePlateIndex == 1, "plates");
        require(back.plates.get(0).geometryRepairEnabled && back.plates.get(0).partTransforms.size() == 2, "plate settings");
        require(back.config.perimeters == 4, "recipe");
        require(back.inventorySnapshot != null && back.inventorySnapshot.length() == 1, "inventory");
        history.importTimelines(back.history);
        require(history.canUndo(0), "undo steps");
        require(!previous.referencedPlates().isEmpty(), "its models stay on the phone");
    }

    static void starterModelIsNotWork() throws Exception {
        ModelHistoryStore history = new ModelHistoryStore(new MemoryPreferences());
        File file = AppFilesCheck.modelFile("box.stl", 20f);
        PlateStore.Plate plate = AppFilesCheck.plate(0, new ArrayList<>(), false, file);
        PlateStore.Plate starter = new PlateStore.Plate(0, "Plate 1", plate.uris,
                new ArrayList<>(java.util.Collections.singletonList(PreviousProject.STARTER)), 1f, 0f, 0f, 0f, -1, new ArrayList<>(), false);
        require(PreviousProject.isWork(plate, history), "an imported model is work");
        require(!PreviousProject.isWork(starter, history), "the starter model is not");
        history.resetDocument(0, starter, "Opened");
        history.append(0, new PlateStore.Plate(0, "Plate 1", starter.uris, starter.names, 2f, 0f, 0f, 0f, -1, new ArrayList<>(), false), "Scaled");
        require(PreviousProject.isWork(starter, history), "a changed starter model is");
        require(!PreviousProject.isWork(PlateStore.Plate.empty(0), history), "an empty plate is not");
    }

    static void batchReviewNamesThePlates() throws Exception {
        ProfileCatalog.Profile profile;
        try (FileInputStream input = new FileInputStream(System.getProperty("profile"))) { profile = ProfileCatalog.load(input); }
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        File file = AppFilesCheck.modelFile("box.stl", 20f);
        for (int index = 0; index < 3; index++) plates.add(AppFilesCheck.plate(index, new ArrayList<>(), false, file));
        PreparationValidator.Report report = BatchReview.check(plates, new Slicer.Config(), profile, plate -> {
            if (plate.index == 2) throw new IOException("the file is gone");
            return ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", plate.index == 1 ? 178f : 20f, 20f, 10f)
                    .transformed("box", plate.index == 1 ? 1.4f : 1f, 0f);
        });
        require(!report.isReady(), "a plate too wide for the bed stops the batch");
        String errors = String.join("\n", report.errors);
        require(errors.contains("Plate 2:") && errors.contains("Plate 3:") && errors.contains("the file is gone") && !errors.contains("Plate 1"), errors);
    }

    static void partLimitIsSharedBySavesAndArchives() throws Exception {
        int most = PlateStore.MAX_PART_TRANSFORMS;
        ProjectStore saved = new ProjectStore(new MemoryPreferences());
        ArrayList<MeshModel.PartTransform> longest = new ArrayList<>();
        for (int index = 0; index < most; index++)
            longest.add(new MeshModel.PartTransform(1.0123457f, -133.12346f, -101.23457f, -102.34568f, -123.456784f, -112.345678f));
        saved.savePartTransforms(longest);
        require(saved.savedPartTransforms(most).size() == most, "a full plate of moved parts comes back");
        new PlateStore(new MemoryPreferences()).save(AppFilesCheck.plate(0, AppFilesCheck.parts(most, 1f), false, AppFilesCheck.modelFile("box.stl", 20f)));
        try { new ProjectStore(new MemoryPreferences()).savePartTransforms(AppFilesCheck.parts(most + 1, 1f)); }
        catch (RuntimeException expected) { return; }
        throw new AssertionError("one part too many was saved");
    }
}
