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

    private static Slicer.Config config() throws Exception { return (Slicer.Config) UseCheck.get("config"); }

    private static String recipe() throws Exception {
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
        UseCheck.press("PETG HF");
        UseCheck.same("PETG 0.12 mm 40 % 5 walls supports null 240/70", recipe(), "PETG with the recipe of this person");
        UseCheck.same("Ready to slice  ·  A1 mini, PETG HF", status(), "the line above names the material");
        // Temperatures go with the plastic, so the person hears that theirs go.
        config().nozzleTemperature = 251f;
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press("TPU 95A HF");
        said("the nozzle temperature", "nozzle temperature", "stay");
        UseCheck.press("Keep mine");
        UseCheck.same("PETG 0.12 mm 40 % 5 walls supports null 251/70", recipe(), "a no leaves it all");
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
        UseCheck.press("PETG HF");
        UseCheck.same("0.12", box("Layer height (mm)").getText().toString(), "what was typed is still there");
        UseCheck.same("240", box("Nozzle (°C)").getText().toString(), "the temperature of the other material");
        UseCheck.same(true, sliced() && recipe().startsWith("PLA 0.2 mm"), "nothing counts yet: " + recipe());
        open().back();
        said("leaving it is asked about", "not kept");
        UseCheck.press("Keep editing");
        UseCheck.press("Apply");
        UseCheck.same("PETG 0.12 mm 15 % 2 walls null 240/70", recipe(), "applied as a whole");
        UseCheck.same("PETG HF", UseCheck.call("profileMaterialLabel"), "the material too");
        close();
        UseCheck.call("showRecipe", (Object) null);
        box("Walls").setText("many");
        UseCheck.press("PETG HF");
        UseCheck.same(null, StartCheck.find("PVA"), "a box that is wrong is put right first");
        close();
    }

    private static void aPlateIsAskedAboutOnce(File place) throws Exception {
        start(place);
        UseCheck.call("showRecipe", (Object) null);
        said("the one plate the recipe knows", "a temperature for this plate only");
        plate("High Temp Plate");
        UseCheck.same("", box("Plate (°C)").getText().toString(), "no number that belongs to another plate");
        said("a plate without a temperature", "no bed temperature for the Textured PEI Plate");
        UseCheck.press("Apply");
        UseCheck.same(true, open() != null, "a plate that was chosen needs its temperature");
        box("Plate (°C)").setText("63");
        UseCheck.press("Apply");
        UseCheck.same("PLA 0.2 mm 15 % 2 walls Textured PEI Plate 220/63", recipe(), "one answer");
        UseCheck.same(63f, config().firstLayerBedTemperature, "does for the first layer too");
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press("PETG HF");
        said("another material wants another one", "How warm is the plate?");
        UseCheck.press("Later");
        UseCheck.same(true, BuildPlate.borrowed(config().nativeSettings), "the check before slicing knows that it is missing");
        UseCheck.call("showRecipe", (Object) null);
        box("Infill (%)").setText("20");
        UseCheck.press("Apply");
        UseCheck.same(true, BuildPlate.borrowed(config().nativeSettings) && config().infill == 0.2f, "another change is no answer");
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press("PLA Basic");
        UseCheck.same("PLA 0.2 mm 20 % 2 walls Textured PEI Plate 220/63", recipe(), "what was typed for PLA is known again");
        UseCheck.same(null, open(), "and nobody is asked");
        // The plate the recipe came with still has its own.
        UseCheck.call("showRecipe", (Object) null);
        UseCheck.press("Textured PEI Plate");
        UseCheck.press("High Temp Plate");
        UseCheck.same("60", box("Plate (°C)").getText().toString(), "the first plate keeps its own");
        close();
    }

    private static void plate(String from) throws Exception {
        UseCheck.press(from);
        UseCheck.press("Textured PEI Plate");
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
    private static void arrive() throws Exception {
        UseCheck.settle();
        for (int wait = 0; wait < 400 && (Boolean) UseCheck.get("projectTransferring"); wait++) UseCheck.settle();
        UseCheck.settle();
    }

    private static float width() throws Exception {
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

    private static MainActivity again() throws Exception {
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
        UseCheck.same(false, shown().contains("calibration cube"), "and nothing else is shown instead");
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
        search.setText("purple elephants");
        said("nothing fits", "Try one of these");
        UseCheck.same(false, shown().contains("smokes"), "no alarm for a typing mistake");
        UseCheck.press("The print does not stick to the plate");
        said("a topic that is tapped opens", "greasy");
        close();
        String[][] asked = {{"strings", "symptom-stringing"}, {"does not stick", "symptom-not-sticking"}, {"it won't stick", "symptom-not-sticking"}, {"nozzle clogged", "symptom-under-extrusion"},
                {"clicking", "symptom-under-extrusion"}, {"filament runs out", "symptom-runout"}, {"corners are lifting", "symptom-warping"}, {"noisy", "symptom-noisy-motion"},
                {"wet filament", "symptom-moisture"}, {"too big for the plate", "symptom-out-of-bounds"}, {"smoke", "universal-hard-stop"}, {"hot nozzle", "symptom-first-layer-bunched"}, {"stri", "symptom-stringing"}};
        for (String[] each : asked) {
            StringBuilder found = new StringBuilder();
            for (LearningCatalog.Article article : help.searchTroubleshooting(each[0])) found.append(article.id).append(' ');
            UseCheck.same(true, (found + "").contains(each[1] + " "), "“" + each[0] + "” finds " + each[1] + " among: " + found);
        }
    }

    // ---- what is on screen

    private static void close() {
        for (Dialog dialog : new ArrayList<>(Dialog.OPENED)) dialog.dismiss();
        Dialog.OPENED.clear();
    }

    private static String status() throws Exception { return String.valueOf(((TextView) UseCheck.get("status")).getText()); }

    /** The window on top, or null. */
    private static Dialog open() {
        for (int index = Dialog.OPENED.size() - 1; index >= 0; index--) if (Dialog.OPENED.get(index).isShowing()) return Dialog.OPENED.get(index);
        return null;
    }

    private static String shown() {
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

    private static void said(String what, String... wanted) {
        for (String words : wanted) if (!shown().contains(words)) throw new AssertionError(what + ": no “" + words + "” in " + shown());
    }

    private static List<EditText> fields(View view) {
        ArrayList<EditText> found = new ArrayList<>();
        if (view instanceof EditText) found.add((EditText) view);
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) found.addAll(fields(((ViewGroup) view).getChildAt(index)));
        return found;
    }

    /** The box under a name. */
    private static EditText box(String name) {
        for (EditText field : fields(open().content())) {
            ViewGroup both = (ViewGroup) field.getParent();
            if (both instanceof LinearLayout && both.getChildAt(0) instanceof TextView && ((TextView) both.getChildAt(0)).getText().toString().equals(name)) return field;
        }
        throw new AssertionError("no box is called " + name);
    }
}
