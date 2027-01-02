package android.widget;

import android.view.Gravity;
import android.view.View;

/** Desktop stand-in. */
public class FrameLayout extends android.view.ViewGroup {
    public FrameLayout(android.content.Context c) { super(c); }
    public FrameLayout(android.content.Context c, android.util.AttributeSet a) { super(c); }

    public static class LayoutParams extends MarginLayoutParams {
        public int gravity;
        public LayoutParams(int w, int h) { super(w, h); }
        public LayoutParams(int w, int h, int g) { super(w, h); gravity = g; }
    }

    @Override protected LayoutParams defaults() { return new LayoutParams(-1, -1); }

    @Override protected void onMeasure(int w, int h) {
        int wide = 0, high = 0, across = getPaddingLeft() + getPaddingRight(), down = getPaddingTop() + getPaddingBottom();
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            if (child.getVisibility() == GONE) continue;
            MarginLayoutParams p = margins(child);
            measureChild(child, w, h, across + p.leftMargin + p.rightMargin, down + p.topMargin + p.bottomMargin, p);
            wide = Math.max(wide, child.getMeasuredWidth() + p.leftMargin + p.rightMargin);
            high = Math.max(high, child.getMeasuredHeight() + p.topMargin + p.bottomMargin);
        }
        setMeasuredDimension(resolveSize(Math.max(wide + across, getSuggestedMinimumWidth()), w), resolveSize(Math.max(high + down, getSuggestedMinimumHeight()), h));
    }

    protected void measureChild(View child, int w, int h, int across, int down, MarginLayoutParams p) {
        child.measure(childSpec(w, across, p.width), childSpec(h, down, p.height));
    }

    @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            if (child.getVisibility() == GONE) continue;
            MarginLayoutParams p = margins(child);
            int gravity = p instanceof LayoutParams ? ((LayoutParams) p).gravity : 0, x = getPaddingLeft() + p.leftMargin, y = getPaddingTop() + p.topMargin;
            int endX = getMeasuredWidth() - getPaddingRight() - p.rightMargin - child.getMeasuredWidth(), endY = getMeasuredHeight() - getPaddingBottom() - p.bottomMargin - child.getMeasuredHeight();
            if ((gravity & Gravity.RIGHT) == Gravity.RIGHT) x = endX;
            else if ((gravity & 7) == Gravity.CENTER_HORIZONTAL) x = (getPaddingLeft() + getMeasuredWidth() - getPaddingRight() - child.getMeasuredWidth()) / 2 + p.leftMargin - p.rightMargin;
            if ((gravity & 0x70) == Gravity.BOTTOM) y = endY;
            else if ((gravity & 0x70) == Gravity.CENTER_VERTICAL) y = (getPaddingTop() + getMeasuredHeight() - getPaddingBottom() - child.getMeasuredHeight()) / 2 + p.topMargin - p.bottomMargin;
            child.layout(x, y, x + child.getMeasuredWidth(), y + child.getMeasuredHeight());
        }
    }
}
