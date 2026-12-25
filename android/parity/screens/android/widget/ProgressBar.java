package android.widget;

/** Desktop stand-in. */
public class ProgressBar extends android.view.View {
    private int most = 100, progress;

    public ProgressBar(android.content.Context c) { super(c); }
    public ProgressBar(android.content.Context c, android.util.AttributeSet a, int s) { super(c); }
    public void setMax(int m) { most = m; }
    public int getMax() { return most; }
    public void setProgress(int p) { progress = p; }
    public int getProgress() { return progress; }
    public void setIndeterminate(boolean b) { }
    public void setProgressTintList(android.content.res.ColorStateList c) { }
    public void setProgressBackgroundTintList(android.content.res.ColorStateList c) { }
    public void setIndeterminateTintList(android.content.res.ColorStateList c) { }
    protected int thick() { return 16; }
    @Override protected void onMeasure(int w, int h) {
        float dp = getResources().getDisplayMetrics().density;
        setMeasuredDimension(resolveSize(Math.round(48 * dp), w), resolveSize(Math.round(thick() * dp) + getPaddingTop() + getPaddingBottom(), h));
    }
}
