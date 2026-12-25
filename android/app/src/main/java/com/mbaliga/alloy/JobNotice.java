package com.mbaliga.alloy;

/** The notification that stays when a slice ends while Alloy is out of sight, and the line that says the same on screen. */
final class JobNotice {
    final String title;
    final String text;

    private JobNotice(String title, String text) { this.title = title; this.text = text; }

    /** Null while a job runs, and after a cancel, which needs no news. */
    static JobNotice of(String state, String detail, boolean batch) {
        String job = batch ? "Plates" : "Slice", why = reason(detail);
        if ("COMPLETED".equals(state)) return new JobNotice(job + " ready", batch && why.length() > 0 ? why : "Open Alloy to look at the layers.");
        if ("FAILED".equals(state)) return new JobNotice(batch ? "Plates could not be sliced" : "Slice failed", why.length() > 0 ? why : "Open Alloy and slice again.");
        if ("RECOVERY_REQUIRED".equals(state)) return new JobNotice(job + " stopped", why.length() > 0 ? why : "Open Alloy and slice again.");
        return null;
    }

    /** What stands on screen until the next slice or a change to the model. */
    static String onScreen(String detail, boolean batch) {
        String why = reason(detail);
        return (batch ? "Prepare  ·  batch slice failed" : "Prepare  ·  slice failed") + (why.length() == 0 ? "" : ": " + why);
    }

    private static String reason(String detail) {
        return detail == null ? "" : detail.trim().replaceFirst("^(?:Batch slice|Slice) failed: ", "");
    }
}
