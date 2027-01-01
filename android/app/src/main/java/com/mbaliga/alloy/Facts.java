package com.mbaliga.alloy;

import android.content.Context;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** A page that only tells something: names with what they are, in groups that room alone keeps apart. */
final class Facts extends LinearLayout {
    private final Look look;

    Facts(Context context, Look look) {
        super(context);
        this.look = look;
        setOrientation(VERTICAL);
        setPadding(look.dp(Look.EDGE), look.dp(4), look.dp(Look.EDGE), look.dp(Look.GAP));
    }

    private LayoutParams under(int gap) {
        LayoutParams place = new LayoutParams(-1, -2);
        place.topMargin = look.dp(getChildCount() == 0 ? 0 : gap);
        return place;
    }

    Facts group(String name) {
        TextView heading = look.mark(name);
        Look.heading(heading);
        addView(heading, under(Look.GROUP));
        return this;
    }

    /** What the page is there for, larger than the rest, with a word beside it. */
    Facts first(CharSequence value, CharSequence beside) {
        TextView large = look.title(value, 26);
        addView(large, under(0));
        if (beside != null) addView(look.text(beside, Look.SMALL, look.dim), under(0));
        return this;
    }

    Facts add(String name, CharSequence value) {
        LinearLayout both = new LinearLayout(getContext());
        both.setOrientation(VERTICAL);
        both.addView(look.text(name, Look.SMALL, look.dim));
        TextView words = look.text(value, Look.NAME, look.ink);
        words.setPadding(0, look.dp(2), 0, 0);
        both.addView(words);
        addView(both, under(14));
        return this;
    }

    /** Something that is ready or still missing: an icon, its colour and the words say which. */
    Facts check(boolean passed, String name, String detail) {
        LinearLayout row = new LinearLayout(getContext());
        row.setGravity(Gravity.CENTER_VERTICAL);
        TextView sign = look.sign(passed ? R.drawable.ic_check : R.drawable.ic_alert, passed ? look.ok : look.warn);
        LayoutParams left = new LayoutParams(-2, -2);
        left.rightMargin = look.dp(14);
        row.addView(sign, left);
        LinearLayout both = new LinearLayout(getContext());
        both.setOrientation(VERTICAL);
        both.addView(look.text(name, Look.NAME, look.ink));
        both.addView(look.text(detail, Look.SMALL, look.dim));
        row.addView(both, new LayoutParams(0, -2, 1));
        row.setContentDescription(name + (passed ? ", ready. " : ", missing. ") + detail);
        addView(row, under(14));
        return this;
    }

    Facts say(CharSequence words) {
        addView(look.words(words, look.ink), under(10));
        return this;
    }

    Facts fold(Fold list) {
        addView(list, under(Look.GROUP));
        return this;
    }

    Facts note(CharSequence words) {
        addView(look.words(words, look.dim), under(Look.GROUP));
        return this;
    }

    ScrollView scrolling() {
        ScrollView scroll = new ScrollView(getContext());
        scroll.addView(this);
        return scroll;
    }
}
