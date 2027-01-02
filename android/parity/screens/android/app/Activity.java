package android.app;

/** Desktop stand-in. */
public class Activity extends android.view.ContextThemeWrapper {
    public static final int RESULT_OK = -1, RESULT_CANCELED = 0;
    private final android.view.Window window = new android.view.Window((android.content.Context) this);
    private android.content.Intent intent = new android.content.Intent();
    /** What the activity shows. */
    public android.view.View content;

    protected void onCreate(android.os.Bundle b) { }
    protected void onSaveInstanceState(android.os.Bundle b) { }
    protected void onNewIntent(android.content.Intent i) { }
    protected void onActivityResult(int a, int b, android.content.Intent i) { }
    protected void onPause() { }
    protected void onResume() { }
    protected void onDestroy() { }
    public void onBackPressed() { left = true; }
    /** Whether Back closed it, how often it stepped aside instead, and whether it asked to start anew. */
    public boolean left, recreated;
    public int aside;
    public boolean moveTaskToBack(boolean always) { aside++; return true; }
    public void recreate() { recreated = true; }
    /** What an activity that starts anew hands to the next one. */
    public static Object retained;
    public Object onRetainNonConfigurationInstance() { return null; }
    public Object getLastNonConfigurationInstance() { Object last = retained; retained = null; return last; }
    protected void attachBaseContext(android.content.Context base) { }
    public void onRequestPermissionsResult(int r, String[] p, int[] g) { }
    public void onConfigurationChanged(android.content.res.Configuration c) { }
    public android.view.Window getWindow() { return window; }
    public android.content.SharedPreferences getPreferences(int m) { return getSharedPreferences("activity", m); }
    public android.content.Intent getIntent() { return intent; }
    public void setIntent(android.content.Intent i) { intent = i; }
    public boolean isFinishing() { return false; }
    public boolean isDestroyed() { return false; }
    public void requestPermissions(String[] p, int c) { }
    public void setContentView(android.view.View v) { content = v; }
    public void startActivityForResult(android.content.Intent i, int r) { }
    public void runOnUiThread(Runnable r) { new android.os.Handler(null).post(r); }
    public android.view.View getCurrentFocus() { return null; }
    public void finish() { }
    public <T extends android.view.View> T findViewById(int i) { return null; }
}
