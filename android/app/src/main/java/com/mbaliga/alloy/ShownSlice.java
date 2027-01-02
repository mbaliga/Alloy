package com.mbaliga.alloy;

/**
 * Which finished slice is on screen, which one is being read, and which one the person put away. Reading takes seconds, so it happens on
 * another thread; this says when it is needed at all, and whether an answer still fits what is on screen when it arrives.
 */
final class ShownSlice {
    private String shown = "";
    private String reading = "";
    private String putAway = "";
    private long ticket;

    /** A ticket for reading this result, or 0 when it is already there, on its way, or put away and nobody asks for it. */
    synchronized long begin(String key, boolean asked) {
        if (key == null || key.length() == 0 || key.equals(shown) || key.equals(reading) || !asked && key.equals(putAway)) return 0L;
        reading = key;
        return ++ticket;
    }

    /** True once, for the answer to the newest ticket; anything older no longer belongs on screen. */
    synchronized boolean arrived(long answer) {
        if (answer != ticket || reading.length() == 0) return false;
        shown = reading;
        reading = putAway = "";
        return true;
    }

    /** True when that result was still being waited for. */
    synchronized boolean failed(long answer) {
        if (answer != ticket || reading.length() == 0) return false;
        reading = "";
        return true;
    }

    /** The same result is kept under another name now. */
    synchronized void renamed(String from, String to) {
        if (from.equals(shown)) shown = to;
        if (from.equals(reading)) reading = to;
        if (from.equals(putAway)) putAway = to;
    }

    /** The person wants the model back on screen; the result stays within reach. */
    synchronized void putAway() {
        if (shown.length() > 0) putAway = shown;
        shown = reading = "";
        ticket++;
    }

    /** The model, the recipe or the plate is another one now. */
    synchronized void dropped() {
        shown = reading = putAway = "";
        ticket++;
    }

    synchronized boolean canComeBack() { return putAway.length() > 0 && shown.length() == 0; }
    synchronized boolean isReading() { return reading.length() > 0; }
}
