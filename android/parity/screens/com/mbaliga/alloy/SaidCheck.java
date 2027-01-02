package com.mbaliga.alloy;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.res.Resources;
import android.net.Uri;
import android.widget.TextView;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;

/** What the app says is so, and what it counts can be found. parity/test_screens.py runs it: SaidCheck folder assets res. */
public final class SaidCheck {
    public static void main(String[] args) throws Exception {
        Context.assets = new File(args[1]);
        Resources.res = new File(args[2]);
        Resources.widthDp = 411;
        Resources.heightDp = 891;
        try {
            File all = new File(args[0]);
            everyWarningCanBeRead(new File(all, "warnings"));
            twoRecipesAreToldApart(new File(all, "recipes"));
            aPictureStaysUntilItIsSaved(new File(all, "picture"));
            theStatusKnowsOfTheSlice(new File(all, "status"));
            platesSlicedOneByOneStaySliced(new File(all, "single"));
            oneSliceCountsForAllPlates(new File(all, "one"));
            aStoppedBatchLosesNothing(new File(all, "stopped"));
            oneFileThatIsGoneTakesNoOtherAlong(new File(all, "gone"));
            theWaitIsCountedToItsEnd(new File(all, "wait"));
            aModelInAnotherUnitIsRecognised(new File(all, "unit"));
            whatAZipAlsoHoldsIsNamed(new File(all, "zip"));
        } catch (Throwable error) {
            error.printStackTrace();
            System.exit(1);
        }
        System.out.println("ok");
        System.exit(0);
    }

    private static TextView details() throws Exception { return (TextView) UseCheck.get("details"); }

    private static String line() throws Exception { return details().getText().toString(); }

    private static void supports(boolean on) throws Exception {
        ((Slicer.Config) UseCheck.get("config")).supports = on;
        UseCheck.call("discardResults", (Object) new OpenForms.About[]{OpenForms.About.RECIPE});
    }

    // ---- what is counted

    private static void everyWarningCanBeRead(File place) throws Exception {
        PlateJobsCheck.start(place);
        supports(true);
        PlateJobsCheck.slice();
        UseCheck.same(false, line().contains("warning"), "supports are an everyday setting: " + line());
        UseCheck.call("loadUris", PlateJobsCheck.uris(Uri.fromFile(new File(Context.assets, "models/overhang-support-fixture.stl"))), null, false);
        KeepCheck.arrive();
        KeepCheck.close();
        for (boolean on : new boolean[]{false, true}) {
            supports(on);
            PlateJobsCheck.slice();
            Slicer.Result slice = (Slicer.Result) UseCheck.get("slice");
            List<String> notes = Slicer.notes(slice);
            if (!on) UseCheck.same(false, notes.isEmpty(), "an overhang without supports has something to say");
            UseCheck.same(slice.warnings, notes.size(), "what is counted is what can be read");
            UseCheck.same(!notes.isEmpty(), line().contains(notes.size() + (notes.size() == 1 ? " warning" : " warnings")), line());
            if (notes.isEmpty()) continue;
            details().performClick();
            KeepCheck.said("a tap on the count", "Print plan", notes.get(0));
            KeepCheck.close();
            UseCheck.call("showInspection");
            for (String note : notes) KeepCheck.said("about the layer", "About this layer", note);
            KeepCheck.close();
        }
        UseCheck.call("hideResult");
        details().performClick();
        KeepCheck.said("without a slice the line leads to the parts", "Parts");
        KeepCheck.close();
    }

    // ---- what differs

    private static void twoRecipesAreToldApart(File place) throws Exception {
        PlateJobsCheck.start(place);
        PlateJobsCheck.slice();
        File file = new File(place, "plain.gcode.3mf");
        UseCheck.call("writeExport", Uri.fromFile(file));
        PlateJobsCheck.until(() -> !(Boolean) UseCheck.get("packaging") && file.length() > 0, "the file is saved");
        KeepCheck.close();
        Slicer.Config mine = (Slicer.Config) UseCheck.get("config");
        mine.infill = 0.45f;
        mine.perimeters = 4;
        mine.supports = true;
        UseCheck.call("discardResults", (Object) new OpenForms.About[]{OpenForms.About.RECIPE});
        UseCheck.call("loadUris", PlateJobsCheck.uris(Uri.fromFile(file)), null, false);
        KeepCheck.arrive();
        KeepCheck.said("the same printer and material", "Whose recipe?", "for the printer and material of plate 1, with another recipe", "Infill 15 % instead of 45", "Walls: 2 instead of 4", "Supports off instead of on",
                "It replaces what you set yourself: infill, walls and supports.");
        UseCheck.press("Keep mine");
        UseCheck.same(0.45f, mine.infill, "a no");
        // One for another printer names what shapes the part, and not every temperature.
        UseCheck.call("loadUris", PlateJobsCheck.uris(PlatesCheck.project3mf(place, "6")), null, false);
        KeepCheck.arrive();
        KeepCheck.said("another printer", "Plate 1 uses:", "In the file's recipe:", "Infill 25 % instead of 45", "Walls: 6 instead of 4", "It replaces what you set yourself");
        UseCheck.same(false, KeepCheck.shown().contains("Nozzle"), KeepCheck.shown());
        KeepCheck.close();
        Slicer.Config one = mine.copy(), other = mine.copy();
        for (String key : new String[]{"bridge_speed", "ironing", "bed_exclude_area", "textured_plate_temp"}) {
            other.nativeSettings.put(key, "7");
            UseCheck.same(1, RecipeChange.between(other, one, true).size(), key + " is told too: " + RecipeChange.between(other, one, true));
            other.nativeSettings.remove(key);
        }
    }

    // ---- what was paid for

    private static void aPictureStaysUntilItIsSaved(File place) throws Exception {
        PlateJobsCheck.start(place);
        ByteArrayOutputStream png = new ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(64, 64, java.awt.image.BufferedImage.TYPE_INT_ARGB), "png", png);
        UseCheck.call("showVisualizationResult", new VisualizationProvider.Result(png.toByteArray(), "images.example.com"));
        UseCheck.press("Save");
        UseCheck.same(false, KeepCheck.shown().contains("Picture"), "the phone asks where");
        UseCheck.call("onActivityResult", UseCheck.get("REQUEST_VISUALIZATION_EXPORT"), Activity.RESULT_CANCELED, null);
        KeepCheck.said("Back there", "Picture", "images.example.com");
        UseCheck.press("Save");
        UseCheck.call("writeVisualizationExport", Uri.fromFile(new File(place, "no-such-folder/picture.png")));
        PlateJobsCheck.until(() -> KeepCheck.shown().contains("not saved"), "it says so");
        UseCheck.press("OK");
        KeepCheck.said("and below it", "Picture", "images.example.com");
        UseCheck.press("Save");
        File file = new File(place, "picture.png");
        UseCheck.call("writeVisualizationExport", Uri.fromFile(file));
        PlateJobsCheck.until(() -> file.length() == png.size(), "saved in the end");
        UseCheck.settle();
        UseCheck.same(false, KeepCheck.shown().contains("Picture"), "and that is all");
    }

    // ---- where the plate is

    private static void theStatusKnowsOfTheSlice(File place) throws Exception {
        PlateJobsCheck.start(place);
        PlateJobsCheck.slice();
        String sliced = "Sliced  ·  50 layers";
        UseCheck.same(sliced, PlateJobsCheck.status(), "a slice");
        ((ArcNavigationBar.Listener) listener()).onHome();
        UseCheck.same(sliced, PlateJobsCheck.status(), "after Home");
        UseCheck.call("mirror", UseCheck.get("model"), true);
        UseCheck.call("cancelModeling");
        UseCheck.settle();
        UseCheck.same(sliced, PlateJobsCheck.status(), "after a change that was stopped");
        UseCheck.call("repairGeometry");
        UseCheck.settle();
        PlateJobsCheck.until(() -> !(Boolean) UseCheck.get("repairingGeometry"), "nothing to repair");
        UseCheck.same(sliced, PlateJobsCheck.status(), "after a repair that found nothing");
        UseCheck.call("choosePart", -1);
        UseCheck.same(sliced, PlateJobsCheck.status(), "after looking at all parts");
        Uri none = Uri.fromFile(Files.write(new File(place, "none.alloy.zip").toPath(), new byte[]{1, 2, 3}).toFile());
        UseCheck.call("readProjectArchive", none);
        PlateJobsCheck.until(() -> !(Boolean) UseCheck.get("projectTransferring"), "a project that is none");
        KeepCheck.close();
        UseCheck.same(sliced, PlateJobsCheck.status(), "after it did not open");
        UseCheck.set("visualizing", true);
        UseCheck.call("cancelVisualization");
        UseCheck.same(sliced, PlateJobsCheck.status(), "after a picture that was stopped");
        // While something runs, its line stays.
        UseCheck.set("modeling", true);
        ((TextView) UseCheck.get("status")).setText("Working");
        ((ArcNavigationBar.Listener) listener()).onHome();
        UseCheck.same("Working", PlateJobsCheck.status(), "Home while something runs");
        UseCheck.set("modeling", false);
        UseCheck.call("putSliceAway");
        UseCheck.same("Ready to slice", PlateJobsCheck.status(), "the slice was put away");
    }

    private static Object listener() throws Exception {
        java.lang.reflect.Field field = ArcNavigationBar.class.getDeclaredField("listener");
        field.setAccessible(true);
        return field.get(UseCheck.get("arcNavigation"));
    }

    // ---- what stays

    private static void joined() throws Exception { PlateJobsCheck.until(() -> UseCheck.get("joiningJobId") == null && !(Boolean) UseCheck.get("batchRestoring"), "it is beside the others"); }

    private static String slices(int plates) throws Exception {
        StringBuilder found = new StringBuilder();
        for (int plate = 0; plate < plates; plate++) { found.append(PlateJobsCheck.sliced(plate) ? plate + 1 : "-"); joined(); }
        return found.toString();
    }

    private static void platesSlicedOneByOneStaySliced(File place) throws Exception {
        PlateJobsCheck.start(place);
        PlateJobsCheck.slice();
        joined();
        UseCheck.same(false, PlateJobsCheck.status().contains("plates"), "one plate is called a slice: " + PlateJobsCheck.status());
        String key = (String) UseCheck.get("lastBatchJobId");
        // It is the slice on screen still: putting it away keeps it away.
        UseCheck.call("putSliceAway");
        UseCheck.call("refreshSliceUi");
        UseCheck.settle();
        UseCheck.same(null, UseCheck.get("slice"), "what was put away stays away");
        UseCheck.same(key, UseCheck.get("lastBatchJobId"), "and is not stored twice");
        PlateJobsCheck.newPlate("gasket.stl", 15);
        PlateJobsCheck.slice();
        joined();
        PlateJobsCheck.newPlate("lid.stl", 12);
        PlateJobsCheck.slice();
        joined();
        UseCheck.same("123", slices(3), "three plates, one after the other");
        UseCheck.same(true, PlateJobsCheck.plates().contains("Export all plates"), PlateJobsCheck.plates());
        PlateJobsCheck.again();
        joined();
        UseCheck.same("123", slices(3), "after a restart");
        UseCheck.same("", PlateJobsCheck.sliceAll(), "nothing is left to slice");
        KeepCheck.close();
        File zip = new File(place, "all.zip");
        UseCheck.call("writeBatchArchive", Uri.fromFile(zip));
        PlateJobsCheck.until(() -> !(Boolean) UseCheck.get("batchTransferring"), "saved");
        UseCheck.same("All plates saved", PlateJobsCheck.status(), "all three in one file");
        UseCheck.call("clearProject");
        UseCheck.same(null, ((BatchSliceJobStore) UseCheck.get("batchSliceJobStore")).kept(), "another project has none of them");
    }

    private static void oneSliceCountsForAllPlates(File place) throws Exception {
        PlateJobsCheck.start(place);
        PlateJobsCheck.newPlate("gasket.stl", 15);
        PlateJobsCheck.newPlate("lid.stl", 12);
        PlateJobsCheck.sliceAll();
        KeepCheck.close();
        PlateJobsCheck.open(0);
        PlateJobsCheck.infill("40");
        PlateJobsCheck.slice();
        joined();
        String plates = PlateJobsCheck.plates();
        UseCheck.same(true, plates.contains("Export all plates") && !plates.contains("has to be sliced"), plates);
        UseCheck.call("exportBatchArchive");
        UseCheck.same(false, KeepCheck.shown().contains("Not all plates are sliced"), KeepCheck.shown());
        KeepCheck.close();
        for (BatchSliceJobController.PlateResult result : ((BatchSliceJobController.BatchResult) UseCheck.get("lastBatch")).plates)
            UseCheck.same(result.plate.index == 0 ? 0.4f : 0.15f, result.recipe.infill, "plate " + (result.plate.index + 1));
        UseCheck.same("123", slices(3), "all of them");
    }

    private static void aStoppedBatchLosesNothing(File place) throws Exception {
        PlateJobsCheck.start(place);
        PlateJobsCheck.newPlate("gasket.stl", 15);
        PlateJobsCheck.newPlate("lid.stl", 12);
        PlateJobsCheck.sliceAll();
        KeepCheck.close();
        PlateJobsCheck.open(0);
        PlateJobsCheck.infill("55");
        PlateJobsCheck.open(1);
        for (boolean closed : new boolean[]{false, true}) {
            UseCheck.call("beginBatchSliceAfterPermission");
            for (int wait = 0; wait < 400 && UseCheck.button("Slice") == null && UseCheck.button("Slice anyway") == null && UseCheck.get("activeBatchSnapshot") != null; wait++) { UseCheck.settle(); Thread.sleep(2); }
            for (String button : new String[]{"Slice", "Slice anyway"}) if (UseCheck.button(button) != null) UseCheck.press(button);
            BatchSliceJobStore jobs = (BatchSliceJobStore) UseCheck.get("batchSliceJobStore");
            PlateJobsCheck.until(() -> jobs.load() != null && jobs.load().state == BatchSliceJobStore.State.QUEUED, "one more batch");
            if (closed) jobs.markRunning(jobs.load().jobId);
            else {
                UseCheck.call("cancelBatchSlice");
                UseCheck.settle();
                KeepCheck.arrive();
                UseCheck.same(true, UseCheck.get("slice") != null && PlateJobsCheck.status().startsWith("Sliced"), "the plate that is open has its slice again: " + PlateJobsCheck.status());
                UseCheck.same("-23", slices(3), "stopped");
                PlateJobsCheck.open(1);
            }
            PlateJobsCheck.again();
            UseCheck.same("-23", slices(3), (closed ? "the phone closed the app" : "stopped") + ", and started again");
            PlateJobsCheck.open(1);
        }
        UseCheck.same("1", PlateJobsCheck.sliceAll(), "so only one is missing");
        KeepCheck.close();
    }

    private static void oneFileThatIsGoneTakesNoOtherAlong(File place) throws Exception {
        PlateJobsCheck.start(place);
        PlateJobsCheck.newPlate("gasket.stl", 15);
        PlateJobsCheck.sliceAll();
        KeepCheck.close();
        for (BatchSliceJobController.PlateResult result : ((BatchSliceJobController.BatchResult) UseCheck.get("lastBatch")).plates)
            if (result.plate.index == 1) UseCheck.same(true, result.artifact.sourceFile.delete(), "one file is gone");
        PlateJobsCheck.again();
        UseCheck.same("1-", slices(2), "the other plate is as it was");
    }

    // ---- how long it takes

    private static void theWaitIsCountedToItsEnd(File place) throws Exception {
        place.mkdirs();
        MeshModel box = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", 20, 20, 10);
        Slicer.Config recipe = new Slicer.Config();
        ArrayList<Integer> told = new ArrayList<>();
        Slicer.Result slice = new LegacyOfflineEngine().slice(box, recipe, (percent, phase) -> told.add(SliceSteps.layers(percent)));
        UseCheck.same(true, told.get(told.size() - 1) <= 40, "the layers of a large model are less than half of the wait: " + told);
        ArtifactStore.stage(place, box, slice, recipe, "box", null, java.util.Collections.emptySet(), SliceSteps.file((percent, phase) -> told.add(percent)));
        for (int step = 1; step < told.size(); step++) UseCheck.same(true, told.get(step) >= told.get(step - 1), "never back: " + told);
        UseCheck.same(true, told.get(told.size() - 1) > 70 && told.get(told.size() - 1) < 100, "the last check is counted too: " + told);
        UseCheck.same(true, SliceSteps.plates(100) <= SliceSteps.readBack(0, 3) && SliceSteps.readBack(2, 3) < 100 && SliceSteps.readBack(3, 3) < 100, "and that of all plates");
    }

    // ---- what cannot be right

    private static void aModelInAnotherUnitIsRecognised(File place) throws Exception {
        PlateJobsCheck.start(place);
        UseCheck.call("loadUris", PlateJobsCheck.uris(file("metres.stl", 0.03f, 0.02f, 0.01f)), null, false);
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.same(true, line().startsWith("0.03 × 0.02 × 0.01 mm"), line());
        UseCheck.call("startSlice");
        UseCheck.settle();
        KeepCheck.said("in metres", "This cannot be sliced yet", "only 0.03 × 0.02 × 0.01 mm", "metres or inches");
        UseCheck.same(false, KeepCheck.shown().contains("flat side"), KeepCheck.shown());
        UseCheck.press("Size by a measure");
        KeepCheck.box("Real size (mm)").setText("30");
        UseCheck.press("Apply");
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.same(true, line().startsWith("30.0 × 20.0 × 10.0 mm"), line());
        UseCheck.call("loadUris", PlateJobsCheck.uris(file("inches.stl", 0.8f, 0.5f, 0.3f)), null, false);
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.call("startSlice");
        UseCheck.settle();
        KeepCheck.said("in inches", "Look at this first", "metres or inches");
        UseCheck.same(true, UseCheck.button("Slice anyway") != null && UseCheck.button("Size by a measure") != null, "both ways are open");
        KeepCheck.close();
        // A small part is a small part.
        UseCheck.call("loadUris", PlateJobsCheck.uris(file("pin.stl", 2f, 2f, 5f)), null, false);
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.call("startSlice");
        UseCheck.settle();
        UseCheck.same(false, KeepCheck.shown().contains("inches"), KeepCheck.shown());
        KeepCheck.close();
    }

    private static Uri file(String name, float width, float depth, float height) throws Exception {
        File file = new File(Context.folder, name);
        MeshModel box = ModelWorkbench.createExtrudedPolygon(name, new float[][]{{0, 0}, {20, 0}, {20, 20}, {0, 20}}, 20);
        for (int at = 0; at < box.vertices.length; at += 3) { box.vertices[at] *= width / 20; box.vertices[at + 1] *= depth / 20; box.vertices[at + 2] *= height / 20; }
        StringBuilder text = new StringBuilder("solid box\n");
        for (int at = 0; at < box.triangles.length; at += 3) {
            text.append("facet normal 0 0 0\nouter loop\n");
            for (int corner = 0; corner < 3; corner++) { int v = box.triangles[at + corner] * 3; text.append("vertex ").append(box.vertices[v]).append(' ').append(box.vertices[v + 1]).append(' ').append(box.vertices[v + 2]).append('\n'); }
            text.append("endloop\nendfacet\n");
        }
        Files.write(file.toPath(), text.append("endsolid box\n").toString().getBytes("UTF-8"));
        return Uri.fromFile(file);
    }

    private static void whatAZipAlsoHoldsIsNamed(File place) throws Exception {
        PlateJobsCheck.start(place);
        File zip = new File(place, "kit.zip");
        try (java.util.zip.ZipOutputStream out = new java.util.zip.ZipOutputStream(Files.newOutputStream(zip.toPath()))) {
            for (String name : new String[]{"lid.stl", "cad/body.step", "cad/hinge.f3d", "read me.txt", "photo.jpg", "__MACOSX/cad/._body.step"}) {
                out.putNextEntry(new java.util.zip.ZipEntry(name));
                out.write(name.equals("lid.stl") ? Files.readAllBytes(new File(UseCheck.file("lid.stl", 12).getPath()).toPath()) : "ISO-10303-21;".getBytes("UTF-8"));
                out.closeEntry();
            }
        }
        UseCheck.call("loadUris", PlateJobsCheck.uris(Uri.fromFile(zip)), null, false);
        KeepCheck.arrive();
        KeepCheck.said("beside the lid", "Not everything was opened", "hinge.f3d and body.step", "STL, OBJ and 3MF");
        for (String other : new String[]{"read me", "photo", "._"}) UseCheck.same(false, KeepCheck.shown().contains(other), KeepCheck.shown());
        KeepCheck.close();
        UseCheck.same(1, UseCheck.parts(), "the lid is there");
    }
}
