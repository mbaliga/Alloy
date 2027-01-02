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
        for (MeshModel source : new MeshModel[]{parts(new float[]{0, 40, 0, 40, 0, 20}, new float[]{0, 40, 0, 40, 20.2f, 23.2f}), ModelWorkbench.createShowcase()}) {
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
    }

    /** What a new user sees first has nothing to explain: it lies on the bed, its parts are apart, and it is laid as it is. */
    static void theFirstModelSlicesWithoutAWord() throws Exception {
        MeshModel starter = ModelWorkbench.createShowcase();
        require(starter.geometryReport().isWatertight(), starter.geometryReport().summary());
        for (int part = 0; part < starter.parts.length; part++) onBed(starter, part);
        for (String asset : ProfileCatalog.assetNames()) {
            ProfileCatalog.Profile profile = AppRecipeCheck.bundled(new java.io.File(asset).getName());
            Slicer.Config recipe = new Slicer.Config();
            profile.applyTo(recipe);
            recipe.supports = false;
            PreparationValidator.Report report = PreparationValidator.validate(starter, recipe, profile);
            // What is left is about the recipe and the version, and is the same for a plain cube.
            java.util.HashSet<String> ofTheRecipe = new java.util.HashSet<>(PreparationValidator.validate(AppFilesCheck.box20(), recipe, profile).warnings);
            for (String warning : report.warnings) require(ofTheRecipe.contains(warning), asset + ": " + warning);
            java.util.ArrayList<String> ofThePlan = PreparationValidator.validate(AppFilesCheck.box20(), recipe, profile).notes;
            require(report.errors.isEmpty() && report.notes.equals(ofThePlan), asset + ": " + report.message());
            // None of it stops a slice, and that the files are not for printing is among it.
            require(report.warnings.isEmpty() && (profile.verified || report.notes.toString().contains("not approved for printing")), asset + ": " + report.message());
        }
        Slicer.Result result = AppFilesCheck.slice(starter, new Slicer.Config());
        require(result.warnings == 0 && result.layers.size() == 150, result.warnings + " warnings, " + result.layers.size() + " layers");
    }

    static void aRowStaysARowWhenThePlateTurnsOrGrows() throws Exception {
        MeshModel source = parts(new float[]{0, 60, 0, 30, 0, 10}, new float[]{0, 30, 0, 30, 10, 20}, new float[]{0, 20, 0, 25, 20, 30});
        ArrayList<MeshModel.PartTransform> row = PartPlacement.arranged(source, UPRIGHT, new ArrayList<>(), 180f, 180f, 2f);
        MeshModel before = place(source, UPRIGHT, row);
        for (float[] plate : new float[][]{{1, 90, 0, 0}, {1.5f, 0, 0, 0}, {0.5f, 33, 0, 0}, {2, -120, 0, 0}}) {
            MeshModel after = place(source, plate, PartPlacement.carried(source, row, UPRIGHT, plate));
            MeshModel whole = before.transformed("whole", plate[0], plate[1]);
            for (int part = 0; part < 3; part++) {
                AppFilesCheck.near(whole.partBounds(part).minX - whole.minX, after.partBounds(part).minX - after.minX, 0.01f, "x of part " + part);
                AppFilesCheck.near(whole.partBounds(part).minY - whole.minY, after.partBounds(part).minY - after.minY, 0.01f, "y of part " + part);
                onBed(after, part);
            }
        }
    }

    /** Its box has another middle at every turn of the plate, unlike a box, which hides a part that is turned around the wrong point. */
    static void aRowOfUnevenPartsStaysARowToo() throws Exception {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        for (float x : new float[]{0, 90}) {
            int first = vertices.size() / 3;
            for (float[] corner : new float[][]{{0, 0, 0}, {80, 0, 0}, {0, 25, 0}, {0, 0, 12}}) { vertices.add(x + corner[0]); vertices.add(corner[1]); vertices.add(corner[2]); }
            for (int corner : new int[]{0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3}) triangles.add(first + corner);
            parts.add(new MeshModel.Part("wedge " + (int) x, triangles.size() / 3 - 4, 4));
        }
        MeshModel source = MeshModel.generated("wedges", vertices, triangles, parts);
        ArrayList<MeshModel.PartTransform> turned = new ArrayList<>(Arrays.asList(move(1, 90, 3, -4), move(1.5f, 0, 20, 7)));
        MeshModel before = place(source, UPRIGHT, turned);
        for (float[] plate : new float[][]{{1, 33, 0, 0}, {2, -120, 0, 0}, {0.5f, 200, 0, 0}}) {
            MeshModel after = place(source, plate, PartPlacement.carried(source, turned, UPRIGHT, plate)), whole = before.transformed("whole", plate[0], plate[1]);
            for (int part = 0; part < 2; part++) {
                AppFilesCheck.near(whole.partBounds(part).minX - whole.minX, after.partBounds(part).minX - after.minX, 0.01f, "x of wedge " + part);
                AppFilesCheck.near(whole.partBounds(part).minY - whole.minY, after.partBounds(part).minY - after.minY, 0.01f, "y of wedge " + part);
            }
        }
    }

    static void aPartWithItsOwnTiltKeepsItWhenThePlateTurns() throws Exception {
        MeshModel source = parts(new float[]{0, 60, 0, 30, 0, 10}, new float[]{80, 110, 0, 20, 0, 10});
        ArrayList<MeshModel.PartTransform> tilted = new ArrayList<>(Arrays.asList(MeshModel.PartTransform.identity(), new MeshModel.PartTransform(1f, 20f, 35f, -15f, 10f, 5f)));
        MeshModel before = place(source, UPRIGHT, tilted).transformed("turned", 1f, 70f);
        float[] plate = {1f, 70f, 0f, 0f};
        MeshModel after = place(source, plate, PartPlacement.carried(source, tilted, UPRIGHT, plate));
        AppFilesCheck.near(before.partBounds(1).height(), after.partBounds(1).height(), 0.01f, "height");
        AppFilesCheck.near(before.partBounds(1).width(), after.partBounds(1).width(), 0.01f, "width");
        AppFilesCheck.near(before.partBounds(1).minX - before.minX, after.partBounds(1).minX - after.minX, 0.01f, "place");
    }

    static void aModelMadeHereOpensAgainWithTheSameParts() throws Exception {
        MeshModel starter = ModelWorkbench.createShowcase();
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
        row(new ProjectArchive.ImportedProject(new ArrayList<>(Arrays.asList(old)), 0, PlateRecipes.one(recipe), null, null, null).plates.get(0), 256f, "an old project");
        PreviousProject previous = new PreviousProject(new MemoryPreferences());
        PlateStore current = new PlateStore(new MemoryPreferences());
        current.save(old);
        previous.keep("Old", current, new ModelHistoryStore(new MemoryPreferences()), PlateRecipes.one(recipe), null);
        row(previous.load().plates.get(0), 256f, "the previous project");
    }

    // A solid of several materials: each material is a part, and only a piece of the skin

    /** A box whose bottom, front and back are one part and whose other sides are another, as programs write a model with two materials. */
    private static void piecesOfABox(ArrayList<Float> vertices, ArrayList<Integer> triangles, ArrayList<MeshModel.Part> parts, float x, float y, float width, float depth, float height) {
        int start = triangles.size() / 3;
        AppFilesCheck.solid(vertices, triangles, x, x + width, y, y + depth, 0, height);
        parts.add(new MeshModel.Part("red", start, 6));
        parts.add(new MeshModel.Part("blue", start + 6, 6));
    }

    /** A cylinder with a part for each cap and three around it. */
    private static MeshModel cylinder() throws Exception {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        int around = 36;
        for (int index = 0; index < around * 2; index++) {
            double angle = 2 * Math.PI * (index % around) / around;
            // Not as wide as deep, so that a wrong turn shows.
            vertices.add((float) (12 * Math.cos(angle))); vertices.add((float) (20 * Math.sin(angle))); vertices.add(index < around ? 0f : 15f);
        }
        for (int cap = 0; cap < 2; cap++) {
            for (int index = 1; index < around - 1; index++) {
                triangles.add(cap * around); triangles.add(cap * around + index + (cap == 0 ? 1 : 0)); triangles.add(cap * around + index + (cap == 0 ? 0 : 1));
            }
            parts.add(new MeshModel.Part("cap " + cap, cap * (around - 2), around - 2));
        }
        for (int index = 0; index < around; index++) {
            int next = (index + 1) % around;
            for (int corner : new int[]{index, next, next + around, index, next + around, index + around}) triangles.add(corner);
            if (index % 12 == 11) parts.add(new MeshModel.Part("side " + index / 12, triangles.size() / 3 - 24, 24));
        }
        return MeshModel.generated("cylinder", vertices, triangles, parts);
    }

    private static float[] size(MeshModel model, int from, int to) {
        float[] box = {1e9f, 1e9f, 1e9f, -1e9f, -1e9f, -1e9f};
        for (int part = from; part < to; part++) {
            MeshModel.PartBounds b = model.partBounds(part);
            box = new float[]{Math.min(box[0], b.minX), Math.min(box[1], b.minY), Math.min(box[2], b.minZ), Math.max(box[3], b.maxX), Math.max(box[4], b.maxY), Math.max(box[5], b.maxZ)};
        }
        return new float[]{box[3] - box[0], box[4] - box[1], box[5] - box[2]};
    }

    private static void sameSize(float[] expected, float[] actual, String what) {
        boolean turned = Math.abs(expected[0] - actual[0]) > 0.01f;
        AppFilesCheck.near(expected[turned ? 1 : 0], actual[0], 0.01f, what + ", width");
        AppFilesCheck.near(expected[turned ? 0 : 1], actual[1], 0.01f, what + ", depth");
        AppFilesCheck.near(expected[2], actual[2], 0.01f, what + ", height");
    }

    static void theColoursOfOneSolidAreNotInEachOthersWay() throws Exception {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        piecesOfABox(vertices, triangles, parts, 0, 0, 20, 20, 20);
        for (MeshModel solid : new MeshModel[]{MeshModel.generated("box", vertices, triangles, parts), cylinder()})
            require(!review(solid).contains("run into each other"), solid.displayName + ": " + review(solid));
        // Two whole boxes in the same place are.
        require(review(parts(new float[]{0, 20, 0, 20, 0, 20}, new float[]{10, 30, 0, 20, 0, 20})).contains("run into each other"), "boxes through each other");
    }

    static void arrangingKeepsASolidOfSeveralColoursTogether() throws Exception {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        piecesOfABox(vertices, triangles, parts, 0, 0, 20, 20, 20);
        piecesOfABox(vertices, triangles, parts, 5, 5, 30, 90, 10);
        // Longer than the bed is wide, so that it has to turn.
        piecesOfABox(vertices, triangles, parts, 0, 200, 160.3f, 10.1f, 7);
        MeshModel boxes = MeshModel.generated("boxes", vertices, triangles, parts), round = cylinder();
        ArrayList<MeshModel.PartTransform> none = new ArrayList<>();
        for (float[] plate : new float[][]{UPRIGHT, {0.8f, 33, 0, 0}, {0.5f, 10, 20, -15}}) {
            MeshModel base = place(boxes, plate, none);
            MeshModel arranged = place(boxes, plate, PartPlacement.arranged(boxes, plate, none, 175f, 220f, 2f));
            for (int part = 0; part < 6; part += 2) sameSize(size(base, part, part + 2), size(arranged, part, part + 2), "box " + part / 2);
            require(arranged.geometryReport().boundaryEdges == 0, "boxes: " + arranged.geometryReport().summary());
            require(!review(arranged).contains("run into each other"), review(arranged));
            // The whole plate is turned, tilted and scaled afterwards.
            float[] next = {plate[0] * 1.3f, plate[1] + 40, plate[2] + 25, plate[3] - 10};
            MeshModel after = place(boxes, next, PartPlacement.carried(boxes, PartPlacement.arranged(boxes, plate, none, 175f, 220f, 2f), plate, next));
            require(after.geometryReport().boundaryEdges == 0, "boxes on a turned plate: " + after.geometryReport().summary());
            // Again, from where they are now.
            ArrayList<MeshModel.PartTransform> once = PartPlacement.arranged(boxes, plate, none, 175f, 220f, 2f);
            MeshModel twice = place(boxes, plate, PartPlacement.arranged(boxes, plate, once, 220f, 175f, 2f));
            for (int part = 0; part < 6; part += 2) sameSize(size(base, part, part + 2), size(twice, part, part + 2), "box again " + part / 2);
            require(twice.geometryReport().boundaryEdges == 0, "boxes again: " + twice.geometryReport().summary());

            base = place(round, plate, none);
            arranged = place(round, plate, PartPlacement.arranged(round, plate, none, 30f, 60f, 2f));
            sameSize(size(base, 0, 5), size(arranged, 0, 5), "cylinder");
            require(arranged.geometryReport().boundaryEdges == 0, "cylinder: " + arranged.geometryReport().summary());
        }
    }

    private static Slicer.Config p1s() throws Exception {
        Slicer.Config config = new Slicer.Config();
        AppRecipeCheck.bundled("p1s-0.4-pla-basic.json").applyTo(config);
        return config;
    }

    private static MeshModel boxes(float[]... sizes) throws Exception {
        java.util.ArrayList<MeshModel> boxes = new java.util.ArrayList<>();
        for (float[] size : sizes) boxes.add(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", size[0], size[1], size[2]));
        return boxes.size() == 1 ? boxes.get(0) : MeshModel.combine("boxes", boxes, null, 256f);
    }

    private static String refusal(MeshModel model, Slicer.Config config) throws Exception {
        return String.join(" ", PreparationValidator.validate(model, config, AppRecipeCheck.bundled("p1s-0.4-pla-basic.json")).errors);
    }

    static void nothingIsPrintedInTheCornerThatThePrinterKeepsFree() throws Exception {
        Slicer.Config p1s = p1s(), other = p1s();
        other.printer = "Bambu Lab A1";
        other.nativeSettings.put("printer_model", "Bambu Lab A1");
        other.nativeSettings.remove(NoPrintArea.KEY);
        MeshModel tile = boxes(new float[]{240f, 240f, 2f});
        require(refusal(tile, p1s).contains("front left corner of the plate (18 × 28 mm)"), "a tile over the corner: " + refusal(tile, p1s));
        require(refusal(tile, other).isEmpty(), "on a printer without such a corner: " + refusal(tile, other));
        // Beside the corner on one side is enough, and so is a round one whose box alone reaches it.
        for (float[] fits : new float[][]{{219f, 250f, 2f}, {250f, 199f, 2f}}) require(refusal(boxes(fits), p1s).isEmpty(), fits[0] + " × " + fits[1] + ": " + refusal(boxes(fits), p1s));
        MeshModel round = ModelWorkbench.create(ModelWorkbench.Primitive.CYLINDER, "round", 240f, 240f, 2f);
        require(refusal(round, p1s).isEmpty(), "a round tile: " + refusal(round, p1s));
        // One that only has to stand further to the side does, and no further than that; so it does in the view.
        for (float[] moved : new float[][]{{235f, 250f, 5f, 18f, 3f}, {250f, 220f, 5f, 3f, 28f}}) {
            MeshModel wide = boxes(new float[]{moved[0], moved[1], moved[2]});
            require(refusal(wide, p1s).isEmpty(), moved[0] + " × " + moved[1] + ": " + refusal(wide, p1s));
            float[] shift = Slicer.shift(wide, p1s);
            AppFilesCheck.near(moved[3], wide.minX + shift[0], 0.01f, "its left side");
            AppFilesCheck.near(moved[4], wide.minY + shift[1], 0.01f, "its front side");
            Slicer.Result made = AppFilesCheck.slice(wide, p1s);
            require(GcodeSafetyValidator.inspect(made.gcode, p1s).isValid(), GcodeSafetyValidator.inspect(made.gcode, p1s).summary());
            AppFilesCheck.near(moved[3] + p1s.nozzle / 2f, made.pathBounds()[0], 0.05f, "its first line");
            AppFilesCheck.near(wide.minX, made.pathBounds()[0] - p1s.nozzle / 2f + ViewCamera.fileToModel(wide, shift)[0], 0.05f, "the line in the view");
        }
        float[] middle = Slicer.shift(round, p1s);
        AppFilesCheck.near(128f, (round.minX + round.maxX) / 2f + middle[0], 0.01f, "what fits in the middle stays there");
        try {
            Slicer.validate(tile, p1s);
            throw new AssertionError("a batch would slice it");
        } catch (IllegalArgumentException expected) { require(expected.getMessage().contains("keeps free"), expected.getMessage()); }
        // What gets into a file all the same is found there.
        MeshModel inside = boxes(new float[]{40f, 40f, 1f});
        p1s.layerHeight = p1s.firstLayerHeight = 0.2f;
        String gcode = AppFilesCheck.slice(inside, p1s).gcode;
        require(GcodeSafetyValidator.inspect(gcode, p1s).isValid(), GcodeSafetyValidator.inspect(gcode, p1s).summary());
        int first = gcode.indexOf("\nG1 X");
        String through = gcode.substring(0, first) + "\nG1 X10 Y10 E1 F1200" + gcode.substring(first);
        require(GcodeSafetyValidator.inspect(through, p1s).summary().contains("the printer keeps free at line"), GcodeSafetyValidator.inspect(through, p1s).summary());
        require(GcodeSafetyValidator.inspect(through, other).isValid(), GcodeSafetyValidator.inspect(through, other).summary());
        String travel = gcode.substring(0, first) + "\nG0 X10 Y10 F9000\nG0 X90 Y90" + gcode.substring(first);
        require(GcodeSafetyValidator.inspect(travel, p1s).isValid(), "the head may go there: " + GcodeSafetyValidator.inspect(travel, p1s).summary());
    }

    /** A kit of four large and eight small parts, in the one column that a ZIP of them opens as. */
    private static MeshModel kit() throws Exception {
        float[][] places = new float[12][];
        for (int part = 0; part < 12; part++) places[part] = part < 4 ? new float[]{0, 90, part * 68, part * 68 + 63, 0, 8} : new float[]{100, 150, (part - 4) * 40, (part - 4) * 40 + 35, 0, 8};
        return parts(places);
    }

    static void aKitThatIsTooLargeIsSpreadOverPlates() throws Exception {
        MeshModel kit = kit();
        Slicer.Config small = printer(180f);
        PreparationValidator.Report report = PreparationValidator.validate(kit, small, null);
        java.util.List<java.util.List<Integer>> plates = PartPlacement.plates(kit, 180f, 180f, 2f, NoPrintArea.NONE);
        int parts = 0, here = plates.get(0).size();
        java.util.HashSet<Integer> seen = new java.util.HashSet<>();
        for (java.util.List<Integer> plate : plates) { parts += plate.size(); seen.addAll(plate); }
        require(plates.size() == 2 && parts == 12 && seen.size() == 12, plates.toString());
        require(report.way == PlateRoom.Way.SPREAD && report.errors.get(0).endsWith(here + " of the 12 parts fit on this plate. The others need another plate."), report.message());
        for (java.util.List<Integer> plate : plates) {
            MeshModel laid = PartPlacement.laidOut(PlateParts.only("plate", kit, plate), 180f, 180f, 2f, NoPrintArea.NONE);
            PreparationValidator.Report own = PreparationValidator.validate(laid, small, null);
            require(own.errors.isEmpty() && laid.parts.length == plate.size(), own.message());
            require(!own.message().contains("run into each other"), own.message());
        }
        // Where they all fit that is said, and no "may".
        report = PreparationValidator.validate(kit, printer(256f), null);
        require(report.way == PlateRoom.Way.ARRANGE && report.errors.get(0).endsWith("Arranged, they fit."), report.message());
        // One that is as wide as the plate has one to itself; one that is wider is named.
        plates = PartPlacement.plates(parts(new float[]{0, 179, 0, 179, 0, 5}, new float[]{190, 200, 0, 10, 0, 5}), 180f, 180f, 2f, NoPrintArea.NONE);
        require(plates.size() == 2, plates.toString());
    }

    private static java.util.List<ProfileCatalog.Profile> printers() throws Exception {
        ArrayList<ProfileCatalog.Profile> printers = new ArrayList<>();
        for (String file : new String[]{"a1-mini-0.4-pla-basic.json", "a1-0.4-pla-basic.json", "p1s-0.4-pla-basic.json"}) printers.add(AppRecipeCheck.bundled(file));
        return printers;
    }

    /** One part that is too large is told from the kit it belongs to: printer, unit and size are its own. */
    static void thePartThatIsTooLargeIsTheOneToTalkAbout() throws Exception {
        java.util.List<ProfileCatalog.Profile> printers = printers();
        Slicer.Config small = printer(180f);
        float[][] places = new float[9][];
        for (int part = 0; part < 9; part++) places[part] = new float[]{0, 80, part * 75, part * 75 + 70, 0, 10};
        String[][] kits = {{"200", "60", "10", "“Part 10” is 200.0 × 60.0 × 10.0 mm and does not fit the A1 mini. It fits the A1 and the P1S. Without it the rest takes 3 plates."},
                {"100", "150", "190", "“Part 10” is 100.0 × 150.0 × 190.0 mm and does not fit the A1 mini. It fits the A1 and the P1S. Without it the rest takes 3 plates."},
                {"400", "300", "10", "“Part 10” is 400.0 × 300.0 × 10.0 mm and does not fit the A1 mini. Make it smaller, or split it in your CAD program. Without it the rest takes 3 plates."},
                {"20000", "9000", "500", "“Part 10” is 20000.0 × 9000.0 × 500.0 mm and does not fit the A1 mini. Its file may be in another unit, such as microns. Without it the rest takes 3 plates."}};
        for (String[] kit : kits) {
            float[][] all = java.util.Arrays.copyOf(places, 10);
            all[9] = new float[]{100, 100 + Float.parseFloat(kit[0]), 0, Float.parseFloat(kit[1]), 0, Float.parseFloat(kit[2])};
            PreparationValidator.Report report = PreparationValidator.validate(parts(all), small, printers.get(0), printers, 7);
            require(report.errors.get(0).equals(kit[3]), report.message());
            boolean elsewhere = kit[3].contains("It fits");
            // Nothing that would shrink the other parts.
            require(report.way == (elsewhere ? PlateRoom.Way.PRINTER : PlateRoom.Way.LEAVE_OUT) && report.room.other == (elsewhere ? PlateRoom.Way.LEAVE_OUT : PlateRoom.Way.NONE), report.way + ", " + report.room.other);
            require(report.room.rest.size() == 9 && !report.room.rest.contains(9) && report.room.left.toString().equals("[Part 10]") && report.room.poses.isEmpty(), report.room.rest + ", " + report.room.left);
        }
        // One that fits towards the corners can be turned by itself; two are named together.
        PlateRoom long_ = PlateRoom.of(parts(new float[]{0, 20, 0, 20, 0, 5}, new float[]{0, 200, 30, 40, 0, 5}), small, "A1 mini", printers, 7);
        require(long_.way == PlateRoom.Way.TURN && long_.poses.toString().startsWith("{1=") && long_.poses.get(1).turn == 45f && long_.turnWords().equals("Turn it by 45°") && long_.words.contains("Turned by 45° it fits. As it is it fits the A1 and the P1S. Without it the rest fits on this plate."), long_.words);
        PlateRoom two = PlateRoom.of(parts(new float[]{0, 20, 0, 20, 0, 5}, new float[]{0, 200, 30, 130, 0, 5}, new float[]{0, 200, 140, 240, 0, 5}), small, "A1 mini", printers, 7);
        require(two.way == PlateRoom.Way.PRINTER && two.words.equals("“Part 2” and “Part 3” do not fit the A1 mini. They fit the A1 and the P1S. Without them the rest fits on this plate."), two.words);
        // A kit that is in another unit as a whole is sized as a whole.
        PlateRoom microns = PlateRoom.of(parts(new float[]{0, 20000, 0, 20000, 0, 5000}, new float[]{30000, 60000, 0, 20000, 0, 5000}), small, "A1 mini", printers, 7);
        require(microns.way == PlateRoom.Way.MEASURE && microns.words.endsWith("such as microns. “Size by a measure” gives it the right size."), microns.words);
        // Parts that are stacked in their file are no taller than each of them.
        PlateRoom stack = PlateRoom.of(parts(new float[]{0, 50, 0, 50, 0, 100}, new float[]{0, 50, 0, 50, 100, 200}), small, "A1 mini", printers, 7);
        require(stack.way == PlateRoom.Way.ARRANGE && stack.words.endsWith("Arranged, they fit."), stack.words);
    }

    static void whatIsTooLongIsTurnedWhereThatHelps() throws Exception {
        java.util.List<ProfileCatalog.Profile> printers = printers();
        float[][] cases = {{180, 195, 16, 10, 45, 0}, {180, 230, 200, 10, 0, 0}, {180, 195, 16, 190, 0, 0}, {180, 250, 16, 10, 0, 0}, {180, 120, 20, 5, 0, 0}, {256, 300, 30, 5, 45, 0},
                // Too tall, it lies down, and is turned where that is not enough.
                {180, 30, 40, 200, 45, 1}, {256, 30, 40, 270, 45, 1}, {180, 20, 50, 200, 45, 1}, {180, 170, 150, 200, 0, 0},
                // A flat part is not stood on its edge.
                {180, 200, 60, 10, 0, 0}};
        for (float[] each : cases) {
            MeshModel bar = boxes(new float[]{each[1], each[2], each[3]});
            PlateRoom room = PlateRoom.of(bar, printer(each[0]), null, printers, 7);
            PlateRoom.Pose pose = room.poses.get(0);
            require((pose == null ? 0f : pose.turn) == each[4] && (pose != null && pose.lying()) == each[5] > 0 && (room.way == PlateRoom.Way.TURN) == (pose != null), java.util.Arrays.toString(each) + ": " + room.words);
            if (pose == null) continue;
            PreparationValidator.Report turned = PreparationValidator.validate(bar.transformed("bar", 1f, pose.turn, pose.tiltX, pose.tiltY), printer(each[0]), null, printers, 7);
            require(turned.errors.isEmpty(), turned.message());
        }
        // Not into the corner that a P1S keeps free: there another direction is taken, or none.
        Slicer.Config p1s = p1s();
        for (float[] each : new float[][]{{270, 12, 45}, {300, 30, 45}, {320, 20, 135}, {324, 14, 135}, {335, 20, 135}}) {
            MeshModel bar = boxes(new float[]{each[0], each[1], 5f});
            PlateRoom room = PlateRoom.of(bar, p1s, "P1S", printers, 7);
            require(room.way == PlateRoom.Way.TURN && room.poses.get(0).turn == each[2], each[0] + ": " + room.words);
            require(refusal(bar.transformed("bar", 1f, each[2], 0f, 0f), p1s).isEmpty(), each[0] + " by " + each[2]);
        }
        // Where the parts go on more plates anyway, the corner is no second complaint.
        float[][] places = new float[30][];
        for (int part = 0; part < 30; part++) places[part] = new float[]{0, 80, part * 75, part * 75 + 70, 0, 10};
        PreparationValidator.Report report = PreparationValidator.validate(parts(places), p1s, printers.get(2), printers, 7);
        require(report.way == PlateRoom.Way.SPREAD && report.errors.size() == 1, report.message());
    }

    /** Rails, arms and the sides of a frame come in pairs: each part that is too large is tried by itself. */
    static void everyPartThatIsTooLongIsTurned() throws Exception {
        java.util.List<ProfileCatalog.Profile> printers = printers();
        float[] left = {0, 300, 0, 20, 0, 10}, right = {0, 300, 30, 50, 0, 10}, foot = {0, 60, 60, 120, 0, 10}, base = {0, 400, 130, 430, 0, 10}, post = {70, 100, 60, 100, 0, 270};
        for (Slicer.Config config : new Slicer.Config[]{printer(256f), p1s()}) {
            MeshModel kit = parts(left, right, foot);
            PlateRoom room = PlateRoom.of(kit, config, "A1", printers, 7);
            require(room.way == PlateRoom.Way.TURN && room.other == PlateRoom.Way.LEAVE_OUT && room.turnWords().equals("Turn them by 45°")
                    && room.words.equals("“Part 1” and “Part 2” do not fit the A1. Turned by 45° they fit. Without them the rest fits on this plate."), room.words);
            MeshModel turned = PartPlacement.place(kit, "kit", 1f, 0f, 0f, 0f, PlateRoom.turned(kit, room.poses, new ArrayList<>()));
            fitOnTheirPlates(turned, config, 3);
        }
        // Only what fits no way at all has to go, and the others are turned with that step.
        MeshModel kit = parts(left, right, foot, base);
        PlateRoom some = PlateRoom.of(kit, printer(256f), "A1", printers, 7);
        require(some.way == PlateRoom.Way.LEAVE_OUT && some.left.toString().equals("[Part 4]") && some.rest.toString().equals("[0, 1, 2]")
                && some.words.equals("“Part 1”, “Part 2” and “Part 4” do not fit the A1. Turned by 45° “Part 1” and “Part 2” fit. Make “Part 4” smaller, or split it in your CAD program. Without “Part 4” the rest takes 3 plates."), some.words);
        fitOnTheirPlates(PlateRoom.staying(kit, some.poses, some.rest), printer(256f), 3);
        // A post among them lies down.
        kit = parts(left, foot, post);
        PlateRoom mixed = PlateRoom.of(kit, printer(256f), "A1", printers, 7);
        require(mixed.way == PlateRoom.Way.TURN && mixed.turnWords().equals("Turn them") && mixed.words.contains("Turned or laid down they fit."), mixed.words);
        fitOnTheirPlates(PartPlacement.place(kit, "kit", 1f, 0f, 0f, 0f, PlateRoom.turned(kit, mixed.poses, new ArrayList<>())), printer(256f), 3);
        // Added to a turn that a part has already.
        float[] before = {30f, 10f, 20f}, after = PartPlacement.then(before, new PlateRoom.Pose(45f, 90f, 0f));
        MeshModel bar = boxes(new float[]{50f, 20f, 10f}), one = bar.transformed("bar", 1f, before[0], before[1], before[2]).transformed("bar", 1f, 45f, 90f, 0f), both = bar.transformed("bar", 1f, after[0], after[1], after[2]);
        AppFilesCheck.near(one.maxX - one.minX, both.maxX - both.minX, 0.01f, "width");
        AppFilesCheck.near(one.maxY - one.minY, both.maxY - both.minY, 0.01f, "depth");
        AppFilesCheck.near(one.maxZ - one.minZ, both.maxZ - both.minZ, 0.01f, "height");
        require(PlateRoom.fitsTurned(boxes(new float[]{300f, 20f, 10f}), printer(256f)) && PlateRoom.fitsTurned(boxes(new float[]{30f, 40f, 270f}), printer(256f))
                && !PlateRoom.fitsTurned(boxes(new float[]{400f, 300f, 10f}), printer(256f)), "asked before a plate of its own is offered");
    }

    private static void fitOnTheirPlates(MeshModel kit, Slicer.Config config, int count) throws Exception {
        java.util.List<java.util.List<Integer>> plates = PlateRoom.plates(kit, config);
        int parts = 0;
        for (java.util.List<Integer> plate : plates) {
            MeshModel laid = PartPlacement.laidOut(PlateParts.only("plate", kit, plate), config.bedX, config.bedY, PreparationValidator.arrangeMargin(config), Slicer.noPrintArea(config));
            require(PreparationValidator.validate(laid, config, null).errors.isEmpty(), PreparationValidator.validate(laid, config, null).message());
            parts += laid.parts.length;
        }
        require(plates.size() == count && parts == kit.parts.length, plates.toString());
    }

    /** A project has so many plates and no more: what is left over is counted, and no way is offered that leads nowhere. */
    static void plateNumbersAreTheOnesThereAre() throws Exception {
        float[][] places = new float[48][];
        for (int part = 0; part < 48; part++) places[part] = new float[]{0, 80, part * 75, part * 75 + 70, 0, 10};
        MeshModel kit = parts(places);
        Object[][] cases = {{11, PlateRoom.Way.SPREAD, 0, "The others need 11 more plates."}, {7, PlateRoom.Way.SPREAD, 16, "The others need 11 more plates, and this project has room for 7. That leaves 16 parts over."},
                {1, PlateRoom.Way.SPREAD, 40, "and this project has room for one. That leaves 40 parts over."},
                {0, PlateRoom.Way.NONE, 44, "and this project has all the 8 it can have. In a project of its own there is room for more of them."}};
        for (Object[] each : cases) {
            PlateRoom room = PlateRoom.of(kit, printer(180f), "A1 mini", printers().subList(0, 1), (Integer) each[0]);
            require(room.way == each[1] && PlateRoom.over(room.plates, (Integer) each[0]) == (Integer) each[2] && room.words.contains("4 of the 48 parts fit on this plate. ") && room.words.endsWith((String) each[3]), room.way + ": " + room.words);
            require(PreparationValidator.validate(kit, printer(180f), null, printers().subList(0, 1), (Integer) each[0]).way == each[1], "the check before slicing");
        }
        places = java.util.Arrays.copyOf(places, 49);
        places[48] = new float[]{100, 500, 0, 300, 0, 10};
        PlateRoom base = PlateRoom.of(parts(places), printer(180f), "A1 mini", printers().subList(0, 1), 7);
        require(base.way == PlateRoom.Way.LEAVE_OUT && base.words.endsWith("Without it the rest takes 12 plates, and this project has room for 7."), base.words);
    }

    static void copiesStayOutOfThatCorner() throws Exception {
        Slicer.Config p1s = p1s();
        NoPrintArea corner = Slicer.noPrintArea(p1s);
        for (int[] tag : new int[][]{{58, 15}, {80, 8}}) {
            MeshModel one = boxes(new float[]{tag[0], tag[0], 2f});
            MeshModel most = ModelWorkbench.createArray("tag", one, tag[1], 256f, 256f, 250f, corner);
            require(most.parts.length == tag[1] && refusal(most, p1s).isEmpty(), tag[1] + " of " + tag[0] + " mm: " + refusal(most, p1s));
            try {
                ModelWorkbench.createArray("tag", one, tag[1] + 1, 256f, 256f, 250f, corner);
                throw new AssertionError("one more was made");
            } catch (java.io.IOException full) { require(full.getMessage().equals("The plate has room for " + tag[1] + ". Make " + tag[1] + " or fewer"), full.getMessage()); }
            require(ModelWorkbench.createArray("tag", one, tag[1] + 1, 256f, 256f, 250f).parts.length == tag[1] + 1, "on a plate without such a corner");
        }
        // What stands there all the same has a way on.
        PreparationValidator.Report report = PreparationValidator.validate(ModelWorkbench.createArray("tag", boxes(new float[]{58f, 58f, 2f}), 16, 256f, 256f, 250f), p1s, null);
        require(report.way == PlateRoom.Way.ARRANGE && report.errors.get(0).contains("arrange its parts"), report.message());
        report = PreparationValidator.validate(ModelWorkbench.createArray("tag", boxes(new float[]{80f, 80f, 2f}), 9, 256f, 256f, 250f), p1s, null);
        require(report.way == PlateRoom.Way.SPREAD && report.errors.get(0).contains("make it smaller. 8 of the 9 parts fit on this plate. The other one needs another plate."), report.message());
    }

    static void aFileAddedLaterKeepsItsName() throws Exception {
        MeshModel there = parts(new float[]{0, 20, 0, 20, 0, 20}), added = MeshModel.read("fins.stl", new ByteArrayInputStream(ModelWorkbench.toBinaryStl(parts(new float[]{0, 5, 0, 5, 0, 5}, new float[]{10, 15, 0, 5, 0, 5}))));
        MeshModel both = PlateParts.with("both", there, added, new float[]{30f, 0f, 0f});
        require(both.parts[1].name.equals("fins.stl · Solid 1") && both.parts[2].name.equals("fins.stl · Solid 2"), both.parts[1].name + ", " + both.parts[2].name);
    }

    static void arrangedPartsStayOutOfThatCorner() throws Exception {
        Slicer.Config p1s = p1s();
        // Three rows; the last one is short, so there is a free corner, but not the one at the front left.
        MeshModel plates = boxes(new float[]{120f, 75f, 2f}, new float[]{120f, 75f, 2f}, new float[]{120f, 75f, 2f}, new float[]{120f, 75f, 2f}, new float[]{120f, 75f, 2f});
        MeshModel plain = place(plates, UPRIGHT, PartPlacement.arranged(plates, UPRIGHT, new ArrayList<>(), 256f, 256f, 2f));
        MeshModel clear = place(plates, UPRIGHT, PartPlacement.arranged(plates, UPRIGHT, new ArrayList<>(), 256f, 256f, 2f, Slicer.noPrintArea(p1s)));
        require(refusal(plain, p1s).contains("arrange its parts") && refusal(clear, p1s).isEmpty(), refusal(plain, p1s) + " / " + refusal(clear, p1s));
        AppFilesCheck.near(plain.maxX - plain.minX, clear.maxX - clear.minX, 0.01f, "the same rows");
        AppFilesCheck.near(plain.maxY - plain.minY, clear.maxY - clear.minY, 0.01f, "the same rows");
    }

    static void twoWholeBoxesThatShareASideAreStillTwo() throws Exception {
        for (float[] other : new float[][]{{20, 40, 0, 20, 0, 20}, {0, 20, 0, 20, 20, 40}}) {
            MeshModel two = parts(new float[]{0, 20, 0, 20, 0, 20}, other);
            MeshModel arranged = place(two, UPRIGHT, PartPlacement.arranged(two, UPRIGHT, new ArrayList<>(), 180f, 180f, 2f));
            onBed(arranged, 0, 1);
            require(!arranged.partBounds(0).intersects(arranged.partBounds(1), 1.9f), "the boxes were left together");
        }
    }

    static void aPieceThatWasPulledOffIsArrangedByItself() throws Exception {
        MeshModel round = cylinder();
        ArrayList<MeshModel.PartTransform> pulled = new ArrayList<>(Arrays.asList(MeshModel.PartTransform.identity(), move(1, 0, 60, 0)));
        MeshModel arranged = place(round, UPRIGHT, PartPlacement.arranged(round, UPRIGHT, pulled, 180f, 180f, 2f));
        onBed(arranged, 1);
        for (int part : new int[]{0, 2, 3, 4}) require(!arranged.partBounds(1).intersects(arranged.partBounds(part), 0f), "the cap lies on part " + part);
        sameSize(new float[]{24, 40, 15}, new float[]{size(arranged, 2, 5)[0], size(arranged, 2, 5)[1], size(arranged, 2, 5)[2]}, "the rest");
    }

    static void whatCannotBeArrangedIsSaidInWords() throws Exception {
        String said = "";
        try { PartPlacement.arranged(parts(new float[]{0, 40, 0, 40, 0, 20}, new float[]{50, 80, 0, 178, 0, 5}), UPRIGHT, new ArrayList<>(), 180f, 180f, 2f); }
        catch (java.io.IOException refused) { said = refused.getMessage(); }
        require(said.contains("“Part 2” is 30 × 178 mm") && said.contains("176 × 176"), said);
        // A solid of many pieces beside another one: two things to arrange, whatever the numbers of the pieces.
        MeshModel peg = ModelWorkbench.create(ModelWorkbench.Primitive.CYLINDER, "peg", 30f, 30f, 10f);
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        ArrayList<MeshModel.Part> pieces = new ArrayList<>();
        for (float value : peg.vertices) vertices.add(value);
        for (int corner : peg.triangles) triangles.add(corner);
        for (int triangle = 0; triangle < peg.triangles.length / 3; triangle++) pieces.add(new MeshModel.Part("skin " + triangle, triangle, 1));
        AppFilesCheck.solid(vertices, triangles, 0, 20, 0, 20, 0, 20);
        pieces.add(new MeshModel.Part("box", peg.triangles.length / 3, 12));
        require(pieces.size() > 65, "more pieces than the planner has numbers: " + pieces.size());
        MeshModel source = MeshModel.generated("peg and box", vertices, triangles, pieces);
        MeshModel arranged = place(source, UPRIGHT, PartPlacement.arranged(source, UPRIGHT, new ArrayList<>(), 180f, 180f, 2f));
        AppFilesCheck.near(54f, arranged.maxX, 0.5f, "a peg and a box in a row");
        float[][] many = new float[70][];
        for (int part = 0; part < many.length; part++) many[part] = new float[]{part * 3f, part * 3f + 1f, 0, 1, 0, 1};
        try { PartPlacement.arranged(parts(many), UPRIGHT, new ArrayList<>(), 180f, 180f, 2f); said = ""; }
        catch (java.io.IOException refused) { said = refused.getMessage(); }
        require(said.contains("70 parts") && said.contains("64"), said);
    }

    static void oneMorePartStaysClearOfTheCornerThatIsKeptFree() throws Exception {
        NoPrintArea corner = NoPrintArea.parse(NoPrintArea.P1S);
        MeshModel tile = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "tile", 60, 60, 10), plate = tile;
        Slicer.Config p1s = printer(256f);
        p1s.nativeSettings.put(NoPrintArea.KEY, NoPrintArea.P1S);
        int placed = 1;
        for (float[] place; (place = PlateParts.room(plate, tile, 256f, 256f, corner)) != null; placed++) {
            plate = PlateParts.with("plate", plate, tile, place);
            Slicer.validate(plate, p1s);
        }
        require(placed >= 12 && placed < 16, placed + " tiles");
        // A strip that only fits the other way is turned.
        MeshModel wide = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "wide", 150, 170, 10), strip = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "strip", 160, 20, 10);
        float[] place = PlateParts.room(wide, strip, 180f, 180f, NoPrintArea.NONE);
        require(place != null && place[2] == 1f, "the strip was not turned");
        MeshModel both = PlateParts.with("both", wide, strip, place);
        require(both.maxX - both.minX < 180f && !both.partBounds(0).intersects(both.partBounds(1), 4.9f) && both.parts[1].name.equals("strip"), "beside it");
    }
}
