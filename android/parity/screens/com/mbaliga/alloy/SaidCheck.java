package com.mbaliga.alloy;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.res.Resources;
import android.net.Uri;
import android.widget.EditText;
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
            oneBadFileKeepsNoOtherOut(new File(all, "bad"));
            aSlicedFileIsNotCalledDamaged(new File(all, "sliced"));
            aModelThatIsTooLargeHasAWayOn(new File(all, "large"));
            aRoofOverNothingIsToldBefore(new File(all, "roof"));
            noA1MiniIsAskedForAnotherPrinter(new File(all, "printer"));
            aCommaIsAPoint(new File(all, "comma"));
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
        KeepCheck.said("the same printer and material", "Whose recipe?", "for the printer and material of plate 1, with another recipe", "Infill 15% instead of 45%", "Walls: 2 instead of 4", "Supports off instead of on",
                "It replaces what you set yourself: infill, walls and supports.");
        UseCheck.press("Keep mine");
        UseCheck.same(0.45f, mine.infill, "a no");
        // One for another printer names what shapes the part, and not every temperature.
        UseCheck.call("loadUris", PlateJobsCheck.uris(PlatesCheck.project3mf(place, "6")), null, false);
        KeepCheck.arrive();
        KeepCheck.said("another printer", "Plate 1 uses:", "In the file's recipe:", "Infill 25% instead of 45%", "Walls: 6 instead of 4", "It replaces what you set yourself");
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
        // Also when it is the one of the open plate, which is read first.
        UseCheck.same(1, UseCheck.get("activePlateIndex"), "the plate without its file is open");
        UseCheck.same(true, UseCheck.get("lastBatch") != null, "what the other one has is back");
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
        // A small part is a small part. That its file may be in inches is good to know, once.
        UseCheck.call("loadUris", PlateJobsCheck.uris(file("pin.stl", 2f, 2f, 5f)), null, false);
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.call("startSlice");
        UseCheck.settle();
        KeepCheck.said("a small one", "Good to know", "The model is 2.0 × 2.0 × 5.0 mm. If its file is in inches");
        UseCheck.same(true, UseCheck.button("Slice") != null && UseCheck.button("Size by a measure") != null, "both ways are open");
        KeepCheck.close();
        UseCheck.call("loadUris", PlateJobsCheck.uris(file("clip.stl", 20f, 6f, 5f)), null, false);
        KeepCheck.arrive();
        KeepCheck.close();
        UseCheck.call("startSlice");
        UseCheck.settle();
        UseCheck.same(false, KeepCheck.shown().contains("inches"), KeepCheck.shown());
        KeepCheck.close();
    }

    // ---- what was opened

    private static Uri written(File place, String name, byte[] content) throws Exception {
        place.mkdirs();
        File file = new File(place, name);
        Files.write(file.toPath(), content);
        return Uri.fromFile(file);
    }

    private static byte[] zip(Object... entries) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (java.util.zip.ZipOutputStream out = new java.util.zip.ZipOutputStream(bytes)) {
            for (int index = 0; index < entries.length; index += 2) {
                out.putNextEntry(new java.util.zip.ZipEntry((String) entries[index]));
                out.write((byte[]) entries[index + 1]);
                out.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    private static void opened(Uri... files) throws Exception {
        KeepCheck.close();
        UseCheck.call("loadUris", PlateJobsCheck.uris(files), null, false);
        KeepCheck.arrive();
    }

    private static void oneBadFileKeepsNoOtherOut(File place) throws Exception {
        PlateJobsCheck.start(place);
        byte[] lid = Files.readAllBytes(new File(UseCheck.file("lid.stl", 12).getPath()).toPath()), cut = java.util.Arrays.copyOf(lid, lid.length - 60), nothing = {}, text = "Thank you".getBytes("UTF-8");
        byte[] tip = "mtllib tip.mtl\nv 0 0 0\nv 9 0 0\nv 0 9 0\nv 0 0 9\nf 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4\n".getBytes("UTF-8");
        Uri good = written(place, "base.stl", lid), bad = written(place, "cut.stl", cut), empty = written(place, "empty.stl", nothing), colours = written(place, "tip.mtl", "newmtl red".getBytes("UTF-8")),
                picture = written(place, "photo.jpg", text), other = written(place, "hinge.f3d", text);
        opened(written(place, "tip.obj", tip), colours);
        UseCheck.same(1, UseCheck.parts(), "an OBJ with its colours");
        UseCheck.same("", KeepCheck.shown(), "and nothing to say about them");
        opened(good, picture, bad, empty, other, written(place, "kit.zip", zip("lid.stl", lid, "cut too.stl", cut, "none.stl", nothing, "photo.jpg", text, "more.zip", text)));
        UseCheck.same(2, UseCheck.parts(), "the two that are whole");
        KeepCheck.said("the others are named", "Not everything was opened", "• cut.stl: This STL file breaks off after", "• empty.stl: This file is empty.", "• cut too.stl: This STL file breaks off", "• none.stl: This file is empty.",
                "• more.zip: Unpack this ZIP first", "Not opened: hinge.f3d. Alloy opens STL, OBJ and 3MF files.");
        UseCheck.same(false, KeepCheck.shown().contains("photo"), KeepCheck.shown());
        KeepCheck.close();
        // One that is chosen alone is not called a damaged model.
        for (String[] alone : new String[][]{{"photo.jpg", "This is a picture and holds no model. Alloy opens STL, OBJ and 3MF files."}, {"read me.txt", "This is a text and holds no model."},
                {"hinge.mtl", "This file only holds the colours of an OBJ."}, {"hinge.f3d", "Alloy cannot open F3D files. Save it as STL or 3MF"}}) {
            opened(alone[0].endsWith("f3d") ? written(place, alone[0], zip("body.smt", text)) : written(place, alone[0], text));
            KeepCheck.said(alone[0], "The file could not be opened", alone[1]);
            KeepCheck.close();
        }
        // Nothing opens: the plate stays, and each file is named.
        opened(bad, empty);
        KeepCheck.said("nothing at all", "Nothing could be opened", "• cut.stl: ", "• empty.stl: ");
        UseCheck.same(2, UseCheck.parts(), "the plate stays");
        opened(picture, colours);
        KeepCheck.said("nothing to open", "There is no model in these files.");
        opened(bad);
        KeepCheck.said("one file", "The file could not be opened", "This STL file breaks off");
        UseCheck.same(false, KeepCheck.shown().contains("cut.stl"), "one file needs no name");
        // Whatever it is called, a model is opened.
        opened(written(place, "lid.txt", lid));
        UseCheck.same("", KeepCheck.shown(), "a model with another ending");
        // A ZIP that is cut off gives what is whole in it.
        byte[] kit = zip("lid.stl", lid, "base.stl", lid.clone(), "last.stl", lid);
        opened(written(place, "half.zip", java.util.Arrays.copyOf(kit, kit.length * 3 / 5)));
        KeepCheck.said("a ZIP that breaks off", "Not everything was opened", "and what comes after it in the ZIP: The file is damaged or not whole.");
        byte[] locked = zip("lid.stl", lid);
        locked[6] |= 1;
        opened(written(place, "locked.zip", locked));
        KeepCheck.said("a ZIP with a password", "This ZIP has a password. Unpack it first");
        // A saved plate comes back whole or not at all.
        KeepCheck.close();
        UseCheck.call("loadUris", PlateJobsCheck.uris(good, bad), null, true);
        KeepCheck.arrive();
        UseCheck.same(false, KeepCheck.shown().contains("Not everything"), KeepCheck.shown());
        KeepCheck.close();
    }

    private static void aSlicedFileIsNotCalledDamaged(File place) throws Exception {
        PlateJobsCheck.start(place);
        byte[] code = "G28\n".getBytes("UTF-8"), types = "<Types/>".getBytes("UTF-8"),
                none = "<model unit='millimeter' xmlns='http://schemas.microsoft.com/3dmanufacturing/core/2015/02'><resources/><build/></model>".getBytes("UTF-8");
        for (Uri file : new Uri[]{written(place, "plate.gcode.3mf", zip("[Content_Types].xml", types, "3D/3dmodel.model", none, "Metadata/plate_1.gcode", code)),
                written(place, "bare.gcode.3mf", zip("[Content_Types].xml", types, "Metadata/plate_1.gcode", code)),
                written(place, "code.zip", zip("plate_1.gcode", code)), written(place, "plate.gcode", code)}) {
            opened(file);
            KeepCheck.said(file.toString(), "This file is already sliced and holds no model. Open the model or the project it was made from.");
        }
        KeepCheck.close();
    }

    // ---- what does not fit

    private static void aModelThatIsTooLargeHasAWayOn(File place) throws Exception {
        PlateJobsCheck.start(place);
        opened(file("tray.stl", 230f, 200f, 10f));
        KeepCheck.close();
        UseCheck.same("Larger than the plate", KeepCheck.status(), "and not ready to slice");
        UseCheck.call("startSlice");
        UseCheck.settle();
        KeepCheck.said("too large for this one", "the printer has room for 180.0 × 180.0 × 180.0 mm. It fits the A1 and the P1S.");
        UseCheck.press("Choose another printer");
        UseCheck.press("A1");
        KeepCheck.close();
        UseCheck.same("Ready to slice  ·  A1, PLA Basic", KeepCheck.status(), "on a larger printer");
        UseCheck.call("startSlice");
        UseCheck.settle();
        UseCheck.same(true, UseCheck.button("Slice") != null, "and there it fits: " + KeepCheck.shown());
        KeepCheck.close();
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("A1 mini");
        KeepCheck.said("back to the small one", "The model is 230.0 × 200.0 × 10.0 mm, and the printer has room for 180.0 × 180.0 × 180.0 mm. It fits the A1 and the P1S.");
        opened(file("microns.stl", 30_000f, 20_000f, 10_000f));
        KeepCheck.close();
        UseCheck.call("startSlice");
        UseCheck.settle();
        KeepCheck.said("in microns", "Its file may be in another unit, such as microns.");
        UseCheck.same(true, UseCheck.button("Size by a measure") != null, "a way on");
        opened(file("door.stl", 400f, 200f, 10f));
        KeepCheck.close();
        UseCheck.call("startSlice");
        UseCheck.settle();
        KeepCheck.said("larger than all of them", "Make it smaller, or split it in your CAD program.");
        UseCheck.same(false, KeepCheck.shown().contains("unit"), KeepCheck.shown());
        KeepCheck.close();
    }

    private static void aRoofOverNothingIsToldBefore(File place) throws Exception {
        PlateJobsCheck.start(place);
        String words = "With 0% infill the top is printed over nothing";
        for (float[] each : new float[][]{{30f, 0f, 5f, 1}, {30f, 0f, 0f, 0}, {30f, 0.1f, 5f, 0}, {9f, 0f, 5f, 0}}) {
            Slicer.Config recipe = new Slicer.Config();
            recipe.infill = each[1];
            recipe.topLayers = (int) each[2];
            MeshModel box = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", each[0], each[0], 10);
            String asked = PreparationValidator.validate(box, recipe, null).message(), made = Slicer.notes(new LegacyOfflineEngine().slice(box, recipe, null)).toString();
            UseCheck.same(each[3] == 1, asked.contains(words), each[0] + " mm at " + each[1] + ": " + asked);
            UseCheck.same(each[3] == 1, made.contains(words), "and in the print plan: " + made);
        }
    }

    private static void noA1MiniIsAskedForAnotherPrinter(File place) throws Exception {
        PlateJobsCheck.start(place);
        UseCheck.call("showPrinterReadiness");
        KeepCheck.said("for the A1 mini", "Connect an A1 mini");
        UseCheck.same(true, UseCheck.button("Connect a printer") != null, "there it helps");
        KeepCheck.close();
        UseCheck.call("showBundledProfilePicker");
        UseCheck.press("P1S");
        KeepCheck.close();
        UseCheck.call("showPrinterReadiness");
        KeepCheck.said("for another one", "Alloy cannot send to the P1S yet");
        for (String words : new String[]{"Connect an A1 mini", "N1", "fingerprint"}) UseCheck.same(false, KeepCheck.shown().contains(words), words + " in " + KeepCheck.shown());
        UseCheck.same(null, UseCheck.button("Connect a printer"), "connecting one would not help");
        KeepCheck.close();
    }

    // ---- what is typed

    private static void aCommaIsAPoint(File place) throws Exception {
        PlateJobsCheck.start(place);
        UseCheck.call("showRecipe", (Object) null);
        EditText layer = KeepCheck.box("Layer height (mm)");
        layer.setText("");
        layer.type("0,12");
        UseCheck.same("0,12", layer.getText().toString(), "a number field takes the comma");
        UseCheck.press("Apply");
        UseCheck.same(0.12f, ((Slicer.Config) UseCheck.get("config")).layerHeight, "and means a point");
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
        KeepCheck.said("beside the lid", "Not everything was opened", "Not opened: hinge.f3d and body.step", "STL, OBJ and 3MF");
        for (String other : new String[]{"read me", "photo", "._"}) UseCheck.same(false, KeepCheck.shown().contains(other), KeepCheck.shown());
        KeepCheck.close();
        UseCheck.same(1, UseCheck.parts(), "the lid is there");
    }
}
