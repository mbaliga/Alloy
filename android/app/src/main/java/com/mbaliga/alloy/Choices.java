package com.mbaliga.alloy;

import android.app.AlertDialog;
import android.content.Context;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** A menu: things to do below each other, in groups that room alone keeps apart. Whatever cannot be done now is paler and says why. */
final class Choices {
    private final Context context;
    private final Look look;
    private final Sheet sheet;
    private final LinearLayout page;
    private AlertDialog dialog;
    private boolean empty = true, picked;
    private Runnable otherwise;

    Choices(Context context, Look look, String title) {
        this.context = context;
        this.look = look;
        sheet = new Sheet(context, look).setTitle(title);
        page = new LinearLayout(context);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(look.dp(Look.EDGE - Look.ROW), 0, look.dp(Look.EDGE - Look.ROW), look.dp(8));
    }

    /** What the list is about, behind an i. */
    Choices tip(String about, String more) {
        sheet.tip(about, more);
        return this;
    }

    Choices group(String name) {
        TextView heading = look.mark(name);
        heading.setPadding(look.dp(Look.ROW), look.dp(empty ? 8 : Look.GROUP), look.dp(Look.ROW), look.dp(4));
        Look.heading(heading);
        page.addView(heading);
        empty = false;
        return this;
    }

    Choices add(String words, Runnable chosen) { return add(words, null, look.ink, chosen); }

    /** @param beside a few words under the name, or null
     *  @param chosen what it does, or null where it cannot be done now */
    Choices add(String words, String beside, int color, Runnable chosen) { return put(words, beside, color, false, chosen); }

    /** The one of several that is in use now: a check mark stands beside it. */
    Choices now(String words, String beside, Runnable chosen) { return put(words, beside, look.accent, true, chosen); }

    private Choices put(String words, String beside, int color, boolean now, Runnable chosen) {
        LinearLayout row = look.row(words, beside, chosen == null ? look.dim : color, now ? look.sign(R.drawable.ic_check, look.accent) : null, chosen == null ? null : view -> {
            picked = true;
            dialog.dismiss();
            chosen.run();
        });
        row.setSelected(now);
        if (now) row.setContentDescription(row.getContentDescription() + ", chosen");
        row.setEnabled(chosen != null);
        page.addView(row, new LinearLayout.LayoutParams(-1, -2));
        empty = false;
        return this;
    }

    /** A few words below the choices. */
    Choices note(String words) {
        TextView note = look.words(words, look.dim);
        note.setPadding(look.dp(Look.ROW), look.dp(empty ? 4 : 12), look.dp(Look.ROW), look.dp(8));
        page.addView(note);
        return this;
    }

    /** What happens when the menu is left without a choice. */
    Choices otherwise(Runnable left) {
        otherwise = left;
        return this;
    }

    AlertDialog show() { return show("Close"); }

    AlertDialog show(String leave) {
        ScrollView scroll = new ScrollView(context);
        scroll.addView(page);
        dialog = sheet.setView(scroll).setNegativeButton(leave, null).create();
        dialog.setOnDismissListener(closed -> { if (!picked && otherwise != null) otherwise.run(); });
        dialog.show();
        return dialog;
    }
}
