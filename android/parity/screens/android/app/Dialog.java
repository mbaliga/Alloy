package android.app;

import android.view.View;

/** Desktop stand-in: remembers what is open. */
public class Dialog implements android.content.DialogInterface {
    /** Everything that was opened, the newest last. */
    public static final java.util.ArrayList<Dialog> OPENED = new java.util.ArrayList<>();

    private final android.content.Context context;
    private final android.view.Window window = new android.view.Window(this);
    private OnDismissListener dismissed;
    private OnCancelListener cancelled;
    private OnShowListener shown;
    protected View content;
    private boolean showing;

    public Dialog(android.content.Context c) { context = c; }
    public Dialog(android.content.Context c, int t) { context = c; }
    public boolean requestWindowFeature(int f) { return true; }
    private boolean cancelable = true;
    public void setCancelable(boolean b) { cancelable = b; }
    public void setCanceledOnTouchOutside(boolean b) { }
    public void setContentView(View v) { content = v; }
    public View content() { return content; }
    public android.view.Window getWindow() { return window; }
    public void create() { }
    public void show() { showing = true; OPENED.add(this); if (shown != null) shown.onShow(this); }
    public void dismiss() { if (!showing) return; showing = false; if (dismissed != null) dismissed.onDismiss(this); }
    /** The window is gone before anybody hears of it, so that a listener can open it again. */
    public void cancel() {
        if (!showing) return;
        showing = false;
        if (cancelled != null) cancelled.onCancel(this);
        if (dismissed != null) dismissed.onDismiss(this);
    }
    public boolean isShowing() { return showing; }
    public void setOnDismissListener(OnDismissListener l) { dismissed = l; }
    public void setOnShowListener(OnShowListener l) { shown = l; }
    public void setOnCancelListener(OnCancelListener l) { cancelled = l; }
    public void setTitle(CharSequence s) { }
    private OnKeyListener keys;
    public void setOnKeyListener(OnKeyListener l) { keys = l; }
    /** A press of Back. */
    public void back() {
        for (int action : new int[]{android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.ACTION_UP})
            if (keys != null && keys.onKey(this, android.view.KeyEvent.KEYCODE_BACK, new android.view.KeyEvent(action, android.view.KeyEvent.KEYCODE_BACK))) return;
        if (cancelable) cancel();
    }
    public android.content.Context getContext() { return context; }
    public <T extends View> T findViewById(int i) { return null; }
}
