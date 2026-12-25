package com.mbaliga.alloy;

/**
 * Where the main screen puts its rows, so that the 3D view keeps room for itself: under it on an upright phone or a tablet, beside it on
 * a phone held sideways. Rows that do not fit scroll. All sizes in dp, without the system bars.
 */
final class ScreenLayout {
    /** The least that is left to the 3D view. */
    static final int MIN_VIEW = 200;
    /** Header, status line and the curved bar, with their margins. */
    private static final int FIXED = 76 + 42 + 20 + 116 + 12;
    private static final int LEAST_ROWS = 56;

    final boolean beside;
    /** Width of the column beside the view; 0 when there is none. */
    final int columnWidth;
    /** The most the rows under the view may take. */
    final int rowsHeight;

    private ScreenLayout(boolean beside, int columnWidth, int rowsHeight) {
        this.beside = beside;
        this.columnWidth = columnWidth;
        this.rowsHeight = rowsHeight;
    }

    static ScreenLayout of(int width, int height) {
        if (width > height && width >= 480 && height < 600)
            return new ScreenLayout(true, Math.max(240, Math.min(340, width - 280)), Integer.MAX_VALUE);
        return new ScreenLayout(false, 0, Math.max(LEAST_ROWS, height - FIXED - MIN_VIEW));
    }

    /** Names around the model help on a tall stage and cover it on a low one. */
    static boolean roomForNames(int stageHeight) { return stageHeight >= 480; }

    boolean same(ScreenLayout other) {
        return other != null && beside == other.beside && columnWidth == other.columnWidth && rowsHeight == other.rowsHeight;
    }
}
