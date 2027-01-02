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
    public void setTypeface(android.graphics.Typeface t) { face = t == null ? android.graphics.Typeface.DEFAULT : t; bold = face.bold; }
    public void setTypeface(android.graphics.Typeface t, int style) { setTypeface(android.graphics.Typeface.create(t, style)); }
    public android.graphics.Typeface getTypeface() { return face; }

    /** As on a phone, a kind of text that does not say it has several lines has one. */
    public void setInputType(int type) {
        inputType = type;
        single = (type & 15) != android.text.InputType.TYPE_CLASS_TEXT || (type & android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE) == 0;
    }
    public int getInputType() { return inputType; }
    public boolean isSingleLine() { return single; }

    /** Room beside the text that belongs to the control, like the box of a check box. */
    protected int beside() { return 0; }
    /** The same at the end of the text, like a switch. */
    protected int after() { return 0; }
    protected boolean scrollsItsText() { return false; }

    private float letter() { return size * getResources().getDisplayMetrics().scaledDensity; }

    private android.content.res.ColorStateList color = android.content.res.ColorStateList.valueOf(0xff000000);
    private int hintColor = 0xff777777, gravity;
    private android.graphics.Typeface face = android.graphics.Typeface.DEFAULT;
    private final android.graphics.drawable.Drawable[] beside = new android.graphics.drawable.Drawable[4];
    private int besidePad;
    private final java.util.ArrayList<String> broken = new java.util.ArrayList<>();

    public void setTextColor(int c) { color = android.content.res.ColorStateList.valueOf(c); }
    public void setTextColor(android.content.res.ColorStateList c) { color = c; }
    public int getCurrentTextColor() { return color.getColorForState(getDrawableState(), 0xff000000); }
    public void setHintTextColor(int c) { hintColor = c; }
    public int getCurrentHintTextColor() { return hintColor; }
    public void setGravity(int g) { gravity = g; }
    public float getTextSize() { return letter(); }
    public void setCompoundDrawables(android.graphics.drawable.Drawable a, android.graphics.drawable.Drawable b, android.graphics.drawable.Drawable c, android.graphics.drawable.Drawable d) { beside[0] = a; beside[1] = b; beside[2] = c; beside[3] = d; }
    public void setCompoundDrawablePadding(int p) { besidePad = p; }
    public android.graphics.drawable.Drawable[] getCompoundDrawables() { return beside.clone(); }
    private int wideOf(int i) { return beside[i] == null ? 0 : beside[i].getBounds().width() + besidePad; }
    private int highOf(int i) { return beside[i] == null ? 0 : beside[i].getBounds().height() + besidePad; }

    @Override protected void onDraw(android.graphics.Canvas c) {
        android.graphics.Paint paint = new android.graphics.Paint();
        paint.setTypeface(face);
        paint.setTextSize(letter());
        paint.setColor(text.length() == 0 ? hintColor : getCurrentTextColor());
        int left = getPaddingLeft() + wideOf(0) + beside(), right = getMeasuredWidth() - getPaddingRight() - wideOf(2) - after();
        int top = getPaddingTop() + highOf(1), bottom = getMeasuredHeight() - getPaddingBottom() - highOf(3);
        float line = letter() * 1.17f * lineTimes + lineExtra, all = Math.min(broken.size(), maxLines) * line;
        float y = (gravity & 0x70) == android.view.Gravity.CENTER_VERTICAL ? top + Math.max(0, (bottom - top - all) / 2) : (gravity & 0x70) == android.view.Gravity.BOTTOM ? bottom - all : top;
        for (int index = 0; index < 4; index++) if (beside[index] != null) {
            android.graphics.drawable.Drawable icon = beside[index];
            int wide = icon.getBounds().width(), high = icon.getBounds().height();
            icon.setState(getDrawableState());
            c.save();
            if (index % 2 == 0) c.translate(index == 0 ? getPaddingLeft() : getMeasuredWidth() - getPaddingRight() - wide, top + (bottom - top - high) / 2f);
            else c.translate((left + right - wide) / 2f, index == 1 ? getPaddingTop() : getMeasuredHeight() - getPaddingBottom() - high);
            icon.draw(c);
            c.restore();
        }
        for (int index = 0; index < Math.min(broken.size(), maxLines); index++) {
            String shown = broken.get(index);
            float wide = paint.measureText(shown) + spacing * letter() * shown.length();
            // The page gave it the room of the phone's letters, which are a little narrower or wider than these.
            boolean fits = width(shown) <= right - left + 1;
            while (ends && !fits && shown.length() > 1 && wide > right - left + 1) { shown = shown.substring(0, shown.length() - 2) + "…"; wide = paint.measureText(shown) + spacing * letter() * shown.length(); }
            int across = gravity & 7;
            float x = across == android.view.Gravity.CENTER_HORIZONTAL ? left + (right - left - wide) / 2 : across == android.view.Gravity.RIGHT ? right - wide : left;
            if (spacing == 0) c.drawText(shown, x, y + line * index + letter() * 0.95f, paint);
            else for (char each : shown.toCharArray()) { c.drawText(String.valueOf(each), x, y + line * index + letter() * 0.95f, paint); x += paint.measureText(String.valueOf(each)) + spacing * letter(); }
        }
    }

    private float width(CharSequence word) {
        float sum = 0;
        if (face.even) return word.length() * (0.6f + spacing) * letter();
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
        broken.clear();
        int across = getPaddingLeft() + getPaddingRight() + beside() + after() + wideOf(0) + wideOf(2);
        int mode = MeasureSpec.getMode(w), most = mode == MeasureSpec.UNSPECIFIED ? Integer.MAX_VALUE : MeasureSpec.getSize(w);
        if (mode != MeasureSpec.EXACTLY) most = Math.min(most, maxWidth);
        float room = Math.max(0, most - across), widest = 0;
        int lines = 0;
        for (String paragraph : shown.split("\n", -1)) {
            float line = 0;
            lines++;
            StringBuilder now = new StringBuilder();
            if (single) { broken.add(paragraph); widest = Math.max(widest, width(paragraph)); if (width(paragraph) > room + 1 && !ends && !scrollsItsText()) fault = "cut off"; continue; }
            // A line may also end after a hyphen or a slash inside a word.
            for (String word : paragraph.split("(?<= )|(?<=[-/])(?=\\p{L})")) {
                boolean spaced = word.endsWith(" ");
                if (spaced) word = word.substring(0, word.length() - 1);
                float next = width(word);
                // Addresses and checksums are broken wherever the line ends.
                if (next > room + 1 && word.length() < 32) fault = "“" + word + "” is broken";
                if (line > 0 && line + next > room + 1) { widest = Math.max(widest, line); line = next; lines++; broken.add(now.toString()); now.setLength(0); }
                else line += next;
                now.append(word);
                if (spaced) { line += width(" "); now.append(' '); }
            }
            broken.add(now.toString());
            widest = Math.max(widest, line);
        }
        if (single) lines = 1;
        if (lines > maxLines) { if (!ends && !scrollsItsText()) fault = "lines are left out"; lines = maxLines; }
        lines = Math.max(lines, minLines);
        int high = Math.round(lines * (letter() * 1.17f * lineTimes + lineExtra)) + getPaddingTop() + getPaddingBottom() + highOf(1) + highOf(3);
        int wide = Math.max((int) Math.ceil(Math.min(widest, room)) + across, Math.max(minWidth, getSuggestedMinimumWidth()));
        setMeasuredDimension(resolveSize(wide, w), resolveSize(Math.max(high, Math.max(minHeight, getSuggestedMinimumHeight())), h));
        if (shown.length() > 0 && getMeasuredHeight() < high - 2 && !scrollsItsText()) fault = "has " + getMeasuredHeight() + " of " + high + " in height";
    }

    // Without an effect on the layout.
    public void setLabelFor(int i){} public void setError(CharSequence s){} public CharSequence getError(){return null;} public void addTextChangedListener(android.text.TextWatcher w){} public void setIncludeFontPadding(boolean b){} public void setCompoundDrawablesWithIntrinsicBounds(int a,int b,int c,int d){} public void setTextIsSelectable(boolean b){} public android.text.TextPaint getPaint(){return null;} public void setImeOptions(int i){} public int getLineCount(){return 1;}public void setFontFeatureSettings(String s){}
}
