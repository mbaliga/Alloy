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
    private static final double SAGITTA_MM = 0.005;
    private static final double SHORTEST_MM = 0.01;
    private static final int MAX_LOOSE_ENDS = 2_000;
    private static final int GRID = 64;

    private int count;
    private double[] ax = new double[64], ay = new double[64], bx = new double[64], by = new double[64];
    private int[] nodeA, nodeB;
    private double[] nodeX, nodeY;
    private int nodes;
    private double minX = Double.POSITIVE_INFINITY, minY = Double.POSITIVE_INFINITY;
    private double maxX = Double.NEGATIVE_INFINITY, maxY = Double.NEGATIVE_INFINITY;
    private double cell;
    private int columns, rows;
    private int[][] cells;
    private int[] cellSizes;
    private int[] stamps;
    private int stamp;
    /** False when the mesh leaves a hole in the outline, so inside and outside cannot be told apart. */
    final boolean closed;
    /** Set by {@link #wall}: part of the outline is too close to its other side for a line at that depth. */
    private boolean thin;

    /** Each segment has the solid on its left, as the triangle's winding says; the winding only decides which doubled lines cancel. */
    LayerOutline(ArrayList<Slicer.Segment> raw) {
        LinkedHashMap<Long, Slicer.Segment> unique = new LinkedHashMap<>();
        HashMap<Long, Integer> corners = new HashMap<>();
        for (Slicer.Segment segment : raw) {
            long from = corner(corners, segment.a), to = corner(corners, segment.b);
            if (from == to) continue;
            // Two bodies that touch share this line in opposite directions: it is inside the solid, not an edge of it.
            if (unique.remove(to << 32 | from) == null) unique.put(from << 32 | to, segment);
        }
        for (Slicer.Segment segment : unique.values()) add(segment.a.x, segment.a.y, segment.b.x, segment.b.y);
        closed = closeGaps() && count > 0;
        trim();
        indexNodes();
        buildGrid();
    }

    private static long corner(HashMap<Long, Integer> known, Slicer.Point point) {
        Integer id = known.putIfAbsent(place(point.x, point.y), known.size());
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
        minX = Math.min(minX, Math.min(x0, x1)); maxX = Math.max(maxX, Math.max(x0, x1));
        minY = Math.min(minY, Math.min(y0, y1)); maxY = Math.max(maxY, Math.max(y0, y1));
    }

    private void trim() {
        ax = Arrays.copyOf(ax, count); ay = Arrays.copyOf(ay, count);
        bx = Arrays.copyOf(bx, count); by = Arrays.copyOf(by, count);
        stamps = new int[count];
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
        if (count == 0) return;
        cell = Math.max(0.5, Math.max(maxX - minX, maxY - minY) / GRID);
        columns = (int) ((maxX - minX) / cell) + 1;
        rows = (int) ((maxY - minY) / cell) + 1;
        cells = new int[columns * rows][];
        cellSizes = new int[columns * rows];
        for (int index = 0; index < count; index++) {
            int left = column(Math.min(ax[index], bx[index])), right = column(Math.max(ax[index], bx[index]));
            int bottom = row(Math.min(ay[index], by[index])), top = row(Math.max(ay[index], by[index]));
            for (int y = bottom; y <= top; y++) for (int x = left; x <= right; x++) {
                int slot = y * columns + x;
                if (cells[slot] == null) cells[slot] = new int[4];
                else if (cellSizes[slot] == cells[slot].length) cells[slot] = Arrays.copyOf(cells[slot], cellSizes[slot] * 2);
                cells[slot][cellSizes[slot]++] = index;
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

    /** Even-odd test, with each line counted at its lower end only so a corner is never counted twice. */
    boolean inside(double x, double y) {
        if (count == 0 || y < minY || y > maxY || x > maxX) return false;
        boolean inside = false;
        int line = row(y);
        stamp++;
        for (int col = column(x); col < columns; col++) {
            int slot = line * columns + col;
            for (int item = 0; item < cellSizes[slot]; item++) {
                int index = cells[slot][item];
                if (stamps[index] == stamp) continue;
                stamps[index] = stamp;
                if ((ay[index] <= y) == (by[index] <= y)) continue;
                double at = ax[index] + (y - ay[index]) * (bx[index] - ax[index]) / (by[index] - ay[index]);
                if (at > x) inside = !inside;
            }
        }
        return inside;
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
                for (int item = 0; item < cellSizes[slot]; item++) {
                    int index = cells[slot][item];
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
            double middleX = (ax[index] + bx[index]) / 2, middleY = (ay[index] + by[index]) / 2;
            boolean left = inside(middleX + nx * TOLERANCE_MM, middleY + ny * TOLERANCE_MM);
            if (left == inside(middleX - nx * TOLERANCE_MM, middleY - ny * TOLERANCE_MM)) continue;
            if (!left) { nx = -nx; ny = -ny; }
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
        ArrayList<Slicer.Segment> result = new ArrayList<>(pieces.size());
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
                result.add(new Slicer.Segment(new Slicer.Point((float) (forward ? piece[0] : piece[2]), (float) (forward ? piece[1] : piece[3])),
                        new Slicer.Point((float) endX, (float) endY)));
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
        return result;
    }

    private static final double LINK_MM = 0.06;

    private static long slot(double x, double y, int column, int row) {
        long cellX = (long) Math.floor(x / LINK_MM) + column, cellY = (long) Math.floor(y / LINK_MM) + row;
        return cellX * 0x100000000L ^ (cellY & 0xffffffffL);
    }
}
