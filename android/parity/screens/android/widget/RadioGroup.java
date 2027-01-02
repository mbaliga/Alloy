package android.widget;

/** Desktop stand-in. */
public class RadioGroup extends LinearLayout {
    private int checked = -1;
    private OnCheckedChangeListener listener;

    public RadioGroup(android.content.Context c) { super(c); setOrientation(VERTICAL); }

    public interface OnCheckedChangeListener { void onCheckedChanged(RadioGroup g, int i); }
    public static class LayoutParams extends LinearLayout.LayoutParams { public LayoutParams(int w, int h) { super(w, h); } }

    public void check(int id) {
        checked = id;
        for (int index = 0; index < getChildCount(); index++) if (getChildAt(index) instanceof RadioButton) ((RadioButton) getChildAt(index)).setChecked(getChildAt(index).getId() == id);
        if (listener != null) listener.onCheckedChanged(this, id);
    }
    public int getCheckedRadioButtonId() { return checked; }
    public void setOnCheckedChangeListener(OnCheckedChangeListener l) { listener = l; }
}
