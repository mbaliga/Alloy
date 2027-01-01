package android.widget;

/** Desktop stand-in. What is typed scrolls inside it. */
public class EditText extends TextView {
    private final java.util.ArrayList<android.text.TextWatcher> watchers = new java.util.ArrayList<>();

    public EditText(android.content.Context c) {
        super(c);
        float dp = getResources().getDisplayMetrics().density;
        setTextSize(18);
        setGravity(android.view.Gravity.CENTER_VERTICAL);
        setMinHeight(Math.round(45 * dp));
        setPadding(Math.round(4 * dp), Math.round(10 * dp), Math.round(4 * dp), Math.round(11 * dp));
    }

    private final class Typed implements android.text.Editable {
        final CharSequence text = EditText.super.getText();
        @Override public int length() { return text.length(); }
        @Override public char charAt(int index) { return text.charAt(index); }
        @Override public CharSequence subSequence(int start, int end) { return text.subSequence(start, end); }
        @Override public String toString() { return text.toString(); }
    }

    @Override public android.text.Editable getText() { return new Typed(); }
    @Override public void setText(CharSequence s) {
        super.setText(s);
        if (watchers != null) for (android.text.TextWatcher watcher : watchers) {
            watcher.onTextChanged(getText(), 0, 0, 0);
            watcher.afterTextChanged(getText());
        }
    }
    /** What a person types at the end. In a field of one line Enter goes on to the next field instead of breaking the line. */
    public void type(String keys) { setText(getText().toString() + (isSingleLine() ? keys.replace("\n", "") : keys)); }
    @Override public void addTextChangedListener(android.text.TextWatcher w) { watchers.add(w); }
    @Override protected boolean scrollsItsText() { return true; }
    public void setSelection(int i) { }
    public void selectAll() { }
}
