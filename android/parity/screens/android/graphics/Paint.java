package android.graphics;

/** Desktop stand-in. */
public class Paint {
    public static final int ANTI_ALIAS_FLAG = 1, FILTER_BITMAP_FLAG = 2, DITHER_FLAG = 4;
    public enum Style { FILL, STROKE, FILL_AND_STROKE }
    public enum Align { LEFT, CENTER, RIGHT }
    public enum Cap { ROUND, BUTT, SQUARE }
    public enum Join { ROUND, MITER, BEVEL }
    public static class FontMetrics { public float ascent, descent, top, bottom; }

    int color = 0xff000000;
    Style style = Style.FILL;
    float width, size = 12f;
    Align align = Align.LEFT;
    Typeface face = Typeface.DEFAULT;
    Cap cap = Cap.BUTT;
    Join join = Join.MITER;
    Shader shader;

    public Paint() { }
    public Paint(int f) { }
    public Paint(Paint p) { color = p.color; style = p.style; width = p.width; size = p.size; align = p.align; face = p.face; cap = p.cap; join = p.join; shader = p.shader; }
    public void setColor(int c) { color = c; }
    public int getColor() { return color; }
    public void setAlpha(int a) { color = color & 0xffffff | a << 24; }
    public void setStyle(Style s) { style = s; }
    public void setStrokeWidth(float f) { width = f; }
    public float getStrokeWidth() { return width; }
    public void setTextSize(float f) { size = f; }
    public float getTextSize() { return size; }
    public void setTextAlign(Align a) { align = a; }
    public Typeface setTypeface(Typeface t) { face = t == null ? Typeface.DEFAULT : t; return t; }
    public void setStrokeCap(Cap c) { cap = c; }
    public void setStrokeJoin(Join j) { join = j; }
    public Shader setShader(Shader s) { shader = s; return s; }
    public void setLetterSpacing(float f) { }
    public float measureText(String s) { return (float) face.font(size).getStringBounds(s, CONTEXT).getWidth(); }
    public FontMetrics getFontMetrics() { FontMetrics m = new FontMetrics(); m.ascent = m.top = ascent(); m.descent = m.bottom = descent(); return m; }
    public float ascent() { return -0.93f * size; }
    public float descent() { return 0.24f * size; }
    static final java.awt.font.FontRenderContext CONTEXT = new java.awt.font.FontRenderContext(null, true, true);

    public void setAntiAlias(boolean b) { }
    public ColorFilter setColorFilter(ColorFilter f) { return f; }
    public void setShadowLayer(float a, float b, float c, int d) { }
    public void clearShadowLayer() { }
    public PathEffect setPathEffect(PathEffect p) { return p; }
    public void setFilterBitmap(boolean b) { }
    public MaskFilter setMaskFilter(MaskFilter m) { return m; }
    public void getTextBounds(String s, int a, int b, Rect r) { }
    public void reset() { }
    public void setFontFeatureSettings(String s) { }

    java.awt.Stroke stroke() {
        return new java.awt.BasicStroke(Math.max(0.1f, width), cap == Cap.ROUND ? 1 : cap == Cap.SQUARE ? 2 : 0, join == Join.ROUND ? 1 : join == Join.BEVEL ? 2 : 0);
    }
}
