package com.mbaliga.alloy;

/**
 * Where the main screen puts its rows, so that the 3D view keeps room for itself: under it on an upright phone or a tablet, beside it on
 * a phone held sideways. Rows that do not fit scroll. All sizes in dp, without the system bars.
 */
final class ScreenLayout {
    /** The least that is left to the 3D view. */
    static final int MIN_VIEW = 200;
    /** Header and status line, as low as they get. */
    private static final int ABOVE = 86 + 42;
    /** The curved bar and the margins between the rows. */
    private static final int FIXED = 20 + 116 + 12;
    private static final int LEAST_ROWS = 56;

    final boolean beside;
    /** Width of the column beside the view; 0 when there is none. */
    final int columnWidth;
    /** The most the rows under the view may take. */
    final int rowsHeight;
    /** On the lowest screens, like half of a small phone, the status line scrolls with the other rows. */
    final boolean tight;

    private ScreenLayout(boolean beside, boolean tight, int columnWidth, int rowsHeight) {
        this.beside = beside;
        this.tight = tight;
        this.columnWidth = columnWidth;
        this.rowsHeight = rowsHeight;
    }

    /** @param above height of the header and the status line, or 0 while they have not been laid out */
    static ScreenLayout of(int width, int height, int above) {
        if (width > height && width >= 480 && height < 600)
            return new ScreenLayout(true, false, Math.max(240, Math.min(340, width - 280)), Integer.MAX_VALUE);
        int room = height - FIXED - Math.max(ABOVE, above) - MIN_VIEW;
        return new ScreenLayout(false, room < LEAST_ROWS, 0, Math.max(LEAST_ROWS, room));
    }

    /** Names around the model help on a tall stage and cover it on a low one. */
    static boolean roomForNames(int stageHeight) { return stageHeight >= 480; }

    boolean same(ScreenLayout other) {
        return other != null && beside == other.beside && tight == other.tight && columnWidth == other.columnWidth && rowsHeight == other.rowsHeight;
    }
}
