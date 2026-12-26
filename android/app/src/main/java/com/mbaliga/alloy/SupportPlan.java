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
    static final String TOO_MUCH_SUPPORT = "This model needs more support lines in one layer than this version can print. Turn supports off or turn the model over.";
    private static final float EPS = 0.0001f;
    /** Room between a support line and the model, so the two do not fuse. */
    private static final float GAP_MM = 0.35f;
    /** How finely the overhang above a grid line is known along it. */
    private static final double CELL_MM = 0.1;
    private static final int MAX_SEGMENTS_PER_LAYER = 20_000;
    /** Lines of their own times layers. */
    private static final long MAX_WORK = 10_000_000L;
    private static final double SLICE_MM = 0.2;
    private static final long MAX_SLICES = 3_000_000L;
    /** An overhang narrower than this holds itself. */
    private static final double NARROWEST_MM = 0.3;
    private static final double STROKE_MM = 0.8;

    private final MeshModel mesh;
    /** The first corner of every triangle that hangs over, and how many there are. */
    private int[] over = new int[0];
    private int overs;
    /** For each line along the plate the height in the model up to which it is needed, cell by cell from {@link #left}; a cell nothing hangs over is empty. */
    private final TreeMap<Integer, float[]> needed = new TreeMap<>();
    private final TreeMap<Integer, Float> highest = new TreeMap<>();
    private double left;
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
        this.mesh = mesh;
        if (!config.supports) return;
        findOverhangs();
        for (Run run : narrowPlaces()) lineAlong(run.points, 0d);
    }

    private boolean tooMuch(int count) { return (long) count * layers > MAX_WORK; }

    int size() { return overs; }

    private void findOverhangs() {
        float[] v = mesh.vertices;
        final float threshold = config.supportAngle();
        left = Math.max(0d, mesh.minX + shiftX);
        int cells = 1 + (int) Math.ceil((Math.min(config.bedX, mesh.maxX + shiftX) - left) / CELL_MM);
        for (int t = 0; t < mesh.triangles.length; t += 3) {
            if ((t & 0xffff) == 0 && Thread.currentThread().isInterrupted()) throw new java.util.concurrent.CancellationException("Slice cancelled");
            int ia = mesh.triangles[t] * 3, ib = mesh.triangles[t + 1] * 3, ic = mesh.triangles[t + 2] * 3;
            float abx = v[ib] - v[ia], aby = v[ib + 1] - v[ia + 1], abz = v[ib + 2] - v[ia + 2];
            float acx = v[ic] - v[ia], acy = v[ic + 1] - v[ia + 1], acz = v[ic + 2] - v[ia + 2];
            float nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx;
            // Fine models have triangles of a few hundredths of a millimetre, so only the direction counts and not the size.
            float normalLength = (float) Math.sqrt(nx * nx + ny * ny + nz * nz);
            if (!(normalLength > 1e-12f) || nz >= -EPS * normalLength) continue;
            float angle = (float) Math.toDegrees(Math.acos(Math.max(0f, Math.min(1f, -nz / normalLength))));
            if (angle > threshold) continue;
            if (Math.max(v[ia + 2], Math.max(v[ib + 2], v[ic + 2])) <= mesh.minZ + config.firstLayerHeight + EPS) continue;
            if (overs == over.length) over = java.util.Arrays.copyOf(over, Math.max(1_024, overs * 2));
            over[overs++] = t;
            raise(t, cells);
        }
    }

    /** Notes how high the lines under this triangle have to go. */
    private void raise(int t, int cells) {
        float minY = Math.max(0f, least(t, 1) + shiftY), maxY = Math.min(config.bedY, most(t, 1) + shiftY);
        for (int line = (int) Math.floor(minY / spacing); (line + 0.5f) * spacing <= maxY + EPS; line++) {
            double[] ends = crossing(t, 1, (line + 0.5f) * spacing - shiftY);
            if (ends == null) continue;
            double from = ends[0] + shiftX - left, to = ends[2] + shiftX - left, slope = to - from < 1e-9 ? 0 : (ends[3] - ends[1]) / (to - from);
            // A cell belongs to the triangle that is over its middle, so neighbours leave no gap between them.
            int first = Math.max(0, (int) Math.ceil(from / CELL_MM - 0.5)), last = Math.min(cells - 1, (int) Math.ceil(to / CELL_MM - 0.5) - 1);
            if (first > last) continue;
            float[] heights = needed.get(line);
            if (heights == null) {
                heights = new float[cells];
                java.util.Arrays.fill(heights, Float.NEGATIVE_INFINITY);
                needed.put(line, heights);
            }
            float top = highest.getOrDefault(line, Float.NEGATIVE_INFINITY);
            for (int cell = first; cell <= last; cell++) {
                float z = (float) (ends[1] + ((cell + 0.5) * CELL_MM - from) * slope);
                if (z > heights[cell]) heights[cell] = z;
                top = Math.max(top, z);
            }
            highest.put(line, top);
        }
    }

    private float least(int t, int axis) { return Math.min(corner(t, axis), Math.min(corner(t + 1, axis), corner(t + 2, axis))); }
    private float most(int t, int axis) { return Math.max(corner(t, axis), Math.max(corner(t + 1, axis), corner(t + 2, axis))); }
    private float corner(int index, int axis) { return mesh.vertices[mesh.triangles[index] * 3 + axis]; }

    /** Where a line that keeps one coordinate runs under a triangle: the other coordinate and the height at both ends, the lower one first, or null. */
    private double[] crossing(int t, int fixed, double at) {
        double[] ends = null;
        for (int side = 0; side < 3; side++) {
            int a = t + side, b = t + (side + 1) % 3;
            double from = corner(a, fixed), to = corner(b, fixed);
            if (from <= at == to <= at) continue;
            double share = (at - from) / (to - from), along = corner(a, 1 - fixed) + share * (corner(b, 1 - fixed) - (double) corner(a, 1 - fixed)), z = corner(a, 2) + share * (corner(b, 2) - (double) corner(a, 2));
            if (ends == null) ends = new double[]{along, z, along, z};
            else if (along >= ends[0]) { ends[2] = along; ends[3] = z; } else { ends[0] = along; ends[1] = z; }
        }
        return ends;
    }

    /** The support lines of the layer whose paths lie at this height, on the plate, around the walls that are printed there. */
    ArrayList<Slicer.Segment> segments(float layerZ, LayerOutline outline, ArrayList<Slicer.Segment> outerWall) {
        LayerOutline walls = null;
        ArrayList<Slicer.Segment> result = new ArrayList<>();
        // A sloped overhang is held along its slope: under each spot support goes up to the height of the face there.
        float lowest = modelMinZ + layerZ + config.layerHeight * 0.75f;
        TreeMap<Integer, ArrayList<float[]>> grid = new TreeMap<>();
        for (Map.Entry<Integer, float[]> line : needed.entrySet()) {
            if (highest.get(line.getKey()) <= lowest) continue;
            float[] heights = line.getValue();
            ArrayList<float[]> stretches = new ArrayList<>();
            for (int cell = 0; cell < heights.length; cell++) {
                if (heights[cell] <= lowest) continue;
                int from = cell;
                while (cell < heights.length && heights[cell] > lowest) cell++;
                stretches.add(new float[]{(float) (left + from * CELL_MM), (float) Math.min(config.bedX, left + cell * CELL_MM)});
            }
            if (!stretches.isEmpty()) grid.put(line.getKey(), stretches);
        }
        for (Map.Entry<Integer, ArrayList<float[]>> line : grid.entrySet()) {
            float y = (line.getKey() + 0.5f) * spacing;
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
        if (overs == 0) return done;
        double minX = Double.POSITIVE_INFINITY, maxX = Double.NEGATIVE_INFINITY, wide = 0;
        for (int index = 0; index < overs; index++) {
            float low = least(over[index], 0), high = most(over[index], 0);
            minX = Math.min(minX, low); maxX = Math.max(maxX, high); wide += high - low;
        }
        double step = Math.max(SLICE_MM, wide / MAX_SLICES);
        int slices = Math.max(1, (int) Math.ceil((maxX - minX) / step));
        // The triangles by the first cut that meets them.
        int[] starts = new int[slices + 2], order = new int[overs];
        for (int index = 0; index < overs; index++) starts[firstCut(over[index], minX, step, slices) + 1]++;
        for (int slice = 1; slice < starts.length; slice++) starts[slice] += starts[slice - 1];
        int[] next = starts.clone();
        for (int index = 0; index < overs; index++) order[next[firstCut(over[index], minX, step, slices)]++] = over[index];
        int[] active = new int[256];
        int count = 0;
        for (int slice = 0; slice < slices; slice++) {
            if ((slice & 63) == 0 && Thread.currentThread().isInterrupted()) throw new java.util.concurrent.CancellationException("Slice cancelled");
            double x = minX + (slice + 0.5) * step;
            int kept = 0, more = starts[slice + 1] - starts[slice];
            for (int index = 0; index < count; index++) if (most(active[index], 0) >= x) active[kept++] = active[index];
            if (active.length < kept + more) active = java.util.Arrays.copyOf(active, (kept + more) * 2);
            System.arraycopy(order, starts[slice], active, kept, more);
            count = kept + more;
            ArrayList<double[]> cuts = new ArrayList<>();
            for (int index = 0; index < count; index++) {
                double[] cut = crossing(active[index], 0, x);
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

    private int firstCut(int t, double minX, double step, int slices) { return (int) Math.max(0, Math.min(slices, Math.ceil((least(t, 0) - minX) / step - 0.5))); }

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
        if (!tooMuch(own.size())) own.add(line);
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
}
