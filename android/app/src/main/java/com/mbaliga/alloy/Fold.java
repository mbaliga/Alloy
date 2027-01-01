package com.mbaliga.alloy;

import android.content.Context;
import android.graphics.drawable.Drawable;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;

/** What is needed seldom: closed until it is asked for. */
final class Fold extends LinearLayout {
    final LinearLayout inside;
    private final Button head;
    private final String shut, open;
    private final Drawable arrow;

    Fold(Context context, Look look, String shut, String open) {
        super(context);
        this.shut = shut;
        this.open = open;
        setOrientation(VERTICAL);
        head = look.button("", view -> show(!isOpen()));
        arrow = look.icon(R.drawable.ic_chevron_right, look.ink);
        arrow.setBounds(0, 0, look.dp(18), look.dp(18));
        head.setCompoundDrawables(null, null, arrow, null);
        // A line of the page like its headings, not one more box.
        head.setBackground(look.tappable(0, Look.CONTROL));
        head.setPadding(0, look.dp(6), 0, look.dp(6));
        head.setTextSize(Look.NAME);
        head.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        addView(head, new LayoutParams(-1, -2));
        inside = new LinearLayout(context);
        inside.setOrientation(VERTICAL);
        addView(inside, new LayoutParams(-1, -2));
        show(false);
    }

    boolean isOpen() { return inside.getVisibility() == VISIBLE; }

    void show(boolean opened) {
        inside.setVisibility(opened ? VISIBLE : GONE);
        head.setText(opened ? open : shut);
        head.setSelected(opened);
    }

    /** Opens whatever this view is folded away in. */
    static void reveal(View view) {
        for (android.view.ViewParent parent = view.getParent(); parent instanceof View; parent = ((View) parent).getParent())
            if (parent instanceof Fold) ((Fold) parent).show(true);
    }
}
