package com.mbaliga.alloy;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Random;

/** Looks at the printing moves of the finished G-code: whether the plastic of each layer is what the shape there holds, and what is said about the rest. */
public final class AppWallCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppWallCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    /** Upright bodies on the plate. The upper end is pushed aside by {@code lean} for each millimetre of height. */
    private static final class Bodies {
        final ArrayList<Float> vertices = new ArrayList<>();
        final ArrayList<Integer> triangles = new ArrayList<>();
        final double height, lean;
        double turn;

        Bodies(double height, double lean) { this.height = height; this.lean = lean; }

        /** Corners as x, y, x, y, against the clock and without a dent. */
        Bodies flat(double... corners) {
            int count = corners.length / 2, base = ends(corners);
            for (int at = 0; at < count; at++) {
                side(base, count, at, (at + 1) % count);
                if (at > 0 && at < count - 1) { face(base, base + at + 1, base + at); face(base + count, base + count + at, base + count + at + 1); }
            }
            return this;
        }

        /** The wall between two outlines with as many corners. */
        Bodies ring(double[] outside, double[] inside) {
            int count = outside.length / 2, outer = ends(outside), inner = ends(inside);
            for (int at = 0; at < count; at++) {
                int next = (at + 1) % count;
                side(outer, count, at, next);
                side(inner, count, next, at);
                face(outer + at, inner + next, outer + next); face(outer + at, inner + at, inner + next);
                face(outer + count + at, outer + count + next, inner + count + next); face(outer + count + at, inner + count + next, inner + count + at);
            }
            return this;
        }

        private int ends(double[] corners) {
            int base = vertices.size() / 3;
            for (int top = 0; top < 2; top++) for (int at = 0; at < corners.length; at += 2) {
                vertices.add((float) (corners[at] * Math.cos(turn) - corners[at + 1] * Math.sin(turn) + top * height * lean));
                vertices.add((float) (corners[at] * Math.sin(turn) + corners[at + 1] * Math.cos(turn)));
                vertices.add((float) (top * height));
            }
            return base;
        }

        private void side(int base, int count, int from, int to) {
            face(base + from, base + to, base + count + to);
            face(base + from, base + count + to, base + count + from);
        }

        private void face(int a, int b, int c) { triangles.add(a); triangles.add(b); triangles.add(c); }

        MeshModel model() throws Exception { return MeshModel.generated("walls", vertices, triangles, null); }
    }

    private static double[] circle(double radius, int corners, double x, double y) {
        double[] circle = new double[corners * 2];
        for (int at = 0; at < corners; at++) {
            circle[2 * at] = x + radius * Math.cos(2 * Math.PI * at / corners);
            circle[2 * at + 1] = y + radius * Math.sin(2 * Math.PI * at / corners);
        }
        return circle;
    }

    private static double[] square(double half) { return new double[]{-half, -half, half, -half, half, half, -half, half}; }

    /** A printing move with the width that its plastic gives it. */
    private static final class Line {
        final int layer;
        final double ax, ay, bx, by, width;
        Line(int layer, double ax, double ay, double bx, double by, double width) { this.layer = layer; this.ax = ax; this.ay = ay; this.bx = bx; this.by = by; this.width = width; }
        double area() { return Math.hypot(bx - ax, by - ay) * width; }
    }

    private static ArrayList<Line> lines(Slicer.Result result, Slicer.Config config) {
        ArrayList<Line> lines = new ArrayList<>();
        double x = 0, y = 0, thread = Math.PI * config.filamentDiameter * config.filamentDiameter / 4;
        int layer = -1;
        for (String row : result.gcode.toString().split("\n")) {
            if (row.startsWith(";LAYER:")) layer++;
            if (!row.startsWith("G1 ") && !row.startsWith("G0 ")) continue;
            double nextX = x, nextY = y, fed = 0;
            for (String word : row.split(" ")) {
                if (word.startsWith("X")) nextX = Double.parseDouble(word.substring(1));
                if (word.startsWith("Y")) nextY = Double.parseDouble(word.substring(1));
                if (word.startsWith("E")) fed = Double.parseDouble(word.substring(1));
            }
            double length = Math.hypot(nextX - x, nextY - y);
            if (layer >= 0 && fed > 0 && length > 1e-6) lines.add(new Line(layer, x, y, nextX, nextY, fed * thread / length / config.layerHeight / config.extrusionMultiplier));
            x = nextX;
            y = nextY;
        }
        return lines;
    }

    private static Slicer.Config solid(double nozzle, int walls) {
        Slicer.Config config = new Slicer.Config();
        config.nozzle = (float) nozzle;
        config.layerHeight = config.firstLayerHeight = (float) (nozzle / 2);
        config.perimeters = walls;
        config.infill = 1f;
        return config;
    }

    /** What the model covers halfway up a layer, and what the lines there cover, on a sheet of small squares. Null when every square is as it should be. */
    private static String wrong(MeshModel model, Slicer.Config config, double[] shares) throws Exception {
        Slicer.Result result = new Slicer().slice(model, config, null);
        ArrayList<Line> lines = lines(result, config);
        double shiftX = config.bedX / 2 - (model.minX + model.maxX) / 2, shiftY = config.bedY / 2 - (model.minY + model.maxY) / 2;
        String said = "" + Slicer.notes(result), wrong = null;
        int layer = result.layers.size() / 2;
        double z = (layer + 0.5) * config.layerHeight, laid = 0, cell = config.nozzle / 10;
        int wide = (int) ((model.maxX - model.minX) / cell) + 20, deep = (int) ((model.maxY - model.minY) / cell) + 20, in = 0, bare = 0, spilt = 0;
        double left = model.minX + shiftX - 10 * cell, front = model.minY + shiftY - 10 * cell;
        boolean[][] covered = new boolean[wide][deep], printed = new boolean[wide][deep];
        for (int y = 0; y < deep; y++) cross(model, z, front + (y + 0.5) * cell - shiftY, left - shiftX, cell, covered, y);
        for (Line line : lines) if (line.layer == layer) {
            laid += line.area();
            double length = Math.hypot(line.bx - line.ax, line.by - line.ay), half = line.width / 2;
            for (double along = 0; along <= length + half; along += cell / 2) for (double aside = -half; aside <= half; aside += cell / 2) {
                double t = Math.min(along, length) / length, px = line.ax + (line.bx - line.ax) * t - (line.by - line.ay) / length * aside, py = line.ay + (line.by - line.ay) * t + (line.bx - line.ax) / length * aside;
                int cx = (int) ((px - left) / cell), cy = (int) ((py - front) / cell);
                if (cx >= 0 && cy >= 0 && cx < wide && cy < deep) printed[cx][cy] = true;
            }
        }
        for (int x = 0; x < wide; x++) for (int y = 0; y < deep; y++) {
            if (covered[x][y]) { in++; if (!printed[x][y]) bare++; } else if (printed[x][y]) spilt++;
        }
        double ratio = laid / (in * cell * cell), open = (double) bare / in;
        if (shares != null) { shares[0] = ratio; shares[1] = open; }
        boolean named = said.contains("thinner than one line") || said.contains("do not add up");
        if (ratio > 1.25 && !said.contains("do not add up")) wrong = "too much plastic";
        if ((ratio < 0.85 || open > 0.17) && !named) wrong = "too little plastic";
        return wrong == null ? null : String.format(Locale.US, "%s: %.2f of the shape, %.2f of it bare, %.2f beside it, %s", wrong, ratio, open, (double) spilt / in, said);
    }

    /** The winding of the solid along one row of squares. */
    private static void cross(MeshModel model, double z, double y, double left, double cell, boolean[][] covered, int row) {
        int[] turns = new int[covered.length + 1];
        for (int at = 0; at < model.triangles.length; at += 3) {
            double[] xs = new double[2], ys = new double[2];
            boolean up = false;
            int cuts = 0;
            for (int side = 0; side < 3; side++) {
                int a = model.triangles[at + side] * 3, b = model.triangles[at + (side + 1) % 3] * 3;
                double az = model.vertices[a + 2] - z, bz = model.vertices[b + 2] - z;
                if (az > 0 == bz > 0) continue;
                double t = az / (az - bz);
                int slot = bz > 0 ? 0 : 1;
                xs[slot] = model.vertices[a] + (model.vertices[b] - model.vertices[a]) * t;
                ys[slot] = model.vertices[a + 1] + (model.vertices[b + 1] - model.vertices[a + 1]) * t;
                cuts++;
            }
            if (cuts != 2 || ys[0] > y == ys[1] > y) continue;
            double x = xs[0] + (xs[1] - xs[0]) * (y - ys[0]) / (ys[1] - ys[0]);
            int column = (int) Math.ceil((x - left) / cell - 0.5);
            if (column < covered.length) turns[Math.max(0, column)] += ys[1] > ys[0] ? 1 : -1;
        }
        int winding = 0;
        for (int x = 0; x < covered.length; x++) { winding += turns[x]; covered[x][row] = winding != 0; }
    }

    static void aThinWallIsFilledOnceFromSideToSide() throws Exception {
        StringBuilder wrong = new StringBuilder();
        for (double nozzle : new double[]{0.2, 0.4, 0.6, 0.8}) for (int walls = 1; walls <= 3; walls++)
            for (double share : new double[]{0.7, 0.85, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 4, 4.5, 5, 6}) {
                double thick = share * nozzle, high = nozzle * 2.5;
                MeshModel[] shapes = {
                        new Bodies(high, 0).ring(square(9), square(9 - thick)).model(),
                        new Bodies(high, 0).ring(circle(9, 60, 0, 0), circle(9 - thick, 60, 0, 0)).model(),
                        new Bodies(high, 0.3).flat(0, 0, 20, 0, 20, thick, 0, thick).model()};
                for (int shape = 0; shape < shapes.length; shape++) {
                    String found = wrong(shapes[shape], solid(nozzle, walls), null);
                    if (found != null) wrong.append(String.format(Locale.US, "%n%s %.2f mm, nozzle %.1f, %d walls: %s", new String[]{"square tube", "round tube", "leaning rib"}[shape], thick, nozzle, walls, found));
                }
            }
        require(wrong.length() == 0, wrong.toString());
    }

    static void whatIsThinnerThanALineIsNamed() throws Exception {
        for (double thick : new double[]{0.1, 0.2}) {
            Slicer.Result result = new Slicer().slice(new Bodies(1, 0).flat(0, 0, 20, 0, 20, 5, 0, 5).flat(20, 0, 40, 0, 40, thick, 20, thick).model(), solid(0.4, 2), null);
            require(("" + Slicer.notes(result)).contains("thinner than one line"), thick + " " + Slicer.notes(result));
        }
        Slicer.Result plain = new Slicer().slice(new Bodies(1, 0).flat(square(8)).model(), solid(0.4, 2), null);
        require(Slicer.notes(plain).isEmpty(), "" + Slicer.notes(plain));
    }

    /** Ribs, wedges, tubes and discs of any thickness, thrown over each other. */
    static void anyMixOfWallsHoldsItsOwnPlastic() throws Exception {
        StringBuilder wrong = new StringBuilder();
        double sum = 0;
        int count = 260, named = 0;
        for (int seed = 0; seed < count; seed++) {
            Random random = new Random(seed);
            double nozzle = new double[]{0.2, 0.4, 0.6, 0.8}[random.nextInt(4)];
            Bodies bodies = new Bodies(nozzle * 2.5, random.nextInt(3) == 0 ? random.nextDouble() * 0.6 : 0);
            for (int body = 1 + random.nextInt(4); body > 0; body--) {
                double length = 4 + random.nextDouble() * 16, thick = nozzle * (0.7 + random.nextDouble() * 6), other = nozzle * (0.7 + random.nextDouble() * 6), x = random.nextDouble() * 12, y = random.nextDouble() * 12;
                bodies.turn = random.nextInt(3) == 0 ? 0 : random.nextDouble() * 6;
                int corners = 12 + random.nextInt(50);
                switch (random.nextInt(4)) {
                    case 0: bodies.flat(x, y, x + length, y, x + length, y + thick, x, y + thick); break;
                    case 1: bodies.flat(x, y, x + length, y, x + length, y + other, x, y + thick); break;
                    case 2: bodies.flat(circle(1 + length / 4, corners, x, y)); break;
                    default: double radius = 2 + length / 3; if (radius > thick + 0.3) bodies.ring(circle(radius, corners, x, y), circle(radius - thick, corners, x, y)); else bodies.flat(circle(radius, corners, x, y));
                }
            }
            double[] shares = new double[2];
            String found = wrong(bodies.model(), solid(nozzle, 1 + random.nextInt(4)), shares);
            sum += shares[0];
            if (found != null) wrong.append("\nseed ").append(seed).append(": ").append(found);
        }
        require(wrong.length() == 0, wrong.toString());
        // The infill reaches a quarter of a line into the walls, to hold on to them.
        require(sum / count > 0.95 && sum / count < 1.08, "on average " + sum / count);
    }

    /** A box with an arm: from {@code from} up, {@code length} out. */
    private static MeshModel arm(double length, double width) throws Exception {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        AppFilesCheck.solid(vertices, triangles, 0, 10, 0, 10, 0, 20);
        AppFilesCheck.solid(vertices, triangles, 5, (float) (10 + length), (float) (5 - width / 2), (float) (5 + width / 2), 15, 18);
        return MeshModel.generated("arm", vertices, triangles, null);
    }

    /** Two posts, or four walls, with a lid that lies over the gap between them. */
    private static MeshModel lid(double gap, boolean closed) throws Exception {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        float all = (float) gap + 6;
        AppFilesCheck.solid(vertices, triangles, 0, 3, 0, all, 0, 12);
        AppFilesCheck.solid(vertices, triangles, all - 3, all, 0, all, 0, 12);
        if (closed) AppFilesCheck.solid(vertices, triangles, 0, all, 0, 3, 0, 12);
        if (closed) AppFilesCheck.solid(vertices, triangles, 0, all, all - 3, all, 0, 12);
        AppFilesCheck.solid(vertices, triangles, 0, all, 0, all, 10, 12);
        return MeshModel.generated("lid", vertices, triangles, null);
    }

    private static void says(String what, MeshModel model, boolean supports, String wanted) throws Exception {
        Slicer.Config config = new Slicer.Config();
        config.supports = supports;
        List<String> before = PreparationValidator.validate(model, config, null).warnings;
        List<String> after = Slicer.notes(new Slicer().slice(model, config, null));
        for (List<String> said : java.util.Arrays.asList(before, after)) {
            String found = "";
            for (String line : said) if (line.contains("over nothing") || line.contains("hang beside")) found += line;
            require(wanted == null ? found.isEmpty() : found.contains(wanted), what + (said == before ? " before slicing: " : " in the result: ") + said);
        }
        if (wanted != null) require(before.toString().contains("Turn supports on") && after.toString().contains("Turn supports on"), what + " " + before + after);
    }

    static void whatHangsOverNothingIsNamedWithItsHeight() throws Exception {
        says("a long arm", arm(30, 8), false, "30 mm out over nothing at 15.0 mm");
        says("a narrow arm", arm(30, 1.5), false, "30 mm out over nothing at 15.0 mm");
        says("a short arm", arm(4, 8), false, "4 mm out over nothing at 15.0 mm");
        says("a table", lid(30, false), false, "over nothing at 10.0 mm");
        says("a closed box", lid(30, true), false, "over nothing at 10.0 mm");
        says("a gap that is too wide", lid(12, false), false, "over nothing at 10.0 mm");
        for (boolean supports : new boolean[]{false, true}) {
            says("a small ledge", arm(2, 8), supports, null);
            says("a bridge", lid(9, false), supports, null);
            says("a small box", lid(6, true), supports, null);
        }
        says("a long arm", arm(30, 8), true, null);
        says("a table", lid(30, false), true, null);
        says("a closed box", lid(30, true), true, null);
    }

    /** The bottom of a wide ball is nearly flat, and a cone that stands on its tip leans out all the way. */
    static void aSlopeThatIsNearlyFlatIsNamed() throws Exception {
        for (double degrees : new double[]{8, 45}) {
            double[] tip = circle(3, 60, 0, 0), wide = circle(3 + 2.4 / Math.tan(Math.toRadians(degrees)), 60, 0, 0);
            Bodies cone = new Bodies(2.4, 0).flat(tip);
            for (int at = 0; at < 120; at++) cone.vertices.set(180 + at / 2 * 3 + at % 2, (float) wide[at]);
            says("a slope of " + degrees, cone.model(), false, degrees < 10 ? "hang beside the layer below" : null);
        }
    }

    static void aPlaceThatStartsInTheAirIsToldOnce() throws Exception {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        AppFilesCheck.solid(vertices, triangles, 0, 10, 0, 10, 0, 10);
        AppFilesCheck.solid(vertices, triangles, 20, 30, 0, 10, 5, 10);
        MeshModel.Part[] parts = {new MeshModel.Part("low", 0, 12), new MeshModel.Part("high", 12, 12)};
        List<String> two = PreparationValidator.validate(MeshModel.generated("two", vertices, triangles, new ArrayList<>(java.util.Arrays.asList(parts))), new Slicer.Config(), null).warnings;
        List<String> one = PreparationValidator.validate(MeshModel.generated("one", vertices, triangles, null), new Slicer.Config(), null).warnings;
        require(count(two, "in the air") == 1, "" + two);
        require(count(one, "in the air") == 1 && one.toString().contains("5.0 mm"), "" + one);
    }

    /** A step, and the floor of a tray, against the same block with a flat top. */
    static void flatPlacesThatStayOpenAreNamed() throws Exception {
        for (boolean supports : new boolean[]{false, true}) for (String what : new String[]{"step", "tray", "roof", "block", "solid step", "low step"}) {
            ArrayList<Float> vertices = new ArrayList<>();
            ArrayList<Integer> triangles = new ArrayList<>();
            boolean tray = what.equals("tray") || what.equals("roof");
            AppFilesCheck.solid(vertices, triangles, 0, 30, 0, 20, what.equals("roof") ? 8 : 0, what.equals("low step") ? 19.6f : what.equals("roof") ? 20 : 10);
            AppFilesCheck.solid(vertices, triangles, 0, tray ? 3 : what.equals("block") ? 30 : 15, 0, 20, 0, 20);
            if (tray) AppFilesCheck.solid(vertices, triangles, 27, 30, 0, 20, 0, 20);
            MeshModel model = MeshModel.generated(what, vertices, triangles, null);
            Slicer.Config config = new Slicer.Config();
            config.supports = supports;
            if (what.equals("solid step")) config.infill = 1f;
            for (List<String> said : java.util.Arrays.asList(PreparationValidator.validate(model, config, null).warnings, Slicer.notes(new Slicer().slice(model, config, null)))) {
                boolean named = count(said, "open infill") == 1;
                require(named == (what.equals("step") || tray), what + " " + said);
                require(!named || said.toString().contains(what.equals("roof") ? "at 8.0 mm" : "at 10.0 mm"), what + " " + said);
            }
        }
    }

    /** Squares with one wall and nothing else have only right angles, so every move of the file can be worked out by itself. */
    static void theTimeCountsSpeedingUpAndPullingBack() throws Exception {
        for (int posts = 1; posts <= 2; posts++) for (double acceleration : new double[]{1_000, 6_000}) {
            Slicer.Config config = new Slicer.Config();
            config.perimeters = 1;
            config.infill = 0f;
            config.topLayers = config.bottomLayers = 0;
            config.nativeSettings.put("default_acceleration", "" + acceleration);
            ArrayList<Float> vertices = new ArrayList<>();
            ArrayList<Integer> triangles = new ArrayList<>();
            for (int post = 0; post < posts; post++) AppFilesCheck.solid(vertices, triangles, post * 80, post * 80 + 60, 0, 60, 0, 20);
            Slicer.Result result = new Slicer().slice(MeshModel.generated("posts", vertices, triangles, null), config, null);
            double x = 0, y = 0, seconds = 0, from = 0;
            int pulls = 0;
            String[] rows = result.gcode.toString().split("\n");
            ArrayList<double[]> moves = new ArrayList<>(); // distance and speed; no distance for a stop
            for (String row : rows) {
                double nextX = x, nextY = y, fed = 0, speed = 0, height = 0;
                if (!row.startsWith("G1 ") && !row.startsWith("G0 ")) continue;
                if (row.startsWith("G1 E-1.0")) break; // the end of the print
                for (String word : row.substring(3).split(" ")) {
                    double value = Double.parseDouble(word.substring(1));
                    switch (word.charAt(0)) { case 'X': nextX = value; break; case 'Y': nextY = value; break; case 'Z': height = value; break; case 'E': fed = value; break; default: speed = value / 60; }
                }
                double far = Math.hypot(nextX - x, nextY - y);
                if (far > 0) moves.add(new double[]{far, speed});
                else {
                    moves.add(new double[]{0, 0});
                    seconds += height > 0 ? 0.2 / 12 + 12 / 1_500d : 0.8 / 30 + 30 / 1_500d;
                    if (height == 0) { pulls++; require(Math.abs(fed) == 0.8, row); }
                }
                x = nextX;
                y = nextY;
            }
            for (int at = 0; at < moves.size(); at++) {
                double far = moves.get(at)[0], speed = moves.get(at)[1], to = at + 1 < moves.size() && moves.get(at + 1)[0] > 0 ? 9 : 0;
                if (far == 0) { from = 0; continue; }
                double peak = Math.min(speed, Math.sqrt(acceleration * far + (from * from + to * to) / 2));
                seconds += (2 * peak - from - to) / acceleration + (far - (2 * peak * peak - from * from - to * to) / 2 / acceleration) / peak;
                from = to;
            }
            require(posts == 1 ? pulls == 0 : pulls >= 200, pulls + " pulls");
            // Straight on after the short hop to where a layer starts, the head need not slow down; that is left out here.
            near(result.printTimeSeconds, seconds, 0.02, posts + " posts at " + acceleration);
        }
    }

    private static void near(double got, double wanted, double share, String what) {
        require(Math.abs(got / wanted - 1) < share, what + ": " + got + " s and not " + wanted);
    }

    static void theLimitsSayWhatTheFileDoes() throws Exception {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        AppFilesCheck.solid(vertices, triangles, 0, 10, 0, 10, 0, 2);
        AppFilesCheck.solid(vertices, triangles, 30, 40, 0, 10, 0, 2);
        Slicer.Config config = new Slicer.Config();
        config.nativeSettings.put("retract_length", "0.8");
        String gcode = new Slicer().slice(MeshModel.generated("two", vertices, triangles, null), config, null).gcode.toString();
        java.util.regex.Matcher pulled = java.util.regex.Pattern.compile("G1 E-([0-9.]+) F\\d+\nG0 X").matcher(gcode);
        require(pulled.find(), "no retraction");
        String length = FieldValues.text(Float.parseFloat(pulled.group(1)), 2);
        require(count(OfflineLimits.unused(config), "always " + length + " mm") == 1, length + " " + OfflineLimits.unused(config));
    }

    private static int count(List<String> lines, String words) {
        int count = 0;
        for (String line : lines) if (line.contains(words)) count++;
        return count;
    }
}
