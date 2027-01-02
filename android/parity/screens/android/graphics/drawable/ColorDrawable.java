package android.graphics.drawable;

/** Desktop stand-in. */
public class ColorDrawable extends Drawable {
    private final int color;
    public ColorDrawable(int c) { color = c; }
    public ColorDrawable() { color = 0; }
    @Override public int ground() { return color; }
    @Override public void draw(android.graphics.Canvas c) {
        android.graphics.Paint paint = new android.graphics.Paint();
        paint.setColor(color);
        c.drawRect(bounds.left, bounds.top, bounds.right, bounds.bottom, paint);
    }
}
