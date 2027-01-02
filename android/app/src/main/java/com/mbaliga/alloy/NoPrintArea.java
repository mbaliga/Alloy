package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The part of a plate where a printer cannot print, although the head can go there. Presets name it bed_exclude_area, as corners of
 * rectangles, four to each, in millimetres from the front left of the plate.
 */
final class NoPrintArea {
    static final String KEY = "bed_exclude_area";
    /**
     * The front left corner of a P1S, as in "Bambu Lab P1S 0.4 nozzle.json" of Bambu Studio at the revision that the bundled P1S profiles name
     * (da8b44ee34dd349f2ae0df3f1cbae366df482354). A recipe from before profiles kept the area says only which printer it is for.
     */
    static final String P1S = "0x0,18x0,18x28,0x28";
    private static final java.util.regex.Pattern P1S_NAME = java.util.regex.Pattern.compile("\\bp1s\\b");
    static final NoPrintArea NONE = new NoPrintArea(Collections.emptyList());
    private static final int MAX_RECTANGLES = 64;

    /** Left, front, right and back of each rectangle. */
    final List<double[]> rectangles;

    private NoPrintArea(List<double[]> rectangles) { this.rectangles = rectangles; }

    static NoPrintArea of(Map<String, String> settings, String printer, float bedX, float bedY) {
        String named = settings == null ? null : settings.get(KEY);
        if (named != null) return parse(named);
        boolean p1s = printer != null && bedX == 256f && bedY == 256f && P1S_NAME.matcher(printer.toLowerCase(Locale.US)).find();
        return p1s ? parse(P1S) : NONE;
    }

    /** Points that make no rectangle, such as the single 0x0 of a printer without such an area, count for nothing. */
    static NoPrintArea parse(String points) {
        ArrayList<double[]> corners = new ArrayList<>();
        for (String point : points.split("[,;]")) {
            String[] parts = point.trim().toLowerCase(Locale.US).split("x", -1);
            if (parts.length != 2) continue;
            try {
                double x = Double.parseDouble(parts[0].trim()), y = Double.parseDouble(parts[1].trim());
                if (Double.isFinite(x) && Double.isFinite(y)) corners.add(new double[]{x, y});
            } catch (NumberFormatException notAPoint) { /* what cannot be read bounds nothing */ }
        }
        // One shape with another number of corners is taken as the rectangle around it.
        int each = corners.size() % 4 == 0 ? 4 : Math.max(1, corners.size());
        ArrayList<double[]> found = new ArrayList<>();
        for (int first = 0; first < corners.size() && found.size() < MAX_RECTANGLES; first += each) {
            double[] box = {Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY};
            for (double[] corner : corners.subList(first, first + each)) {
                box[0] = Math.min(box[0], corner[0]); box[1] = Math.min(box[1], corner[1]);
                box[2] = Math.max(box[2], corner[0]); box[3] = Math.max(box[3], corner[1]);
            }
            if (box[2] - box[0] > 0d && box[3] - box[1] > 0d) found.add(box);
        }
        return found.isEmpty() ? NONE : new NoPrintArea(Collections.unmodifiableList(found));
    }

    boolean isEmpty() { return rectangles.isEmpty(); }

    /** Whether a straight line comes further into the area than this. */
    boolean crossedBy(double fromX, double fromY, double toX, double toY, double slack) {
        for (double[] box : rectangles) if (crosses(box, fromX, fromY, toX, toY, slack)) return true;
        return false;
    }

    private static boolean crosses(double[] box, double fromX, double fromY, double toX, double toY, double slack) {
        double left = box[0] + slack, front = box[1] + slack, right = box[2] - slack, back = box[3] - slack;
        if (box[0] <= 0d) left = Double.NEGATIVE_INFINITY;
        if (box[1] <= 0d) front = Double.NEGATIVE_INFINITY;
        double enter = 0d, leave = 1d;
        double[] from = {fromX, fromY}, way = {toX - fromX, toY - fromY}, low = {left, front}, high = {right, back};
        for (int axis = 0; axis < 2; axis++) {
            if (way[axis] == 0d) {
                if (from[axis] <= low[axis] || from[axis] >= high[axis]) return false;
                continue;
            }
            double one = (low[axis] - from[axis]) / way[axis], other = (high[axis] - from[axis]) / way[axis];
            enter = Math.max(enter, Math.min(one, other));
            leave = Math.min(leave, Math.max(one, other));
            if (enter >= leave) return false;
        }
        return true;
    }

    /** The first rectangle that some face of the model lies over or under, with the model moved this far, or null. */
    double[] reachedBy(float[] vertices, int[] triangles, double shiftX, double shiftY) {
        double[] x = new double[3], y = new double[3];
        for (double[] box : rectangles) for (int at = 0; at + 2 < triangles.length; at += 3) {
            for (int corner = 0; corner < 3; corner++) {
                x[corner] = vertices[triangles[at + corner] * 3] + shiftX;
                y[corner] = vertices[triangles[at + corner] * 3 + 1] + shiftY;
            }
            if (overlaps(box, x, y)) return box;
        }
        return null;
    }

    /** Whether a rectangle, given as left, front, right and back, lies in part over the area. */
    boolean under(double left, double front, double right, double back) {
        for (double[] box : rectangles)
            if (right > box[0] + TOUCH_MM && left < box[2] - TOUCH_MM && back > box[1] + TOUCH_MM && front < box[3] - TOUCH_MM) return true;
        return false;
    }

    /**
     * Whether things that stand on the plate like this, each as left, front, right and back, and with the middle of them all on its middle, are clear
     * of the area. @param moved whether they may also stand as far to one side as the print is moved for it
     */
    boolean leaves(List<double[]> things, double bedX, double bedY, boolean moved) {
        if (rectangles.isEmpty()) return true;
        double[] all = {Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY};
        for (double[] thing : things) for (int axis = 0; axis < 2; axis++) { all[axis] = Math.min(all[axis], thing[axis]); all[axis + 2] = Math.max(all[axis + 2], thing[axis + 2]); }
        double x = (bedX - all[0] - all[2]) / 2d, y = (bedY - all[1] - all[3]) / 2d;
        if (clear(things, x, y)) return true;
        if (moved) for (double[] box : rectangles) for (double[] way : new double[][]{{box[2] - all[0], y}, {box[0] - all[2], y}, {x, box[3] - all[1]}, {x, box[1] - all[3]}})
            if (all[0] + way[0] >= -TOUCH_MM && all[2] + way[0] <= bedX + TOUCH_MM && all[1] + way[1] >= -TOUCH_MM && all[3] + way[1] <= bedY + TOUCH_MM && clear(things, way[0], way[1])) return true;
        return false;
    }

    private boolean clear(List<double[]> things, double x, double y) {
        for (double[] thing : things) if (under(thing[0] + x, thing[1] + y, thing[2] + x, thing[3] + y)) return false;
        return true;
    }

    /** What only touches the edge is beside the area. */
    private static final double TOUCH_MM = 0.01d;

    private static boolean overlaps(double[] box, double[] x, double[] y) {
        if (Math.max(x[0], Math.max(x[1], x[2])) <= box[0] + TOUCH_MM || Math.min(x[0], Math.min(x[1], x[2])) >= box[2] - TOUCH_MM
                || Math.max(y[0], Math.max(y[1], y[2])) <= box[1] + TOUCH_MM || Math.min(y[0], Math.min(y[1], y[2])) >= box[3] - TOUCH_MM) return false;
        for (int side = 0; side < 3; side++)
            if (crosses(box, x[side], y[side], x[(side + 1) % 3], y[(side + 1) % 3], TOUCH_MM)) return true;
        // No side comes in, so the area is either wholly under the face or wholly beside it.
        double middleX = (box[0] + box[2]) / 2d, middleY = (box[1] + box[3]) / 2d;
        boolean left = false, right = false;
        for (int side = 0; side < 3; side++) {
            int next = (side + 1) % 3;
            double turn = (x[next] - x[side]) * (middleY - y[side]) - (y[next] - y[side]) * (middleX - x[side]);
            left |= turn > 0d;
            right |= turn < 0d;
        }
        return left != right;
    }

    /** Where a rectangle is, in words. */
    static String place(double[] box, float bedX, float bedY) {
        String size = String.format(Locale.US, "%.0f × %.0f mm", box[2] - box[0], box[3] - box[1]);
        String side = box[0] <= 0d && box[2] < bedX ? "left" : box[2] >= bedX && box[0] > 0d ? "right" : null;
        String edge = box[1] <= 0d && box[3] < bedY ? "front" : box[3] >= bedY && box[1] > 0d ? "back" : null;
        if (side != null && edge != null) return "the " + edge + " " + side + " corner of the plate (" + size + ")";
        if (side != null || edge != null) return "a strip at the " + (side != null ? side : edge) + " of the plate (" + size + ")";
        return String.format(Locale.US, "an area of the plate (%s, from %.0f mm right and %.0f mm back of its front left corner)", size, box[0], box[1]);
    }
}
