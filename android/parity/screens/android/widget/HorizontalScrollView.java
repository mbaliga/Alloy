package android.widget;

import android.view.View;

/** Desktop stand-in. */
public class HorizontalScrollView extends FrameLayout {
    private boolean fill;

    public HorizontalScrollView(android.content.Context c) { super(c); }
    public void setFillViewport(boolean b) { fill = b; }
    public void setHorizontalScrollBarEnabled(boolean b) { }
    public void smoothScrollTo(int x, int y) { }

    @Override protected void measureChild(View child, int w, int h, int across, int down, MarginLayoutParams p) {
        child.measure(0, childSpec(h, down, p.height));
        int room = MeasureSpec.getSize(w) - across;
        if (fill && MeasureSpec.getMode(w) != MeasureSpec.UNSPECIFIED && child.getMeasuredWidth() < room)
            child.measure(MeasureSpec.makeMeasureSpec(room, MeasureSpec.EXACTLY), childSpec(h, down, p.height));
    }
}
