package android.view;

/** Desktop stand-in. */
public class Window {
    public static final int FEATURE_NO_TITLE = 1;
    private final View decor;
    private android.app.Dialog dialog;
    /** Whether the content was asked to fill the whole screen. */
    public boolean full;

    public Window(android.app.Dialog of) { decor = new View(of.getContext()); dialog = of; }
    public Window(android.content.Context of) { decor = new View(of); }
    /** What is in the window, for whoever looks through it. */
    public View getDecorView() { return dialog == null || dialog.content() == null ? decor : dialog.content(); }
    public void setLayout(int a, int b) { full = a == -1 && b == -1; }
    public WindowInsetsController getInsetsController() { return null; }
    public WindowManager.LayoutParams getAttributes() { return new WindowManager.LayoutParams(); }
    public void setAttributes(WindowManager.LayoutParams p) { }
    public void setStatusBarColor(int c) { }
    public void setNavigationBarColor(int c) { }
    public void setBackgroundDrawable(android.graphics.drawable.Drawable d) { }
    public void setBackgroundDrawableResource(int d) { }
    public void setDimAmount(float f) { }
    public void addFlags(int f) { }
    public void clearFlags(int f) { }
    public void setGravity(int g) { }
    public void setDecorFitsSystemWindows(boolean b) { }
    public void setSoftInputMode(int m) { }
    public void setWindowAnimations(int i) { }
}
