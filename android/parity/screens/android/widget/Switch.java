package android.widget;

/** Desktop stand-in: a switch at the end of its line. */
public class Switch extends CompoundButton {
    private android.content.res.ColorStateList thumb = android.content.res.ColorStateList.valueOf(0xff888888), track = thumb;
    public Switch(android.content.Context c) { super(c); }
    public void setThumbTintList(android.content.res.ColorStateList c) { thumb = c; }
    public void setTrackTintList(android.content.res.ColorStateList c) { track = c; }
    public void setSwitchPadding(int p) { }
    @Override protected int beside() { return 0; }
    @Override protected int after() { return Math.round(64 * getResources().getDisplayMetrics().density); }
    @Override protected void mark(android.graphics.Canvas c) {
        float dp = getResources().getDisplayMetrics().density, middle = getMeasuredHeight() / 2f, right = getMeasuredWidth() - getPaddingRight() - 2 * dp;
        int[] state = isChecked() ? new int[]{android.R.attr.state_enabled, android.R.attr.state_checked} : getDrawableState();
        android.graphics.Paint paint = new android.graphics.Paint();
        paint.setColor(track.getColorForState(state, 0));
        c.drawRoundRect(right - 40 * dp, middle - 7 * dp, right, middle + 7 * dp, 7 * dp, 7 * dp, paint);
        paint.setColor(thumb.getColorForState(state, 0));
        c.drawCircle(isChecked() ? right - 10 * dp : right - 30 * dp, middle, 10 * dp, paint);
    }
}
