package android.graphics;

/** Desktop stand-in, from the first colour to the last. */
public class LinearGradient extends Shader {
    public LinearGradient(float a, float b, float c, float d, int e, int f, TileMode t) {
        if (a != c || b != d) paint = new java.awt.GradientPaint(a, b, new java.awt.Color(e, true), c, d, new java.awt.Color(f, true));
    }
    public LinearGradient(float a, float b, float c, float d, int[] e, float[] f, TileMode t) { this(a, b, c, d, e[0], e[e.length - 1], t); }
}
