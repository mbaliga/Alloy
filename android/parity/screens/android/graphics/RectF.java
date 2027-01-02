package android.graphics;

/** Desktop stand-in. */
public class RectF {
    public float left, top, right, bottom;
    public RectF() { }
    public RectF(RectF r) { set(r.left, r.top, r.right, r.bottom); }
    public RectF(float a, float b, float c, float d) { set(a, b, c, d); }
    public void set(float a, float b, float c, float d) { left = a; top = b; right = c; bottom = d; }
    public float width() { return right - left; }
    public float height() { return bottom - top; }
    public float centerX() { return (left + right) / 2; }
    public float centerY() { return (top + bottom) / 2; }
    public boolean contains(float x, float y) { return x >= left && x < right && y >= top && y < bottom; }
    public void inset(float a, float b) { left += a; right -= a; top += b; bottom -= b; }
    public void offset(float a, float b) { left += a; right += a; top += b; bottom += b; }
}
