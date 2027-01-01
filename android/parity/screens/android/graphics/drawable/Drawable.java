package android.graphics.drawable;

import android.content.res.ColorStateList;
import android.graphics.Rect;

/** Desktop stand-in. */
public abstract class Drawable {
    protected final Rect bounds = new Rect();
    protected int[] state = {android.R.attr.state_enabled};
    protected ColorStateList tint;

    public void setBounds(int a, int b, int c, int d) { bounds.set(a, b, c, d); }
    public Rect getBounds() { return bounds; }
    public void draw(android.graphics.Canvas c) { }
    public void setAlpha(int a) { }
    public boolean setState(int[] s) { state = s; return true; }
    public Drawable mutate() { return this; }
    public void setTint(int c) { tint = ColorStateList.valueOf(c); }
    public void setTintList(ColorStateList c) { tint = c; }
    /** What it paints its ground with in its present state; 0 for nothing. */
    public int ground() { return 0; }
}
