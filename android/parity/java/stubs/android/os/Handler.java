package android.os;
/** Desktop stand-in, for compiling only: nothing is ever run later. */
public class Handler {
    public Handler(Looper looper) { }
    public boolean post(Runnable action) { return false; }
    public void removeCallbacksAndMessages(Object token) { }
}
