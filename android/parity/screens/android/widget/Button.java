package android.widget;

/** Desktop stand-in, with the smallest size that the platform gives a button. */
public class Button extends TextView {
    public Button(android.content.Context c) {
        super(c);
        float dp = getResources().getDisplayMetrics().density;
        setMinWidth(Math.round(88 * dp));
        setMinHeight(Math.round(48 * dp));
        setPadding(Math.round(12 * dp), Math.round(10 * dp), Math.round(12 * dp), Math.round(10 * dp));
        setAllCaps(true);
        setGravity(android.view.Gravity.CENTER);
    }
}
