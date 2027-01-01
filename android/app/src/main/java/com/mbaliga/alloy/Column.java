package com.mbaliga.alloy;

import android.content.Context;
import android.widget.LinearLayout;

/** What a page that fills the screen holds, below each other. On a wide screen it keeps the width that lines of text are easy to read at. */
final class Column extends LinearLayout {
    private final int widest;

    Column(Context context, Look look) {
        super(context);
        widest = look.dp(Look.WIDEST);
        setOrientation(VERTICAL);
        setPadding(look.dp(Look.EDGE), look.dp(Look.GAP), look.dp(Look.EDGE), look.dp(Look.GROUP));
        setBackgroundColor(look.ground);
    }

    /** As wide as the page and the ground of its row a little wider, so that its words stand in line with everything else. */
    static LayoutParams wide(Look look) {
        LayoutParams place = new LayoutParams(-1, -2);
        place.leftMargin = place.rightMargin = -look.dp(Look.ROW);
        return place;
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        super.onMeasure(MeasureSpec.getMode(widthSpec) != MeasureSpec.UNSPECIFIED && MeasureSpec.getSize(widthSpec) > widest ? MeasureSpec.makeMeasureSpec(widest, MeasureSpec.EXACTLY) : widthSpec, heightSpec);
    }
}
