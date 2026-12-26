package android.content.res;

/** Desktop stand-in: a screen of the size, density and letter size that a check asks for. */
public class Resources {
    public static float density = 2f, fontScale = 1f;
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
        now.orientation = widthDp > heightDp ? Configuration.ORIENTATION_LANDSCAPE : Configuration.ORIENTATION_PORTRAIT;
        return now;
    }
    public int getColor(int i) { return 0; }
    public android.graphics.drawable.Drawable getDrawable(int i) { return null; }
}
