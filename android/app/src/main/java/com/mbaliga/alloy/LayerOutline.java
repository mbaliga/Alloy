package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;

/**
 * The outline of one layer, and lines that keep a set distance from it. Walls, infill and support are all the same question: which
 * part of a line stays at least so far from the outline, on the right side of it.
 */
final class LayerOutline {
    /** Outline ends this close together are the same corner; meshes from the web often have hairline cracks. */
    private static final double GAP_MM = 0.1;
    private static final double TOLERANCE_MM = 0.002;
    /** How close the corner of one line has to come to another line to lie on it. */
    private static final double TOUCH_MM = 0.0005;
    private static final double SAGITTA_MM = 0.005;
    private static final double SHORTEST_MM = 0.01;
    private static final int MAX_LOOSE_ENDS = 2_000;
    private static final int GRID = 64;

    private int count;
    private double[] ax = new double[64], ay = new double[64], bx = new double[64], by = new double[64];
    private int[] nodeA, nodeB;
    private double[] nodeX, nodeY;
    private int nodes;
    private double minX, minY, maxX, maxY;
    private double cell;
    private int columns, rows;
    /** The lines of cell c are cellItems[cellStarts[c]] up to cellItems[cellStarts[c + 1]]. */
    private int[] cellStarts, cellItems;
    private int[] stamps;
    private int stamp;
    /** Every line of every body, for telling inside from outside; this outline itself where no body reaches into another. */
    private LayerOutline bodies = this;
    /** False when the mesh leaves a hole in the outline, so inside and outside cannot be told apart. */
    final boolean closed;
    /** Set by {@link #wall}: part of the outline is too close to its other side for a line at that depth. */
    private boolean thin;

    /**
     * Each segment has the solid on its left, as the triangle's winding says. Where bodies overlap they are one solid, and the lines
     * inside it go; a shell that is turned inside out within a body is a void and stays.
     */
    LayerOutline(ArrayList<Slicer.Segment> raw) {
        for (Slicer.Segment segment : raw)
            if (place(segment.a.x, segment.a.y) != place(segment.b.x, segment.b.y)) add(segment.a.x, segment.a.y, segment.b.x, segment.b.y);
        int own = count;
        closed = closeGaps() && count > 0;
        if (closed) {
            finish();
            joinBodies();
        } else {
            count = own;
            ArrayList<double[]> lines = new ArrayList<>(count);
            for (int index = 0; index < count; index++) lines.add(new double[]{ax[index], ay[index], bx[index], by[index]});
            replace(lines, false);
        }
    }

    private LayerOutline(boolean closed) { this.closed = closed; }

    /** Just these lines, to ask how near something comes to them with {@link #clear}. */
    static LayerOutline lines(ArrayList<Slicer.Segment> lines) {
        LayerOutline result = new LayerOutline(false);
        for (Slicer.Segment line : lines) result.add(line.a.x, line.a.y, line.b.x, line.b.y);
        result.finish();
        return result;
    }

    /** Two bodies that touch share a line in opposite directions: it is inside the solid, not an edge of it. */
    private static void meet(LinkedHashMap<Long, int[]> unique, long from, long to, int index) {
        int[] opposite = unique.get(to << 32 | from);
        if (opposite != null) {
            if (--opposite[1] == 0) unique.remove(to << 32 | from);
            return;
        }
        int[] same = unique.get(from << 32 | to);
        if (same == null) unique.put(from << 32 | to, new int[]{index, 1});
        else same[1]++;
    }

    private static long corner(HashMap<Long, Integer> known, double x, double y) {
        Integer id = known.putIfAbsent(place(x, y), known.size());
        return id == null ? known.size() - 1 : id;
    }

    /** One number for a spot, to a thousandth of a millimetre. */
    private static long place(double x, double y) {
        return Math.round(x * 1_000d) * 0x100000000L ^ (Math.round(y * 1_000d) & 0xffffffffL);
    }

    private void add(double x0, double y0, double x1, double y1) {
        if (count == ax.length) {
            int size = count * 2;
            ax = Arrays.copyOf(ax, size); ay = Arrays.copyOf(ay, size);
            bx = Arrays.copyOf(bx, size); by = Arrays.copyOf(by, size);
        }
        ax[count] = x0; ay[count] = y0; bx[count] = x1; by[count] = y1;
        count++;
    }

    private void finish() {
        ax = Arrays.copyOf(ax, count); ay = Arrays.copyOf(ay, count);
        bx = Arrays.copyOf(bx, count); by = Arrays.copyOf(by, count);
        stamps = new int[count];
        stamp = 0;
        indexNodes();
        buildGrid();
    }

    /** Numbers the corners and returns how many lines meet at each. */
    private int[] indexNodes() {
        HashMap<Long, Integer> ids = new HashMap<>();
        nodeA = new int[count]; nodeB = new int[count];
        nodeX = new double[count * 2]; nodeY = new double[count * 2];
        nodes = 0;
        int[] degree = new int[count * 2];
        for (int index = 0; index < count; index++) {
            nodeA[index] = node(ids, ax[index], ay[index]);
            nodeB[index] = node(ids, bx[index], by[index]);
            degree[nodeA[index]]++;
            degree[nodeB[index]]++;
        }
        return degree;
    }

    private int node(HashMap<Long, Integer> ids, double x, double y) {
        long key = place(x, y);
        Integer known = ids.get(key);
        if (known != null) return known;
        nodeX[nodes] = x; nodeY[nodes] = y;
        ids.put(key, nodes);
        return nodes++;
    }

    /** Joins loose ends that nearly meet; false when some stay loose. */
    private boolean closeGaps() {
        int[] degree = indexNodes();
        int[] loose = new int[nodes];
        int looseCount = 0;
        for (int index = 0; index < nodes; index++) if ((degree[index] & 1) == 1) loose[looseCount++] = index;
        if (looseCount == 0) return true;
        if (looseCount > MAX_LOOSE_ENDS) return false;
        boolean[] joined = new boolean[looseCount];
        boolean all = true;
        for (int first = 0; first < looseCount; first++) {
            if (joined[first]) continue;
            int best = -1;
            double nearest = GAP_MM;
            for (int second = first + 1; second < looseCount; second++) {
                if (joined[second]) continue;
                double distance = Math.hypot(nodeX[loose[first]] - nodeX[loose[second]], nodeY[loose[first]] - nodeY[loose[second]]);
                if (distance <= nearest) { nearest = distance; best = second; }
            }
            if (best < 0) { all = false; continue; }
            joined[first] = joined[best] = true;
            add(nodeX[loose[first]], nodeY[loose[first]], nodeX[loose[best]], nodeY[loose[best]]);
        }
        return all;
    }

    private void buildGrid() {
        minX = minY = Double.POSITIVE_INFINITY;
        maxX = maxY = Double.NEGATIVE_INFINITY;
        for (int index = 0; index < count; index++) {
            minX = Math.min(minX, Math.min(ax[index], bx[index])); maxX = Math.max(maxX, Math.max(ax[index], bx[index]));
            minY = Math.min(minY, Math.min(ay[index], by[index])); maxY = Math.max(maxY, Math.max(ay[index], by[index]));
        }
        if (count == 0) return;
        cell = Math.max(0.5, Math.max(maxX - minX, maxY - minY) / GRID);
        columns = (int) ((maxX - minX) / cell) + 1;
        rows = (int) ((maxY - minY) / cell) + 1;
        cellStarts = new int[columns * rows + 1];
        // Once to count what goes into each cell, once to put it there.
        for (int pass = 0; pass < 2; pass++) {
            for (int index = count - 1; index >= 0; index--) {
                int left = column(Math.min(ax[index], bx[index])), right = column(Math.max(ax[index], bx[index]));
                int bottom = row(Math.min(ay[index], by[index])), top = row(Math.max(ay[index], by[index]));
                for (int y = bottom; y <= top; y++) for (int x = left; x <= right; x++) {
                    if (pass == 0) cellStarts[y * columns + x]++;
                    else cellItems[--cellStarts[y * columns + x]] = index;
                }
            }
            if (pass == 0) {
                for (int slot = 1; slot < cellStarts.length; slot++) cellStarts[slot] += cellStarts[slot - 1];
                cellItems = new int[cellStarts[cellStarts.length - 1]];
            }
        }
    }

    private int column(double x) { return Math.max(0, Math.min(columns - 1, (int) Math.floor((x - minX) / cell))); }
    private int row(double y) { return Math.max(0, Math.min(rows - 1, (int) Math.floor((y - minY) / cell))); }

    boolean isEmpty() { return count == 0; }
    double minX() { return minX; }
    double maxX() { return maxX; }
    double minY() { return minY; }
    double maxY() { return maxY; }

    ArrayList<Slicer.Segment> segments() {
        ArrayList<Slicer.Segment> result = new ArrayList<>(count);
        for (int index = 0; index < count; index++)
            result.add(new Slicer.Segment(new Slicer.Point((float) ax[index], (float) ay[index]), new Slicer.Point((float) bx[index], (float) by[index])));
        return result;
    }

    boolean inside(double x, double y) { return bodies.winding(x, y, null, -1) != 0; }

    /**
     * How often the lines go round a spot, counter-clockwise ones up and clockwise ones down, leaving out one loop when asked. A line
     * counts at its lower end only, so a corner is never counted twice.
     */
    private int winding(double x, double y, int[] loopOf, int except) {
        if (count == 0 || y < minY || y > maxY || x > maxX) return 0;
        int turns = 0;
        int line = row(y);
        stamp++;
        for (int col = column(x); col < columns; col++) {
            int slot = line * columns + col;
            for (int item = cellStarts[slot]; item < cellStarts[slot + 1]; item++) {
                int index = cellItems[item];
                if (stamps[index] == stamp) continue;
                stamps[index] = stamp;
                if (ay[index] <= y == by[index] <= y || except >= 0 && loopOf[index] == except) continue;
                double at = ax[index] + (y - ay[index]) * (bx[index] - ax[index]) / (by[index] - ay[index]);
                if (at > x) turns += by[index] > ay[index] ? 1 : -1;
            }
        }
        return turns;
    }

    /** Makes one outline of bodies that reach into each other, and puts the solid on the left of every line. */
    private void joinBodies() {
        turnLoops();
        splitWhereLinesMeet();
        boolean[] keep = new boolean[count];
        LinkedHashMap<Long, int[]> unique = new LinkedHashMap<>();
        boolean changed = false;
        for (int index = 0; index < count; index++) {
            double dx = bx[index] - ax[index], dy = by[index] - ay[index], length = Math.hypot(dx, dy);
            double nx = -dy / length * TOLERANCE_MM, ny = dx / length * TOLERANCE_MM;
            double middleX = (ax[index] + bx[index]) / 2, middleY = (ay[index] + by[index]) / 2;
            boolean left = winding(middleX + nx, middleY + ny, null, -1) != 0, right = winding(middleX - nx, middleY - ny, null, -1) != 0;
            keep[index] = left != right && unique.put((long) nodeA[index] << 32 | nodeB[index], new int[0]) == null;
            changed |= !keep[index];
            if (keep[index] && right) flip(index);
        }
        if (!changed) return;
        LayerOutline whole = new LayerOutline(true);
        whole.ax = ax; whole.ay = ay; whole.bx = bx; whole.by = by;
        whole.count = count;
        whole.finish();
        bodies = whole;
        int total = count;
        count = 0;
        ax = new double[64]; ay = new double[64]; bx = new double[64]; by = new double[64];
        for (int index = 0; index < total; index++) if (keep[index]) add(whole.ax[index], whole.ay[index], whole.bx[index], whole.by[index]);
        finish();
    }

    private void flip(int index) {
        double x = ax[index], y = ay[index];
        ax[index] = bx[index]; ay[index] = by[index]; bx[index] = x; by[index] = y;
        int node = nodeA[index];
        nodeA[index] = nodeB[index]; nodeB[index] = node;
    }

    /** Cuts lines where others cross them or end on them, so that each piece is either wholly inside another body or wholly outside. */
    private void splitWhereLinesMeet() {
        HashMap<Integer, ArrayList<double[]>> cuts = new HashMap<>();
        for (int slot = 0; slot < columns * rows; slot++)
            for (int first = cellStarts[slot]; first < cellStarts[slot + 1]; first++)
                for (int second = first + 1; second < cellStarts[slot + 1]; second++) cut(cuts, cellItems[first], cellItems[second]);
        ArrayList<double[]> pieces = new ArrayList<>(count + cuts.size());
        for (int index = 0; index < count; index++) {
            double x = ax[index], y = ay[index];
            ArrayList<double[]> places = cuts.get(index);
            if (places != null) {
                places.sort((one, other) -> Double.compare(one[0], other[0]));
                for (double[] at : places) { pieces.add(new double[]{x, y, at[1], at[2]}); x = at[1]; y = at[2]; }
            }
            pieces.add(new double[]{x, y, bx[index], by[index]});
        }
        replace(pieces, true);
    }

    /** Takes these lines instead, without the ones that two bodies share. */
    private void replace(ArrayList<double[]> lines, boolean copies) {
        LinkedHashMap<Long, int[]> unique = new LinkedHashMap<>();
        HashMap<Long, Integer> corners = new HashMap<>();
        for (int index = 0; index < lines.size(); index++) {
            double[] line = lines.get(index);
            long from = corner(corners, line[0], line[1]), to = corner(corners, line[2], line[3]);
            if (from != to) meet(unique, from, to, index);
        }
        count = 0;
        ax = new double[64]; ay = new double[64]; bx = new double[64]; by = new double[64];
        for (int[] kept : unique.values())
            for (int copy = 0; copy < (copies ? kept[1] : 1); copy++) {
                double[] line = lines.get(kept[0]);
                add(line[0], line[1], line[2], line[3]);
            }
        finish();
    }

    private void cut(HashMap<Integer, ArrayList<double[]>> cuts, int first, int second) {
        if (Math.max(ax[first], bx[first]) < Math.min(ax[second], bx[second]) - TOUCH_MM || Math.max(ax[second], bx[second]) < Math.min(ax[first], bx[first]) - TOUCH_MM
                || Math.max(ay[first], by[first]) < Math.min(ay[second], by[second]) - TOUCH_MM || Math.max(ay[second], by[second]) < Math.min(ay[first], by[first]) - TOUCH_MM)
            return;
        boolean touches = cutAt(cuts, first, second, nodeA[second], ax[second], ay[second]) | cutAt(cuts, first, second, nodeB[second], bx[second], by[second])
                | cutAt(cuts, second, first, nodeA[first], ax[first], ay[first]) | cutAt(cuts, second, first, nodeB[first], bx[first], by[first]);
        if (touches || nodeA[first] == nodeA[second] || nodeA[first] == nodeB[second] || nodeB[first] == nodeA[second] || nodeB[first] == nodeB[second]) return;
        double dx = bx[first] - ax[first], dy = by[first] - ay[first], ex = bx[second] - ax[second], ey = by[second] - ay[second];
        double cross = dx * ey - dy * ex;
        if (Math.abs(cross) < 1e-12) return;
        double at = ((ax[second] - ax[first]) * ey - (ay[second] - ay[first]) * ex) / cross;
        double other = ((ax[second] - ax[first]) * dy - (ay[second] - ay[first]) * dx) / cross;
        if (at <= 0 || at >= 1 || other <= 0 || other >= 1) return;
        double x = ax[first] + dx * at, y = ay[first] + dy * at;
        mark(cuts, first, at, x, y);
        mark(cuts, second, other, x, y);
    }

    /** Cuts a line at the corner of another one that lies on it. */
    private boolean cutAt(HashMap<Integer, ArrayList<double[]>> cuts, int line, int other, int corner, double x, double y) {
        if (corner == nodeA[line] || corner == nodeB[line]) return false;
        double dx = bx[line] - ax[line], dy = by[line] - ay[line], length = Math.hypot(dx, dy);
        double along = ((x - ax[line]) * dx + (y - ay[line]) * dy) / length;
        if (along <= 0 || along >= length || Math.abs((x - ax[line]) * dy - (y - ay[line]) * dx) / length > TOUCH_MM) return false;
        mark(cuts, line, along / length, x, y);
        return true;
    }

    /** Lines that share more than one cell are looked at more than once, but are cut only once at each place. */
    private static void mark(HashMap<Integer, ArrayList<double[]>> cuts, int line, double at, double x, double y) {
        ArrayList<double[]> places = cuts.computeIfAbsent(line, ignored -> new ArrayList<>());
        for (double[] known : places) if (Math.abs(known[1] - x) < TOUCH_MM && Math.abs(known[2] - y) < TOUCH_MM) return;
        places.add(new double[]{at, x, y});
    }

    /**
     * Follows the lines round and gives each loop one direction, the one most of its length has: single triangles that face the wrong way
     * are common. A loop that runs backwards is a void when it lies in another body, and a body turned inside out when it does not.
     */
    private void turnLoops() {
        int[] starts = new int[nodes + 1], around = new int[count * 2];
        for (int index = 0; index < count; index++) { starts[nodeA[index]]++; starts[nodeB[index]]++; }
        for (int node = 1; node <= nodes; node++) starts[node] += starts[node - 1];
        for (int index = count - 1; index >= 0; index--) { around[--starts[nodeA[index]]] = index; around[--starts[nodeB[index]]] = index; }
        int[] loopOf = new int[count];
        Arrays.fill(loopOf, -1);
        ArrayList<int[]> loops = new ArrayList<>();
        ArrayList<Double> areas = new ArrayList<>();
        int[] walk = new int[count];
        boolean[] against = new boolean[count];
        double total = 0;
        for (int start = 0; start < count; start++) {
            if (loopOf[start] >= 0) continue;
            int loop = loops.size(), steps = 0;
            int first = nodeA[start], at = first, next = start;
            double along = 0, back = 0, area = 0;
            while (next >= 0) {
                loopOf[next] = loop;
                walk[steps++] = next;
                boolean forward = nodeA[next] == at;
                against[next] = !forward;
                double length = Math.hypot(bx[next] - ax[next], by[next] - ay[next]);
                if (forward) along += length; else back += length;
                double turn = (ax[next] - minX) * (by[next] - minY) - (bx[next] - minX) * (ay[next] - minY);
                area += forward ? turn : -turn;
                at = forward ? nodeB[next] : nodeA[next];
                next = -1;
                if (at == first) break;
                for (int item = starts[at]; item < starts[at + 1]; item++) {
                    int candidate = around[item];
                    if (loopOf[candidate] >= 0) continue;
                    next = candidate;
                    if (nodeA[candidate] == at) break;
                }
            }
            boolean reversed = back > along;
            for (int step = 0; step < steps; step++) if (against[walk[step]] != reversed) flip(walk[step]);
            if (reversed) area = -area;
            loops.add(Arrays.copyOf(walk, steps));
            areas.add(area);
            total += area;
        }
        if (total < 0) for (int loop = 0; loop < loops.size(); loop++) turn(loops, areas, loop);
        if (loops.size() == 1) return;
        boolean[] outer = new boolean[loops.size()];
        for (int loop = 0; loop < loops.size(); loop++) {
            if (areas.get(loop) >= 0) continue;
            int[] lines = loops.get(loop);
            int samples = Math.min(16, lines.length), outside = 0;
            for (int sample = 0; sample < samples; sample++) {
                int line = lines[(int) ((long) sample * lines.length / samples)];
                if (winding((ax[line] + bx[line]) / 2, (ay[line] + by[line]) / 2, loopOf, loop) == 0) outside++;
            }
            // A void lies wholly within its body.
            outer[loop] = outside * 4 >= samples;
        }
        for (int loop = 0; loop < loops.size(); loop++) if (outer[loop]) turn(loops, areas, loop);
    }

    private void turn(ArrayList<int[]> loops, ArrayList<Double> areas, int loop) {
        for (int line : loops.get(loop)) flip(line);
        areas.set(loop, -areas.get(loop));
    }

    /** The parts of a line that stay at least {@code distance} from the outline, as x0 y0 x1 y1. */
    ArrayList<double[]> clear(double x0, double y0, double x1, double y1, double distance) {
        ArrayList<double[]> blocked = new ArrayList<>();
        if (count > 0) {
            int left = column(Math.min(x0, x1) - distance), right = column(Math.max(x0, x1) + distance);
            int bottom = row(Math.min(y0, y1) - distance), top = row(Math.max(y0, y1) + distance);
            stamp++;
            for (int y = bottom; y <= top; y++) for (int x = left; x <= right; x++) {
                int slot = y * columns + x;
                for (int item = cellStarts[slot]; item < cellStarts[slot + 1]; item++) {
                    int index = cellItems[item];
                    if (stamps[index] == stamp) continue;
                    stamps[index] = stamp;
                    double[] range = near(x0, y0, x1, y1, index, distance);
                    if (range != null) blocked.add(range);
                }
            }
        }
        blocked.sort((first, second) -> Double.compare(first[0], second[0]));
        ArrayList<double[]> result = new ArrayList<>();
        double length = Math.hypot(x1 - x0, y1 - y0);
        double from = 0;
        for (double[] range : blocked) {
            if (range[0] > from) piece(result, x0, y0, x1, y1, from, range[0], length);
            from = Math.max(from, range[1]);
        }
        if (from < 1) piece(result, x0, y0, x1, y1, from, 1, length);
        return result;
    }

    private static void piece(ArrayList<double[]> result, double x0, double y0, double x1, double y1, double from, double to, double length) {
        if ((to - from) * length < SHORTEST_MM) return;
        result.add(new double[]{x0 + (x1 - x0) * from, y0 + (y1 - y0) * from, x0 + (x1 - x0) * to, y0 + (y1 - y0) * to});
    }

    /** Where along the line it comes closer than {@code radius} to one outline segment; the segment's surroundings are convex, so one range. */
    private double[] near(double x0, double y0, double x1, double y1, int index, double radius) {
        double ex = bx[index] - ax[index], ey = by[index] - ay[index];
        double length = Math.hypot(ex, ey);
        if (length < 1e-9) return null;
        ex /= length; ey /= length;
        double u = (x0 - ax[index]) * ex + (y0 - ay[index]) * ey, v = (y0 - ay[index]) * ex - (x0 - ax[index]) * ey;
        double du = (x1 - x0) * ex + (y1 - y0) * ey, dv = (y1 - y0) * ex - (x1 - x0) * ey;
        double low = Double.POSITIVE_INFINITY, high = Double.NEGATIVE_INFINITY;
        double[] along = between(u, du, 0, length), across = between(v, dv, -radius, radius);
        if (along != null && across != null) {
            double start = Math.max(along[0], across[0]), end = Math.min(along[1], across[1]);
            if (end > start) { low = start; high = end; }
        }
        for (int corner = 0; corner < 2; corner++) {
            double offset = u - (corner == 0 ? 0 : length);
            double a = du * du + dv * dv, b = offset * du + v * dv, c = offset * offset + v * v - radius * radius;
            double root = b * b - a * c;
            if (a < 1e-18 || root <= 0) continue;
            root = Math.sqrt(root);
            double start = Math.max(0, (-b - root) / a), end = Math.min(1, (-b + root) / a);
            if (end > start) { low = Math.min(low, start); high = Math.max(high, end); }
        }
        return high > low ? new double[]{low, high} : null;
    }

    private static double[] between(double start, double change, double low, double high) {
        if (Math.abs(change) < 1e-12) return start > low && start < high ? new double[]{0, 1} : null;
        double first = (low - start) / change, second = (high - start) / change;
        double from = Math.max(0, Math.min(first, second)), to = Math.min(1, Math.max(first, second));
        return to > from ? new double[]{from, to} : null;
    }

    /** The line that runs {@code depth} inside the outline all the way round, in printing order. */
    ArrayList<Slicer.Segment> wall(double depth) {
        thin = false;
        ArrayList<double[]> pieces = new ArrayList<>();
        double[] inwardX = new double[count], inwardY = new double[count];
        int[][] meeting = new int[nodes][];
        for (int index = 0; index < count; index++) {
            double dx = bx[index] - ax[index], dy = by[index] - ay[index];
            double length = Math.hypot(dx, dy);
            if (length < 1e-6) continue;
            double nx = -dy / length, ny = dx / length;
            inwardX[index] = nx; inwardY[index] = ny;
            remember(meeting, nodeA[index], index);
            remember(meeting, nodeB[index], index);
            ArrayList<double[]> kept = clear(ax[index] + nx * depth, ay[index] + ny * depth,
                    bx[index] + nx * depth, by[index] + ny * depth, depth - TOLERANCE_MM);
            if (kept.isEmpty() && length > depth * 5) thin = true;
            pieces.addAll(kept);
        }
        for (int node = 0; node < nodes; node++)
            if (meeting[node] != null && meeting[node][1] >= 0 && meeting[node][2] < 0) turn(pieces, node, meeting[node], inwardX, inwardY, depth);
        return ordered(pieces);
    }

    boolean lastWallWasThin() { return thin; }

    private static void remember(int[][] meeting, int node, int index) {
        if (meeting[node] == null) meeting[node] = new int[]{index, -1, -1};
        else if (meeting[node][1] < 0) meeting[node][1] = index;
        else meeting[node][2] = index;
    }

    /** Round an inner corner, where the shifted lines on both sides leave a gap. */
    private void turn(ArrayList<double[]> pieces, int node, int[] edges, double[] inwardX, double[] inwardY, double depth) {
        int first = edges[0], second = edges[1];
        double awayX = nodeA[second] == node ? bx[second] - ax[second] : ax[second] - bx[second];
        double awayY = nodeA[second] == node ? by[second] - ay[second] : ay[second] - by[second];
        if (inwardX[first] * awayX + inwardY[first] * awayY >= -1e-6 * Math.hypot(awayX, awayY)) return;
        double sweep = Math.atan2(inwardX[first] * inwardY[second] - inwardY[first] * inwardX[second],
                inwardX[first] * inwardX[second] + inwardY[first] * inwardY[second]);
        double step = 2 * Math.acos(Math.max(0, 1 - SAGITTA_MM / Math.max(depth, SAGITTA_MM)));
        int steps = Math.max(1, (int) Math.ceil(Math.abs(sweep) / Math.max(0.05, step)));
        double from = Math.atan2(inwardY[first], inwardX[first]);
        for (int index = 0; index < steps; index++) {
            double a = from + sweep * index / steps, b = from + sweep * (index + 1) / steps;
            pieces.addAll(clear(nodeX[node] + depth * Math.cos(a), nodeY[node] + depth * Math.sin(a),
                    nodeX[node] + depth * Math.cos(b), nodeY[node] + depth * Math.sin(b), depth - TOLERANCE_MM - 2 * SAGITTA_MM));
        }
    }

    /** End to end where the pieces meet, so the nozzle goes round a wall instead of jumping between its pieces. */
    private static ArrayList<Slicer.Segment> ordered(ArrayList<double[]> pieces) {
        Straightener result = new Straightener();
        HashMap<Long, ArrayList<Integer>> ends = new HashMap<>();
        for (int index = 0; index < pieces.size(); index++) {
            double[] piece = pieces.get(index);
            ends.computeIfAbsent(slot(piece[0], piece[1], 0, 0), ignored -> new ArrayList<>()).add(index);
            ends.computeIfAbsent(slot(piece[2], piece[3], 0, 0), ignored -> new ArrayList<>()).add(index);
        }
        boolean[] used = new boolean[pieces.size()];
        for (int start = 0; start < pieces.size(); start++) {
            int next = start;
            double x = pieces.get(start)[0], y = pieces.get(start)[1];
            while (next >= 0 && !used[next]) {
                used[next] = true;
                double[] piece = pieces.get(next);
                boolean forward = Math.hypot(piece[0] - x, piece[1] - y) <= Math.hypot(piece[2] - x, piece[3] - y);
                double endX = forward ? piece[2] : piece[0], endY = forward ? piece[3] : piece[1];
                result.add(forward ? piece[0] : piece[2], forward ? piece[1] : piece[3], endX, endY);
                x = endX; y = endY;
                next = -1;
                double nearest = LINK_MM;
                for (int row = -1; row <= 1; row++) for (int column = -1; column <= 1; column++) {
                    ArrayList<Integer> near = ends.get(slot(x, y, column, row));
                    if (near == null) continue;
                    for (int candidate : near) {
                        if (used[candidate]) continue;
                        double[] other = pieces.get(candidate);
                        double distance = Math.min(Math.hypot(other[0] - x, other[1] - y), Math.hypot(other[2] - x, other[3] - y));
                        if (distance < nearest) { nearest = distance; next = candidate; }
                    }
                }
            }
        }
        return result.done();
    }

    /** Joins pieces that lie on one line, to within what no printer shows: a fine mesh cuts its walls into hundreds of them. */
    private static final class Straightener {
        private static final double JOIN_MM = 0.005;
        private final ArrayList<Slicer.Segment> result = new ArrayList<>();
        private Slicer.Point last;
        private double startX, startY, endX, endY, reach, low, high, way;
        private boolean open;

        void add(double x0, double y0, double x1, double y1) {
            if (open && Math.hypot(x0 - endX, y0 - endY) <= JOIN_MM && extend(x1, y1)) return;
            flush();
            startX = x0; startY = y0;
            reach = 0; low = Double.NEGATIVE_INFINITY; high = Double.POSITIVE_INFINITY;
            open = true;
            if (!extend(x1, y1)) { endX = x1; endY = y1; }
        }

        /** Every end so far narrows the directions in which the line may leave its start and still pass it closely enough. */
        private boolean extend(double x, double y) {
            double distance = Math.hypot(x - startX, y - startY);
            if (distance <= reach || distance < 1e-9) return false;
            double angle = Math.atan2(y - startY, x - startX);
            if (reach == 0) way = angle;
            angle -= way;
            if (angle > Math.PI) angle -= 2 * Math.PI;
            if (angle < -Math.PI) angle += 2 * Math.PI;
            if (angle < low || angle > high) return false;
            double room = distance <= JOIN_MM ? Math.PI / 2 : Math.asin(JOIN_MM / distance);
            low = Math.max(low, angle - room); high = Math.min(high, angle + room);
            reach = distance;
            endX = x; endY = y;
            return true;
        }

        private void flush() {
            if (!open) return;
            Slicer.Point from = new Slicer.Point((float) startX, (float) startY);
            if (last != null && last.x == from.x && last.y == from.y) from = last;
            last = new Slicer.Point((float) endX, (float) endY);
            result.add(new Slicer.Segment(from, last));
        }

        ArrayList<Slicer.Segment> done() {
            flush();
            result.trimToSize();
            return result;
        }
    }

    private static final double LINK_MM = 0.06;

    private static long slot(double x, double y, int column, int row) {
        long cellX = (long) Math.floor(x / LINK_MM) + column, cellY = (long) Math.floor(y / LINK_MM) + row;
        return cellX * 0x100000000L ^ (cellY & 0xffffffffL);
    }
}
