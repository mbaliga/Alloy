package com.mbaliga.alloy;

import android.app.Activity;
import android.app.AlertDialog;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** A menu: things to do below each other, in groups that room alone keeps apart. Whatever cannot be done now is paler and says why. */
final class Choices {
    private final Activity activity;
    private final Look look;
    private final String title;
    private final LinearLayout page;
    private AlertDialog dialog;
    private boolean empty = true, picked;
    private Runnable otherwise;

    Choices(Activity activity, Look look, String title) {
        this.activity = activity;
        this.look = look;
        this.title = title;
        page = new LinearLayout(activity);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(look.dp(12), look.dp(4), look.dp(12), look.dp(8));
    }

    Choices group(String name) {
        TextView heading = look.mark(name);
        heading.setPadding(look.dp(12), look.dp(empty ? 8 : 18), look.dp(12), look.dp(4));
        Look.heading(heading);
        page.addView(heading);
        empty = false;
        return this;
    }

    Choices add(String words, Runnable chosen) { return add(words, null, look.ink, chosen); }

    /** @param beside a few words under the name, or null
     *  @param chosen what it does, or null where it cannot be done now */
    Choices add(String words, String beside, int color, Runnable chosen) {
        LinearLayout row = new LinearLayout(activity);
        row.setOrientation(LinearLayout.VERTICAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(look.dp(12), look.dp(6), look.dp(12), look.dp(6));
        row.setMinimumHeight(look.dp(Look.TOUCH));
        row.addView(look.text(words, 15, chosen == null ? look.dim : color));
        if (beside != null) row.addView(look.text(beside, 12, look.dim));
        row.setContentDescription(beside == null ? words : words + ". " + beside);
        row.setEnabled(chosen != null);
        if (chosen != null) {
            row.setFocusable(true);
            row.setBackground(look.tappable(0, Look.CONTROL));
            row.setOnClickListener(view -> {
                picked = true;
                dialog.dismiss();
                chosen.run();
            });
        }
        page.addView(row, new LinearLayout.LayoutParams(-1, -2));
        empty = false;
        return this;
    }

    /** A few words below the choices. */
    Choices note(String words) {
        TextView note = look.text(words, 13, look.dim);
        note.setPadding(look.dp(12), look.dp(12), look.dp(12), look.dp(8));
        page.addView(note);
        return this;
    }

    /** What happens when the menu is left without a choice. */
    Choices otherwise(Runnable left) {
        otherwise = left;
        return this;
    }

    AlertDialog show() {
        ScrollView scroll = new ScrollView(activity);
        scroll.addView(page);
        dialog = new AlertDialog.Builder(activity).setTitle(title).setView(scroll).setNegativeButton("Close", null).create();
        dialog.setOnDismissListener(closed -> { if (!picked && otherwise != null) otherwise.run(); });
        dialog.show();
        return dialog;
    }
}
