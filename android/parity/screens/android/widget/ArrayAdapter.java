package android.widget;

/** Desktop stand-in: a line of text for each item. */
public class ArrayAdapter<T> implements ListAdapter {
    private final android.content.Context context;
    private final T[] items;

    public ArrayAdapter(android.content.Context c, int r, T[] i) { context = c; items = i; }
    public ArrayAdapter(android.content.Context c, int r, int t, T[] i) { context = c; items = i; }
    public int getCount() { return items.length; }
    @Override public android.view.View getView(int position, android.view.View old, android.view.ViewGroup parent) {
        TextView line = new TextView(context);
        line.setText(String.valueOf(items[position]));
        line.setTextSize(16);
        line.setGravity(android.view.Gravity.CENTER_VERTICAL);
        line.setTextColor(android.content.res.Resources.night ? 0xffffffff : 0xff202124);
        float dp = context.getResources().getDisplayMetrics().density;
        line.setPadding(Math.round(16 * dp), 0, Math.round(16 * dp), 0);
        line.setMinHeight(Math.round(48 * dp));
        return line;
    }
}
