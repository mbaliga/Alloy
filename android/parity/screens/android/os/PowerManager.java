package android.os;

/** Desktop stand-in that knows what keeps the phone awake. */
public class PowerManager {
    public static final int PARTIAL_WAKE_LOCK = 1;
    public static volatile int held;

    public WakeLock newWakeLock(int kind, String tag) { return new WakeLock(); }

    public static class WakeLock {
        private boolean on;
        public void setReferenceCounted(boolean b) { }
        public void acquire(long most) { if (most <= 0) throw new IllegalArgumentException("without an end"); if (!on) held++; on = true; }
        public void release() { if (!on) throw new RuntimeException("WakeLock under-locked"); on = false; held--; }
        public boolean isHeld() { return on; }
    }
}
