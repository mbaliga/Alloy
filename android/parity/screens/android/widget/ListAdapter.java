package android.widget;

/** Desktop stand-in. */
public interface ListAdapter {
    int getCount();
    android.view.View getView(int position, android.view.View old, android.view.ViewGroup parent);
}
