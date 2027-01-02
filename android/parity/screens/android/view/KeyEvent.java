package android.view;

/** Desktop stand-in. */
public class KeyEvent {
    public static final int KEYCODE_BACK = 4, ACTION_DOWN = 0, ACTION_UP = 1;
    private final int action, code;
    public KeyEvent(int action, int code) { this.action = action; this.code = code; }
    public int getAction() { return action; }
    public int getKeyCode() { return code; }
}
