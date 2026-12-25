package android.widget;

/** Desktop stand-in. */
public abstract class CompoundButton extends Button {
    private boolean checked;
    private OnCheckedChangeListener listener;

    public CompoundButton(android.content.Context c) {
        super(c);
        setMinWidth(0);
        setMinHeight(0);
        setPadding(0, 0, 0, 0);
        setAllCaps(false);
    }

    public interface OnCheckedChangeListener { void onCheckedChanged(CompoundButton b, boolean c); }

    public void setChecked(boolean b) { boolean changed = checked != b; checked = b; if (changed && listener != null) listener.onCheckedChanged(this, b); }
    public boolean isChecked() { return checked; }
    public void setOnCheckedChangeListener(OnCheckedChangeListener l) { listener = l; }
    public void setButtonTintList(android.content.res.ColorStateList c) { }
    @Override protected int beside() { return Math.round(32 * getResources().getDisplayMetrics().density); }
}
