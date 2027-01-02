package android.graphics;

/** Desktop stand-in. */
public class Color {
    public static final int WHITE = -1, BLACK = 0xff000000, TRANSPARENT = 0;
    public static int rgb(int r, int g, int b) { return 0xff000000 | r << 16 | g << 8 | b; }
    public static int argb(int a, int r, int g, int b) { return a << 24 | r << 16 | g << 8 | b; }
    public static int alpha(int c) { return c >>> 24; }
    public static int red(int c) { return c >> 16 & 255; }
    public static int green(int c) { return c >> 8 & 255; }
    public static int blue(int c) { return c & 255; }
    public static int parseColor(String s) { return (int) Long.parseLong(s.substring(1), 16) | (s.length() == 7 ? 0xff000000 : 0); }

    /** What is seen of a colour on a solid one. */
    public static int over(int top, int ground) {
        int a = alpha(top);
        return rgb((red(top) * a + red(ground) * (255 - a)) / 255, (green(top) * a + green(ground) * (255 - a)) / 255, (blue(top) * a + blue(ground) * (255 - a)) / 255);
    }
}
