package android.os;

/** Desktop stand-in. */
public class SystemClock {
    /** Added to the clock by a check that does not want to wait. */
    public static volatile long ahead;
    private static final long START = System.nanoTime();

    public static long uptimeMillis() { return 1_000L + (System.nanoTime() - START) / 1_000_000L + ahead; }
    public static long elapsedRealtime() { return uptimeMillis(); }
}
