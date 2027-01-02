package android.widget;

/** Desktop stand-in. */
public class Toast {
    public static final int LENGTH_LONG = 1, LENGTH_SHORT = 0;
    /** The last one, for a check to say why nothing opened. */
    public static String last;
    public static Toast makeText(android.content.Context c, CharSequence t, int d) { last = String.valueOf(t); return new Toast(); }
    public void show() { }
}
