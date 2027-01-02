package com.mbaliga.alloy;

import java.util.ArrayList;

/** What can be done with the plate as it is now, in the order it is offered. */
final class Actions {
    static final class One {
        final String group, words;
        /** Why it cannot be done now, or null. */
        final String why;
        final int color;
        final Runnable run;

        private One(String group, String words, String why, int color, Runnable run) {
            this.why = why;
            this.group = group;
            this.words = words;
            this.color = color;
            this.run = run;
        }
    }

    final ArrayList<One> all = new ArrayList<>();

    void add(String group, String words, int color, Runnable run) { all.add(new One(group, words, null, color, run)); }

    /** Shown, paler and with the reason, so that nobody looks for it elsewhere. */
    void cannot(String group, String words, String why) { all.add(new One(group, words, why, 0, null)); }

    One find(String words) {
        for (One one : all) if (one.words.equals(words)) return one;
        return null;
    }
}
