package android.graphics.drawable;

/** Desktop stand-in: nobody touches it. */
public class RippleDrawable extends Drawable {
    private final Drawable content;
    public RippleDrawable(android.content.res.ColorStateList wave, Drawable content, Drawable mask) { this.content = content; }
    @Override public boolean setState(int[] s) { content.setState(s); return super.setState(s); }
    @Override public void setBounds(int a, int b, int c, int d) { super.setBounds(a, b, c, d); content.setBounds(a, b, c, d); }
    @Override public void draw(android.graphics.Canvas c) { content.draw(c); }
    @Override public int ground() { return content.ground(); }
}
