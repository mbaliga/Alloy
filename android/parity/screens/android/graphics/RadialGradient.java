package android.graphics;

/** Desktop stand-in. */
public class RadialGradient extends Shader {
    public RadialGradient(float x, float y, float r, int from, int to, TileMode t) { this(x, y, r, new int[]{from, to}, new float[]{0, 1}, t); }
    public RadialGradient(float x, float y, float r, int[] colors, float[] stops, TileMode t) {
        java.awt.Color[] each = new java.awt.Color[colors.length];
        for (int index = 0; index < each.length; index++) each[index] = new java.awt.Color(colors[index], true);
        if (r > 0) paint = new java.awt.RadialGradientPaint(x, y, r, stops, each);
    }
}
