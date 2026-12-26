package android.content;
/** Desktop stand-in: has no services. */
public class Context {
    public static final String WIFI_SERVICE = "wifi";
    public Context getApplicationContext() { return this; }
    public Object getSystemService(String name) { return null; }
}
