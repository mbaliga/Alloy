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

    /**
     * Numbers the corners and returns how many lines meet at each. Lines that share a corner end at exactly the same spot from here on: a
     * hair between two of them would let {@link #winding} look through the outline.
     */
    private int[] indexNodes() {
        HashMap<Long, Integer> ids = new HashMap<>();
        nodeA = new int[count]; nodeB = new int[count];
        nodeX = new double[count * 2]; nodeY = new double[count * 2];
        nodes = 0;
        int[] degree = new int[count * 2];
        for (int index = 0; index < count; index++) {
            nodeA[index] = node(ids, ax[index], ay[index]);
            nodeB[index] = node(ids, bx[index], by[index]);
            ax[index] = nodeX[nodeA[index]]; ay[index] = nodeY[nodeA[index]];
            bx[index] = nodeX[nodeB[index]]; by[index] = nodeY[nodeB[index]];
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
                    double[] range = near(x0, y0, x1, y1, ax[index], ay[index], bx[index], by[index], distance);
                    if (range != null) blocked.add(range);
                }
            }
        }
        return open(x0, y0, x1, y1, blocked);
    }

    /** What the blocked ranges leave of a line. */
    private static ArrayList<double[]> open(double x0, double y0, double x1, double y1, ArrayList<double[]> blocked) {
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
    private static double[] near(double x0, double y0, double x1, double y1, double fromX, double fromY, double toX, double toY, double radius) {
        double ex = toX - fromX, ey = toY - fromY;
        double length = Math.hypot(ex, ey);
        if (length < 1e-9) return null;
        ex /= length; ey /= length;
        double u = (x0 - fromX) * ex + (y0 - fromY) * ey, v = (y0 - fromY) * ex - (x0 - fromX) * ey;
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
        ArrayList<double[]> pieces = new ArrayList<>();
        for (int index = 0; index < count; index++) {
            double length = length(index);
            if (length >= 1e-6) line(pieces, index, 0, length, depth, depth, depth - TOLERANCE_MM, 1);
        }
        for (int[] corner : innerCorners()) turn(pieces, corner, 0, 1, depth, 1);
        return ordered(pieces);
    }

    /** The walls of one layer, the outermost first, and where the solid is so thin that they fill it from side to side. */
    static final class Walls {
        final ArrayList<ArrayList<Slicer.Segment>> lines = new ArrayList<>();
        /** Some of the solid is too thin for any line and is left out. */
        boolean leftOut;
        private final ArrayList<double[]> filled = new ArrayList<>();
        private double top = Double.NEGATIVE_INFINITY, bottom = Double.POSITIVE_INFINITY, left = bottom, right = top;

        /** What is left of a line where the walls do not fill the solid already, as x0 y0 x1 y1. */
        ArrayList<double[]> between(double[] line) {
            ArrayList<double[]> result = new ArrayList<>();
            result.add(line);
            if (Math.max(line[0], line[2]) < left || Math.min(line[0], line[2]) > right || Math.max(line[1], line[3]) < bottom || Math.min(line[1], line[3]) > top) return result;
            for (double[] zone : filled) {
                if (Math.max(line[0], line[2]) < zone[8] || Math.min(line[0], line[2]) > zone[9] || Math.max(line[1], line[3]) < zone[10] || Math.min(line[1], line[3]) > zone[11]) continue;
                ArrayList<double[]> rest = new ArrayList<>();
                for (double[] piece : result) without(rest, piece, zone);
                result = rest;
                if (result.isEmpty()) break;
            }
            return result;
        }

        /** The piece less what lies in the four-sided zone, whose corners go round counter-clockwise. */
        private static void without(ArrayList<double[]> rest, double[] piece, double[] zone) {
            double from = 0, to = 1, dx = piece[2] - piece[0], dy = piece[3] - piece[1];
            for (int side = 0; side < 4 && from < to; side++) {
                double x = zone[side * 2], y = zone[side * 2 + 1], ex = zone[(side * 2 + 2) % 8] - x, ey = zone[(side * 2 + 3) % 8] - y;
                double at = ex * (piece[1] - y) - ey * (piece[0] - x), change = ex * dy - ey * dx;
                if (Math.abs(change) < 1e-12) { if (at < 0) to = from; continue; }
                if (change > 0) from = Math.max(from, -at / change); else to = Math.min(to, -at / change);
            }
            if (from >= to) { rest.add(piece); return; }
            if (from > 1e-6) rest.add(new double[]{piece[0], piece[1], piece[0] + dx * from, piece[1] + dy * from});
            if (to < 1 - 1e-6) rest.add(new double[]{piece[0] + dx * to, piece[1] + dy * to, piece[2], piece[3]});
        }

        private void fill(double[] corners) {
            double[] zone = Arrays.copyOf(corners, 12);
            zone[8] = zone[10] = Double.POSITIVE_INFINITY; zone[9] = zone[11] = Double.NEGATIVE_INFINITY;
            for (int corner = 0; corner < 8; corner++) {
                int low = corner % 2 == 0 ? 8 : 10;
                zone[low] = Math.min(zone[low], corners[corner]);
                zone[low + 1] = Math.max(zone[low + 1], corners[corner]);
            }
            left = Math.min(left, zone[8]); right = Math.max(right, zone[9]); bottom = Math.min(bottom, zone[10]); top = Math.max(top, zone[11]);
            filled.add(zone);
        }
    }

    /** A solid thinner than this share of a line is left out. */
    private static final double THINNEST = 0.6;
    /** Sides that meet at less than 45 degrees face each other; at more it is a corner. */
    private static final double FACING = 0.7;

    /** A stretch of one edge of the outline, and how thick the solid behind it is at both ends. */
    private static final class Stretch {
        double from, to, thickFrom, thickTo;
        /** How many lines lie side by side across the solid here; 0 where it is too thin for one, -1 where it is thick. */
        int across;

        Stretch(double from, double to, double thickFrom, double thickTo, int across) {
            this.from = from; this.to = to; this.thickFrom = thickFrom; this.thickTo = thickTo; this.across = across;
        }

        double thick(double at) { return to - from < 1e-9 ? thickFrom : thickFrom + (thickTo - thickFrom) * (at - from) / (to - from); }
    }

    /** The stretches of every edge, or null for an edge that is thick from end to end. */
    private Stretch[][] faces;
    private boolean anyThin;
    private double facesWidth;
    private int facesWalls;

    /**
     * {@code count} walls of lines this wide. Where the solid is too thin for all of them its lines share it evenly: a wall of 1 mm is
     * two lines of 0.5 mm and not two of 0.4 mm with a slot between them, nor is one of 0.4 mm the same line twice.
     */
    Walls walls(int count, double width) {
        Walls walls = new Walls();
        look(count, width);
        ArrayList<ArrayList<double[]>> pieces = new ArrayList<>();
        for (int wall = 0; wall <= count; wall++) pieces.add(new ArrayList<>());
        ArrayList<double[]> middles = new ArrayList<>();
        double all = 0, missing = 0;
        for (int index = 0; index < this.count; index++) {
            double length = length(index), lost = 0;
            all += length;
            if (length < 1e-6) continue;
            if (faces[index] == null) {
                for (int wall = 0; wall < count; wall++) {
                    boolean any = line(pieces.get(wall), index, 0, length, (wall + 0.5) * width, (wall + 0.5) * width, (wall + 0.5) * width - TOLERANCE_MM, 1);
                    if (wall == 0 && !any && length > width * 2.5) walls.leftOut = true;
                }
                continue;
            }
            for (Stretch part : faces[index]) {
                if (part.across < 0) {
                    for (int wall = 0; wall < count; wall++) line(pieces.get(wall), index, part.from, part.to, (wall + 0.5) * width, (wall + 0.5) * width, (wall + 0.5) * width - TOLERANCE_MM, 1);
                    continue;
                }
                walls.fill(zone(index, part));
                if (part.across == 0) { lost += part.to - part.from; continue; }
                // Where it tapers the lines follow in short steps, each with its own width.
                int steps = 1 + (int) (Math.abs(part.thickTo - part.thickFrom) / part.across / (0.06 * width));
                for (int step = 0; step < steps; step++) {
                    double a = part.from + (part.to - part.from) * step / steps, b = part.from + (part.to - part.from) * (step + 1) / steps;
                    double before = part.thick(a) / part.across, after = part.thick(b) / part.across, flow = flow((before + after) / 2, width);
                    for (int wall = 0; wall < part.across / 2; wall++)
                        line(pieces.get(Math.min(wall, count)), index, a, b, (wall + 0.5) * before, (wall + 0.5) * after, (wall + 0.5) * Math.min(before, after) - TOLERANCE_MM, flow);
                    if (part.across % 2 == 1) {
                        int first = middles.size();
                        line(middles, index, a, b, part.across * before / 2, part.across * after / 2, part.across * Math.min(before, after) / 2 - 0.02 * width - TOLERANCE_MM, flow);
                        for (int made = first; made < middles.size(); made++) middles.set(made, with(middles.get(made), part.across / 2));
                    }
                }
            }
            missing += lost;
            // Every sharp edge ends in a little that is too thin.
            if (lost > width * (lost > length * 0.95 ? 2.5 : 5)) walls.leftOut = true;
        }
        // Many short edges make a round wall; none of them is long by itself.
        if (missing > width * 10 && missing > all * 0.05) walls.leftOut = true;
        for (int[] corner : innerCorners()) {
            Stretch one = end(corner[0], corner[2]), other = end(corner[1], corner[2]);
            if (one == null && other == null) {
                for (int wall = 0; wall < count; wall++) turn(pieces.get(wall), corner, 0, 1, (wall + 0.5) * width, 1);
                continue;
            }
            for (int half = 0; half < 2; half++) {
                Stretch side = half == 0 ? one : other;
                if (side == null) {
                    for (int wall = 0; wall < count; wall++) turn(pieces.get(wall), corner, half * 0.5, half * 0.5 + 0.5, (wall + 0.5) * width, 1);
                    continue;
                }
                if (side.across == 0) continue;
                double thick = nodeA[corner[half]] == corner[2] ? side.thickFrom : side.thickTo, each = thick / side.across;
                for (int wall = 0; wall < side.across / 2; wall++) turn(pieces.get(Math.min(wall, count)), corner, half * 0.5, half * 0.5 + 0.5, (wall + 0.5) * each, flow(each, width));
                if (side.across % 2 == 1) {
                    int first = middles.size();
                    turn(middles, corner, half * 0.5, half * 0.5 + 0.5, thick / 2, flow(each, width));
                    for (int made = first; made < middles.size(); made++) middles.set(made, with(middles.get(made), side.across / 2));
                }
            }
        }
        if (!middles.isEmpty()) {
            Middles once = new Middles(width);
            for (double[] piece : middles) for (double[] kept : once.add(piece)) pieces.get(Math.min((int) piece[5], count)).add(kept);
        }
        for (ArrayList<double[]> wall : pieces) walls.lines.add(ordered(wall));
        while (!walls.lines.isEmpty() && walls.lines.get(walls.lines.size() - 1).isEmpty()) walls.lines.remove(walls.lines.size() - 1);
        return walls;
    }

    /** A closed line round everything that {@link #walls} prints, thin or not, to tell what stands on what. */
    ArrayList<Slicer.Segment> edge(int count, double width) {
        look(count, width);
        return wall((anyThin ? THINNEST / 2 : 0.5) * width);
    }

    /** What the outline encloses, in square millimetres. */
    double area() {
        double twice = 0;
        for (int index = 0; index < count; index++) twice += (ax[index] - minX) * (by[index] - minY) - (bx[index] - minX) * (ay[index] - minY);
        return twice / 2;
    }

    private static double[] with(double[] piece, int wall) { double[] more = Arrays.copyOf(piece, 6); more[5] = wall; return more; }

    /** In steps of a fiftieth, so that pieces of one line stay one. */
    private static double flow(double line, double width) { return Math.max(1, Math.round(line / width * 50)) / 50d; }

    private double length(int index) { return Math.hypot(bx[index] - ax[index], by[index] - ay[index]); }

    /** The stretch at the end of an edge that lies at this corner, or null when the solid is thick there. */
    private Stretch end(int index, int node) {
        if (faces[index] == null) return null;
        Stretch part = faces[index][nodeA[index] == node ? 0 : faces[index].length - 1];
        return part.across < 0 ? null : part;
    }

    private double[] zone(int index, Stretch part) {
        double length = length(index), ex = (bx[index] - ax[index]) / length, ey = (by[index] - ay[index]) / length;
        double near = part.thickFrom / 2 + 0.02, far = part.thickTo / 2 + 0.02;
        return new double[]{ax[index] + ex * part.from, ay[index] + ey * part.from, ax[index] + ex * part.to, ay[index] + ey * part.to,
                ax[index] + ex * part.to - ey * far, ay[index] + ey * part.to + ex * far, ax[index] + ex * part.from - ey * near, ay[index] + ey * part.from + ex * near};
    }

    /** Measures how thick the solid is behind every edge, as far as so many lines from both sides reach. */
    private void look(int walls, double width) {
        if (faces != null && facesWalls == walls && facesWidth == width) return;
        faces = new Stretch[count][];
        facesWalls = walls; facesWidth = width;
        anyThin = false;
        double most = (2 * walls + 1.5) * width;
        ArrayList<double[]> behind = new ArrayList<>(), open = new ArrayList<>();
        for (int index = 0; index < count; index++) {
            double length = length(index);
            if (length < 1e-6) continue;
            double ex = (bx[index] - ax[index]) / length, ey = (by[index] - ay[index]) / length;
            // The other side can be further away than the solid is thick, where the two are not quite parallel.
            double reach = most * (1 + FACING) / (2 * FACING);
            double farX = -ey * reach, farY = ex * reach;
            int left = column(Math.min(Math.min(ax[index], bx[index]), Math.min(ax[index] + farX, bx[index] + farX))), right = column(Math.max(Math.max(ax[index], bx[index]), Math.max(ax[index] + farX, bx[index] + farX)));
            int bottom = row(Math.min(Math.min(ay[index], by[index]), Math.min(ay[index] + farY, by[index] + farY))), top = row(Math.max(Math.max(ay[index], by[index]), Math.max(ay[index] + farY, by[index] + farY)));
            behind.clear();
            stamp++;
            stamps[index] = stamp;
            for (int y = bottom; y <= top; y++) for (int x = left; x <= right; x++) {
                int slot = y * columns + x;
                for (int item = cellStarts[slot]; item < cellStarts[slot + 1]; item++) {
                    int other = cellItems[item];
                    if (stamps[other] == stamp) continue;
                    stamps[other] = stamp;
                    double dx = bx[other] - ax[other], dy = by[other] - ay[other], size = Math.hypot(dx, dy);
                    double facing = -(dx * ex + dy * ey) / Math.max(size, 1e-12);
                    if (facing < 1e-3) continue;
                    // From its right end to its left one, because it runs the other way.
                    double u0 = (bx[other] - ax[index]) * ex + (by[other] - ay[index]) * ey, v0 = (by[other] - ay[index]) * ex - (bx[other] - ax[index]) * ey;
                    double u1 = (ax[other] - ax[index]) * ex + (ay[other] - ay[index]) * ey, v1 = (ay[other] - ay[index]) * ex - (ax[other] - ax[index]) * ey;
                    if (u1 <= 1e-6 || u0 >= length - 1e-6 || Math.min(v0, v1) > reach || Math.max(v0, v1) < 1e-6 || u1 - u0 < 1e-6) continue;
                    behind.add(new double[]{u0, v0, u1, v1, facing});
                }
            }
            if (behind.isEmpty()) continue;
            Stretch[] parts = stretches(behind, open, length, width, most);
            if (parts == null) continue;
            faces[index] = parts;
            anyThin = true;
        }
    }

    private static Stretch[] stretches(ArrayList<double[]> behind, ArrayList<double[]> open, double length, double width, double most) {
        double[] places = new double[behind.size() * 2 + 2];
        int found = 0;
        places[found++] = 0; places[found++] = length;
        for (double[] line : behind) { places[found++] = Math.max(0, Math.min(length, line[0])); places[found++] = Math.max(0, Math.min(length, line[2])); }
        Arrays.sort(places);
        behind.sort((first, second) -> Double.compare(first[0], second[0]));
        open.clear();
        ArrayList<Stretch> parts = new ArrayList<>();
        boolean any = false;
        int next = 0;
        double[] last = null;
        for (int place = 0; place + 1 < places.length; place++) {
            double from = places[place], to = places[place + 1], middle = (from + to) / 2;
            if (to - from < 1e-6) continue;
            while (next < behind.size() && behind.get(next)[0] <= middle) open.add(behind.get(next++));
            open.removeIf(line -> line[2] < middle);
            double[] nearest = null;
            double best = Double.POSITIVE_INFINITY;
            for (double[] line : open) {
                double away = at(line, middle);
                if (away > 1e-6 && away < best) { best = away; nearest = line; }
            }
            if (nearest != null && nearest[4] < FACING) nearest = null;
            Stretch before = parts.isEmpty() ? null : parts.get(parts.size() - 1);
            if (before != null && nearest == last) {
                before.to = to;
                if (nearest != null) before.thickTo = thick(nearest, to);
            } else parts.add(nearest == null ? new Stretch(from, to, most, most, -1) : new Stretch(from, to, thick(nearest, from), thick(nearest, to), 0));
            last = nearest;
        }
        // Cut where the number of lines changes.
        ArrayList<Stretch> cut = new ArrayList<>();
        for (Stretch part : parts) {
            if (part.across < 0) { cut.add(part); continue; }
            double low = Math.min(part.thickFrom, part.thickTo), high = Math.max(part.thickFrom, part.thickTo);
            ArrayList<Double> at = new ArrayList<>();
            for (double limit = THINNEST * width; limit <= most + 1e-9; limit = limit < width ? 1.5 * width : limit + width)
                if (limit > low + 1e-9 && limit < high - 1e-9) at.add(part.from + (part.to - part.from) * (limit - part.thickFrom) / (part.thickTo - part.thickFrom));
            java.util.Collections.sort(at);
            at.add(part.to);
            double from = part.from;
            for (double to : at) {
                double a = part.thick(from), b = part.thick(to), middle = (a + b) / 2;
                int across = middle < THINNEST * width - 1e-6 ? 0 : middle >= most - 1e-6 ? -1 : Math.max(1, (int) Math.round(middle / width));
                cut.add(new Stretch(from, to, a, b, across));
                any |= across >= 0;
                from = to;
            }
        }
        if (!any) return null;
        bridge(cut, length, most);
        return cut.toArray(new Stretch[0]);
    }

    /** Past a corner or the foot of a rib the other side is out of sight for a moment. The lines beside that place run on through it. */
    private static void bridge(ArrayList<Stretch> parts, double length, double most) {
        for (int index = 0; index < parts.size(); index++) {
            Stretch part = parts.get(index);
            if (part.across >= 0 || part.to - part.from > most) continue;
            Stretch before = index > 0 ? parts.get(index - 1) : null, after = index + 1 < parts.size() ? parts.get(index + 1) : null;
            boolean from = before != null && before.across > 0, to = after != null && after.across > 0;
            if (!from && !to || !from && before != null || !to && after != null) continue;
            Stretch like = from ? before : after;
            part.across = like.across;
            part.thickFrom = from ? before.thickTo : after.thickFrom;
            part.thickTo = to && after.across == like.across ? after.thickFrom : part.thickFrom;
        }
    }

    private static double at(double[] line, double u) { return line[1] + (line[3] - line[1]) * (u - line[0]) / (line[2] - line[0]); }

    /** The widest circle that touches the edge here and the other side: as wide as the solid is thick. */
    private static double thick(double[] line, double u) { return 2 * Math.max(0, at(line, u)) * line[4] / (1 + line[4]); }

    /** Middle lines are found from both sides; each place is printed once. */
    private static final class Middles {
        private static final double CELL_MM = 1;
        private final HashMap<Long, ArrayList<double[]>> near = new HashMap<>();
        private final double width;

        Middles(double width) { this.width = width; }

        /** Where along a piece it runs beside another one, not counting that one's ends: there the next piece goes on. */
        private static double[] beside(double[] piece, double[] other, double close) {
            double ex = other[2] - other[0], ey = other[3] - other[1], length = Math.hypot(ex, ey);
            if (length < 1e-9) return null;
            ex /= length; ey /= length;
            double[] along = LayerOutline.between((piece[0] - other[0]) * ex + (piece[1] - other[1]) * ey, (piece[2] - piece[0]) * ex + (piece[3] - piece[1]) * ey, 0, length);
            double[] across = LayerOutline.between((piece[1] - other[1]) * ex - (piece[0] - other[0]) * ey, (piece[3] - piece[1]) * ex - (piece[2] - piece[0]) * ey, -close, close);
            if (along == null || across == null) return null;
            double from = Math.max(along[0], across[0]), to = Math.min(along[1], across[1]);
            return to > from ? new double[]{from, to} : null;
        }

        ArrayList<double[]> add(double[] piece) {
            double close = 0.35 * width * Math.min(1, piece[4]);
            int left = (int) Math.floor((Math.min(piece[0], piece[2]) - close) / CELL_MM), right = (int) Math.floor((Math.max(piece[0], piece[2]) + close) / CELL_MM);
            int bottom = (int) Math.floor((Math.min(piece[1], piece[3]) - close) / CELL_MM), top = (int) Math.floor((Math.max(piece[1], piece[3]) + close) / CELL_MM);
            ArrayList<double[]> blocked = new ArrayList<>(), result = new ArrayList<>();
            for (int y = bottom; y <= top; y++) for (int x = left; x <= right; x++) {
                ArrayList<double[]> there = near.get(x * 0x100000000L ^ (y & 0xffffffffL));
                if (there != null) for (double[] other : there) {
                    double[] range = beside(piece, other, close);
                    if (range != null) blocked.add(range);
                }
            }
            for (double[] kept : open(piece[0], piece[1], piece[2], piece[3], blocked)) {
                double[] one = {kept[0], kept[1], kept[2], kept[3], piece[4]};
                result.add(one);
            }
            for (double[] one : result) {
                // By the cells along it and not all in its box, which for a long slanting line are thousands.
                double length = Math.hypot(one[2] - one[0], one[3] - one[1]);
                int steps = 1 + (int) (length / (CELL_MM / 2));
                long before = Long.MIN_VALUE;
                for (int step = 0; step <= steps; step++) {
                    int x = (int) Math.floor((one[0] + (one[2] - one[0]) * step / steps) / CELL_MM), y = (int) Math.floor((one[1] + (one[3] - one[1]) * step / steps) / CELL_MM);
                    long cell = x * 0x100000000L ^ (y & 0xffffffffL);
                    if (cell != before) for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
                        ArrayList<double[]> there = near.computeIfAbsent((x + i) * 0x100000000L ^ ((y + j) & 0xffffffffL), ignored -> new ArrayList<>());
                        if (there.isEmpty() || there.get(there.size() - 1) != one) there.add(one);
                    }
                    before = cell;
                }
            }
            return result;
        }
    }

    /** A stretch of an edge moved inwards, as far as it stays clear of the rest of the outline. */
    private boolean line(ArrayList<double[]> pieces, int index, double from, double to, double depthFrom, double depthTo, double clear, double flow) {
        double length = length(index), ex = (bx[index] - ax[index]) / length, ey = (by[index] - ay[index]) / length;
        double x0 = from == 0 ? ax[index] : ax[index] + ex * from, y0 = from == 0 ? ay[index] : ay[index] + ey * from;
        double x1 = to == length ? bx[index] : ax[index] + ex * to, y1 = to == length ? by[index] : ay[index] + ey * to;
        ArrayList<double[]> kept = clear(x0 - ey * depthFrom, y0 + ex * depthFrom, x1 - ey * depthTo, y1 + ex * depthTo, clear);
        for (double[] piece : kept) add(pieces, piece, flow);
        return !kept.isEmpty();
    }

    private static void remember(int[][] meeting, int node, int index) {
        if (meeting[node] == null) meeting[node] = new int[]{index, -1, -1};
        else if (meeting[node][1] < 0) meeting[node][1] = index;
        else meeting[node][2] = index;
    }

    /** The corners where the outline turns away from the solid, as first edge, second edge and corner: there the shifted lines leave a gap. */
    private ArrayList<int[]> innerCorners() {
        int[][] meeting = new int[nodes][];
        for (int index = 0; index < count; index++) {
            if (length(index) < 1e-6) continue;
            remember(meeting, nodeA[index], index);
            remember(meeting, nodeB[index], index);
        }
        ArrayList<int[]> corners = new ArrayList<>();
        for (int node = 0; node < nodes; node++) {
            if (meeting[node] == null || meeting[node][1] < 0 || meeting[node][2] >= 0) continue;
            int first = meeting[node][0], second = meeting[node][1];
            double awayX = nodeA[second] == node ? bx[second] - ax[second] : ax[second] - bx[second];
            double awayY = nodeA[second] == node ? by[second] - ay[second] : ay[second] - by[second];
            double length = length(first), nx = -(by[first] - ay[first]) / length, ny = (bx[first] - ax[first]) / length;
            if (nx * awayX + ny * awayY < -1e-6 * Math.hypot(awayX, awayY)) corners.add(new int[]{first, second, node});
        }
        return corners;
    }

    /** Round an inner corner, or part of the way round. */
    private void turn(ArrayList<double[]> pieces, int[] corner, double begin, double stop, double depth, double flow) {
        int first = corner[0], second = corner[1], node = corner[2];
        double one = length(first), other = length(second);
        double ax1 = -(by[first] - ay[first]) / one, ay1 = (bx[first] - ax[first]) / one, ax2 = -(by[second] - ay[second]) / other, ay2 = (bx[second] - ax[second]) / other;
        double whole = Math.atan2(ax1 * ay2 - ay1 * ax2, ax1 * ax2 + ay1 * ay2), sweep = whole * (stop - begin);
        double step = 2 * Math.acos(Math.max(0, 1 - SAGITTA_MM / Math.max(depth, SAGITTA_MM)));
        int steps = Math.max(1, (int) Math.ceil(Math.abs(sweep) / Math.max(0.05, step)));
        double from = Math.atan2(ay1, ax1) + whole * begin;
        for (int index = 0; index < steps; index++) {
            double a = from + sweep * index / steps, b = from + sweep * (index + 1) / steps;
            for (double[] piece : clear(nodeX[node] + depth * Math.cos(a), nodeY[node] + depth * Math.sin(a),
                    nodeX[node] + depth * Math.cos(b), nodeY[node] + depth * Math.sin(b), depth - TOLERANCE_MM - 2 * SAGITTA_MM))
                add(pieces, piece, flow);
        }
    }

    private void add(ArrayList<double[]> pieces, double[] piece, double flow) {
        // Where the solid is thinner than the line lies deep, the line has come out on its other side.
        if (!anyThin || inside((piece[0] + piece[2]) / 2, (piece[1] + piece[3]) / 2)) pieces.add(new double[]{piece[0], piece[1], piece[2], piece[3], flow});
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
                result.add(forward ? piece[0] : piece[2], forward ? piece[1] : piece[3], endX, endY, (float) piece[4]);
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
        private float flow;

        void add(double x0, double y0, double x1, double y1, float width) {
            if (open && width == flow && Math.hypot(x0 - endX, y0 - endY) <= JOIN_MM && extend(x1, y1)) return;
            flush();
            flow = width;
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
            result.add(new Slicer.Segment(from, last, flow));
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
