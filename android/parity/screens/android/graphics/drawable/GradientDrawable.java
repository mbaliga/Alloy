package android.graphics.drawable;

import android.content.res.ColorStateList;

/** Desktop stand-in. */
public class GradientDrawable extends Drawable {
    public enum Orientation { TOP_BOTTOM, LEFT_RIGHT, TL_BR, BL_TR, BR_TL, TR_BL }
    public static final int OVAL = 1, RECTANGLE = 0, RADIAL_GRADIENT = 1;
    private ColorStateList fill = ColorStateList.valueOf(0), line = ColorStateList.valueOf(0);
    private int width;
    private float corners;

    public GradientDrawable() { }
    public GradientDrawable(Orientation o, int[] c) { if (c.length > 0) setColor(c[0]); }
    public void setColor(int c) { fill = ColorStateList.valueOf(c); }
    public void setColor(ColorStateList c) { fill = c; }
    public void setColors(int[] c) { setColor(c[0]); }
    public void setCornerRadius(float f) { corners = f; }
    public float getCornerRadius() { return corners; }
    public void setCornerRadii(float[] f) { corners = f[0]; }
    public void setStroke(int w, int c) { setStroke(w, ColorStateList.valueOf(c)); }
    public void setStroke(int w, ColorStateList c) { width = w; line = c; }
    public void setShape(int s) { }
    public void setGradientType(int t) { }
    public void setGradientRadius(float f) { }
    @Override public int ground() { return fill.getColorForState(state, 0); }
    @Override public void draw(android.graphics.Canvas c) {
        android.graphics.Paint paint = new android.graphics.Paint();
        paint.setColor(ground());
        c.drawRoundRect(bounds.left, bounds.top, bounds.right, bounds.bottom, corners, corners, paint);
        if (width == 0 || line.getColorForState(state, 0) == 0) return;
        paint.setStyle(android.graphics.Paint.Style.STROKE);
        paint.setStrokeWidth(width);
        paint.setColor(line.getColorForState(state, 0));
        c.drawRoundRect(bounds.left + width / 2f, bounds.top + width / 2f, bounds.right - width / 2f, bounds.bottom - width / 2f, corners, corners, paint);
    }
}
