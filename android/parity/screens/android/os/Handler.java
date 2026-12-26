package android.os;

import java.util.ArrayDeque;

/** Desktop stand-in: what is posted waits until the check lets it run, and what is put off waits longer than what is not. */
public class Handler {
    private static final ArrayDeque<Object[]> NOW = new ArrayDeque<>(), LATER = new ArrayDeque<>();

    public Handler(Looper looper) { }
    public boolean post(Runnable action) { return add(NOW, action); }
    public boolean postDelayed(Runnable action, long delay) { return delay > 5_000L || add(delay > 0 ? LATER : NOW, action); }
    public void removeCallbacks(Runnable action) { drop(action); }
    public void removeCallbacksAndMessages(Object token) { drop(null); }

    private boolean add(ArrayDeque<Object[]> waiting, Runnable action) { synchronized (NOW) { return waiting.add(new Object[]{this, action}); } }

    private void drop(Runnable action) {
        synchronized (NOW) {
            NOW.removeIf(each -> each[0] == this && (action == null || each[1] == action));
            LATER.removeIf(each -> each[0] == this && (action == null || each[1] == action));
        }
    }

    /** Runs the next of what waits, or returns false. */
    public static boolean next() {
        Object[] next;
        synchronized (NOW) { next = NOW.isEmpty() ? LATER.poll() : NOW.poll(); }
        if (next == null) return false;
        ((Runnable) next[1]).run();
        return true;
    }
}
