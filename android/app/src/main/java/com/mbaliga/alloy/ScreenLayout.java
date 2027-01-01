package com.mbaliga.alloy;

/**
 * Where the main screen puts its rows, so that the 3D view keeps room for itself: under it on an upright phone or a tablet, beside it on
 * a phone held sideways. Rows that do not fit scroll. On half a screen the curves of the bar become one flat row before the view gives
 * up any of its room, and on the lowest the rows go. All sizes in dp, without the system bars.
 */
final class ScreenLayout {
    /** How high the header is, the bar with its two curves, and the flat row that takes their place. */
    static final int HEADER = 56, BAR = 116, FLAT_BAR = 56;
    /** What the 3D view gets on a screen of its own, and on half of one. */
    static final int MIN_VIEW = 200, LEAST_VIEW = 120;
    /** Header and status line, as low as they get. */
    private static final int STATUS = 32, ABOVE = HEADER + STATUS;
    /** The margins between the rows. */
    private static final int MARGINS = 20;
    private static final int LEAST_ROWS = 56;

    final boolean beside;
    /** Width of the column beside the view; 0 when there is none. */
    final int columnWidth;
    /** The most the rows under the view may take; 0 where there is no room for them. */
    final int rowsHeight;
    /** On low screens, like half of a phone, the status line scrolls with the other rows. */
    final boolean tight;
    /** How high the bar at the lower edge is. */
    final int barHeight;

    private ScreenLayout(boolean beside, boolean tight, int barHeight, int columnWidth, int rowsHeight) {
        this.beside = beside;
        this.tight = tight;
        this.barHeight = barHeight;
        this.columnWidth = columnWidth;
        this.rowsHeight = rowsHeight;
    }

    /** @param above height of the header and the status line, or 0 while they have not been laid out */
    static ScreenLayout of(int width, int height, int above) {
        if (width > height && width >= 512 && height < 600)
            return new ScreenLayout(true, false, height < 400 ? FLAT_BAR : BAR, Math.max(300, Math.min(340, width - 260)), Integer.MAX_VALUE);
        int upper = Math.max(ABOVE, above), room = height - MARGINS - upper - BAR - MIN_VIEW;
        if (room >= LEAST_ROWS) return new ScreenLayout(false, false, BAR, 0, room);
        int low = height - MARGINS - (upper - STATUS) - FLAT_BAR;
        return new ScreenLayout(false, true, FLAT_BAR, 0, low - LEAST_ROWS < LEAST_VIEW ? 0 : Math.max(LEAST_ROWS, low - MIN_VIEW));
    }

    boolean same(ScreenLayout other) {
        return other != null && beside == other.beside && tight == other.tight && barHeight == other.barHeight && columnWidth == other.columnWidth && rowsHeight == other.rowsHeight;
    }
}
