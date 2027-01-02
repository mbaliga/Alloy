package com.mbaliga.alloy;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;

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

    static void aMaterialIsCalledWhatPeopleCallIt() throws Exception {
        for (String[] each : new String[][]{{"Bambu PETG HF @BBL A1M 0.4 nozzle", "PETG HF"}, {"Bambu PLA Basic", "PLA Basic"}, {"Generic PLA", "Generic PLA"}, {"@BBL A1", "@BBL A1"}, {null, "Unknown material"}})
            require(each[1].equals(MaterialWords.name(each[0])), each[0] + " reads " + MaterialWords.name(each[0]));
        for (String[] each : new String[][]{{"Bambu Lab A1 Mini · 0.4 mm · PLA Basic", "A1 mini"}, {"Bambu Lab A1 · 0.4 mm · PLA Basic", "A1"}, {"Bambu Lab P1S · 0.4 mm · PLA Basic", "P1S"}, {null, "A1 mini"}, {"A printer with a name that never ends", "A printer with a name th…"}})
            require(each[1].equals(MaterialWords.printer(each[0])), each[0] + " reads " + MaterialWords.printer(each[0]));
        // Flexible material never goes through a feeder, and nobody is told otherwise.
        for (String printer : new String[]{"bambu.a1-mini", "bambu.a1", "bambu.p1s"}) {
            require(MaterialWords.feeding(printer, "TPU", "Bambu TPU 95A").equals("From the holder only"), printer);
            require(MaterialWords.feeding(printer, "TPU", "Bambu TPU 95A HF").endsWith("dry it first"), printer);
            require(MaterialWords.guidance(printer).contains("not approved for printing"), printer);
        }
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

    /** The engine of the ordinary build prints one kind of support, and every text about it says which. */
    static void supportIsCalledWhatItIs() throws Exception {
        for (String style : new String[]{"organic", "tree", "grid", null}) {
            Slicer.Config config = new Slicer.Config();
            config.supports = true;
            if (style != null) config.nativeSettings.put("support_material_style", style);
            Slicer.Result result = AppFilesCheck.slice(AppFilesCheck.box20(), config);
            require(result.gcode.contains("; support_mode = conservative_grid"), "what the file says");
            java.io.ByteArrayOutputStream packed = new java.io.ByteArrayOutputStream();
            GcodePackageWriter.write(AppFilesCheck.box20(), result, config, packed, null);
            StringBuilder inside = new StringBuilder();
            try (java.util.zip.ZipInputStream zip = new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(packed.toByteArray()))) {
                while (zip.getNextEntry() != null) inside.append(new String(zip.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
            }
            String review = PreparationValidator.validate(AppFilesCheck.box20(), config, null).message();
            for (String text : new String[]{review, SupportEngineStatus.detail(config, result), inside.toString()}) {
                require(!text.contains("SliceBeam") && !text.contains("organic output") && !text.contains("tree path"), style + " is said to come from another engine");
                require(text.contains("simple grid"), style + " does not name the grid");
            }
        }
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
        previous.keep("Lamp", plates, history, PlateRecipes.one(config), new org.json.JSONArray("[{\"id\":\"pla\"}]"));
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
        require(!PreviousProject.isWork(PlateStore.Plate.empty(1), history), "an empty plate is not");
        history.append(0, PlateStore.Plate.empty(0), "Cleared");
        require(PreviousProject.isWork(PlateStore.Plate.empty(0), history), "a plate that was cleared has its steps to lose");
        history.resetDocument(0, starter, "Opened");
        history.append(0, PlateStore.Plate.empty(0), "Cleared");
        require(!PreviousProject.isWork(PlateStore.Plate.empty(0), history), "but not where it only held the starter model");
        // The same plate in another place of the project.
        PlateStore.Plate moved = new PlateStore.Plate(0, "Plate 1  ·  box.stl", plate.uris, plate.names, 2f, 0f, 0f, 0f, -1, new ArrayList<>(), false).at(2);
        require(moved.index == 2 && moved.name.equals("Plate 3  ·  box.stl") && moved.scale == 2f, moved.name);
    }

    static void batchReviewNamesThePlates() throws Exception {
        ProfileCatalog.Profile profile;
        try (FileInputStream input = new FileInputStream(System.getProperty("profile"))) { profile = ProfileCatalog.load(input); }
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        File file = AppFilesCheck.modelFile("box.stl", 20f);
        for (int index = 0; index < 3; index++) plates.add(AppFilesCheck.plate(index, new ArrayList<>(), false, file));
        PreparationValidator.Report report = BatchReview.check(plates, new PlateRecipes(new PlateRecipes.Recipe(new Slicer.Config(), profile)), plate -> {
            if (plate.index == 2) throw new IOException("Model source is not readable");
            return ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", plate.index == 1 ? 178f : 20f, 20f, 10f)
                    .transformed("box", plate.index == 1 ? 1.4f : 1f, 0f);
        });
        require(!report.isReady(), "a plate too wide for the bed stops the batch");
        String errors = String.join("\n", report.errors);
        require(errors.contains("Plate 2:") && errors.contains("Plate 3:") && errors.contains(JobFailure.DAMAGED) && !errors.contains("source") && !errors.contains("Plate 1"), errors);
    }

    static void partLimitIsSharedBySavesAndArchives() throws Exception {
        int most = PlateStore.MAX_PART_TRANSFORMS;
        ProjectStore saved = new ProjectStore(new MemoryPreferences());
        ArrayList<MeshModel.PartTransform> longest = new ArrayList<>();
        for (int index = 0; index < most; index++)
            longest.add(new MeshModel.PartTransform(1.0123457f, -133.12346f, -101.23457f, -102.34568f, -123.456784f, -112.345678f));
        saved.savePartTransforms(longest);
        require(saved.savedPartTransforms(most).size() == most, "a full plate of moved parts comes back");
        require(saved.savedPartTransforms(most + 40).size() == most, "a model with more parts than can be moved keeps the places it has");
        require(most == PlateStore.MAX_MODELS, "every model a plate holds has its own place");
        new PlateStore(new MemoryPreferences()).save(AppFilesCheck.plate(0, AppFilesCheck.parts(most, 1f), false, AppFilesCheck.modelFile("box.stl", 20f)));
        try { new ProjectStore(new MemoryPreferences()).savePartTransforms(AppFilesCheck.parts(most + 1, 1f)); }
        catch (RuntimeException expected) { return; }
        throw new AssertionError("one part too many was saved");
    }

    static void whatIsSavedIsCalledAfterTheModel() throws Exception {
        java.io.File lamp = AppFilesCheck.modelFile("Desk lamp (v2).step.stl", 20f), hook = AppFilesCheck.modelFile("Hook.3mf", 20f);
        ArrayList<PlateStore.Plate> plates = new ArrayList<>(java.util.Arrays.asList(PlateStore.Plate.empty(0), AppFilesCheck.plate(3, new ArrayList<>(), false, hook)));
        require(FileNames.forProject(plates).equals("Hook"), FileNames.forProject(plates));
        plates.add(AppFilesCheck.plate(2, new ArrayList<>(), false, lamp, hook));
        require(FileNames.forProject(plates).equals("Desk_lamp_v2-2-plates"), FileNames.forProject(plates));
        require(FileNames.forProject(new ArrayList<>()).equals("Alloy-project"), "nothing to be called after");
        require(FileNames.forSaving("\u0926\u0940\u092a\u0915.stl").equals("\u0926\u0940\u092a\u0915"), "letters of every language");
        require(FileNames.forSaving("../..\\a:b\n\u202e*?.GCODE.3MF").equals("a_b"), FileNames.forSaving("../..\\a:b\n\u202e*?.GCODE.3MF"));
        for (String nothing : new String[]{null, "", " ", "...", ".stl", "\u2728"}) require(FileNames.forSaving(nothing).equals("Alloy"), nothing + ": " + FileNames.forSaving(nothing));
        String longest = FileNames.forSaving(new String(new char[100]).replace("\0", "\ud801\udc00\u0915"));
        require(longest.getBytes(java.nio.charset.StandardCharsets.UTF_8).length <= 150 && !Character.isHighSurrogate(longest.charAt(longest.length() - 1)), longest);
    }

    static void longFileNamesKeepTheirUndoSteps() throws Exception {
        String name = String.join("", java.util.Collections.nCopies(6, "bracket for the left hinge ")) + ".stl";
        File file = AppFilesCheck.modelFile("box.stl", 20f);
        MemoryPreferences plates = new MemoryPreferences(), steps = new MemoryPreferences();
        java.util.function.Function<Float, PlateStore.Plate> onScreen = scale -> new PlateStore.Plate(0, "Plate 1  ·  " + name, new ArrayList<>(Arrays.asList(android.net.Uri.fromFile(file))),
                new ArrayList<>(Arrays.asList(name)), scale, 0f, 0f, 0f, -1, new ArrayList<>(), false);
        new ModelHistoryStore(steps).resetDocument(0, onScreen.apply(1f), "Opened");
        for (int step = 1; step <= 5; step++) {
            // Each change first makes sure the history is still about what is on screen.
            require(!new ModelHistoryStore(steps).ensureCurrent(0, onScreen.apply((float) step), "Current model"), "step " + step + " lost the ones before it");
            new PlateStore(plates).save(onScreen.apply(step + 1f));
            new ModelHistoryStore(steps).append(0, onScreen.apply(step + 1f), "Scaled");
            require(!new ModelHistoryStore(steps).ensureCurrent(0, new PlateStore(plates).plateAt(0), "Recovered plate"), "the saved plate is another one");
        }
        for (float scale = 5f; scale >= 1f; scale--) AppFilesCheck.near(scale, new ModelHistoryStore(steps).undo(0).scale, 0f, "undo");
        require(onScreen.apply(1f).names.get(0).endsWith(".stl"), "the ending says what the file is");
    }

    static void lookingAroundDuringABatchKeepsItsResult() throws Exception {
        File file = AppFilesCheck.modelFile("box.stl", 20f);
        PlateStore.Plate plate = AppFilesCheck.plate(0, AppFilesCheck.parts(2, 5f), false, file);
        PlateStore.Plate focused = new PlateStore.Plate(0, plate.name, plate.uris, plate.names, 1f, 0f, 0f, 0f, 1, plate.partTransforms, false);
        PlateStore.Plate moved = new PlateStore.Plate(0, plate.name, plate.uris, plate.names, 1f, 5f, 0f, 0f, -1, plate.partTransforms, false);
        PlateStore.Plate second = AppFilesCheck.plate(2, new ArrayList<>(), false, file);
        Slicer.Config recipe = new Slicer.Config();
        String asked = BatchSliceRequestStore.fingerprint(new ArrayList<>(Arrays.asList(plate, second)), recipe);
        require(asked.equals(BatchSliceRequestStore.fingerprint(new ArrayList<>(Arrays.asList(focused, second)), recipe)), "a tap on a part is taken for an edit");
        require(asked.equals(BatchSliceRequestStore.fingerprint(new ArrayList<>(Arrays.asList(plate, PlateStore.Plate.empty(1), second)), recipe)), "a new empty plate is taken for an edit");
        require(!asked.equals(BatchSliceRequestStore.fingerprint(new ArrayList<>(Arrays.asList(moved, second)), recipe)), "a turned model goes unnoticed");
        require(!asked.equals(BatchSliceRequestStore.fingerprint(new ArrayList<>(Arrays.asList(plate)), recipe)), "a missing plate goes unnoticed");
    }

    interface Step { void run() throws Exception; }

    private static void says(String words, Step step) throws Exception {
        try { step.run(); }
        catch (Exception expected) {
            require(JobFailure.reason(expected).contains(words), "“" + words + "” is not in " + JobFailure.reason(expected));
            return;
        }
        throw new AssertionError("nothing was said where “" + words + "” belongs");
    }

    static void aCommaMeansAPointAndNeverAThousand() throws Exception {
        require(FieldValues.number("0,12", 0f, 1f) == 0.12f && FieldValues.number(" -3,5 ", -5f, 5f) == -3.5f && FieldValues.number("0,125", 0f, 1f) == 0.125f, "a comma is a point");
        require(FieldValues.read("137,4", "137.46", 137.4567f) == 137.4f, "in every box");
        for (String thousand : new String[]{"1,000", "10,000", "-1,000", "1,000,000", "1,000.5"}) says("Leave the comma out", () -> FieldValues.number(thousand, -1e9f, 1e9f));
        for (String none : new String[]{"", "1,2,3", "x", ","}) says("Enter a number from", () -> FieldValues.number(none, -5f, 5f));
    }

    static void connectingAPrinterAnswersInPlainWords() throws Exception {
        for (String address : new String[]{"my printer", "http://192.168.1.20", "192.168.1.20:8883", "user@printer", "[192.168.1.20]"}) says("Type only the address, like 192.168.1.20", () -> PrinterHostValidator.require(address));
        says("go from 0 to 255", () -> PrinterHostValidator.require("300.1.1.1"));
        says("Type the address of the printer", () -> PrinterHostValidator.require(" "));
        for (String serial : new String[]{"01P#0", "01P 00A", "01\u0007P"}) says("Letters and digits only", () -> PrinterCredentialStore.Credentials.requireSerial(serial));
        says("Type the serial number", () -> PrinterCredentialStore.Credentials.requireSerial(""));
        says("Type the access code", () -> PrinterCredentialStore.Credentials.requireAccessCode(""));
        says("The fingerprint has 64 letters and digits", () -> PrinterCredentialStore.Credentials.normalizeFingerprint("abc"));
        for (String service : new String[]{"images", "http://x.com", "https://", "https://a b"}) says("starting with https://", () -> VisualizationCredentialStore.Credentials.endpoint(service));
    }

    static void copiesAndOutlinesSayWhatToChange() throws Exception {
        MeshModel box = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", 50f, 40f, 10f);
        // The number it names is the most that fits.
        says("The plate has room for 12. Make 12 or fewer", () -> ModelWorkbench.createArray("box", box, 13));
        require(ModelWorkbench.createArray("box", box, 12).parts.length == 12, "as it says");
        says("no room for a second one", () -> ModelWorkbench.createArray("box", ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", 150f, 150f, 10f), 2));
        says("has a dent", () -> ModelWorkbench.createExtrudedPolygon("a", new float[][]{{-20f, -20f}, {20f, -20f}, {0f, 0f}, {20f, 20f}, {-20f, 20f}}, 10f));
        says("Two corners in a row are the same", () -> ModelWorkbench.createExtrudedPolygon("a", new float[][]{{0f, 0f}, {0f, 0f}, {9f, 9f}}, 10f));
        says("its corners lie on one line", () -> ModelWorkbench.createExtrudedPolygon("a", new float[][]{{0f, 0f}, {9f, 0f}, {18f, 0f}}, 10f));
    }

    static void aProjectOfANewerAlloySaysSo() throws Exception {
        says("This project was saved with a newer Alloy. Update the app, then open it again.", () -> ProjectArchive.read(new ByteArrayInputStream(
                AppFilesCheck.zip(ProjectArchive.MANIFEST, "{\"format\":\"alloy-project\",\"version\":999}")), new java.io.File(AppFilesCheck.folder, "newer")));
    }

    static void aFullZipOpensAndStaysOpen() throws Exception {
        StringBuilder corner = new StringBuilder("solid corner\n");
        for (String side : new String[]{"0 0 0,0 9 0,9 0 0", "0 0 0,9 0 0,0 0 H", "0 0 0,0 0 H,0 9 0", "9 0 0,0 9 0,0 0 H"})
            corner.append("facet normal 0 0 0\nouter loop\nvertex ").append(side.replace(",", "\nvertex ")).append("\nendloop\nendfacet\n");
        for (int count : new int[]{33, 64, 65}) {
            String[] entries = new String[count * 2];
            for (int index = 0; index < count; index++) { entries[index * 2] = "part " + index + ".stl"; entries[index * 2 + 1] = corner.toString().replace("H", "" + (index + 1)) + "endsolid corner\n"; }
            ArrayList<ModelBundleExtractor.Extracted> files;
            try { files = ModelBundleExtractor.extract(AppFilesCheck.folder, new ByteArrayInputStream(AppFilesCheck.zip(entries))); }
            catch (IOException refused) {
                require(count == 65 && refused.getMessage().contains("64"), count + ": " + refused.getMessage());
                continue;
            }
            require(count <= 64, count + " models are taken");
            ArrayList<MeshModel> models = new ArrayList<>(); ArrayList<android.net.Uri> uris = new ArrayList<>(); ArrayList<String> names = new ArrayList<>();
            for (ModelBundleExtractor.Extracted file : files) {
                try (FileInputStream input = new FileInputStream(file.materialized.file)) { models.add(MeshModel.read(file.displayName, input)); }
                uris.add(file.materialized.uri); names.add(file.displayName);
            }
            require(MeshModel.combine("all", models, null, 180f).parts.length == count, "parts");
            PlateStore.Plate plate = new PlateStore.Plate(0, "All", uris, names, 1f, 0f, 0f, 0f, -1, new ArrayList<>(), false, 180f);
            PlateStore plates = new PlateStore(new MemoryPreferences());
            plates.save(plate);
            require(plates.plateAt(0).uris.size() == count, "the plate");
            ProjectStore project = new ProjectStore(new MemoryPreferences());
            ArrayList<String> longNames = new ArrayList<>();
            for (int index = 0; index < count; index++) longNames.add(String.join("", java.util.Collections.nCopies(150, "" + (char) ('a' + index % 26))));
            project.saveModels(uris, longNames);
            require(project.savedProject().uris.size() == count, "the checkpoint");
            require(AppFilesCheck.archived(plates.plates(), null).plates.get(0).uris.size() == count, "the project file");
            String job = BatchSliceRequestStore.newJobId();
            BatchSliceRequestStore.write(AppFilesCheck.folder, new android.content.ContentResolver(), job, plates.plates(), new Slicer.Config(), "plates");
            require(BatchSliceRequestStore.read(AppFilesCheck.folder, job).plates.get(0).uris.size() == count, "the batch");
        }
    }

    // Forms on screen while something changes underneath

    private static final class Paper implements OpenForms.Window {
        boolean open = true, typed;
        @Override public boolean isOpen() { return open; }
        @Override public boolean hasEntries() { return typed; }
        @Override public void close() { open = false; }
    }

    static void aFormClosesWhenWhatItShowsChanges() throws Exception {
        OpenForms forms = new OpenForms();
        Paper recipe = new Paper(), review = new Paper(), picker = new Paper(), pairing = new Paper(), part = new Paper();
        forms.opened(pairing);
        forms.opened(part, OpenForms.About.MODEL);
        forms.opened(recipe, OpenForms.About.RECIPE);
        forms.opened(review, OpenForms.About.RECIPE);
        forms.opened(picker, OpenForms.About.MODEL, OpenForms.About.RECIPE);
        recipe.typed = true;
        // Another material is chosen on top of the recipe form: the numbers of the old one must not be there to be applied.
        require(forms.changed(OpenForms.About.RECIPE), "what was typed is lost, which has to be said");
        require(!recipe.open && !review.open && !picker.open, "a form about the old recipe is still open");
        require(pairing.open && part.open, "a form about something else was closed");
        require(!forms.changed(OpenForms.About.RECIPE) && !forms.changed(), "nothing is open about it any more");

        // A form that does its own work is not told that things changed under it, but the ones around it are.
        Paper around = new Paper(), working = new Paper();
        around.typed = working.typed = true;
        forms.opened(around, OpenForms.About.RECIPE);
        forms.opened(working, OpenForms.About.RECIPE);
        forms.works(working, true);
        require(forms.changed(OpenForms.About.RECIPE) && working.open && !around.open, "the form at work");
        forms.works(working, false);
        working.typed = false;
        require(!forms.changed(OpenForms.About.RECIPE, OpenForms.About.MODEL) && !working.open && !part.open, "nothing typed, nothing to say");

        // One that was closed by hand stays closed and is not counted.
        Paper gone = new Paper();
        gone.typed = true;
        forms.opened(gone, OpenForms.About.STOCK);
        gone.open = false;
        require(!forms.changed(OpenForms.About.STOCK), "it was closed already");
        // A question about the file of one plate waits there, whatever becomes of the others.
        Paper file = new Paper(), second = new Paper();
        forms.opened(1, file, OpenForms.About.FILE, OpenForms.About.RECIPE);
        forms.opened(second, OpenForms.About.RECIPE);
        forms.changed(OpenForms.About.RECIPE, OpenForms.About.MODEL, OpenForms.About.SLICE);
        forms.changed(0, OpenForms.About.RECIPE, OpenForms.About.FILE);
        forms.changedElsewhere(2, OpenForms.About.RECIPE, OpenForms.About.FILE);
        require(file.open && !second.open, "a question went with another plate");
        forms.changedElsewhere(1, OpenForms.About.FILE);
        require(!file.open, "the file of its own plate is gone");
    }

    static void aBatchCancelledWhileItIsSavedLeavesNothing() throws Exception {
        String first = BatchSliceRequestStore.newJobId(), second = BatchSliceRequestStore.newJobId();
        BatchSliceJobStore store = new BatchSliceJobStore(new MemoryPreferences());
        // The request is still being written when the person cancels; only then the writer comes to put it on record.
        store.cancel(first, "Batch slice cancelled");
        store.begin(first, "Plate 1", 2);
        require(store.recoverAfterRestart(false) == null, "a cancelled batch asks for a review: " + store.load());
        store.begin(second, "Plate 1", 2);
        require(store.load().state == BatchSliceJobStore.State.QUEUED, "the next batch starts");
        store.cancel(second, "Batch slice cancelled");
        require(store.recoverAfterRestart(false).state == BatchSliceJobStore.State.CANCELLED, "cancelled after it was on record");
    }
}
