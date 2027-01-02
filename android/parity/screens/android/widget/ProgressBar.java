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
    private android.content.res.ColorStateList done = android.content.res.ColorStateList.valueOf(0xff888888), rest = android.content.res.ColorStateList.valueOf(0xffcccccc);
    public void setProgressTintList(android.content.res.ColorStateList c) { done = c; }
    public void setProgressBackgroundTintList(android.content.res.ColorStateList c) { rest = c; }
    @Override protected void onDraw(android.graphics.Canvas c) {
        float dp = getResources().getDisplayMetrics().density, middle = getMeasuredHeight() / 2f, left = getPaddingLeft(), right = getMeasuredWidth() - getPaddingRight();
        android.graphics.Paint paint = new android.graphics.Paint();
        float at = left + (right - left) * progress / Math.max(1, most);
        paint.setColor(rest.getDefaultColor());
        c.drawRect(left, middle - dp, right, middle + dp, paint);
        paint.setColor(done.getDefaultColor());
        c.drawRect(left, middle - dp, at, middle + dp, paint);
        if (this instanceof SeekBar) c.drawCircle(at, middle, 7 * dp, paint);
    }
    public void setIndeterminateTintList(android.content.res.ColorStateList c) { }
    protected int thick() { return 16; }
    @Override protected void onMeasure(int w, int h) {
        float dp = getResources().getDisplayMetrics().density;
        setMeasuredDimension(resolveSize(Math.round(48 * dp), w), resolveSize(Math.round(thick() * dp) + getPaddingTop() + getPaddingBottom(), h));
    }
}
