package android.graphics;

/** Desktop stand-in. */
public class Typeface {
    public static final int BOLD = 1, NORMAL = 0, ITALIC = 2;
    public static final Typeface DEFAULT = new Typeface(false, false), DEFAULT_BOLD = new Typeface(false, true), MONOSPACE = new Typeface(true, false), SERIF = DEFAULT, SANS_SERIF = DEFAULT;
    public final boolean even, bold;

    private Typeface(boolean even, boolean bold) { this.even = even; this.bold = bold; }
    public static Typeface create(String name, int style) { return new Typeface(name != null && name.contains("mono"), style == BOLD); }
    public static Typeface create(Typeface from, int style) { return new Typeface(from != null && from.even, style == BOLD); }

    public java.awt.Font font(float size) { return new java.awt.Font(even ? "DejaVu Sans Mono" : "Inter", bold ? java.awt.Font.BOLD : java.awt.Font.PLAIN, 10).deriveFont(size); }
}
