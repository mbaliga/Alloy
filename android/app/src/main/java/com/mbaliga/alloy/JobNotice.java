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
        if ("FAILED".equals(state)) return new JobNotice(batch ? "Plates could not be sliced" : "The model was not sliced", why.length() > 0 ? why : "Open Alloy and slice again.");
        if ("RECOVERY_REQUIRED".equals(state)) return new JobNotice(job + " stopped", why.length() > 0 ? why : "Open Alloy and slice again.");
        return null;
    }

    /** What stands on screen until the next slice or a change to the model. */
    static String onScreen(String detail, boolean batch) {
        String why = reason(detail);
        return (batch ? "The plates were not sliced" : "Not sliced") + (why.length() == 0 ? "" : ": " + why);
    }

    /** Where a job with the printer stands, in words. */
    static String printer(PrinterTransport.State state) {
        switch (state == null ? PrinterTransport.State.FAILED : state) {
            case IDLE: return "Nothing sent";
            case RECOVERY_REQUIRED: return "Check the printer";
            case CONNECTING: return "Connecting";
            case READY: return "Ready";
            case STATUS_UNCONFIRMED: return "Not known what the printer is doing";
            case UPLOADING: return "Sending the file";
            case UPLOADED: return "File sent";
            case START_REQUESTED: return "Asked to start";
            case RUNNING: return "Printing";
            case PAUSE_REQUESTED: return "Asked to pause";
            case PAUSED: return "Paused";
            case RESUME_REQUESTED: return "Asked to go on";
            case CANCEL_REQUESTED: return "Asked to stop";
            case COMPLETED: return "Print finished";
            case CANCELLED: return "Print stopped";
            default: return "Failed";
        }
    }

    /** The same for the line on screen, which also says when Alloy has lost sight of the print. */
    static String printer(PrinterTransport.State state, String detail) {
        return printer(state) + (detail != null && detail.startsWith(BambuLanTransport.RECONNECTING) ? "  ·  reconnecting" : "");
    }

    /** The notification of a slice while it runs and at the moment it ends. */
    static String slicing(String state, boolean batch) {
        if ("RUNNING".equals(state) || "QUEUED".equals(state)) return batch ? "Slicing plates" : "Slicing model";
        if ("CANCELLED".equals(state)) return "Slicing stopped";
        JobNotice end = of(state, "", batch);
        return end == null ? "Slicing" : end.title;
    }

    private static String reason(String detail) {
        return detail == null ? "" : detail.trim().replaceFirst("^(?:(?:Batch slice|Slice) failed|The plates could not be sliced): ", "");
    }
}
