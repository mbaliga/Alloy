package com.mbaliga.alloy;

import android.app.AlertDialog;
import android.content.Context;
import android.graphics.Typeface;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Every window that opens over a page: its name, an i for what has to be explained, what it is about, and up to three buttons. The one that
 * goes on is filled, the others are words. It is the platform's own dialog, so Back, the keyboard and a screen reader work as everywhere.
 */
final class Sheet extends AlertDialog.Builder {
    private final Look look;
    private CharSequence title, message;
    private View view, tip;
    private int dangerous;

    Sheet(Context context, Look look) {
        super(context);
        this.look = look;
    }

    @Override public Sheet setTitle(CharSequence words) { title = words; return this; }
    @Override public Sheet setMessage(CharSequence words) { message = words; return this; }
    @Override public Sheet setView(View content) { view = content; return this; }

    /** What the page does not say itself, behind an i beside the name. */
    Sheet tip(String about, String more) {
        tip = look.tip(about, more);
        return this;
    }

    /** The button that takes something away for good, like AlertDialog.BUTTON_POSITIVE. */
    Sheet danger(int button) { dangerous = button; return this; }

    @Override public AlertDialog create() {
        if (title != null) {
            LinearLayout head = new LinearLayout(getContext());
            head.setGravity(Gravity.CENTER_VERTICAL);
            head.setPadding(look.dp(Look.EDGE), look.dp(tip == null ? 20 : 10), look.dp(tip == null ? Look.EDGE : 8), look.dp(tip == null ? 6 : 0));
            TextView name = look.title(title, Look.TITLE);
            Look.heading(name);
            head.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
            if (tip != null) head.addView(tip);
            setCustomTitle(head);
        }
        View content = view;
        if (message != null) {
            TextView words = look.words(message, look.ink);
            words.setPadding(look.dp(Look.EDGE), look.dp(title == null ? 20 : 6), look.dp(Look.EDGE), look.dp(8));
            // One page that scrolls as a whole: on a low screen with large letters the words alone can fill the window.
            ScrollView scroll = view instanceof ScrollView ? (ScrollView) view : new ScrollView(getContext());
            View below = scroll.getChildCount() > 0 ? scroll.getChildAt(0) : scroll == view ? null : view;
            scroll.removeAllViews();
            LinearLayout both = new LinearLayout(getContext());
            both.setOrientation(LinearLayout.VERTICAL);
            both.addView(words, new LinearLayout.LayoutParams(-1, -2));
            if (below != null) both.addView(below, new LinearLayout.LayoutParams(-1, -2));
            scroll.addView(both);
            content = scroll;
        }
        if (content != null) super.setView(content);
        AlertDialog dialog = super.create();
        // Not drawn again; a screen reader says it when the window opens.
        if (title != null) dialog.setTitle(title);
        // Its buttons exist from here on, so they have their look before anybody sees them.
        dialog.create();
        dress(dialog);
        return dialog;
    }

    private void dress(AlertDialog dialog) {
        // The ground of a filled button ends where the page does, and so do the words of one without.
        Button last = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        boolean filled = last != null && last.getText().length() > 0 && last.getVisibility() == View.VISIBLE;
        for (int which = AlertDialog.BUTTON_NEUTRAL; which <= AlertDialog.BUTTON_POSITIVE; which++) {
            Button button = dialog.getButton(which);
            if (button == null) continue;
            boolean goesOn = which == AlertDialog.BUTTON_POSITIVE, takesAway = which == dangerous;
            look.dress(button, takesAway && goesOn ? look.control : goesOn ? look.accent : 0, takesAway ? look.bad : goesOn ? look.onAccent : look.ink);
            if (goesOn) button.setTypeface(null, Typeface.BOLD);
            if (button.getParent() instanceof View)
                ((View) button.getParent()).setPadding(look.dp(Look.EDGE - Look.INSET), look.dp(8), look.dp(filled ? Look.EDGE : Look.EDGE - Look.INSET), look.dp(14));
        }
    }
}
