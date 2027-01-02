package com.mbaliga.alloy;

import android.app.Dialog;
import android.content.Context;
import android.content.res.Resources;
import android.net.Uri;
import android.os.Handler;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/** What a person set, sliced or saved stays until that person changes it, and what the app says can be understood. parity/test_screens.py runs it: KeepCheck folder assets res. */
public final class KeepCheck {
    public static void main(String[] args) throws Exception {
        Context.assets = new File(args[1]);
        Resources.res = new File(args[2]);
        Resources.widthDp = 411;
        Resources.heightDp = 891;
        try {
            File all = new File(args[0]);
            aMaterialLeavesTheRecipeAlone(new File(all, "material"));
            aPrinterKeepsTheMaterial(new File(all, "printer"));
            theFormTakesAnotherMaterialAlong(new File(all, "form"));
            aPlateIsAskedAboutOnce(new File(all, "plate"));
            everyPlateHasItsTemperature(new File(all, "plates"));
            aPresetLeavesTheRestAlone(new File(all, "preset"));
            aSavedProfileIsTheRecipeInUse(new File(all, "profile"));
            aClearedPlateComesBack(new File(all, "cleared"));
            aDeletedPlateComesBackAnywhere(new File(all, "deleted"));
            undoSaysWhatItUndid(new File(all, "undo"));
            theModelCanBeSaved(new File(all, "model"));
            aSoundModelIsNotRepaired(new File(all, "sound"));
            theWelcomeLeadsToThePrinter(new File(all, "welcome"));
            applyWithoutAChangeKeepsTheSlice(new File(all, "apply"));
            aProjectOpensFromAnywhere(new File(all, "project"));
            backWhileThePlateOpensLosesNothing(new File(all, "back"));
            theHistorySaysWhatWasDone(new File(all, "history"));
            goodNewsPassesBy(new File(all, "news"));
            theMenuSaysWhatItCannotDo(new File(all, "menu"));
            theInventoryIsRightAndCanBeRead(new File(all, "inventory"));
            theLibraryOpensWhatItShows(new File(all, "library"));
            thePlanHoldsTheSettingsOnce(new File(all, "plan"));
            helpIsFoundInEverydayWords(new File(all, "help"));
        } catch (Throwable error) {
            error.printStackTrace();
            System.exit(1);
        }
        System.out.println("ok");
        System.exit(0);
    }

    private static MainActivity app;

    private static void start(File place) throws Exception {
        app = UseCheck.start(place);
        UseCheck.put("block.stl", 20);
        close();
        Toast.last = null;
    }

    // ---- the recipe

    static Slicer.Config config() throws Exception { return (Slicer.Config) UseCheck.get("config"); }

    static String recipe() throws Exception {
        Slicer.Config now = config();
        return now.filament + " " + FieldValues.text(now.layerHeight, 3) + " mm " + Math.round(now.infill * 100) + " % " + now.perimeters + " walls " + (now.supports ? "supports " : "")
                + now.nativeSettings.get("curr_bed_type") + " " + Math.round(now.nozzleTemperature) + "/" + Math.round(now.bedTemperature);
    }

    private static void mine() throws Exception {
        Slicer.Config now = config();
        now.layerHeight = 0.12f; now.infill = 0.4f; now.perimeters = 5; now.supports = true;
        slice();
    }

    private static void slice() throws Exception {
        UseCheck.set("slice", new LegacyOfflineEngine().slice((MeshModel) UseCheck.get("model"), config(), null));
        UseCheck.call("refreshActions");
    }

    private static boolean sliced() throws Exception { return UseCheck.get("slice") != null; }

    private static void aMaterialLeavesTheRecipeAlone(File place) throws Exception {
        start(place);
        mine();
        String before = recipe();
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press("PLA Basic");
        UseCheck.same(before, recipe(), "the material that is in use already");
        UseCheck.same(true, sliced(), "its slice stays");
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("A1 mini");
        UseCheck.same(before, recipe(), "the printer that is in use already");
        UseCheck.same(true, sliced(), "and the slice");
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press("PETG Basic");
        UseCheck.same("PETG 0.12 mm 40 % 5 walls supports Textured PEI Plate 245/70", recipe(), "PETG with the recipe of this person");
        UseCheck.same("Ready to slice  ·  A1 mini, PETG Basic", status(), "the line above names the material");
        // Temperatures go with the plastic, so the person hears that theirs go.
        config().nozzleTemperature = 251f;
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press("TPU 95A HF");
        said("the nozzle temperature", "nozzle temperature", "stay");
        UseCheck.press("Keep mine");
        UseCheck.same("PETG 0.12 mm 40 % 5 walls supports Textured PEI Plate 251/70", recipe(), "a no leaves it all");
    }

    private static void aPrinterKeepsTheMaterial(File place) throws Exception {
        start(place);
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press("PETG Basic");
        mine();
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("A1");
        UseCheck.same(true, recipe().startsWith("PETG 0.12 mm 40 % 5 walls supports"), "the A1 prints the same PETG: " + recipe());
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("P1S");
        said("no such PETG on the P1S", "no recipe for PETG Basic on the P1S", "PETG HF");
        UseCheck.press("Change");
        UseCheck.same(true, recipe().startsWith("PETG 0.12 mm"), "the nearest of its kind: " + recipe());
        UseCheck.same(250f, config().bedZ, "on the larger plate");
    }

    private static void theFormTakesAnotherMaterialAlong(File place) throws Exception {
        start(place);
        slice();
        UseCheck.call("showRecipe", (Object) null);
        box("Layer height (mm)").setText("0.12");
        UseCheck.press("PLA Basic");
        UseCheck.press("PETG Basic");
        UseCheck.same("0.12", box("Layer height (mm)").getText().toString(), "what was typed is still there");
        UseCheck.same("245", box("Nozzle (°C)").getText().toString(), "the temperature of the other material");
        UseCheck.same(true, sliced() && recipe().startsWith("PLA 0.2 mm"), "nothing counts yet: " + recipe());
        open().back();
        said("leaving it is asked about", "not kept");
        UseCheck.press("Keep editing");
        UseCheck.press("Apply");
        UseCheck.same("PETG 0.12 mm 15 % 2 walls Textured PEI Plate 245/70", recipe(), "applied as a whole");
        UseCheck.same("PETG Basic", UseCheck.call("profileMaterialLabel"), "the material too");
        close();
        UseCheck.call("showRecipe", (Object) null);
        box("Walls").setText("many");
        UseCheck.press("PETG Basic");
        UseCheck.same(null, StartCheck.find("PVA"), "a box that is wrong is put right first");
        close();
    }

    private static void aPlateIsAskedAboutOnce(File place) throws Exception {
        start(place);
        UseCheck.call("showRecipe", (Object) null);
        plate("Textured PEI Plate", "Textured Cool Plate");
        UseCheck.same("", box("Plate (°C)").getText().toString(), "no number that belongs to another plate");
        said("a plate without a temperature", "no bed temperature for the Textured Cool Plate");
        UseCheck.press("Apply");
        UseCheck.same(true, open() != null, "a plate that was chosen needs its temperature");
        box("Plate (°C)").setText("43");
        UseCheck.press("Apply");
        UseCheck.same("PLA 0.2 mm 15 % 2 walls Textured Cool Plate 220/43", recipe(), "one answer");
        UseCheck.same(43f, config().firstLayerBedTemperature, "does for the first layer too");
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press("PETG Basic");
        said("another material wants another one", "How warm is the plate?");
        UseCheck.press("Later");
        UseCheck.same(true, BuildPlate.borrowed(config().nativeSettings), "the check before slicing knows that it is missing");
        UseCheck.call("showRecipe", (Object) null);
        box("Infill (%)").setText("20");
        UseCheck.press("Apply");
        UseCheck.same(true, BuildPlate.borrowed(config().nativeSettings) && config().infill == 0.2f, "another change is no answer");
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press("PLA Basic");
        UseCheck.same("PLA 0.2 mm 20 % 2 walls Textured Cool Plate 220/43", recipe(), "what was typed for PLA is known again");
        UseCheck.same(null, open(), "and nobody is asked");
        // A temperature that only a project brought along is known again too.
        config().nativeSettings.put("textured_cool_plate_temp", "47");
        config().nativeSettings.put("textured_cool_plate_temp_initial_layer", "47");
        config().bedTemperature = config().firstLayerBedTemperature = 47f;
        for (String material : new String[]{"PVA", "PLA Basic"}) {
            UseCheck.call("showMaterialRecipePicker");
            UseCheck.press(material);
            close();
        }
        UseCheck.same("PLA 0.2 mm 20 % 2 walls Textured Cool Plate 220/47", recipe(), "what came with the project");
        // The plate the recipe came with still has its own.
        UseCheck.call("showRecipe", (Object) null);
        plate("Textured Cool Plate", "Textured PEI Plate");
        UseCheck.same("65", box("Plate (°C)").getText().toString(), "the first plate keeps its own");
        close();
    }

    static void plate(String from, String to) throws Exception {
        UseCheck.press(from);
        UseCheck.press(to);
    }

    private static void everyPlateHasItsTemperature(File place) throws Exception {
        start(place);
        UseCheck.same("PLA 0.2 mm 15 % 2 walls Textured PEI Plate 220/65", recipe(), "an A1 mini starts on the plate it comes with");
        UseCheck.call("showRecipe", (Object) null);
        String on = "Textured PEI Plate";
        for (String[] each : new String[][]{{"High Temp Plate", "60"}, {"Cool Plate", "35"}, {"SuperTack Plate", "45"}, {"Engineering Plate", "0"}}) {
            plate(on, on = each[0]);
            UseCheck.same(each[1], box("Plate (°C)").getText().toString(), each[0]);
            UseCheck.same(each[1].equals("0"), shown().contains("Not for this plate. The recipe has 0 °C for the Engineering Plate"), "what is said of the " + each[0]);
        }
        close();
        // The plate stays with another material, also where that is not made for it.
        config().nativeSettings.put("curr_bed_type", "Cool Plate");
        config().bedTemperature = config().firstLayerBedTemperature = 35f;
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press("PETG Basic");
        said("PETG on a cool plate", "Another plate is needed", "Not for this plate", "Cool Plate");
        close();
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("P1S");
        close();
        start(new File(place, "P1S"));
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("P1S");
        UseCheck.same("PLA 0.2 mm 15 % 2 walls Textured PEI Plate 220/55", recipe(), "the temperature of the P1S for the same plate");
    }

    static void importFile(File place, String name, String json) throws Exception {
        File file = new File(place, name);
        Files.write(file.toPath(), json.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        UseCheck.call("importBambuProfiles", new ArrayList<>(Arrays.asList(Uri.fromFile(file))));
        for (int wait = 0; wait < 200 && (Boolean) UseCheck.get("profileImporting"); wait++) UseCheck.settle();
        UseCheck.settle();
    }

    static final String PETG = "{\"type\":\"filament\",\"name\":\"My PETG\",\"inherits\":\"Bambu PETG Basic @BBL A1M 0.4 nozzle\",\"nozzle_temperature\":[\"245\"]}",
            STRONG = "{\"type\":\"process\",\"name\":\"Strong\",\"inherits\":\"0.20mm Standard @BBL A1M\",\"wall_loops\":\"6\"}";

    private static void aPresetLeavesTheRestAlone(File place) throws Exception {
        start(place);
        mine();
        importFile(place, "filament.json", PETG);
        said("a filament", "Recipe imported", "Your printer and print settings stay as they were.");
        UseCheck.same("PETG 0.12 mm 40 % 5 walls supports Textured PEI Plate 245/70", recipe(), "and they did");
        close();
        // The other way: a print preset over somebody's temperatures.
        start(new File(place, "process"));
        mine();
        config().nozzleTemperature = config().firstLayerNozzleTemperature = 228f;
        config().extrusionMultiplier = 0.93f;
        String before = recipe();
        importFile(place, "process.json", STRONG);
        said("it asks first", "Use this recipe?", "filament stay", "It replaces what you set yourself: layer height, infill, walls and supports.");
        UseCheck.same(before, recipe(), "nothing counts before the answer");
        UseCheck.same(true, sliced(), "not even for the slice");
        UseCheck.press("Keep mine");
        UseCheck.same(before, recipe(), "a no leaves it all");
        importFile(place, "process.json", STRONG);
        UseCheck.press("Use it");
        UseCheck.same("PLA 0.2 mm 15 % 6 walls Textured PEI Plate 228/65", recipe(), "a yes brings the print settings only");
        UseCheck.same(0.93f, config().extrusionMultiplier, "with the flow of this person");
    }

    private static void aSavedProfileIsTheRecipeInUse(File place) throws Exception {
        start(place);
        mine();
        File file = new File(place, "mine.json");
        UseCheck.call("writeProfileExport", Uri.fromFile(file));
        for (int wait = 0; wait < 200 && !"Profile saved".equals(Toast.last); wait++) UseCheck.settle();
        String before = recipe();
        start(new File(place, "other phone"));
        importFile(place, "mine.json", new String(Files.readAllBytes(file.toPath()), java.nio.charset.StandardCharsets.UTF_8));
        UseCheck.same(before, recipe(), "what somebody else gets");
        close();
    }

    static List<String> steps() throws Exception { return ((ModelHistoryStore) UseCheck.get("modelHistoryStore")).labels((Integer) UseCheck.get("activePlateIndex")); }

    private static void undo() throws Exception {
        UseCheck.call("undoModel");
        UseCheck.settle();
    }

    private static void aClearedPlateComesBack(File place) throws Exception {
        start(place);
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.settle();
        UseCheck.call("clearPlate");
        UseCheck.settle();
        close();
        UseCheck.call("resetProject");
        said("its steps are work", "Start a new project?");
        UseCheck.press("Cancel");
        UseCheck.call("importUris", new ArrayList<>(Arrays.asList(UseCheck.file("other.stl", 15))), null, null);
        UseCheck.settle();
        UseCheck.same(null, open(), "an empty plate takes a model without a question");
        UseCheck.same(15f, width(), "the new model");
        undo();
        undo();
        UseCheck.same(20f, width(), "and the cleared one is back after " + steps());
        // The model of a first start is nobody's work, and comes back all the same.
        app = UseCheck.start(new File(place, "first"));
        UseCheck.call("clearPlate");
        UseCheck.settle();
        UseCheck.same(false, UseCheck.call("projectHasWork"), "nothing of anyone's");
        UseCheck.put("other.stl", 15);
        undo();
        undo();
        UseCheck.same(PreviousProject.STARTER, ((MeshModel) UseCheck.get("model")).displayName, "as Clear promised");
        close();
    }

    private static void aDeletedPlateComesBackAnywhere(File place) throws Exception {
        start(place);
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.settle();
        UseCheck.call("createPlate");
        UseCheck.settle();
        UseCheck.put("second.stl", 15);
        UseCheck.call("switchPlate", 0);
        UseCheck.settle();
        UseCheck.call("deletePlate");
        UseCheck.settle();
        UseCheck.call("createPlate");
        UseCheck.settle();
        UseCheck.same(0, UseCheck.get("activePlateIndex"), "the new plate has its place");
        UseCheck.put("third.stl", 12);
        UseCheck.call("deletePlate");
        UseCheck.settle();
        UseCheck.call("createPlate");
        UseCheck.settle();
        UseCheck.put("fourth.stl", 11);
        UseCheck.call("showPlates");
        said("both are offered", "block.stl", "third.stl", "Bring back plate 1");
        UseCheck.press("Bring back plate 1");
        UseCheck.settle();
        UseCheck.same(20f, width(), "the first one that was deleted");
        UseCheck.same(2, UseCheck.get("activePlateIndex"), "in a free place");
        UseCheck.same("Mirrored left to right", steps().get(steps().size() - 1), "with its steps");
        UseCheck.call("showPlates");
        said("under its new number", "Plate 1  ·  fourth.stl", "Plate 2  ·  second.stl", "Plate 3  ·  block.stl", "third.stl");
        close();
        undo();
        UseCheck.same("block.stl", ((MeshModel) UseCheck.get("model")).displayName, "that can be undone");
        UseCheck.same(2, UseCheck.get("activePlateIndex"), "where it is now");
    }

    private static void undoSaysWhatItUndid(File place) throws Exception {
        start(place);
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.settle();
        undo();
        UseCheck.same("Undone: Mirrored left to right", Toast.last, "in passing");
        UseCheck.call("redoModel");
        UseCheck.settle();
        UseCheck.same("Done again: Mirrored left to right", Toast.last, "and back");
        UseCheck.call("showRecipe", (Object) null);
        box("Infill (%)").setText("40");
        UseCheck.press("Apply");
        undo();
        said("after a change of the recipe", "Undone", "Mirrored left to right", "The recipe stays");
        UseCheck.same(0.4f, config().infill, "and it does");
        close();
    }

    private static void theModelCanBeSaved(File place) throws Exception {
        start(place);
        UseCheck.call("showMoreActions");
        said("it is offered", "Save the model");
        close();
        UseCheck.call("showModelArray");
        box("How many, 2 to 32").setText("3");
        UseCheck.press("Make copies");
        UseCheck.settle();
        float wide = width();
        File file = new File(place, "saved.stl");
        UseCheck.call("writeModelExport", Uri.fromFile(file));
        for (int wait = 0; wait < 200 && !"Model saved as STL".equals(Toast.last); wait++) UseCheck.settle();
        UseCheck.same("Model saved as STL", Toast.last, "said in passing");
        start(new File(place, "another program"));
        UseCheck.call("importUris", new ArrayList<>(Arrays.asList(Uri.fromFile(file))), null, null);
        UseCheck.settle();
        if (StartCheck.find("Replace what is there") != null) UseCheck.press("Replace what is there");
        UseCheck.same(wide, width(), "the plate as it stood");
        close();
    }

    private static void aSoundModelIsNotRepaired(File place) throws Exception {
        start(place);
        slice();
        int steps = steps().size();
        UseCheck.call("repairGeometry");
        for (int wait = 0; wait < 200 && (Boolean) UseCheck.get("repairingGeometry"); wait++) UseCheck.settle();
        UseCheck.settle();
        UseCheck.same("Nothing to repair", Toast.last, "an STL holds each corner many times, which is no fault");
        UseCheck.same(steps, steps().size(), "so it is no step");
        UseCheck.same(true, sliced(), "and the slice stays");
        // One side is gone, and then two that meet.
        for (int[] gone : new int[][]{{4}, {2, 3, 4, 5}}) {
            MeshModel whole = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", 20, 20, 20);
            java.util.ArrayList<Integer> faces = new java.util.ArrayList<>();
            for (int corner = 0; corner < whole.triangles.length; corner++) { final int triangle = corner / 3; if (Arrays.stream(gone).noneMatch(each -> each == triangle)) faces.add(whole.triangles[corner]); }
            java.util.ArrayList<Float> corners = new java.util.ArrayList<>();
            for (float value : whole.vertices) corners.add(value + 3f);
            File file = new File(place, "open" + gone.length + ".stl");
            java.nio.file.Files.write(file.toPath(), ModelWorkbench.toBinaryStl(MeshModel.generated("open", corners, faces, null)));
            UseCheck.call("loadUris", new ArrayList<>(Arrays.asList(Uri.fromFile(file))), null, false);
            arrive();
            UseCheck.call("repairGeometry");
            arrive();
            if (gone.length == 1) UseCheck.same("Repaired: 1 hole closed", Toast.last, "what was done");
            else said("what was not", "Alloy cannot close the", "open edges. Repair the model in your CAD program.");
            close();
        }
    }

    private static void theWelcomeLeadsToThePrinter(File place) throws Exception {
        start(place);
        UseCheck.call("showFirstRunOnboarding", 1);
        said("the second page", "Alloy slices for the A1 mini");
        UseCheck.press("Choose your printer");
        UseCheck.press("P1S");
        said("says so", "Alloy slices for the P1S");
        UseCheck.same(250f, config().bedZ, "and it is");
        close();
    }

    // ---- slices, files and steps

    private static void applyWithoutAChangeKeepsTheSlice(File place) throws Exception {
        start(place);
        slice();
        UseCheck.call("showPrepare");
        UseCheck.press("Apply");
        UseCheck.same(true, sliced(), "a look at Prepare");
        UseCheck.call("showPartTransform", 0);
        UseCheck.press("Apply");
        UseCheck.same(true, sliced(), "a look at a part");
        UseCheck.call("showPrepare");
        box("Turn (°)").setText("30");
        UseCheck.press("Apply");
        UseCheck.same(false, sliced(), "a real turn");
    }

    private static void aProjectOpensFromAnywhere(File place) throws Exception {
        start(place);
        UseCheck.call("createPlate");
        arrive();
        File project = new File(place, "mine.alloy.zip"), renamed = new File(place, "download.zip");
        UseCheck.call("writeProjectArchive", Uri.fromFile(project));
        arrive();
        UseCheck.same("Project saved", Toast.last, "said in passing");
        UseCheck.same(null, open(), "without a window");
        Files.copy(project.toPath(), renamed.toPath());
        for (File file : new File[]{project, renamed}) {
            start(new File(place, "on " + file.getName()));
            UseCheck.call("openIncoming", new ArrayList<>(Arrays.asList(Uri.fromFile(file))));
            arrive();
            UseCheck.press("Open");
            UseCheck.same(2, ((PlateStore) UseCheck.get("plateStore")).plates().size(), file.getName() + " tapped in Files");
            UseCheck.same(true, UseCheck.get("plateIsEmpty"), "its empty plate says what to do");
            UseCheck.same("Project opened", Toast.last, "and no window");
        }
        // Models in a ZIP are still models, and every refusal names a button there is.
        File models = new File(place, "models.zip");
        try (java.util.zip.ZipOutputStream zip = new java.util.zip.ZipOutputStream(new java.io.FileOutputStream(models))) {
            zip.putNextEntry(new java.util.zip.ZipEntry("models/part.stl"));
            zip.write(ModelWorkbench.toStoredStl(ModelWorkbench.create(ModelWorkbench.Primitive.values()[0], "part", 12, 12, 12)));
            zip.closeEntry();
        }
        UseCheck.call("openIncoming", new ArrayList<>(Arrays.asList(Uri.fromFile(models))));
        arrive();
        close();
        UseCheck.same(12f, width(), "a ZIP of models");
        UseCheck.call("readProjectArchive", Uri.fromFile(models));
        arrive();
        said("no project", "not an Alloy project", "under More");
        close();
        UseCheck.call("readProjectArchive", Uri.fromFile(new File(place, "gone.alloy.zip")));
        arrive();
        said("a file that was deleted", "no longer there");
        UseCheck.same(false, shown().contains("gone.alloy.zip"), "no path of the phone: " + shown());
        close();
    }

    /** Waits until a project has been read or written. */
    static void arrive() throws Exception {
        UseCheck.settle();
        for (int wait = 0; wait < 400 && (Boolean) UseCheck.get("projectTransferring"); wait++) UseCheck.settle();
        UseCheck.settle();
    }

    static float width() throws Exception {
        MeshModel model = (MeshModel) UseCheck.get("model");
        return model.maxX - model.minX;
    }

    private static void backWhileThePlateOpensLosesNothing(File place) throws Exception {
        start(place);
        // A phone that was closed: the same files and settings, and a screen of its own.
        MainActivity again = again();
        again.onBackPressed();
        UseCheck.same(true, again.left, "Back on the first page leaves the app");
        again = again();
        UseCheck.call("cancelImportOnRequest");
        UseCheck.settle();
        UseCheck.same("Plate 1 is not open yet", status(), "stopped by hand");
        UseCheck.same("block.stl", ((HeaderBar) UseCheck.get("headerView")).shown(), "its name stands above");
        ArcNavigationBar bar = (ArcNavigationBar) UseCheck.get("arcNavigation");
        UseCheck.same("Open plate 1", bar.displayedContextLabel(), "the next step");
        UseCheck.call("openArcContext");
        UseCheck.settle();
        UseCheck.same(20f, width(), "and there it is");
    }

    static MainActivity again() throws Exception {
        Dialog.OPENED.clear();
        MainActivity next = new MainActivity();
        java.lang.reflect.Field field = UseCheck.class.getDeclaredField("activity");
        field.setAccessible(true);
        field.set(null, next);
        next.onCreate(null);
        UseCheck.same(true, UseCheck.get("importing"), "the plate is on its way");
        return app = next;
    }

    private static void theHistorySaysWhatWasDone(File place) throws Exception {
        start(place);
        for (int time = 0; time < 3; time++) { UseCheck.call("layCurrentModelFlat"); UseCheck.settle(); }
        UseCheck.same("block.stl", ((MeshModel) UseCheck.get("model")).displayName, "a name does not grow");
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.settle();
        UseCheck.call("addUris", new ArrayList<>(Arrays.asList(UseCheck.file("cube.stl", 10))), null);
        UseCheck.settle();
        close();
        UseCheck.call("removePart", 1);
        UseCheck.settle();
        List<String> steps = ((ModelHistoryStore) UseCheck.get("modelHistoryStore")).labels(0);
        UseCheck.same("Laid flat|Mirrored left to right|Added  ·  cube.stl|Removed  ·  cube.stl", String.join("|", steps.subList(steps.size() - 4, steps.size())), "each step by what it did");
        // A plate that is being deleted, and Back before the next one is there.
        UseCheck.call("createPlate");
        UseCheck.settle();
        UseCheck.put("second.stl", 15);
        UseCheck.call("switchPlate", 0);
        UseCheck.settle();
        int before = ((ModelHistoryStore) UseCheck.get("modelHistoryStore")).labels(0).size();
        UseCheck.call("deletePlate");
        app.onBackPressed();
        UseCheck.settle();
        UseCheck.same(before, ((ModelHistoryStore) UseCheck.get("modelHistoryStore")).labels(0).size(), "the plate stays with its steps");
    }

    private static void goodNewsPassesBy(File place) throws Exception {
        start(place);
        for (String[] step : new String[][]{{"layCurrentModelFlat", "Laid flat"}, {"autoOrientCurrentModel", "Best side down"}}) {
            UseCheck.call(step[0]);
            UseCheck.settle();
            UseCheck.same(null, open(), step[1] + " needs no window");
            UseCheck.same(true, Toast.last.startsWith(step[1]), Toast.last);
        }
        UseCheck.call("writeProfileExport", Uri.fromFile(new File(place, "profile.json")));
        for (int wait = 0; wait < 200 && !"Profile saved".equals(Toast.last); wait++) UseCheck.settle();
        UseCheck.same("Profile saved", Toast.last, "a saved profile");
        // What a phone says of a file is a path and a code; a person hears what it means.
        UseCheck.same(JobFailure.GONE, JobFailure.reason(new java.io.FileNotFoundException("/data/user/0/a.zip (No such file or directory)")), "a missing file");
        UseCheck.same(JobFailure.DAMAGED, JobFailure.reason(new java.io.IOException("x", new java.util.zip.ZipException("invalid LOC header"))), "a damaged ZIP");
        UseCheck.same(JobFailure.DAMAGED, JobFailure.reason(new java.io.EOFException("Unexpected end of ZLIB input stream")), "half a file");
        UseCheck.same(true, JobFailure.reason(new java.io.IOException("write failed: ENOSPC (No space left on device)")).contains("no room"), "a full phone");
        UseCheck.same(JobFailure.LARGE, JobFailure.reason(new java.io.IOException("3MF exceeds the supported triangle count")), "a large model");
        for (String technical : new String[]{"OBJ vertex is invalid at line 1", "3MF references missing object 7", "Project archive has duplicate manifest", "Model cache contains a corrupted content-addressed file"})
            UseCheck.same(false, JobFailure.reason(new java.io.IOException(technical)).matches("(?i).*(vertex|object 7|manifest|cache|line 1).*"), technical);
        UseCheck.set("activeSliceJobId", "job");
        UseCheck.call("sliceCouldNotStart", "job", new java.io.IOException("write failed: ENOSPC (No space left on device)"));
        said("a full phone when a slice starts", "no room left on this phone");
        close();
        UseCheck.same("There is no model in this ZIP.", JobFailure.reason(new java.io.IOException("There is no model in this ZIP.")), "plain words stay");
    }

    private static void theMenuSaysWhatItCannotDo(File place) throws Exception {
        start(place);
        slice();
        UseCheck.call("showMoreActions");
        View share = StartCheck.find("Share");
        UseCheck.same(null, share, "nothing to tap that always refuses");
        said("but it is there, with the reason", "Share", "approved for printing");
        UseCheck.same(false, shown().contains("Bambu Handy"), "said once");
        close();
        UseCheck.set("profileImporting", true);
        UseCheck.call("refreshActions");
        UseCheck.call("showActiveArcOperation");
        UseCheck.press("Stop it");
        UseCheck.press("Stop");
        UseCheck.same(false, UseCheck.get("profileImporting"), "a profile that is read can be stopped");
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("P1S");
        close();
        UseCheck.call("showMaterialScopeReview");
        said("one size for one printer", String.valueOf(UseCheck.call("profileBuildVolumeLabel")));
        close();
    }

    // ---- inventory, Library, plan and help

    private static void theInventoryIsRightAndCanBeRead(File place) throws Exception {
        start(place);
        InventoryStore stock = (InventoryStore) UseCheck.get("inventoryStore");
        InventoryStore.Item belt = stock.addCustom("Belt", "Spare", "each", 3, 0, 30, "");
        UseCheck.same("No service noted", item(stock, "Belt").statusLabel(), "counted by hand");
        stock.markServiced(belt);
        UseCheck.same("Ready", item(stock, "Belt").statusLabel(), "serviced");
        Context.settings.apply("alloy_inventory").edit().putLong("next_service." + belt.id, System.currentTimeMillis() - 86_400_000L).commit();
        UseCheck.same(true, item(stock, "Belt").needsServiceAttention(), "a day late");
        UseCheck.call("updateInventorySummary");
        UseCheck.same(View.VISIBLE, ((View) UseCheck.get("inventoryView")).getVisibility(), "the line on the page says so");
        // The phone turns dark while the list is open, and a change fills it again.
        int ground = new Look(app).panel;
        UseCheck.call("showInventory");
        Resources.night = true;
        try {
            app.onConfigurationChanged(app.getResources().getConfiguration());
            UseCheck.call("updateInventorySummary");
            double least = contrast((View) UseCheck.get("inventoryRows"), ground);
            UseCheck.same(true, least >= 4.5, "its rows can still be read: " + least);
        } finally {
            Resources.night = false;
            app.onConfigurationChanged(app.getResources().getConfiguration());
        }
        close();
    }

    private static InventoryStore.Item item(InventoryStore stock, String name) {
        for (InventoryStore.Item item : stock.items()) if (item.name.equals(name)) return item;
        return null;
    }

    private static double contrast(View view, int ground) {
        double least = 21;
        if (view instanceof TextView && ((TextView) view).getText().length() > 0) least = contrast(((TextView) view).getCurrentTextColor(), ground);
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) least = Math.min(least, contrast(((ViewGroup) view).getChildAt(index), ground));
        return least;
    }

    private static double contrast(int one, int other) {
        double a = light(one), b = light(other);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }

    private static double light(int color) {
        double[] weights = {0.2126, 0.7152, 0.0722};
        double sum = 0;
        for (int index = 0; index < 3; index++) {
            double part = (color >> 16 - 8 * index & 255) / 255.0;
            sum += weights[index] * (part <= 0.04045 ? part / 12.92 : Math.pow((part + 0.055) / 1.055, 2.4));
        }
        return sum;
    }

    private static void theLibraryOpensWhatItShows(File place) throws Exception {
        start(place);
        UseCheck.call("showModelLibrary");
        UseCheck.settle();
        EditText search = null;
        for (EditText field : fields(open().content())) search = field;
        search.setText("zzz");
        UseCheck.settle();
        UseCheck.same(false, button(open().content(), "Open").isEnabled(), "nothing was found, so nothing opens");
        UseCheck.same(false, shown().contains("Box · 20 mm"), "and nothing else is shown instead");
        search.setText("travel");
        for (int wait = 0; wait < 100; wait++) UseCheck.settle();
        UseCheck.same(true, button(open().content(), "Open").isEnabled(), "the first that fits is chosen");
        button(open().content(), "Open").performClick();
        UseCheck.settle();
        if (StartCheck.find("Replace what is there") != null) UseCheck.press("Replace what is there");
        UseCheck.same(true, ((MeshModel) UseCheck.get("model")).displayName.contains("travel"), "and opens");
        close();
    }

    private static Button button(View view, String words) {
        if (view instanceof Button && ((Button) view).getText().toString().equals(words)) return (Button) view;
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) {
            Button found = button(((ViewGroup) view).getChildAt(index), words);
            if (found != null) return found;
        }
        return null;
    }

    private static void thePlanHoldsTheSettingsOnce(File place) throws Exception {
        start(place);
        slice();
        int settings = Slicer.unusedSettings(config(), (Slicer.Result) UseCheck.get("slice")).size();
        UseCheck.same(true, settings > 3, "this recipe has settings that are not followed");
        UseCheck.call("showInspection");
        UseCheck.same(false, shown().contains("Arc moves"), "a layer is about a layer");
        close();
        UseCheck.call("showPrintPlan");
        said("one line", settings + " recipe settings are not followed");
        UseCheck.same(false, shown().contains("Arc moves"), "the list is folded");
        UseCheck.press(settings + " recipe settings are not followed");
        said("and opens", "Arc moves");
        close();
    }

    private static void helpIsFoundInEverydayWords(File place) throws Exception {
        start(place);
        LearningCatalog help = LearningCatalog.load(app.getAssets());
        UseCheck.call("showTroubleshooting", help);
        EditText search = fields(open().content()).get(0);
        // The box gives examples; they are the first thing somebody tries.
        for (String example : search.getHint().toString().replace("Like ", "").split(", ")) {
            search.setText(example);
            UseCheck.same(true, shown().matches("(?s).*\\d+ answers?.*"), "“" + example + "” finds something: " + shown().substring(0, 80));
        }
        search.setText("purple penguins");
        said("nothing fits", "Try one of these");
        UseCheck.same(false, shown().contains("smokes"), "no alarm for a typing mistake");
        UseCheck.press("The print does not stick to the plate");
        said("a topic that is tapped opens", "greasy");
        close();
        String[][] asked = {{"strings", "symptom-stringing"}, {"does not stick", "symptom-not-sticking"}, {"it won't stick", "symptom-not-sticking"}, {"nozzle clogged", "symptom-under-extrusion"},
                {"clicking", "symptom-under-extrusion"}, {"filament runs out", "symptom-runout"}, {"corners are lifting", "symptom-warping"}, {"noisy", "symptom-noisy-motion"},
                {"wet filament", "symptom-moisture"}, {"too big for the plate", "symptom-out-of-bounds"}, {"smoke", "universal-hard-stop"}, {"hot nozzle", "symptom-first-layer-bunched"}, {"stri", "symptom-stringing"},
                {"can't remove print", "symptom-stuck-to-plate"}, {"stuck to plate", "symptom-stuck-to-plate"}, {"remove supports", "concept-supports"}, {"holes in model", "faq-import-printable"},
                {"print too slow", "faq-estimates"}, {"bed temperature", "start-recipe"},
                {"supports hard to remove", "symptom-supports-stuck"}, {"supports won't come off", "symptom-supports-stuck"}, {"printer not found", "connection-not-confirmed"}, {"elephant foot", "first-layer"},
                {"wont stick", "symptom-not-sticking"}, {"brittle", "symptom-moisture"}, {"filament snaps", "symptom-moisture"}, {"nothing comes out", "symptom-under-extrusion"}, {"z offset", "first-layer"},
                {"pillowing", "concept-infill"}, {"over extrusion", "symptom-over-extrusion"}, {"holes too small", "symptom-over-extrusion"}};
        for (String[] each : asked) {
            StringBuilder found = new StringBuilder();
            for (LearningCatalog.Article article : help.searchTroubleshooting(each[0])) found.append(article.id).append(' ');
            UseCheck.same(true, (found + "").contains(each[1] + " "), "“" + each[0] + "” finds " + each[1] + " among: " + found);
        }
        for (String each : new String[]{"cracks between layers", "layers split", "layers separate", "layers come apart", "delamination", "layers cracked"})
            UseCheck.same("symptom-layers-split", help.searchTroubleshooting(each).get(0).id, each);
        for (String each : new String[]{"ringing", "ghosting", "waves on the surface", "ripples"}) UseCheck.same("symptom-ringing", help.searchTroubleshooting(each).get(0).id, each);
        for (String each : new String[]{"supports won't come off", "supports stuck", "supports do not come off"}) UseCheck.same("symptom-supports-stuck", help.searchTroubleshooting(each).get(0).id, each);
        // An alarm comes first only where it is what was asked about.
        UseCheck.same("start-import", help.searchTroubleshooting("too small").get(0).id, "no page about tangled filament");
        UseCheck.same("symptom-over-extrusion", help.searchTroubleshooting("over extrusion").get(0).id, "not the opposite");
        UseCheck.same("symptom-under-extrusion", help.searchTroubleshooting("under extrusion").get(0).id, "nor here");
        UseCheck.same("universal-hard-stop", help.searchTroubleshooting("it is on fire").get(0).id, "but that one is");
        for (LearningCatalog.Article article : help.articles) if ((article.summary + article.keywords).matches("(?is).*(smoke|burnt|cause a fire).*"))
            UseCheck.same(true, article.steps.toString().contains("leave the room, close the door and call the fire service"), article.id + " says what to do when it burns");
    }

    // ---- what is on screen

    static void close() {
        for (Dialog dialog : new ArrayList<>(Dialog.OPENED)) dialog.dismiss();
        Dialog.OPENED.clear();
    }

    static String status() throws Exception { return String.valueOf(((TextView) UseCheck.get("status")).getText()); }

    /** The window on top, or null. */
    static Dialog open() {
        for (int index = Dialog.OPENED.size() - 1; index >= 0; index--) if (Dialog.OPENED.get(index).isShowing()) return Dialog.OPENED.get(index);
        return null;
    }

    static String shown() {
        StringBuilder all = new StringBuilder();
        Dialog top = open();
        if (top != null && top.content() != null) collect(top.content(), all);
        return all.toString();
    }

    private static void collect(View view, StringBuilder all) {
        if (view.getVisibility() != View.VISIBLE) return;
        if (view instanceof TextView) all.append(((TextView) view).getText()).append('\n');
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) collect(((ViewGroup) view).getChildAt(index), all);
    }

    static void said(String what, String... wanted) {
        for (String words : wanted) if (!shown().contains(words)) throw new AssertionError(what + ": no “" + words + "” in " + shown());
    }

    private static List<EditText> fields(View view) {
        ArrayList<EditText> found = new ArrayList<>();
        if (view instanceof EditText) found.add((EditText) view);
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) found.addAll(fields(((ViewGroup) view).getChildAt(index)));
        return found;
    }

    /** The box under a name. */
    static EditText box(String name) {
        for (EditText field : fields(open().content())) {
            ViewGroup both = (ViewGroup) field.getParent();
            if (both instanceof LinearLayout && both.getChildAt(0) instanceof TextView && ((TextView) both.getChildAt(0)).getText().toString().equals(name)) return field;
        }
        throw new AssertionError("no box is called " + name);
    }
}
