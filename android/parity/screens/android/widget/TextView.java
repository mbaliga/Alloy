package android.widget;

/** Desktop stand-in. Letters are as wide as those of the usual Android font, to within a few percent. */
public class TextView extends android.view.View {
    private CharSequence text = "", hint = "";
    private float size = 14f, spacing, lineExtra, lineTimes = 1f;
    private boolean single, ends, bold, capitals;
    private int inputType, maxWidth = Integer.MAX_VALUE, maxLines = Integer.MAX_VALUE, minLines = 1, minWidth, minHeight;
    /** After measuring: a word that did not fit in its line, text that is cut off, or null. */
    public String fault;

    public TextView(android.content.Context c) { super(c); }

    public void setText(CharSequence s) { text = s == null ? "" : s; }
    public CharSequence getText() { return text; }
    public void setHint(CharSequence s) { hint = s == null ? "" : s; }
    public CharSequence getHint() { return hint; }
    public void setTextSize(float f) { size = f; }
    public void setTextSize(int unit, float f) { size = f; }
    public void setLetterSpacing(float f) { spacing = f; }
    public void setLineSpacing(float extra, float times) { lineExtra = extra; lineTimes = times; }
    public void setMaxWidth(int w) { maxWidth = w; }
    public void setMinWidth(int w) { minWidth = w; }
    public void setMinHeight(int h) { minHeight = h; }
    public void setMaxLines(int m) { maxLines = m; }
    public void setMinLines(int m) { minLines = m; }
    public void setLines(int m) { minLines = maxLines = m; }
    public void setSingleLine() { single = true; }
    public void setSingleLine(boolean b) { single = b; }
    public void setEllipsize(android.text.TextUtils.TruncateAt t) { ends = t != null; }
    public void setAllCaps(boolean b) { capitals = b; }
    public void setTypeface(android.graphics.Typeface t) { }
    public void setTypeface(android.graphics.Typeface t, int style) { bold = style == android.graphics.Typeface.BOLD; }

    /** As on a phone, a kind of text that does not say it has several lines has one. */
    public void setInputType(int type) {
        inputType = type;
        single = (type & 15) != android.text.InputType.TYPE_CLASS_TEXT || (type & android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE) == 0;
    }
    public int getInputType() { return inputType; }
    public boolean isSingleLine() { return single; }

    /** Room beside the text that belongs to the control, like the box of a check box. */
    protected int beside() { return 0; }
    protected boolean scrollsItsText() { return false; }

    private float letter() { return size * getResources().getDisplayMetrics().scaledDensity; }

    private float width(CharSequence word) {
        float sum = 0;
        for (int index = 0; index < word.length(); index++) {
            char c = word.charAt(index);
            sum += "il.,:;'|!·jI ".indexOf(c) >= 0 ? 0.26f : "ftr()-/1".indexOf(c) >= 0 ? 0.36f : "mwMW@%".indexOf(c) >= 0 ? 0.86f
                    : c > 0x2000 ? 0.75f : c >= 'A' && c <= 'Z' ? 0.65f : 0.55f;
            sum += spacing;
        }
        return sum * letter() * (bold ? 1.05f : 1f);
    }

    @Override protected void onMeasure(int w, int h) {
        fault = null;
        String shown = (text.length() == 0 ? hint : text).toString();
        if (capitals) shown = shown.toUpperCase(java.util.Locale.ROOT);
        int across = getPaddingLeft() + getPaddingRight() + beside();
        int mode = MeasureSpec.getMode(w), most = mode == MeasureSpec.UNSPECIFIED ? Integer.MAX_VALUE : MeasureSpec.getSize(w);
        if (mode != MeasureSpec.EXACTLY) most = Math.min(most, maxWidth);
        float room = Math.max(0, most - across), widest = 0;
        int lines = 0;
        for (String paragraph : shown.split("\n", -1)) {
            float line = 0;
            lines++;
            if (single) { widest = Math.max(widest, width(paragraph)); if (width(paragraph) > room + 1 && !ends && !scrollsItsText()) fault = "cut off"; continue; }
            // A line may also end after a hyphen or a slash inside a word.
            for (String word : paragraph.split("(?<= )|(?<=[-/])(?=\\p{L})")) {
                boolean spaced = word.endsWith(" ");
                if (spaced) word = word.substring(0, word.length() - 1);
                float next = width(word);
                // Addresses and checksums are broken wherever the line ends.
                if (next > room + 1 && word.length() < 32) fault = "“" + word + "” is broken";
                if (line > 0 && line + next > room + 1) { widest = Math.max(widest, line); line = next; lines++; }
                else line += next;
                if (spaced) line += width(" ");
            }
            widest = Math.max(widest, line);
        }
        if (single) lines = 1;
        if (lines > maxLines) { if (!ends && !scrollsItsText()) fault = "lines are left out"; lines = maxLines; }
        lines = Math.max(lines, minLines);
        int high = Math.round(lines * (letter() * 1.17f * lineTimes + lineExtra)) + getPaddingTop() + getPaddingBottom();
        int wide = Math.max((int) Math.ceil(Math.min(widest, room)) + across, Math.max(minWidth, getSuggestedMinimumWidth()));
        setMeasuredDimension(resolveSize(wide, w), resolveSize(Math.max(high, Math.max(minHeight, getSuggestedMinimumHeight())), h));
        if (getMeasuredHeight() < high - 2 && !scrollsItsText()) fault = "has " + getMeasuredHeight() + " of " + high + " in height";
    }

    // Without an effect on the layout.
    public void setTextColor(int c){} public void setTextColor(android.content.res.ColorStateList c){} public void setGravity(int g){} public android.graphics.Typeface getTypeface(){return null;} public void setHintTextColor(int c){} public void setLabelFor(int i){} public void setError(CharSequence s){} public CharSequence getError(){return null;} public void addTextChangedListener(android.text.TextWatcher w){} public void setIncludeFontPadding(boolean b){} public void setCompoundDrawablesWithIntrinsicBounds(int a,int b,int c,int d){} public void setTextIsSelectable(boolean b){} public android.text.TextPaint getPaint(){return null;} public void setImeOptions(int i){} public int getLineCount(){return 1;}public void setFontFeatureSettings(String s){}
}
