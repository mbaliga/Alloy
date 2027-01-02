package com.mbaliga.alloy;

import android.content.Context;
import android.graphics.drawable.Drawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * A name with its value beside a model. One that opens something has a ground to tap and an arrow; one that only tells something stands
 * there as words, so that nobody taps it for nothing.
 */
final class Pill extends LinearLayout {
    private final String name;
    private final TextView value;

    /** @param icon a drawable, or 0 */
    Pill(Context context, Look look, int icon, String name, String shown, View.OnClickListener tapped) {
        super(context);
        this.name = name;
        setGravity(Gravity.CENTER_VERTICAL);
        boolean opens = tapped != null;
        if (icon != 0) {
            TextView mark = look.text("", 10, look.dim);
            Drawable drawn = look.icon(icon, look.dim);
            drawn.setBounds(0, 0, look.dp(18), look.dp(18));
            mark.setCompoundDrawables(drawn, null, null, null);
            addView(mark, new LayoutParams(look.dp(26), look.dp(18)));
        }
        LinearLayout words = new LinearLayout(context);
        words.setOrientation(VERTICAL);
        words.addView(look.mark(name));
        value = look.title(shown, 13);
        value.setSingleLine(true);
        value.setEllipsize(TextUtils.TruncateAt.END);
        value.setMaxWidth(look.dp(132 * Math.min(1.5f, getResources().getConfiguration().fontScale)));
        words.addView(value);
        addView(words);
        if (opens) {
            TextView arrow = look.text("", 10, look.dim);
            Drawable drawn = look.icon(R.drawable.ic_chevron_right, look.dim);
            drawn.setBounds(0, 0, look.dp(14), look.dp(14));
            arrow.setCompoundDrawables(drawn, null, null, null);
            LayoutParams place = new LayoutParams(look.dp(14), look.dp(14));
            place.leftMargin = look.dp(4);
            addView(arrow, place);
            setPadding(look.dp(12), look.dp(6), look.dp(8), look.dp(6));
            setBackground(look.tappable(look.glass, Look.CONTROL));
            setMinimumHeight(look.dp(Look.TOUCH));
            setFocusable(true);
            setOnClickListener(tapped);
        } else setPadding(look.dp(4), look.dp(4), look.dp(4), look.dp(4));
        show(shown);
    }

    /** What is written and what a screen reader says always change together. */
    void show(String shown) {
        value.setText(shown);
        setContentDescription(name + ": " + shown);
    }
}
