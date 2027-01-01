package android.widget;

import android.view.Gravity;
import android.view.View;

/** Desktop stand-in. Room that is left over goes to the children with a weight, and room that is missing is taken from them alone. */
public class LinearLayout extends android.view.ViewGroup {
    public static final int VERTICAL = 1, HORIZONTAL = 0;
    private int orientation = HORIZONTAL, gravity;

    public LinearLayout(android.content.Context c) { super(c); }
    public void setOrientation(int o) { orientation = o; }
    public int getOrientation() { return orientation; }
    public void setGravity(int g) { gravity = g; }
    public void setWeightSum(float f) { }
    public void setBaselineAligned(boolean b) { }

    public static class LayoutParams extends MarginLayoutParams {
        public float weight;
        public int gravity;
        public LayoutParams(int w, int h) { super(w, h); }
        public LayoutParams(int w, int h, float f) { super(w, h); weight = f; }
    }

    @Override protected LayoutParams defaults() { return orientation == VERTICAL ? new LayoutParams(-1, -2) : new LayoutParams(-2, -2); }

    @Override protected void onMeasure(int w, int h) {
        boolean down = orientation == VERTICAL;
        int along = down ? h : w, over = down ? w : h, mode = MeasureSpec.getMode(along);
        int padAlong = down ? getPaddingTop() + getPaddingBottom() : getPaddingLeft() + getPaddingRight();
        int padOver = down ? getPaddingLeft() + getPaddingRight() : getPaddingTop() + getPaddingBottom();
        int total = 0, most = 0;
        float weights = 0;
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            if (child.getVisibility() == GONE) continue;
            MarginLayoutParams p = margins(child);
            int marginAlong = down ? p.topMargin + p.bottomMargin : p.leftMargin + p.rightMargin, marginOver = down ? p.leftMargin + p.rightMargin : p.topMargin + p.bottomMargin;
            float weight = p instanceof LayoutParams ? ((LayoutParams) p).weight : 0;
            int wanted = down ? p.height : p.width;
            weights += weight;
            if (weight > 0 && wanted == 0 && mode == MeasureSpec.EXACTLY) { total += marginAlong; continue; }
            int room = childSpec(along, padAlong + marginAlong + (weights == 0 ? total : 0), weight > 0 && wanted == 0 ? -2 : wanted);
            measure(child, down, room, childSpec(over, padOver + marginOver, down ? p.width : p.height));
            total += marginAlong + (down ? child.getMeasuredHeight() : child.getMeasuredWidth());
        }
        int size = resolveSize(Math.max(total + padAlong, down ? getSuggestedMinimumHeight() : getSuggestedMinimumWidth()), along);
        int left = size - padAlong - total;
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            if (child.getVisibility() == GONE) continue;
            MarginLayoutParams p = margins(child);
            float weight = p instanceof LayoutParams ? ((LayoutParams) p).weight : 0;
            int marginOver = down ? p.leftMargin + p.rightMargin : p.topMargin + p.bottomMargin, wanted = down ? p.height : p.width;
            if (weight > 0 && (left != 0 || wanted == 0) && mode != MeasureSpec.UNSPECIFIED) {
                int share = (int) (left * weight / weights);
                left -= share;
                weights -= weight;
                int now = wanted == 0 && mode == MeasureSpec.EXACTLY ? 0 : down ? child.getMeasuredHeight() : child.getMeasuredWidth();
                measure(child, down, MeasureSpec.makeMeasureSpec(now + share, MeasureSpec.EXACTLY), childSpec(over, padOver + marginOver, down ? p.width : p.height));
            }
            most = Math.max(most, marginOver + (down ? child.getMeasuredWidth() : child.getMeasuredHeight()));
        }
        int across = resolveSize(Math.max(most + padOver, down ? getSuggestedMinimumWidth() : getSuggestedMinimumHeight()), over);
        setMeasuredDimension(down ? across : size, down ? size : across);
        // Children that are as wide as their parent learn how wide that is.
        if (down && MeasureSpec.getMode(over) != MeasureSpec.EXACTLY) for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            MarginLayoutParams p = margins(child);
            if (child.getVisibility() != GONE && p.width == -1)
                child.measure(MeasureSpec.makeMeasureSpec(across - padOver - p.leftMargin - p.rightMargin, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(child.getMeasuredHeight(), MeasureSpec.EXACTLY));
        }
    }

    private static void measure(View child, boolean down, int along, int over) {
        if (down) child.measure(over, along); else child.measure(along, over);
    }

    @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
        boolean down = orientation == VERTICAL;
        int at = down ? getPaddingTop() : getPaddingLeft(), used = 0;
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            if (child.getVisibility() == GONE) continue;
            MarginLayoutParams p = margins(child);
            used += down ? child.getMeasuredHeight() + p.topMargin + p.bottomMargin : child.getMeasuredWidth() + p.leftMargin + p.rightMargin;
        }
        int spare = Math.max(0, down ? getMeasuredHeight() - getPaddingTop() - getPaddingBottom() - used : getMeasuredWidth() - getPaddingLeft() - getPaddingRight() - used);
        if (down ? (gravity & 0x70) == Gravity.CENTER_VERTICAL : (gravity & 7) == Gravity.CENTER_HORIZONTAL) at += spare / 2;
        else if (down ? (gravity & 0x70) == Gravity.BOTTOM : (gravity & 7) == Gravity.RIGHT) at += spare;
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            if (child.getVisibility() == GONE) continue;
            MarginLayoutParams p = margins(child);
            int x = getPaddingLeft() + p.leftMargin, y = getPaddingTop() + p.topMargin;
            if (down) y = at + p.topMargin; else x = at + p.leftMargin;
            if (down && (gravity & 7) == Gravity.CENTER_HORIZONTAL) x += Math.max(0, (getMeasuredWidth() - getPaddingLeft() - getPaddingRight() - child.getMeasuredWidth() - p.leftMargin - p.rightMargin) / 2);
            if (down && (gravity & 7) == Gravity.RIGHT) x = getMeasuredWidth() - getPaddingRight() - p.rightMargin - child.getMeasuredWidth();
            if (!down && (gravity & 0x70) == Gravity.CENTER_VERTICAL) y += Math.max(0, (getMeasuredHeight() - getPaddingTop() - getPaddingBottom() - child.getMeasuredHeight() - p.topMargin - p.bottomMargin) / 2);
            if (!down && (gravity & 0x70) == Gravity.BOTTOM) y = getMeasuredHeight() - getPaddingBottom() - p.bottomMargin - child.getMeasuredHeight();
            child.layout(x, y, x + child.getMeasuredWidth(), y + child.getMeasuredHeight());
            at += down ? child.getMeasuredHeight() + p.topMargin + p.bottomMargin : child.getMeasuredWidth() + p.leftMargin + p.rightMargin;
        }
    }
}
