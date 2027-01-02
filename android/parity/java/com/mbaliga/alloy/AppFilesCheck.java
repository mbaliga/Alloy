package com.mbaliga.alloy;

import android.content.ContentResolver;
import android.net.Uri;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** Files the app reads and writes, on a desktop Java; test_app_files.py runs these one by one. */
public final class AppFilesCheck {
    private static final String CORE = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02";
    private static final String PRODUCTION = "http://schemas.microsoft.com/3dmanufacturing/production/2015/06";
    static File folder;

    public static void main(String[] args) throws Exception {
        folder = new File(args[1]);
        AppFilesCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    static void require(boolean condition, String message) { if (!condition) throw new AssertionError(message); }

    static void near(float expected, float actual, float tolerance, String what) {
        require(Math.abs(expected - actual) <= tolerance, what + ": expected " + expected + ", got " + actual);
    }

    // 3MF packages

    static String box(int id, float x, float y, float z) {
        StringBuilder text = new StringBuilder("<object id=\"" + id + "\" type=\"model\"><mesh><vertices>");
        for (int corner = 0; corner < 8; corner++)
            text.append("<vertex x=\"").append((corner & 1) * x).append("\" y=\"").append((corner >> 1 & 1) * y)
                    .append("\" z=\"").append((corner >> 2) * z).append("\"/>");
        text.append("</vertices><triangles>");
        int[][] faces = {{0, 2, 3}, {0, 3, 1}, {4, 5, 7}, {4, 7, 6}, {0, 1, 5}, {0, 5, 4}, {2, 6, 7}, {2, 7, 3}, {0, 4, 6}, {0, 6, 2}, {1, 3, 7}, {1, 7, 5}};
        for (int[] face : faces)
            text.append("<triangle v1=\"").append(face[0]).append("\" v2=\"").append(face[1]).append("\" v3=\"").append(face[2]).append("\"/>");
        return text.append("</triangles></mesh></object>").toString();
    }

    static String model(String objects, String build) {
        return "<?xml version=\"1.0\"?><model unit=\"millimeter\" xmlns=\"" + CORE + "\" xmlns:p=\"" + PRODUCTION + "\" requiredextensions=\"p\"><resources>"
                + objects + "</resources><build>" + build + "</build></model>";
    }

    static String relationships(String target) {
        return "<?xml version=\"1.0\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Target=\""
                + target + "\" Id=\"rel0\" Type=\"http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel\"/></Relationships>";
    }

    /** Name and text by turns; a name that ends in a slash is a folder. */
    static byte[] zip(String... entries) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (int index = 0; index < entries.length; index += 2) {
                zip.putNextEntry(new ZipEntry(entries[index]));
                zip.write(entries[index + 1].getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        return bytes.toByteArray();
    }

    static MeshModel read3mf(String... entries) throws IOException { return MeshModel.read("model.3mf", new ByteArrayInputStream(zip(entries))); }

    static void size(MeshModel model, float x, float y, float z) {
        near(x, model.maxX - model.minX, 0.001f, "width");
        near(y, model.maxY - model.minY, 0.001f, "depth");
        near(z, model.maxZ - model.minZ, 0.001f, "height");
    }

    static void unplacedObjectKeepsItsHeight() throws Exception {
        size(read3mf("_rels/.rels", relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                model(box(1, 30, 20, 10), "<item objectid=\"1\"/>")), 30, 20, 10);
    }

    static void unplacedComponentKeepsItsHeight() throws Exception {
        size(read3mf("_rels/.rels", relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                model(box(1, 30, 20, 10) + "<object id=\"2\" type=\"model\"><components><component objectid=\"1\"/></components></object>",
                        "<item objectid=\"2\" transform=\"1 0 0 0 1 0 0 0 1 5 5 0\"/>")), 30, 20, 10);
    }

    static void extraFilesInThePackageAreLeftAlone() throws Exception {
        size(read3mf("[Content_Types].xml", "<Types/>", "_rels/", "", "_rels/.rels", relationships("/3D/3dmodel.model"), "3D/", "",
                "3D/3dmodel.model", model(box(1, 30, 20, 10), "<item objectid=\"1\"/>"),
                "Auxiliaries/Model Pictures/photo.webp", "x", "Auxiliaries/.thumbnails/small.png", "x", "docProps/core.xml", "<a/>",
                "docProps/app.xml", "<a/>", "Secret/keep.bin", "x"), 30, 20, 10);
    }

    static void rootModelMayHaveAnyName() throws Exception {
        size(read3mf("_rels/.rels", relationships("/3D/part one.model"), "3D/part one.model",
                model(box(1, 30, 20, 10), "<item objectid=\"1\"/>")), 30, 20, 10);
    }

    /** The standard compares names without their capitals, lets a space be written as %20, and allows UTF-16. */
    static void namesAndTextsInAPackageMayBeWrittenInEveryWayTheStandardAllows() throws Exception {
        String box = model(box(1, 30, 20, 10), "<item objectid=\"1\"/>");
        String[][] names = {{"/3D/my%20part.model", "3D/my part.model"}, {"/3D/my part.model", "3D/my%20part.model"}, {"/3D/3DModel.Model", "3D/3dmodel.model"},
                {"/3D/a.model", "3D/A.MODEL"}, {"/3D/gr%C3%BCn.model", "3D/grün.model"}, {"/3D/100%.model", "3D/100%.model"}, {"/3D/a+b%20c.model", "3D/a+b c.model"}};
        for (String[] name : names) size(read3mf("_rels/.rels", relationships(name[0]), name[1], box), 30, 20, 10);
        size(read3mf("_rels/.RELS", relationships("/3D/one.model"), "3D/one.model", box, "3D/two.model", box), 30, 20, 10);
        size(read3mf("3D/3DMODEL.model", box, "3D/other.model", box), 30, 20, 10);
        String assembly = model("<object id=\"1\" type=\"model\"><components><component p:path=\"/3D/objects/My%20Box.model\" objectid=\"1\"/></components></object>",
                "<item objectid=\"1\"/>");
        size(read3mf("_rels/.rels", relationships("/3D/3dmodel.model"), "3D/3dmodel.model", assembly, "3D/Objects/my box.model", model(box(1, 30, 20, 10), "")), 30, 20, 10);
        // Two names that differ in their capitals alone are kept apart when the file asks for one of them exactly.
        size(read3mf("_rels/.rels", relationships("/3D/a.model"), "3D/A.model", model(box(1, 5, 5, 5), "<item objectid=\"1\"/>"), "3D/a.model", box), 30, 20, 10);
        for (String coding : new String[]{"UTF-8", "UTF-16", "UTF-16LE", "UTF-16BE"}) for (String mark : new String[]{"", "\uFEFF"}) {
            if (coding.equals("UTF-16") && !mark.isEmpty()) continue; // It writes its own.
            String said = coding.startsWith("UTF-16") ? "UTF-16" : "UTF-8";
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
                for (String[] file : new String[][]{{"_rels/.rels", relationships("/3D/3dmodel.model")}, {"3D/3dmodel.model", box}}) {
                    zip.putNextEntry(new ZipEntry(file[0]));
                    zip.write((mark + file[1].replace("version=\"1.0\"", "version=\"1.0\" encoding=\"" + said + "\"")).getBytes(coding));
                    zip.closeEntry();
                }
            }
            size(MeshModel.read("model.3mf", new ByteArrayInputStream(bytes.toByteArray())), 30, 20, 10);
        }
    }

    static void linesMayEndAsTheyDidOnAnOldMac() throws Exception {
        String text = "solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 2\nendloop\nendfacet\nendsolid t\n";
        for (String end : new String[]{"\n", "\r\n", "\r"})
            size(MeshModel.read("t.stl", new ByteArrayInputStream(text.replace("\n", end).getBytes(StandardCharsets.UTF_8))), 1, 1, 2);
        try {
            MeshModel.read("t.stl", new ByteArrayInputStream(text.replace("0 1 2", "0 1 x").replace("\n", "\r\n").getBytes(StandardCharsets.UTF_8)));
            throw new AssertionError("x is no number");
        } catch (IOException expected) { require(expected.getMessage().contains("line 6"), expected.getMessage()); }
    }

    /** STL and OBJ name no unit: a model saved in metres needs 1,000 times, and a statue is printed at a twelfth. */
    static void aModelCanBeScaledFromMetresAndFromAStatue() throws Exception {
        String metres = "v 0 0 0\nv 0.05 0 0\nv 0 0.05 0\nv 0 0 0.03\nf 1 3 2\nf 1 2 4\nf 2 3 4\nf 1 4 3\n";
        MeshModel small = MeshModel.read("m.obj", new ByteArrayInputStream(metres.getBytes(StandardCharsets.UTF_8)));
        size(small.transformed("m", 30f / (small.maxZ - small.minZ), 0f), 50, 50, 30);
        String statue = metres.replace("0.05", "600").replace("0.03", "1800");
        MeshModel tall = MeshModel.read("s.obj", new ByteArrayInputStream(statue.getBytes(StandardCharsets.UTF_8)));
        size(tall.transformed("s", 150f / 1800f, 0f), 50, 50, 150);
        for (float scale : new float[]{MeshModel.MIN_MODEL_SCALE, MeshModel.MAX_MODEL_SCALE}) small.transformed("m", scale, 0f);
        for (float scale : new float[]{0f, -1f, MeshModel.MIN_MODEL_SCALE / 2f, MeshModel.MAX_MODEL_SCALE * 2f, Float.NaN})
            try {
                small.transformed("m", scale, 0f);
                throw new AssertionError("scale " + scale);
            } catch (IOException expected) { require(expected.getMessage().contains("scale"), expected.getMessage()); }
        require(MeshModel.SCALE_RANGE.equals(FieldValues.text(MeshModel.MIN_MODEL_SCALE * 100f, 3) + "% to " + String.format(java.util.Locale.US, "%,.0f", MeshModel.MAX_MODEL_SCALE * 100f) + "%"),
                "the range in words: " + MeshModel.SCALE_RANGE);
        require(FieldValues.size(0.05f).equals("0.05") && FieldValues.size(37.4f).equals("37.4") && FieldValues.size(20f).equals("20.0"), "sizes in words");
    }

    static void objectNumbersMayRepeatInOtherFiles() throws Exception {
        String root = model("<object id=\"1\" type=\"model\"><components><component p:path=\"/3D/Objects/a.model\" objectid=\"1\"/></components></object>"
                        + "<object id=\"2\" type=\"model\"><components><component p:path=\"/3D/Objects/b.model\" objectid=\"1\"/></components></object>",
                "<item objectid=\"1\"/><item objectid=\"2\" transform=\"1 0 0 0 1 0 0 0 1 40 0 0\"/>");
        MeshModel read = read3mf("_rels/.rels", relationships("/3D/3dmodel.model"), "3D/3dmodel.model", root,
                "3D/Objects/a.model", model(box(1, 10, 10, 10), ""), "3D/Objects/b.model", model(box(1, 20, 20, 25), ""));
        require(read.triangles.length == 24 * 3, "both boxes, each once: " + read.triangles.length / 3 + " triangles");
        size(read, 60, 20, 25);
    }

    static void unsafeNamesAreStillRefused() throws Exception {
        try {
            read3mf("_rels/.rels", relationships("/3D/3dmodel.model"), "../escape.txt", "x", "3D/3dmodel.model", model(box(1, 30, 20, 10), "<item objectid=\"1\"/>"));
        } catch (IOException expected) {
            require(String.valueOf(expected.getMessage()).contains("unsafe"), expected.getMessage());
            return;
        }
        throw new AssertionError("a path that leaves the package was accepted");
    }

    // Slice requests

    /** Two boxes that share corners inside each box, with their triangles interleaved. */
    static MeshModel twoBoxes() throws IOException {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        MeshModel one = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "one", 20f, 20f, 10f);
        for (int copy = 0; copy < 2; copy++)
            for (int index = 0; index < one.vertices.length; index++) vertices.add(one.vertices[index] + (index % 3 == 0 ? copy * 40f : 0f));
        for (int index = 0; index < one.triangles.length; index += 3)
            for (int copy = 0; copy < 2; copy++)
                for (int corner = 0; corner < 3; corner++) triangles.add(one.triangles[index + corner] + copy * one.vertices.length / 3);
        return MeshModel.generated("two", vertices, triangles, null);
    }

    static void requestsReopenWithSharedCorners() throws Exception {
        for (MeshModel model : new MeshModel[]{ModelWorkbench.create(ModelWorkbench.Primitive.CYLINDER, "peg", 20f, 20f, 12f), twoBoxes(),
                ModelWorkbench.createShowcase()}) {
            String job = SliceRequestStore.newJobId();
            String hash = SliceRequestStore.write(folder, job, model, new Slicer.Config(), "model");
            SliceRequestStore.Request request = SliceRequestStore.read(folder, job);
            require(hash.equals(request.modelSha256), "the model is another one after reading it back");
            require(request.model.triangles.length == model.triangles.length, "triangles were lost");
            near(model.maxZ, request.model.maxZ, 0f, "height");
        }
    }

    static void cancelledRequestLeavesNothing() throws Exception {
        String job = SliceRequestStore.newJobId();
        MeshModel model = twoBoxes();
        Thread.currentThread().interrupt();
        boolean stopped = false;
        try { SliceRequestStore.write(folder, job, model, new Slicer.Config(), "model"); }
        catch (java.util.concurrent.CancellationException expected) { stopped = true; }
        Thread.interrupted();
        require(stopped, "writing went on after Cancel");
        require(!SliceRequestStore.jobDirectory(folder, job).exists(), "a half-written request stayed behind");
    }

    // Offline engine

    static float[] extent(String gcode, String wanted) {
        float[] box = {Float.MAX_VALUE, Float.MAX_VALUE, -Float.MAX_VALUE, -Float.MAX_VALUE};
        Pattern move = Pattern.compile("G([01]) X([\\d.]+) Y([\\d.]+)(?: E([\\d.]+))?.*");
        float x = 0, y = 0;
        String type = "";
        for (String line : gcode.split("\n")) {
            if (line.startsWith(";TYPE:")) type = line.substring(6);
            Matcher found = move.matcher(line);
            if (!found.matches()) continue;
            float toX = Float.parseFloat(found.group(2)), toY = Float.parseFloat(found.group(3));
            if (found.group(4) != null && type.contains(wanted)) {
                box[0] = Math.min(box[0], Math.min(x, toX)); box[1] = Math.min(box[1], Math.min(y, toY));
                box[2] = Math.max(box[2], Math.max(x, toX)); box[3] = Math.max(box[3], Math.max(y, toY));
            }
            x = toX; y = toY;
        }
        return box;
    }

    static Slicer.Result slice(MeshModel model, Slicer.Config config) throws Exception { return new Slicer().slice(model, config, null); }

    static MeshModel box20() throws IOException { return ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", 20f, 20f, 10f); }

    static void printedSizeIsTheModelSize() throws Exception {
        Slicer.Config config = new Slicer.Config();
        float[] centre = extent(slice(box20(), config).gcode, "wall");
        // The middle of the outer line, plus half a line on either side.
        near(20f, centre[2] - centre[0] + config.nozzle, 0.02f, "printed width");
        near(20f, centre[3] - centre[1] + config.nozzle, 0.02f, "printed depth");
    }

    static void anyWhitespaceMayFollowTheWordVertex() throws Exception {
        String text = "solid t\nfacet normal 0 0 1\nouter loop\nvertex\t0\t0\t0\n\tVERTEX \t1 0 0\nvertex 0 1\t2\nvertexes 9 9 9\nendloop\nendfacet\nendsolid t\n";
        MeshModel read = MeshModel.read("tabs.stl", new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
        require(read.triangles.length == 3 && read.maxX == 1f && read.maxY == 1f && read.maxZ == 2f, read.triangles.length + " corners up to " + read.maxZ);
    }

    static void perimeterCountIsFollowed() throws Exception {
        Slicer.Config config = new Slicer.Config();
        config.infill = 0f; config.topLayers = 0; config.bottomLayers = 0;
        config.perimeters = 1;
        float one = slice(box20(), config).filamentMm;
        config.perimeters = 3;
        float three = slice(box20(), config).filamentMm;
        // Three lines, each shorter than the one outside it.
        require(three > one * 2.6f && three < one * 3f, "one wall takes " + one + " mm of filament, three take " + three);
    }

    /** A 10 mm post under a 30 mm plate. */
    static MeshModel shelf(float ledge) throws IOException {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        solid(vertices, triangles, 10, 20, 10, 20, 0, ledge);
        solid(vertices, triangles, 0, 30, 0, 30, ledge, ledge + 4);
        return MeshModel.generated("shelf", vertices, triangles, null);
    }

    static void solid(ArrayList<Float> vertices, ArrayList<Integer> triangles, float x0, float x1, float y0, float y1, float z0, float z1) {
        int first = vertices.size() / 3;
        for (int corner = 0; corner < 8; corner++) {
            vertices.add((corner & 1) == 0 ? x0 : x1); vertices.add((corner >> 1 & 1) == 0 ? y0 : y1); vertices.add(corner >> 2 == 0 ? z0 : z1);
        }
        int[] faces = {0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5};
        for (int corner : faces) triangles.add(first + corner);
    }

    /** Printed length per layer, whatever it is for. */
    static ArrayList<Float> lengths(Slicer.Result result) {
        ArrayList<Float> lengths = new ArrayList<>();
        for (Slicer.Layer layer : result.layers) {
            float sum = 0;
            for (Slicer.Segment segment : layer.segments) sum += (float) Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y);
            lengths.add(sum);
        }
        return lengths;
    }

    static void ledgeOnALayerPlaneIsNotCrossedByStrayPaths() throws Exception {
        Slicer.Config config = new Slicer.Config();
        config.infill = 0f; config.topLayers = 0; config.bottomLayers = 0;
        config.layerHeight = config.firstLayerHeight = 0.25f;
        // Layers are cut at 0.125, 0.375 and so on, so this underside lies in the cut of layer 41.
        ArrayList<Float> lengths = lengths(slice(shelf(10.125f), config));
        float post = lengths.get(10), plate = lengths.get(lengths.size() - 5);
        for (int layer = 1; layer < lengths.size() - 1; layer++) {
            float length = lengths.get(layer);
            require(Math.abs(length - post) < 0.5f || Math.abs(length - plate) < 0.5f,
                    "layer " + (layer + 1) + " prints " + length + " mm; the post takes " + post + " and the plate " + plate);
        }
    }

    static void supportStaysOutOfTheModel() throws Exception {
        Slicer.Config config = new Slicer.Config();
        config.supports = true;
        Slicer.Result result = slice(shelf(10f), config);
        Pattern move = Pattern.compile("G([01]) X([\\d.]+) Y([\\d.]+)(?: E([\\d.]+))?.*");
        float x = 0, y = 0, z = 0;
        String type = "";
        int support = 0;
        float middleX = 0, middleY = 0;
        float[] all = extent(result.gcode, "wall");
        middleX = (all[0] + all[2]) / 2; middleY = (all[1] + all[3]) / 2;
        for (String line : result.gcode.split("\n")) {
            if (line.startsWith(";TYPE:")) type = line.substring(6).toLowerCase(java.util.Locale.US);
            Matcher found = move.matcher(line);
            if (!found.matches()) continue;
            float toX = Float.parseFloat(found.group(2)), toY = Float.parseFloat(found.group(3));
            if (found.group(4) != null && type.contains("support")) {
                support++;
                for (int step = 0; step <= 20; step++) {
                    float atX = x + (toX - x) * step / 20f, atY = y + (toY - y) * step / 20f;
                    require(Math.abs(atX - middleX) > 5f || Math.abs(atY - middleY) > 5f, "support runs through the post: " + line);
                }
            }
            x = toX; y = toY;
        }
        require(support > 100, "there is support under the plate");
    }

    // Projects

    static File modelFile(String name, float width) throws IOException {
        File file = new File(folder, name);
        Files.write(file.toPath(), ModelWorkbench.toBinaryStl(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", width, 20f, 10f)));
        return file;
    }

    static PlateStore.Plate plate(int index, ArrayList<MeshModel.PartTransform> parts, boolean repair, File... files) {
        ArrayList<Uri> uris = new ArrayList<>();
        ArrayList<String> names = new ArrayList<>();
        for (File file : files) { uris.add(Uri.fromFile(file)); names.add(file.getName()); }
        return new PlateStore.Plate(index, "Plate " + (index + 1), uris, names, 1f, 0f, 0f, 0f, -1, parts, repair);
    }

    static ArrayList<MeshModel.PartTransform> parts(int count, float at) {
        ArrayList<MeshModel.PartTransform> parts = new ArrayList<>();
        for (int index = 0; index < count; index++) parts.add(new MeshModel.PartTransform(1.0123f, 33.123f, 1.234f, 2.345f, at + index, 12.345f));
        return parts;
    }

    static ProjectArchive.SourceProvider files() { return uri -> new java.io.FileInputStream(uri.getPath()); }

    static ProjectArchive.ImportedProject archived(ArrayList<PlateStore.Plate> plates, ArrayList<ModelHistoryStore.Timeline> history) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        ProjectArchive.write(bytes, 0, plates, new Slicer.Config(), files(), null, null, history);
        return ProjectArchive.read(new ByteArrayInputStream(bytes.toByteArray()), new File(folder, "opened"));
    }

    static ArrayList<ModelHistoryStore.Timeline> longHistory(File file, ArrayList<PlateStore.Plate> plates) {
        ArrayList<ModelHistoryStore.Timeline> history = new ArrayList<>();
        for (int plate = 0; plate < 4; plate++) {
            ArrayList<ModelHistoryStore.HistoryEntry> entries = new ArrayList<>();
            for (int step = 0; step < 32; step++) entries.add(new ModelHistoryStore.HistoryEntry(plate(plate, parts(32, step), false, file), "Step " + step, 1000L + step));
            history.add(new ModelHistoryStore.Timeline(plate, 31, entries));
            plates.add(plate(plate, parts(32, 31), false, file));
        }
        return history;
    }

    static void savedProjectsWithLongHistoryOpenAgain() throws Exception {
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        ArrayList<ModelHistoryStore.Timeline> history = longHistory(modelFile("box.stl", 20f), plates);
        ProjectArchive.ImportedProject opened = archived(plates, history);
        require(opened.plates.size() == 4, "plates");
        require(opened.plates.get(3).partTransforms.size() == 32, "parts");
        for (ModelHistoryStore.Timeline timeline : opened.history) {
            ArrayList<ModelHistoryStore.HistoryEntry> entries = timeline.entries;
            require("Step 31".equals(entries.get(entries.size() - 1).label), "the newest steps are the ones kept");
            require(timeline.cursor == entries.size() - 1, "the plate is still at its newest step");
        }
    }

    static void sameModelTwiceOnAPlateOpensAgain() throws Exception {
        File file = modelFile("box.stl", 20f);
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        plates.add(plate(0, new ArrayList<>(), false, file, file));
        require(archived(plates, null).plates.get(0).uris.size() == 2, "both copies come back");
    }

    static void aProjectThatWasUnpackedAndPackedAgainOpens() throws Exception {
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        plates.add(plate(0, new ArrayList<>(), false, modelFile("box.stl", 20f)));
        ByteArrayOutputStream bytes = new ByteArrayOutputStream(), again = new ByteArrayOutputStream();
        ProjectArchive.write(bytes, 0, plates, new Slicer.Config(), files(), null, null, null);
        try (java.util.zip.ZipInputStream from = new java.util.zip.ZipInputStream(new ByteArrayInputStream(bytes.toByteArray())); ZipOutputStream to = new ZipOutputStream(again)) {
            for (String extra : new String[]{"models/", "alloy/", ".DS_Store", "__MACOSX/", "__MACOSX/models/._0001.stl"}) {
                to.putNextEntry(new ZipEntry(extra));
                if (!extra.endsWith("/")) to.write(7);
                to.closeEntry();
            }
            byte[] buffer = new byte[4096];
            for (ZipEntry entry; (entry = from.getNextEntry()) != null; to.closeEntry()) {
                to.putNextEntry(new ZipEntry(entry.getName()));
                for (int read; (read = from.read(buffer)) > 0; ) to.write(buffer, 0, read);
            }
        }
        require(ProjectArchive.read(new ByteArrayInputStream(again.toByteArray()), new File(folder, "opened")).plates.size() == 1, "one plate");
    }

    static void repairReachesEveryPlate() throws Exception {
        File file = new File(folder, "twice.stl");
        // One box written twice over: repair drops the second copy of every triangle.
        MeshModel box = box20();
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        for (float value : box.vertices) vertices.add(value);
        for (int copy = 0; copy < 2; copy++) for (int value : box.triangles) triangles.add(value);
        Files.write(file.toPath(), ModelWorkbench.toBinaryStl(MeshModel.generated("twice", vertices, triangles, null)));
        String job = BatchSliceRequestStore.newJobId();
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        plates.add(plate(0, new ArrayList<>(), true, file));
        plates.add(plate(1, new ArrayList<>(), false, file));
        BatchSliceRequestStore.write(folder, new ContentResolver(), job, plates, new Slicer.Config(), "plates");
        ArrayList<PlateStore.Plate> read = BatchSliceRequestStore.read(folder, job).plates;
        require(read.get(0).geometryRepairEnabled && !read.get(1).geometryRepairEnabled, "the repair choice is lost on the way to the slicer");
        int repaired = BatchSliceJobController.loadPlate(new ContentResolver(), folder, read.get(0)).triangles.length;
        int raw = BatchSliceJobController.loadPlate(new ContentResolver(), folder, read.get(1)).triangles.length;
        require(repaired * 2 == raw, "repaired " + repaired / 3 + " triangles, as saved " + raw / 3);
    }

    // ZIP files from a Mac

    static void macCompanionFilesAreSkipped() throws Exception {
        String stl = new String(ModelWorkbench.toBinaryStl(box20()), StandardCharsets.ISO_8859_1);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (String[] entry : new String[][]{{"parts/lid.stl", stl}, {"__MACOSX/parts/._lid.stl", "junk"}, {"parts/._base.stl", "junk"}, {"parts/base.stl", stl}}) {
                zip.putNextEntry(new ZipEntry(entry[0])); zip.write(entry[1].getBytes(StandardCharsets.ISO_8859_1)); zip.closeEntry();
            }
        }
        ArrayList<ModelBundleExtractor.Extracted> found = ModelBundleExtractor.extract(folder, new ByteArrayInputStream(bytes.toByteArray()));
        require(found.size() == 2, "two models, got " + found.size());
        for (ModelBundleExtractor.Extracted model : found) require(!model.displayName.contains("._"), model.displayName);
    }

    /** Run with a small heap: the file is refused with a reason before the memory runs out. */
    static void hugeModelIsRefusedWithItsLimit() throws Exception {
        int triangles = 900_000;
        java.io.InputStream stream = new java.io.InputStream() {
            private long at;
            private final long length = 84L + triangles * 50L;
            @Override public int read() {
                if (at >= length) return -1;
                long here = at++;
                if (here < 80) return ' ';
                if (here < 84) return triangles >>> (int) (here - 80) * 8 & 0xff;
                // Any value will do, as long as it is a small number.
                return here % 4 == 1 ? (int) (here * 7 % 251) : 0;
            }
        };
        try { MeshModel.read("big.stl", stream); }
        catch (IOException expected) {
            require(expected.getMessage().contains("900,000") && expected.getMessage().toLowerCase(java.util.Locale.US).contains("too large"), expected.getMessage());
            return;
        }
        throw new AssertionError("900,000 triangles were read into a small heap");
    }
}
