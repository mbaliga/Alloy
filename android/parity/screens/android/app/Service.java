package android.app;

/** Desktop stand-in that keeps count of the commands it was given, as Android does, and of whether it was let go. */
public abstract class Service extends android.content.ContextWrapper {
    public static final int START_NOT_STICKY = 2;
    /** The number of the newest command, set by who starts the service. */
    public int newest;
    public boolean shown, stopped;
    public int type;

    public void onCreate() { }
    public int onStartCommand(android.content.Intent i, int f, int s) { return 0; }
    public void onDestroy() { }
    public void onTimeout(int startId, int foregroundServiceType) { }
    public abstract android.os.IBinder onBind(android.content.Intent i);
    public void startForeground(int i, Notification n) { shown = true; }
    public void startForeground(int i, Notification n, int t) { shown = true; type = t; }
    public void stopForeground(boolean b) { shown = false; }
    public void stopForeground(int b) { shown = false; }
    public void stopSelf() { stopped = true; }
    public boolean stopSelfResult(int i) {
        if (i != newest) return false;
        stopped = true;
        return true;
    }
}
