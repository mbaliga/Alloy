package com.mbaliga.alloy;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;

/** Where parts stand once they are arranged, turned or opened together. test_app_files.py runs these one by one. */
public final class AppPlacementCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppPlacementCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    private static final float[] UPRIGHT = {1f, 0f, 0f, 0f};

    /** Boxes as parts of one model, each x0 x1 y0 y1 z0 z1. */
    static MeshModel parts(float[]... boxes) throws Exception {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        for (float[] box : boxes) {
            int start = triangles.size() / 3;
            AppFilesCheck.solid(vertices, triangles, box[0], box[1], box[2], box[3], box[4], box[5]);
            parts.add(new MeshModel.Part("Part " + (parts.size() + 1), start, triangles.size() / 3 - start));
        }
        return MeshModel.generated("parts", vertices, triangles, parts);
    }

    private static MeshModel place(MeshModel source, float[] plate, java.util.List<MeshModel.PartTransform> transforms) throws Exception {
        return PartPlacement.place(source, "placed", plate[0], plate[1], plate[2], plate[3], transforms);
    }

    private static MeshModel.PartTransform move(float scale, float turn, float x, float y) { return new MeshModel.PartTransform(scale, turn, x, y); }

    private static void onBed(MeshModel model, int... parts) {
        for (int part : parts) AppFilesCheck.near(0f, model.partBounds(part).minZ, 0.001f, model.parts[part].name + " starts at");
    }

    private static String review(MeshModel model) { return String.join("\n", PreparationValidator.validate(model, new Slicer.Config(), null).warnings); }

    static void modelsOpenedTogetherAllStandOnTheBed() throws Exception {
        ArrayList<MeshModel> files = new ArrayList<>(Arrays.asList(parts(new float[]{0, 40, 0, 40, 0, 20}), parts(new float[]{0, 40, 0, 40, 40, 43})));
        MeshModel both = MeshModel.combine("both", files);
        onBed(both, 0, 1);
        require(!review(both).contains("nothing under it"), review(both));
    }

    static void arrangedPartsAllStandOnTheBed() throws Exception {
        for (MeshModel source : new MeshModel[]{parts(new float[]{0, 40, 0, 40, 0, 20}, new float[]{0, 40, 0, 40, 20.2f, 23.2f}), ModelWorkbench.createShowcaseBoxAssembly()}) {
            MeshModel arranged = place(source, UPRIGHT, PartPlacement.arranged(source, UPRIGHT, new ArrayList<>(), 180f, 180f, 2f));
            for (int part = 0; part < arranged.parts.length; part++) onBed(arranged, part);
            require(!review(arranged).contains("nothing under it"), review(arranged));
            for (int a = 0; a < arranged.parts.length; a++) for (int b = a + 1; b < arranged.parts.length; b++)
                require(!arranged.partBounds(a).intersects(arranged.partBounds(b), 0f), "parts " + a + " and " + b + " overlap");
        }
    }

    static void aScaledPartStaysOnTheBedAndLeavesItsNeighbourThere() throws Exception {
        MeshModel two = parts(new float[]{0, 20, 0, 20, 0, 20}, new float[]{50, 70, 0, 20, 0, 20});
        for (float scale : new float[]{0.5f, 2f}) {
            MeshModel scaled = place(two, UPRIGHT, Arrays.asList(move(scale, 0, 0, 0)));
            onBed(scaled, 0, 1);
            AppFilesCheck.near(20f * scale, scaled.partBounds(0).maxZ, 0.001f, "height of the scaled part");
        }
    }

    static void aPartOnAnotherStaysThereUntilThatOneMoves() throws Exception {
        MeshModel box = parts(new float[]{0, 40, 0, 40, 0, 20}, new float[]{0, 40, 0, 40, 20.2f, 23.2f});
        AppFilesCheck.near(20.2f, place(box, UPRIGHT, Arrays.asList(move(1, 0, 0, 0), move(1, 0, 5, 0))).partBounds(1).minZ, 0.001f, "a lid pushed aside a little");
        onBed(place(box, UPRIGHT, Arrays.asList(move(1, 0, 60, 0))), 0, 1);
        // Nobody touched it: it stays as the file has it, and the review says what is wrong.
        MeshModel floating = parts(new float[]{0, 20, 0, 20, 0, 20}, new float[]{50, 70, 0, 20, 30, 33});
        AppFilesCheck.near(30f, place(floating, UPRIGHT, new ArrayList<>()).partBounds(1).minZ, 0.001f, "an untouched part");
        require(review(floating).contains("Part 2 starts 30.0 mm above the bed with nothing under it"), review(floating));
        require(!review(box).contains("nothing under it"), review(box));
        require(!review(ModelWorkbench.createShowcaseBoxAssembly()).contains("nothing under it"), "the starter model is closed");
    }

    static void aRowStaysARowWhenThePlateTurnsOrGrows() throws Exception {
        MeshModel source = parts(new float[]{0, 60, 0, 30, 0, 10}, new float[]{0, 30, 0, 30, 10, 20}, new float[]{0, 20, 0, 25, 20, 30});
        ArrayList<MeshModel.PartTransform> row = PartPlacement.arranged(source, UPRIGHT, new ArrayList<>(), 180f, 180f, 2f);
        MeshModel before = place(source, UPRIGHT, row);
        for (float[] plate : new float[][]{{1, 90, 0, 0}, {1.5f, 0, 0, 0}, {0.5f, 33, 0, 0}, {2, -120, 0, 0}}) {
            MeshModel after = place(source, plate, PartPlacement.carried(row, UPRIGHT, plate));
            MeshModel whole = before.transformed("whole", plate[0], plate[1]);
            for (int part = 0; part < 3; part++) {
                AppFilesCheck.near(whole.partBounds(part).minX - whole.minX, after.partBounds(part).minX - after.minX, 0.01f, "x of part " + part);
                AppFilesCheck.near(whole.partBounds(part).minY - whole.minY, after.partBounds(part).minY - after.minY, 0.01f, "y of part " + part);
                onBed(after, part);
            }
        }
    }

    static void aPartWithItsOwnTiltKeepsItWhenThePlateTurns() throws Exception {
        MeshModel source = parts(new float[]{0, 60, 0, 30, 0, 10}, new float[]{80, 110, 0, 20, 0, 10});
        ArrayList<MeshModel.PartTransform> tilted = new ArrayList<>(Arrays.asList(MeshModel.PartTransform.identity(), new MeshModel.PartTransform(1f, 20f, 35f, -15f, 10f, 5f)));
        MeshModel before = place(source, UPRIGHT, tilted).transformed("turned", 1f, 70f);
        float[] plate = {1f, 70f, 0f, 0f};
        MeshModel after = place(source, plate, PartPlacement.carried(tilted, UPRIGHT, plate));
        AppFilesCheck.near(before.partBounds(1).height(), after.partBounds(1).height(), 0.01f, "height");
        AppFilesCheck.near(before.partBounds(1).width(), after.partBounds(1).width(), 0.01f, "width");
        AppFilesCheck.near(before.partBounds(1).minX - before.minX, after.partBounds(1).minX - after.minX, 0.01f, "place");
    }

    static void aModelMadeHereOpensAgainWithTheSameParts() throws Exception {
        MeshModel starter = ModelWorkbench.createShowcaseBoxAssembly();
        for (int copy = 0; copy < 2; copy++) {
            MeshModel read = MeshModel.read("starter.stl", new ByteArrayInputStream(ModelWorkbench.toStoredStl(starter)));
            require(read.parts.length == starter.parts.length, read.parts.length + " parts");
            for (int part = 0; part < read.parts.length; part++) {
                require(read.parts[part].name.equals(starter.parts[part].name), read.parts[part].name);
                AppFilesCheck.near(starter.partBounds(part).minY, read.partBounds(part).minY, 0.0001f, read.parts[part].name);
                AppFilesCheck.near(starter.partBounds(part).maxZ, read.partBounds(part).maxZ, 0.0001f, read.parts[part].name);
            }
            starter = ModelWorkbench.mirror("mirrored", starter, true);
        }
        // The list is for the app only; other programs get a plain STL, and a damaged list is no reason to refuse the triangles.
        byte[] stored = ModelWorkbench.toStoredStl(starter), plain = ModelWorkbench.toBinaryStl(starter);
        require(plain.length == 84 + starter.triangles.length / 3 * 50, "the plain file has something after its triangles");
        byte[] damaged = Arrays.copyOf(stored, stored.length - 40);
        require(MeshModel.read("a.stl", new ByteArrayInputStream(damaged)).triangles.length == starter.triangles.length, "triangles of the damaged file");
    }

    static void trianglesTouchOnlyWhenTheyDo() throws Exception {
        java.util.Random random = new java.util.Random(5);
        int close = 0;
        for (int round = 0; round < 400; round++) {
            float[] a = new float[9], b = new float[9];
            for (int i = 0; i < 9; i++) { a[i] = random.nextFloat() * 3f; b[i] = random.nextFloat() * 3f + (i % 3 == 0 ? 1f : 0f); }
            // The nearest of many points on each.
            double nearest = Double.POSITIVE_INFINITY;
            int steps = 24;
            for (int u = 0; u <= steps; u++) for (int v = 0; v <= steps - u; v++) for (int s = 0; s <= steps; s++) for (int t = 0; t <= steps - s; t++) {
                double sum = 0;
                for (int axis = 0; axis < 3; axis++) {
                    double p = (a[axis] * (steps - u - v) + a[3 + axis] * u + a[6 + axis] * v) / steps, q = (b[axis] * (steps - s - t) + b[3 + axis] * s + b[6 + axis] * t) / steps;
                    sum += (p - q) * (p - q);
                }
                nearest = Math.min(nearest, sum);
            }
            nearest = Math.sqrt(nearest);
            boolean within = TriangleDistance.within(a, b, 0.3f);
            if (nearest <= 0.3) { require(within, "missed at " + nearest); close++; }
            if (nearest > 0.5) require(!within, "seen at " + nearest);
        }
        require(close > 50 && close < 350, close + " close pairs");
    }

    static void fineInterlockingPartsAreJudgedInTime() throws Exception {
        ArrayList<Float> vertices = new ArrayList<>(); ArrayList<Integer> triangles = new ArrayList<>(); ArrayList<MeshModel.Part> parts = new ArrayList<>();
        // Two combs whose teeth stand 1 mm apart, on a turned plate.
        for (int comb = 0; comb < 2; comb++) {
            int start = triangles.size() / 3;
            for (int tooth = 0; tooth < 3000; tooth++) {
                int column = tooth % 60, row = tooth / 60;
                AppFilesCheck.solid(vertices, triangles, column * 4 + comb * 2, column * 4 + comb * 2 + 1, row * 2, row * 2 + 1, comb * 5, comb * 5 + 5);
            }
            parts.add(new MeshModel.Part("Comb " + comb, start, triangles.size() / 3 - start));
        }
        MeshModel combs = MeshModel.generated("combs", vertices, triangles, parts);
        long from = System.nanoTime();
        onBed(place(combs, new float[]{0.7f, 30f, 0f, 0f}, Arrays.asList(move(1f, 0f, 0.1f, 0f), move(1f, 0f, 0.1f, 0f))), 0, 1);
        require(System.nanoTime() - from < 5_000_000_000L, "took " + (System.nanoTime() - from) / 1_000_000 + " ms");
    }

    // A plate stays laid out as it was when another printer is chosen

    private static Slicer.Config printer(float bed) { Slicer.Config config = new Slicer.Config(); config.bedX = config.bedY = config.bedZ = bed; return config; }

    /** Three files of 80 x 60 mm, laid out for a bed of 180 mm and then moved into one row on a bed of 256 mm. */
    private static PlateStore.Plate inARow(float width) throws Exception {
        ArrayList<android.net.Uri> uris = new ArrayList<>(); ArrayList<String> names = new ArrayList<>();
        for (int index = 0; index < 3; index++) {
            File file = new File(AppFilesCheck.folder, "row" + index + ".stl");
            java.nio.file.Files.write(file.toPath(), ModelWorkbench.toBinaryStl(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", 80f, 60f, 10f)));
            uris.add(android.net.Uri.fromFile(file)); names.add(file.getName());
        }
        return new PlateStore.Plate(0, "Row", uris, names, 1f, 0f, 0f, 0f, -1, new ArrayList<>(Arrays.asList(move(1f, 0f, 0f, 0f), move(1f, 0f, 0f, 0f),
                move(1f, 0f, 164f + 6f, -65f))), false, width);
    }

    private static void row(PlateStore.Plate plate, float bed, String where) throws Exception {
        MeshModel model = BatchSliceJobController.loadPlate(new android.content.ContentResolver(), AppFilesCheck.folder, plate, printer(bed));
        AppFilesCheck.near(250f, model.maxX - model.minX, 0.01f, where + ", width");
        AppFilesCheck.near(60f, model.maxY - model.minY, 0.01f, where + ", depth");
    }

    static void anotherPrinterLeavesTheLayoutAsItIs() throws Exception {
        PlateStore.Plate plate = inARow(180f);
        for (float bed : new float[]{180f, 256f, 350f}) {
            row(plate, bed, "on a bed of " + bed);
            MemoryPreferences phone = new MemoryPreferences();
            new PlateStore(phone).save(plate);
            row(new PlateStore(phone).plateAt(0), bed, "opened again");
            String job = BatchSliceRequestStore.newJobId();
            ArrayList<PlateStore.Plate> plates = new ArrayList<>(Arrays.asList(plate));
            BatchSliceRequestStore.write(AppFilesCheck.folder, new android.content.ContentResolver(), job, plates, printer(bed), "plates");
            row(BatchSliceRequestStore.read(AppFilesCheck.folder, job).plates.get(0), bed, "in a batch");
            ModelHistoryStore history = new ModelHistoryStore(new MemoryPreferences());
            history.resetDocument(0, plate, "Opened");
            history.append(0, new PlateStore.Plate(0, "Row", plate.uris, plate.names, 2f, 0f, -1, new ArrayList<>()), "Scaled");
            row(history.undo(0), bed, "after Undo");
            java.io.ByteArrayOutputStream file = new java.io.ByteArrayOutputStream();
            history.redo(0);
            ProjectArchive.write(file, 0, plates, printer(bed), AppFilesCheck.files(), null, null, history.exportTimelines());
            ProjectArchive.ImportedProject opened = ProjectArchive.read(new ByteArrayInputStream(file.toByteArray()), new File(AppFilesCheck.folder, "opened" + bed));
            row(opened.plates.get(0), 256f, "from a project file");
            row(opened.history.get(0).entries.get(0).plate, 256f, "from a project file's history");
            PlateChange change = new PlateChange(new PlateStore(new MemoryPreferences()), new ProjectStore(new MemoryPreferences()), history);
            change.begin(plate);
            require(change.packingWidth(bed) == 180f, "the screen loads it at " + change.packingWidth(bed));
            change.arrived();
            require(change.packingWidth(bed) == bed, "a new file is laid out for the printer");
        }
    }

    static void anEarlierVersionsPlateOpensWhereItWasSeen() throws Exception {
        PlateStore.Plate old = inARow(0f);
        MemoryPreferences phone = new MemoryPreferences(), steps = new MemoryPreferences();
        PlateStore plates = new PlateStore(phone);
        ModelHistoryStore history = new ModelHistoryStore(steps);
        plates.save(old); plates.save(PlateStore.Plate.empty(1));
        history.resetDocument(0, old, "Opened"); history.append(0, new PlateStore.Plate(0, "Row", old.uris, old.names, 2f, 0f, -1, new ArrayList<>()), "Scaled");
        // The app starts with the printer it had, and only then another one is chosen.
        plates.fillPackingWidth(PlateStore.packingWidth(printer(180f))); history.fillPackingWidth(PlateStore.packingWidth(printer(180f)));
        plates.fillPackingWidth(256f); history.fillPackingWidth(256f);
        row(new PlateStore(phone).plateAt(0), 256f, "an old plate");
        ModelHistoryStore again = new ModelHistoryStore(steps);
        row(again.undo(0), 256f, "an old step");
        require(!again.ensureCurrent(0, new PlateStore(phone).plateAt(0), "same"), "the plate and its history no longer agree");
        // An old project file and a kept project say which printer they were for.
        Slicer.Config recipe = printer(180f);
        row(new ProjectArchive.ImportedProject(new ArrayList<>(Arrays.asList(old)), 0, recipe, null, null, null, null).plates.get(0), 256f, "an old project");
        PreviousProject previous = new PreviousProject(new MemoryPreferences());
        PlateStore current = new PlateStore(new MemoryPreferences());
        current.save(old);
        previous.keep("Old", current, new ModelHistoryStore(new MemoryPreferences()), recipe, null, null);
        row(previous.load().plates.get(0), 256f, "the previous project");
    }
}
