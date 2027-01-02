package android.widget;

/** Desktop stand-in. */
public abstract class AdapterView<T> extends android.view.ViewGroup {
    public AdapterView(android.content.Context c) { super(c); }
    public interface OnItemClickListener { void onItemClick(AdapterView<?> p, android.view.View v, int i, long l); }
    public int getSelectedItemPosition() { return -1; }
    public void setOnItemClickListener(OnItemClickListener l) { }
}
