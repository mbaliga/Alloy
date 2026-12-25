package android.widget;

/** Desktop stand-in. */
public class SeekBar extends ProgressBar {
    public SeekBar(android.content.Context c) { super(c); }
    public interface OnSeekBarChangeListener { void onProgressChanged(SeekBar s, int p, boolean f); void onStartTrackingTouch(SeekBar s); void onStopTrackingTouch(SeekBar s); }
    public void setOnSeekBarChangeListener(OnSeekBarChangeListener l) { }
    public void setThumbTintList(android.content.res.ColorStateList c) { }
    @Override protected int thick() { return 18; }
}
