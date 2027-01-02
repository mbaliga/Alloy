package com.mbaliga.alloy;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Random;

/** Shapes on their way to the bed: overlaps, hollows, packing and lying flat. test_app_files.py runs these one by one. */
public final class AppGeometryCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppGeometryCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    // Bodies and hollows

    /** Boxes in one mesh, each as x0 x1 y0 y1 z0 z1 and 1 to face outwards or -1 to be inside out. */
    static MeshModel boxes(float[]... boxes) throws IOException {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        for (float[] box : boxes) {
            int first = triangles.size();
            AppFilesCheck.solid(vertices, triangles, box[0], box[1], box[2], box[3], box[4], box[5]);
            if (box[6] < 0) for (int corner = first; corner < triangles.size(); corner += 3) java.util.Collections.swap(triangles, corner + 1, corner + 2);
        }
        return MeshModel.generated("boxes", vertices, triangles, null);
    }

    private static float[] box(float x0, float x1, float y0, float y1, float z0, float z1, int way) { return new float[]{x0, x1, y0, y1, z0, z1, way}; }

    private static Slicer.Config walls() {
        Slicer.Config config = new Slicer.Config();
        config.infill = 0f; config.topLayers = 0; config.bottomLayers = 0;
        return config;
    }

    private static float used(MeshModel model, Slicer.Config config) throws Exception { return AppFilesCheck.slice(model, config).filamentMm; }

    static void overlappingBodiesAreOneSolid() throws Exception {
        MeshModel one = boxes(box(0, 30, 0, 20, 0, 5, 1));
        MeshModel two = boxes(box(0, 20, 0, 20, 0, 5, 1), box(10, 30, 0, 20, 0, 5, 1));
        AppFilesCheck.near(used(one, new Slicer.Config()), used(two, new Slicer.Config()), 0.5f, "filament of two halves that overlap");
        AppFilesCheck.near(used(one, walls()), used(two, walls()), 0.5f, "walls of two halves that overlap");
        // A cross: neither arm's walls may run through the other one.
        MeshModel cross = boxes(box(0, 30, 10, 20, 0, 5, 1), box(10, 20, 0, 30, 0, 5, 1));
        for (Slicer.Layer layer : AppFilesCheck.slice(cross, walls()).layers) for (Slicer.Segment line : layer.segments) {
            float x = Math.abs((line.a.x + line.b.x) / 2 - 90), y = Math.abs((line.a.y + line.b.y) / 2 - 90);
            require(x > 4 || y > 4, "a wall runs through the middle of the cross at " + x + ", " + y);
        }
    }

    static void bodyWithinABodyChangesNothing() throws Exception {
        float plain = used(boxes(box(0, 30, 0, 30, 0, 5, 1)), new Slicer.Config());
        AppFilesCheck.near(plain, used(boxes(box(0, 30, 0, 30, 0, 5, 1), box(10, 20, 10, 20, 0, 5, 1)), new Slicer.Config()), 0.5f, "a body inside another");
        AppFilesCheck.near(plain, used(boxes(box(0, 30, 0, 30, 0, 5, 1), box(0, 30, 0, 30, 0, 5, 1)), new Slicer.Config()), 0.5f, "a body written twice");
        // One of the two is inside out, as some exporters leave them.
        AppFilesCheck.near(used(boxes(box(0, 30, 0, 20, 0, 5, 1)), new Slicer.Config()),
                used(boxes(box(0, 20, 0, 20, 0, 5, 1), box(10, 30, 0, 20, 0, 5, -1)), new Slicer.Config()), 0.5f, "one half inside out");
    }

    static void hollowsStayHollow() throws Exception {
        Slicer.Config solid = new Slicer.Config();
        solid.infill = 1f;
        float full = used(boxes(box(0, 30, 0, 30, 0, 10, 1)), solid);
        for (int way : new int[]{1, -1}) {
            MeshModel hollow = boxes(box(0, 30, 0, 30, 0, 10, way), box(5, 25, 5, 25, 2, 8, -way));
            float used = used(hollow, solid);
            require(used < full * 0.8f && used > full * 0.65f, "the hollow takes " + used + " of " + full + " mm");
            for (Slicer.Segment line : AppFilesCheck.slice(hollow, solid).layers.get(25).segments)
                require(Math.abs((line.a.x + line.b.x) / 2 - 90) > 10 || Math.abs((line.a.y + line.b.y) / 2 - 90) > 10, "a line runs through the hollow");
        }
        // A ball in a cage: a solid in the hollow is printed.
        float ball = used(boxes(box(0, 30, 0, 30, 0, 10, 1), box(5, 25, 5, 25, 2, 8, -1), box(10, 20, 10, 20, 2, 8, 1)), solid);
        require(ball > used(boxes(box(0, 30, 0, 30, 0, 10, 1), box(5, 25, 5, 25, 2, 8, -1)), solid) * 1.05f, "the solid inside the hollow is missing");
    }

    static void facesThatPointTheWrongWayDoNoHarm() throws Exception {
        MeshModel peg = ModelWorkbench.create(ModelWorkbench.Primitive.CYLINDER, "peg", 20f, 20f, 10f);
        float right = used(peg, new Slicer.Config());
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        for (float value : peg.vertices) vertices.add(value);
        for (int value : peg.triangles) triangles.add(value);
        for (int triangle = 0; triangle < triangles.size() / 3; triangle += 4) java.util.Collections.swap(triangles, triangle * 3, triangle * 3 + 1);
        AppFilesCheck.near(right, used(MeshModel.generated("peg", vertices, triangles, null), new Slicer.Config()), right * 0.005f, "a quarter of the faces turned");
    }

    /** Bodies of all sorts, drawn at random: every spot is solid exactly when it is in one of them. */
    static void anyMixOfBodiesIsTheirUnion() throws Exception {
        Random random = new Random(5);
        for (int round = 0; round < 3_000; round++) {
            double[][][] bodies = new double[1 + random.nextInt(5)][][];
            ArrayList<Slicer.Segment> lines = new ArrayList<>();
            for (int body = 0; body < bodies.length; body++) {
                int corners = 3 + random.nextInt(6);
                boolean square = random.nextInt(3) == 0;
                double x = 20 + random.nextInt(20), y = 20 + random.nextInt(20), size = 1 + random.nextInt(14), start = random.nextDouble() * 6.28;
                bodies[body] = square ? new double[][]{{x, y}, {x + size, y}, {x + size, y + 5}, {x, y + 5}} : new double[corners][];
                if (!square) for (int corner = 0; corner < corners; corner++) {
                    double angle = start + corner * 2 * Math.PI / corners;
                    bodies[body][corner] = new double[]{x + size * Math.cos(angle), y + size * Math.sin(angle)};
                }
                for (int corner = 0; corner < bodies[body].length; corner++) {
                    double[] a = bodies[body][corner], b = bodies[body][(corner + 1) % bodies[body].length];
                    lines.add(new Slicer.Segment(new Slicer.Point((float) a[0], (float) a[1]), new Slicer.Point((float) b[0], (float) b[1])));
                }
            }
            LayerOutline outline = new LayerOutline(lines);
            require(outline.closed, "round " + round + " is open");
            for (int spot = 0; spot < 100; spot++) {
                double x = 5 + random.nextDouble() * 50, y = 5 + random.nextDouble() * 50;
                boolean in = false, near = false;
                for (double[][] body : bodies) { in |= inside(body, x, y, 0.01); near |= inside(body, x, y, -0.01); }
                if (in == near) require(outline.inside(x, y) == in, "round " + round + " at " + x + ", " + y);
            }
            for (Slicer.Segment line : outline.segments()) for (double[][] body : bodies)
                require(!inside(body, (line.a.x + line.b.x) / 2, (line.a.y + line.b.y) / 2, 0.01), "round " + round + " keeps a line inside a body");
        }
    }

    /** A shape turned on a lathe: rings of so many corners, each as its radius and its height. */
    private static MeshModel turned(int corners, double[]... rings) throws IOException {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        for (double[] ring : rings) for (int corner = 0; corner < corners; corner++) {
            double angle = 2 * Math.PI * corner / corners;
            java.util.Collections.addAll(vertices, (float) (20 + ring[0] * Math.cos(angle)), (float) (20 + ring[0] * Math.sin(angle)), (float) ring[1]);
        }
        int last = (rings.length - 1) * corners;
        for (int corner = 0; corner < corners; corner++) {
            int next = (corner + 1) % corners;
            for (int ring = 0; ring < last; ring += corners)
                java.util.Collections.addAll(triangles, ring + corner, ring + next, ring + corners + next, ring + corner, ring + corners + next, ring + corners + corner);
            if (corner > 0 && next > 0) java.util.Collections.addAll(triangles, 0, next, corner, last, last + corner, last + next);
        }
        return MeshModel.generated("turned", vertices, triangles, null);
    }

    /** Filled solid, a layer takes as much line as it has room for: none may come out with stripes missing. */
    private static void everyLayerIsWhole(String name, MeshModel model) throws Exception {
        Slicer.Config config = new Slicer.Config();
        config.infill = 1f;
        ArrayList<Slicer.Layer> layers = AppFilesCheck.slice(model, config).layers;
        for (Slicer.Layer layer : layers) {
            double wide = 0, long_ = 0;
            for (Slicer.Segment line : layer.perimeterSegments) wide = Math.max(wide, Math.max(Math.abs(line.a.x - 90), Math.abs(line.b.x - 90)));
            for (Slicer.Segment line : layer.segments) long_ += Math.hypot(line.a.x - line.b.x, line.a.y - line.b.y);
            wide += config.nozzle / 2;
            double room = Math.PI * wide * wide / config.nozzle;
            require(wide < 2 || long_ > room * 0.8, name + ", layer " + layer.index + ": " + long_ + " mm of line where " + room + " mm fit");
        }
    }

    static void roundPartsKeepTheirWholeTop() throws Exception {
        // Heights that are no whole number of layers are cut a hair below the ring of corners on top.
        for (double height : new double[]{5.1, 7.5, 10.1}) for (int corners : new int[]{32, 64, 128}) for (double radius : new double[]{7.5, 10, 15}) {
            for (double chamfer : new double[]{0.5, 1.5}) everyLayerIsWhole("knob " + radius + " " + height + " " + chamfer + " " + corners,
                    turned(corners, new double[]{radius, 0}, new double[]{radius, height - chamfer}, new double[]{radius - chamfer, height}));
            everyLayerIsWhole("cone " + radius + " " + height + " " + corners, turned(corners, new double[]{radius, 0}, new double[]{radius * 0.4, height}));
        }
        for (int corners : new int[]{24, 48, 96}) for (double radius : new double[]{7.5, 12, 15.1}) {
            double[][] rings = new double[corners / 4][];
            for (int ring = 0; ring < rings.length; ring++) {
                double up = Math.PI / 2 * ring / rings.length;
                rings[ring] = new double[]{radius * Math.cos(up), radius * Math.sin(up)};
            }
            everyLayerIsWhole("dome " + radius + " " + corners, turned(corners, rings));
        }
    }

    private static boolean inside(double[][] body, double x, double y, double margin) {
        for (int corner = 0; corner < body.length; corner++) {
            double[] a = body[corner], b = body[(corner + 1) % body.length];
            if (((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]) < margin) return false;
        }
        return true;
    }

    private static MeshModel asStl(MeshModel model) throws IOException { return MeshModel.read("parts.stl", new ByteArrayInputStream(ModelWorkbench.toBinaryStl(model))); }

    static void hollowIsNotAPartOfItsOwn() throws Exception {
        MeshModel hollow = asStl(boxes(box(0, 30, 0, 30, 0, 10, 1), box(5, 25, 5, 25, 2, 8, -1), box(40, 50, 0, 10, 0, 10, 1)));
        require(hollow.parts.length == 2, hollow.parts.length + " parts, not a hollow box and a block");
        require(hollow.parts[0].triangleCount == 24, "the hollow belongs to its box");
        String warnings = String.join("\n", PreparationValidator.validate(hollow, new Slicer.Config(), null).warnings);
        require(!warnings.contains("run into each other"), warnings);
        // Two solids in the same place are reported when they come from different files, and are one in a file of their own.
        MeshModel both = boxes(box(0, 30, 0, 30, 0, 10, 1), box(5, 25, 5, 25, 2, 8, 1));
        require(asStl(both).parts.length == 1, asStl(both).parts.length + " parts in one place");
        MeshModel separate = MeshModel.generated("two", both.vertices, both.triangles, new ArrayList<>(java.util.Arrays.asList(new MeshModel.Part("a.stl", 0, 12), new MeshModel.Part("b.stl", 12, 12))));
        String clash = String.join("\n", PreparationValidator.validate(separate, new Slicer.Config(), null).warnings);
        require(clash.contains("run into each other"), clash);
        // Files that name their parts can give the hollow a name too.
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        MeshModel plain = boxes(box(0, 30, 0, 30, 0, 10, 1), box(5, 25, 5, 25, 2, 8, -1));
        for (float value : plain.vertices) vertices.add(value);
        for (int value : plain.triangles) triangles.add(value);
        ArrayList<MeshModel.Part> named = new ArrayList<>();
        named.add(new MeshModel.Part("Body", 0, 12)); named.add(new MeshModel.Part("Inside", 12, 12));
        String text = String.join("\n", PreparationValidator.validate(MeshModel.generated("named", vertices, triangles, named), new Slicer.Config(), null).warnings);
        require(!text.contains("run into each other"), text);
    }

    /** Solids of one file that run into each other print as one, so they are one: a figure of several shells, ribs on a base, letters sunk into a tag. */
    static void solidsOfOneFileThatRunIntoEachOtherAreOne() throws Exception {
        float[][] figure = {{0, 10, 0, 10, 0, 21, 1}, {20, 30, 0, 10, 0, 21, 1}, {0, 30, 0, 10, 20, 40, 1}, {12, 18, 2, 8, 39, 50, 1}};
        // The ribs end flush with the base on both sides, so no edge of one goes through the middle of another.
        float[][] ribs = {{0, 40, 0, 40, 0, 5, 1}, {5, 8, 0, 40, 4.5f, 20, 1}, {15, 18, 0, 40, 4.5f, 20, 1}};
        for (float[][] shells : new float[][][]{figure, ribs}) {
            MeshModel one = asStl(boxes(shells));
            require(one.parts.length == 1 && one.parts[0].triangleCount == shells.length * 12, one.parts.length + " parts");
            String warnings = String.join("\n", PreparationValidator.validate(one, new Slicer.Config(), null).warnings);
            require(!warnings.contains("run into each other"), warnings);
        }
        // What only touches stays a part of its own, and is in nobody's way.
        for (float[][] apart : new float[][][]{{{0, 20, 0, 20, 0, 20, 1}, {20, 40, 2, 18, 1, 30, 1}}, {{0, 20, 0, 20, 0, 20, 1}, {2, 18, 2, 18, 20, 40, 1}}}) {
            MeshModel two = asStl(boxes(apart));
            require(two.parts.length == 2, two.parts.length + " parts, not two");
            String warnings = String.join("\n", PreparationValidator.validate(two, new Slicer.Config(), null).warnings);
            require(!warnings.contains("run into each other"), warnings);
        }
    }

    /** A ring of four bars that lies flat, or one that stands on its edge. */
    private static float[][] link(float x, boolean flat) {
        return flat ? new float[][]{{x, x + 30, 0, 4, 0, 4, 1}, {x, x + 30, 16, 20, 0, 4, 1}, {x, x + 4, 0, 20, 0, 4, 1}, {x + 26, x + 30, 0, 20, 0, 4, 1}}
                : new float[][]{{x, x + 30, 8, 12, -8, -4, 1}, {x, x + 30, 8, 12, 8, 12, 1}, {x, x + 4, 8, 12, -8, 12, 1}, {x + 26, x + 30, 8, 12, -8, 12, 1}};
    }

    private static MeshModel together(float[][]... solids) throws IOException {
        ArrayList<float[]> all = new ArrayList<>();
        for (float[][] solid : solids) all.addAll(java.util.Arrays.asList(solid));
        return asStl(boxes(all.toArray(new float[0][])));
    }

    /** Links, hinges and balls in sockets cannot be put together after printing, so arranging must not take them apart: in one file they are one part. */
    static void whatHangsInEachOtherIsOne() throws Exception {
        float[][] chain = new float[0][];
        for (int links = 1; links <= 6; links++) {
            chain = join(chain, link(20 * links, links % 2 == 0));
            MeshModel read = together(chain);
            require(read.parts.length == 1 && read.parts[0].triangleCount == links * 48, links + " links are " + read.parts.length + " parts");
        }
        String warnings = String.join("\n", PreparationValidator.validate(together(chain), new Slicer.Config(), null).warnings);
        require(!warnings.contains("run into each other"), warnings);
        // In any size, such as that of a file in metres.
        MeshModel small = together(chain);
        for (int at = 0; at < small.vertices.length; at++) small.vertices[at] *= 0.001f;
        require(asStl(MeshModel.generated("small", small.vertices, small.triangles, null)).parts.length == 1, "a chain in metres");
        // A pin in two knuckles, and a ball in a cage.
        require(together(new float[][]{{0, 10, 0, 10, 0, 3, 1}, {0, 10, 0, 10, 7, 10, 1}, {0, 10, 0, 3, 0, 10, 1}, {0, 10, 7, 10, 0, 10, 1}}, new float[][]{{-5, 20, 3.5f, 6.5f, 3.5f, 6.5f, 1}}).parts.length == 1, "a hinge");
        require(together(new float[][]{{0, 30, 0, 30, 0, 30, 1}, {2, 28, 2, 28, 2, 28, -1}, {10, 20, 10, 20, 10, 20, 1}}).parts.length == 1, "a body in a cage");
        // What can be lifted off can also be laid beside: a lid whose rim goes down into its box, and parts laid out close together.
        float[][] tray = {{0, 40, 0, 40, 0, 2, 1}, {0, 40, 0, 2, 0, 20, 1}, {0, 40, 38, 40, 0, 20, 1}, {0, 2, 0, 40, 0, 20, 1}, {38, 40, 0, 40, 0, 20, 1}};
        require(together(tray, new float[][]{{0.5f, 39.5f, 0.5f, 39.5f, 20, 22, 1}, {3, 37, 3, 5, 15, 21, 1}, {3, 37, 35, 37, 15, 21, 1}}).parts.length == 2, "a lid on its box");
        float[][] corner = {{0, 40, 0, 5, 0, 5, 1}, {0, 5, 0, 40, 0, 5, 1}};
        require(together(corner, new float[][]{{10, 50, 10, 15, 0, 5, 1}, {10, 15, 10, 50, 0, 5, 1}}).parts.length == 2, "two angles, one in the other");
        // Two models of two files stay two, however they stand.
        MeshModel files = MeshModel.combine("files", new ArrayList<>(java.util.Arrays.asList(together(link(0, false)), together(link(0, true)))), null, 200f);
        require(files.parts.length == 2, "two files");
        // And two objects of a 3MF, which somebody put there one by one.
        for (boolean oneObject : new boolean[]{true, false}) {
            String placed = " transform=\"1 0 0 0 1 0 0 0 1 20 0 0\"", objects = mesh(1, link(0, false)) + mesh(2, link(0, true));
            MeshModel read = AppFilesCheck.read3mf("3D/3dmodel.model", AppFilesCheck.model(oneObject ? objects + "<object id=\"3\" type=\"model\" name=\"Chain\"><components><component objectid=\"1\"/><component objectid=\"2\"" + placed + "/></components></object>" : objects,
                    oneObject ? "<item objectid=\"3\"/>" : "<item objectid=\"1\"/><item objectid=\"2\"" + placed + "/>"));
            require(read.parts.length == (oneObject ? 1 : 2), read.parts.length + " parts of " + (oneObject ? "one object" : "two objects"));
            if (oneObject) require(read.parts[0].name.equals("Chain"), read.parts[0].name);
        }
        // What an earlier version saved with moved parts keeps their numbers.
        require(MeshModel.read("chain.stl", new ByteArrayInputStream(ModelWorkbench.toBinaryStl(together(link(0, false), link(20, true)))), true).parts.length == 2, "the links of an earlier plate");
    }

    private static float[][] join(float[][] one, float[][] other) {
        float[][] both = java.util.Arrays.copyOf(one, one.length + other.length);
        System.arraycopy(other, 0, both, one.length, other.length);
        return both;
    }

    private static String mesh(int id, float[][] solids) throws IOException {
        MeshModel model = boxes(solids);
        StringBuilder text = new StringBuilder("<object id=\"" + id + "\" type=\"model\"><mesh><vertices>");
        for (int at = 0; at < model.vertices.length; at += 3) text.append("<vertex x=\"").append(model.vertices[at]).append("\" y=\"").append(model.vertices[at + 1]).append("\" z=\"").append(model.vertices[at + 2]).append("\"/>");
        text.append("</vertices><triangles>");
        for (int at = 0; at < model.triangles.length; at += 3) text.append("<triangle v1=\"").append(model.triangles[at]).append("\" v2=\"").append(model.triangles[at + 1]).append("\" v3=\"").append(model.triangles[at + 2]).append("\"/>");
        return text.append("</triangles></mesh></object>").toString();
    }

    static void lettersSunkIntoATagAreTheTag() throws Exception {
        String objects = AppFilesCheck.box(1, 60, 20, 3) + AppFilesCheck.box(2, 8, 10, 1.5f) + AppFilesCheck.box(3, 8, 10, 1.5f)
                + "<object id=\"5\" type=\"model\" name=\"Name tag\"><components><component objectid=\"1\"/><component objectid=\"2\" transform=\"1 0 0 0 1 0 0 0 1 10 5 2.5\"/>"
                + "<component objectid=\"3\" transform=\"1 0 0 0 1 0 0 0 1 30 5 2.5\"/></components></object>", turn = " transform=\"1 0 0 0 1 0 0 0 1 0 ";
        MeshModel tag = AppFilesCheck.read3mf("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model", AppFilesCheck.model(objects, "<item objectid=\"5\"/>"));
        require(tag.parts.length == 1 && tag.parts[0].name.equals("Name tag"), tag.parts.length + " parts, " + tag.parts[0].name);
        // Two objects in one place are not meant as one.
        MeshModel two = AppFilesCheck.read3mf("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                AppFilesCheck.model(objects, "<item objectid=\"5\"/><item objectid=\"5\"" + turn + "10 0\"/>"));
        require(two.parts.length == 2, two.parts.length + " tags");
        String warnings = String.join("\n", PreparationValidator.validate(two, new Slicer.Config(), null).warnings);
        require(warnings.contains("Name tag and Name tag 2 run into each other"), warnings);
    }

    private static MeshModel without(MeshModel model, int... triangles) throws Exception {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> faces = new ArrayList<>();
        for (float value : model.vertices) vertices.add(value);
        for (int corner = 0; corner < model.triangles.length; corner++) {
            final int triangle = corner / 3;
            if (java.util.Arrays.stream(triangles).noneMatch(gone -> gone == triangle)) faces.add(model.triangles[corner]);
        }
        return asStl(MeshModel.generated("holed", vertices, faces, null));
    }

    static void repairClosesAHoleWhereverItIs() throws Exception {
        for (float[] at : new float[][]{{0, 0, 0}, {7, -13, 2.5f}, {100, 41, 0}}) for (int gone = 0; gone < 12; gone++) {
            MeshModel holed = without(boxes(box(at[0], at[0] + 20, at[1], at[1] + 30, at[2], at[2] + 10, 1)), gone);
            require(holed.geometryReport().boundaryEdges == 3, holed.geometryReport().summary());
            MeshModel.RepairResult repaired = holed.repair("fixed");
            require(repaired.mesh.geometryReport().isWatertight(), "without " + gone + ": " + repaired.mesh.geometryReport().summary());
            AppFilesCheck.near(6000f, (float) volume(repaired.mesh), 0.1f, "volume");
            // Its own new triangles are not ones that it turned round.
            String said = repaired.report.said(holed.geometryReport(), repaired.mesh.geometryReport());
            require(said.equals("Repaired: 1 hole closed"), said);
        }
        // Beside another part as well, and a side that is gone altogether.
        for (int[] gone : new int[][]{{3}, {2, 3}}) {
            MeshModel two = without(boxes(box(5, 25, 5, 25, 1, 9, 1), box(40, 50, 5, 15, 1, 9, 1)), gone);
            require(two.parts.length == 2, two.parts.length + " parts");
            require(two.repair("fixed").mesh.geometryReport().isWatertight(), two.repair("fixed").mesh.geometryReport().summary());
        }
    }

    static void repairSaysWhatItCannotClose() throws Exception {
        // A flat sheet has an edge and no hole, and two sides that are gone leave no flat one.
        MeshModel solid = boxes(box(5, 25, 5, 25, 1, 9, 1));
        MeshModel sheet = without(solid, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11), corner = without(solid, 2, 3, 4, 5);
        for (MeshModel open : new MeshModel[]{sheet, corner}) {
            MeshModel.RepairResult tried = open.repair("fixed");
            String said = tried.report.said(open.geometryReport(), tried.mesh.geometryReport());
            require(said.matches("Alloy cannot close the \\d open edges\\. Repair the model in your CAD program\\."), said);
        }
        MeshModel some = without(boxes(box(5, 25, 5, 25, 1, 9, 1), box(40, 60, 5, 25, 1, 9, 1)), 0, 14, 15, 16, 17);
        MeshModel.RepairResult partly = some.repair("fixed");
        String said = partly.report.said(some.geometryReport(), partly.mesh.geometryReport());
        require(said.equals("Repaired: 1 hole closed. 6 open edges are left, which Alloy cannot close. Repair the model in your CAD program."), said);
    }

    /** A box whose sides are each written a hair beside the next. */
    private static MeshModel seamed(float size, float apart) throws Exception {
        MeshModel whole = boxes(box(0, size, 0, size, 0, size, 1));
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> faces = new ArrayList<>();
        for (int at = 0; at < whole.triangles.length; at++) {
            for (int axis = 0; axis < 3; axis++) vertices.add(whole.vertices[whole.triangles[at] * 3 + axis] + (at / 6 % 3 == axis ? apart : 0f));
            faces.add(at);
        }
        return asStl(MeshModel.generated("seamed", vertices, faces, null));
    }

    static void sidesAHairApartAreOneSolid() throws Exception {
        for (float apart : new float[]{0.00002f, 0.0001f, 0.0005f}) {
            MeshModel seamed = seamed(40f, apart);
            require(seamed.parts.length == 1, apart + " mm apart: " + seamed.parts.length + " parts");
            MeshModel.RepairResult repaired = seamed.repair("fixed");
            require(repaired.mesh.geometryReport().isWatertight(), apart + " mm apart: " + repaired.report.said(seamed.geometryReport(), repaired.mesh.geometryReport()));
        }
        // In a file in metres the same hair is a millimetre.
        require(seamed(0.04f, 0.0005f).parts.length > 1, "a gap of half a millimetre was closed");
        // Small triangles of a sound model are not eaten.
        MeshModel fine = asStl(turned(360, new double[]{4, 0}, new double[]{4, 5}, new double[]{0.02, 6}));
        MeshModel.RepairResult left = fine.repair("fine");
        require(left.mesh.triangles.length == fine.triangles.length && !left.report.repaired(fine.geometryReport(), left.mesh.geometryReport()), left.report.summary());
    }

    static void dustIsNoAssembly() throws Exception {
        float[][] grains = new float[2_200][];
        for (int grain = 0; grain < grains.length; grain++) grains[grain] = new float[]{grain % 60 * 2, grain % 60 * 2 + 1, grain / 60 * 2, grain / 60 * 2 + 1, 0, 1, 1};
        long from = System.nanoTime();
        MeshModel dust = asStl(boxes(grains));
        require(dust.parts.length == 1, dust.parts.length + " parts");
        PreparationValidator.validate(dust, new Slicer.Config(), null);
        require(System.nanoTime() - from < 20_000_000_000L, "took " + (System.nanoTime() - from) / 1_000_000 + " ms");
    }

    static void repairKeepsHollowsAndTurnsBodiesOutwards() throws Exception {
        Slicer.Config solid = new Slicer.Config();
        solid.infill = 1f;
        float right = used(boxes(box(0, 30, 0, 30, 0, 10, 1), box(5, 25, 5, 25, 2, 8, -1)), solid);
        for (int way : new int[]{1, -1}) {
            MeshModel repaired = asStl(boxes(box(0, 30, 0, 30, 0, 10, way), box(5, 25, 5, 25, 2, 8, -way))).repair("fixed").mesh;
            AppFilesCheck.near(right, used(repaired, solid), 0.5f, "after repair");
            require(volume(repaired) > 0, "the repaired mesh is inside out");
            AppFilesCheck.near(9000 - 2400, (float) volume(repaired), 1f, "volume");
        }
    }

    private static double volume(MeshModel model) {
        double sum = 0;
        float[] v = model.vertices;
        for (int index = 0; index < model.triangles.length; index += 3) {
            int a = model.triangles[index] * 3, b = model.triangles[index + 1] * 3, c = model.triangles[index + 2] * 3;
            sum += (double) v[a] * ((double) v[b + 1] * v[c + 2] - (double) v[b + 2] * v[c + 1]) - (double) v[a + 1] * ((double) v[b] * v[c + 2] - (double) v[b + 2] * v[c])
                    + (double) v[a + 2] * ((double) v[b] * v[c + 1] - (double) v[b + 1] * v[c]);
        }
        return sum / 6;
    }

    // 3MF parts that are not printed

    private static final String TWO_PARTS = "<object id=\"5\" type=\"model\" name=\"Bracket\"><components><component p:path=\"/3D/Objects/a.model\" objectid=\"1\"/>"
            + "<component p:path=\"/3D/Objects/a.model\" objectid=\"2\" transform=\"1 0 0 0 1 0 0 0 1 5 5 -1\"/></components></object>";

    private static MeshModel withPart(String subtype) throws IOException {
        return AppFilesCheck.read3mf("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                AppFilesCheck.model(TWO_PARTS, "<item objectid=\"5\"/>"),
                "3D/Objects/a.model", AppFilesCheck.model(AppFilesCheck.box(1, 30, 20, 10) + AppFilesCheck.box(2, 10, 10, 50), ""),
                "Metadata/model_settings.config", "<config><object id=\"5\"><metadata key=\"name\" value=\"Bracket\"/><part id=\"1\" subtype=\"normal_part\"><metadata key=\"name\" value=\"Body\"/></part>"
                        + "<part id=\"2\" subtype=\"" + subtype + "\"><metadata key=\"name\" value=\"Screw hole\"/></part></object></config>");
    }

    static void helperPartsOfAFileAreLeftOutAndNamed() throws Exception {
        for (String subtype : new String[]{"negative_part", "modifier_part", "support_blocker", "support_enforcer"}) {
            MeshModel read = withPart(subtype);
            AppFilesCheck.size(read, 30, 20, 10);
            require(read.parts.length == 1 && read.leftOut.size() == 1 && read.leftOut.get(0).startsWith("Screw hole ("), subtype + ": " + read.leftOut);
        }
        MeshModel all = withPart("normal_part");
        AppFilesCheck.size(all, 30, 20, 50);
        require(all.triangles.length == 24 * 3 && all.leftOut.isEmpty(), "an ordinary part is printed");
        // It runs through the body, and both print as one.
        require(all.parts.length == 1 && all.parts[0].name.equals("Bracket"), all.parts.length + " parts, " + all.parts[0].name);
    }

    static void helperVolumesOfAFileAreLeftOut() throws Exception {
        String mesh = "<object id=\"1\" type=\"model\"><mesh><vertices>", rest = "";
        // Two boxes in one mesh; the second is a modifier in PrusaSlicer's own notes.
        for (int copy = 0; copy < 2; copy++) for (int corner = 0; corner < 8; corner++)
            mesh += "<vertex x=\"" + (corner & 1) * (copy == 0 ? 30 : 10) + "\" y=\"" + (corner >> 1 & 1) * 20 + "\" z=\"" + (corner >> 2) * (copy == 0 ? 10 : 40) + "\"/>";
        int[][] faces = {{0, 2, 3}, {0, 3, 1}, {4, 5, 7}, {4, 7, 6}, {0, 1, 5}, {0, 5, 4}, {2, 6, 7}, {2, 7, 3}, {0, 4, 6}, {0, 6, 2}, {1, 3, 7}, {1, 7, 5}};
        for (int copy = 0; copy < 2; copy++) for (int[] face : faces)
            rest += "<triangle v1=\"" + (face[0] + copy * 8) + "\" v2=\"" + (face[1] + copy * 8) + "\" v3=\"" + (face[2] + copy * 8) + "\"/>";
        mesh += "</vertices><triangles>" + rest + "</triangles></mesh></object>";
        for (String mark : new String[]{"<metadata type=\"volume\" key=\"volume_type\" value=\"NegativeVolume\"/>", "<metadata type=\"volume\" key=\"modifier\" value=\"1\"/>"}) {
            MeshModel read = AppFilesCheck.read3mf("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                    AppFilesCheck.model(mesh, "<item objectid=\"1\"/>"), "Metadata/Slic3r_PE_model.config",
                    "<config><object id=\"1\"><volume firstid=\"0\" lastid=\"11\"><metadata type=\"volume\" key=\"name\" value=\"Body\"/></volume>"
                            + "<volume firstid=\"12\" lastid=\"23\"><metadata type=\"volume\" key=\"name\" value=\"Dense\"/>" + mark + "</volume></object></config>");
            require(read.triangles.length == 36 && read.leftOut.size() == 1 && read.leftOut.get(0).startsWith("Dense"), read.triangles.length / 3 + " triangles, " + read.leftOut);
            AppFilesCheck.near(10f, slicedHeight(read), 0.21f, "sliced height");
        }
    }

    private static float slicedHeight(MeshModel read) throws Exception {
        ArrayList<Slicer.Layer> layers = AppFilesCheck.slice(read.leveledOnBed("read"), new Slicer.Config()).layers;
        for (int index = layers.size() - 1; index >= 0; index--) if (!layers.get(index).segments.isEmpty()) return layers.get(index).z;
        return 0f;
    }

    static void itemsMarkedNotToPrintAreLeftOut() throws Exception {
        String objects = AppFilesCheck.box(1, 30, 20, 10) + AppFilesCheck.box(2, 5, 5, 60);
        MeshModel read = AppFilesCheck.read3mf("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                AppFilesCheck.model(objects, "<item objectid=\"1\"/><item objectid=\"2\" printable=\"0\"/>"));
        AppFilesCheck.size(read, 30, 20, 10);
        require(read.leftOut.size() == 1 && read.leftOut.get(0).contains("not to print"), "" + read.leftOut);
        try {
            AppFilesCheck.read3mf("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                    AppFilesCheck.model(objects, "<item objectid=\"1\" printable=\"0\"/>"));
        } catch (IOException expected) {
            require(expected.getMessage().contains("meant to be printed"), expected.getMessage());
            return;
        }
        throw new AssertionError("a file with nothing to print was opened");
    }

    static void mirroredCopiesFaceOutwards() throws Exception {
        MeshModel read = AppFilesCheck.read3mf("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                AppFilesCheck.model(AppFilesCheck.box(1, 30, 20, 10), "<item objectid=\"1\" transform=\"-1 0 0 0 1 0 0 0 1 0 0 0\"/>"));
        MeshModel plain = AppFilesCheck.read3mf("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model",
                AppFilesCheck.model(AppFilesCheck.box(1, 30, 20, 10), "<item objectid=\"1\"/>"));
        AppFilesCheck.near((float) volume(plain), (float) volume(read), 0.1f, "volume of a mirrored copy");
    }

    // Lying flat and packing

    static void standingCylinderStaysOnItsEnd() throws Exception {
        MeshModel peg = ModelWorkbench.create(ModelWorkbench.Primitive.CYLINDER, "peg", 20f, 20f, 60f);
        AppFilesCheck.size(peg.layFlat("flat"), peg.maxX - peg.minX, peg.maxY - peg.minY, 60f);
        MeshModel tipped = peg.transformed("tipped", 1f, 17f, 31f, -23f).layFlat("flat");
        AppFilesCheck.near(60f, tipped.maxZ - tipped.minZ, 0.01f, "height of a peg put back on its end");
        // Nothing to gain: a cube stays the way it is.
        MeshModel cube = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "cube", 20f, 20f, 20f);
        MeshModel same = cube.layFlat("flat");
        for (int index = 0; index < cube.vertices.length; index++) AppFilesCheck.near(cube.vertices[index], same.vertices[index], 0.001f, "corner of the cube");
    }

    static void flatSideHasToReachTheBed() throws Exception {
        // The biggest triangles are the floor of the tray, seen from above, which can never lie on the bed.
        MeshModel tray = boxes(box(0, 60, 0, 60, 0, 2, 1), box(0, 60, 0, 2, 2, 30, 1), box(0, 60, 58, 60, 2, 30, 1), box(0, 2, 2, 58, 2, 30, 1), box(58, 60, 2, 58, 2, 30, 1));
        for (float[] turn : new float[][]{{0, 0, 0}, {10, 180, 0}, {40, 70, 25}}) {
            MeshModel flat = tray.transformed("tray", 1f, turn[0], turn[1], turn[2]).layFlat("flat");
            AppFilesCheck.near(30f, flat.maxZ - flat.minZ, 0.01f, "height of the tray");
            float low = 0;
            for (int index = 0; index < flat.triangles.length; index += 3) {
                int a = flat.triangles[index] * 3, b = flat.triangles[index + 1] * 3, c = flat.triangles[index + 2] * 3;
                if (Math.max(flat.vertices[a + 2], Math.max(flat.vertices[b + 2], flat.vertices[c + 2])) > 0.01f) continue;
                low += Math.abs((flat.vertices[b] - flat.vertices[a]) * (flat.vertices[c + 1] - flat.vertices[a + 1])
                        - (flat.vertices[c] - flat.vertices[a]) * (flat.vertices[b + 1] - flat.vertices[a + 1])) / 2;
            }
            AppFilesCheck.near(3600f, low, 1f, "the closed bottom lies on the bed, not the rim");
        }
        // Four feet carry a table that has no face of its own across them.
        MeshModel table = boxes(box(0, 50, 0, 50, 40, 44, 1), box(0, 5, 0, 5, 0, 40, 1), box(45, 50, 0, 5, 0, 40, 1), box(0, 5, 45, 50, 0, 40, 1), box(45, 50, 45, 50, 0, 40, 1));
        AppFilesCheck.near(44f, table.transformed("table", 1f, 0f, 20f, 10f).layFlat("flat").maxZ, 0.01f, "height of the table");
    }

    static void packedPartsNeverOverlap() throws Exception {
        Random random = new Random(7);
        int packed = 0;
        for (int round = 0; round < 5_000; round++) {
            float width = 100 + random.nextInt(157), depth = 100 + random.nextInt(157), gap = random.nextInt(6);
            ArrayList<PlateArrangementPlanner.Part> parts = new ArrayList<>();
            int count = 2 + random.nextInt(14);
            float largest = 10 + random.nextInt(70);
            for (int part = 0; part < count; part++)
                parts.add(new PlateArrangementPlanner.Part(part, 1 + random.nextFloat() * largest, 1 + random.nextFloat() * largest));
            ArrayList<PlateArrangementPlanner.Placement> placed;
            try { placed = PlateArrangementPlanner.plan(parts, width, depth, gap); } catch (IllegalArgumentException full) { continue; }
            packed++;
            for (int left = 0; left < count; left++) {
                PlateArrangementPlanner.Placement a = placed.get(left);
                require(a.x >= 0 && a.y >= 0 && a.maxX() <= width + 0.001f && a.maxY() <= depth + 0.001f, "round " + round + ": a part leaves the bed");
                for (int right = left + 1; right < count; right++) {
                    PlateArrangementPlanner.Placement b = placed.get(right);
                    require(a.x >= b.maxX() + gap - 0.001f || b.x >= a.maxX() + gap - 0.001f || a.y >= b.maxY() + gap - 0.001f || b.y >= a.maxY() + gap - 0.001f,
                            "round " + round + ": parts " + left + " and " + right + " overlap");
                }
            }
        }
        require(packed > 2_500, "only " + packed + " packs fitted");
    }

    static void turnsStayWithinOneRound() throws Exception {
        ProjectStore store = new ProjectStore(new MemoryPreferences());
        for (float angle : new float[]{300f, 360f, -300f, 90f, 0f, 45.5f}) {
            float turned = MeshModel.withinOneTurn(angle + 90f);
            require(turned > -360f && turned < 360f, angle + " and 90 degrees give " + turned);
            AppFilesCheck.near(0f, (float) Math.sin(Math.toRadians((angle + 90d - turned) / 2)), 1e-5f, "the same direction");
            ArrayList<MeshModel.PartTransform> parts = new ArrayList<>();
            parts.add(new MeshModel.PartTransform(1f, turned, 0f, 0f));
            store.savePartTransforms(parts);
            AppFilesCheck.near(turned, store.savedPartTransforms(1).get(0).rotationDegrees, 0.001f, "saved turn");
        }
    }

    // Supports for a file that was saved inside out

    private static final int[][] ROOF = {{0, 2, 1}, {0, 3, 2}, {0, 1, 4}, {2, 3, 5}, {1, 2, 5}, {1, 5, 4}, {3, 0, 4}, {3, 4, 5}};

    /** A post with a roof on it, and beside it a box with a hollow. Bit 0 turns the post inside out, 1 the roof, 2 the box, 3 the hollow, 4 all again. */
    private static MeshModel birdHouse(int turned, int without) throws Exception {
        ArrayList<Float> vertices = new ArrayList<>(); ArrayList<Integer> triangles = new ArrayList<>(); ArrayList<MeshModel.Part> parts = new ArrayList<>();
        for (int body = 0; body < 4; body++) {
            int start = triangles.size(), first = vertices.size() / 3;
            if (body == 0) AppFilesCheck.solid(vertices, triangles, -5, 5, -5, 5, 0, 20.5f);
            if (body == 1) {
                for (float value : new float[]{-30, -15, 20, 30, -15, 20, 30, 15, 20, -30, 15, 20, 0, -15, 50, 0, 15, 50}) vertices.add(value);
                for (int[] face : ROOF) for (int corner : face) triangles.add(first + corner);
            }
            if (body == 2) AppFilesCheck.solid(vertices, triangles, 40, 80, -20, 20, 0, 30);
            if (body == 3) AppFilesCheck.solid(vertices, triangles, 45, 75, -15, 15, 5, 25);
            boolean inwards = (turned >> body & 1) != 0 != (body == 3) != (turned >> 4 != 0);
            if (inwards) for (int at = start; at < triangles.size(); at += 3) java.util.Collections.swap(triangles, at + 1, at + 2);
            if (body == 1 && without >= 0) for (int corner = 0; corner < 3; corner++) triangles.remove(start + without * 3);
            if (body < 3) parts.add(new MeshModel.Part("body " + body, start / 3, (triangles.size() - start) / 3));
            else parts.set(2, new MeshModel.Part("body 2", parts.get(2).triangleStart, triangles.size() / 3 - parts.get(2).triangleStart));
        }
        return MeshModel.generated("bird house", vertices, triangles, parts);
    }

    private static double support(MeshModel model) {
        Slicer.Config config = new Slicer.Config();
        config.supports = true;
        double length = 0;
        for (Slicer.Layer layer : new Slicer().slice(model, config, null).layers)
            for (Slicer.Segment line : layer.supportSegments) length += Math.hypot(line.a.x - line.b.x, line.a.y - line.b.y);
        return length;
    }

    static void aModelSavedInsideOutIsHeldUpToo() throws Exception {
        double right = support(birdHouse(0, -1));
        require(right > 50_000, "the roof and the hollow need support: " + right);
        for (int turned : new int[]{1, 2, 3, 4 + 8, 1 + 4 + 8, 15, 16, 16 + 2})
            require(Math.abs(support(birdHouse(turned, -1)) - right) < right * 0.001, "turned " + turned + ": " + support(birdHouse(turned, -1)) + ", not " + right);
        // A roof with one triangle missing has no volume to go by, but it still faces one way.
        double open = support(birdHouse(0, 6));
        require(open > right / 2 && Math.abs(support(birdHouse(2, 6)) - open) < open * 0.001, "with a triangle missing: " + support(birdHouse(2, 6)) + ", not " + open);
        require(FaceDirections.turned(birdHouse(0, -1)) == null, "nothing to turn");
        // Nor does a gap in a hollow fill it.
        MeshModel box = birdHouse(0, -1);
        boolean[] all = new boolean[box.triangles.length / 3];
        java.util.Arrays.fill(all, true);
        int[] gap = java.util.Arrays.copyOf(box.triangles, box.triangles.length - 3);
        ArrayList<MeshModel.Part> one = new ArrayList<>(java.util.Arrays.asList(new MeshModel.Part("all", 0, gap.length / 3)));
        MeshModel leaky = MeshModel.generated("gap", box.vertices, gap, one);
        require(FaceDirections.turned(leaky) == null, "a hollow with a gap is taken for a solid");
        boolean[] every = FaceDirections.turned(leaky.turned(java.util.Arrays.copyOf(all, gap.length / 3)));
        for (boolean triangle : every) require(triangle, "a hollow with a gap stays behind when its solid is turned");
    }

    static void aHoleThatSticksOutStaysAHole() throws Exception {
        double[] lengths = new double[2];
        for (int all = 0; all < 2; all++) {
            ArrayList<Float> vertices = new ArrayList<>(); ArrayList<Integer> triangles = new ArrayList<>();
            AppFilesCheck.solid(vertices, triangles, 0, 40, 0, 40, 0, 10);
            int start = triangles.size();
            AppFilesCheck.solid(vertices, triangles, 10, 30, 10, 30, -1, 11);
            for (int at = all == 0 ? start : 0; at < (all == 0 ? triangles.size() : start); at += 3) java.util.Collections.swap(triangles, at + 1, at + 2);
            MeshModel plate = MeshModel.generated("plate", vertices, triangles, null);
            Slicer.Layer middle = new Slicer().slice(plate, new Slicer.Config(), null).layers.get(25);
            for (Slicer.Segment line : middle.perimeterSegments) lengths[all] += Math.hypot(line.a.x - line.b.x, line.a.y - line.b.y);
            require(lengths[all] > 2 * (4 * 38 + 4 * 19), "the walls of the hole are gone: " + lengths[all]);
        }
        AppFilesCheck.near((float) lengths[0], (float) lengths[1], 0.5f, "the same file inside out");
    }

    static void aSpongeKeepsItsPores() throws Exception {
        ArrayList<Float> vertices = new ArrayList<>(); ArrayList<Integer> triangles = new ArrayList<>();
        AppFilesCheck.solid(vertices, triangles, 0, 60, 0, 60, 0, 10);
        int start = triangles.size();
        for (int pore = 0; pore < 2500; pore++) {
            float x = 1f + pore % 50, y = 1f + pore / 50;
            AppFilesCheck.solid(vertices, triangles, x, x + 0.5f, y, y + 0.5f, 4, 6);
        }
        for (int at = start; at < triangles.size(); at += 3) java.util.Collections.swap(triangles, at + 1, at + 2);
        MeshModel sponge = MeshModel.generated("sponge", vertices, triangles, null);
        require(FaceDirections.outwards(sponge) == sponge, "the pores are taken for solids");
        boolean[] all = new boolean[triangles.size() / 3];
        java.util.Arrays.fill(all, true);
        require(java.util.Arrays.equals(FaceDirections.outwards(sponge.turned(all)).triangles, sponge.triangles), "a sponge saved inside out");
    }

    static void aFineModelSavedInsideOutIsNoticedInTime() throws Exception {
        for (int side : new int[]{140, 150}) {
            ArrayList<Float> vertices = new ArrayList<>(); ArrayList<Integer> triangles = new ArrayList<>();
            for (int at = 0; at < side * side; at++) {
                int column = at % side, row = at / side;
                AppFilesCheck.solid(vertices, triangles, column, column + 0.5f, row, row + 0.5f, 0f, 1f);
            }
            for (int at = 0; at < triangles.size(); at += 3) java.util.Collections.swap(triangles, at + 1, at + 2);
            MeshModel model = MeshModel.generated("comb", vertices, triangles, null);
            long from = System.nanoTime();
            boolean[] turned = FaceDirections.turned(model);
            require(turned != null && turned[0] && turned[turned.length - 1], side + " wide: unnoticed");
            require(System.nanoTime() - from < 8_000_000_000L, side + " wide: took " + (System.nanoTime() - from) / 1_000_000 + " ms");
        }
    }

    /** On a printer with a bed of 420 mm the tools go as far as the bed. */
    static void theModellingToolsFillALargerPrinter() throws Exception {
        MeshModel wide = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", 400f, 300f, 350f);
        require(Math.abs(wide.maxX - wide.minX - 400f) < 0.01f && Math.abs(wide.maxZ - wide.minZ - 350f) < 0.01f, "a wide box");
        MeshModel sketch = ModelWorkbench.createExtrudedPolygon("sketch", new float[][]{{-200, -150}, {200, -150}, {200, 150}, {-200, 150}}, 300f);
        require(Math.abs(sketch.maxX - sketch.minX - 400f) < 0.01f, "a wide sketch");
        MeshModel row = ModelWorkbench.createArray("row", ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", 150f, 150f, 20f), 4, 420f, 420f, 500f);
        require(row.maxX - row.minX > 256f, "a row over the whole bed: " + (row.maxX - row.minX));
        Slicer.Config config = new Slicer.Config();
        config.bedX = 420f;
        require(PlateStore.packingWidth(config) == 420f, "files are laid out over the whole bed: " + PlateStore.packingWidth(config));
        for (float[] side : new float[][]{{420f, 420f}, {180f, 180f}, {Float.NaN, 180f}, {0f, 0.5f}, {9_000f, 5_000f}})
            require(ModelWorkbench.room(side[0]) == side[1], side[0] + " gives " + ModelWorkbench.room(side[0]));
    }

    /** What the app makes itself gives it nothing to warn about. */
    static void everyShapeOfTheWorkbenchIsSound() throws Exception {
        for (ModelWorkbench.Primitive shape : ModelWorkbench.Primitive.values()) for (float size : new float[]{8f, 40f, 150f}) {
            MeshModel made = MeshModel.read("made.stl", new java.io.ByteArrayInputStream(ModelWorkbench.toStoredStl(ModelWorkbench.create(shape, shape.label, size, size, size))));
            AppFilesCheck.require(!made.geometryReport().hasFaults(), shape + " of " + size + " mm: " + made.geometryReport().summary());
        }
    }
}
