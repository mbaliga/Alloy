package com.mbaliga.alloy;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Random;

/** Files whose faces have more than three corners: what is printed is the shape that the outline has. test_app_files.py runs these one by one. */
public final class AppFacesCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppFacesCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    // ---- outlines, as lists of { x, y }

    private static double area(List<double[]> outline) {
        double twice = 0;
        for (int at = 0; at < outline.size(); at++) {
            double[] a = outline.get(at), b = outline.get((at + 1) % outline.size());
            twice += a[0] * b[1] - a[1] * b[0];
        }
        return twice / 2;
    }

    private static double turn(double[] a, double[] b, double[] c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }

    private static boolean cross(double[] a, double[] b, double[] c, double[] d) {
        return turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0;
    }

    private static boolean inside(List<double[]> outline, double x, double y) {
        boolean in = false;
        for (int at = 0; at < outline.size(); at++) {
            double[] a = outline.get(at), b = outline.get((at + 1) % outline.size());
            if (a[1] > y != b[1] > y && x < a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) in = !in;
        }
        return in;
    }

    /** Random points, joined so that no two sides cross: whenever two do, the way between them is turned round. */
    private static List<double[]> simple(Random random, int corners) {
        List<double[]> outline = new ArrayList<>();
        // Whole numbers give corners on one line and corners straight above each other.
        while (outline.size() < corners) {
            double[] point = {random.nextInt(60), random.nextInt(60)};
            if (outline.stream().noneMatch(other -> other[0] == point[0] && other[1] == point[1])) outline.add(point);
        }
        for (int round = 0; round < 400; round++) {
            boolean crossed = false;
            for (int one = 0; one < corners; one++) for (int two = one + 2; two < corners; two++) {
                if (one == 0 && two == corners - 1) continue;
                if (!cross(outline.get(one), outline.get(one + 1), outline.get(two), outline.get((two + 1) % corners))) continue;
                Collections.reverse(outline.subList(one + 1, two + 1));
                crossed = true;
            }
            if (!crossed) {
                for (int at = 0; at < corners; at++) {
                    double[] a = outline.get(at), b = outline.get((at + 1) % corners), c = outline.get((at + 2) % corners);
                    if (turn(a, b, c) == 0 && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0) return null;
                }
                if (area(outline) < 0) Collections.reverse(outline);
                return outline;
            }
        }
        return null;
    }

    /** The outline with a way in to the hole and out again along the same line, which is how a face with a hole is written. */
    private static List<double[]> withHole(List<double[]> outline, List<double[]> hole) {
        List<double[]> way = new ArrayList<>(hole);
        if (area(way) > 0) Collections.reverse(way);
        for (int from = 0; from < outline.size(); from++) for (int to = 0; to < way.size(); to++) {
            double[] a = outline.get(from), b = way.get(to);
            if (!open(outline, a, b) || !open(way, a, b)) continue;
            // A corner that a line already ends at is there twice, and only one of the two looks towards this hole.
            double[] last = outline.get((from + outline.size() - 1) % outline.size()), next = outline.get((from + 1) % outline.size());
            boolean left = turn(last, a, b) > 0, right = turn(a, next, b) > 0;
            if (turn(last, a, next) > 0 ? !(left && right) : !(left || right)) continue;
            List<double[]> joined = new ArrayList<>(outline.subList(0, from + 1));
            for (int step = 0; step <= way.size(); step++) joined.add(way.get((to + step) % way.size()));
            joined.addAll(outline.subList(from, outline.size()));
            return joined;
        }
        return null;
    }

    private static boolean open(List<double[]> outline, double[] a, double[] b) {
        for (int at = 0; at < outline.size(); at++) {
            double[] c = outline.get(at), d = outline.get((at + 1) % outline.size());
            boolean touches = same(c, a) || same(d, a) || same(c, b) || same(d, b);
            if (!touches && cross(a, b, c, d)) return false;
            if (touches && turn(a, b, c) == 0 && turn(a, b, d) == 0) return false;
        }
        return true;
    }

    private static boolean same(double[] a, double[] b) { return a[0] == b[0] && a[1] == b[1]; }

    // ---- solids

    /** The outline pulled up to a solid, as an OBJ whose top and bottom are one face each that starts at the given corner. */
    private static MeshModel prism(List<double[]> outline, double height, int start, double[] turns) throws Exception {
        StringBuilder text = new StringBuilder();
        int count = outline.size();
        List<double[]> points = new ArrayList<>();
        int[] number = new int[count];
        for (int corner = 0; corner < count; corner++) {
            number[corner] = -1;
            for (int known = 0; known < points.size(); known++) if (same(points.get(known), outline.get(corner))) number[corner] = known;
            if (number[corner] < 0) { number[corner] = points.size(); points.add(outline.get(corner)); }
        }
        for (int level = 0; level < 2; level++) for (double[] point : points) {
            double[] at = {point[0], point[1], level * height};
            for (int axis = 0; axis < 3; axis++) {
                double sin = Math.sin(turns[axis]), cos = Math.cos(turns[axis]), u = at[(axis + 1) % 3], v = at[(axis + 2) % 3];
                at[(axis + 1) % 3] = u * cos - v * sin;
                at[(axis + 2) % 3] = u * sin + v * cos;
            }
            text.append(String.format(Locale.US, "v %.6f %.6f %.6f\n", at[0], at[1], at[2]));
        }
        StringBuilder top = new StringBuilder("f"), bottom = new StringBuilder("f");
        for (int step = 0; step < count; step++) {
            top.append(' ').append(number[(start + step) % count] + 1 + points.size());
            bottom.append(' ').append(number[(start + count - step) % count] + 1);
        }
        text.append(top).append('\n').append(bottom).append('\n');
        for (int corner = 0; corner < count; corner++) {
            int a = number[corner] + 1, b = number[(corner + 1) % count] + 1;
            // The line in to a hole is walked both ways and has no wall.
            boolean both = false;
            for (int other = 0; other < count; other++) both |= number[other] + 1 == b && number[(other + 1) % count] + 1 == a;
            if (!both) text.append("f ").append(a).append(' ').append(b).append(' ').append(b + points.size()).append(' ').append(a + points.size()).append('\n');
        }
        return MeshModel.read("prism.obj", new ByteArrayInputStream(text.toString().getBytes(StandardCharsets.UTF_8)));
    }

    private static double volume(MeshModel model) {
        double six = 0;
        float[] v = model.vertices;
        for (int at = 0; at < model.triangles.length; at += 3) {
            int a = model.triangles[at] * 3, b = model.triangles[at + 1] * 3, c = model.triangles[at + 2] * 3;
            six += v[a] * ((double) v[b + 1] * v[c + 2] - (double) v[b + 2] * v[c + 1]) - v[a + 1] * ((double) v[b] * v[c + 2] - (double) v[b + 2] * v[c])
                    + v[a + 2] * ((double) v[b] * v[c + 1] - (double) v[b + 1] * v[c]);
        }
        return six / 6;
    }

    private static double surface(MeshModel model) {
        double sum = 0;
        float[] v = model.vertices;
        for (int at = 0; at < model.triangles.length; at += 3) {
            int a = model.triangles[at] * 3, b = model.triangles[at + 1] * 3, c = model.triangles[at + 2] * 3;
            double ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
            sum += Math.sqrt(Math.pow(uy * wz - uz * wy, 2) + Math.pow(uz * wx - ux * wz, 2) + Math.pow(ux * wy - uy * wx, 2)) / 2;
        }
        return sum;
    }

    /** Triangles that overlap or stick out change the surface, those that leave a hole or turn over change the volume or the edges. */
    private static void whole(List<double[]> outline, int start, double[] turns, String what) throws Exception {
        MeshModel model = prism(outline, 12, start, turns);
        double area = area(outline), sides = 0;
        for (int at = 0; at < outline.size(); at++) {
            double[] a = outline.get(at), b = outline.get((at + 1) % outline.size());
            boolean both = false;
            for (int other = 0; other < outline.size(); other++) both |= same(outline.get(other), b) && same(outline.get((other + 1) % outline.size()), a);
            if (!both) sides += Math.hypot(b[0] - a[0], b[1] - a[1]);
        }
        double surface = 2 * area + 12 * sides;
        require(Math.abs(volume(model) - area * 12) < area * 12 * 0.0005 + 0.5, what + ": volume " + volume(model) + ", not " + area * 12);
        require(Math.abs(surface(model) - surface) < surface * 0.0005 + 0.5, what + ": surface " + surface(model) + ", not " + surface);
        require(model.geometryReport().boundaryEdges == 0, what + ": " + model.geometryReport().summary());
    }

    private static final double[] FLAT = {0, 0, 0};

    static void aFaceMayTurnInwardsAndStartAnywhere() throws Exception {
        List<double[]> channel = new ArrayList<>();
        for (double[] point : new double[][]{{0, 0}, {40, 0}, {40, 20}, {36, 20}, {36, 4}, {4, 4}, {4, 20}, {0, 20}}) channel.add(point);
        Slicer.Config config = new Slicer.Config();
        config.supports = false;
        float expected = 0;
        for (int start = 0; start < channel.size(); start++) {
            whole(channel, start, FLAT, "a channel from corner " + start);
            whole(channel, start, new double[]{0.4, 1.1, 2.3}, "a tilted channel from corner " + start);
            float laid = AppFilesCheck.slice(prism(channel, 12, start, FLAT), config).filamentMm;
            if (start == 0) expected = laid;
            require(Math.abs(laid - expected) < expected * 0.01f, "filament " + laid + " from corner " + start + ", " + expected + " from the first");
        }
    }

    static void anySimpleFaceKeepsItsOutline() throws Exception {
        Random random = new Random(Integer.getInteger("seed", 12));
        int made = 0, holes = 0;
        for (int round = 0; made < 400; round++) {
            List<double[]> outline = simple(random, 4 + random.nextInt(24));
            if (outline == null || area(outline) < 20) continue;
            List<double[]> face = outline;
            // Up to three small holes, each joined by a line of its own.
            for (int hole = random.nextInt(4), tries = 0; hole > 0 && tries < 40; tries++) {
                double x = 2 + random.nextInt(56), y = 2 + random.nextInt(56), size = 0.5 + random.nextInt(5) * 0.5;
                List<double[]> square = new ArrayList<>();
                for (double[] corner : new double[][]{{x - size, y - size}, {x + size, y - size}, {x + size, y + size}, {x - size, y + size}}) square.add(corner);
                boolean free = true;
                for (double dx = -size - 0.4; dx <= size + 0.4; dx += 0.2) for (double dy = -size - 0.4; dy <= size + 0.4; dy += 0.2) free &= inside(face, x + dx, y + dy);
                for (int side = 0; side < 4; side++) for (int at = 0; at < face.size(); at++)
                    free &= !cross(square.get(side), square.get((side + 1) % 4), face.get(at), face.get((at + 1) % face.size()));
                List<double[]> joined = free ? withHole(face, square) : null;
                if (joined == null) continue;
                face = joined;
                hole--;
                holes++;
            }
            int start = random.nextInt(face.size());
            double[] turns = made % 3 == 0 ? FLAT : new double[]{random.nextDouble() * 6, random.nextDouble() * 6, random.nextDouble() * 6};
            whole(face, start, turns, "outline " + made + " with " + face.size() + " corners from corner " + start);
            made++;
        }
        require(holes > 100, "holes: " + holes);
    }

    static void aFaceWithThousandsOfCornersIsCutInTime() throws Exception {
        List<double[]> gear = new ArrayList<>();
        int corners = 20_000;
        for (int at = 0; at < corners; at++) {
            double angle = 2 * Math.PI * at / corners, radius = at % 2 == 0 ? 80 : 74;
            gear.add(new double[]{100 + radius * Math.cos(angle), 100 + radius * Math.sin(angle)});
        }
        float[] face = new float[corners * 3];
        for (int at = 0; at < corners; at++) { face[at * 3] = (float) gear.get(at)[0]; face[at * 3 + 1] = (float) gear.get(at)[1]; }
        double[] sum = new double[2];
        long from = System.nanoTime();
        FaceTriangles.cut(face, (a, b, c) -> {
            double twice = turn(gear.get(a), gear.get(b), gear.get(c));
            sum[0] += twice / 2;
            sum[1] += Math.abs(twice) / 2;
        });
        double seconds = (System.nanoTime() - from) / 1e9;
        require(Math.abs(sum[0] - area(gear)) < 1 && Math.abs(sum[1] - area(gear)) < 1, sum[0] + " and " + sum[1] + ", not " + area(gear));
        require(seconds < 10, "it took " + seconds + " s");
    }

    /** A face that no program should write still gives as many triangles as it has corners to spare, and ends. */
    static void aFaceThatIsNoOutlineStillEnds() throws Exception {
        Random random = new Random(5);
        for (int round = 0; round < 3000; round++) {
            int corners = 3 + random.nextInt(12);
            float[] face = new float[corners * 3];
            for (int at = 0; at < face.length; at++) face[at] = random.nextInt(4);
            int[] count = new int[1];
            FaceTriangles.cut(face, (a, b, c) -> {
                require(a != b && b != c && a != c && Math.min(a, Math.min(b, c)) >= 0 && Math.max(a, Math.max(b, c)) < corners, a + " " + b + " " + c);
                count[0]++;
            });
            require(count[0] == corners - 2, count[0] + " triangles for " + corners + " corners");
        }
    }
}
