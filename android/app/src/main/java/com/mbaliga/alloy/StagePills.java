package com.mbaliga.alloy;

import android.content.Context;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;

/**
 * The pills around a model. On a stage with room each stands in its own place; where one of them would cover another control or go over
 * the edge, on a small screen, on a phone held sideways or with large letters, all of them line up in one row along the lower edge
 * instead, and that row scrolls. The lowest stages have no room for the row either; everything a pill opens has another way in.
 */
final class StagePills extends HorizontalScrollView {
    private final FrameLayout stage;
    private final View[] pills, controls;
    private final ViewGroup.LayoutParams[] places;
    private final LinearLayout row;
    private final int gap;
    private boolean lined;

    /** @param controls what is on the stage already and stays where it is */
    StagePills(Context context, FrameLayout stage, View[] controls, View... pills) {
        super(context);
        this.stage = stage;
        this.controls = controls;
        this.pills = pills;
        float density = context.getResources().getDisplayMetrics().density;
        gap = Math.round(4 * density);
        places = new ViewGroup.LayoutParams[pills.length];
        row = new LinearLayout(context);
        row.setPadding(Math.round(10 * density), Math.round(6 * density), Math.round(10 * density), Math.round(10 * density));
        row.setClipToPadding(false);
        setHorizontalScrollBarEnabled(false);
        addView(row, new FrameLayout.LayoutParams(-2, -2));
        setVisibility(View.GONE);
        for (int index = 0; index < pills.length; index++) {
            places[index] = pills[index].getLayoutParams();
            stage.addView(pills[index]);
        }
        stage.addView(this, new FrameLayout.LayoutParams(-2, -2, android.view.Gravity.BOTTOM | android.view.Gravity.LEFT));
        stage.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            // Nothing can move while it is being laid out.
            boolean tooLow = bottom - top < 150 * density;
            if (row.getVisibility() != (tooLow ? View.INVISIBLE : View.VISIBLE)) row.setVisibility(tooLow ? View.INVISIBLE : View.VISIBLE);
            if (lined == roomForAll(right - left, bottom - top)) view.post(() -> arrange(!roomForAll(stage.getWidth(), stage.getHeight())));
        });
    }

    private void arrange(boolean inRow) {
        if (inRow == lined) return;
        lined = inRow;
        for (int index = 0; index < pills.length; index++) {
            ((ViewGroup) pills[index].getParent()).removeView(pills[index]);
            if (inRow) {
                LinearLayout.LayoutParams next = new LinearLayout.LayoutParams(-2, -2);
                if (index > 0) next.leftMargin = 2 * gap;
                row.addView(pills[index], next);
            } else stage.addView(pills[index], places[index]);
        }
        setVisibility(inRow ? View.VISIBLE : View.GONE);
    }

    private boolean roomForAll(int width, int height) {
        int[][] taken = new int[controls.length + pills.length][];
        int count = 0;
        for (View control : controls) if (control.getVisibility() == View.VISIBLE) taken[count++] = placeOf(control, control.getLayoutParams(), width, height);
        for (int index = 0; index < pills.length; index++) {
            int[] place = placeOf(pills[index], places[index], width, height);
            // One that ends right at the edge has been squeezed to end there.
            if (place[0] < gap || place[1] < gap || place[2] > width - gap || place[3] > height - gap) return false;
            for (int other = 0; other < count; other++) if (meet(place, taken[other], gap)) return false;
            taken[count++] = place;
        }
        return true;
    }

    /** At an edge or in a corner, this far from the edges it stands at and free of the others, because a margin there would squeeze it. */
    static FrameLayout.LayoutParams place(int gravity, int fromSide, int fromEnd) {
        FrameLayout.LayoutParams place = new FrameLayout.LayoutParams(-2, -2, gravity);
        // The values of opposite edges share bits, so each is compared whole.
        int across = gravity & 7, down = gravity & 0x70;
        if (across == android.view.Gravity.LEFT) place.leftMargin = fromSide;
        if (across == android.view.Gravity.RIGHT) place.rightMargin = fromSide;
        if (down == android.view.Gravity.TOP) place.topMargin = fromEnd;
        if (down == android.view.Gravity.BOTTOM) place.bottomMargin = fromEnd;
        return place;
    }

    /** Where a view of its present size stands on a stage: left, top, right, bottom. */
    private static int[] placeOf(View view, ViewGroup.LayoutParams params, int width, int height) {
        FrameLayout.LayoutParams place = (FrameLayout.LayoutParams) params;
        int wide = view.getMeasuredWidth(), high = view.getMeasuredHeight(), across = place.gravity & 7, down = place.gravity & 0x70;
        int left = across == android.view.Gravity.RIGHT ? width - wide - place.rightMargin
                : across == android.view.Gravity.CENTER_HORIZONTAL ? (width - wide) / 2 + place.leftMargin - place.rightMargin : place.leftMargin;
        int top = down == android.view.Gravity.BOTTOM ? height - high - place.bottomMargin
                : down == android.view.Gravity.CENTER_VERTICAL ? (height - high) / 2 + place.topMargin - place.bottomMargin : place.topMargin;
        return new int[]{left, top, left + wide, top + high};
    }

    private static boolean meet(int[] one, int[] other, int gap) {
        return one[0] < other[2] + gap && other[0] < one[2] + gap && one[1] < other[3] + gap && other[1] < one[3] + gap;
    }

    /**
     * Hides what only decorates a stage wherever it would cover something else. What comes first stays.
     *
     * @param marks what stands along the edges
     * @param names what stands around the model, which needs a tall stage
     */
    static void keepClear(FrameLayout stage, View[] controls, View[] marks, View... names) {
        View[] decoration = java.util.Arrays.copyOf(marks, marks.length + names.length);
        System.arraycopy(names, 0, decoration, marks.length, names.length);
        int gap = Math.round(2 * stage.getResources().getDisplayMetrics().density);
        stage.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            int width = right - left, height = bottom - top;
            int[][] taken = new int[controls.length + decoration.length][];
            int count = 0;
            for (View control : controls) if (control.getVisibility() == View.VISIBLE) taken[count++] = placeOf(control, control.getLayoutParams(), width, height);
            boolean tall = ScreenLayout.roomForNames(Math.round(height / stage.getResources().getDisplayMetrics().density));
            for (int index = 0; index < decoration.length; index++) {
                View each = decoration[index];
                int[] place = placeOf(each, each.getLayoutParams(), width, height);
                boolean clear = (index < marks.length || tall) && place[0] >= 0 && place[1] >= 0 && place[2] <= width && place[3] <= height;
                for (int other = 0; clear && other < count; other++) clear = !meet(place, taken[other], gap);
                if (clear) taken[count++] = place;
                // Hidden, not gone, so that it keeps its size and can come back.
                int next = clear ? View.VISIBLE : View.INVISIBLE;
                if (each.getVisibility() != next) each.setVisibility(next);
            }
        });
    }
}
