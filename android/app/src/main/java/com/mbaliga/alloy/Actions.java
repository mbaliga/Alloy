package com.mbaliga.alloy;

import java.util.ArrayList;

/** What can be done with the plate as it is now, in the order it is offered. */
final class Actions {
    static final class One {
        final String group, words;
        final int color;
        final Runnable run;

        private One(String group, String words, int color, Runnable run) {
            this.group = group;
            this.words = words;
            this.color = color;
            this.run = run;
        }
    }

    final ArrayList<One> all = new ArrayList<>();

    void add(String group, String words, int color, Runnable run) { all.add(new One(group, words, color, run)); }

    One find(String words) {
        for (One one : all) if (one.words.equals(words)) return one;
        return null;
    }
}
