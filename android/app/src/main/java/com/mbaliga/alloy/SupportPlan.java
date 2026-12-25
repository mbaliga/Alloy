package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * Where support stands under a model. Straight lines along the plate, a set distance apart, hold what is wide. What is so narrow that it
 * would fall between two of them gets a line of its own along its middle, with short strokes across it so that it stands.
 */
final class SupportPlan {
    static final String TOO_MUCH_SUPPORT = "This model has more overhangs than supports can be made for in this version. Turn supports off, turn the model over, or use a model with fewer triangles.";
    private static final float EPS = 0.0001f;
    /** Room between a support line and the model, so the two do not fuse. */
    private static final float GAP_MM = 0.35f;
    private static final int MAX_PROJECTIONS = 100_000;
    private static final int MAX_SEGMENTS_PER_LAYER = 20_000;
    private static final long MAX_WORK = 10_000_000L;
    private static final double SLICE_MM = 0.2;
    private static final long MAX_SLICES = 3_000_000L;
    /** An overhang narrower than this holds itself. */
    private static final double NARROWEST_MM = 0.3;
    private static final double STROKE_MM = 0.8;

    private final ArrayList<Projection> projections;
    private final Slicer.Config config;
    private final float modelMinZ, shiftX, shiftY, spacing, shortest;
    private final int layers;
    private final ArrayList<Line> own = new ArrayList<>();

    SupportPlan(MeshModel mesh, Slicer.Config config, float shiftX, float shiftY, int layers) {
        this.config = config;
        this.shiftX = shiftX; this.shiftY = shiftY;
        this.layers = layers;
        modelMinZ = mesh.minZ;
        spacing = Math.max(2.5f, config.nozzle * 5f);
        shortest = Math.max(0.3f, config.nozzle * 0.5f);
        projections = config.supports ? projections(mesh, config) : new ArrayList<>();
        if (config.supports && tooMuch(projections.size(), layers)) throw new IllegalArgumentException(TOO_MUCH_SUPPORT);
        for (Run run : narrowPlaces()) lineAlong(run.points, 0d);
    }

    /** Why this many overhangs are too many, or null. */
    static String refusal(MeshModel mesh, Slicer.Config config, int layers) {
        try {
            return tooMuch(projections(mesh, config).size(), layers) ? TOO_MUCH_SUPPORT : null;
        } catch (IllegalArgumentException error) {
            return error.getMessage();
        }
    }

    private static boolean tooMuch(int count, int layers) { return (long) count * layers > MAX_WORK; }

    int size() { return projections.size(); }

    private static ArrayList<Projection> projections(MeshModel mesh, Slicer.Config config) {
        ArrayList<Projection> result = new ArrayList<>();
        for (int t = 0; t < mesh.triangles.length; t += 3) {
            int ia = mesh.triangles[t] * 3, ib = mesh.triangles[t + 1] * 3, ic = mesh.triangles[t + 2] * 3;
            float abx = mesh.vertices[ib] - mesh.vertices[ia];
            float aby = mesh.vertices[ib + 1] - mesh.vertices[ia + 1];
            float abz = mesh.vertices[ib + 2] - mesh.vertices[ia + 2];
            float acx = mesh.vertices[ic] - mesh.vertices[ia];
            float acy = mesh.vertices[ic + 1] - mesh.vertices[ia + 1];
            float acz = mesh.vertices[ic + 2] - mesh.vertices[ia + 2];
            float nx = aby * acz - abz * acy;
            float ny = abz * acx - abx * acz;
            float nz = abx * acy - aby * acx;
            float normalLength = (float) Math.sqrt(nx * nx + ny * ny + nz * nz);
            if (normalLength <= EPS || nz >= -EPS) continue;
            float downward = -nz / normalLength;
            float angle = (float) Math.toDegrees(Math.acos(Math.max(0f, Math.min(1f, downward))));
            if (angle > config.supportThresholdDegrees) continue;
            float maxZ = Math.max(mesh.vertices[ia + 2], Math.max(mesh.vertices[ib + 2], mesh.vertices[ic + 2]));
            if (maxZ <= mesh.minZ + config.firstLayerHeight + EPS) continue;
            result.add(new Projection(
                    mesh.vertices[ia], mesh.vertices[ia + 1], mesh.vertices[ia + 2],
                    mesh.vertices[ib], mesh.vertices[ib + 1], mesh.vertices[ib + 2],
                    mesh.vertices[ic], mesh.vertices[ic + 1], mesh.vertices[ic + 2]));
            if (result.size() > MAX_PROJECTIONS) throw new IllegalArgumentException(TOO_MUCH_SUPPORT);
        }
        return result;
    }

    /** The support lines of the layer whose paths lie at this height, on the plate, around the walls that are printed there. */
    ArrayList<Slicer.Segment> segments(float layerZ, LayerOutline outline, ArrayList<Slicer.Segment> outerWall) {
        LayerOutline walls = null;
        ArrayList<Slicer.Segment> result = new ArrayList<>();
        // A sloped overhang is held along its slope: under each spot support goes up to the height of the face there.
        float lowest = modelMinZ + layerZ + config.layerHeight * 0.75f;
        TreeMap<Integer, ArrayList<float[]>> grid = new TreeMap<>();
        for (Projection projection : projections) {
            if (lowest >= projection.maxZ()) continue;
            float minY = Math.max(0f, projection.minY() + shiftY);
            float maxY = Math.min(config.bedY, projection.maxY() + shiftY);
            for (int line = (int) Math.floor(minY / spacing); (line + 0.5f) * spacing <= maxY + EPS; line++) {
                float[] xs = intersections(projection, (line + 0.5f) * spacing - shiftY, lowest);
                if (xs == null) continue;
                float left = Math.max(0f, Math.min(config.bedX, xs[0] + shiftX));
                float right = Math.max(0f, Math.min(config.bedX, xs[1] + shiftX));
                if (right > left) grid.computeIfAbsent(line, ignored -> new ArrayList<>()).add(new float[]{left, right});
            }
        }
        for (Map.Entry<Integer, ArrayList<float[]>> line : grid.entrySet()) {
            float y = (line.getKey() + 0.5f) * spacing;
            line.setValue(joined(line.getValue()));
            for (float[] stretch : line.getValue()) add(result, stretch[0], y, stretch[1], y, outline, null);
        }
        for (Line line : own) {
            double from = 0, to = 1;
            if (line.z0 <= lowest && line.z1 <= lowest) continue;
            if (line.z0 < lowest) from = (lowest - line.z0) / (line.z1 - line.z0);
            else if (line.z1 < lowest) to = (lowest - line.z0) / (line.z1 - line.z0);
            if (line.fixed) {
                if (walls == null) walls = LayerOutline.lines(outerWall);
                addUnder(result, line, from, to, outline, walls, grid);
            } else add(result, line.x(from), line.y(from), line.x(to), line.y(to), outline, grid);
        }
        return result;
    }

    /** Support goes round the model, never through it, and not on top of a line that is there already. */
    private void add(ArrayList<Slicer.Segment> result, double x0, double y0, double x1, double y1, LayerOutline outline, TreeMap<Integer, ArrayList<float[]>> grid) {
        double inX0 = within(x0, config.bedX), inX1 = within(x1, config.bedX), inY0 = within(y0, config.bedY), inY1 = within(y1, config.bedY);
        for (double[] piece : outline.clear(inX0, inY0, inX1, inY1, config.nozzle * 0.5 + GAP_MM)) {
            if (Math.hypot(piece[2] - piece[0], piece[3] - piece[1]) < shortest) continue;
            double x = (piece[0] + piece[2]) / 2, y = (piece[1] + piece[3]) / 2;
            if (outline.closed && outline.inside(x, y) || grid != null && Math.abs(piece[3] - piece[1]) < config.nozzle && onGrid(grid, x, y)) continue;
            result.add(new Slicer.Segment(new Slicer.Point((float) piece[0], (float) piece[1]), new Slicer.Point((float) piece[2], (float) piece[3])));
            if (result.size() > MAX_SEGMENTS_PER_LAYER) throw new IllegalArgumentException(TOO_MUCH_SUPPORT);
        }
    }

    /**
     * As {@link #add}, but a tip that is too thin to be printed is no obstacle: support goes up to where its first line is.
     */
    private void addUnder(ArrayList<Slicer.Segment> result, Line line, double from, double to, LayerOutline outline, LayerOutline walls, TreeMap<Integer, ArrayList<float[]>> grid) {
        for (double[] piece : walls.clear(within(line.x(from), config.bedX), within(line.y(from), config.bedY), within(line.x(to), config.bedX), within(line.y(to), config.bedY), config.nozzle + GAP_MM)) {
            double x = (piece[0] + piece[2]) / 2, y = (piece[1] + piece[3]) / 2, length = Math.hypot(piece[2] - piece[0], piece[3] - piece[1]);
            boolean solid = outline.closed && outline.inside(x, y) && !outline.clear(x - 0.01, y, x + 0.01, y, config.nozzle * 0.5).isEmpty();
            if (length < shortest || solid || Math.abs(piece[3] - piece[1]) < config.nozzle && onGrid(grid, x, y)) continue;
            result.add(new Slicer.Segment(new Slicer.Point((float) piece[0], (float) piece[1]), new Slicer.Point((float) piece[2], (float) piece[3])));
            if (result.size() > MAX_SEGMENTS_PER_LAYER) throw new IllegalArgumentException(TOO_MUCH_SUPPORT);
        }
    }

    private static double within(double value, double bed) { return Math.max(0d, Math.min(bed, value)); }

    private boolean onGrid(TreeMap<Integer, ArrayList<float[]>> grid, double x, double y) {
        int line = (int) Math.floor(y / spacing);
        ArrayList<float[]> stretches = Math.abs((line + 0.5) * spacing - y) < config.nozzle * 0.9 ? grid.get(line) : null;
        if (stretches != null) for (float[] stretch : stretches) if (stretch[0] <= x && x <= stretch[1]) return true;
        return false;
    }

    /** Leaves out the lines that the model keeps from reaching what they are for, and says whether there were any. Ask for every layer. */
    boolean settle(float layerZ, LayerOutline outline) {
        float top = modelMinZ + layerZ + config.layerHeight * 0.75f;
        return own.removeIf(line -> {
            // The last layer under the line's highest end.
            double high = Math.max(line.z0, line.z1);
            if (line.fixed || !(top < high && high <= top + config.layerHeight)) return false;
            ArrayList<Slicer.Segment> found = new ArrayList<>();
            add(found, line.x(0), line.y(0), line.x(1), line.y(1), outline, null);
            return found.isEmpty();
        });
    }

    /** Holds a wall that would start in the air at this height above the plate. */
    void hold(ArrayList<Slicer.Segment> wall, float z) {
        double minX = Double.POSITIVE_INFINITY, minY = minX, maxX = Double.NEGATIVE_INFINITY, maxY = maxX;
        for (Slicer.Segment line : wall) {
            minX = Math.min(minX, Math.min(line.a.x, line.b.x)); maxX = Math.max(maxX, Math.max(line.a.x, line.b.x));
            minY = Math.min(minY, Math.min(line.a.y, line.b.y)); maxY = Math.max(maxY, Math.max(line.a.y, line.b.y));
        }
        boolean along = maxX - minX >= maxY - minY;
        double height = modelMinZ + z, pad = Math.max(0.6, config.nozzle);
        ArrayList<Run> open = new ArrayList<>(), done = new ArrayList<>();
        double from = along ? minX : minY, size = along ? maxX - minX : maxY - minY, step = along ? SLICE_MM : spacing;
        int count = Math.max(1, (int) Math.ceil(size / step));
        for (int slice = 0; slice < count; slice++) {
            double at = from + (slice + 0.5) * size / count;
            ArrayList<Double> cuts = new ArrayList<>();
            for (Slicer.Segment line : wall) {
                double a = along ? line.a.x : line.a.y, b = along ? line.b.x : line.b.y;
                if (a > at == b > at) continue;
                double part = (at - a) / (b - a);
                cuts.add(along ? line.a.y + part * (line.b.y - line.a.y) : line.a.x + part * (line.b.x - line.a.x));
            }
            Collections.sort(cuts);
            ArrayList<double[]> points = new ArrayList<>();
            for (int cut = 0; cut + 1 < cuts.size(); cut += 2) {
                double low = cuts.get(cut), high = cuts.get(cut + 1);
                if (along) {
                    int rows = Math.max(1, (int) Math.ceil((high - low) / spacing));
                    for (int row = 0; row < rows; row++) points.add(new double[]{at, low + (row + 0.5) * (high - low) / rows, height});
                } else {
                    addLine(new Line(low - pad, at, height, high + pad, at, height, true));
                    double middle = (low + high) / 2;
                    // Along it as well, so that the short lines hold each other up.
                    if (cuts.size() == 2) addLine(new Line(middle, Math.max(minY - pad, at - size / count / 2 - pad), height, middle, Math.min(maxY + pad, at + size / count / 2 + pad), height, true));
                }
            }
            follow(open, done, points, SLICE_MM);
        }
        done.addAll(open);
        if (!along) return;
        if (done.isEmpty()) done.add(new Run(new double[]{(minX + maxX) / 2, (minY + maxY) / 2, height}));
        for (Run run : done) {
            for (double[] point : run.points) { point[0] -= shiftX; point[1] -= shiftY; }
            lineAlong(run.points, pad);
        }
    }

    /** Holds stretches of a wall at this height above the plate, each with a stroke across it. */
    void holdTails(List<Slicer.Segment> tails, float z) {
        double height = modelMinZ + z, pad = Math.max(0.6, config.nozzle);
        for (Slicer.Segment tail : tails) {
            double dx = tail.b.x - tail.a.x, dy = tail.b.y - tail.a.y, length = Math.max(1e-6, Math.hypot(dx, dy));
            dx *= pad / length; dy *= pad / length;
            double x = (tail.a.x + tail.b.x) / 2d, y = (tail.a.y + tail.b.y) / 2d;
            addLine(new Line(tail.a.x - dx, tail.a.y - dy, height, tail.b.x + dx, tail.b.y + dy, height, true));
            addLine(new Line(x - dy, y + dx, height, x + dy, y - dx, height, true));
        }
    }

    /** The middle of every overhang that no line along the plate meets well inside its edges, cut by cut across the model. */
    private ArrayList<Run> narrowPlaces() {
        ArrayList<Run> open = new ArrayList<>(), done = new ArrayList<>();
        if (projections.isEmpty()) return done;
        double minX = Double.POSITIVE_INFINITY, maxX = Double.NEGATIVE_INFINITY, wide = 0;
        for (Projection p : projections) { minX = Math.min(minX, p.minX()); maxX = Math.max(maxX, p.maxX()); wide += p.maxX() - p.minX(); }
        double step = Math.max(SLICE_MM, wide / MAX_SLICES);
        int slices = Math.max(1, (int) Math.ceil((maxX - minX) / step));
        ArrayList<Projection> order = new ArrayList<>(projections);
        order.sort((first, second) -> Float.compare(first.minX(), second.minX()));
        ArrayList<Projection> active = new ArrayList<>();
        int next = 0;
        for (int slice = 0; slice < slices; slice++) {
            if ((slice & 63) == 0 && Thread.currentThread().isInterrupted()) throw new java.util.concurrent.CancellationException("Slice cancelled");
            double x = minX + (slice + 0.5) * step;
            while (next < order.size() && order.get(next).minX() <= x) active.add(order.get(next++));
            active.removeIf(projection -> projection.maxX() < x);
            ArrayList<double[]> cuts = new ArrayList<>();
            for (Projection projection : active) {
                double[] cut = projection.across(x);
                if (cut != null) cuts.add(cut);
            }
            ArrayList<double[]> points = new ArrayList<>();
            for (ArrayList<double[]> strip : strips(cuts)) {
                double low = strip.get(0)[0], high = strip.get(strip.size() - 1)[2], half = (high - low) / 2, middle = low + half;
                if (high - low < NARROWEST_MM || met(middle + shiftY, Math.min(Math.max(config.nozzle, half - 0.6), half - 0.02))) continue;
                for (double[] cut : strip)
                    if (cut[2] >= middle) {
                        double z = cut[2] - cut[0] < 1e-9 ? cut[1] : cut[1] + (cut[3] - cut[1]) * (middle - cut[0]) / (cut[2] - cut[0]);
                        points.add(new double[]{x, middle, z});
                        break;
                    }
            }
            follow(open, done, points, step);
        }
        done.addAll(open);
        return done;
    }

    private boolean met(double y, double room) {
        if (room < 0) return false;
        double line = (Math.floor(y / spacing) + 0.5) * spacing;
        return Math.abs(line - y) <= room;
    }

    /** Cuts that meet end to end are one overhang; each is y, z, y, z from front to back. */
    private static ArrayList<ArrayList<double[]>> strips(ArrayList<double[]> cuts) {
        cuts.sort((first, second) -> Double.compare(first[0], second[0]));
        ArrayList<ArrayList<double[]>> strips = new ArrayList<>(), open = new ArrayList<>();
        for (double[] cut : cuts) {
            ArrayList<double[]> before = null;
            for (int index = open.size() - 1; index >= 0; index--) {
                double[] end = open.get(index).get(open.get(index).size() - 1);
                if (end[2] < cut[0] - 0.002) open.remove(index);
                else if (Math.abs(end[2] - cut[0]) <= 0.002 && Math.abs(end[3] - cut[1]) <= 0.01) before = open.get(index);
            }
            if (before == null) {
                before = new ArrayList<>();
                strips.add(before);
                open.add(before);
            }
            before.add(cut);
        }
        return strips;
    }

    /** Joins the places of one cut to the runs that came as far as the cut before it. */
    private static void follow(ArrayList<Run> open, ArrayList<Run> done, List<double[]> points, double step) {
        ArrayList<Run> went = new ArrayList<>();
        for (double[] point : points) {
            Run nearest = null;
            double best = Double.POSITIVE_INFINITY;
            for (Run run : open) {
                double[] end = run.points.get(run.points.size() - 1);
                double aside = Math.abs(end[1] - point[1]), up = Math.abs(end[2] - point[2]);
                if (aside > 0.5 + step || up > 2 + step || aside + up >= best) continue;
                best = aside + up;
                nearest = run;
            }
            if (nearest == null) went.add(new Run(point));
            else {
                open.remove(nearest);
                nearest.points.add(point);
                went.add(nearest);
            }
        }
        done.addAll(open);
        open.clear();
        open.addAll(went);
    }

    /** Puts a line along these places, longer by {@code pad} at both ends, with strokes across it. */
    private void lineAlong(ArrayList<double[]> points, double pad) {
        ArrayList<double[]> path = new ArrayList<>();
        // Each cut stands for the strip around it, so the line starts and ends half a step further out.
        double half = points.size() > 1 ? (points.get(1)[0] - points.get(0)[0]) / 2 : SLICE_MM / 2;
        double[] first = points.get(0).clone(), last = points.get(points.size() - 1).clone();
        first[0] -= half + pad; last[0] += half + pad;
        path.add(first);
        path.addAll(points);
        path.add(last);
        path = straightened(path);
        if (last[0] - first[0] < shortest) return;
        double due = Math.min(STROKE_MM, (last[0] - first[0]) / 2);
        for (int index = 0; index + 1 < path.size(); index++) {
            double[] a = path.get(index), b = path.get(index + 1);
            Line line = new Line(a[0] + shiftX, a[1] + shiftY, a[2], b[0] + shiftX, b[1] + shiftY, b[2], pad > 0);
            addLine(line);
            double length = Math.hypot(b[0] - a[0], b[1] - a[1]);
            for (; due <= length; due += spacing) {
                double part = due / length, x = line.x(part), y = line.y(part), z = line.z0 + (line.z1 - line.z0) * part;
                double acrossX = -(b[1] - a[1]) / length * STROKE_MM, acrossY = (b[0] - a[0]) / length * STROKE_MM;
                addLine(new Line(x - acrossX, y - acrossY, z, x + acrossX, y + acrossY, z, pad > 0));
            }
            due -= length;
        }
    }

    private void addLine(Line line) {
        // Past this many the rest is left out, and the look for walls that start in the air says so.
        if (!tooMuch(own.size() + projections.size(), layers)) own.add(line);
    }

    private static ArrayList<double[]> straightened(ArrayList<double[]> points) {
        ArrayList<double[]> result = new ArrayList<>();
        result.add(points.get(0));
        int from = 0;
        for (int to = 2; to < points.size(); to++) {
            double[] a = points.get(from), b = points.get(to);
            boolean straight = to - from < 200;
            for (int middle = from + 1; middle < to && straight; middle++) {
                double[] m = points.get(middle);
                double part = (m[0] - a[0]) / (b[0] - a[0]);
                straight = Math.abs(a[1] + part * (b[1] - a[1]) - m[1]) <= 0.1 && Math.abs(a[2] + part * (b[2] - a[2]) - m[2]) <= 0.05;
            }
            if (straight) continue;
            from = to - 1;
            result.add(points.get(from));
        }
        result.add(points.get(points.size() - 1));
        return result;
    }

    /** Stretches of one line that touch or overlap, as one. */
    private static ArrayList<float[]> joined(ArrayList<float[]> stretches) {
        stretches.sort((first, second) -> Float.compare(first[0], second[0]));
        ArrayList<float[]> result = new ArrayList<>();
        for (float[] stretch : stretches) {
            float[] last = result.isEmpty() ? null : result.get(result.size() - 1);
            if (last != null && stretch[0] <= last[1] + 0.01f) last[1] = Math.max(last[1], stretch[1]);
            else result.add(stretch);
        }
        return result;
    }

    /** Where a line along X runs under the part of the triangle that is higher than a height: from and to, or null. */
    private static float[] intersections(Projection triangle, float y, float above) {
        float[] crossings = new float[6];
        int count = 0;
        count = edge(crossings, count, triangle.ax, triangle.ay, triangle.az, triangle.bx, triangle.by, triangle.bz, y);
        count = edge(crossings, count, triangle.bx, triangle.by, triangle.bz, triangle.cx, triangle.cy, triangle.cz, y);
        count = edge(crossings, count, triangle.cx, triangle.cy, triangle.cz, triangle.ax, triangle.ay, triangle.az, y);
        if (count < 4) return null;
        boolean ordered = crossings[0] <= crossings[2];
        float left = crossings[ordered ? 0 : 2], leftZ = crossings[ordered ? 1 : 3];
        float right = crossings[ordered ? 2 : 0], rightZ = crossings[ordered ? 3 : 1];
        if (leftZ <= above && rightZ <= above) return null;
        if (leftZ < above) left += (right - left) * (above - leftZ) / (rightZ - leftZ);
        else if (rightZ < above) right -= (right - left) * (above - rightZ) / (leftZ - rightZ);
        return new float[]{left, right};
    }

    private static int edge(float[] crossings, int count, float ax, float ay, float az, float bx, float by, float bz, float y) {
        if ((ay <= y && by > y) || (by <= y && ay > y)) {
            float share = (y - ay) / (by - ay);
            crossings[count++] = ax + share * (bx - ax);
            crossings[count++] = az + share * (bz - az);
        }
        return count;
    }

    /** A support line of its own: where it runs on the plate, and the height in the model that it goes up to at each end. */
    private static final class Line {
        final double x0, y0, z0, x1, y1, z1;
        /** Under a wall that would start in the air, so it is never left out. */
        final boolean fixed;

        Line(double x0, double y0, double z0, double x1, double y1, double z1, boolean fixed) {
            this.x0 = x0; this.y0 = y0; this.z0 = z0; this.x1 = x1; this.y1 = y1; this.z1 = z1;
            this.fixed = fixed;
        }

        double x(double part) { return x0 + (x1 - x0) * part; }
        double y(double part) { return y0 + (y1 - y0) * part; }
    }

    private static final class Run {
        final ArrayList<double[]> points = new ArrayList<>();

        Run(double[] point) { points.add(point); }
    }

    private static final class Projection {
        final float ax, ay, az, bx, by, bz, cx, cy, cz;

        Projection(float ax, float ay, float az, float bx, float by, float bz, float cx, float cy, float cz) {
            this.ax = ax; this.ay = ay; this.az = az;
            this.bx = bx; this.by = by; this.bz = bz;
            this.cx = cx; this.cy = cy; this.cz = cz;
        }

        float maxZ() { return Math.max(az, Math.max(bz, cz)); }
        float minX() { return Math.min(ax, Math.min(bx, cx)); }
        float maxX() { return Math.max(ax, Math.max(bx, cx)); }
        float minY() { return Math.min(ay, Math.min(by, cy)); }
        float maxY() { return Math.max(ay, Math.max(by, cy)); }

        /** Where a line along Y runs under it: y and z at the front, y and z at the back, or null. */
        double[] across(double x) {
            float[] crossings = new float[6];
            int count = edge(crossings, 0, ay, ax, az, by, bx, bz, (float) x);
            count = edge(crossings, count, by, bx, bz, cy, cx, cz, (float) x);
            count = edge(crossings, count, cy, cx, cz, ay, ax, az, (float) x);
            if (count < 4) return null;
            int front = crossings[0] <= crossings[2] ? 0 : 2, back = 2 - front;
            return new double[]{crossings[front], crossings[front + 1], crossings[back], crossings[back + 1]};
        }
    }
}
