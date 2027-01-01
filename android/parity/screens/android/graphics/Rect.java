package android.graphics;

/** Desktop stand-in. */
public class Rect {
    public int left, top, right, bottom;
    public Rect() { }
    public Rect(int a, int b, int c, int d) { set(a, b, c, d); }
    public int width() { return right - left; }
    public int height() { return bottom - top; }
    public void set(int a, int b, int c, int d) { left = a; top = b; right = c; bottom = d; }
}
