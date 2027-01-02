package android.widget;

import android.view.View;

/** Desktop stand-in: its rows lie below each other, and the list scrolls. */
public class ListView extends AdapterView<ListAdapter> {
    public static final int CHOICE_MODE_SINGLE = 1, CHOICE_MODE_NONE = 0;
    private final java.util.ArrayList<View> headers = new java.util.ArrayList<>();

    public ListView(android.content.Context c) { super(c); }
    public void setAdapter(ListAdapter adapter) {
        removeAllViews();
        for (View header : headers) addView(header, new MarginLayoutParams(-1, -2));
        for (int index = 0; index < adapter.getCount(); index++) addView(adapter.getView(index, null, this), new MarginLayoutParams(-1, -2));
    }
    public void setChoiceMode(int m) { }
    public void setItemChecked(int i, boolean b) { }
    public void addHeaderView(View v) { headers.add(v); }
    public void addHeaderView(View v, Object o, boolean b) { headers.add(v); }
    public void setSelection(int i) { }
    public int getHeaderViewsCount() { return headers.size(); }
    public void setDivider(android.graphics.drawable.Drawable d) { }

    @Override protected void onMeasure(int w, int h) {
        int total = 0, width = MeasureSpec.getSize(w);
        for (int index = 0; index < getChildCount(); index++) {
            getChildAt(index).measure(MeasureSpec.makeMeasureSpec(width - getPaddingLeft() - getPaddingRight(), MeasureSpec.EXACTLY), 0);
            total += getChildAt(index).getMeasuredHeight();
        }
        setMeasuredDimension(width, resolveSize(total, h));
    }
    @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int at = 0;
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            child.layout(getPaddingLeft(), at, getPaddingLeft() + child.getMeasuredWidth(), at += child.getMeasuredHeight());
        }
    }
}
