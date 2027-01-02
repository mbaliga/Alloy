package android.widget;

import android.view.View;

/** Desktop stand-in. */
public class ScrollView extends FrameLayout {
    private boolean fill;

    public ScrollView(android.content.Context c) { super(c); }
    public void setFillViewport(boolean b) { fill = b; }
    public void setVerticalScrollBarEnabled(boolean b) { }
    public void setSmoothScrollingEnabled(boolean b) { }
    public void smoothScrollTo(int x, int y) { }
    public boolean fullScroll(int direction) { return true; }

    @Override protected void measureChild(View child, int w, int h, int across, int down, MarginLayoutParams p) {
        child.measure(childSpec(w, across, p.width), 0);
        int room = MeasureSpec.getSize(h) - down;
        if (fill && MeasureSpec.getMode(h) != MeasureSpec.UNSPECIFIED && child.getMeasuredHeight() < room)
            child.measure(childSpec(w, across, p.width), MeasureSpec.makeMeasureSpec(room, MeasureSpec.EXACTLY));
    }
}
