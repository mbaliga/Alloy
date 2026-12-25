package com.mbaliga.alloy;

import android.content.ContentResolver;
import android.net.Uri;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.charset.Charset;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** Files the app opens and saves, and settings it hands to the printer and the engines. test_app_files.py runs these one by one. */
public final class AppPrintCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppPrintCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    private static final String LONG_NAME = "Articulated crystal dragon - print in place - no supports needed (v2)";

    /** A binary STL whose bytes look like text here and there, as large ones do. */
    static void aBinaryStlIsNeverTakenForAnotherFormat() throws Exception {
        for (String header : new String[]{"solid made by a scanner", "ISO-10303-21; exported", "# scan\nv 1 2 3\nf 1 2 3\n"}) {
            MeshModel box = AppFilesCheck.box20();
            byte[] stl = ModelWorkbench.toBinaryStl(box);
            java.util.Arrays.fill(stl, 0, 80, (byte) ' ');
            byte[] text = header.getBytes("US-ASCII");
            System.arraycopy(text, 0, stl, 0, text.length);
            // Bytes that belong to no coordinate: the two after each triangle.
            stl[84 + 48] = '\n'; stl[84 + 49] = 'v';
            require(MeshModel.read("scan.stl", new ByteArrayInputStream(stl)).triangles.length == box.triangles.length, "read: " + header);
            require(ModelStore.materializeGenerated(AppFilesCheck.folder, stl).extension.equals(".stl"), "stored: " + header);
        }
    }

    static void aLongNameKeepsItsEnding() throws Exception {
        for (String ending : new String[]{".3mf", ".stl", ".OBJ", ".step"}) {
            String name = LONG_NAME + ending;
            for (int limit : new int[]{40, 64, 70}) {
                String shorter = FileNames.shortened(name, limit);
                require(shorter.length() <= limit && shorter.endsWith(ending), limit + ": " + shorter);
            }
            require(FileNames.shortened("part" + ending, 64).equals("part" + ending), "a short name changed");
        }
        // From the open dialog through the plate and a saved project, and back.
        File file = new File(AppFilesCheck.folder, "model");
        Files.write(file.toPath(), AppFilesCheck.zip("3D/3dmodel.model", AppFilesCheck.model(AppFilesCheck.box(1, 20, 20, 10), "<item objectid=\"1\"/>")));
        ArrayList<Uri> uris = new ArrayList<>(); ArrayList<String> names = new ArrayList<>();
        uris.add(Uri.fromFile(file)); names.add(LONG_NAME + ".3mf");
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        plates.add(new PlateStore.Plate(0, "Plate 1", uris, names, 1f, 0f, 0f, 0f, -1, new ArrayList<>(), false));
        PlateStore stored = new PlateStore(new MemoryPreferences());
        stored.save(plates.get(0));
        plates.set(0, stored.plateAt(0));
        PlateStore.Plate again = AppFilesCheck.archived(plates, null).plates.get(0);
        require(again.names.get(0).endsWith(".3mf"), again.names.get(0));
        require(BatchSliceJobController.loadPlate(new ContentResolver(), AppFilesCheck.folder, again, new Slicer.Config()).triangles.length == 36, "model of the saved project");
    }

    private static final Charset CP437 = Charset.forName("IBM437");

    static void zipNamesWithUmlautsFromWindowsOpen() throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes, CP437)) {
            zip.putNextEntry(new ZipEntry("Geh\u00e4use.stl"));
            zip.write(ModelWorkbench.toBinaryStl(AppFilesCheck.box20()));
            zip.closeEntry();
        }
        String found = ModelBundleExtractor.extract(AppFilesCheck.folder, new ByteArrayInputStream(bytes.toByteArray())).get(0).displayName;
        require(found.equals("Geh\u00e4use.stl"), found);
    }

    static void aFineModelIsNotDegenerate() throws Exception {
        // A closed ball of radius 1 mm: its smallest triangles are far below a square micron, and none is a line.
        int rows = 150, columns = 150;
        ArrayList<Float> vertices = new ArrayList<>(); ArrayList<Integer> triangles = new ArrayList<>();
        vertices.add(0f); vertices.add(0f); vertices.add(-1f);
        for (int row = 1; row < rows; row++) for (int column = 0; column < columns; column++) {
            double up = Math.PI * row / rows - Math.PI / 2, around = 2 * Math.PI * column / columns;
            vertices.add((float) (Math.cos(up) * Math.cos(around))); vertices.add((float) (Math.cos(up) * Math.sin(around))); vertices.add((float) Math.sin(up));
        }
        int top = vertices.size() / 3;
        vertices.add(0f); vertices.add(0f); vertices.add(1f);
        for (int column = 0; column < columns; column++) {
            int next = (column + 1) % columns;
            java.util.Collections.addAll(triangles, 0, 1 + next, 1 + column);
            for (int row = 0; row < rows - 2; row++) {
                int a = 1 + row * columns + column, b = 1 + row * columns + next;
                java.util.Collections.addAll(triangles, a, b, b + columns, a, b + columns, a + columns);
            }
            int last = 1 + (rows - 2) * columns;
            java.util.Collections.addAll(triangles, last + column, last + next, top);
        }
        MeshModel ball = MeshModel.generated("ball", vertices, triangles, null);
        MeshModel.GeometryReport before = ball.geometryReport();
        require(before.degenerateTriangles == 0 && before.boundaryEdges == 0, "degenerate " + before.degenerateTriangles + ", open " + before.boundaryEdges);
        require(ball.repair("ball").mesh.geometryReport().boundaryEdges == 0, "open after repair: " + ball.repair("ball").mesh.geometryReport().boundaryEdges);
    }

    static void aProjectOfLargeModelsSavesWithFewerUndoSteps() throws Exception {
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        ArrayList<ModelHistoryStore.HistoryEntry> steps = new ArrayList<>();
        for (int step = 0; step < 12; step++) {
            PlateStore.Plate plate = AppFilesCheck.plate(0, new ArrayList<>(), false, new File(AppFilesCheck.folder, step + ".stl"));
            steps.add(new ModelHistoryStore.HistoryEntry(plate, "Step " + step, 1000L + step));
            if (step == 11) plates.add(plate);
        }
        ArrayList<ModelHistoryStore.Timeline> history = new ArrayList<>();
        history.add(new ModelHistoryStore.Timeline(0, 11, steps));
        byte[] stl = ModelWorkbench.toBinaryStl(AppFilesCheck.box20());
        // 25 MB each, and no two the same.
        ProjectArchive.SourceProvider models = uri -> new java.io.SequenceInputStream(new ByteArrayInputStream(stl),
                new java.io.InputStream() {
                    final byte fill = (byte) uri.getPath().hashCode();
                    long left = 25L * 1024 * 1024 - stl.length;
                    @Override public int read() { return left-- > 0 ? fill & 0xff : -1; }
                    @Override public int read(byte[] to, int at, int size) {
                        if (left <= 0) return -1;
                        int count = (int) Math.min(left, size);
                        java.util.Arrays.fill(to, at, at + count, fill);
                        left -= count;
                        return count;
                    }
                });
        File file = new File(AppFilesCheck.folder, "large.alloy.zip");
        int dropped;
        try (java.io.OutputStream output = new java.io.FileOutputStream(file)) {
            dropped = ProjectArchive.write(output, 0, plates, new Slicer.Config(), models, null, null, history);
        }
        require(dropped > 0 && dropped < 11, "dropped " + dropped);
        try (java.io.InputStream input = new java.io.FileInputStream(file)) {
            ProjectArchive.ImportedProject opened = ProjectArchive.read(input, new File(AppFilesCheck.folder, "opened"));
            require(opened.plates.size() == 1 && opened.history.get(0).entries.size() == 12 - dropped, "steps " + opened.history.get(0).entries.size());
            require(opened.history.get(0).entries.get(11 - dropped).label.equals("Step 11"), "the newest step is gone");
        }
    }

    private static ProfileCatalog.Profile bundled() throws Exception {
        try (java.io.InputStream input = new java.io.FileInputStream(System.getProperty("profile"))) { return ProfileCatalog.load(input); }
    }

    /** A project with PLA, PETG and TPU loaded, whose objects are printed with the given ones. */
    private static BambuFilamentSlots threeFilaments(String objects) throws Exception {
        String settings = "{'version':'1.9','printer_settings_id':'Bambu Lab A1 mini 0.4 nozzle','printer_model':'Bambu Lab A1 mini','print_settings_id':'0.20mm Standard @BBL A1M',"
                + "'filament_settings_id':['PLA mine','PETG mine','TPU mine'],'filament_type':['PLA','PETG','TPU'],"
                + "'nozzle_temperature':['220','250','230'],'nozzle_temperature_initial_layer':['221','251','231'],"
                + "'hot_plate_temp':['60','75','35'],'hot_plate_temp_initial_layer':['60','75','35'],"
                + "'filament_max_volumetric_speed':['21','9.5','3.2'],'fan_min_speed':['60','20','100'],'fan_max_speed':['80','40','100'],"
                + "'machine_max_acceleration_x':['20000','20000','20000'],'layer_height':'0.2'}";
        File file = new File(AppFilesCheck.folder, "slots.3mf");
        Files.write(file.toPath(), AppFilesCheck.zip("3D/3dmodel.model", AppFilesCheck.model(AppFilesCheck.box(1, 20, 20, 10), "<item objectid=\"1\"/>"),
                "Metadata/project_settings.config", settings.replace('\'', '"'), "Metadata/model_settings.config", "<config>" + objects.replace('\'', '"') + "</config>"));
        return BambuFilamentSlots.read(file);
    }

    static void theFilamentThatIsUsedGivesTheRecipe() throws Exception {
        BambuFilamentSlots second = threeFilaments("<object id='1'><metadata key='extruder' value='2'/><part id='1' subtype='normal_part'><metadata key='name' value='box'/></part></object>");
        ProfileCatalog.Profile profile = ProfileCatalog.importBambu(bundled(), new byte[][]{second.settings});
        Slicer.Config config = new Slicer.Config();
        profile.applyTo(config);
        require(profile.material.equals("PETG"), profile.material);
        require(config.nozzleTemperature == 250f && config.firstLayerNozzleTemperature == 251f && config.bedTemperature == 75f, "temperatures " + config.nozzleTemperature + " " + config.bedTemperature);
        require(config.maxVolumetricSpeed == 9.5f && config.fanMaxPercent == 40f, "flow " + config.maxVolumetricSpeed + ", fan " + config.fanMaxPercent);
        require("9.5".equals(config.nativeSettings.get("filament_max_volumetric_speed")) && "20000,20000,20000".equals(config.nativeSettings.get("machine_max_acceleration_x")), "" + config.nativeSettings);
        require(second.note == null, "one filament needs no word: " + second.note);
    }

    static void severalFilamentsAreNamed() throws Exception {
        BambuFilamentSlots several = threeFilaments("<object id='1'><metadata key='extruder' value='1'/>"
                + "<part id='1' subtype='normal_part'><metadata key='extruder' value='3'/></part><part id='2' subtype='normal_part'/>"
                + "<part id='3' subtype='modifier_part'><metadata key='extruder' value='2'/></part></object>");
        require(several.note != null && several.note.contains("TPU mine, PLA mine") && !several.note.contains("PETG") && several.note.endsWith("for TPU mine."), several.note);
        ImportReview review = new ImportReview(null, null, new ArrayList<>(), several.note);
        require(!review.isEmpty() && review.message("mine").contains("TPU mine"), review.message("mine"));
        Slicer.Config config = new Slicer.Config();
        ProfileCatalog.importBambu(bundled(), new byte[][]{several.settings}).applyTo(config);
        require(config.nozzleTemperature == 230f, "nozzle " + config.nozzleTemperature);
        // A file that does not say prints with the first.
        ProfileCatalog.importBambu(bundled(), new byte[][]{threeFilaments("").settings}).applyTo(config);
        require(config.nozzleTemperature == 220f, "nozzle " + config.nozzleTemperature);
    }

    /** A post with a roof whose underside rises from 10 mm beside the post to 30 mm at its far end. */
    private static MeshModel slopedRoof(float start) throws Exception {
        ArrayList<Float> vertices = new ArrayList<>(); ArrayList<Integer> triangles = new ArrayList<>();
        AppFilesCheck.solid(vertices, triangles, 0, 5, 0, 30, 0, start + 25);
        int roof = vertices.size();
        AppFilesCheck.solid(vertices, triangles, 5, 60, 0, 30, start, start + 25);
        for (int corner = roof; corner < vertices.size(); corner += 3) if (vertices.get(corner) == 60f && vertices.get(corner + 2) == start) vertices.set(corner + 2, start + 20);
        return MeshModel.generated("roof", vertices, triangles, null);
    }

    static void supportFollowsASlopedOverhang() throws Exception {
        Slicer.Config config = new Slicer.Config();
        config.supports = true;
        for (float start : new float[]{10f, 0f}) {
            Slicer.Result result = AppFilesCheck.slice(slopedRoof(start), config);
            float left = config.bedX / 2 - 30;
            for (float x : new float[]{15, 30, 45, 58}) {
                float underside = start + (x - 5) / 55 * 20, highest = 0;
                for (Slicer.Layer layer : result.layers) for (Slicer.Segment line : layer.supportSegments)
                    if (line.a.x <= left + x && line.b.x >= left + x) highest = Math.max(highest, layer.z);
                require(highest > underside - 0.8f && highest < underside, "at " + x + " mm the roof is at " + underside + " and its support ends at " + highest);
            }
        }
    }

    static void infillRunsCrosswiseOnEveryOtherLayer() throws Exception {
        Slicer.Config config = new Slicer.Config();
        Slicer.Result result = AppFilesCheck.slice(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", 40f, 30f, 10f), config);
        int lines = 0;
        for (Slicer.Layer layer : result.layers) for (Slicer.Segment line : layer.segments) {
            if (layer.perimeterSegments.contains(line)) continue;
            float across = Math.abs(line.b.x - line.a.x), deep = Math.abs(line.b.y - line.a.y);
            require(layer.index % 2 == 0 ? deep < 0.001f && across > 30f : across < 0.001f && deep > 20f, "layer " + layer.index + ": " + across + " by " + deep);
            lines++;
        }
        require(lines > 200, "infill lines " + lines);
    }

    static void thePackageSaysWhereThePrintIs() throws Exception {
        ArrayList<Float> vertices = new ArrayList<>(); ArrayList<Integer> triangles = new ArrayList<>();
        AppFilesCheck.solid(vertices, triangles, -5, 25, 100, 120, 0, 2);
        MeshModel box = MeshModel.generated("box", vertices, triangles, null);
        Slicer.Config config = new Slicer.Config();
        Slicer.Result result = AppFilesCheck.slice(box, config);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        GcodePackageWriter.write(box, result, config, bytes);
        String plate = null;
        try (java.util.zip.ZipInputStream zip = new java.util.zip.ZipInputStream(new ByteArrayInputStream(bytes.toByteArray()))) {
            for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry())
                if (entry.getName().equals("Metadata/plate_1.json")) plate = new String(zip.readAllBytes(), "UTF-8");
        }
        org.json.JSONObject metadata = new org.json.JSONObject(plate);
        float[] printed = AppFilesCheck.extent(result.gcode, "Outer wall");
        for (org.json.JSONArray said : new org.json.JSONArray[]{metadata.getJSONArray("bbox_all"), metadata.getJSONArray("bbox_objects").getJSONObject(0).getJSONArray("bbox")})
            for (int side = 0; side < 4; side++) AppFilesCheck.near(printed[side], Float.parseFloat(String.valueOf(said.get(side))), 0.3f, "side " + side);
    }

    static void everyBundledProfilePassesTheSafetyCheck() throws Exception {
        File[] profiles = new File(System.getProperty("profile")).getParentFile().listFiles((folder, name) -> name.endsWith(".json"));
        int seen = 0;
        for (File profile : profiles) {
            Slicer.Config config = new Slicer.Config();
            try (java.io.InputStream input = new java.io.FileInputStream(profile)) {
                try { ProfileCatalog.load(input).applyTo(config); } catch (java.io.IOException other) { continue; }
            }
            seen++;
            config.supports = true;
            Slicer.Result result = AppFilesCheck.slice(slopedRoof(10f), config);
            require(GcodeSafetyValidator.inspect(result.gcode, config).isValid(), profile.getName() + ": " + GcodeSafetyValidator.inspect(result.gcode, config).errors);
            // The other engine puts its own start and end around the paths.
            File settings = new File(AppFilesCheck.folder, "config.ini");
            NativeSlicerEngine.writeConfig(config, settings);
            String start = null, end = null;
            for (String line : Files.readAllLines(settings.toPath())) {
                if (line.startsWith("machine_start_gcode = ")) start = line.substring(22).replace("\\n", "\n");
                if (line.startsWith("machine_end_gcode = ")) end = line.substring(20).replace("\\n", "\n");
            }
            String paths = result.gcode.substring(result.gcode.indexOf(";LAYER:0"), result.gcode.indexOf("G1 E-1.0"));
            GcodeSafetyValidator.Report report = GcodeSafetyValidator.inspect(start + "\n" + paths + end + "\n", config);
            require(report.isValid(), profile.getName() + " with the engine's start and end: " + report.errors);
        }
        require(seen >= 12, seen + " profiles");
    }
}
