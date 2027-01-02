package android.content.res;

/** Desktop stand-in. */
public class Configuration {
    public static final int ORIENTATION_LANDSCAPE = 2, ORIENTATION_PORTRAIT = 1, UI_MODE_NIGHT_MASK = 0x30, UI_MODE_NIGHT_YES = 0x20, UI_MODE_NIGHT_NO = 0x10;
    public int orientation, screenWidthDp, screenHeightDp, uiMode;
    public float fontScale;
    public Configuration() { }
    public Configuration(Configuration c) { orientation = c.orientation; screenWidthDp = c.screenWidthDp; screenHeightDp = c.screenHeightDp; uiMode = c.uiMode; fontScale = c.fontScale; }
}
