package android.content.res;

/** Desktop stand-in: a screen of the size, density and letter size that a check asks for. */
public class Resources {
    public static float density = 2f, fontScale = 1f;
    /** Whether the phone is in its dark theme. */
    public static boolean night;
    /** The folder res/ of the app. */
    public static java.io.File res;
    public static int widthDp = 411, heightDp = 891;

    public android.util.DisplayMetrics getDisplayMetrics() {
        android.util.DisplayMetrics metrics = new android.util.DisplayMetrics();
        metrics.density = density;
        metrics.scaledDensity = density * fontScale;
        metrics.widthPixels = Math.round(widthDp * density);
        metrics.heightPixels = Math.round(heightDp * density);
        return metrics;
    }
    public Configuration getConfiguration() {
        Configuration now = new Configuration();
        now.screenWidthDp = widthDp;
        now.screenHeightDp = heightDp;
        now.fontScale = fontScale;
        now.uiMode = night ? Configuration.UI_MODE_NIGHT_YES : Configuration.UI_MODE_NIGHT_NO;
        now.orientation = widthDp > heightDp ? Configuration.ORIENTATION_LANDSCAPE : Configuration.ORIENTATION_PORTRAIT;
        return now;
    }
    private static int value(int id) {
        int[] both = Values.OF.get(id);
        if (both == null) throw new RuntimeException("no such value: " + Integer.toHexString(id));
        return both[night ? 1 : 0];
    }
    public int getColor(int id) { return value(id); }
    public boolean getBoolean(int id) { return value(id) != 0; }
    /** The file behind a drawable. */
    public java.io.File file(int id) {
        String name = Values.DRAWABLES.get(id);
        if (name == null) throw new RuntimeException("no such drawable: " + Integer.toHexString(id));
        return new java.io.File(res, name);
    }
    public android.graphics.drawable.Drawable getDrawable(int id) { return new android.graphics.drawable.VectorDrawable(file(id)); }
}
