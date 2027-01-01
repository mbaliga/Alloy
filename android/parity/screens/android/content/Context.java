package android.content;

import java.io.File;

/** Desktop stand-in: files in a folder of the check, assets from the source, settings in memory. */
public class Context {
    public static final int MODE_PRIVATE = 0, RECEIVER_NOT_EXPORTED = 4;
    public static final String NOTIFICATION_SERVICE = "notification", WIFI_SERVICE = "wifi", CLIPBOARD_SERVICE = "clipboard", ACTIVITY_SERVICE = "activity", CONNECTIVITY_SERVICE = "connectivity", POWER_SERVICE = "power";
    /** The folder of the check, the assets of the app, and what makes its settings. */
    public static File folder, assets;
    public static java.util.function.Function<String, SharedPreferences> settings;

    private File made(String name) { File made = new File(folder, name); made.mkdirs(); return made; }
    public File getFilesDir() { return made("files"); }
    public File getCacheDir() { return made("cache"); }
    public File getExternalFilesDir(String s) { return made("external"); }
    public String getPackageName() { return "com.mbaliga.alloy"; }
    public Object getSystemService(String name) { return POWER_SERVICE.equals(name) ? new android.os.PowerManager() : null; }
    public SharedPreferences getSharedPreferences(String name, int mode) { return settings.apply(name); }
    public ContentResolver getContentResolver() { return new ContentResolver(); }
    public android.content.res.AssetManager getAssets() {
        return new android.content.res.AssetManager() {
            @Override public java.io.InputStream open(String path) throws java.io.IOException { return new java.io.FileInputStream(new File(assets, path)); }
        };
    }
    public Context createConfigurationContext(android.content.res.Configuration c) { return this; }
    public android.content.res.Resources getResources() { return new android.content.res.Resources(); }
    public int getColor(int c) { return getResources().getColor(c); }
    public android.graphics.drawable.Drawable getDrawable(int id) { return getResources().getDrawable(id); }
    public Context getApplicationContext() { return this; }
    public void startActivity(Intent i) { }
    public void sendBroadcast(Intent i) { }
    public Intent registerReceiver(BroadcastReceiver r, IntentFilter f) { return null; }
    public Intent registerReceiver(BroadcastReceiver r, IntentFilter f, int x) { return null; }
    public void unregisterReceiver(BroadcastReceiver r) { }
    public ComponentName startService(Intent i) { return null; }
    public ComponentName startForegroundService(Intent i) { return null; }
    public int checkSelfPermission(String p) { return 0; }
    public android.content.pm.PackageManager getPackageManager() { return new android.content.pm.PackageManager(); }
    public void grantUriPermission(String p, android.net.Uri u, int f) { }
}
