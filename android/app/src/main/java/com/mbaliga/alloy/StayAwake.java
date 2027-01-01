package com.mbaliga.alloy;

import android.content.Context;
import android.os.PowerManager;

/**
 * Keeps the processor going while something is sliced with the screen off. A foreground service keeps the app alive, but the phone still
 * falls asleep under it, and then a slice of minutes takes hours. Whoever holds it lets go when the job ends, however it ends; the time
 * limit is for the case that nobody does.
 */
final class StayAwake {
    /** As long as Android lets such a service run in a day. */
    static final long LONGEST_MS = 6L * 60 * 60 * 1_000;
    private final PowerManager.WakeLock lock;

    StayAwake(Context context, String name) {
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        lock = power == null ? null : power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "alloy:" + name);
        if (lock != null) lock.setReferenceCounted(false);
    }

    synchronized void hold() { if (lock != null) lock.acquire(LONGEST_MS); }

    synchronized void letGo() { if (lock != null && lock.isHeld()) lock.release(); }
}
