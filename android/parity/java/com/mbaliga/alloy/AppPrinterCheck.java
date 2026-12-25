package com.mbaliga.alloy;

import java.io.File;
import java.lang.reflect.Method;

/** What the app makes of a printer's reports. test_app_files.py runs these one by one. */
public final class AppPrinterCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppPrinterCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    private static final String JOB = "box.gcode.3mf";

    /** Follows a print through the printer's reports, as the connection does. */
    private static final class Print {
        String known = "";
        boolean accepted, running, matching, cancel;
        PrinterTelemetryReducer.ControlRequest request = PrinterTelemetryReducer.ControlRequest.NONE;

        PrinterTelemetryReducer.Event report(String fields) {
            known = BambuLanTransport.mergedTelemetry(known, "{\"print\":{" + fields.replace('\'', '"') + "}}");
            PrinterTelemetryReducer.Decision next = PrinterTelemetryReducer.observe(JOB, known, accepted, running, matching, cancel, request);
            accepted = next.accepted; running = next.running; matching = next.matchingJobSeen; request = next.controlRequest;
            return next.event;
        }

        void expect(PrinterTelemetryReducer.Event event, String fields) {
            PrinterTelemetryReducer.Event seen = report(fields);
            require(seen == event, fields + " gives " + seen + ", not " + event);
        }
    }

    static void reportsThatNameOnlyWhatChangedAreUnderstood() throws Exception {
        Print print = new Print();
        print.expect(PrinterTelemetryReducer.Event.IGNORE, "'gcode_state':'FINISH','subtask_name':'earlier','nozzle_temper':24,'mc_percent':100");
        print.expect(PrinterTelemetryReducer.Event.IGNORE, "'subtask_name':'box'");
        print.expect(PrinterTelemetryReducer.Event.IGNORE, "'gcode_state':'PREPARE'");
        print.expect(PrinterTelemetryReducer.Event.IGNORE, "'nozzle_temper':180.5");
        print.expect(PrinterTelemetryReducer.Event.RUNNING, "'gcode_state':'RUNNING'");
        print.expect(PrinterTelemetryReducer.Event.IGNORE, "'mc_percent':42,'mc_remaining_time':95");
        String summary = BambuLanTransport.telemetrySummary(print.known);
        require(summary.contains("RUNNING") && summary.contains("42%") && summary.contains("180.5") && summary.contains("1 h 35 min"), summary);
        print.request = PrinterTelemetryReducer.ControlRequest.PAUSE;
        print.expect(PrinterTelemetryReducer.Event.IGNORE, "'bed_temper':60");
        print.expect(PrinterTelemetryReducer.Event.PAUSED, "'gcode_state':'PAUSE'");
        print.request = PrinterTelemetryReducer.ControlRequest.RESUME;
        print.expect(PrinterTelemetryReducer.Event.RESUMED, "'gcode_state':'RUNNING'");
        print.expect(PrinterTelemetryReducer.Event.COMPLETED, "'gcode_state':'FINISH'");
        require(BambuLanTransport.telemetryBlocksNewStart(BambuLanTransport.mergedTelemetry("{\"print\":{\"gcode_state\":\"RUNNING\"}}", "{\"print\":{\"bed_temper\":60}}")), "busy");
    }

    static void aStoppedPrintIsCancelledNotFailed() throws Exception {
        for (String end : new String[]{"FAILED", "IDLE", "CANCELLED"}) {
            Print print = new Print();
            print.expect(PrinterTelemetryReducer.Event.RUNNING, "'gcode_state':'RUNNING','subtask_name':'box'");
            print.cancel = true;
            print.expect(PrinterTelemetryReducer.Event.IGNORE, "'mc_percent':12");
            print.expect(PrinterTelemetryReducer.Event.CANCELLED, "'gcode_state':'" + end + "'");
        }
        Print broken = new Print();
        broken.expect(PrinterTelemetryReducer.Event.RUNNING, "'gcode_state':'RUNNING','subtask_name':'box'");
        broken.expect(PrinterTelemetryReducer.Event.FAILED, "'gcode_state':'FAILED'");
    }

    static void theEndOfAnEarlierPrintOfTheSameFileIsNotThisOne() throws Exception {
        Print print = new Print();
        print.expect(PrinterTelemetryReducer.Event.IGNORE, "'gcode_state':'FAILED','subtask_name':'box'");
        print.expect(PrinterTelemetryReducer.Event.IGNORE, "'nozzle_temper':80");
        print.expect(PrinterTelemetryReducer.Event.RUNNING, "'gcode_state':'RUNNING'");
    }

    static void aPrintMayEndWhileAPauseIsAskedFor() throws Exception {
        Method allowed = PrinterJobStore.class.getDeclaredMethod("canTransition", PrinterTransport.State.class, PrinterTransport.State.class);
        allowed.setAccessible(true);
        for (PrinterTransport.State from : new PrinterTransport.State[]{PrinterTransport.State.PAUSE_REQUESTED, PrinterTransport.State.RESUME_REQUESTED})
            for (PrinterTransport.State to : new PrinterTransport.State[]{PrinterTransport.State.COMPLETED, PrinterTransport.State.CANCELLED, PrinterTransport.State.FAILED})
                require((Boolean) allowed.invoke(null, from, to), from + " to " + to);
        require(!(Boolean) allowed.invoke(null, PrinterTransport.State.PAUSE_REQUESTED, PrinterTransport.State.UPLOADING), "back to the start");
    }

    static void aWholeReportIsAskedFor() throws Exception {
        require(BambuLanTransport.fullReportPayload().contains("\"pushall\""), BambuLanTransport.fullReportPayload());
        String source = new String(java.nio.file.Files.readAllBytes(new File("app/src/main/java/com/mbaliga/alloy/BambuLanTransport.java").toPath()), "UTF-8");
        int asked = source.split("fullReportPayload\\(\\)\\);", -1).length - 1, subscribed = source.split("ession\\.subscribe\\(", -1).length - 1;
        require(asked == subscribed && asked == 3, asked + " requests after " + subscribed + " subscriptions");
    }
}
