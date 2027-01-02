package com.mbaliga.alloy;

import android.content.Context;
import android.graphics.drawable.Drawable;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;

/** One of several, as a row that shows what is chosen; a tap lists the others. */
final class Pick extends LinearLayout {
    interface Changed { void to(String value); }

    private final Look look;
    private final Button button;
    private final String[] words, values;
    private String name = "";
    private int chosen;
    private Changed changed;

    /** @param options a label, the value, and other names for it; a value that is none of them stays a choice of its own */
    Pick(Context context, Look look, String[][] options, String selected) {
        super(context);
        this.look = look;
        int found = FieldValues.choice(options, selected), count = options.length + (found < 0 ? 1 : 0);
        words = new String[count];
        values = new String[count];
        for (int index = 0; index < options.length; index++) {
            words[index] = options[index][0];
            values[index] = index == found ? selected : options[index][1];
        }
        if (found < 0) {
            words[count - 1] = "As in the profile  ·  " + selected;
            values[count - 1] = selected;
        }
        chosen = found < 0 ? count - 1 : found;
        button = look.button("", view -> open());
        Drawable arrow = look.icon(R.drawable.ic_chevron_down, look.ink);
        arrow.setBounds(0, 0, look.dp(18), look.dp(18));
        button.setCompoundDrawables(null, null, arrow, null);
        button.setTextSize(Look.NAME);
        button.setPadding(look.dp(14), look.dp(6), look.dp(14), look.dp(6));
        button.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        button.setId(View.generateViewId());
        addView(button, new LayoutParams(-1, -2));
        button.setText(words[chosen]);
    }

    private void open() {
        Choices list = new Choices(getContext(), look, name);
        for (int index = 0; index < words.length; index++) {
            final int which = index;
            if (index == chosen) list.now(words[index], null, () -> choose(which)); else list.add(words[index], () -> choose(which));
        }
        list.show("Cancel");
    }

    void choose(int which) {
        boolean other = which != chosen;
        chosen = which;
        button.setText(words[which]);
        if (other && changed != null) changed.to(values[which]);
    }

    String value() { return values[chosen]; }

    void onChange(Changed listener) { changed = listener; }

    /** What is asked; the list of answers has it above it. */
    void called(String question) { name = question; }

    /** The view that a name above it belongs to. */
    int labelled() { return button.getId(); }
}
