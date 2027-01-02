package com.mbaliga.alloy;

import java.io.BufferedWriter;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;

/** What the 3D view shows, where it looks from and what it says, without a screen. test_app_files.py runs these one by one. */
public final class AppViewCheck {
    private static final int WIDTH = 1080, HEIGHT = 1600;

    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppViewCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }
    private static void near(float wanted, float found, float room, String what) { AppFilesCheck.near(wanted, found, room, what); }

    private static ViewCamera.Subject subject(boolean topDown) {
        ViewCamera.Subject subject = new ViewCamera.Subject();
        subject.width = WIDTH;
        subject.height = HEIGHT;
        subject.centerX = 40f;
        subject.centerY = -25f;
        subject.centerZ = subject.lookAtZ = 12f;
        subject.topDown = topDown;
        if (topDown) { subject.paths = new float[]{100f, 60f, 160f, 80f}; subject.pathZ = 4f; }
        return subject;
    }

    private static float[] spot(ViewCamera camera, ViewCamera.Subject subject, float x, float y, float z) {
        return ViewCamera.onScreen(camera.matrix(subject), WIDTH, HEIGHT, x, y, z);
    }

    /** A part whose file has it far from the middle of the plate and above it, as most files do. */
    private static MeshModel farAway() throws IOException { return Box.of(-130f, -100f, 210f, 230f, 7f, 12f); }

    static void thePathsLieOnTheModel() throws Exception {
        MeshModel model = farAway();
        Slicer.Config config = new Slicer.Config();
        Slicer.Result result = AppFilesCheck.slice(model, config);
        float[] move = ViewCamera.fileToModel(model, Slicer.shift(model, config));
        // Without the lines laid beside the part before it starts.
        ArrayList<Slicer.Layer> upper = new ArrayList<>(result.layers.subList(3, result.layers.size()));
        float[] box = ViewCamera.bounds(upper);
        near(-130f, box[0] + move[0], 0.5f, "left side of the paths");
        near(-100f, box[2] + move[0], 0.5f, "right side of the paths");
        near(210f, box[1] + move[1], 0.5f, "front of the paths");
        near(230f, box[3] + move[1], 0.5f, "back of the paths");
        near(12f, result.layers.get(result.layers.size() - 1).z + move[2], 0.2f, "top of the paths");
    }

    static void fromAboveTheWholePathIsInTheMiddle() throws Exception {
        ViewCamera camera = new ViewCamera();
        ViewCamera.Subject subject = subject(true);
        for (float[] box : new float[][]{{100f, 60f, 160f, 80f}, {0f, 0f, 256f, 256f}, {-300f, -20f, -290f, 200f}, {5f, 5f, 6f, 6f}}) {
            subject.paths = box;
            float[] low = spot(camera, subject, box[0], box[1], subject.pathZ), high = spot(camera, subject, box[2], box[3], subject.pathZ);
            near(WIDTH / 2f, (low[0] + high[0]) / 2f, 1f, "middle, left to right");
            near(HEIGHT / 2f, (low[1] + high[1]) / 2f, 1f, "middle, top to bottom");
            require(low[0] >= 0f && high[0] <= WIDTH && high[1] >= 0f && low[1] <= HEIGHT, "part of the path is off the screen");
            require(low[1] > high[1] && low[0] < high[0], "seen from above, the back of the plate is at the top");
        }
    }

    static void fromAboveAPinchZooms() throws Exception {
        ViewCamera camera = new ViewCamera();
        ViewCamera.Subject subject = subject(true);
        float before = spot(camera, subject, 160f, 70f, 4f)[0] - spot(camera, subject, 100f, 70f, 4f)[0];
        camera.zoomBy(2f);
        float after = spot(camera, subject, 160f, 70f, 4f)[0] - spot(camera, subject, 100f, 70f, 4f)[0];
        near(2f, after / before, 0.01f, "width after a pinch to twice the size");
        camera.zoomBy(100f);
        near(ViewCamera.MAX_ZOOM, camera.zoom(), 0f, "largest zoom");
        camera.zoomBy(Float.NaN);
        near(ViewCamera.MAX_ZOOM, camera.zoom(), 0f, "zoom after a bad pinch");
    }

    static void whatIsUnderTheFingersGoesWithThem() throws Exception {
        for (boolean above : new boolean[]{false, true}) for (float yaw : new float[]{-0.55f, 0.78f, 2.4f, -3f}) for (float pitch : new float[]{-0.8f, 0f, 0.55f, 1.3f}) {
            ViewCamera camera = new ViewCamera();
            camera.look(yaw, pitch);
            camera.zoomBy(1.7f);
            ViewCamera.Subject subject = subject(above);
            float x = above ? 130f : 40f, y = above ? 70f : -25f, z = above ? 4f : 12f;
            float[] before = spot(camera, subject, x, y, z);
            camera.pan(subject, 90f, -50f);
            float[] after = spot(camera, subject, x, y, z);
            String from = (above ? "above" : "yaw " + yaw + " pitch " + pitch) + ", ";
            near(90f, after[0] - before[0], 3f, from + "to the right");
            near(-50f, after[1] - before[1], 3f, from + "up");
        }
    }

    static void theViewLooksAtItsSubject() throws Exception {
        ViewCamera camera = new ViewCamera();
        ViewCamera.Subject subject = subject(false);
        float[] middle = spot(camera, subject, 40f, -25f, 12f);
        near(WIDTH / 2f, middle[0], 0.5f, "across");
        near(HEIGHT / 2f, middle[1], 0.5f, "down");
        require(spot(camera, subject, 40f, -25f, 30f)[1] < middle[1], "higher parts belong higher on the screen");
        camera.orbit(300f, 200f);
        camera.pan(subject, 40f, 40f);
        camera.fit();
        near(WIDTH / 2f, spot(camera, subject, 40f, -25f, 12f)[0], 0.5f, "across after Fit");
        require(ViewCamera.onScreen(camera.matrix(subject), WIDTH, HEIGHT, 1e5f, 1e5f, 1e5f) == null
                || ViewCamera.onScreen(camera.matrix(subject), WIDTH, HEIGHT, -1e5f, -1e5f, -1e5f) == null, "a point behind the camera is not on the screen");
    }

    static void aTapOnASharpScreenIsATap() throws Exception {
        // Android's 8 dp are 28 pixels at 3.5 pixels each.
        require(!ViewCamera.isDrag(14f, 12f, 28), "a finger that trembled selects nothing");
        require(ViewCamera.isDrag(25f, 20f, 28), "a drag still turns the view");
    }

    static void aModelThatFitsIsNotGreyWhereverItsFileHasIt() throws Exception {
        require(ViewCamera.fits(farAway(), 180f, 180f, 180f), "a part beside the plate in its own file");
        require(!ViewCamera.fits(Box.of(0f, 190f, 0f, 10f, 0f, 10f), 180f, 180f, 180f), "too wide");
        require(!ViewCamera.fits(Box.of(0f, 10f, 0f, 10f, 0f, 181f), 180f, 180f, 180f), "too high");
    }

    static void everyLayerHasTheHeightItIsPrintedAt() throws Exception {
        Slicer.Config config = new Slicer.Config();
        config.firstLayerHeight = 0.28f;
        config.layerHeight = 0.16f;
        Slicer.Result made = AppFilesCheck.slice(AppFilesCheck.box20(), config);
        File job = new File(AppFilesCheck.folder, "job");
        require(job.mkdirs(), "folder");
        SliceResultStore.write(job, made);
        Slicer.Result read = SliceResultStore.read(job, config);
        require(read.layers.size() == made.layers.size(), read.layers.size() + " layers of " + made.layers.size());
        for (int layer = 0; layer < read.layers.size(); layer++)
            near(0.28f + layer * 0.16f, read.layers.get(layer).z, 0.002f, "height of layer " + (layer + 1));
        require(ViewWords.layer(read, 9).startsWith("Layer 10 of " + read.layers.size() + "  ·  1.72 mm"), ViewWords.layer(read, 9));
        require(ViewWords.previewEnd(read).isEmpty(), ViewWords.previewEnd(read));
    }

    private static Slicer.Result parse(String gcode) throws IOException {
        File file = new File(AppFilesCheck.folder, "test.gcode");
        Files.write(file.toPath(), gcode.getBytes(StandardCharsets.UTF_8));
        return NativeSlicerEngine.parseGcode(file, new Slicer.Config());
    }

    static void theHeightOfALayerComesFromItsMoves() throws Exception {
        // Orca names the height after the layer change, hops between lines, and purges at a height of its own first.
        String start = "G90\nM83\nM104 S220\nG28\nG1 Z0.8 F600\nG1 X5 Y5\nG1 X60 Y5 E5\n", end = "M104 S0\nM140 S0\n";
        Slicer.Result orca = parse(start + ";LAYER_CHANGE\n;Z:0.2\nG1 Z.6\nG1 X20 Y20\nG1 Z.2\nG1 X30 Y20 E.4\nG1 X30 Y30 E.4\nG1 Z.6\nG1 X20 Y30\nG1 Z.2\nG1 X20 Y20 E.4\n"
                + ";LAYER_CHANGE\n;Z:0.44\nG1 X21 Y21\nG1 Z.44\nG1 X30 Y21 E.4\n;LAYER_CHANGE\n;Z:0.6\nG91\nG1 Z.16\nG90\nG1 X20 Y21 E.4\n" + end);
        require(orca.layers.size() == 3, orca.layers.size() + " layers");
        near(0.2f, orca.layers.get(0).z, 0.001f, "first layer");
        near(0.44f, orca.layers.get(1).z, 0.001f, "second layer");
        near(0.6f, orca.layers.get(2).z, 0.001f, "third layer, reached with a relative move");
    }

    static void aPreviewThatIsCutShortSaysSo() throws Exception {
        File job = new File(AppFilesCheck.folder, "job");
        require(job.mkdirs(), "folder");
        StringBuilder start = new StringBuilder("G90\nM83\nM140 S60\nM104 S220\nM190 S60\nM109 S220\nG28\n");
        File gcode = new File(job, "result.gcode");
        int layers = 14, lines = 80_000;
        try (BufferedWriter out = Files.newBufferedWriter(gcode.toPath())) {
            out.write(start.toString());
            for (int layer = 0; layer < layers; layer++) {
                out.write(";LAYER:" + layer + "\nG1 Z" + (layer + 1) * 0.2f + "\n");
                for (int line = 0; line < lines; line++) out.write(line % 2 == 0 ? "G1 X9 Y9 E.01\n" : "G1 X10 Y9 E.01\n");
            }
            out.write("G1 Z20\nM104 S0\nM140 S0\n");
        }
        Files.write(new File(job, "result.json").toPath(), "{\"engine_id\":\"alloy-offline\",\"warnings\":0}".getBytes(StandardCharsets.UTF_8));
        Slicer.Result read = SliceResultStore.read(job, new Slicer.Config());
        require(read.layers.size() == layers, read.layers.size() + " layers");
        require(read.previewLayers == 12, "whole layers " + read.previewLayers);
        require(ViewWords.layer(read, 13).endsWith("the picture stops after layer 12, the file is complete"), ViewWords.layer(read, 13));
        require(NativeSlicerEngine.withEngineVerification(read, true).previewLayers == 12, "lost with the engine's mark");
    }

    /** Turning the view reads the same lines again; only another layer, or a model that was moved, makes new ones. */
    static void theLinesOfALayerAreMadeOnce() throws Exception {
        Slicer.Result result = AppFilesCheck.slice(AppFilesCheck.box20(), new Slicer.Config());
        LayerLines lines = new LayerLines(80_000);
        Slicer.Layer first = result.layers.get(0), second = result.layers.get(1);
        java.nio.FloatBuffer made = lines.of(first, new float[]{0, 0, 0});
        int ends = made.limit() / LayerLines.STRIDE;
        require(ends == 2 * first.segments.size(), ends + " ends of " + first.segments.size() + " lines");
        require(lines.of(first, new float[]{0, 0, 0}) == made, "made again for the same picture");
        java.nio.FloatBuffer moved = lines.of(first, new float[]{5, 0, 0});
        require(moved != made, "the model moved and its paths did not");
        near(made.get(0) + 5, moved.get(0), .001f, "where they lie now");
        require(lines.of(second, new float[]{5, 0, 0}) != moved, "another layer with the lines of the first");
        require(new LayerLines(3).of(first, new float[3]).limit() / LayerLines.STRIDE <= 3 * 2 * 3, "more lines than are allowed");
    }

    static void theViewIsDescribedInWords() throws Exception {
        MeshModel box = AppFilesCheck.box20();
        Slicer.Result result = AppFilesCheck.slice(box, new Slicer.Config());
        require(ViewWords.description(null, null, -1, false).contains("No model"), "empty");
        require(ViewWords.description(box, null, -1, false).equals("3D view of box, 20 by 20 by 10 millimetres."), ViewWords.description(box, null, -1, false));
        String above = ViewWords.description(box, result, 2, true);
        require(above.contains("Seen from above: layer 3 of " + result.layers.size() + ", 0.60 millimetres"), above);
    }

    /** One box by its sides. */
    private static final class Box {
        static MeshModel of(float x0, float x1, float y0, float y1, float z0, float z1) throws IOException {
            ArrayList<Float> vertices = new ArrayList<>();
            ArrayList<Integer> triangles = new ArrayList<>();
            AppFilesCheck.solid(vertices, triangles, x0, x1, y0, y1, z0, z1);
            ArrayList<MeshModel.Part> parts = new ArrayList<>();
            parts.add(new MeshModel.Part("box", 0, triangles.size() / 3));
            return MeshModel.generated("box", vertices, triangles, parts);
        }
    }

    static void thePictureInAFileShowsTheSideOnScreen() throws Exception {
        ViewCamera camera = new ViewCamera();
        ViewCamera.Subject subject = subject(false);
        // So far away that nothing is larger for being near: then the picture and the screen differ in size only.
        subject.distance = 5_000f;
        for (float[] side : new float[][]{{-0.55f, 0.55f}, {0f, 0f}, {2.4f, -0.9f}, {-3f, 1.2f}}) {
            camera.look(side[0], side[1]);
            float[] middle = spot(camera, subject, subject.centerX, subject.centerY, subject.centerZ);
            for (float[] point : new float[][]{{9f, 0f, 0f}, {0f, 9f, 0f}, {0f, 0f, 9f}, {-4f, 7f, 3f}}) {
                float[] there = spot(camera, subject, subject.centerX + point[0], subject.centerY + point[1], subject.centerZ + point[2]);
                float[] seen = ViewCamera.seenFrom(camera.yaw(), camera.pitch(), point[0], point[1], point[2]);
                float size = HEIGHT / 2f / (5_000f * (float) Math.tan(Math.toRadians(subject.fieldOfView) / 2d));
                near(there[0] - middle[0], seen[0] * size, 0.05f, "to the right");
                near(middle[1] - there[1], seen[1] * size, 0.05f, "up");
                ViewCamera.Subject close = subject(false);
                float depth = spot(camera, close, close.centerX + point[0], close.centerY + point[1], close.centerZ + point[2])[2]
                        - spot(camera, close, close.centerX, close.centerY, close.centerZ)[2];
                if (Math.abs(seen[2]) > 1f) require(seen[2] > 0f == depth < 0f, "nearer to the eye");
            }
        }
    }

    /** A ball of this many rings, with points of their own for each triangle or shared ones. */
    private static MeshModel ball(float middle, float radius, int rings, boolean shared, String name) throws IOException {
        int around = rings * 2;
        ArrayList<Float> points = new ArrayList<>();
        ArrayList<Integer> faces = new ArrayList<>();
        for (int ring = 0; ring <= rings; ring++) for (int step = 0; step < around; step++) {
            double up = Math.PI * ring / rings, turn = 2 * Math.PI * step / around;
            points.add(middle + radius * (float) (Math.sin(up) * Math.cos(turn)));
            points.add(middle + radius * (float) (Math.sin(up) * Math.sin(turn)));
            points.add(radius - radius * (float) Math.cos(up));
        }
        for (int ring = 0; ring < rings; ring++) for (int step = 0; step < around; step++) {
            int a = ring * around + step, b = ring * around + (step + 1) % around, c = a + around, d = b + around;
            if (ring > 0) { faces.add(a); faces.add(b); faces.add(d); }
            if (ring < rings - 1) { faces.add(a); faces.add(d); faces.add(c); }
        }
        MeshModel made = MeshModel.generated(name, points, faces, null);
        return shared ? made : PlateModel.forEngine(made);
    }

    private static double area(MeshModel model) {
        double sum = 0;
        for (int corner = 0; corner < model.triangles.length; corner += 3) {
            float[] v = model.vertices;
            int a = model.triangles[corner] * 3, b = model.triangles[corner + 1] * 3, c = model.triangles[corner + 2] * 3;
            double ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
            sum += Math.sqrt(Math.pow(uy * wz - uz * wy, 2) + Math.pow(uz * wx - ux * wz, 2) + Math.pow(ux * wy - uy * wx, 2)) / 2;
        }
        return sum;
    }

    /** How many edges have no second triangle beside them: each is the rim of a hole. */
    private static int rims(MeshModel model) {
        java.util.HashMap<Long, Integer> edges = new java.util.HashMap<>();
        for (int corner = 0; corner < model.triangles.length; corner++) {
            long from = model.triangles[corner], to = model.triangles[corner % 3 == 2 ? corner - 2 : corner + 1];
            edges.merge(Math.min(from, to) << 32 | Math.max(from, to), 1, Integer::sum);
        }
        int open = 0;
        for (int count : edges.values()) if (count % 2 != 0) open++;
        return open;
    }

    static void aLargeModelIsDrawnWithoutHoles() throws Exception {
        for (boolean shared : new boolean[]{true, false}) {
            MeshModel ball = ball(90f, 60f, 260, shared, "Ball");
            require(ball.triangles.length / 3 > 250_000, "the ball is large");
            for (int most : new int[]{200_000, 40_000}) {
                MeshModel drawn = DrawnMesh.of(ball, most);
                int count = drawn.triangles.length / 3;
                require(count <= most && count > most / 4, count + " triangles are drawn where " + most + " may be");
                require(rims(drawn) == 0, rims(drawn) + " edges of a hole in a closed ball" + (shared ? "" : " of loose triangles"));
                near((float) (area(ball) / area(drawn)), 1f, 0.01f, "the surface that is drawn");
                near(ball.minX, drawn.minX, 0.7f, "left side");
                near(ball.maxZ, drawn.maxZ, 0.7f, "top");
            }
        }
        MeshModel small = ball(90f, 10f, 12, true, "Small");
        require(DrawnMesh.of(small, 200_000) == small, "a small model is drawn as it is");
        require(DrawnMesh.of(null, 10) == null, "nothing is drawn as nothing");
    }

    static void everyPartOfALargeModelIsDrawn() throws Exception {
        ArrayList<MeshModel> sources = new ArrayList<>();
        sources.add(ball(40f, 30f, 120, true, "Left"));
        sources.add(ball(120f, 0.02f, 8, true, "Crumb"));
        sources.add(ball(140f, 30f, 120, true, "Right"));
        MeshModel all = MeshModel.combine("Three", sources, null, 200f);
        MeshModel drawn = DrawnMesh.of(all, 20_000);
        require(drawn.parts.length == all.parts.length, "parts: " + drawn.parts.length);
        int next = 0;
        for (int part = 0; part < all.parts.length; part++) {
            require(drawn.parts[part].name.equals(all.parts[part].name) && drawn.parts[part].triangleStart == next && drawn.parts[part].triangleCount >= 4, "part " + part + " has " + drawn.parts[part].triangleCount);
            next += drawn.parts[part].triangleCount;
            near(all.partBounds(part).minX, drawn.partBounds(part).minX, 1f, "where part " + part + " begins");
        }
        require(next * 3 == drawn.triangles.length && rims(drawn) == 0, "the parts are the whole model, and closed");
    }
}
