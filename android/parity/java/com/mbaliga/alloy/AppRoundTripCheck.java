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
        refused("a project as a model", "Open project archive", () -> { try (InputStream input = new FileInputStream(saved)) { return ModelBundleExtractor.extract(folder, input); } });
        refused("a project as a profile", "package", () -> ProfileCatalog.importPresets(profile, new byte[][]{first}, catalogue()));
        refused("models as a project", "not an Alloy project", () -> ProjectArchive.read(new ByteArrayInputStream(AppFilesCheck.zip("part.stl", "solid")), new File(folder, "none")));
        refused("a profile as a project", "not an Alloy project", () -> ProjectArchive.read(new ByteArrayInputStream(ProfileCatalog.serialize(profile)), new File(folder, "none")));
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
