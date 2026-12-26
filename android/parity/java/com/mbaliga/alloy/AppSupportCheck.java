package com.mbaliga.alloy;

import java.io.File;
import java.util.ArrayList;
import java.util.Random;

/** What support has to hold up: looks at the lines that are printed, and at nothing the support planner says. */
public final class AppSupportCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppSupportCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    /** Closed bodies, each a part of its own. */
    private static final class Shape {
        final ArrayList<Float> vertices = new ArrayList<>();
        final ArrayList<Integer> triangles = new ArrayList<>();
        final ArrayList<MeshModel.Part> parts = new ArrayList<>();
        String words = "";

        /** A box around a middle, turned about X, then Y, then Z; {@code top} scales its underside, so 0 gives a point that hangs down. */
        Shape box(double x, double y, double z, double width, double depth, double height, double aboutX, double aboutY, double aboutZ, double top) {
            int base = vertices.size() / 3, start = triangles.size() / 3;
            words += String.format(java.util.Locale.US, " box(%.3f, %.3f, %.3f, %.3f, %.3f, %.3f, %.2f, %.2f, %.2f, %.2f)", x, y, z, width, depth, height, aboutX, aboutY, aboutZ, top);
            double a = Math.toRadians(aboutX), b = Math.toRadians(aboutY), c = Math.toRadians(aboutZ);
            for (int corner = 0; corner < 8; corner++) {
                double under = corner < 4 ? top : 1, px = ((corner + 1) / 2 % 2 == 1 ? 0.5 : -0.5) * width * under, py = (corner % 4 > 1 ? 0.5 : -0.5) * depth * under, pz = (corner < 4 ? -0.5 : 0.5) * height;
                double qy = py * Math.cos(a) - pz * Math.sin(a), qz = py * Math.sin(a) + pz * Math.cos(a);
                double rx = px * Math.cos(b) + qz * Math.sin(b), rz = -px * Math.sin(b) + qz * Math.cos(b);
                vertices.add((float) (x + rx * Math.cos(c) - qy * Math.sin(c)));
                vertices.add((float) (y + rx * Math.sin(c) + qy * Math.cos(c)));
                vertices.add((float) (z + rz));
            }
            int[] faces = {0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7};
            for (int index = 0; index < faces.length; index++) triangles.add(base + faces[index]);
            parts.add(new MeshModel.Part("body " + parts.size(), start, triangles.size() / 3 - start));
            return this;
        }

        /** A ball that stands on the plate, with bumps all over. */
        Shape bumpy(double radius, int rings, double bump) {
            int start = triangles.size() / 3, base = vertices.size() / 3, around = rings * 2;
            for (int ring = 0; ring <= rings; ring++) for (int step = 0; step < around; step++) {
                double up = Math.PI * ring / rings, turn = Math.PI * step / rings, far = radius * (1 + bump * Math.sin(9 * up) * Math.sin(9 * turn));
                vertices.add((float) (far * Math.sin(up) * Math.cos(turn)));
                vertices.add((float) (far * Math.sin(up) * Math.sin(turn)));
                vertices.add((float) (radius - far * Math.cos(up)));
            }
            for (int ring = 0; ring < rings; ring++) for (int step = 0; step < around; step++) {
                int a = base + ring * around + step, b = base + ring * around + (step + 1) % around;
                if (ring > 0) for (int corner : new int[]{a, b, a + around}) triangles.add(ring == rings - 1 && corner == a + around ? base + rings * around : corner);
                if (ring < rings - 1) for (int corner : new int[]{ring == 0 ? base : b, b + around, a + around}) triangles.add(corner);
            }
            parts.add(new MeshModel.Part("ball", start, triangles.size() / 3 - start));
            return this;
        }

        MeshModel model() throws Exception {
            float[] corners = new float[vertices.size()];
            for (int index = 0; index < corners.length; index++) corners[index] = vertices.get(index);
            int[] faces = new int[triangles.size()];
            for (int index = 0; index < faces.length; index++) faces[index] = triangles.get(index);
            return MeshModel.generated("shape", corners, faces, parts);
        }
    }

    private static final double CELL = 0.25;

    private static Slicer.Result slice(MeshModel model, boolean supports) {
        Slicer.Config config = new Slicer.Config();
        config.supports = supports;
        return new Slicer().slice(model, config, null);
    }

    private static double length(Iterable<Slicer.Segment> lines) {
        double length = 0;
        for (Slicer.Segment line : lines) length += Math.hypot(line.a.x - line.b.x, line.a.y - line.b.y);
        return length;
    }

    private static void draw(boolean[][] sheet, Iterable<Slicer.Segment> lines) {
        for (Slicer.Segment line : lines) {
            int steps = 1 + (int) (Math.hypot(line.a.x - line.b.x, line.a.y - line.b.y) / CELL * 2);
            for (int step = 0; step <= steps; step++) {
                int x = (int) ((line.a.x + (line.b.x - line.a.x) * step / steps) / CELL), y = (int) ((line.a.y + (line.b.y - line.a.y) * step / steps) / CELL);
                sheet[Math.max(0, Math.min(sheet.length - 1, x))][Math.max(0, Math.min(sheet.length - 1, y))] = true;
            }
        }
    }

    /** The first printed place with nothing under it within this far, or null. */
    private static String inTheAir(Slicer.Result result, double reach) {
        int size = (int) (180 / CELL), room = (int) Math.ceil(reach / CELL);
        ArrayList<boolean[][]> held = new ArrayList<>();
        for (Slicer.Layer layer : result.layers) {
            boolean[][] now = new boolean[size][size];
            ArrayList<Slicer.Segment> model = new ArrayList<>(layer.segments);
            model.removeAll(new java.util.HashSet<>(layer.supportSegments));
            draw(now, lines(layer.perimeterSegments)); // infill lies on infill, which has room between its lines
            if (layer.index > 0) {
                boolean[][] below = held.get(held.size() - 1);
                for (int x = 0; x < size; x++) for (int y = 0; y < size; y++) {
                    if (!now[x][y]) continue;
                    boolean stands = false;
                    for (int i = Math.max(0, x - room); i <= Math.min(size - 1, x + room) && !stands; i++)
                        for (int j = Math.max(0, y - room); j <= Math.min(size - 1, y + room) && !stands; j++)
                            stands = below[i][j] && Math.hypot(i - x, j - y) <= room;
                    if (!stands) for (int back = Math.max(0, layer.index - 3); back < layer.index && !stands; back++)
                        for (Slicer.Segment line : result.layers.get(back).supportSegments) stands |= distance(line, (x + 0.5) * CELL, (y + 0.5) * CELL) <= reach + CELL;
                    if (!stands) return String.format(java.util.Locale.US, "at %.1f, %.1f and %.1f mm up", x * CELL, y * CELL, layer.z);
                }
            }
            draw(now, model);
            held.clear();
            held.add(now);
        }
        return null;
    }

    /** Without the specks at a sharp tip, which are shorter than the nozzle is wide. */
    private static ArrayList<Slicer.Segment> lines(ArrayList<Slicer.Segment> walls) {
        ArrayList<Slicer.Segment> lines = new ArrayList<>();
        for (Slicer.Segment line : walls) {
            double around = 0;
            for (Slicer.Segment other : walls) if (around < 0.5 && distance(other, line.a.x, line.a.y) < 0.3) around += Math.hypot(other.a.x - other.b.x, other.a.y - other.b.y);
            if (around >= 0.5) lines.add(line);
        }
        return lines;
    }

    private static double distance(Slicer.Segment line, double x, double y) {
        double dx = line.b.x - line.a.x, dy = line.b.y - line.a.y, part = ((x - line.a.x) * dx + (y - line.a.y) * dy) / Math.max(1e-9, dx * dx + dy * dy);
        part = Math.max(0, Math.min(1, part));
        return Math.hypot(line.a.x + dx * part - x, line.a.y + dy * part - y);
    }

    static void aNarrowArmIsHeldWhicheverWayItPoints() throws Exception {
        for (double width : new double[]{0.6, 1, 1.5, 2, 2.4, 3}) for (double turn : new double[]{0, 1, 7, 45, 90}) for (double aside : new double[]{0, 1.25}) {
            // The second body only moves the arm across the lines of the plate.
            Shape shape = new Shape().box(0, 0, 10, 10, 10, 20, 0, 0, 0, 1).box(20 * Math.cos(Math.toRadians(turn)), 20 * Math.sin(Math.toRadians(turn)), 16.5, 40, width, 3, 0, 0, turn, 1)
                    .box(0, -40 - aside, 1, 4, 4, 2, 0, 0, 0, 1);
            Slicer.Result result = slice(shape.model(), true);
            require(inTheAir(result, 2.7) == null, width + " mm wide, turned " + turn + ": " + inTheAir(result, 2.7));
            require(Slicer.notes(result).toString().indexOf("in the air") < 0, width + " mm wide, turned " + turn + ": " + Slicer.notes(result));
        }
    }

    static void whatHangsDownToAPointOrAnEdgeIsHeld() throws Exception {
        for (double under : new double[]{0, 0.05}) for (double turn : new double[]{0, 30, 90}) {
            Shape shape = new Shape().box(0, 0, 10, 6, 6, 20, 0, 0, 0, 1).box(12, 0, 18.5, 24, 4, 3, 0, 0, 0, 1);
            shape.box(21, 0, 12, under == 0 ? 4 : 1, 4, 11, 0, 0, turn, under);
            require(inTheAir(slice(shape.model(), false), 1) != null, "the spike needs support");
            Slicer.Result result = slice(shape.model(), true);
            require(inTheAir(result, 2.7) == null, "point " + under + ", turned " + turn + ": " + inTheAir(result, 2.7));
        }
    }

    static void whatStartsJustAboveThePlateIsHeld() throws Exception {
        for (double above : new double[]{0.15, 0.21, 0.29, 0.31, 0.45, 0.61}) {
            MeshModel model = new Shape().box(0, 0, 2, 8, 8, 4, 0, 0, 0, 1).box(20.7, 10.4, above + 2, 1.5, 1.5, 4, 0, 0, 0, 1).model();
            Slicer.Result result = slice(model, true);
            require(inTheAir(result, 2.7) == null && !Slicer.notes(result).toString().contains("in the air"), above + " mm up: " + Slicer.notes(result));
        }
    }

    /** Lines that the model keeps from reaching their place are left out, and then nothing else may count on them. */
    static void bumpsAreHeldAlsoWhereALineIsLeftOut() throws Exception {
        for (int rings : new int[]{20, 30}) for (double radius : new double[]{10, 60}) {
            MeshModel model = new Shape().bumpy(radius, rings, 0.03).model();
            require(model.geometryReport().boundaryEdges == 0 && model.geometryReport().nonManifoldEdges == 0, "ball");
            Slicer.Result result = slice(model, true);
            require(!Slicer.notes(result).toString().contains("in the air"), rings + " rings, " + radius + " mm: " + Slicer.notes(result));
        }
    }

    /** The first layers of a sharp tip are specks. They stand on the support, and the tip stands on them. */
    static void aSharpTipIsHeldAndNotCalledUnheld() throws Exception {
        for (double thick : new double[]{0.8, 1.6, 4}) for (double tall : new double[]{5, 20, 40}) {
            Shape shape = new Shape().box(0, 0, 2, 8, 8, 4, 0, 0, 0, 1).box(20.7, 10.4, 10 + tall / 2, thick, thick, tall, 0, 0, 0, 0);
            Slicer.Result result = slice(shape.model(), true);
            float first = 0, top = 0;
            for (Slicer.Layer layer : result.layers) {
                if (!layer.supportSegments.isEmpty()) top = layer.z;
                if (first == 0) for (Slicer.Segment line : layer.perimeterSegments) if (line.a.x > 92) first = layer.z;
            }
            require(first > 10 && first - top < 0.5, thick + " by " + tall + " starts at " + first + " and support ends at " + top);
            require(!Slicer.notes(result).toString().contains("in the air"), thick + " by " + tall + ": " + Slicer.notes(result));
        }
    }

    /** Whatever the shape, nothing starts in the air without a word: it is held, or the file says that it is not. */
    static void nothingStartsInTheAirUnsaid() throws Exception {
        Random random = new Random(Long.getLong("seed", 8));
        int said = 0, saidWithout = 0, rounds = Integer.getInteger("rounds", 60);
        for (int round = 0; round < rounds; round++) {
            Shape shape = new Shape().box(0, 0, 3, 6, 6, 34, 0, 0, 0, 1);
            for (int body = 1 + random.nextInt(4); body > 0; body--) {
                boolean narrow = random.nextBoolean(), straight = random.nextInt(3) == 0;
                shape.box(random.nextDouble() * 40 - 20, random.nextDouble() * 40 - 20, 6 + random.nextDouble() * 12, 2 + random.nextDouble() * 22,
                        narrow ? 0.9 + random.nextDouble() * 2 : 2 + random.nextDouble() * 12, 1 + random.nextDouble() * 8,
                        straight ? 0 : random.nextDouble() * 70 - 35, straight ? 0 : random.nextDouble() * 70 - 35, random.nextInt(3) == 0 ? 0 : random.nextDouble() * 180, random.nextInt(4) == 0 ? 0 : 1);
            }
            MeshModel model = shape.model();
            Slicer.Result held = slice(model, true), bare = slice(model, false);
            String where = inTheAir(held, 2.7), note = Slicer.notes(held).toString();
            if (note.contains("in the air")) said++;
            require(where == null || note.contains("in the air"), "round " + round + " " + where + shape.words);
            require(GcodeSafetyValidator.inspect(held.gcode, new Slicer.Config()).isValid(), "round " + round);
            boolean airborne = starts(bare), told = Slicer.notes(bare).toString().contains("in the air");
            if (told) saidWithout++;
            require(!airborne || told, "without supports, round " + round + shape.words);
        }
        require(said * 20 <= rounds, said + " of " + rounds + " were not held");
        require(saidWithout * 3 > rounds, "without supports most of these start in the air: " + saidWithout);
    }

    /** Whether any printed patch of a layer has nothing at all under it. */
    /** The same ball from few and from very many triangles needs the same support. */
    static void aDetailedModelIsHeldToo() throws Exception {
        Slicer.Config config = new Slicer.Config();
        config.supports = true;
        double[] held = new double[2];
        for (int turn = 0; turn < 2; turn++) {
            MeshModel model = new Shape().bumpy(30, turn == 0 ? 60 : 400, 0).model();
            require(turn == 0 || model.triangles.length / 3 > 600_000, "" + model.triangles.length / 3);
            require(PreparationValidator.validate(model, config, null).errors.isEmpty(), "" + PreparationValidator.validate(model, config, null).errors);
            Slicer.Result result = slice(model, true);
            for (Slicer.Layer layer : result.layers) held[turn] += length(layer.supportSegments);
            String hangs = inTheAir(result, 2.5);
            require(hangs == null, hangs);
        }
        require(held[0] > 100 && Math.abs(held[1] / held[0] - 1) < 0.1, held[0] + " " + held[1]);
    }

    private static boolean starts(Slicer.Result result) {
        int size = (int) (180 / CELL);
        boolean[][] below = null;
        for (Slicer.Layer layer : result.layers) {
            boolean[][] now = new boolean[size][size], seen = new boolean[size][size];
            draw(now, lines(layer.perimeterSegments));
            if (below != null) for (int x = 0; x < size; x++) for (int y = 0; y < size; y++) {
                if (!now[x][y] || seen[x][y]) continue;
                boolean stands = false;
                java.util.ArrayDeque<int[]> open = new java.util.ArrayDeque<>();
                open.add(new int[]{x, y});
                seen[x][y] = true;
                while (!open.isEmpty()) {
                    int[] at = open.remove();
                    // Infill lines lie apart, but the wall around them joins them.
                    for (int i = Math.max(0, at[0] - 4); i <= Math.min(size - 1, at[0] + 4); i++) for (int j = Math.max(0, at[1] - 4); j <= Math.min(size - 1, at[1] + 4); j++) {
                        stands |= below[i][j];
                        if (Math.abs(i - at[0]) < 3 && Math.abs(j - at[1]) < 3 && now[i][j] && !seen[i][j]) { seen[i][j] = true; open.add(new int[]{i, j}); }
                    }
                }
                if (!stands) return true;
            }
            draw(now, layer.segments);
            below = now;
        }
        return false;
    }

    static void aFloatingPartIsNamedWithSupportsOnToo() throws Exception {
        MeshModel model = new Shape().box(0, 0, 5, 10, 10, 10, 0, 0, 0, 1).box(20, 0, 31, 10, 2, 2, 0, 0, 0, 1).model();
        for (boolean supports : new boolean[]{false, true}) {
            Slicer.Config config = new Slicer.Config();
            config.supports = supports;
            String warnings = PreparationValidator.validate(model, config, null).warnings.toString();
            require(warnings.contains("body 1 starts 30.0 mm above the bed"), "supports " + supports + ": " + warnings);
            require(warnings.contains("turn supports on") == !supports, "supports " + supports + ": " + warnings);
        }
        require(length(slice(model, true).layers.get(100).supportSegments) > 8, "and it is held");
        require(inTheAir(slice(model, true), 2.7) == null, "all along");
    }
}
