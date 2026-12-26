package com.mbaliga.alloy;

import android.content.ContentResolver;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** One model gives one print, whichever way it reaches the slicer. test_app_files.py runs these one by one. */
public final class AppRouteCheck {
    /** Two triangles for each side of a box, by corner: bit 1 is x, bit 2 is y, bit 4 is z. */
    private static final int[] SIDES = {0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5};

    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppRouteCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    private static float corner(float[] box, int corner, int axis) { return box[axis + ((corner >> axis & 1) == 0 ? 0 : 3)]; }

    // ---- files that are easy to measure wrongly

    static String objPoints(float... box) {
        StringBuilder text = new StringBuilder();
        for (int corner = 0; corner < 8; corner++)
            text.append("v ").append(corner(box, corner, 0)).append(' ').append(corner(box, corner, 1)).append(' ').append(corner(box, corner, 2)).append('\n');
        return text.toString();
    }

    /** The sides from one number up to another, for the box whose first corner is the given one. */
    static String objSides(int first, int from, int to) {
        StringBuilder text = new StringBuilder();
        for (int side = from; side < to; side++) for (int half = 0; half < 2; half++) {
            text.append('f');
            for (int corner = 0; corner < 3; corner++) text.append(' ').append(SIDES[side * 6 + half * 3 + corner] + first);
            text.append('\n');
        }
        return text.toString();
    }

    private static byte[] bytes(String text) { return text.getBytes(StandardCharsets.UTF_8); }

    /** A binary STL of boxes, then one more facet for every three numbers of the points: all its corners in that one place. */
    static byte[] stl(float[][] boxes, float... points) {
        int count = boxes.length * 12 + points.length / 3;
        ByteBuffer file = ByteBuffer.allocate(84 + count * 50).order(ByteOrder.LITTLE_ENDIAN);
        file.position(80);
        file.putInt(count);
        for (int point = 0; point < points.length; point += 3) {
            file.position(file.position() + 12);
            for (int corner = 0; corner < 3; corner++) for (int axis = 0; axis < 3; axis++) file.putFloat(points[point + axis]);
            file.putShort((short) 0);
        }
        // Side by side in the file, so that the solids have to be sorted out again.
        for (int facet = 0; facet < 12; facet++) for (float[] box : boxes) {
            file.position(file.position() + 12);
            for (int corner = 0; corner < 3; corner++) for (int axis = 0; axis < 3; axis++) file.putFloat(corner(box, SIDES[facet * 3 + corner], axis));
            file.putShort((short) 0);
        }
        return file.array();
    }

    private static String points(float... box) {
        StringBuilder text = new StringBuilder();
        for (int corner = 0; corner < 8; corner++)
            text.append(String.format(Locale.US, "<vertex x=\"%s\" y=\"%s\" z=\"%s\"/>", corner(box, corner, 0), corner(box, corner, 1), corner(box, corner, 2)));
        return text.toString();
    }

    private static String sides(int first) {
        StringBuilder text = new StringBuilder();
        for (int at = 0; at < 36; at += 3)
            text.append(String.format(Locale.US, "<triangle v1=\"%d\" v2=\"%d\" v3=\"%d\"/>", SIDES[at] + first, SIDES[at + 1] + first, SIDES[at + 2] + first));
        return text.toString();
    }

    /** A 20 mm cube and a second volume in the same object that only steers the slicer. */
    static byte[] withHelper(String kind, float... box) throws Exception {
        return AppFilesCheck.zip("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                AppFilesCheck.model("<object id=\"1\" type=\"model\"><mesh><vertices>" + points(0, 0, 0, 20, 20, 20) + points(box) + "</vertices><triangles>"
                        + sides(0) + sides(8) + "</triangles></mesh></object>", "<item objectid=\"1\"/>"),
                "Metadata/Slic3r_PE_model.config", "<config><object id=\"1\"><volume firstid=\"0\" lastid=\"11\"><metadata type=\"volume\" key=\"name\" value=\"Cube\"/>"
                        + "<metadata type=\"volume\" key=\"volume_type\" value=\"ModelPart\"/></volume><volume firstid=\"12\" lastid=\"23\"><metadata type=\"volume\" key=\"name\" value=\"Helper\"/>"
                        + "<metadata type=\"volume\" key=\"volume_type\" value=\"" + kind + "\"/></volume></object></config>");
    }

    private static Map<String, byte[]> trickyFiles() throws Exception {
        Map<String, byte[]> files = new LinkedHashMap<>();
        files.put("blocker below and beside.3mf", withHelper("SupportBlocker", 5, 5, -5, 60, 15, 30));
        files.put("inside a plate-wide modifier.3mf", withHelper("ParameterModifier", -90, -90, 5, 110, 110, 15));
        files.put("spare point.obj", bytes(objPoints(0, 0, 0, 20, 20, 20) + "v 60 60 -30\n" + objSides(1, 0, 6)));
        files.put("empty facet at the origin.stl", stl(new float[][]{{40, 40, 30, 60, 60, 50}}, 0, 0, 0));
        files.put("two materials.obj", bytes(objPoints(0, 0, 0, 20, 20, 20) + "usemtl red\n" + objSides(1, 0, 3) + "usemtl blue\n" + objSides(1, 3, 6)));
        files.put("two solids mixed.stl", stl(new float[][]{{0, 0, 0, 20, 20, 20}, {30, 0, 0, 40, 10, 5}}));
        files.put("hollow.stl", stl(new float[][]{{0, 0, 0, 20, 20, 20}, {15, 5, 5, 5, 15, 15}}));
        files.put("mirrored copy.3mf", AppFilesCheck.zip("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                AppFilesCheck.model(AppFilesCheck.box(1, 20, 12, 10), "<item objectid=\"1\"/><item objectid=\"1\" transform=\"-1 0 0 0 1 0 0 0 1 60 0 3\"/>")));
        return files;
    }

    // ---- the ways to a print

    /** What the screen does: open the files, place them, hand the job over and slice what comes out at the other end. */
    private static String single(PlateStore.Plate plate, Slicer.Config config) throws Exception {
        ContentResolver resolver = new ContentResolver();
        ArrayList<MeshModel> files = new ArrayList<>();
        for (int index = 0; index < plate.uris.size(); index++)
            files.add(PlateModel.read(resolver, ModelStore.materialize(AppFilesCheck.folder, resolver, plate.uris.get(index), plate.names.get(index)), plate.names.get(index)));
        MeshModel source = PlateModel.together("Project", files, plate.names, plate.geometryRepairEnabled, plate.packingWidth);
        MeshModel shown = PartPlacement.place(source, "Project", plate.scale, plate.rotationDegrees, plate.tiltXDegrees, plate.tiltYDegrees, plate.partTransforms);
        String job = SliceRequestStore.newJobId();
        SliceRequestStore.write(AppFilesCheck.folder, job, shown, config, "Project");
        SliceRequestStore.Request request = SliceRequestStore.read(AppFilesCheck.folder, job);
        return new LegacyOfflineEngine().slice(request.model, request.config, null).gcode;
    }

    /** Slice all, with the plate as the job keeps it. */
    private static String batch(PlateStore.Plate plate, Slicer.Config config) throws Exception {
        String job = BatchSliceRequestStore.newJobId();
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        plates.add(plate);
        BatchSliceRequestStore.write(AppFilesCheck.folder, new ContentResolver(), job, plates, config, "batch");
        BatchSliceRequestStore.Request request = BatchSliceRequestStore.read(AppFilesCheck.folder, job);
        String[] made = {null};
        BatchSliceJobController.run(new ContentResolver(), AppFilesCheck.folder, request.plates, request.config, new LegacyOfflineEngine(),
                (result, done, total) -> made[0] = result.slice.gcode, null);
        return made[0];
    }

    private static Map<String, String> everyRoute(PlateStore.Plate plate, Slicer.Config config) throws Exception {
        Map<String, String> made = new LinkedHashMap<>();
        made.put("Slice", single(plate, config));
        made.put("Slice all", batch(plate, config));
        MemoryPreferences phone = new MemoryPreferences();
        new PlateStore(phone).save(plate);
        PlateStore.Plate again = new PlateStore(phone).plateAt(plate.index);
        made.put("opened again", single(again, config));
        made.put("opened again, Slice all", batch(again, config));
        ModelHistoryStore history = new ModelHistoryStore(new MemoryPreferences());
        history.resetDocument(plate.index, plate, "Open");
        history.append(plate.index, new PlateStore.Plate(plate.index, plate.name, plate.uris, plate.names, 1.5f, 20f, 0f, 0f, -1, new ArrayList<>(), false), "Scale");
        made.put("after Undo", single(history.undo(plate.index), config));
        ArrayList<File> shared = new ArrayList<>();
        for (int index = 0; index < plate.uris.size(); index++) {
            // Another app may hand a file over without its name.
            File file = new File(AppFilesCheck.folder, "download-" + index);
            Files.copy(new File(plate.uris.get(index).getPath()).toPath(), file.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            shared.add(file);
        }
        PlateStore.Plate received = AppFilesCheck.plate(plate.index, plate.partTransforms, plate.geometryRepairEnabled, shared.toArray(new File[0]));
        received = new PlateStore.Plate(plate.index, plate.name, received.uris, received.names, plate.scale, plate.rotationDegrees, plate.tiltXDegrees,
                plate.tiltYDegrees, -1, plate.partTransforms, plate.geometryRepairEnabled, plate.packingWidth);
        made.put("shared from another app", single(received, config));
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        plates.add(plate);
        ByteArrayOutputStream archive = new ByteArrayOutputStream();
        ProjectArchive.write(archive, 0, plates, config, AppFilesCheck.files(), null, null, new ArrayList<>());
        PlateStore.Plate unpacked = ProjectArchive.read(new ByteArrayInputStream(archive.toByteArray()), new File(AppFilesCheck.folder, "opened")).plates.get(0);
        made.put("from a project file", single(unpacked, config));
        made.put("from a project file, Slice all", batch(unpacked, config));
        return made;
    }

    private static final Pattern FIRST_LINE = Pattern.compile("G1 X[-\\d.]+ Y[-\\d.]+ E[\\d.]+");

    static float firstHeight(String gcode) {
        float height = 0f;
        for (String line : gcode.split("\n")) {
            Matcher lift = Pattern.compile("G[01] Z([\\d.]+).*").matcher(line);
            if (lift.matches()) height = Float.parseFloat(lift.group(1));
            if (FIRST_LINE.matcher(line).lookingAt()) return height;
        }
        throw new AssertionError("nothing is printed");
    }

    private static void same(String what, PlateStore.Plate plate, Slicer.Config config, float width, float height) throws Exception {
        String wanted = null;
        for (Map.Entry<String, String> made : everyRoute(plate, config).entrySet()) {
            String route = what + ", " + made.getKey();
            AppFilesCheck.near(config.firstLayerHeight, firstHeight(made.getValue()), 0.001f, route + ": height of the first line");
            GcodeSafetyValidator.Report safe = GcodeSafetyValidator.inspect(made.getValue(), config);
            require(safe.isValid(), route + ": " + safe.summary());
            if (wanted == null) wanted = made.getValue();
            else require(wanted.equals(made.getValue()), route + ": another print than Slice gives");
        }
        if (width <= 0f) return;
        float[] walls = AppFilesCheck.extent(wanted, "wall");
        AppFilesCheck.near(width, walls[2] - walls[0] + config.nozzle, 0.02f, what + ": printed width");
        AppFilesCheck.near(height, wanted.split(";LAYER:").length - 1, 0.5f, what + ": layers");
    }

    static void everyWayToTheSlicerGivesTheSamePrint() throws Exception {
        Slicer.Config config = new Slicer.Config();
        config.layerHeight = 0.25f;
        config.firstLayerHeight = 0.25f;
        float[][] sizes = {{20, 80}, {20, 80}, {20, 80}, {20, 80}, {20, 80}, {40, 80}, {20, 80}, {60, 52}};
        int at = 0;
        for (Map.Entry<String, byte[]> tricky : trickyFiles().entrySet()) {
            File file = new File(AppFilesCheck.folder, tricky.getKey().replace(' ', '-'));
            Files.write(file.toPath(), tricky.getValue());
            same(tricky.getKey(), AppFilesCheck.plate(0, new ArrayList<>(), false, file), config, sizes[at][0], sizes[at][1]);
            at++;
        }
        require(at == sizes.length, at + " files");
    }

    static void everyWayGivesTheSamePrintOfAChangedPlate() throws Exception {
        Slicer.Config config = new Slicer.Config();
        config.supports = true;
        ArrayList<File> files = new ArrayList<>();
        for (Map.Entry<String, byte[]> tricky : trickyFiles().entrySet()) {
            if (tricky.getKey().startsWith("mirrored") || tricky.getKey().startsWith("inside")) continue;
            File file = new File(AppFilesCheck.folder, tricky.getKey().replace(' ', '-'));
            Files.write(file.toPath(), tricky.getValue());
            files.add(file);
        }
        ArrayList<MeshModel.PartTransform> parts = new ArrayList<>();
        for (int part = 0; part < 3; part++) parts.add(MeshModel.PartTransform.identity());
        parts.set(1, new MeshModel.PartTransform(0.8f, 30f, 0f, 0f, 2f, 3f));
        for (boolean repair : new boolean[]{false, true}) {
            PlateStore.Plate plain = AppFilesCheck.plate(0, parts, repair, files.toArray(new File[0]));
            PlateStore.Plate plate = new PlateStore.Plate(0, "Plate", plain.uris, plain.names, 0.9f, 15f, 0f, 0f, -1, parts, repair, 120f);
            same("a changed plate, repair " + repair, plate, config, 0f, 0f);
        }
    }

    // ---- what counts as the model

    static void onlyWhatIsPrintedIsMeasured() throws Exception {
        for (Map.Entry<String, byte[]> tricky : trickyFiles().entrySet()) {
            MeshModel model = MeshModel.read(tricky.getKey(), new ByteArrayInputStream(tricky.getValue()));
            float[] box = {1e9f, 1e9f, 1e9f, -1e9f, -1e9f, -1e9f};
            for (int corner : model.triangles) for (int axis = 0; axis < 3; axis++) {
                box[axis] = Math.min(box[axis], model.vertices[corner * 3 + axis]);
                box[axis + 3] = Math.max(box[axis + 3], model.vertices[corner * 3 + axis]);
            }
            require(box[0] == model.minX && box[1] == model.minY && box[2] == model.minZ && box[3] == model.maxX && box[4] == model.maxY && box[5] == model.maxZ,
                    tricky.getKey() + ": measured by something that is not printed");
            boolean[] used = new boolean[model.vertices.length / 3];
            for (int corner : model.triangles) used[corner] = true;
            for (boolean point : used) require(point, tricky.getKey() + ": a spare point is kept");
            require(PreparationValidator.validate(PartPlacement.place(model, "x", 1f, 0f, 0f, 0f, new ArrayList<>()), new Slicer.Config(), null).errors.isEmpty(), tricky.getKey());
        }
    }

    static void anEmptyFacetAwayFromTheModelIsNoPart() throws Exception {
        MeshModel read = MeshModel.read("x.stl", new ByteArrayInputStream(stl(new float[][]{{40, 40, 30, 60, 60, 50}, {70, 40, 30, 80, 50, 40}}, 0, 0, 0, 200, 0, 0)));
        AppFilesCheck.size(read, 40, 20, 20);
        require(read.parts.length == 2 && read.triangles.length == 72, read.parts.length + " parts, " + read.triangles.length / 3 + " facets");
        // One that lies within the model is a fault of the mesh, which the inspector counts and the repair removes.
        read = MeshModel.read("x.stl", new ByteArrayInputStream(stl(new float[][]{{0, 0, 0, 20, 20, 20}}, 5, 5, 5)));
        require(read.geometryReport().degenerateTriangles == 1, "an empty facet within the model is no longer reported");
        MeshModel named = MeshModel.read("x.obj", new ByteArrayInputStream(bytes(objPoints(0, 0, 0, 20, 20, 20) + "v 60 60 -30\ng first\n" + objSides(1, 0, 3)
                + "g nothing\nf 9 9 9\ng second\n" + objSides(1, 3, 6))));
        AppFilesCheck.size(named, 20, 20, 20);
        require(named.parts.length == 2 && named.parts[1].name.equals("second") && named.parts[1].triangleStart == 6 && named.parts[1].triangleCount == 6, "parts");
    }

    static void aPrintThatStartsInTheAirIsRefused() throws Exception {
        Slicer.Config config = new Slicer.Config();
        String gcode = AppFilesCheck.slice(AppFilesCheck.box20(), config).gcode;
        require(GcodeSafetyValidator.inspect(gcode, config).isValid(), "an ordinary file");
        StringBuilder raised = new StringBuilder();
        for (String line : gcode.split("\n")) {
            Matcher lift = Pattern.compile("G1 Z([\\d.]+) (.*)").matcher(line);
            raised.append(lift.matches() ? String.format(Locale.US, "G1 Z%.3f %s", Float.parseFloat(lift.group(1)) + 5f, lift.group(2)) : line).append('\n');
        }
        String said = GcodeSafetyValidator.inspect(raised.toString(), config).summary();
        require(said.contains("starts printing in the air"), said);
        String missing = gcode.replaceFirst("(?s);LAYER:0\n.*?;LAYER:1\n", "");
        require(!missing.equals(gcode) && !GcodeSafetyValidator.inspect(missing, config).isValid(), "a file without its first layer passes");
        String lifted = gcode.replaceFirst(";LAYER:0\n", "G1 Z8 F600\nG0 X50 Y50 F9000\n;LAYER:0\n");
        require(GcodeSafetyValidator.inspect(lifted, config).isValid(), "a lift before the first line is refused");
    }

    /** A print with one more command after its last line, on a plate of 180 by 180 mm: refused with these words, or fine when there are none. */
    private static void after(String line, String words) throws Exception {
        String gcode = "M140 S60\nM104 S220\nM190 S60\nM109 S220\nG28\nG90\nM83\nG1 Z0.2 F600\nG1 X160 Y90 E1\n" + line + "\nG1 Z20 F600\nM104 S0\nM140 S0\n";
        String said = GcodeSafetyValidator.inspect(gcode, new Slicer.Config()).summary();
        require(words.isEmpty() ? said.startsWith("G-code passed") : said.contains(words), line + ": " + said);
    }

    static void aWholeTurnStaysOnThePlate() throws Exception {
        for (String line : new String[]{"G2 X160 Y90 I60 J0 E2", "G3 I60 J0 E2", "G3 I60 E2", "G2 I60", "G2 J95"}) after(line, "arc leaves");
        for (String line : new String[]{"G2 X160 Y90 I-60 J0 E2", "G3 I-60 E2", "G1 Z1\nG3 J15"}) after(line, "");
        // An arc without X and Y prints too: its plastic counts.
        after("G3 J5 E90", "far more plastic");
        after("G2 X150 Y90 E1", "arc radius");
        after("G2 X150 Y90 I-5 J0 R5 E1", "radius arcs");
        // The turn that lifts the nozzle beside the edge is how Bambu Studio leaves a finished line. A wide one, or one that prints, is none.
        after("G1 Z0.4\nG0 X186.9 Y90\nG2 Z0.8 I1.217 J0 P1 F60000", "");
        after("G0 X179.5 Y90\nG2 I1.217 J0 E1", "arc leaves");
        after("G1 Z0.4\nG0 X175 Y90\nG2 Z0.8 I12 J0 P1", "arc leaves");
    }

    /** G92 calls the place where the head is by another number; the head stays where it is. */
    static void theHeadIsFollowedThroughEveryCommand() throws Exception {
        after("G92 X0\nG1 X100 E2", "moves outside");
        after("G92 Y-50\nG1 Y50 E2", "moves outside");
        after("G1 Z10\nG92 Z100\nG1 Z5", "Z range");
        after("G1 Z10\nG92\nG1 Z-10.5\nG1 X-60 E2", "in the build plate");
        after("G1 Z-0.45\nG1 X100 E2", "in the build plate");
        after("G1 Z0\nG1 X100 E2", "in the build plate");
        after("G28\nG1 X100 Y90 E2", "in the build plate");
        after("M84\nG1 X100 E2", "before the G28");
        after("M18 X Y Z\nG28 X\nG1 X100 E2", "before the G28");
        after("M221 S900\nG1 X100 E10", "far more plastic");
        for (String line : new String[]{"G92 E0\nG1 X100 E2", "G92 X0 Y0\nG1 X-60 Y-30 E2", "G1 Z10\nG92 Z0\nG1 Z-9.8\nG1 X100 E2", "G92 X0\nG28 X\nG1 X100 E2", "M84 S600\nG1 X100 E2", "M84 E\nG1 X100 E2", "M84\nG28\nG1 Z0.2\nG1 X100 Y90 E2", "M221 S95\nG1 X100 E2", "G1 Z0.05\nG1 X100 E2"}) after(line, "");
        String file = "M140 S60\nM104 S220\nM190 S60\nM109 S220\nG28\nG90\nM83\nG1 Z0.2 F600\nG1 X60 Y90 E1\nG1 X160 Y90 E2\nG1 Z20 F600\nM104 S0\nM140 S0\n";
        for (String home : new String[]{"G28 X", "G28 X Y", "G28 Y0"})
            require(GcodeSafetyValidator.inspect(file.replace("G28", home), new Slicer.Config()).summary().contains("before the G28"), home + " leaves the height unknown");
        for (String home : new String[]{"G28", "G28 X\nG28 Z P0 T300", "G28 T145", "G28 W", "G28 X Y Z"})
            require(GcodeSafetyValidator.inspect(file.replace("G28", home), new Slicer.Config()).isValid(), home);
    }

    static void plasticStaysOutOfOneSpot() throws Exception {
        for (String line : new String[]{"G1 E500 F300", "G1 Z0.21 E500", "G1 E-2\nG1 E13", "G1 E6\nG1 E6", "G1 Z0.4 E4\nG1 E4\nG1 X160 Y90 E4", "G1 Z20\nG1 E101", "M82\nG92 E0\nG1 E11"}) after(line, "blob of plastic");
        for (String line : new String[]{"G1 E-0.8\nG1 X20 Y90 E1\nG1 E0.8", "G1 E9", "G1 E-60\nG1 E68", "G1 E8\nG1 X20 Y90 E2\nG1 E8", "G1 Z20\nG1 E50\nG1 E-1", "G1 X150 Y90 E-3\nG1 E12", "M82\nG92 E0\nG1 E-20\nG1 E0\nG1 E9"}) after(line, "");
        // Before the first line the nozzle is primed, and an A1 mini goes on flushing beside its plate between two filaments.
        String heat = "M140 S60\nM104 S220\nM190 S60\nM109 S220\nG28\nG90\nM83\n", lines = "G1 Z0.2 F600\nG1 X60 Y90 E1\nG1 X160 Y90 E2\n", end = "G1 Z20 F600\nM104 S0\nM140 S0\n";
        String flush = "G1 Z3\nG0 X-13.5 Y90\nG1 E-18\nG1 E23.7\nG1 E80\nG1 E-2\nG1 E2\nG0 X60 Y90\nG1 Z0.2\nG1 X160 Y90 E2\n";
        Slicer.Config mini = new Slicer.Config();
        mini.printer = "Bambu Lab A1 mini";
        for (String file : new String[]{heat + "G0 X5 Y5\nG1 Z0.3\nG1 E30\nG1 E-1\n" + lines + end, heat + lines + flush + end})
            require(GcodeSafetyValidator.inspect(file, mini).isValid(), file + GcodeSafetyValidator.inspect(file, mini).summary());
    }

    static void everyWayToWriteAMoveIsRead() throws Exception {
        for (String line : new String[]{"G1X260Y90E3", "G01 X260 Y90 E3", "g01x260y90e3", "G1 X260Y90 E3", "N7G1X260Y90E3", "G1.0 X260 Y90 E3", "G\t1 X260 E3"}) after(line, "moves outside");
        for (String line : new String[]{"G1,X260 Y90 E3", "X260 Y90 E3", "N4 Y260", "G1.5 X260", "G-1 X260", "T0:1", "M104 S1e3", "G1 X90 Y90 E1e1"}) after(line, "cannot be read");
        after("G20", "inches");
        after("M0104 S400", "above the printer's limit");
        after("M140S0\nG1X90Y90E1", "bed heater is off");
        // What Bambu Studio, OrcaSlicer and Klipper write that is no move.
        for (String line : new String[]{"G1X20Y90E3", "M1002 gcode_claim_action : 2", "M1002 judge_flag g29_before_print_flag", "G29.1 Z-0.02", "G2814 Z0.32", "M201.2 K1.0 L1.0 M1.0 N1.0",
                "T1000", "T?", "M620 S0A", "M622.1 S1", "M400 U1", "TIMELAPSE_TAKE_FRAME", "T1_LOAD", "MOVE_TO X260", "Z_TILT_ADJUST", "M117 E1 at X260", "N9", "G21"}) after(line, "");
    }

    static void aModelOnAPointIsRefusedBeforeItIsSliced() throws Exception {
        // A pyramid on its tip: the first layer would be one spot, too small for a line.
        String upsideDown = "v 10 10 0\nv 0 0 20\nv 20 0 20\nv 20 20 20\nv 0 20 20\nf 1 3 2\nf 1 4 3\nf 1 5 4\nf 1 2 5\nf 2 3 4 5\n";
        MeshModel model = MeshModel.read("tip.obj", new ByteArrayInputStream(bytes(upsideDown)));
        try {
            AppFilesCheck.slice(model, new Slicer.Config());
            throw new AssertionError("sliced with an empty first layer");
        } catch (IllegalArgumentException expected) { require(expected.getMessage().contains("flat side"), expected.getMessage()); }
        String said = "" + PreparationValidator.validate(model, new Slicer.Config(), null).errors;
        require(said.contains("flat side"), "the review before slicing does not say it: " + said);
        require(AppFilesCheck.slice(AppFilesCheck.box20(), new Slicer.Config()).layers.get(0).segments.size() > 0, "a box");
    }
}
