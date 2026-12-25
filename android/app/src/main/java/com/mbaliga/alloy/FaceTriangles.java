package com.mbaliga.alloy;

/**
 * Cuts one flat face of a model file into triangles that cover it and nothing else. A face may turn inwards, start at any corner, lie at
 * any angle in space, and go in to a hole and back out along the same line. Every corner of the face stays a corner of its triangles, so
 * that neighbouring faces still meet, and the triangles look the way the face does.
 */
final class FaceTriangles {
    interface Out { void add(int a, int b, int c); }

    private final double[] x, y;
    private final int[] before, after;
    private int left;
    /** The corners that do not turn outwards, by place: only one of these can be in the way of a cut. */
    private final int[] cellStart, cellCorner;
    private final double minX, minY, cellSize;
    private final int columns, rows;

    /** @param corners index triples are given back as positions in the face, from 0. */
    static void cut(float[] xyz, Out out) {
        int count = xyz.length / 3;
        if (count < 3) return;
        if (count == 3) { out.add(0, 1, 2); return; }
        double nx = 0d, ny = 0d, nz = 0d;
        for (int corner = 1; corner + 1 < count; corner++) {
            double ax = (double) xyz[corner * 3] - xyz[0], ay = (double) xyz[corner * 3 + 1] - xyz[1], az = (double) xyz[corner * 3 + 2] - xyz[2];
            double bx = (double) xyz[corner * 3 + 3] - xyz[0], by = (double) xyz[corner * 3 + 4] - xyz[1], bz = (double) xyz[corner * 3 + 5] - xyz[2];
            nx += ay * bz - az * by;
            ny += az * bx - ax * bz;
            nz += ax * by - ay * bx;
        }
        double[] first = new double[count], second = new double[count];
        // The face is looked at along the axis it faces most. That leaves its coordinates as they are in the file, without rounding.
        int along = Math.abs(nx) >= Math.abs(ny) && Math.abs(nx) >= Math.abs(nz) ? 0 : Math.abs(ny) >= Math.abs(nz) ? 1 : 2;
        double facing = along == 0 ? nx : along == 1 ? ny : nz;
        for (int corner = 0; corner < count; corner++) {
            double u = xyz[corner * 3 + (along + 1) % 3], v = xyz[corner * 3 + (along + 2) % 3];
            first[corner] = facing >= 0d ? u : v;
            second[corner] = facing >= 0d ? v : u;
        }
        // A face without an area has no side to look at it from.
        if (!(Math.abs(facing) > 0d) || bulgesEverywhere(first, second)) {
            for (int corner = 1; corner + 1 < count; corner++) out.add(0, corner, corner + 1);
            return;
        }
        new FaceTriangles(first, second).cut(out);
    }

    private static boolean bulgesEverywhere(double[] x, double[] y) {
        int count = x.length;
        for (int corner = 0; corner < count; corner++) {
            int next = (corner + 1) % count, last = (corner + 2) % count;
            if (!(turn(x[corner], y[corner], x[next], y[next], x[last], y[last]) > 0d)) return false;
            if (corner > 0 && corner + 1 < count && !(turn(x[0], y[0], x[corner], y[corner], x[next], y[next]) > 0d)) return false;
        }
        return true;
    }

    private static double turn(double ax, double ay, double bx, double by, double cx, double cy) {
        return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    }

    private FaceTriangles(double[] x, double[] y) {
        this.x = x;
        this.y = y;
        left = x.length;
        before = new int[left];
        after = new int[left];
        double lowX = Double.MAX_VALUE, lowY = Double.MAX_VALUE, highX = -Double.MAX_VALUE, highY = -Double.MAX_VALUE;
        for (int corner = 0; corner < left; corner++) {
            before[corner] = corner == 0 ? left - 1 : corner - 1;
            after[corner] = corner == left - 1 ? 0 : corner + 1;
            lowX = Math.min(lowX, x[corner]); highX = Math.max(highX, x[corner]);
            lowY = Math.min(lowY, y[corner]); highY = Math.max(highY, y[corner]);
        }
        minX = lowX;
        minY = lowY;
        double area = Math.max(highX - lowX, 1e-30) * Math.max(highY - lowY, 1e-30), longest = Math.max(highX - lowX, highY - lowY);
        cellSize = Math.max(Math.sqrt(area / left), longest / 512d);
        columns = (int) ((highX - lowX) / cellSize) + 1;
        rows = (int) ((highY - lowY) / cellSize) + 1;
        cellStart = new int[columns * rows + 1];
        int hollow = 0;
        for (int corner = 0; corner < left; corner++) if (!turnsOut(corner)) { cellStart[cell(corner) + 1]++; hollow++; }
        for (int cell = 0; cell < columns * rows; cell++) cellStart[cell + 1] += cellStart[cell];
        cellCorner = new int[hollow];
        int[] filled = new int[columns * rows];
        for (int corner = 0; corner < left; corner++) if (!turnsOut(corner)) {
            int cell = cell(corner);
            cellCorner[cellStart[cell] + filled[cell]++] = corner;
        }
    }

    private int column(double at) { return Math.max(0, Math.min(columns - 1, (int) ((at - minX) / cellSize))); }
    private int row(double at) { return Math.max(0, Math.min(rows - 1, (int) ((at - minY) / cellSize))); }
    private int cell(int corner) { return row(y[corner]) * columns + column(x[corner]); }

    private boolean turnsOut(int corner) {
        int from = before[corner], to = after[corner];
        return turn(x[from], y[from], x[corner], y[corner], x[to], y[to]) > 0d;
    }

    private void cut(Out out) {
        int corner = 0, untouched = 0;
        // 0: only cuts that nothing touches. 1: what lies on the rim of a cut is let through. 2: an outline that crosses itself: any cut.
        int leniency = 0;
        while (left > 3) {
            if (untouched >= left) { leniency++; untouched = 0; }
            if (leniency > 2 || (turnsOut(corner) && (leniency == 2 || nothingWithin(corner, leniency == 0)))) {
                int from = before[corner], to = after[corner];
                out.add(from, corner, to);
                after[from] = to;
                before[to] = from;
                left--;
                // Going on one further keeps the triangles from all meeting in one corner.
                corner = after[to];
                untouched = 0;
                leniency = 0;
            } else {
                corner = after[corner];
                untouched++;
            }
        }
        out.add(before[corner], corner, after[corner]);
    }

    private boolean nothingWithin(int corner, boolean orTouching) {
        int a = before[corner], c = after[corner];
        double ax = x[a], ay = y[a], bx = x[corner], by = y[corner], cx = x[c], cy = y[c];
        double rim = orTouching ? 0d : 1e-6d * turn(ax, ay, bx, by, cx, cy);
        int fromColumn = column(Math.min(ax, Math.min(bx, cx))), toColumn = column(Math.max(ax, Math.max(bx, cx)));
        int fromRow = row(Math.min(ay, Math.min(by, cy))), toRow = row(Math.max(ay, Math.max(by, cy)));
        for (int row = fromRow; row <= toRow; row++) {
            for (int index = cellStart[row * columns + fromColumn]; index < cellStart[row * columns + toColumn + 1]; index++) {
                int other = cellCorner[index];
                double px = x[other], py = y[other];
                if (after[before[other]] != other || other == a || other == corner || other == c) continue;
                // The way in to a hole and the way out of it share their corners.
                if ((px == ax && py == ay) || (px == bx && py == by) || (px == cx && py == cy)) continue;
                if (turn(ax, ay, bx, by, px, py) >= rim && turn(bx, by, cx, cy, px, py) >= rim && turn(cx, cy, ax, ay, px, py) >= rim
                        && !turnsOut(other)) return false;
            }
        }
        return true;
    }
}
