package com.mbaliga.alloy;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.Toast;

/**
 * Everything the app says by itself. A phone shows two lines of a passing note and cuts off the rest, and it is gone before a person has
 * read why something failed. So only a few words that something was done pass by; whatever went wrong, and everything longer, stays in a
 * window until it is put away.
 */
final class Say {
    /** What two lines hold on a narrow phone. */
    static final int PASSING = 60;
    private final Activity activity;
    private AlertDialog open;
    private String said;

    Say(Activity activity) { this.activity = activity; }

    static boolean passes(String text, float letters) { return text.length() * Math.max(1f, letters) <= PASSING; }

    /** That something was done, or has to wait. */
    void briefly(String text) {
        if (passes(text, activity.getResources().getConfiguration().fontScale)) Toast.makeText(activity, text, Toast.LENGTH_SHORT).show();
        else stays(text);
    }

    /** What went wrong, or has to be read. "What failed: why" becomes a title and a text. */
    void stays(String text) {
        if (activity.isFinishing() || text == null || text.trim().isEmpty()) return;
        if (open != null && open.isShowing()) {
            // Once is enough.
            if (text.equals(said)) return;
        }
        String[] parts = split(text);
        AlertDialog.Builder window = new AlertDialog.Builder(activity).setMessage(parts[1]).setPositiveButton("OK", null);
        if (parts[0] != null) window.setTitle(parts[0]);
        said = text;
        open = window.show();
    }

    static String[] split(String text) {
        String all = text.trim();
        int at = all.indexOf(": ");
        if (at < 4 || at > 48 || all.substring(0, at).matches(".*[.!?].*")) return new String[]{null, all};
        String why = all.substring(at + 2).trim();
        if (why.isEmpty() || why.equals("null")) return new String[]{null, all.substring(0, at) + "."};
        return new String[]{all.substring(0, at), Character.toUpperCase(why.charAt(0)) + why.substring(1) + (why.matches("(?s).*[.!?…)]") ? "" : ".")};
    }
}
