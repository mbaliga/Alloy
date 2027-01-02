package com.mbaliga.alloy;

import android.app.Activity;
import android.content.Context;
import android.content.res.Resources;
import android.net.Uri;
import android.view.View;
import android.view.ViewGroup;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;

/** Several plates, each with its recipe, and plates that are filled part by part. parity/test_screens.py runs it: PlatesCheck folder assets res. */
public final class PlatesCheck {
    public static void main(String[] args) throws Exception {
        Context.assets = new File(args[1]);
        Resources.res = new File(args[2]);
        Resources.widthDp = 411;
        Resources.heightDp = 891;
        try {
            File all = new File(args[0]);
            everyPlateHasItsRecipe(new File(all, "recipes"));
            aFileBringsItsRecipeToItsPlate(new File(all, "file"));
            anotherPrinterIsOfferedToEveryPlate(new File(all, "printer"));
            olderProjectsHaveOneRecipe(new File(all, "older"));
            deletedPlatesStayWithTheirProject(new File(all, "deleted"));
            partsFillThePlate(new File(all, "parts"));
            partsThatStandPastThePlateAreArranged(new File(all, "past"));
            aKitGoesOnAsManyPlatesAsItTakes(new File(all, "kit"));
            undoTakesTheNewPlatesAlong(new File(all, "undo"));
            stepsKnowTheirPlates(new File(all, "steps"));
            aKitLargerThanAProjectFillsIt(new File(all, "project"));
            whatIsTooLargeIsTurnedOrLeftOut(new File(all, "large"));
            longPartsComeInPairs(new File(all, "pairs"));
            allPlatesAreReviewedLikeOne(new File(all, "review"));
            aRecipeFromAFileCanBeChanged(new File(all, "imported"));
            presetsOneAfterTheOther(new File(all, "presets"));
            aShapeIsCalledAfterItsSize(new File(all, "shape"));
        } catch (Throwable error) {
            error.printStackTrace();
            System.exit(1);
        }
        System.out.println("ok");
        System.exit(0);
    }

    private static void start(File place) throws Exception {
        UseCheck.start(place);
        UseCheck.put("case.stl", 20);
        KeepCheck.close();
    }

    /** What a person types and taps in the recipe of the open plate. */
    private static void set(String infill, String walls, boolean supports) throws Exception {
        UseCheck.call("showRecipe", (Object) null);
        KeepCheck.box("Infill (%)").setText(infill);
        KeepCheck.box("Walls").setText(walls);
        UseCheck.same(true, toggled(KeepCheck.open().content(), "Hold up what hangs over", supports), "the disc for supports");
        UseCheck.press("Apply");
        UseCheck.same(supports, KeepCheck.config().supports, "supports");
        KeepCheck.close();
    }

    private static boolean toggled(View view, String words, boolean on) {
        if (view instanceof Disc && ((Disc) view).getText().toString().equals(words)) { ((Disc) view).setChecked(on); return true; }
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) if (toggled(((ViewGroup) view).getChildAt(index), words, on)) return true;
        return false;
    }

    private static void material(String name) throws Exception {
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press(name);
    }

    private static void open(int plate) throws Exception {
        UseCheck.call("switchPlate", plate);
        KeepCheck.arrive();
    }

    private static void newPlate(String file, int side) throws Exception {
        UseCheck.call("createPlate");
        UseCheck.settle();
        UseCheck.put(file, side);
        KeepCheck.close();
    }

    private static String printer() throws Exception { return MaterialWords.printer(((ProfileCatalog.Profile) UseCheck.get("profile")).name); }

    private static BatchSliceJobController.BatchResult sliceAll() throws Exception {
        MainActivity app = UseCheck.app();
        ArrayList<PlateStore.Plate> plates = ((PlateStore) UseCheck.get("plateStore")).plates();
        String job = BatchSliceRequestStore.newJobId();
        BatchSliceRequestStore.write(app.getFilesDir(), app.getContentResolver(), job, plates, (PlateRecipes) UseCheck.call("recipesOfPlates"), "all");
        BatchSliceRequestStore.Request request = BatchSliceRequestStore.read(app.getFilesDir(), job);
        return BatchSliceJobController.run(app.getContentResolver(), app.getFilesDir(), request.plates, request.recipes, new LegacyOfflineEngine(), null, null);
    }

    private static final String CASE = "PLA 0.2 mm 30 % 2 walls supports Textured PEI Plate 220/65", GASKET = "TPU 0.2 mm 100 % 4 walls Textured PEI Plate 230/30";

    private static void everyPlateHasItsRecipe(File place) throws Exception {
        start(place);
        set("30", "2", true);
        UseCheck.same(CASE, KeepCheck.recipe(), "the case");
        newPlate("gasket.stl", 15);
        UseCheck.same(CASE, KeepCheck.recipe(), "a new plate starts with the recipe in use");
        material("TPU 95A HF");
        KeepCheck.close();
        set("100", "4", false);
        UseCheck.same(GASKET, KeepCheck.recipe(), "the gasket");
        open(0);
        UseCheck.same(CASE, KeepCheck.recipe(), "the case has its own again");
        UseCheck.same("PLA Basic", UseCheck.call("profileMaterialLabel"), "and its material");
        UseCheck.call("showPlates");
        KeepCheck.said("the plates", "case.stl", "PLA Basic", "gasket.stl", "TPU 95A HF");
        KeepCheck.close();
        // Each is sliced with its own, and the summary says which.
        BatchSliceJobController.BatchResult sliced = sliceAll();
        UseCheck.set("lastBatch", sliced);
        UseCheck.call("showBatchSummary", sliced);
        KeepCheck.said("what was sliced", "PLA Basic  ·  30 % infill  ·  supports", "TPU 95A HF  ·  100 % infill  ·  no supports");
        UseCheck.same(false, KeepCheck.shown().contains("Plate 1  ·  Plate 1"), "each number once");
        KeepCheck.close();
        for (int index = 0; index < 2; index++) {
            String gcode = packed(sliced.plates.get(index).artifact.sourceFile);
            UseCheck.same(true, gcode.contains("M109 S" + (index == 0 ? 220 : 230)), "the file of plate " + (index + 1) + " is heated by its own recipe");
        }
        // A phone that was closed, on either plate.
        KeepCheck.again();
        UseCheck.settle();
        UseCheck.same(CASE, KeepCheck.recipe(), "after a restart");
        open(1);
        UseCheck.same(GASKET, KeepCheck.recipe(), "both of them");
        KeepCheck.again();
        UseCheck.settle();
        UseCheck.same(GASKET, KeepCheck.recipe(), "and with the other one open");
        // A project that is saved and opened on another phone.
        File project = new File(place, "both.alloy.zip");
        UseCheck.call("writeProjectArchive", Uri.fromFile(project));
        KeepCheck.arrive();
        UseCheck.call("resetProject");
        UseCheck.press("New project");
        UseCheck.same(1, ((PlateStore) UseCheck.get("plateStore")).plates().size(), "a new project");
        material("PVA");
        KeepCheck.close();
        UseCheck.call("bringBackPreviousProject");
        UseCheck.press("Bring back");
        KeepCheck.arrive();
        both("the previous project");
        start(new File(place, "other phone"));
        UseCheck.call("readProjectArchive", Uri.fromFile(project));
        KeepCheck.arrive();
        UseCheck.press("Open");
        KeepCheck.arrive();
        both("the project on another phone");
        // A plate that is deleted keeps its recipe for when it comes back, and so does one that could not be left.
        open(1);
        UseCheck.call("deletePlate");
        UseCheck.settle();
        UseCheck.same(CASE, KeepCheck.recipe(), "the plate that is left");
        UseCheck.call("showPlates");
        UseCheck.press("Bring back plate 2");
        UseCheck.settle();
        UseCheck.same(GASKET, KeepCheck.recipe(), "the one that came back");
        UseCheck.call("deletePlate");
        UseCheck.app().onBackPressed();
        UseCheck.settle();
        UseCheck.same(1, UseCheck.get("activePlateIndex"), "Back keeps the plate");
        UseCheck.same(GASKET, KeepCheck.recipe(), "with its recipe");
        KeepCheck.close();
    }

    private static String packed(File file) throws Exception {
        try (java.util.zip.ZipFile zip = new java.util.zip.ZipFile(file)) { return new String(zip.getInputStream(zip.getEntry("Metadata/plate_1.gcode")).readAllBytes(), "UTF-8"); }
    }

    private static void both(String what) throws Exception {
        UseCheck.same(1, UseCheck.get("activePlateIndex"), what);
        UseCheck.same(GASKET, KeepCheck.recipe(), what);
        open(0);
        UseCheck.same(CASE, KeepCheck.recipe(), what + ", plate 1");
    }

    static Uri project3mf(File place, String walls) throws Exception {
        File file = new File(place, "friend.3mf");
        String model = "<model unit=\"millimeter\"><resources><object id=\"1\" type=\"model\"><mesh><vertices><vertex x=\"0\" y=\"0\" z=\"0\"/><vertex x=\"20\" y=\"0\" z=\"0\"/>"
                + "<vertex x=\"0\" y=\"20\" z=\"0\"/><vertex x=\"0\" y=\"0\" z=\"20\"/></vertices><triangles><triangle v1=\"0\" v2=\"2\" v3=\"1\"/><triangle v1=\"0\" v2=\"1\" v3=\"3\"/>"
                + "<triangle v1=\"1\" v2=\"2\" v3=\"3\"/><triangle v1=\"2\" v2=\"0\" v3=\"3\"/></triangles></mesh></object></resources><build><item objectid=\"1\"/></build></model>";
        String settings = "{\"from\":\"project\",\"name\":\"project_settings\",\"printer_model\":\"Bambu Lab P1S\",\"printer_settings_id\":\"Bambu Lab P1S 0.4 nozzle\",\"print_settings_id\":\"Strength\","
                + "\"filament_settings_id\":[\"Bambu PLA Matte @BBL P1S\"],\"filament_type\":[\"PLA\"],\"nozzle_diameter\":[\"0.4\"],\"printable_area\":[\"0x0\",\"256x0\",\"256x256\",\"0x256\"],"
                + "\"printable_height\":\"250\",\"layer_height\":\"0.16\",\"wall_loops\":\"" + walls + "\",\"sparse_infill_density\":\"25%\",\"enable_support\":\"1\",\"nozzle_temperature\":[\"221\"],"
                + "\"curr_bed_type\":\"Textured PEI Plate\",\"textured_plate_temp\":[\"55\"],\"textured_plate_temp_initial_layer\":[\"55\"]}";
        try (java.util.zip.ZipOutputStream zip = new java.util.zip.ZipOutputStream(new java.io.FileOutputStream(file))) {
            for (String[] entry : new String[][]{{"3D/3dmodel.model", model}, {"Metadata/project_settings.config", settings}}) {
                zip.putNextEntry(new java.util.zip.ZipEntry(entry[0]));
                zip.write(entry[1].getBytes("UTF-8"));
                zip.closeEntry();
            }
        }
        return Uri.fromFile(file);
    }

    private static void aFileBringsItsRecipeToItsPlate(File place) throws Exception {
        start(place);
        set("35", "3", false);
        String mine = KeepCheck.recipe();
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.settle();
        UseCheck.call("importUris", new ArrayList<>(Arrays.asList(project3mf(place, "4"))), null, null);
        UseCheck.press("Put it on a new plate");
        KeepCheck.said("whose recipe", "Plate 2 uses:", "the printer and recipe of plate 2");
        UseCheck.press("Use the file's");
        UseCheck.same("P1S", printer(), "the plate of the file");
        open(0);
        UseCheck.same("A1 mini", printer(), "“This plate stays as it is”");
        UseCheck.same(mine, KeepCheck.recipe(), "with its recipe");
        UseCheck.call("beginBatchSliceAfterPermission");
        reviewed();
        KeepCheck.said("two printers", "Look at this first", "The plates are for different printers: plate 1 for the A1 mini and plate 2 for the P1S.");
        KeepCheck.close();
    }

    /** Waits for the review of all plates. */
    private static void reviewed() throws Exception {
        for (int wait = 0; wait < 400 && KeepCheck.open() == null; wait++) { UseCheck.settle(); Thread.sleep(5); }
    }

    private static void anotherPrinterIsOfferedToEveryPlate(File place) throws Exception {
        start(place);
        set("35", "3", true);
        newPlate("gasket.stl", 15);
        material("PVA");
        KeepCheck.close();
        UseCheck.call("createPlate");
        UseCheck.settle();
        open(0);
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("P1S");
        KeepCheck.said("the other plate", "The other plate too?", "Plate 2 is still for the A1 mini.", "Plate 2: There is no recipe for PVA on the P1S. It takes the one for PLA Basic.");
        UseCheck.press("Leave it");
        open(1);
        UseCheck.same("A1 mini", printer(), "a no leaves it");
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("P1S");
        UseCheck.press("Change");
        UseCheck.same(null, KeepCheck.open(), "the one with a model is for it already");
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("A1");
        UseCheck.press("Change it");
        for (int plate : new int[]{0, 2, 1}) {
            open(plate);
            UseCheck.same("A1", printer(), "plate " + (plate + 1));
            if (plate == 0) UseCheck.same(true, KeepCheck.recipe().startsWith("PLA 0.2 mm 35 % 3 walls supports"), "the case as it was set: " + KeepCheck.recipe());
        }
    }

    private static void olderProjectsHaveOneRecipe(File place) throws Exception {
        start(place);
        set("35", "3", true);
        newPlate("gasket.stl", 15);
        // As an earlier version left them: one recipe for the phone, and plates that have none.
        android.content.SharedPreferences.Editor edit = Context.settings.apply("alloy_plates").edit();
        for (int plate = 0; plate < PlateStore.MAX_PLATES; plate++) edit.remove("plate_recipe_" + plate);
        edit.apply();
        String before = KeepCheck.recipe();
        KeepCheck.again();
        UseCheck.settle();
        UseCheck.same(before, KeepCheck.recipe(), "the open plate");
        set("60", "3", true);
        open(0);
        UseCheck.same(before, KeepCheck.recipe(), "the other one is not changed along with it");
        // And a project file of that time.
        PlateStore plates = (PlateStore) UseCheck.get("plateStore");
        File project = new File(place, "older.alloy.zip");
        ProfileCatalog.Profile profile = (ProfileCatalog.Profile) UseCheck.get("profile");
        try (java.io.FileOutputStream output = new java.io.FileOutputStream(project)) {
            ProjectArchive.write(output, 0, plates.plates(), KeepCheck.config(), uri -> new java.io.FileInputStream(uri.getPath()), null, null, null, profile);
        }
        start(new File(place, "opened"));
        UseCheck.call("readProjectArchive", Uri.fromFile(project));
        KeepCheck.arrive();
        UseCheck.press("Open");
        KeepCheck.arrive();
        for (int plate = 0; plate < 2; plate++) { open(plate); UseCheck.same(before, KeepCheck.recipe(), "plate " + (plate + 1) + " of an older project"); }
    }

    private static void deletedPlatesStayWithTheirProject(File place) throws Exception {
        start(place);
        newPlate("old-two.stl", 15);
        UseCheck.call("deletePlate");
        UseCheck.settle();
        // Another theme or size of letters starts the screen anew.
        Activity.retained = UseCheck.app().onRetainNonConfigurationInstance();
        KeepCheck.again();
        UseCheck.settle();
        UseCheck.call("showPlates");
        KeepCheck.said("after another theme", "Bring back plate 2", "old-two.stl");
        KeepCheck.close();
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.settle();
        UseCheck.call("resetProject");
        UseCheck.press("New project");
        UseCheck.call("showPlates");
        UseCheck.same(false, KeepCheck.shown().contains("Bring back plate"), "a new project has no plates of the old one: " + KeepCheck.shown());
        KeepCheck.close();
    }

    private static void add(String name, int side) throws Exception {
        UseCheck.call("addUris", new ArrayList<>(Arrays.asList(UseCheck.file(name, side))), null);
        KeepCheck.arrive();
    }

    private static void partsFillThePlate(File place) throws Exception {
        UseCheck.start(place);
        UseCheck.put("p1.stl", 40);
        KeepCheck.close();
        for (int part = 2; part <= 16; part++) {
            add("p" + part + ".stl", 40);
            UseCheck.same(null, KeepCheck.open(), "part " + part + " of 16: " + KeepCheck.shown());
        }
        UseCheck.same(16, UseCheck.parts(), "as many as fit when they are opened together");
        MeshModel full = (MeshModel) UseCheck.get("model");
        UseCheck.same(true, full.maxX - full.minX <= 180f && full.maxY - full.minY <= 180f, "on the plate");
        for (int one = 0; one < 16; one++) for (int other = one + 1; other < 16; other++)
            UseCheck.same(false, full.partBounds(one).intersects(full.partBounds(other), 4.9f), one + " and " + other + " are apart");
        add("p17.stl", 40);
        KeepCheck.said("a full plate", "There is no room left on this plate", "“p17.stl” was not added", "Arrange parts");
        UseCheck.same(16, UseCheck.parts(), "nothing changed");
        UseCheck.press("Put it on a new plate");
        KeepCheck.arrive();
        UseCheck.same("p17.stl", ((MeshModel) UseCheck.get("model")).displayName, "it has a plate of its own");
        UseCheck.same(1, UseCheck.get("activePlateIndex"), "the second one");
        add("huge.stl", 300);
        KeepCheck.said("what is larger than the plate", "It was not added", "larger than the plate");
        KeepCheck.close();
    }

    private static void partsThatStandPastThePlateAreArranged(File place) throws Exception {
        UseCheck.start(place);
        ArrayList<Uri> files = new ArrayList<>();
        for (float[] size : new float[][]{{120, 80}, {120, 80}, {50, 20}, {50, 20}}) {
            File file = new File(place, "part" + files.size() + ".stl");
            java.nio.file.Files.write(file.toPath(), ModelWorkbench.toStoredStl(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "part", size[0], size[1], 10)));
            files.add(Uri.fromFile(file));
        }
        UseCheck.call("loadUris", files, null, false);
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.call("startSlice");
        KeepCheck.arrive();
        KeepCheck.said("past the plate", "Side by side the parts take 175.0 × 190.0 × 10.0 mm", "180.0 × 180.0 × 180.0");
        UseCheck.press("Arrange parts");
        KeepCheck.arrive();
        MeshModel arranged = (MeshModel) UseCheck.get("model");
        UseCheck.same(true, arranged.maxY - arranged.minY <= 180f, "that was all it took");
        KeepCheck.close();
    }

    private static MeshModel model() throws Exception { return (MeshModel) UseCheck.get("model"); }

    private static void aKitGoesOnAsManyPlatesAsItTakes(File place) throws Exception {
        UseCheck.start(place);
        ArrayList<Uri> files = new ArrayList<>();
        for (int part = 0; part < 12; part++) {
            File file = new File(place, "piece" + part + ".stl");
            java.nio.file.Files.write(file.toPath(), ModelWorkbench.toStoredStl(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "part", part < 4 ? 90 : 50, part < 4 ? 63 : 35, 8)));
            files.add(Uri.fromFile(file));
        }
        UseCheck.call("loadUris", files, null, false);
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.same("Larger than the plate", KeepCheck.status(), "it is not ready");
        // Arranging them by hand says the same, and nothing has changed after Cancel.
        UseCheck.call("autoArrangeParts");
        KeepCheck.arrive();
        KeepCheck.said("arranged by hand", "There is no room for all of them", "of the 12 parts fit on this plate. The others need another plate.", "They get this recipe");
        UseCheck.press("Cancel");
        UseCheck.same(12, model().parts.length, "all of them are still here");
        UseCheck.call("startSlice");
        KeepCheck.arrive();
        KeepCheck.said("before the slice", "of the 12 parts fit on this plate");
        UseCheck.press("Put the rest on new plates");
        KeepCheck.arrive();
        UseCheck.settle();
        PlateStore plates = (PlateStore) UseCheck.get("plateStore");
        UseCheck.same(2, plates.plates().size(), "plates");
        UseCheck.same("The rest is on plate 2", android.widget.Toast.last, "where they are");
        UseCheck.same("Ready to slice", KeepCheck.status(), "what is left fits");
        int here = model().parts.length;
        // The name of a plate says what is on it, without an ending behind a count.
        UseCheck.same("Plate 2  ·  piece0, piece1, piece2 and piece4", plates.plateAt(1).name, "the name of the new plate");
        UseCheck.same("Plate 1  ·  piece3, piece5, piece6 and 5 more", plates.plateAt(0).name, "and of this one");
        ready();
        open(1);
        KeepCheck.arrive();
        UseCheck.same(12, here + model().parts.length, "none is lost");
        UseCheck.same(KeepCheck.config().infill, plates.recipe(0).config.infill, "with the recipe of the first");
        ready();
        open(0);
        KeepCheck.arrive();
        UseCheck.same(here, model().parts.length, "the first plate is as it was");
        // One step back on that plate, and the plate that the step made is gone with it.
        UseCheck.call("undoModel");
        KeepCheck.arrive();
        UseCheck.same(12, model().parts.length, "after Undo");
        UseCheck.same(1, plates.plates().size(), "plates after Undo");
        KeepCheck.close();
        // With seven more plates there is no room for another.
        while (plates.plates().size() < PlateStore.MAX_PLATES) plates.createNext();
        plates.setActiveIndex(0);
        UseCheck.call("startSlice");
        KeepCheck.arrive();
        KeepCheck.said("a full project", "The others need another plate, and this project has all the 8 it can have. In a project of its own there is room for more of them.");
        UseCheck.same(null, UseCheck.button("Put the rest on new plates"), "a button that could not work");
        KeepCheck.close();
        step("autoArrangeParts");
        KeepCheck.said("nor there", "this project has all the 8 it can have");
        UseCheck.same(null, UseCheck.button("Put the rest on new plates"), "nor there");
        KeepCheck.close();
        // A part that fits no way can go all the same.
        files.add(0, Uri.fromFile(new File(place, "base.stl")));
        java.nio.file.Files.write(new File(place, "base.stl").toPath(), ModelWorkbench.toStoredStl(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "part", 300, 200, 8)));
        UseCheck.call("loadUris", files, null, false);
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.call("startSlice");
        KeepCheck.arrive();
        KeepCheck.said("a full project and a large part", "Without it the rest takes 2 plates, and this project has all the 8 it can have.");
        UseCheck.press("Leave it out");
        KeepCheck.arrive();
        UseCheck.same(12, model().parts.length, "they stay as they are");
        KeepCheck.close();
    }

    private static void opened(File place, float[]... sizes) throws Exception {
        ArrayList<Uri> files = new ArrayList<>();
        for (int part = 0; part < sizes.length; part++) {
            File file = new File(place, "p" + part + ".stl");
            java.nio.file.Files.write(file.toPath(), ModelWorkbench.toStoredStl(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "part", sizes[part][0], sizes[part][1], sizes[part][2])));
            files.add(Uri.fromFile(file));
        }
        UseCheck.call("loadUris", files, null, false);
        KeepCheck.arrive();
        KeepCheck.close();
    }

    private static void step(String step) throws Exception {
        UseCheck.call(step);
        KeepCheck.arrive();
        UseCheck.settle();
    }

    private static PlateStore store() throws Exception { return (PlateStore) UseCheck.get("plateStore"); }

    private static void spread() throws Exception {
        UseCheck.call("startSlice");
        KeepCheck.arrive();
        UseCheck.press("Put the rest on new plates");
        KeepCheck.arrive();
        UseCheck.settle();
    }

    /** How many parts lie on each plate. */
    private static String counts() throws Exception {
        StringBuilder counts = new StringBuilder();
        int here = (Integer) UseCheck.get("activePlateIndex");
        for (PlateStore.Plate plate : store().plates()) { open(plate.index); counts.append(plate.index + 1).append(": ").append(UseCheck.get("model") == null ? 0 : model().parts.length).append("  "); }
        open(here);
        return counts.toString().trim();
    }

    private static void undoTakesTheNewPlatesAlong(File place) throws Exception {
        UseCheck.start(place);
        float[][] sizes = new float[10][];
        for (int part = 0; part < 10; part++) sizes[part] = new float[]{80, 70, 8};
        opened(place, sizes);
        spread();
        UseCheck.same("1: 4  2: 4  3: 2", counts(), "a kit on three plates");
        for (int round = 0; round < 3; round++) {
            step("undoModel");
            UseCheck.same("1: 10", counts(), "Undo");
            step("redoModel");
            UseCheck.same("1: 4  2: 4  3: 2", counts(), "Redo");
        }
        // The same after the app was closed in between, and for a project that is opened again.
        step("undoModel");
        KeepCheck.again();
        UseCheck.settle();
        File project = new File(place, "undone.alloy.zip");
        UseCheck.call("writeProjectArchive", Uri.fromFile(project));
        KeepCheck.arrive();
        step("redoModel");
        UseCheck.same("1: 4  2: 4  3: 2", counts(), "Redo after a restart");
        KeepCheck.again();
        UseCheck.settle();
        step("undoModel");
        UseCheck.same("1: 10", counts(), "Undo after a restart");
        UseCheck.call("readProjectArchive", Uri.fromFile(project));
        KeepCheck.arrive();
        if (UseCheck.button("Open") != null) UseCheck.press("Open");
        KeepCheck.arrive();
        step("redoModel");
        UseCheck.same("1: 4  2: 4  3: 2", counts(), "Redo in an opened project");
        // The app is closed before the model of the step is there.
        for (String way : new String[]{"undoModel", "redoModel"}) {
            UseCheck.call(way);
            KeepCheck.again();
            UseCheck.settle();
            UseCheck.same(way.equals("undoModel") ? "1: 10" : "1: 4  2: 4  3: 2", counts(), way + " that was cut off");
        }
        // By way of the history, over several steps at once.
        UseCheck.call("mirror", UseCheck.get("model"), true);
        KeepCheck.arrive();
        UseCheck.call("goToStep", 0);
        KeepCheck.arrive();
        UseCheck.settle();
        UseCheck.same("1: 10", counts(), "back to the first step");
        UseCheck.call("goToStep", 2);
        KeepCheck.arrive();
        UseCheck.settle();
        UseCheck.same("1: 4  2: 4  3: 2", counts(), "and to the last one");
        step("undoModel");
        // A plate that somebody went on with stays, and that is said; the other one goes.
        open(1);
        UseCheck.call("mirror", UseCheck.get("model"), true);
        KeepCheck.arrive();
        KeepCheck.close();
        open(0);
        step("undoModel");
        KeepCheck.said("a changed plate", "Plate 2 is still there", "You changed it since", "The parts that were put there are on this plate again.");
        UseCheck.press("Keep it");
        UseCheck.same("1: 10  2: 4", counts(), "it stays");
        step("redoModel");
        UseCheck.same("1: 4  2: 4  3: 2", counts(), "and no second one comes with Redo");
        UseCheck.same(false, KeepCheck.shown().contains("still there"), "nothing to ask");
        // With another recipe it was changed as well. Deleted from here, it can come back from the menu.
        open(2);
        set("55", "3", false);
        open(0);
        step("undoModel");
        KeepCheck.said("a plate with its own recipe", "Plates 2, 3 are still there", "You changed them since");
        UseCheck.press("Delete plates 2, 3");
        UseCheck.settle();
        UseCheck.same("1: 10", counts(), "deleted");
        UseCheck.call("showPlates");
        UseCheck.press("Bring back plate 3");
        KeepCheck.arrive();
        UseCheck.same("PLA 0.2 mm 55 % 3 walls Textured PEI Plate 220/65", KeepCheck.recipe(), "with its recipe");
        // Where its place is taken the plate comes back on another one, and where there is none nothing happens.
        KeepCheck.close();
        UseCheck.call("resetProject");
        if (UseCheck.button("New project") != null) UseCheck.press("New project");
        KeepCheck.arrive();
        opened(place, sizes);
        spread();
        step("undoModel");
        newPlate("other.stl", 15);
        open(0);
        step("redoModel");
        UseCheck.same("1: 4  2: 1  3: 4  4: 2", counts(), "beside a new plate");
        step("undoModel");
        UseCheck.same("1: 10  2: 1", counts(), "the plate of somebody's own stays");
        for (int more = 0; more < 5; more++) newPlate("more" + more + ".stl", 15);
        open(0);
        step("redoModel");
        KeepCheck.said("a full project", "This step needs 2 more plates. A project holds up to 8 plates, and this one has 7. Delete a plate first.");
        UseCheck.same(10, model().parts.length, "nothing has changed");
        KeepCheck.close();
    }

    private static void whatIsTooLargeIsTurnedOrLeftOut(File place) throws Exception {
        UseCheck.start(place);
        // One long part: towards the corners.
        opened(place, new float[]{195, 16, 10});
        UseCheck.call("startSlice");
        KeepCheck.arrive();
        KeepCheck.said("a long part", "Turned by 45° it fits. As it is it fits the A1 and the P1S.");
        UseCheck.same(true, UseCheck.button("Choose another printer") != null, "the other way");
        UseCheck.press("Turn it by 45°");
        KeepCheck.arrive();
        UseCheck.same("149.2", FieldValues.size(model().maxX - model().minX), "turned");
        ready();
        step("undoModel");
        UseCheck.same("195.0", FieldValues.size(model().maxX - model().minX), "and back");
        // The long part of a kit is turned by itself, and then all of them can be arranged.
        opened(place, new float[]{195, 16, 10}, new float[]{20, 20, 10});
        step("autoArrangeParts");
        KeepCheck.said("a kit with a long part", "Not every part fits", "“p0.stl” is 195.0 × 16.0 × 10.0 mm and does not fit the A1 mini.", "Without it the rest fits on this plate.");
        UseCheck.press("Turn it by 45°");
        KeepCheck.arrive();
        UseCheck.same("Prepare  ·  p0.stl turned", KeepCheck.status(), "what was turned");
        UseCheck.same("20.0", FieldValues.size(model().partBounds(1).maxX - model().partBounds(1).minX), "the other part is as it was");
        // A part that fits no way goes, and the rest is arranged; no part has another size than before.
        float[][] sizes = new float[9][];
        for (int part = 0; part < 9; part++) sizes[part] = part == 3 ? new float[]{200, 60, 10} : new float[]{80, 70, 10};
        opened(place, sizes);
        UseCheck.call("startSlice");
        KeepCheck.arrive();
        KeepCheck.said("a kit with a large base", "“p3.stl” is 200.0 × 60.0 × 10.0 mm and does not fit the A1 mini. It fits the A1 and the P1S. Without it the rest takes 2 plates.");
        UseCheck.same(true, UseCheck.button("Choose another printer") != null && UseCheck.button("Size by a measure") == null, "two ways on, and none that shrinks the others");
        UseCheck.press("Leave it out");
        KeepCheck.arrive();
        UseCheck.settle();
        UseCheck.same("p3.stl is left out. The rest is on plate 2", android.widget.Toast.last, "what happened");
        UseCheck.same("1: 4  2: 4", counts(), "the others");
        for (MeshModel.Part part : model().parts) UseCheck.same(false, part.name.equals("p3.stl"), "the base");
        UseCheck.same("70.0", FieldValues.size(Math.min(model().partBounds(0).maxX - model().partBounds(0).minX, model().partBounds(0).maxY - model().partBounds(0).minY)), "its size");
        step("undoModel");
        UseCheck.same("1: 9", counts(), "one step back");
        // Another printer says what goes there, by the same rule.
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("A1");
        KeepCheck.arrive();
        KeepCheck.said("on the larger printer", "There is no room for all of them", "7 of the 9 parts fit on this plate.");
        UseCheck.same(true, UseCheck.button("Put the rest on new plates") != null, "with the way on beside it");
        KeepCheck.close();
    }

    /** What was changed is asked by the recipe a plate was made with, and a plate that stayed or was deleted still belongs to its step. */
    private static void stepsKnowTheirPlates(File place) throws Exception {
        UseCheck.start(place);
        float[][] sizes = new float[10][];
        for (int part = 0; part < 10; part++) sizes[part] = new float[]{80, 70, 8};
        opened(place, sizes);
        spread();
        // Only the recipe of the first plate is another one now. So it is after a restart, and in a saved project.
        set("30", "3", false);
        KeepCheck.again();
        UseCheck.settle();
        File project = new File(place, "steps.alloy.zip");
        UseCheck.call("writeProjectArchive", Uri.fromFile(project));
        KeepCheck.arrive();
        UseCheck.call("readProjectArchive", Uri.fromFile(project));
        KeepCheck.arrive();
        if (UseCheck.button("Open") != null) UseCheck.press("Open");
        KeepCheck.arrive();
        KeepCheck.close();
        step("undoModel");
        UseCheck.same(false, KeepCheck.shown().contains("still there"), "nobody touched the others");
        UseCheck.same("1: 10", counts(), "so they go");
        step("redoModel");
        KeepCheck.close();
        UseCheck.same("1: 4  2: 4  3: 2", counts(), "and come back");
        // A plate that lost a part stays when it is wanted, and each step back asks again.
        open(1);
        UseCheck.call("removePart", 0);
        KeepCheck.arrive();
        KeepCheck.close();
        open(0);
        for (int round = 0; round < 2; round++) {
            step("undoModel");
            KeepCheck.said("round " + round, "Plate 2 is still there");
            UseCheck.press("Keep it");
            UseCheck.same("1: 10  2: 3", counts(), "it stays");
            step("redoModel");
            UseCheck.same("1: 4  2: 3  3: 2", counts(), "no part is there twice");
        }
        // Deleted, it comes back with the step, as the step made it.
        step("undoModel");
        UseCheck.press("Delete plate 2");
        UseCheck.settle();
        UseCheck.same("1: 10", counts(), "deleted");
        step("redoModel");
        UseCheck.same("1: 4  2: 4  3: 2", counts(), "no part is missing");
        KeepCheck.close();
    }

    private static void aKitLargerThanAProjectFillsIt(File place) throws Exception {
        UseCheck.start(place);
        float[][] sizes = new float[38][];
        for (int part = 0; part < 38; part++) sizes[part] = new float[]{80, 70, 8};
        opened(place, sizes);
        UseCheck.call("startSlice");
        KeepCheck.arrive();
        KeepCheck.said("a large kit", "4 of the 38 parts fit on this plate. The others need 9 more plates, and this project has room for 7. That leaves 6 parts over.");
        UseCheck.press("Fill 7 more plates");
        KeepCheck.arrive();
        UseCheck.settle();
        String four = "1: 4  2: 4  3: 4  4: 4  5: 4  6: 4  7: 4  8: 4";
        KeepCheck.said("what is left", "6 parts are left over", "“p32.stl”, “p33.stl”, “p34.stl”, “p35.stl”, “p36.stl” and “p37.stl”", "Save them as one file, and open that in a new project.");
        // Not saved after all: the way to do it stays.
        UseCheck.press("Save them");
        UseCheck.call("onActivityResult", UseCheck.get("REQUEST_PARTS_EXPORT"), Activity.RESULT_CANCELED, null);
        KeepCheck.said("after Cancel", "6 parts are left over");
        UseCheck.press("Save them");
        File left = new File(place, "left.stl");
        UseCheck.call("onActivityResult", UseCheck.get("REQUEST_PARTS_EXPORT"), Activity.RESULT_OK, new android.content.Intent("saved", Uri.fromFile(left)));
        PlateJobsCheck.until(() -> "The parts are saved".equals(android.widget.Toast.last), "saved");
        KeepCheck.close();
        UseCheck.same(four, counts(), "every plate is full");
        step("undoModel");
        KeepCheck.close();
        UseCheck.same("1: 38", counts(), "Undo brings all of them back");
        UseCheck.same("Undone: Spread over plates  ·  6 parts left over", android.widget.Toast.last, "and the step says what it left");
        UseCheck.call("resetProject");
        if (UseCheck.button("New project") != null) UseCheck.press("New project");
        KeepCheck.arrive();
        UseCheck.call("loadUris", new ArrayList<>(Arrays.asList(Uri.fromFile(left))), null, false);
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.same(6, model().parts.length, "the rest in a project of its own");
        UseCheck.same("p32.stl", model().parts[0].name, "with their names");
        spread();
        UseCheck.same("1: 4  2: 2", counts(), "on its plates");
        KeepCheck.close();
    }

    private static void longPartsComeInPairs(File place) throws Exception {
        UseCheck.start(place);
        opened(place, new float[]{195, 16, 10}, new float[]{195, 16, 10}, new float[]{20, 20, 10});
        UseCheck.call("startSlice");
        KeepCheck.arrive();
        KeepCheck.said("two rails", "“p0.stl” and “p1.stl” do not fit the A1 mini. Turned by 45° they fit. As they are they fit the A1 and the P1S. Without them the rest fits on this plate.");
        UseCheck.press("Turn them by 45°");
        KeepCheck.arrive();
        KeepCheck.said("and then", "2 of the 3 parts fit on this plate. The other one needs another plate.");
        UseCheck.press("Put the rest on new plates");
        KeepCheck.arrive();
        UseCheck.settle();
        UseCheck.same("1: 2  2: 1", counts(), "each has room");
        for (int plate = 0; plate < 2; plate++) { open(plate); ready(); }
        open(0);
        step("undoModel");
        step("undoModel");
        UseCheck.same("195.0", FieldValues.size(model().partBounds(0).maxX - model().partBounds(0).minX), "as it was");
        // One of them fits no way: it goes, and the other is turned.
        opened(place, new float[]{195, 16, 10}, new float[]{300, 200, 10}, new float[]{20, 20, 10});
        step("autoArrangeParts");
        KeepCheck.said("one that fits no way", "Turned by 45° “p0.stl” fits. Make “p1.stl” smaller, or split it in your CAD program. Without “p1.stl” the rest fits on this plate.");
        UseCheck.press("Leave it out");
        KeepCheck.arrive();
        UseCheck.settle();
        UseCheck.same("1: 2", counts(), "the others");
        ready();
        // A post lies down. Beside something else it is offered a plate of its own.
        UseCheck.call("resetProject");
        if (UseCheck.button("New project") != null) UseCheck.press("New project");
        KeepCheck.arrive();
        opened(place, new float[]{20, 20, 10});
        File post = new File(place, "post.stl");
        java.nio.file.Files.write(post.toPath(), ModelWorkbench.toStoredStl(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "post", 30, 40, 200)));
        UseCheck.call("addUris", new ArrayList<>(Arrays.asList(Uri.fromFile(post))), null);
        KeepCheck.arrive();
        KeepCheck.said("added to a plate", "“post.stl” was not added. It fits only turned, on a plate of its own.");
        UseCheck.press("Cancel");
        // It keeps nothing else from being added.
        UseCheck.call("addUris", new ArrayList<>(Arrays.asList(Uri.fromFile(post), Uri.fromFile(new File(place, "p0.stl")))), null);
        KeepCheck.arrive();
        KeepCheck.said("with another file", "There is no room for all of them", "“post.stl” was not added.");
        UseCheck.same(2, model().parts.length, "the other one is there");
        UseCheck.press("Put it on a new plate");
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.call("startSlice");
        KeepCheck.arrive();
        KeepCheck.said("a post", "Laid down and turned by 45° it fits. As it is it fits the A1 and the P1S.");
        UseCheck.press("Lay it down");
        KeepCheck.arrive();
        UseCheck.same("Prepare  ·  laid down", KeepCheck.status(), "what was done");
        UseCheck.same("30.0", FieldValues.size(model().maxZ - model().minZ), "on its wide side");
        ready();
    }

    private static void ready() throws Exception {
        PreparationValidator.Report report = PreparationValidator.validate(model(), KeepCheck.config(), null);
        UseCheck.same(true, report.isReady(), report.message());
    }

    private static void allPlatesAreReviewedLikeOne(File place) throws Exception {
        start(place);
        set("100", "2", false);
        newPlate("gasket.stl", 15);
        UseCheck.call("beginBatchSliceAfterPermission");
        reviewed();
        KeepCheck.said("nothing is wrong", "Good to know");
        UseCheck.same(true, UseCheck.button("Slice") != null, "so nothing is warned of");
        UseCheck.press("Cancel");
        UseCheck.call("switchPlate", 0);
        KeepCheck.arrive();
        KeepCheck.close();
    }

    private static void aRecipeFromAFileCanBeChanged(File place) throws Exception {
        start(place);
        UseCheck.call("importUris", new ArrayList<>(Arrays.asList(project3mf(place, "4"))), null, null);
        KeepCheck.arrive();
        if (StartCheck.find("Replace what is there") != null) UseCheck.press("Replace what is there");
        UseCheck.press("Use the file's");
        UseCheck.same("PLA 0.16 mm 25 % 4 walls supports Textured PEI Plate 221/55", KeepCheck.recipe(), "the file's");
        UseCheck.call("showBundledProfilePicker");
        KeepCheck.said("the printers", "P1S", "A1 mini");
        KeepCheck.close();
        // From the form, with what was typed there.
        UseCheck.call("showRecipe", (Object) null);
        KeepCheck.box("Walls").setText("5");
        UseCheck.press("PLA Matte");
        KeepCheck.said("its own first", "From a file", "PLA Basic", "TPU 95A HF");
        UseCheck.press("PETG HF");
        KeepCheck.said("what goes", "Change to PETG HF?", "This recipe came with a file", "open that file again");
        UseCheck.press("Keep mine");
        UseCheck.press("PLA Matte");
        UseCheck.press("PETG HF");
        UseCheck.press("Change");
        UseCheck.press("Apply");
        UseCheck.same("PETG 0.16 mm 25 % 5 walls supports Textured PEI Plate 245/70", KeepCheck.recipe(), "another plastic, and the part as it was");
        KeepCheck.close();
        // Back to the app's own, with everything that is not the plastic's.
        UseCheck.call("importUris", new ArrayList<>(Arrays.asList(project3mf(place, "6"))), null, null);
        KeepCheck.arrive();
        if (StartCheck.find("Replace what is there") != null) UseCheck.press("Replace what is there");
        UseCheck.press("Use the file's");
        UseCheck.call("showProfileReview");
        UseCheck.press("Back to the built-in profile");
        KeepCheck.said("the nearest one", "Change to PLA Basic?");
        UseCheck.press("Change");
        UseCheck.same("PLA 0.16 mm 25 % 6 walls supports Textured PEI Plate 220/55", KeepCheck.recipe(), "the recipe in use stays");
        UseCheck.same(false, ProfileCatalog.isImported((ProfileCatalog.Profile) UseCheck.get("profile")), "on a profile of the app");
        KeepCheck.close();
        // A printer the app has no recipes for says so, and the way on.
        KeepCheck.importFile(place, "x1.json", "{\"type\":\"machine\",\"name\":\"Mine\",\"printer_model\":\"Bambu Lab X1 Carbon\",\"printable_area\":[\"0x0\",\"256x0\",\"256x256\",\"0x256\"],\"printable_height\":\"250\",\"nozzle_diameter\":[\"0.6\"]}");
        if (UseCheck.button("Use it") != null) UseCheck.press("Use it");
        KeepCheck.close();
        UseCheck.call("showMaterialRecipePicker");
        KeepCheck.said("no list", "From a file", "Alloy has no recipes of its own for the Mine");
        KeepCheck.close();
        UseCheck.call("showBundledProfilePicker");
        KeepCheck.said("the printer in use", "from a file", "0.6 mm nozzle");
        UseCheck.press("P1S");
        KeepCheck.said("another nozzle", "0.4 mm nozzle, not 0.6 mm");
        UseCheck.press("Change");
        UseCheck.same("P1S", printer(), "and back among those of the app");
        KeepCheck.close();
    }

    private static void presetsOneAfterTheOther(File place) throws Exception {
        String print = "{\"type\":\"process\",\"name\":\"Strong\",\"inherits\":\"0.20mm Standard @BBL A1M\",\"layer_height\":\"0.16\"}";
        for (boolean printFirst : new boolean[]{false, true}) {
            start(new File(place, printFirst ? "print first" : "filament first"));
            set("40", "5", true);
            if (!printFirst) {
                KeepCheck.importFile(place, "filament.json", KeepCheck.PETG);
                KeepCheck.said("nothing goes", "Recipe imported");
                KeepCheck.close();
            }
            KeepCheck.importFile(place, "print.json", print);
            KeepCheck.said("what a person set is asked about", "Use this recipe?", "It replaces what you set yourself: infill, walls and supports.");
            UseCheck.press("Keep mine");
            UseCheck.same(true, KeepCheck.recipe().contains("40 % 5 walls supports"), KeepCheck.recipe());
            KeepCheck.importFile(place, "print.json", print);
            UseCheck.press("Use it");
            UseCheck.same(true, KeepCheck.recipe().contains("0.16 mm 15 % 2 walls Textured"), KeepCheck.recipe());
            // What is set after one import is a person's too, and the next file's own value is not.
            set("40", "2", false);
            KeepCheck.importFile(place, "filament.json", KeepCheck.PETG);
            KeepCheck.said("a filament leaves it", "Recipe imported");
            KeepCheck.close();
            UseCheck.same("PETG 0.16 mm 40 % 2 walls Textured PEI Plate 245/70", KeepCheck.recipe(), "both presets and one change");
            KeepCheck.importFile(place, "print.json", print);
            KeepCheck.said("only that", "It replaces what you set yourself: infill.");
            KeepCheck.close();
        }
    }

    private static void aShapeIsCalledAfterItsSize(File place) throws Exception {
        start(place);
        UseCheck.call("showPrimitiveDimensions", ModelWorkbench.Primitive.BOX);
        KeepCheck.box("Width (mm)").setText("12.5");
        KeepCheck.box("Depth (mm)").setText("12.5");
        KeepCheck.box("Height (mm)").setText("2.4");
        UseCheck.press("Create");
        KeepCheck.arrive();
        UseCheck.same(true, ((MeshModel) UseCheck.get("model")).displayName.contains("Box  ·  12.5 × 12.5 × 2.4 mm"), ((MeshModel) UseCheck.get("model")).displayName);
        KeepCheck.close();
    }
}
