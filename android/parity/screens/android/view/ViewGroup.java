package android.view;

import java.util.ArrayList;

/** Desktop stand-in. */
public abstract class ViewGroup extends View implements ViewParent {
    private final ArrayList<View> children = new ArrayList<>();

    public ViewGroup(android.content.Context c) { super(c); }

    public static class LayoutParams {
        public static final int MATCH_PARENT = -1, WRAP_CONTENT = -2;
        public int width, height;
        public LayoutParams(int w, int h) { width = w; height = h; }
    }

    public static class MarginLayoutParams extends LayoutParams {
        public int leftMargin, topMargin, rightMargin, bottomMargin;
        public MarginLayoutParams(int w, int h) { super(w, h); }
        public void setMargins(int a, int b, int c, int d) { leftMargin = a; topMargin = b; rightMargin = c; bottomMargin = d; }
        public void setMarginStart(int i) { leftMargin = i; }
        public void setMarginEnd(int i) { rightMargin = i; }
    }

    /** What a child gets that comes without a wish of its own. */
    protected LayoutParams defaults() { return new MarginLayoutParams(-2, -2); }

    public void addView(View v) { addView(v, children.size(), v.getLayoutParams() == null ? defaults() : v.getLayoutParams()); }
    public void addView(View v, int i) { addView(v, i, v.getLayoutParams() == null ? defaults() : v.getLayoutParams()); }
    public void addView(View v, LayoutParams p) { addView(v, children.size(), p); }
    public void addView(View v, int w, int h) { LayoutParams p = defaults(); p.width = w; p.height = h; addView(v, p); }
    public void addView(View v, int i, LayoutParams p) {
        if (v.parent != null) throw new IllegalStateException("The specified child already has a parent. You must call removeView() on the child's parent first.");
        v.parent = this;
        v.setLayoutParams(p);
        children.add(i < 0 ? children.size() : i, v);
    }
    public void removeView(View v) { if (children.remove(v)) v.parent = null; }
    public void removeAllViews() { for (View v : children) v.parent = null; children.clear(); }
    public int getChildCount() { return children.size(); }
    public View getChildAt(int i) { return i < 0 || i >= children.size() ? null : children.get(i); }
    public int indexOfChild(View v) { return children.indexOf(v); }

    protected static MarginLayoutParams margins(View v) {
        LayoutParams p = v.getLayoutParams();
        return p instanceof MarginLayoutParams ? (MarginLayoutParams) p : new MarginLayoutParams(p.width, p.height);
    }

    @Override protected void dispatchDraw(android.graphics.Canvas c) {
        c.save();
        c.clipRect(0, 0, getMeasuredWidth(), getMeasuredHeight());
        for (View child : children) { c.save(); c.translate(child.left - scrolledX(), child.top - scrolledY()); child.draw(c); c.restore(); }
        c.restore();
    }
    protected int scrolledX() { return 0; }
    protected int scrolledY() { return 0; }

    /** What a child may take of the room its parent has. */
    protected static int childSpec(int spec, int used, int wanted) {
        int mode = MeasureSpec.getMode(spec), room = Math.max(0, MeasureSpec.getSize(spec) - used);
        if (wanted >= 0) return MeasureSpec.makeMeasureSpec(wanted, MeasureSpec.EXACTLY);
        if (mode == MeasureSpec.UNSPECIFIED) return 0;
        return MeasureSpec.makeMeasureSpec(room, wanted == LayoutParams.MATCH_PARENT ? mode : MeasureSpec.AT_MOST);
    }

    @Override public void requestDisallowInterceptTouchEvent(boolean b) { }
    public void setClipChildren(boolean b) { }
    public void setClipToPadding(boolean b) { }
    public void setDescendantFocusability(int i) { }
}
