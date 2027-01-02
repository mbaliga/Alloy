package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Pure, user-facing print gate evaluation.
 *
 * The transport and durable job store remain authoritative for a live
 * transaction. This class deliberately evaluates only the prerequisites that
 * must be true before a new physical send is exposed, so the Activity can
 * explain a blocked action without probing the printer or changing state.
 */
public final class PrinterReadiness {
    public enum State { PASS, BLOCKED }

    public static final class Check {
        public final String label;
        public final State state;
        public final String detail;

        private Check(String label, State state, String detail) {
            this.label = label;
            this.state = state;
            this.detail = detail;
        }

        public boolean passed() { return state == State.PASS; }
    }

    public static final class Report {
        private final ArrayList<Check> checks;

        private Report(ArrayList<Check> checks) {
            this.checks = checks;
        }

        public List<Check> checks() {
            return Collections.unmodifiableList(checks);
        }

        public boolean canSend() {
            for (Check check : checks) if (!check.passed()) return false;
            return true;
        }

        public int passedCount() {
            int count = 0;
            for (Check check : checks) if (check.passed()) count++;
            return count;
        }

        public String summary() {
            int open = checks.size() - passedCount();
            return open == 0 ? "Everything is ready. You can send." : "Not ready to send. " + (open == 1 ? "One thing is" : open + " things are") + " missing.";
        }
    }

    private PrinterReadiness() { }

    /**
     * Evaluate a complete physical-send prerequisite set without performing
     * network I/O. Every argument is an already-validated fact from the
     * current Activity/session state.
     */
    public static Report evaluate(boolean nativeEngineIncluded,
                                  boolean nativeEngineVerified,
                                  boolean profileLoaded,
                                  boolean profileVerified,
                                  boolean sliceReady,
                                  boolean sliceVerified,
                                  boolean artifactReady,
                                  boolean printerPaired,
                                  boolean a1MiniModelConfirmed,
                                  boolean certificatePinned,
                                  boolean recoveryClear) {
        return evaluateInternal(nativeEngineIncluded, nativeEngineVerified, profileLoaded, profileVerified,
                sliceReady, sliceVerified, artifactReady, printerPaired, a1MiniModelConfirmed,
                certificatePinned, recoveryClear, true, null, false, null);
    }

    /**
     * Full physical-send evaluation. The support gate is intentionally a
     * separate input: general engine verification must not imply Bambu support
     * parity when a recipe requests automatic/tree supports.
     */
    public static Report evaluate(boolean nativeEngineIncluded,
                                  boolean nativeEngineVerified,
                                  boolean profileLoaded,
                                  boolean profileVerified,
                                  boolean sliceReady,
                                  boolean sliceVerified,
                                  boolean artifactReady,
                                  boolean printerPaired,
                                  boolean a1MiniModelConfirmed,
                                  boolean certificatePinned,
                                  boolean recoveryClear,
                                  boolean supportParityReady,
                                  String supportParityDetail) {
        return evaluate(nativeEngineIncluded, nativeEngineVerified, profileLoaded, profileVerified, sliceReady, sliceVerified, artifactReady,
                printerPaired, a1MiniModelConfirmed, certificatePinned, recoveryClear, supportParityReady, supportParityDetail, null);
    }

    /** @param otherPrinter the printer of the plate when it is not the one Alloy sends to, or null: then no connection would help */
    static Report evaluate(boolean nativeEngineIncluded, boolean nativeEngineVerified, boolean profileLoaded, boolean profileVerified,
                           boolean sliceReady, boolean sliceVerified, boolean artifactReady, boolean printerPaired, boolean a1MiniModelConfirmed,
                           boolean certificatePinned, boolean recoveryClear, boolean supportParityReady, String supportParityDetail, String otherPrinter) {
        return evaluateInternal(nativeEngineIncluded, nativeEngineVerified, profileLoaded, profileVerified,
                sliceReady, sliceVerified, artifactReady, printerPaired, a1MiniModelConfirmed,
                certificatePinned, recoveryClear, supportParityReady, supportParityDetail, true, otherPrinter);
    }

    /**
     * Evidence collection only. This report intentionally does not reuse the
     * production verification or support-parity claims: it can pass solely in
     * the separately compiled A1 Mini no-support pilot lane.
     */
    public static Report evaluateA1MiniNoSupportPilot(boolean pilotBuild,
                                                       boolean nativeEngineIncluded,
                                                       A1MiniNoSupportPilot.Verdict scope,
                                                       boolean artifactReady,
                                                       boolean printerPaired,
                                                       boolean a1MiniModelConfirmed,
                                                       boolean certificatePinned,
                                                       boolean recoveryClear) {
        ArrayList<Check> checks = new ArrayList<>();
        add(checks, "Pilot version", pilotBuild,
                pilotBuild ? "Made for the controlled pilot only"
                        : "This version is not made for the pilot");
        add(checks, "Slicing engine", nativeEngineIncluded,
                nativeEngineIncluded ? "Here, for the pilot only" : "The full engine is not in this version");
        boolean scoped = scope != null && scope.allowed;
        add(checks, "Pilot job", scoped,
                scope == null ? "Open one of the pilot models from the Library" : scope.detail);
        add(checks, "Supports", scoped,
                scoped ? "Off, as the pilot needs" : "Turn supports off for the pilot");
        add(checks, "Sliced file", artifactReady, artifactReady
                ? "Checked and ready"
                : "Slice the pilot model first");
        add(checks, "Printer", printerPaired, printerPaired
                ? "Connected" : "Connect an A1 mini");
        add(checks, "Model of the printer", a1MiniModelConfirmed, a1MiniModelConfirmed
                ? "A1 mini" : "Its model code has to be N1, the A1 mini");
        add(checks, "Certificate", certificatePinned, certificatePinned
                ? "Saved on this phone" : "Read and save the printer's fingerprint");
        add(checks, "Last job", recoveryClear, recoveryClear
                ? "Nothing left open" : "Look at the last job first: the printer never said how it ended");
        return new Report(checks);
    }

    private static Report evaluateInternal(boolean nativeEngineIncluded,
                                           boolean nativeEngineVerified,
                                           boolean profileLoaded,
                                           boolean profileVerified,
                                           boolean sliceReady,
                                           boolean sliceVerified,
                                           boolean artifactReady,
                                           boolean printerPaired,
                                           boolean a1MiniModelConfirmed,
                                           boolean certificatePinned,
                                           boolean recoveryClear,
                                           boolean supportParityReady,
                                           String supportParityDetail,
                                           boolean includeSupportParityCheck,
                                           String otherPrinter) {
        ArrayList<Check> checks = new ArrayList<>();
        add(checks, "Slicing engine", nativeEngineIncluded && nativeEngineVerified,
                nativeEngineIncluded
                        ? (nativeEngineVerified ? "Approved for printing" : "Here, but not approved for printing")
                        : "The full engine is not in this version");
        add(checks, "Printer profile", profileLoaded && profileVerified,
                profileLoaded
                        ? (profileVerified ? "Approved for printing" : "Not approved for printing")
                        : "None is open");
        add(checks, "Slice", sliceReady && sliceVerified,
                sliceReady
                        ? (sliceVerified ? "Approved for printing" : "Made by an engine that is not approved for printing")
                        : "Slice a model first");
        if (includeSupportParityCheck) {
        add(checks, "Supports", supportParityReady,
                    supportParityDetail == null || supportParityDetail.trim().length() == 0
                            ? (supportParityReady ? "Checked" : "Not checked for printing yet")
                            : supportParityDetail);
        }
        add(checks, "Sliced file", artifactReady, artifactReady
                ? "Checked and ready"
                : "Not ready yet");
        if (otherPrinter != null) add(checks, "Printer", false, "Alloy cannot send to the " + otherPrinter + " yet");
        else {
            add(checks, "Printer", printerPaired, printerPaired ? "Connected" : "Connect an A1 mini");
            add(checks, "Model of the printer", a1MiniModelConfirmed, a1MiniModelConfirmed ? "A1 mini" : "Its model code has to be N1, the A1 mini");
            add(checks, "Certificate", certificatePinned, certificatePinned ? "Saved on this phone" : "Read and save the printer's fingerprint");
        }
        add(checks, "Last job", recoveryClear, recoveryClear
                ? "Nothing left open"
                : "Look at the last job first: the printer never said how it ended");
        return new Report(checks);
    }

    private static void add(ArrayList<Check> checks, String label, boolean passed, String detail) {
        checks.add(new Check(label, passed ? State.PASS : State.BLOCKED, detail));
    }
}
