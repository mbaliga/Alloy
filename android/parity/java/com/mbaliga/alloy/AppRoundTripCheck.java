package com.mbaliga.alloy;

import android.content.ContentResolver;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;

/** Every file the app writes can be opened by the app again, and holds the same; test_app_files.py runs these one by one. */
public final class AppRoundTripCheck {
    private static File folder;

    public static void main(String[] args) throws Exception {
        folder = new File(args[1]);
        AppFilesCheck.folder = folder;
        AppRoundTripCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    private static final File ASSETS = new File(System.getProperty("profile")).getParentFile().getParentFile();

    private static BundledPresets catalogue() throws IOException {
        return BundledPresets.load(new android.content.res.AssetManager() {
            @Override public InputStream open(String path) throws IOException { return new FileInputStream(new File(ASSETS, path)); }
        });
    }

    private static byte[] text(JSONObject json) { return json.toString().getBytes(StandardCharsets.UTF_8); }

    /** What a profile holds, apart from its name in the app. */
    private static String values(ProfileCatalog.Profile profile) throws Exception {
        JSONObject json = ProfileCatalog.encode(profile);
        for (String key : new String[]{"id", "verified", "native_settings"}) json.remove(key);
        return new java.util.TreeMap<>(profile.nativeSettings) + json.toString();
    }

    private static void refused(String what, String word, java.util.concurrent.Callable<?> opening) throws Exception {
        try { opening.call(); } catch (IOException refusal) {
            require(refusal.getMessage().contains(word), what + ": " + refusal.getMessage());
            return;
        }
        throw new AssertionError(what + " was opened");
    }

    // ---- the profile

    static void anExportedProfileOpensAgain() throws Exception {
        ProfileCatalog.Profile using = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        for (File file : new File(ASSETS, "profiles").listFiles()) {
            if (!file.getName().endsWith(".json")) continue;
            ProfileCatalog.Profile bundled = AppRecipeCheck.bundled(file.getName());
            ProfileCatalog.Imported back = ProfileCatalog.importPresets(using, new byte[][]{ProfileCatalog.serialize(bundled)}, catalogue());
            require(back.profile.id.equals(bundled.id) && values(back.profile).equals(values(bundled)), file.getName() + " came back as " + back.profile.id);
            require(back.notes.isEmpty(), "nothing is taken from the recipe in use: " + back.notes);
        }
    }

    static void anImportedProfileOpensAgain() throws Exception {
        ProfileCatalog.Profile using = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        JSONObject preset = new JSONObject().put("type", "process").put("name", "Mine").put("layer_height", "0.16").put("wall_loops", "4");
        ProfileCatalog.Profile imported = ProfileCatalog.importPresets(using, new byte[][]{text(preset)}, catalogue()).profile;
        ProfileCatalog.Profile back = ProfileCatalog.importPresets(AppRecipeCheck.bundled("p1s-0.4-pla-basic.json"), new byte[][]{ProfileCatalog.serialize(imported)}, catalogue()).profile;
        require(back.id.equals(imported.id) && values(back).equals(values(imported)), values(back));
        Slicer.Config config = new Slicer.Config();
        config.supports = true;
        ProfileCatalog.Profile ofProject = ProfileCatalog.forProject(new android.content.res.AssetManager() {
            @Override public InputStream open(String path) throws IOException { return new FileInputStream(new File(ASSETS, path)); }
        }, null, config);
        back = ProfileCatalog.importPresets(using, new byte[][]{ProfileCatalog.serialize(ofProject)}, catalogue()).profile;
        require(back.id.equals(ofProject.id) && values(back).equals(values(ofProject)), "the profile made for an old project");
    }

    static void aChangedProfileKeepsItsOwnValues() throws Exception {
        ProfileCatalog.Profile using = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        // The same name as one of the app's profiles, with a value of its own, and a claim that nobody here has checked.
        JSONObject changed = ProfileCatalog.encode(using).put("verified", true);
        changed.getJSONObject("process").put("perimeters", using.perimeters + 3);
        ProfileCatalog.Profile back = ProfileCatalog.importPresets(using, new byte[][]{text(changed)}, catalogue()).profile;
        require(back.perimeters == using.perimeters + 3 && !back.verified, "its own values, unchecked");
        // Only an imported profile is kept in full; one of the app's own is found by its name the next time.
        require(ProfileCatalog.isImported(back), "after a restart it would be " + back.id + " as the app has it");
        refused("a profile beside presets", "without other files", () -> ProfileCatalog.importPresets(using,
                new byte[][]{ProfileCatalog.serialize(using), text(new JSONObject().put("type", "process").put("name", "Mine"))}, catalogue()));
        JSONObject broken = ProfileCatalog.encode(using);
        broken.remove("filament");
        refused("half a profile", "could not be read", () -> ProfileCatalog.importPresets(using, new byte[][]{text(broken)}, catalogue()));
    }

    // ---- the presets that the desktop programs save

    static void aPresetSavedByItsUserIsKnownByItsSettingsId() throws Exception {
        ProfileCatalog.Profile using = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        JSONObject filament = new JSONObject().put("from", "User").put("inherits", "Bambu PLA Basic @BBL A1M").put("name", "My PLA").put("version", "1.9.0.2")
                .put("filament_settings_id", new JSONArray().put("My PLA")).put("nozzle_temperature", new JSONArray().put("213"));
        ProfileCatalog.Profile made = ProfileCatalog.importPresets(using, new byte[][]{text(filament)}, catalogue()).profile;
        require(made.filamentName.equals("My PLA") && made.nozzleTemperature == 213f, made.filamentName + " " + made.nozzleTemperature);
        require(made.printerId.equals(using.printerId), "the printer stays");
        JSONObject process = new JSONObject().put("from", "User").put("inherits", "0.20mm Standard @BBL A1M").put("name", "My walls").put("print_settings_id", "My walls").put("wall_loops", "5");
        made = ProfileCatalog.importPresets(using, new byte[][]{text(process), text(filament)}, catalogue()).profile;
        require(made.perimeters == 5 && made.nozzleTemperature == 213f, "both presets");
        // Saved whole, a printer preset names its model as a project does, and it is still only a printer.
        JSONObject machine = new JSONObject().put("from", "User").put("inherits", "").put("name", "My printer").put("printer_settings_id", "My printer").put("printer_model", "Voron 2.4")
                .put("default_print_profile", "0.20mm Standard").put("printable_area", new JSONArray().put("0x0").put("250x0").put("250x250").put("0x250")).put("printable_height", "240").put("nozzle_diameter", new JSONArray().put("0.6"));
        ProfileCatalog.Imported whole = ProfileCatalog.importPresets(using, new byte[][]{text(machine)}, catalogue());
        require(whole.profile.bedX == 250f && whole.profile.nozzle == 0.6f && whole.profile.name.startsWith("My printer"), whole.profile.name);
        require(whole.notes.toString().contains("filament"), "and it says that the filament stays: " + whole.notes);
        // A project names all three.
        JSONObject project = new JSONObject().put("name", "project_settings").put("printer_model", "Bambu Lab A1 mini").put("printer_settings_id", "a").put("print_settings_id", "b")
                .put("filament_settings_id", new JSONArray().put("c")).put("layer_height", "0.12");
        require(ProfileCatalog.importPresets(using, new byte[][]{text(project)}, catalogue()).profile.layerHeight == 0.12f, "the settings of a project");
        refused("a file about something else", "not a printer, process or filament preset", () -> ProfileCatalog.importPresets(using, new byte[][]{"{\"colour\":\"blue\"}".getBytes("UTF-8")}, catalogue()));
        refused("a text", "not a preset", () -> ProfileCatalog.importPresets(using, new byte[][]{"; G-code".getBytes("UTF-8")}, catalogue()));
        refused("a package", "package", () -> ProfileCatalog.importPresets(using, new byte[][]{AppFilesCheck.zip("a", "b")}, catalogue()));
    }

    // ---- the project, with its inventory and history

    static void aSavedProjectOpensAgainAsItWas() throws Exception {
        File file = AppFilesCheck.modelFile("Lampe 1.stl", 20f);
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        plates.add(AppFilesCheck.plate(0, AppFilesCheck.parts(3, 4f), true, file));
        plates.add(AppFilesCheck.plate(1, new ArrayList<>(), false, file, file));
        ProfileCatalog.Profile profile = AppRecipeCheck.bundled("a1-mini-0.4-petg-basic.json");
        Slicer.Config config = new Slicer.Config();
        profile.applyTo(config);
        config.infill = 0.37f;
        InventoryStore inventory = new InventoryStore(new MemoryPreferences());
        InventoryStore.Item glue = inventory.addCustom("Glue stick", "Consumable", "pcs", 3, 1, 0, "Keep it closed");
        ModelHistoryStore history = new ModelHistoryStore(new MemoryPreferences());
        history.resetDocument(0, AppFilesCheck.plate(0, new ArrayList<>(), true, file), "Opened");
        history.append(0, plates.get(0), "Moved a part");
        byte[] first = project(1, plates, config, inventory, history.exportTimelines(), profile);
        ProjectArchive.ImportedProject back = ProjectArchive.read(new ByteArrayInputStream(first), new File(folder, "opened"));
        require(back.activePlateIndex == 1 && back.plates.size() == 2 && back.plates.get(1).names.equals(plates.get(1).names), "plates");
        require(back.plates.get(0).partTransforms.toString().length() > 0 && back.plates.get(0).partTransforms.size() == 3, "parts");
        require(Arrays.equals(Files.readAllBytes(new File(back.plates.get(0).uris.get(0).getPath()).toPath()), Files.readAllBytes(file.toPath())), "the model, byte for byte");
        require(BatchSliceRequestStore.encodeConfig(back.config).toString().equals(BatchSliceRequestStore.encodeConfig(config).toString()), "recipe");
        require(values(back.profile).equals(values(profile)), "profile");
        InventoryStore phone = new InventoryStore(new MemoryPreferences());
        phone.restoreSnapshot(back.inventorySnapshot);
        require(phone.snapshot().toString().equals(inventory.snapshot().toString()) && phone.snapshot().toString().contains(glue.id), "inventory");
        ModelHistoryStore steps = new ModelHistoryStore(new MemoryPreferences());
        steps.importTimelines(back.history);
        require(steps.canUndo(0) && steps.exportTimelines().size() == 1, "undo steps");
        // What was opened can be saved and opened again.
        byte[] second = project(back.activePlateIndex, back.plates, back.config, phone, steps.exportTimelines(), back.profile);
        ProjectArchive.ImportedProject again = ProjectArchive.read(new ByteArrayInputStream(second), new File(folder, "again"));
        require(again.plates.size() == 2 && values(again.profile).equals(values(profile)) && again.inventorySnapshot.toString().equals(back.inventorySnapshot.toString()), "a second time");

        File saved = new File(folder, "saved.alloy.zip");
        Files.write(saved.toPath(), first);
        refused("a project as a model", "Open a project", () -> { try (InputStream input = new FileInputStream(saved)) { return ModelBundleExtractor.extract(folder, input); } });
        refused("a project as a profile", "package", () -> ProfileCatalog.importPresets(profile, new byte[][]{first}, catalogue()));
        refused("models as a project", "not an Alloy project", () -> ProjectArchive.read(new ByteArrayInputStream(AppFilesCheck.zip("part.stl", "solid")), new File(folder, "none")));
        refused("a profile as a project", "not an Alloy project", () -> ProjectArchive.read(new ByteArrayInputStream(ProfileCatalog.serialize(profile)), new File(folder, "none")));
    }

    /** The phone: what it keeps between starts, and a plate that opens the way the screen opens it. */
    private static final class Phone {
        final MemoryPreferences platesKept = new MemoryPreferences(), stepsKept = new MemoryPreferences(), projectKept = new MemoryPreferences();
        final File files;
        PlateStore plates;
        ModelHistoryStore steps;
        PlateChange change;
        MeshModel model;

        Phone(String name) { files = new File(folder, name); start(); }

        void start() {
            plates = new PlateStore(platesKept);
            steps = new ModelHistoryStore(stepsKept);
            change = new PlateChange(plates, new ProjectStore(projectKept), steps);
        }

        void open(ProjectArchive.ImportedProject project) {
            steps.clearAll();
            plates.clear();
            for (PlateStore.Plate plate : project.plates) plates.save(plate);
            steps.importTimelines(project.history);
            plates.setActiveIndex(project.activePlateIndex);
        }

        /** Shows a plate; true when its undo steps started over. */
        boolean show(PlateStore.Plate plate, int step) throws Exception {
            ProjectStore saved = new ProjectStore(projectKept);
            change.begin(null, plate, step);
            float width = change.packingWidth(180f);
            ArrayList<Uri> uris = new ArrayList<>();
            ArrayList<MeshModel> models = new ArrayList<>();
            for (int index = 0; index < plate.uris.size(); index++) {
                ModelStore.Materialized file = ModelStore.materialize(files, new ContentResolver(), plate.uris.get(index), plate.names.get(index));
                uris.add(file.uri);
                models.add(PlateModel.read(new ContentResolver(), file, plate.names.get(index), saved.savedPiecesApart()));
            }
            model = PlateModel.together(plate.name, models, plate.names, saved.savedGeometryRepair(), width);
            java.util.Map<String, Uri> moved = PlateStore.moved(plate.uris, uris);
            plates.readdress(moved);
            steps.readdress(moved);
            change.arrived();
            PlateStore.Plate shown = new PlateStore.Plate(plate.index, plate.name, uris, plate.names, saved.savedScale(), saved.savedRotation(), saved.savedTiltX(),
                    saved.savedTiltY(), saved.savedSelectedPart(), saved.savedPartTransforms(model.parts.length), saved.savedPiecesApart(), saved.savedGeometryRepair(), width);
            plates.save(shown);
            return steps.ensureCurrent(plate.index, shown, "Recovered plate");
        }

        String kept() { return platesKept.getString("plates", "") + stepsKept.getString("state", ""); }
    }

    /** Saves, opens, looks at every plate, goes back and forth, slices all and starts again: at no point may anything be another project than before. */
    static void anOpenedProjectStaysTheSameWhateverIsLookedAt() throws Exception {
        File lamp = AppFilesCheck.modelFile("Lamp.stl", 20f), foot = AppFilesCheck.modelFile("Foot.stl", 30f), before = AppFilesCheck.modelFile("Before.stl", 10f);
        File twin = AppFilesCheck.modelFile("Lamp again.stl", 20f), pack = new File(folder, "Hook.stl");
        // A 3MF whose name says STL.
        Files.write(pack.toPath(), AppFilesCheck.zip("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                AppFilesCheck.model(AppFilesCheck.box(1, 30, 20, 10), "<item objectid=\"1\"/>")));
        ArrayList<PlateStore.Plate> plates = new ArrayList<>(Arrays.asList(AppFilesCheck.plate(0, AppFilesCheck.parts(1, 4f), true, lamp),
                AppFilesCheck.plate(1, new ArrayList<>(), false, lamp, foot, twin).packedFor(222f), AppFilesCheck.plate(2, new ArrayList<>(), false, pack)));
        ModelHistoryStore history = new ModelHistoryStore(new MemoryPreferences());
        for (PlateStore.Plate plate : plates) {
            history.resetDocument(plate.index, AppFilesCheck.plate(plate.index, new ArrayList<>(), false, before), "Opened");
            history.append(plate.index, plate, "Opened another");
            history.append(plate.index, AppFilesCheck.plate(plate.index, new ArrayList<>(), true, before, foot).packedFor(200f), "And another");
            history.undo(plate.index);
        }
        Slicer.Config config = new Slicer.Config();
        ProfileCatalog.Profile profile = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        profile.applyTo(config);
        InventoryStore inventory = new InventoryStore(new MemoryPreferences());
        byte[] saved = project(1, plates, config, inventory, history.exportTimelines(), profile);

        Phone phone = new Phone("phone");
        phone.open(ProjectArchive.read(new ByteArrayInputStream(saved), phone.files));
        String opened = phone.kept();
        String sliced = BatchSliceRequestStore.newJobId();
        String batch = BatchSliceRequestStore.write(phone.files, new ContentResolver(), sliced, phone.plates.plates(), config, "all");
        for (int round = 0; round < 2; round++) {
            for (int plate = 0; plate < 3; plate++) require(!phone.show(phone.plates.plateAt(plate), 0), "the undo steps of plate " + (plate + 1) + " started over");
            require(phone.kept().equals(opened), "looking at a plate changed it");
            require(BatchSliceRequestStore.fingerprint(phone.plates.plates(), config).equals(batch)
                    && BatchSliceRequestStore.read(phone.files, sliced).projectSha256.equals(batch), "what was sliced belongs to another project");
            ModelStore.prune(phone.files, phone.plates.plates(), phone.steps.referencedPlates());
            // The app starts again.
            phone.start();
        }
        for (int plate = 0; plate < 3; plate++) {
            require(phone.steps.canUndo(plate) && phone.steps.canRedo(plate), "back and forth on plate " + (plate + 1));
            PlateStore.Plate now = phone.plates.plateAt(plate), back = phone.steps.undo(plate);
            require(back.names.get(0).equals("Before.stl") && !phone.show(back, -1), "a step back starts over");
            require(!phone.show(phone.steps.redo(plate), 1) && !phone.show(phone.steps.redo(plate), 1), "a step forward starts over");
            require(phone.plates.plateAt(plate).uris.size() == 2, "the last step");
            require(!phone.show(phone.steps.undo(plate), -1), "and back");
            require(PlateStore.encodeSnapshot(phone.plates.plateAt(plate)).toString().equals(PlateStore.encodeSnapshot(now).toString()), "where it began");
        }
        require(phone.kept().equals(opened), "going back and forth changed the project");
        require(BatchSliceRequestStore.fingerprint(phone.plates.plates(), config).equals(batch), "the slices of all plates");
        byte[] again = project(1, phone.plates.plates(), config, inventory, phone.steps.exportTimelines(), profile);
        ProjectArchive.ImportedProject second = ProjectArchive.read(new ByteArrayInputStream(again), phone.files);
        Phone other = new Phone("other");
        other.open(second);
        require(other.kept().equals(opened), "saved and opened once more it is another project");
        String[] names = new File(phone.files, "models").list();
        require(names.length == 4, "each file once: " + String.join(" ", names));
        require(!new File(phone.files, "projects").exists(), "nothing is kept twice");
    }

    // ---- what was saved before solids that run into each other were one part

    /** A body with an arm in it and a block beside them: three parts to an earlier version, two now. As STL, and as one object of a 3MF. */
    private static File[] figure() throws Exception {
        File stl = new File(folder, "figure.stl"), pack = new File(folder, "figure.3mf");
        Files.write(stl.toPath(), ModelWorkbench.toBinaryStl(AppGeometryCheck.boxes(new float[][]{{0, 10, 0, 10, 0, 20, 1}, {5, 25, 3, 7, 10, 14, 1}, {60, 70, 0, 10, 0, 5, 1}})));
        String at = "\" transform=\"1 0 0 0 1 0 0 0 1 ";
        Files.write(pack.toPath(), AppFilesCheck.zip("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model", AppFilesCheck.model(
                AppFilesCheck.box(1, 10, 10, 20) + AppFilesCheck.box(2, 20, 4, 4) + AppFilesCheck.box(3, 10, 10, 5) + "<object id=\"5\" type=\"model\" name=\"Figure\"><components><component objectid=\"1\"/>"
                        + "<component objectid=\"2" + at + "5 3 10\"/><component objectid=\"3" + at + "60 0 0\"/></components></object>", "<item objectid=\"5\"/>")));
        return new File[]{stl, pack};
    }

    private static PlateStore.Plate figurePlate(File file, int looksAt, float... movedBack) {
        ArrayList<MeshModel.PartTransform> moves = new ArrayList<>();
        for (float y : movedBack) moves.add(new MeshModel.PartTransform(1f, 0f, 0f, y));
        return new PlateStore.Plate(0, "Plate 1", new ArrayList<>(Arrays.asList(Uri.fromFile(file))), new ArrayList<>(Arrays.asList(file.getName())), 1f, 0f, 0f, 0f, looksAt, moves, false);
    }

    /** What an earlier version would have saved. */
    private static String earlier(String saved) { return saved.replaceAll(",\"pieces_joined\":(true|false)|\"pieces_joined\":(true|false),", ""); }

    private static void earlier(MemoryPreferences kept) {
        kept.values.replaceAll((key, value) -> value instanceof String ? earlier((String) value) : value);
        kept.values.remove("pieces_joined");
    }

    private static byte[] earlier(byte[] archive) throws Exception {
        ByteArrayOutputStream made = new ByteArrayOutputStream();
        int found = 0;
        try (java.util.zip.ZipInputStream from = new java.util.zip.ZipInputStream(new ByteArrayInputStream(archive)); java.util.zip.ZipOutputStream to = new java.util.zip.ZipOutputStream(made)) {
            for (java.util.zip.ZipEntry entry; (entry = from.getNextEntry()) != null; to.closeEntry()) {
                byte[] bytes = from.readAllBytes();
                to.putNextEntry(new java.util.zip.ZipEntry(entry.getName()));
                if (entry.getName().endsWith(".json")) {
                    String text = new String(bytes, "UTF-8");
                    if (!earlier(text).equals(text)) found++;
                    bytes = earlier(text).getBytes("UTF-8");
                }
                to.write(bytes);
            }
        }
        require(found == 1, "what says how the parts are numbered is in " + found + " files");
        return made.toByteArray();
    }

    /** How many parts there are, and how far back and to the right of the first one each of the others stands. */
    private static void stands(String where, MeshModel model, float... backAndRight) {
        require(model.parts.length == backAndRight.length / 2 + 1, where + ": " + model.parts.length + " parts");
        for (int part = 1; part < model.parts.length; part++) {
            AppFilesCheck.near(backAndRight[part * 2 - 2], model.partBounds(part).minY - model.partBounds(0).minY, 0.01f, where + ": part " + part + ", back");
            AppFilesCheck.near(backAndRight[part * 2 - 1], model.partBounds(part).minX - model.partBounds(0).minX, 0.01f, where + ": part " + part + ", right");
        }
    }

    private static MeshModel sliced(PlateStore.Plate plate) throws Exception { return BatchSliceJobController.loadPlate(new ContentResolver(), folder, plate, new Slicer.Config()); }

    /** The same plate by every way it can come back: after a restart, from a project file and its history, by Undo and as a batch job. */
    private static void comesBack(String where, PlateStore.Plate plate, boolean old, int looksAt, float... stands) throws Exception {
        Phone phone = new Phone(where);
        phone.plates.save(plate);
        phone.steps.resetDocument(0, figurePlate(new File(plate.uris.get(0).getPath()), -1, 9f), "Moved first");
        phone.steps.append(0, plate, "Moved");
        phone.steps.append(0, figurePlate(new File(plate.uris.get(0).getPath()), -1, 0f, 7f), "Moved again");
        phone.steps.undo(0);
        byte[] file = project(0, phone.plates.plates(), new Slicer.Config(), new InventoryStore(new MemoryPreferences()), phone.steps.exportTimelines(), AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json"));
        String job = BatchSliceRequestStore.newJobId();
        BatchSliceRequestStore.write(folder, new ContentResolver(), job, phone.plates.plates(), new Slicer.Config(), "all");
        if (old) {
            earlier(phone.platesKept); earlier(phone.stepsKept);
            file = earlier(file);
            File request = new File(BatchSliceRequestStore.jobDirectory(folder, job), "request.json");
            Files.write(request.toPath(), earlier(new String(Files.readAllBytes(request.toPath()), "UTF-8")).getBytes("UTF-8"));
        }
        stands(where + ", in a batch", sliced(BatchSliceRequestStore.read(folder, job).plates.get(0)), stands);
        for (int start = 0; start < 3; start++) {
            phone.start();
            require(!phone.show(phone.plates.plateAt(0), 0) && phone.steps.canUndo(0) && phone.steps.canRedo(0), where + ": the steps are gone");
            PlateStore.Plate shown = phone.plates.plateAt(0);
            stands(where + ", start " + start, PartPlacement.place(phone.model, "figure", 1f, 0f, 0f, 0f, shown.partTransforms), stands);
            stands(where + ", sliced after start " + start, sliced(shown), stands);
            require(shown.selectedPart == looksAt, where + ": looks at part " + shown.selectedPart);
        }
        ProjectArchive.ImportedProject opened = ProjectArchive.read(new ByteArrayInputStream(file), new File(folder, where + " opened"));
        stands(where + ", from a project file", sliced(opened.plates.get(0)), stands);
        stands(where + ", from its history", sliced(opened.history.get(0).entries.get(1).plate), stands);
        // Saved by this version, it is still the same plate.
        ProjectArchive.ImportedProject again = ProjectArchive.read(new ByteArrayInputStream(project(0, opened.plates, new Slicer.Config(), new InventoryStore(new MemoryPreferences()),
                opened.history, opened.profile)), new File(folder, where + " again"));
        stands(where + ", saved again", sliced(again.plates.get(0)), stands);
        // Forth, and back to it.
        require(!phone.show(phone.steps.redo(0), 1) && !phone.show(phone.steps.undo(0), -1), where + ": a step starts over");
        stands(where + ", after Undo", sliced(phone.plates.plateAt(0)), stands);
    }

    static void aSavedPlateKeepsItsPiecesWhereTheyWere() throws Exception {
        for (File file : figure()) {
            String name = file.getName();
            // The arm was moved by itself, with and without the block after it on the list.
            comesBack(name + " arm", figurePlate(file, 1, 0f, 40f), true, 1, 43f, 5f, 0f, 60f);
            comesBack(name + " all three", figurePlate(file, 2, 1f, 41f, -20f), true, 2, 43f, 5f, -21f, 60f);
            // The body and its arm were moved as one.
            comesBack(name + " together", figurePlate(file, -1, 30f, 30f), true, -1, 3f, 5f, -30f, 60f);
            comesBack(name + " moved and moved back", figurePlate(file, 0, 0f, 0f, 0f), true, 0, 3f, 5f, 0f, 60f);
            // Nothing was moved, so it is the model as it opens now. The part that was looked at had another number then.
            comesBack(name + " as it was", figurePlate(file, 2), true, -1, 0f, 60f);
            // What this version saves has the block as the second part.
            comesBack(name + " new", figurePlate(file, 1, 0f, 40f), false, 1, 40f, 60f);
            comesBack(name + " new as it was", figurePlate(file, 1), false, 1, 0f, 60f);
        }
    }

    static void aPlateFromBeforeThereWereSeveralOpensAsItWasSaved() throws Exception {
        MemoryPreferences kept = new MemoryPreferences();
        ProjectStore project = new ProjectStore(kept);
        project.savePartTransforms(figurePlate(new File("figure.stl"), -1, 0f, 40f).partTransforms);
        project.saveSelectedPart(1);
        require(!project.savedPiecesApart() && project.savedSelectedPart() == 1, "as this version saves it");
        earlier(kept);
        require(project.savedPiecesApart() && project.savedSelectedPart() == 1 && project.savedPartTransforms(3).get(1).offsetY == 40f, "an arm that was moved");
        project.savePartTransforms(new ArrayList<>());
        earlier(kept);
        require(!project.savedPiecesApart() && project.savedSelectedPart() == -1, "nothing was moved");
    }

    static void theSameMovesOfOtherPartsAreAnotherSlice() throws Exception {
        PlateStore.Plate now = figurePlate(figure()[0], -1, 0f, 40f);
        PlateStore.Plate then = PlateStore.decodeSnapshot(new JSONObject(earlier(PlateStore.encodeSnapshot(now).toString())));
        Slicer.Config config = new Slicer.Config();
        require(then.piecesApart && !now.piecesApart && !BatchSliceRequestStore.identity(then, config).equals(BatchSliceRequestStore.identity(now, config)), "one slice for both");
        now = figurePlate(figure()[0], -1);
        then = PlateStore.decodeSnapshot(new JSONObject(earlier(PlateStore.encodeSnapshot(now).toString())));
        require(!then.piecesApart && BatchSliceRequestStore.identity(then, config).equals(BatchSliceRequestStore.identity(now, config)), "with nothing moved it is the same one");
        // Whatever becomes of the plate, its parts keep their numbers.
        then = PlateStore.decodeSnapshot(new JSONObject(earlier(PlateStore.encodeSnapshot(figurePlate(figure()[0], -1, 0f, 40f)).toString())));
        java.util.Map<String, Uri> moved = java.util.Collections.singletonMap(then.uris.get(0).toString(), Uri.fromFile(figure()[1]));
        require(then.at(3).piecesApart && then.readdressed(moved).piecesApart, "in another place, or with its file in another");
        then = new PlateStore.Plate(0, "Plate 1", new ArrayList<>(Arrays.asList(then.uris.get(0), then.uris.get(0))), new ArrayList<>(Arrays.asList("a.stl", "b.stl")), 1f, 0f, 0f, 0f, -1, then.partTransforms, true, false, 0f);
        require(then.packedFor(180f).piecesApart && then.packedFor(180f).packingWidth == 180f, "with the width it was laid out in");
    }

    static void plateFilesFromEarlierVersionsKeepTheirSteps() throws Exception {
        Phone phone = new Phone("phone");
        File old = new File(phone.files, "projects/project-1");
        require(old.mkdirs(), "folder");
        for (String name : new String[]{"0001.stl", "0002.stl"})
            Files.copy(AppFilesCheck.modelFile("model" + name, name.equals("0001.stl") ? 20f : 30f).toPath(), new File(old, name).toPath());
        File one = new File(old, "0001.stl"), two = new File(old, "0002.stl");
        for (int plate = 0; plate < 2; plate++) {
            phone.steps.resetDocument(plate, AppFilesCheck.plate(plate, new ArrayList<>(), false, two), "Opened");
            PlateStore.Plate now = AppFilesCheck.plate(plate, new ArrayList<>(), false, one, two, one).packedFor(180f);
            phone.steps.append(plate, now, "More");
            phone.plates.save(now);
        }
        for (int plate = 0; plate < 2; plate++) require(!phone.show(phone.plates.plateAt(plate), 0) && phone.steps.canUndo(plate), "the steps of plate " + (plate + 1) + " are gone");
        require(!phone.kept().contains("projects"), "every plate and step names the copy that stays");
        require(!phone.show(phone.steps.undo(0), -1) && phone.plates.plateAt(0).names.get(0).equals("0002.stl"), "a step back");
        // A package of several files, or a list that does not match, is not a file that moved.
        ArrayList<Uri> had = new ArrayList<>(Arrays.asList(Uri.fromFile(one), Uri.fromFile(one)));
        require(PlateStore.moved(had, new ArrayList<>(had.subList(0, 1))).isEmpty(), "one for two");
        require(PlateStore.moved(had, new ArrayList<>(Arrays.asList(Uri.fromFile(two), Uri.fromFile(old)))).isEmpty(), "one file in two places");
        require(PlateStore.moved(had, had).isEmpty(), "where it was");
    }

    static void aProjectThatIsRefusedLeavesNoModels() throws Exception {
        File file = AppFilesCheck.modelFile("part.stl", 20f);
        ArrayList<PlateStore.Plate> plates = new ArrayList<>(Arrays.asList(AppFilesCheck.plate(0, new ArrayList<>(), false, file)));
        byte[] whole = project(0, plates, new Slicer.Config(), new InventoryStore(new MemoryPreferences()), new ArrayList<>(), null);
        File phone = new File(folder, "phone");
        ArrayList<String> entries = new ArrayList<>();
        java.util.zip.ZipInputStream zip = new java.util.zip.ZipInputStream(new ByteArrayInputStream(whole));
        ByteArrayOutputStream damaged = new ByteArrayOutputStream();
        try (java.util.zip.ZipOutputStream output = new java.util.zip.ZipOutputStream(damaged)) {
            for (java.util.zip.ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
                byte[] data = zip.readAllBytes();
                if (entry.getName().startsWith("models/")) data[100] ^= 1;
                entries.add(entry.getName());
                output.putNextEntry(new java.util.zip.ZipEntry(entry.getName()));
                output.write(data);
            }
        }
        refused("a damaged project", "integrity", () -> ProjectArchive.read(new ByteArrayInputStream(damaged.toByteArray()), phone));
        require(entries.size() == 2 && phone.list().length == 0, "files of it stay behind");
    }

    private static byte[] project(int active, ArrayList<PlateStore.Plate> plates, Slicer.Config config, InventoryStore inventory,
                                  ArrayList<ModelHistoryStore.Timeline> history, ProfileCatalog.Profile profile) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        require(ProjectArchive.write(bytes, active, plates, config, AppFilesCheck.files(), inventory.snapshot(), null, history, profile) == 0, "no steps are left out");
        return bytes.toByteArray();
    }

    // ---- what is sliced

    static void anExportedPrintOpensAsTheModelItIsOf() throws Exception {
        MeshModel box = AppFilesCheck.box20();
        ProfileCatalog.Profile profile = AppRecipeCheck.bundled("a1-mini-0.4-petg-basic.json");
        Slicer.Config config = new Slicer.Config();
        profile.applyTo(config);
        PrinterTransport.Artifact made = ArtifactStore.stage(folder, box, AppFilesCheck.slice(box, config), config, "part", null);
        File elsewhere = new File(folder, "downloads"), exported = new File(elsewhere, "part.gcode.3mf");
        require(elsewhere.mkdirs(), "a folder of the phone");
        try (FileOutputStream output = new FileOutputStream(exported)) { PackageFile.copy(made, output); }
        GcodePackageValidator.validate(exported);
        require(Arrays.equals(Files.readAllBytes(made.sourceFile.toPath()), Files.readAllBytes(exported.toPath())), "the same bytes");
        try (InputStream input = new FileInputStream(exported)) { require(ModelBundleExtractor.isPackage3mf(input), "known by what is in it"); }
        ModelStore.Materialized taken = ModelStore.materialize(folder, new ContentResolver(), Uri.fromFile(exported), "part.gcode.3mf");
        MeshModel back = PlateModel.read(new ContentResolver(), taken, "part.gcode.3mf");
        AppFilesCheck.near(20f, back.maxX - back.minX, 0.001f, "width");
        AppFilesCheck.near(10f, back.maxZ - back.minZ, 0.001f, "height");
        FileRecipe recipe = new FileRecipe();
        recipe.add(taken.file);
        ImportReview review = recipe.review(AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json"), new ArrayList<>());
        require(review.profile != null, review.message("mine"));
        Slicer.Config again = new Slicer.Config();
        review.profile.applyTo(again);
        require(BatchSliceRequestStore.encodeConfig(again).toString().equals(BatchSliceRequestStore.encodeConfig(config).toString()), "the recipe it was sliced with: " + review.message("mine"));
        require(recipe.review(profile, new ArrayList<>()).isEmpty(), "with that recipe in use there is nothing to ask");
        config.infill = 0.55f;
        PrinterTransport.Artifact edited = ArtifactStore.stage(folder, box, AppFilesCheck.slice(box, config), config, "edited", null);
        recipe = new FileRecipe();
        recipe.add(edited.sourceFile);
        ProfileCatalog.Profile mine = recipe.review(profile, new ArrayList<>()).profile;
        require(mine.infill == 0.55f && mine.printerId.equals(profile.printerId) && mine.filamentName.equals(profile.filamentName) && ProfileCatalog.isImported(mine),
                "a changed recipe for the same printer");
        refused("a print as a project", "not an Alloy project", () -> { try (InputStream input = new FileInputStream(exported)) { return ProjectArchive.read(input, new File(folder, "none")); } });
    }

    static void exportedPlatesOpenAgain() throws Exception {
        File file = AppFilesCheck.modelFile("part.stl", 20f);
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        for (int plate = 0; plate < 2; plate++) plates.add(AppFilesCheck.plate(plate, new ArrayList<>(), false, file));
        String job = BatchSliceRequestStore.newJobId();
        BatchSliceRequestStore.write(folder, new ContentResolver(), job, plates, new Slicer.Config(), "batch");
        BatchSliceRequestStore.Request request = BatchSliceRequestStore.read(folder, job);
        File batch = BatchSliceRequestStore.jobDirectory(folder, job);
        BatchSliceJobController.BatchResult made = BatchSliceJobController.run(new ContentResolver(), folder, request.plates, request.config,
                new LegacyOfflineEngine(), (plate, done, total) -> BatchSliceResultStore.record(folder, batch, plate), null);
        File exported = new File(folder, "plates.zip");
        try (FileOutputStream output = new FileOutputStream(exported)) { BatchArtifactArchive.write(output, made); }
        BatchArtifactArchive.validate(exported);
        ArrayList<ModelBundleExtractor.Extracted> back;
        try (InputStream input = new java.io.BufferedInputStream(new FileInputStream(exported))) {
            require(ModelBundleExtractor.isZip(input), "a package of packages");
            back = ModelBundleExtractor.extract(folder, input);
        }
        require(back.size() == 2, back.size() + " plates");
        for (ModelBundleExtractor.Extracted item : back)
            AppFilesCheck.near(20f, PlateModel.read(new ContentResolver(), item.materialized, item.displayName).maxX * 2f, 20f, item.displayName);
        refused("plates as a project", "not an Alloy project", () -> { try (InputStream input = new FileInputStream(exported)) { return ProjectArchive.read(input, new File(folder, "none")); } });
    }
}
