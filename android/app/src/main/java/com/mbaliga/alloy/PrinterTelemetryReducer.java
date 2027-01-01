package com.mbaliga.alloy;

/**
 * Pure state transition for a single paired Bambu print session.
 *
 * The network transport owns sockets and deadlines; this class owns only the
 * evidence rules for a telemetry packet. Keeping the transition pure makes a
 * recorded or synthetic printer transcript replayable in tests without
 * treating that transcript as physical A1 Mini validation.
 */
final class PrinterTelemetryReducer {
    enum ControlRequest { NONE, PAUSE, RESUME }

    enum Event {
        IGNORE,
        RUNNING,
        PAUSED,
        RESUMED,
        COMPLETED,
        CANCELLED,
        FAILED
    }

    static final class Decision {
        final Event event;
        final boolean accepted;
        final boolean running;
        final boolean paused;
        final boolean matchingJobSeen;
        final ControlRequest controlRequest;

        private Decision(Event event, boolean accepted, boolean running, boolean paused,
                         boolean matchingJobSeen, ControlRequest controlRequest) {
            this.event = event;
            this.accepted = accepted;
            this.running = running;
            this.paused = paused;
            this.matchingJobSeen = matchingJobSeen;
            this.controlRequest = controlRequest;
        }
    }

    private PrinterTelemetryReducer() { }

    /**
     * Apply exactly one report to the current session evidence. A pause, a resume or an end may also
     * be made at the printer, or by the printer itself, so none of them needs to have been asked for.
     */
    static Decision observe(String remoteName, String payload, boolean accepted,
                            boolean running, boolean paused, boolean matchingJobSeen,
                            boolean cancelRequested, ControlRequest controlRequest) {
        boolean valid = BambuLanTransport.telemetrySummary(payload).length() > 0;
        if (!valid) return decision(Event.IGNORE, accepted, running, paused, matchingJobSeen, controlRequest);

        boolean mentionsJob = BambuLanTransport.telemetryMentionsJob(payload, remoteName);
        boolean nextMatchingJobSeen = matchingJobSeen || mentionsJob;
        if (cancelRequested && BambuLanTransport.telemetryConfirmsCancellation(
                payload, remoteName, accepted, nextMatchingJobSeen)) {
            return decision(Event.CANCELLED, accepted, running, paused, nextMatchingJobSeen, ControlRequest.NONE);
        }
        // A finished print says so and a broken one too: older firmware is simply idle after a stop at the printer.
        if (running && nextMatchingJobSeen && BambuLanTransport.telemetryHasState(payload, "idle"))
            return decision(Event.CANCELLED, accepted, running, paused, nextMatchingJobSeen, ControlRequest.NONE);
        if (!mentionsJob) return decision(Event.IGNORE, accepted, running, paused, nextMatchingJobSeen, controlRequest);

        if (BambuLanTransport.telemetryHasState(payload, "failed", "error", "cancelled")) {
            // Until the printer takes the job up, this is how the last print of the same file ended.
            if (!accepted) return decision(Event.IGNORE, false, running, paused, nextMatchingJobSeen, controlRequest);
            if (BambuLanTransport.telemetryHasState(payload, "cancelled"))
                return decision(Event.CANCELLED, accepted, running, paused, nextMatchingJobSeen, ControlRequest.NONE);
            return decision(Event.FAILED, accepted, running, paused, nextMatchingJobSeen, ControlRequest.NONE);
        }
        if (BambuLanTransport.telemetryHasState(payload, "finish", "finished", "completed")) {
            return accepted
                    ? decision(Event.COMPLETED, true, running, paused, nextMatchingJobSeen, ControlRequest.NONE)
                    : decision(Event.IGNORE, accepted, running, paused, nextMatchingJobSeen, controlRequest);
        }
        if (BambuLanTransport.telemetryHasState(payload, "pause", "paused")) {
            boolean answered = controlRequest == ControlRequest.PAUSE;
            // Once the user has asked for a stop, only the stop is news.
            boolean news = answered || !paused && !cancelRequested;
            return decision(news ? Event.PAUSED : Event.IGNORE, true, running, true, nextMatchingJobSeen,
                    answered ? ControlRequest.NONE : controlRequest);
        }
        if (BambuLanTransport.telemetryHasState(payload, "prepare", "running")) {
            boolean answered = controlRequest == ControlRequest.RESUME;
            if (answered || paused)
                return decision(answered || !cancelRequested ? Event.RESUMED : Event.IGNORE, true, true, false,
                        nextMatchingJobSeen, answered ? ControlRequest.NONE : controlRequest);
            boolean nowRunning = running || BambuLanTransport.telemetryHasState(payload, "running");
            return decision(nowRunning && !running ? Event.RUNNING : Event.IGNORE,
                    true, nowRunning, false, nextMatchingJobSeen, controlRequest);
        }
        return decision(Event.IGNORE, accepted, running, paused, nextMatchingJobSeen, controlRequest);
    }

    private static Decision decision(Event event, boolean accepted, boolean running, boolean paused,
                                     boolean matchingJobSeen, ControlRequest controlRequest) {
        return new Decision(event, accepted, running, paused, matchingJobSeen,
                controlRequest == null ? ControlRequest.NONE : controlRequest);
    }
}
