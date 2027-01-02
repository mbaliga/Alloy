package android.text.method;

/** Desktop stand-in: which letters a field takes, typed or pasted. The others are dropped without a word. */
public class DigitsKeyListener implements KeyListener {
    public final String accepted;
    private DigitsKeyListener(String accepted) { this.accepted = accepted; }
    public static DigitsKeyListener getInstance(String accepted) { return new DigitsKeyListener(accepted); }
}
