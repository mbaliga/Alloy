package com.mbaliga.alloy;

import android.app.Dialog;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.res.Resources;
import android.net.Uri;
import android.widget.Toast;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** What is finished or answered later belongs to the plate it was begun for, and a slice to the plate it is of. parity/test_screens.py runs it: PlateJobsCheck folder assets res. */
public final class PlateJobsCheck {
    public static void main(String[] args) throws Exception {
        Context.assets = new File(args[1]);
        Resources.res = new File(args[2]);
        Resources.widthDp = 411;
        Resources.heightDp = 891;
        try {
            File all = new File(args[0]);
            theQuestionStaysWithItsPlate(new File(all, "question"));
            theQuestionGoesWithItsPlate(new File(all, "gone"));
            aProfileIsReadForItsPlate(new File(all, "profile"));
            whatIsReadFollowsTheRecipe(new File(all, "meanwhile"));
            aFileIsAskedAboutForThePlateThatIsOpen(new File(all, "arriving"));
            aFormGoesWithItsPlateAndSaysSo(new File(all, "form"));
            theStatusIsTrueAfterEveryChange(new File(all, "status"));
            oneChangeCostsOneSlice(new File(all, "one"));
            oneSliceLeavesTheOthers(new File(all, "single"));
            theOpenPlateComesFirst(new File(all, "first"));
            aBatchWithoutItsFilesIsMadeAgain(new File(all, "files"));
            platesSayWhatTheyAreFor(new File(all, "words"));
            theBuiltInRecipeIsTheOneBelow(new File(all, "builtin"));
            anotherPrinterIsAskedAbout(new File(all, "printer"));
            aPartKeepsItsName(new File(all, "names"));
            whatFitsIsAdded(new File(all, "several"));
            theProfilesAreReadOnce(new File(all, "once"));
            aPictureAlwaysComesToAnEnd(new File(all, "picture"));
        } catch (Throwable error) {
            error.printStackTrace();
            System.exit(1);
        }
        System.out.println("ok");
        System.exit(0);
    }

    static void start(File place) throws Exception {
        UseCheck.start(place);
        UseCheck.put("case.stl", 20);
        KeepCheck.close();
        Toast.last = null;
    }

    static ArrayList<Uri> uris(Uri... files) { return new ArrayList<>(Arrays.asList(files)); }

    static void newPlate(String file, float side) throws Exception {
        UseCheck.call("createPlate");
        UseCheck.settle();
        UseCheck.put(file, side);
        KeepCheck.close();
    }

    static void open(int plate) throws Exception {
        UseCheck.call("switchPlate", plate);
        KeepCheck.arrive();
    }

    private static void material(String name) throws Exception {
        UseCheck.call("showMaterialRecipePicker");
        UseCheck.press(name);
        KeepCheck.close();
    }

    static void infill(String percent) throws Exception {
        UseCheck.call("showRecipe", (Object) null);
        KeepCheck.box("Infill (%)").setText(percent);
        UseCheck.press("Apply");
        KeepCheck.close();
    }

    static String status() throws Exception { return ((android.widget.TextView) UseCheck.get("status")).getText().toString(); }

    private static String recipeOf(int plate) throws Exception {
        PlateRecipes.Recipe recipe = (PlateRecipes.Recipe) UseCheck.call("recipeNow", plate);
        return PlateRecipes.words(recipe, true);
    }

    private static String partName(int part) throws Exception { return ((MeshModel) UseCheck.get("model")).parts[part].name; }

    // ---- questions and files

    private static final String FRIEND = "P1S  ·  PLA Matte  ·  25 % infill  ·  supports", CASE = "A1 mini  ·  PLA Basic  ·  15 % infill  ·  no supports";

    private static void theQuestionStaysWithItsPlate(File place) throws Exception {
        start(place);
        UseCheck.call("createPlate");
        UseCheck.settle();
        UseCheck.call("importUris", uris(PlatesCheck.project3mf(place, "4")), null, null);
        KeepCheck.arrive();
        KeepCheck.said("the friend's file", "Whose recipe?", "the printer and recipe of plate 2");
        // Another app hands over one more model before that is answered.
        UseCheck.call("onNewIntent", new Intent(Intent.ACTION_VIEW, UseCheck.file("gasket.stl", 15)));
        KeepCheck.arrive();
        UseCheck.press("Put it on a new plate");
        KeepCheck.arrive();
        UseCheck.same(2, UseCheck.get("activePlateIndex"), "the third plate is open");
        KeepCheck.said("the question is still there", "Whose recipe?", "plate 2");
        String third = recipeOf(2);
        UseCheck.press("Use the file's");
        UseCheck.same(FRIEND, recipeOf(1), "the answer goes to the plate of the file");
        UseCheck.same(third, recipeOf(2), "and not to the open one");
        UseCheck.same(CASE, recipeOf(0), "nor to the first");
        UseCheck.same("Plate 2  ·  printer and recipe from the file", Toast.last, "which is said");
        open(1);
        UseCheck.same("PLA 0.16 mm 25 % 4 walls supports Textured PEI Plate 221/55", KeepCheck.recipe(), "there it is");
        // A no changes nothing, wherever it is given.
        UseCheck.call("importUris", uris(PlatesCheck.project3mf(place, "6")), null, null);
        KeepCheck.arrive();
        if (StartCheck.find("Replace what is there") != null) UseCheck.press("Replace what is there");
        KeepCheck.arrive();
        open(0);
        KeepCheck.said("over the first plate", "Whose recipe?", "the printer and material of plate 2, with another recipe", "Walls: 6 instead of 4");
        UseCheck.press("Keep mine");
        UseCheck.same(CASE + FRIEND, recipeOf(0) + recipeOf(1), "a no");
    }

    private static boolean asked() { return KeepCheck.shown().contains("Whose recipe?") || KeepCheck.shown().contains("Use this recipe?"); }

    private static void theQuestionGoesWithItsPlate(File place) throws Exception {
        for (String way : new String[]{"another model", "deleted", "a new project", "another recipe"}) {
            start(new File(place, way));
            UseCheck.call("createPlate");
            UseCheck.settle();
            UseCheck.call("importUris", uris(PlatesCheck.project3mf(place, "4")), null, null);
            KeepCheck.arrive();
            UseCheck.same(true, asked(), "asked about the file");
            switch (way) {
                case "another model": UseCheck.call("loadUris", uris(UseCheck.file("other.stl", 12)), null, false); break;
                case "deleted": UseCheck.call("deletePlate"); break;
                case "a new project": UseCheck.call("clearProject"); break;
                default: UseCheck.call("useProfile", UseCheck.get("profile"), ProfileCatalog.loadMaterialProfiles(UseCheck.app().getAssets(), "bambu.a1-mini").get(3));
            }
            KeepCheck.arrive();
            UseCheck.same(false, asked(), way + " leaves no question that could change another plate");
            KeepCheck.close();
        }
    }

    private static final String PETG_HF = "{\"type\":\"filament\",\"name\":\"My PETG\",\"inherits\":\"Bambu PETG HF @BBL A1M\",\"from\":\"User\",\"nozzle_temperature\":[\"245\"]}";

    private static void read(File place, String name, String json) throws Exception {
        File file = new File(place, name);
        java.nio.file.Files.write(file.toPath(), json.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        UseCheck.call("importBambuProfiles", uris(Uri.fromFile(file)));
    }

    private static void arrived() throws Exception {
        for (int wait = 0; wait < 400 && (Boolean) UseCheck.get("profileImporting"); wait++) UseCheck.settle();
        UseCheck.settle();
    }

    private static void aProfileIsReadForItsPlate(File place) throws Exception {
        start(place);
        infill("30");
        newPlate("gasket.stl", 15);
        material("TPU 95A HF");
        infill("80");
        open(0);
        // A file in a cloud can take a while, and the menu works meanwhile.
        read(place, "filament.json", PETG_HF);
        open(1);
        arrived();
        KeepCheck.said("it names its plate", "Recipe imported", "For plate 1:");
        UseCheck.same("A1 mini  ·  My PETG  ·  30 % infill  ·  no supports", recipeOf(0), "the plate it was opened for");
        UseCheck.same("A1 mini  ·  TPU 95A HF  ·  80 % infill  ·  no supports", recipeOf(1), "the open one is as it was");
        UseCheck.same(true, KeepCheck.recipe().startsWith("TPU"), "on screen too: " + KeepCheck.recipe());
        KeepCheck.close();
        // One that has to be asked about.
        open(0);
        read(place, "process.json", KeepCheck.STRONG);
        open(1);
        arrived();
        KeepCheck.said("only what was set on plate 1", "Use this recipe?", "For plate 1:", "It replaces what you set yourself: infill.");
        UseCheck.press("Use it");
        UseCheck.same("A1 mini  ·  My PETG  ·  15 % infill  ·  no supports", recipeOf(0), "a yes");
        UseCheck.same("A1 mini  ·  TPU 95A HF  ·  80 % infill  ·  no supports", recipeOf(1), "for plate 1 alone");
        // Its plate goes while it is read.
        open(0);
        read(place, "process.json", KeepCheck.STRONG);
        UseCheck.call("deletePlate");
        UseCheck.same(false, UseCheck.get("profileImporting"), "nobody waits for it any more");
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.same("A1 mini  ·  TPU 95A HF  ·  80 % infill  ·  no supports", recipeOf(1), "and the plate that is left keeps its own");
    }

    private static void whatIsReadFollowsTheRecipe(File place) throws Exception {
        start(place);
        slice();
        read(place, "filament.json", PETG_HF);
        UseCheck.call("cancelProfileImport");
        UseCheck.same("Sliced  ·  50 layers", status(), "given up, and the slice is as it was");
        UseCheck.call("showRecipe", (Object) null);
        KeepCheck.box("Infill (%)").setText("45");
        read(place, "filament.json", PETG_HF);
        // The files are there and the recipe is being worked out from what the plate had.
        for (int wait = 0; wait < 400 && !android.os.Handler.next(); wait++) Thread.sleep(1);
        StartCheck.find("Apply").performClick();
        arrived();
        KeepCheck.said("the change came in between", "Recipe imported");
        UseCheck.same("A1 mini  ·  My PETG  ·  45 % infill  ·  no supports", recipeOf(0), "and stays");
        KeepCheck.close();
    }

    private static void aFileIsAskedAboutForThePlateThatIsOpen(File place) throws Exception {
        start(place);
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.settle();
        UseCheck.call("openIncoming", uris(UseCheck.file("first.stl", 11)));
        KeepCheck.arrive();
        UseCheck.call("openIncoming", uris(UseCheck.file("second.stl", 12)));
        KeepCheck.arrive();
        List<Dialog> both = new ArrayList<>();
        for (Dialog dialog : Dialog.OPENED) if (dialog.isShowing()) both.add(dialog);
        UseCheck.same(2, both.size(), "two files, two questions");
        press(both.get(1), "Put it on a new plate");
        KeepCheck.arrive();
        press(both.get(0), "Replace what is there");
        KeepCheck.arrive();
        UseCheck.same("second.stl", ((MeshModel) UseCheck.get("model")).displayName, "the first question was about plate 1, so nothing of plate 2 is replaced");
        KeepCheck.close();
    }

    private static void press(Dialog dialog, String text) throws Exception {
        StartCheck.find(dialog.content(), text).performClick();
        UseCheck.settle();
    }

    private static void aFormGoesWithItsPlateAndSaysSo(File place) throws Exception {
        start(place);
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.settle();
        UseCheck.call("showRecipe", (Object) null);
        KeepCheck.box("Infill (%)").setText("42");
        UseCheck.call("onNewIntent", new Intent(Intent.ACTION_VIEW, UseCheck.file("gasket.stl", 15)));
        KeepCheck.arrive();
        UseCheck.press("Put it on a new plate");
        KeepCheck.arrive();
        KeepCheck.said("why it closed", "Another plate is open now", "without what you entered");
        UseCheck.same(false, KeepCheck.shown().contains("has changed"), KeepCheck.shown());
        KeepCheck.close();
        // A form about the model goes as soon as its plate does, also where the next one is empty.
        UseCheck.call("showPartTransform", 0);
        UseCheck.call("createPlate");
        UseCheck.settle();
        UseCheck.same(null, StartCheck.find("Apply"), "nothing is left to apply to an empty plate");
    }

    // ---- slices

    static void until(java.util.concurrent.Callable<Boolean> done, String what) throws Exception {
        for (int wait = 0; wait < 2_000 && !done.call(); wait++) UseCheck.settle();
        UseCheck.same(true, done.call(), what);
    }

    private static void run(Service service, String action, String key, String job) throws Exception {
        service.onCreate();
        service.onStartCommand(new Intent().setAction(action).putExtra(key, job), 0, service.newest = 1);
        for (int wait = 0; wait < 5_000 && !service.stopped; wait++) { while (android.os.Handler.next()) { } Thread.sleep(2); }
        UseCheck.same(true, service.stopped, "the service is done");
        service.onDestroy();
    }

    /** One plate, through the service that slices it on a phone. */
    static void slice() throws Exception {
        UseCheck.call("startSlice");
        UseCheck.settle();
        for (String button : new String[]{"Slice", "Slice anyway"}) if (UseCheck.button(button) != null) UseCheck.press(button);
        SliceJobStore jobs = (SliceJobStore) UseCheck.get("sliceJobStore");
        until(() -> jobs.load() != null && jobs.load().state == SliceJobStore.State.QUEUED, "the slice is asked for");
        String job = jobs.load().jobId;
        run(new SliceJobService(), SliceJobService.ACTION_START, SliceJobService.EXTRA_JOB_ID, job);
        UseCheck.call("handleSliceEvent", new Intent().putExtra(SliceJobService.EXTRA_JOB_ID, job).putExtra(SliceJobService.EXTRA_STATE, "COMPLETED"));
        UseCheck.settle();
        KeepCheck.close();
    }

    /** All plates, through the service, and the plates that it had to slice. */
    static String sliceAll() throws Exception {
        UseCheck.call("beginBatchSliceAfterPermission");
        BatchSliceJobStore jobs = (BatchSliceJobStore) UseCheck.get("batchSliceJobStore");
        String before = jobs.load() == null ? "" : jobs.load().jobId;
        for (int wait = 0; wait < 1_000 && UseCheck.button("Slice") == null && UseCheck.button("Slice anyway") == null && (jobs.load() == null || jobs.load().jobId.equals(before)); wait++) { UseCheck.settle(); Thread.sleep(2); }
        for (String button : new String[]{"Slice", "Slice anyway"}) if (UseCheck.button(button) != null) UseCheck.press(button);
        until(() -> jobs.load() != null && !jobs.load().jobId.equals(before) && UseCheck.get("activeBatchSnapshot") == null, "the slices are asked for");
        String job = jobs.load().jobId;
        File folder = BatchSliceRequestStore.jobDirectory(UseCheck.app().getFilesDir(), job);
        java.util.TreeSet<Integer> had = new java.util.TreeSet<>(BatchSliceResultStore.files(folder).keySet());
        run(new BatchSliceJobService(), BatchSliceJobService.ACTION_START, BatchSliceJobService.EXTRA_JOB_ID, job);
        UseCheck.same(BatchSliceJobStore.State.COMPLETED, jobs.load().state, "all plates: " + jobs.load().detail);
        UseCheck.call("handleBatchSliceEvent", new Intent().putExtra(BatchSliceJobService.EXTRA_JOB_ID, job).putExtra(BatchSliceJobService.EXTRA_STATE, "COMPLETED"));
        until(() -> !(Boolean) UseCheck.get("batchRestoring"), "they are read");
        UseCheck.settle();
        java.util.TreeSet<Integer> made = new java.util.TreeSet<>(BatchSliceResultStore.files(folder).keySet());
        made.removeAll(had);
        StringBuilder numbers = new StringBuilder();
        for (int plate : made) numbers.append(plate + 1);
        return numbers.toString();
    }

    private static void theStatusIsTrueAfterEveryChange(File place) throws Exception {
        start(place);
        slice();
        UseCheck.same("Sliced  ·  50 layers", status(), "a slice");
        infill("55");
        UseCheck.same("Ready to slice", status(), "another infill");
        infill("15");
        UseCheck.settle();
        UseCheck.same("Sliced  ·  50 layers", status(), "the recipe of the slice again, and it is there");
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.settle();
        UseCheck.same(null, UseCheck.get("slice"), "another model");
        UseCheck.same("Ready to slice", status(), "and it says so");
        sliceAll();
        KeepCheck.close();
        File zip = new File(place, "all.zip");
        UseCheck.call("writeBatchArchive", Uri.fromFile(zip));
        until(() -> !(Boolean) UseCheck.get("batchTransferring"), "saved");
        UseCheck.same("All plates saved", status(), "after an export");
        infill("60");
        UseCheck.same("Ready to slice", status(), "is no longer what matters");
    }

    static void again() throws Exception {
        KeepCheck.again();
        UseCheck.settle();
        until(() -> !(Boolean) UseCheck.get("batchRestoring"), "what was sliced is read");
        UseCheck.settle();
        KeepCheck.close();
    }

    /** An app that opens again shows the slice of the open plate as soon as that is read, and until then it is not ready to be sliced. */
    private static void theOpenPlateComesFirst(File place) throws Exception {
        start(place);
        for (int plate = 1; plate < 5; plate++) newPlate("more" + plate + ".stl", 15 + plate);
        sliceAll();
        KeepCheck.close();
        open(3);
        UseCheck.same("Sliced  ·  50 layers", status(), "a slice");
        KeepCheck.again();
        for (int wait = 0; wait < 4_000 && UseCheck.get("model") == null; wait++) { android.os.Handler.next(); Thread.sleep(1); }
        for (int wait = 0; wait < 4_000 && !(Boolean) UseCheck.get("batchRestoring"); wait++) { android.os.Handler.next(); Thread.sleep(1); }
        UseCheck.same("Reading the slice…", status(), "its slice is on the way");
        UseCheck.same("Reading…", UseCheck.call("nextStep"), "and the button says so");
        Toast.last = null;
        UseCheck.call("startSlice");
        UseCheck.same("The slice of this plate is still being read", Toast.last, "nothing is sliced twice");
        UseCheck.same(false, UseCheck.get("modeling"), "not even looked at");
        UseCheck.call("showPlates");
        KeepCheck.said("the plates", "What is sliced is still being read");
        KeepCheck.close();
        boolean first = false;
        for (int wait = 0; wait < 20_000 && (Boolean) UseCheck.get("batchRestoring"); wait++) {
            if (UseCheck.get("lastBatch") != null) first |= ((BatchSliceJobController.BatchResult) UseCheck.get("lastBatch")).plates.get(0).plate.index == 3
                    && ((BatchSliceJobController.BatchResult) UseCheck.get("lastBatch")).plates.size() == 1;
            android.os.Handler.next();
            Thread.sleep(1);
        }
        UseCheck.same(true, first, "the open plate before the others");
        UseCheck.settle();
        UseCheck.same(5, ((BatchSliceJobController.BatchResult) UseCheck.get("lastBatch")).plates.size(), "then all of them");
        UseCheck.same(true, UseCheck.get("slice") != null, "and it is on screen");
        KeepCheck.close();
        UseCheck.same(true, plates().contains("Export all plates"), "nothing has to be sliced again");
        // With another recipe there is nothing to wait for, also while the others are still read.
        KeepCheck.again();
        for (int wait = 0; wait < 4_000 && !(Boolean) UseCheck.get("batchRestoring"); wait++) { android.os.Handler.next(); Thread.sleep(1); }
        Slicer.Config recipe = (Slicer.Config) UseCheck.get("config");
        recipe.infill = 0.35f;
        UseCheck.call("discardResults", (Object) new OpenForms.About[]{OpenForms.About.RECIPE});
        UseCheck.call("refreshActions");
        UseCheck.same("Ready to slice", status(), "another infill");
        UseCheck.same("Slice", UseCheck.call("nextStep"), "and the button");
        until(() -> !(Boolean) UseCheck.get("batchRestoring"), "the others are read");
        UseCheck.settle();
        UseCheck.same(null, UseCheck.get("slice"), "the slice of the recipe before is not shown");
    }

    static String plates() throws Exception {
        UseCheck.call("showPlates");
        String shown = KeepCheck.shown();
        KeepCheck.close();
        return shown;
    }

    static boolean sliced(int plate) throws Exception {
        open(plate);
        return UseCheck.get("slice") != null;
    }

    private static void oneChangeCostsOneSlice(File place) throws Exception {
        start(place);
        newPlate("gasket.stl", 15);
        newPlate("lid.stl", 12);
        UseCheck.same("123", sliceAll(), "three plates");
        KeepCheck.said("the summary", "All plates are sliced", "case.stl", "gasket.stl", "lid.stl");
        KeepCheck.close();
        UseCheck.same(true, plates().contains("Export all plates"), "they can be saved");
        open(0);
        infill("55");
        UseCheck.same("false true true", sliced(0) + " " + sliced(1) + " " + sliced(2), "the others keep theirs");
        String now = plates();
        UseCheck.same(true, now.contains("Only plate 1 has to be sliced") && !now.contains("Export all plates"), now);
        // From the menu of a plate that is sliced, it says what is missing and does it.
        UseCheck.call("exportBatchArchive");
        KeepCheck.said("a batch with a hole", "Not all plates are sliced", "Plate 1 is not sliced the way it is now");
        UseCheck.same(true, UseCheck.button("Slice what is missing") != null, "and does it");
        KeepCheck.close();
        // A phone that was closed.
        again();
        UseCheck.same("false true true", sliced(0) + " " + sliced(1) + " " + sliced(2), "after a restart");
        UseCheck.same("1", sliceAll(), "one changed, one is sliced");
        KeepCheck.close();
        UseCheck.same("true true true", sliced(0) + " " + sliced(1) + " " + sliced(2), "all of them again");
        UseCheck.same(0.55f, infillOf(0), "with the new recipe");
        UseCheck.same("", sliceAll(), "nothing changed, nothing is sliced");
        KeepCheck.said("and it says what there is", "All plates are sliced");
        KeepCheck.close();
        // Leafing through the plates, each left before its slice is read, loses none of them.
        for (int plate : new int[]{1, 2, 0, 1}) { UseCheck.call("switchPlate", plate); until(() -> !(Boolean) UseCheck.get("importing"), "the model"); UseCheck.call("hideResult"); }
        UseCheck.settle();
        UseCheck.same("true true true", sliced(0) + " " + sliced(1) + " " + sliced(2), "after leafing through them");
        // Undo brings the slice back too.
        open(1);
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.settle();
        UseCheck.same(null, UseCheck.get("slice"), "a turned part");
        UseCheck.call("undoModel");
        UseCheck.settle();
        UseCheck.same(true, UseCheck.get("slice") != null, "and as it was");
        // A plate that goes takes only its own slice along.
        UseCheck.call("deletePlate");
        KeepCheck.arrive();
        UseCheck.same(true, plates().contains("Export all plates"), "two plates, both sliced: " + plates());
        // Another project has nothing of these.
        UseCheck.call("clearProject");
        UseCheck.same(null, UseCheck.get("lastBatch"), "a new project");
    }

    private static float infillOf(int plate) throws Exception {
        for (BatchSliceJobController.PlateResult result : ((BatchSliceJobController.BatchResult) UseCheck.get("lastBatch")).plates) if (result.plate.index == plate) return result.recipe.infill;
        return -1f;
    }

    private static void oneSliceLeavesTheOthers(File place) throws Exception {
        start(place);
        newPlate("gasket.stl", 15);
        sliceAll();
        KeepCheck.close();
        open(0);
        infill("40");
        slice();
        UseCheck.same("Sliced  ·  50 layers", status(), "plate 1 by itself");
        UseCheck.same(true, sliced(1), "plate 2 has its slice still");
        again();
        UseCheck.same("true true", sliced(0) + " " + sliced(1), "and after a restart");
    }

    private static void aBatchWithoutItsFilesIsMadeAgain(File place) throws Exception {
        start(place);
        newPlate("gasket.stl", 15);
        sliceAll();
        KeepCheck.close();
        for (BatchSliceJobController.PlateResult result : ((BatchSliceJobController.BatchResult) UseCheck.get("lastBatch")).plates)
            if (result.plate.index == 1) UseCheck.same(true, result.artifact.sourceFile.delete(), "one file is gone");
        open(0);
        open(1);
        UseCheck.same(null, UseCheck.get("slice"), "it cannot be shown");
        KeepCheck.close();
        UseCheck.same("2", sliceAll(), "so it is sliced again, and only it");
        KeepCheck.close();
    }

    // ---- words

    private static void platesSayWhatTheyAreFor(File place) throws Exception {
        start(place);
        UseCheck.call("showRecipe", (Object) null);
        UseCheck.same(false, KeepCheck.shown().contains("plate 1"), "one plate needs no number");
        KeepCheck.close();
        newPlate("gasket.stl", 15);
        UseCheck.same(false, plates().contains("A1 mini"), "one printer needs no name: " + plates());
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("P1S");
        UseCheck.press("Leave it");
        infill("30");
        UseCheck.call("showRecipe", (Object) null);
        KeepCheck.said("whose recipe it is", "Recipe  ·  plate 2");
        KeepCheck.close();
        UseCheck.call("showProfileReview");
        KeepCheck.said("whose printer it is", "Printer profile  ·  plate 2");
        KeepCheck.close();
        String list = plates();
        UseCheck.same(true, list.contains("A1 mini  ·  PLA Basic") && list.contains("P1S  ·  PLA Basic"), list);
        UseCheck.call("beginBatchSliceAfterPermission");
        for (int wait = 0; wait < 400 && KeepCheck.open() == null; wait++) { UseCheck.settle(); Thread.sleep(5); }
        KeepCheck.said("what differs is seen before it is sliced", "Plate 1: PLA Basic  ·  15 % infill  ·  no supports", "Plate 2: PLA Basic  ·  30 % infill  ·  no supports");
        UseCheck.press("Cancel");
        sliceAll();
        KeepCheck.said("the summary", "A1 mini  ·  PLA Basic  ·  15 % infill", "P1S  ·  PLA Basic  ·  30 % infill");
        KeepCheck.close();
        File zip = new File(place, "all.zip");
        UseCheck.call("writeBatchArchive", Uri.fromFile(zip));
        until(() -> !(Boolean) UseCheck.get("batchTransferring"), "saved");
        try (java.util.zip.ZipFile saved = new java.util.zip.ZipFile(zip)) {
            org.json.JSONArray plates = new org.json.JSONObject(new String(saved.getInputStream(saved.getEntry("alloy-batch.json")).readAllBytes(), "UTF-8")).getJSONArray("plates");
            UseCheck.same(true, plates.getJSONObject(0).getString("printer").contains("A1 Mini") && plates.getJSONObject(1).getString("printer").contains("P1S"), "the list in the ZIP: " + plates);
            UseCheck.same("PLA", plates.getJSONObject(1).getString("material"), "with the material");
        }
    }

    private static void theBuiltInRecipeIsTheOneBelow(File place) throws Exception {
        start(place);
        material("PETG HF");
        KeepCheck.importFile(place, "filament.json", PETG_HF);
        KeepCheck.close();
        // A print preset after it changes nothing about the plastic.
        KeepCheck.importFile(place, "process.json", KeepCheck.STRONG);
        KeepCheck.close();
        KeepCheck.again();
        UseCheck.settle();
        UseCheck.call("showProfileReview");
        UseCheck.press("Back to the built-in profile");
        KeepCheck.said("the one it builds on", "Change to PETG HF?");
        UseCheck.press("Change");
        UseCheck.same("PETG HF", UseCheck.call("profileMaterialLabel"), "and there it is");
        KeepCheck.close();
    }

    private static final String MINI = "{\"type\":\"machine\",\"name\":\"Mine\",\"inherits\":\"Bambu Lab A1 mini 0.4 nozzle\"}";

    private static void anotherPrinterIsAskedAbout(File place) throws Exception {
        start(place);
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("P1S");
        KeepCheck.close();
        KeepCheck.importFile(place, "machine.json", MINI);
        KeepCheck.said("the plate would get smaller", "Use this recipe?", "It changes the printer from the P1S to the", "180 × 180 × 180 mm");
        UseCheck.press("Keep mine");
        UseCheck.same(256f, KeepCheck.config().bedX, "a no leaves the plate");
        KeepCheck.importFile(place, "machine.json", MINI);
        UseCheck.press("Use it");
        UseCheck.same(180f, KeepCheck.config().bedX, "a yes changes it");
        KeepCheck.close();
    }

    private static void aPartKeepsItsName(File place) throws Exception {
        start(place);
        File file = new File(PlatesCheck.project3mf(place, "4").getPath());
        file = named(file, new File(place, "bracket.3mf"), "Bracket");
        UseCheck.call("loadUris", uris(Uri.fromFile(file)), null, false);
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.same("Bracket", partName(0), "as the file calls it");
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.settle();
        UseCheck.same("Bracket", partName(0), "mirrored");
        KeepCheck.again();
        UseCheck.settle();
        UseCheck.same("Bracket", partName(0), "after a restart");
        UseCheck.call("showModelArray");
        KeepCheck.box("How many, 2 to 32").setText("2");
        UseCheck.press("Make copies");
        UseCheck.settle();
        UseCheck.same("Bracket copy 2", partName(1), "its copies");
        // A shape is called after its size, and nothing makes a file of it.
        UseCheck.call("createPlate");
        UseCheck.settle();
        UseCheck.call("showPrimitiveDimensions", ModelWorkbench.Primitive.BOX);
        UseCheck.press("Create");
        KeepCheck.arrive();
        UseCheck.same("Box  ·  40 × 40 × 25 mm", partName(0).replace(".0", ""), "a new shape");
        UseCheck.call("showModelArray");
        KeepCheck.box("How many, 2 to 32").setText("2");
        UseCheck.press("Make copies");
        UseCheck.settle();
        UseCheck.call("removePart", 1);
        UseCheck.settle();
        UseCheck.same(true, partName(0).startsWith("Box") && partName(0).endsWith(" mm copy 1"), partName(0));
    }

    /** The same file with a name for its object. */
    private static File named(File from, File to, String name) throws Exception {
        try (java.util.zip.ZipFile zip = new java.util.zip.ZipFile(from); java.util.zip.ZipOutputStream out = new java.util.zip.ZipOutputStream(new java.io.FileOutputStream(to))) {
            for (java.util.zip.ZipEntry entry : Collections.list(zip.entries())) {
                out.putNextEntry(new java.util.zip.ZipEntry(entry.getName()));
                out.write(new String(zip.getInputStream(entry).readAllBytes(), "UTF-8").replace("<object id=\"1\"", "<object id=\"1\" name=\"" + name + "\"").getBytes("UTF-8"));
                out.closeEntry();
            }
        }
        return to;
    }

    private static void whatFitsIsAdded(File place) throws Exception {
        start(place);
        ArrayList<Uri> files = new ArrayList<>();
        for (int part = 1; part <= 11; part++) files.add(UseCheck.file("t" + part + ".stl", 50));
        UseCheck.call("addUris", files, null);
        KeepCheck.arrive();
        KeepCheck.said("what has no room is named", "There is no room for all of them", "were not added");
        int there = UseCheck.parts();
        UseCheck.same(true, there >= 8, "most of them are on the plate: " + there);
        MeshModel full = (MeshModel) UseCheck.get("model");
        UseCheck.same(true, full.maxX - full.minX <= 180f && full.maxY - full.minY <= 180f, "where they fit");
        for (int one = 0; one < there; one++) for (int other = one + 1; other < there; other++)
            UseCheck.same(false, full.partBounds(one).intersects(full.partBounds(other), 4.9f), one + " and " + other + " are apart");
        UseCheck.same("t1.stl", partName(1), "under their names");
        List<String> steps = KeepCheck.steps();
        UseCheck.same("Added  ·  " + (there - 1) + " models", steps.get(steps.size() - 1), "as one step");
        UseCheck.press("Put them on a new plate");
        KeepCheck.arrive();
        UseCheck.same(12 - there, UseCheck.parts(), "the rest has a plate of its own");
        KeepCheck.close();
        // A full plate.
        open(0);
        UseCheck.call("addUris", uris(UseCheck.file("x.stl", 50), UseCheck.file("y.stl", 50)), null);
        KeepCheck.arrive();
        KeepCheck.said("none of two", "There is no room left on this plate", "“x.stl” and “y.stl” were not added.");
        UseCheck.same(there, UseCheck.parts(), "nothing changed");
        KeepCheck.close();
    }

    private static void aPictureAlwaysComesToAnEnd(File place) throws Exception {
        start(place);
        ViewportView view = new ViewportView(UseCheck.app());
        view.measure(android.view.View.MeasureSpec.makeMeasureSpec(400, android.view.View.MeasureSpec.EXACTLY), android.view.View.MeasureSpec.makeMeasureSpec(600, android.view.View.MeasureSpec.EXACTLY));
        view.layout(0, 0, 400, 600);
        for (String way : new String[]{"in time", "without a picture", "never", "too late"}) {
            List<byte[]> answers = new ArrayList<>();
            android.view.PixelCopy.asked = null;
            view.capturePng(512, answers::add);
            android.view.PixelCopy.OnPixelCopyFinishedListener surface = android.view.PixelCopy.asked;
            UseCheck.same(true, surface != null && answers.isEmpty(), "the surface is asked first");
            if (way.equals("in time")) surface.onPixelCopyFinished(android.view.PixelCopy.SUCCESS);
            if (way.equals("without a picture")) surface.onPixelCopyFinished(3);
            UseCheck.settle();
            if (way.equals("too late")) surface.onPixelCopyFinished(android.view.PixelCopy.SUCCESS);
            UseCheck.settle();
            UseCheck.same(1, answers.size(), "one answer, when the surface answers " + way);
        }
    }

    private static void theProfilesAreReadOnce(File place) throws Exception {
        start(place);
        android.content.res.AssetManager assets = UseCheck.app().getAssets();
        for (int plate = 0; plate < 2; plate++) for (ProfileCatalog.Profile profile : ProfileCatalog.loadInitial(assets))
            UseCheck.same(true, ProfileCatalog.loadMaterialProfiles(assets, profile.printerId).get(0) == ProfileCatalog.bundled(assets, profile.id), "one reading of " + profile.name);
    }
}
