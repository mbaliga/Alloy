package android.widget;

/** Desktop stand-in. */
public abstract class CompoundButton extends Button {
    private boolean checked, plain;
    /** Without a box of its own. */
    public void setButtonDrawable(android.graphics.drawable.Drawable d) { plain = d == null; }
    private OnCheckedChangeListener listener;

    public CompoundButton(android.content.Context c) {
        super(c);
        setMinWidth(0);
        setMinHeight(0);
        setPadding(0, 0, 0, 0);
        setAllCaps(false);
        setGravity(android.view.Gravity.CENTER_VERTICAL | android.view.Gravity.LEFT);
    }

    public interface OnCheckedChangeListener { void onCheckedChanged(CompoundButton b, boolean c); }

    public void setChecked(boolean b) { boolean changed = checked != b; checked = b; if (changed && listener != null) listener.onCheckedChanged(this, b); }
    public boolean isChecked() { return checked; }
    public void setOnCheckedChangeListener(OnCheckedChangeListener l) { listener = l; }
    private android.content.res.ColorStateList tint = android.content.res.ColorStateList.valueOf(0xff888888);
    public void setButtonTintList(android.content.res.ColorStateList c) { tint = c; }
    @Override protected void onDraw(android.graphics.Canvas c) {
        super.onDraw(c);
        if (!plain) mark(c);
    }
    /** The box, the dot or the switch. */
    protected void mark(android.graphics.Canvas c) {
        float dp = getResources().getDisplayMetrics().density, middle = getMeasuredHeight() / 2f, left = getPaddingLeft() + 6 * dp;
        android.graphics.Paint paint = new android.graphics.Paint();
        paint.setColor(tint.getColorForState(checked ? new int[]{android.R.attr.state_enabled, android.R.attr.state_checked} : getDrawableState(), 0xff888888));
        paint.setStyle(checked ? android.graphics.Paint.Style.FILL : android.graphics.Paint.Style.STROKE);
        paint.setStrokeWidth(2 * dp);
        float corners = this instanceof RadioButton ? 9 * dp : 2 * dp;
        c.drawRoundRect(left, middle - 9 * dp, left + 18 * dp, middle + 9 * dp, corners, corners, paint);
    }
    @Override protected int beside() { return plain ? 0 : Math.round(32 * getResources().getDisplayMetrics().density); }
}
