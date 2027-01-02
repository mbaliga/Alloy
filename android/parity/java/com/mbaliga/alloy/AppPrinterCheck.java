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
        boolean accepted, running, paused, matching, cancel;
        PrinterTelemetryReducer.ControlRequest request = PrinterTelemetryReducer.ControlRequest.NONE;

        PrinterTelemetryReducer.Event report(String fields) {
            known = BambuLanTransport.mergedTelemetry(known, "{\"print\":{" + fields.replace('\'', '"') + "}}");
            PrinterTelemetryReducer.Decision next = PrinterTelemetryReducer.observe(JOB, known, accepted, running, paused, matching, cancel, request);
            accepted = next.accepted; running = next.running; paused = next.paused; matching = next.matchingJobSeen; request = next.controlRequest;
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

    private static final PrinterTelemetryReducer.Event IGNORE = PrinterTelemetryReducer.Event.IGNORE, RUNNING = PrinterTelemetryReducer.Event.RUNNING,
            PAUSED = PrinterTelemetryReducer.Event.PAUSED, RESUMED = PrinterTelemetryReducer.Event.RESUMED, CANCELLED = PrinterTelemetryReducer.Event.CANCELLED;

    static void whatIsDoneAtThePrinterIsSeen() throws Exception {
        Print print = new Print();
        print.expect(RUNNING, "'gcode_state':'RUNNING','subtask_name':'box'");
        // Someone pauses it there, or the filament runs out.
        print.expect(PAUSED, "'gcode_state':'PAUSE'");
        print.expect(IGNORE, "'nozzle_temper':140");
        print.expect(RESUMED, "'gcode_state':'RUNNING'");
        print.expect(IGNORE, "'mc_percent':50");
        print.expect(PAUSED, "'gcode_state':'PAUSE'");
        // Asked to go on from here, it goes on once.
        print.request = PrinterTelemetryReducer.ControlRequest.RESUME;
        print.expect(IGNORE, "'nozzle_temper':150");
        print.expect(RESUMED, "'gcode_state':'RUNNING'");
        print.expect(IGNORE, "'mc_percent':51");
        // After a stop was asked for, only the stop is news.
        print.cancel = true;
        print.expect(IGNORE, "'gcode_state':'PAUSE'");
        print.expect(IGNORE, "'gcode_state':'RUNNING'");
        print.expect(CANCELLED, "'gcode_state':'FAILED'");
        // A pause while the printer still gets ready.
        Print early = new Print();
        early.expect(IGNORE, "'gcode_state':'PREPARE','subtask_name':'box'");
        early.expect(PAUSED, "'gcode_state':'PAUSE'");
        early.expect(RESUMED, "'gcode_state':'RUNNING'");
        early.expect(PrinterTelemetryReducer.Event.COMPLETED, "'gcode_state':'FINISH'");
        // Older firmware is simply idle after a stop, with or without the name of the print.
        for (String end : new String[]{"'gcode_state':'IDLE'", "'gcode_state':'IDLE','subtask_name':''"}) {
            Print stopped = new Print();
            stopped.expect(RUNNING, "'gcode_state':'RUNNING','subtask_name':'box'");
            stopped.expect(CANCELLED, end);
        }
        Print waiting = new Print();
        waiting.expect(IGNORE, "'gcode_state':'IDLE','subtask_name':'box'");
        waiting.expect(IGNORE, "'gcode_state':'PREPARE'");
    }

    static void aPrintKeepsUpWithThePrinter() throws Exception {
        Method allowed = PrinterJobStore.class.getDeclaredMethod("canTransition", PrinterTransport.State.class, PrinterTransport.State.class);
        allowed.setAccessible(true);
        for (String may : new String[]{"START_REQUESTED PAUSED", "RUNNING PAUSED", "PAUSED RUNNING"})
            require((Boolean) allowed.invoke(null, PrinterTransport.State.valueOf(may.split(" ")[0]), PrinterTransport.State.valueOf(may.split(" ")[1])), may);
        for (String never : new String[]{"CANCEL_REQUESTED RUNNING", "CANCEL_REQUESTED PAUSED", "RECOVERY_REQUIRED RUNNING", "RECOVERY_REQUIRED PAUSED", "COMPLETED PAUSED",
                "RUNNING CONNECTING", "RUNNING START_REQUESTED", "PAUSED START_REQUESTED"})
            require(!(Boolean) allowed.invoke(null, PrinterTransport.State.valueOf(never.split(" ")[0]), PrinterTransport.State.valueOf(never.split(" ")[1])), never);
    }

    static void aWholeReportIsAskedFor() throws Exception {
        require(BambuLanTransport.fullReportPayload().contains("\"pushall\""), BambuLanTransport.fullReportPayload());
        String source = new String(java.nio.file.Files.readAllBytes(new File("app/src/main/java/com/mbaliga/alloy/BambuLanTransport.java").toPath()), "UTF-8");
        int asked = source.split("fullReportPayload\\(\\)\\);", -1).length - 1, subscribed = source.split("ession\\.subscribe\\(", -1).length - 1;
        require(asked == subscribed && asked == 3, asked + " requests after " + subscribed + " subscriptions");
    }

    // ---- starting a print

    /** A printer on this computer, without encryption: it takes the connection and writes down what it is told to do. */
    private static final class Printer extends javax.net.ssl.SSLSocketFactory implements java.io.Closeable {
        final java.net.ServerSocket door = new java.net.ServerSocket(0, 5, java.net.InetAddress.getLoopbackAddress());
        final java.util.List<String> told = java.util.Collections.synchronizedList(new java.util.ArrayList<>());
        final java.util.concurrent.CountDownLatch asked = new java.util.concurrent.CountDownLatch(1);

        /** @param answer what it reports of itself once it was asked, {@code after} that long, or null for nothing */
        Printer(String answer, long after) throws Exception {
            Thread thread = new Thread(() -> {
                try (java.net.Socket line = door.accept()) {
                    java.io.DataInputStream in = new java.io.DataInputStream(line.getInputStream());
                    java.io.OutputStream out = line.getOutputStream();
                    while (true) {
                        int type = in.readUnsignedByte() >> 4, length = 0, digit, shift = 0;
                        do { digit = in.readUnsignedByte(); length |= (digit & 127) << shift; shift += 7; } while (digit > 127);
                        byte[] body = new byte[length];
                        in.readFully(body);
                        if (type == 1) out.write(new byte[]{0x20, 2, 0, 0});
                        if (type == 8) out.write(new byte[]{(byte) 0x90, 3, body[0], body[1], 0});
                        if (type != 3) continue;
                        String payload = new String(body, "UTF-8");
                        if (!payload.contains("pushall")) { told.add(payload); continue; }
                        asked.countDown();
                        if (answer == null) continue;
                        Thread.sleep(after);
                        byte[] report = ("\0\1r" + answer.replace('\'', '"')).getBytes("UTF-8");
                        out.write(new byte[]{0x30, (byte) report.length});
                        out.write(report);
                    }
                } catch (Exception over) { }
            });
            thread.setDaemon(true);
            thread.start();
        }

        @Override public void close() throws java.io.IOException { door.close(); }
        @Override public String[] getDefaultCipherSuites() { return new String[0]; }
        @Override public String[] getSupportedCipherSuites() { return new String[0]; }
        @Override public java.net.Socket createSocket() { return new Open(); }
        @Override public java.net.Socket createSocket(String host, int port) { throw new IllegalStateException(); }
        @Override public java.net.Socket createSocket(String host, int port, java.net.InetAddress from, int own) { throw new IllegalStateException(); }
        @Override public java.net.Socket createSocket(java.net.InetAddress host, int port) { throw new IllegalStateException(); }
        @Override public java.net.Socket createSocket(java.net.InetAddress host, int port, java.net.InetAddress from, int own) { throw new IllegalStateException(); }
        @Override public java.net.Socket createSocket(java.net.Socket line, String host, int port, boolean close) { throw new IllegalStateException(); }
    }

    /** A connection that calls itself secure and is not. */
    private static class Open extends javax.net.ssl.SSLSocket {
        @Override public String[] getSupportedCipherSuites() { return new String[0]; }
        @Override public String[] getEnabledCipherSuites() { return new String[0]; }
        @Override public void setEnabledCipherSuites(String[] suites) { }
        @Override public String[] getSupportedProtocols() { return new String[0]; }
        @Override public String[] getEnabledProtocols() { return new String[0]; }
        @Override public void setEnabledProtocols(String[] protocols) { }
        @Override public javax.net.ssl.SSLSession getSession() { return null; }
        @Override public void addHandshakeCompletedListener(javax.net.ssl.HandshakeCompletedListener listener) { }
        @Override public void removeHandshakeCompletedListener(javax.net.ssl.HandshakeCompletedListener listener) { }
        @Override public void startHandshake() { }
        @Override public void setUseClientMode(boolean mode) { }
        @Override public boolean getUseClientMode() { return true; }
        @Override public void setNeedClientAuth(boolean need) { }
        @Override public boolean getNeedClientAuth() { return false; }
        @Override public void setWantClientAuth(boolean want) { }
        @Override public boolean getWantClientAuth() { return false; }
        @Override public void setEnableSessionCreation(boolean flag) { }
        @Override public boolean getEnableSessionCreation() { return true; }
    }

    /** What a print ends as, and what the printer was told, when this is done as soon as the printer has been asked how it is. */
    private static String started(Printer printer, java.util.function.Consumer<BambuLanTransport> meanwhile) throws Exception {
        PrinterCredentialStore.Credentials pairing = new PrinterCredentialStore.Credentials("A1 mini", "127.0.0.1", "01S00TEST", "12345678");
        PrinterTransport.PrinterTarget target = new PrinterTransport.PrinterTarget(pairing.name, pairing.host, pairing.serial);
        java.util.concurrent.LinkedBlockingQueue<PrinterTransport.State> heard = new java.util.concurrent.LinkedBlockingQueue<>();
        try (Printer open = printer; BambuLanTransport transport = new BambuLanTransport(pairing, printer, 1, printer.door.getLocalPort(), false)) {
            transport.startPrint(target, "/" + JOB, new PrinterTransport.PrintOptions(false, true, false, true), (state, detail) -> heard.add(state));
            require(printer.asked.await(5, java.util.concurrent.TimeUnit.SECONDS), "the printer was not asked how it is");
            meanwhile.accept(transport);
            PrinterTransport.State last = null, next;
            while ((next = heard.poll(6, java.util.concurrent.TimeUnit.SECONDS)) != null) {
                last = next;
                if (next == PrinterTransport.State.START_REQUESTED || next == PrinterTransport.State.CANCELLED || next == PrinterTransport.State.FAILED) break;
            }
            Thread.sleep(200);
            return last + " " + (printer.told.isEmpty() ? "nothing" : printer.told.get(0).contains("project_file") ? "print" : printer.told.get(0));
        }
    }

    static void aPrinterThatSaysLateThatItIsBusyIsNotToldToPrint() throws Exception {
        String busy = "{'print':{'gcode_state':'RUNNING','subtask_name':'another'}}";
        require(started(new Printer(busy, 0), transport -> { }).equals("FAILED nothing"), "busy at once");
        String late = started(new Printer(busy, 1_600), transport -> { });
        require(late.equals("FAILED nothing"), "busy after a second and a half: " + late);
        String quiet = started(new Printer(null, 0), transport -> { });
        require(quiet.equals("START_REQUESTED print"), "one that says nothing: " + quiet);
    }

    static void aPrintStoppedBeforeItIsStartedNeverStarts() throws Exception {
        PrinterTransport.PrinterTarget target = new PrinterTransport.PrinterTarget("A1 mini", "127.0.0.1", "01S00TEST");
        java.util.ArrayList<PrinterTransport.State> answers = new java.util.ArrayList<>();
        String stopped = started(new Printer(null, 0), transport -> transport.cancel(target, (state, detail) -> answers.add(state)));
        require(stopped.equals("CANCELLED nothing") && answers.toString().equals("[CANCEL_REQUESTED]"), "stopped: " + stopped + " " + answers);
        String closed = started(new Printer("{'print':{'gcode_state':'IDLE'}}", 700), transport -> transport.close());
        require(closed.endsWith(" nothing"), "closed: " + closed);
        String paused = started(new Printer(null, 0), transport -> transport.pause(target, (state, detail) -> answers.add(state)));
        require(paused.equals("START_REQUESTED print") && answers.get(1) == PrinterTransport.State.FAILED, "paused: " + paused + " " + answers);
    }

    // ---- watching a print

    /** Connections without encryption, to servers on this computer. */
    private static class Plain extends javax.net.ssl.SSLSocketFactory {
        @Override public String[] getDefaultCipherSuites() { return new String[0]; }
        @Override public String[] getSupportedCipherSuites() { return new String[0]; }
        @Override public java.net.Socket createSocket() { return new Open(); }
        @Override public java.net.Socket createSocket(String host, int port) throws java.io.IOException {
            java.net.Socket line = createSocket();
            line.connect(new java.net.InetSocketAddress(host, port));
            return line;
        }
        @Override public java.net.Socket createSocket(String host, int port, java.net.InetAddress from, int own) { throw new IllegalStateException(); }
        @Override public java.net.Socket createSocket(java.net.InetAddress host, int port) { throw new IllegalStateException(); }
        @Override public java.net.Socket createSocket(java.net.InetAddress host, int port, java.net.InetAddress from, int own) { throw new IllegalStateException(); }
        @Override public java.net.Socket createSocket(java.net.Socket line, String host, int port, boolean close) { throw new IllegalStateException(); }
    }

    /** A printer that can be lost and found again. It answers each request for a report with how it is just then. */
    private static final class Busy implements java.io.Closeable {
        final java.net.ServerSocket door = new java.net.ServerSocket(0, 5, java.net.InetAddress.getLoopbackAddress());
        final java.util.List<String> told = java.util.Collections.synchronizedList(new java.util.ArrayList<>());
        volatile String report = "'gcode_state':'IDLE'";
        volatile long confirmsAfter;
        volatile boolean away;
        volatile java.net.Socket line;

        Busy() throws Exception {
            Thread thread = new Thread(() -> {
                while (!door.isClosed()) try (java.net.Socket next = door.accept()) {
                    if (away) continue;
                    line = next;
                    java.io.DataInputStream in = new java.io.DataInputStream(next.getInputStream());
                    java.io.OutputStream out = next.getOutputStream();
                    while (true) {
                        int type = in.readUnsignedByte() >> 4, length = 0, digit, shift = 0;
                        do { digit = in.readUnsignedByte(); length |= (digit & 127) << shift; shift += 7; } while (digit > 127);
                        byte[] body = new byte[length];
                        in.readFully(body);
                        if (type == 1) out.write(new byte[]{0x20, 2, 0, 0});
                        if (type == 8) {
                            Thread.sleep(confirmsAfter);
                            out.write(new byte[]{(byte) 0x90, 3, body[0], body[1], 0});
                        }
                        if (type != 3) continue;
                        String payload = new String(body, "UTF-8");
                        if (!payload.contains("pushall")) told.add(payload.contains("project_file") ? "print" : payload.replaceAll(".*\"command\":\"(\\w+)\".*", "$1"));
                        else say(report);
                    }
                } catch (Exception gone) { }
            });
            thread.setDaemon(true);
            thread.start();
        }

        /** Reports this, and from then on also when asked. */
        void say(String fields) throws java.io.IOException {
            report = fields;
            byte[] message = ("\0\1r{\"print\":{" + fields.replace('\'', '"') + "}}").getBytes("UTF-8");
            java.io.ByteArrayOutputStream all = new java.io.ByteArrayOutputStream();
            all.write(0x30);
            if (message.length > 127) all.write(message.length % 128 | 128);
            all.write(message.length > 127 ? message.length / 128 : message.length);
            all.write(message);
            line.getOutputStream().write(all.toByteArray());
        }

        void leave() throws java.io.IOException { away = true; line.close(); }
        @Override public void close() throws java.io.IOException { door.close(); if (line != null) line.close(); }
    }

    /** A print on that printer, and all that was heard of it. */
    private static final class Watch implements java.io.Closeable {
        final Busy printer = new Busy();
        final PrinterCredentialStore.Credentials pairing = new PrinterCredentialStore.Credentials("A1 mini", "127.0.0.1", "01S00TEST", "12345678");
        final PrinterTransport.PrinterTarget target = new PrinterTransport.PrinterTarget(pairing.name, pairing.host, pairing.serial);
        final BambuLanTransport transport = new BambuLanTransport(pairing, new Plain(), 1, printer.door.getLocalPort(), false);
        final java.util.concurrent.LinkedBlockingQueue<String> heard = new java.util.concurrent.LinkedBlockingQueue<>();
        final java.util.ArrayList<String> all = new java.util.ArrayList<>();

        Watch() throws Exception { }

        Watch printing() throws Exception {
            transport.startPrint(target, "/" + JOB, new PrinterTransport.PrintOptions(false, true, false, true), (state, detail) -> heard.add(state + " " + detail));
            until("START_REQUESTED");
            printer.say("'gcode_state':'RUNNING','subtask_name':'box'");
            until("RUNNING");
            return this;
        }

        String until(String state) throws Exception {
            String next;
            while ((next = heard.poll(15, java.util.concurrent.TimeUnit.SECONDS)) != null) {
                all.add(next);
                if (next.startsWith(state + " ")) return next;
                require(!next.startsWith("RECOVERY_REQUIRED") && !next.startsWith("FAILED"), "waiting for " + state + ": " + all);
            }
            throw new AssertionError(state + " does not come: " + all);
        }

        @Override public void close() throws java.io.IOException { transport.close(); printer.close(); }
    }

    static void aPauseAtThePrinterReachesTheScreen() throws Exception {
        try (Watch watch = new Watch().printing()) {
            watch.printer.say("'gcode_state':'PAUSE'");
            require(watch.until("PAUSED").contains("at the printer"), watch.all.toString());
            watch.printer.say("'gcode_state':'RUNNING'");
            watch.until("RUNNING");
            watch.printer.say("'gcode_state':'IDLE'");
            require(watch.until("CANCELLED").contains("stopped at the printer"), watch.all.toString());
            require(watch.printer.told.toString().equals("[print]"), watch.printer.told.toString());
        }
    }

    static void aPrinterMayTakeSecondsToConfirm() throws Exception {
        try (Watch watch = new Watch()) {
            watch.printer.confirmsAfter = 1_800;
            watch.transport.readStatus(watch.target, (state, detail) -> watch.heard.add(state + " " + detail));
            require(watch.until("READY").contains("IDLE"), watch.all.toString());
        }
    }

    static void aLostConnectionIsLookedForAndNothingIsSentTwice() throws Exception {
        try (Watch watch = new Watch().printing()) {
            watch.printer.leave();
            String first = watch.until("CONNECTING");
            require(first.contains("reconnecting (try 1)") && JobNotice.printer(PrinterTransport.State.RUNNING, first.substring(11)).endsWith("reconnecting"), first);
            // What is tapped now goes nowhere, and is not kept for later either.
            java.util.ArrayList<String> answers = new java.util.ArrayList<>();
            watch.transport.pause(watch.target, (state, detail) -> answers.add(state + " " + detail));
            watch.transport.cancel(watch.target, (state, detail) -> answers.add(state + " " + detail));
            require(watch.transport.isOutOfReach(watch.target) && answers.size() == 2, answers.toString());
            for (String answer : answers) require(answer.equals("FAILED " + BambuLanTransport.OUT_OF_REACH), answer);
            Thread.sleep(4_500);
            watch.printer.report = "'gcode_state':'RUNNING','subtask_name':'box','mc_percent':40";
            watch.printer.away = false;
            require(watch.until("RUNNING").contains("is back") && !watch.transport.isOutOfReach(watch.target), watch.all.toString());
            // One line for each try, and pauses that grow: half a second, one, two, four.
            java.util.List<String> tries = new java.util.ArrayList<>(watch.all);
            tries.removeIf(line -> !line.startsWith("CONNECTING No"));
            for (int i = 0; i < tries.size(); i++) require(tries.get(i).contains("(try " + (i + 1) + ")"), tries.toString());
            require(tries.size() >= 3 && tries.size() <= 5, tries.toString());
            // The next outage starts counting again. A pause made meanwhile is seen.
            watch.printer.report = "'gcode_state':'PAUSE','subtask_name':'box'";
            watch.printer.line.close();
            require(watch.until("CONNECTING").contains("(try 1)"), watch.all.toString());
            watch.until("PAUSED");
            // So is an end.
            watch.printer.report = "'gcode_state':'FINISH','subtask_name':'box'";
            watch.printer.line.close();
            watch.until("COMPLETED");
            require(watch.printer.told.toString().equals("[print]"), "told more than once: " + watch.printer.told);
        }
    }

    static void aCommandThatWasSentIsNotSentAgainAfterAnOutage() throws Exception {
        try (Watch watch = new Watch().printing()) {
            watch.transport.pause(watch.target, (state, detail) -> watch.heard.add(state + " " + detail));
            watch.until("PAUSE_REQUESTED");
            Thread.sleep(200);
            watch.printer.line.close();
            watch.until("CONNECTING");
            require(watch.until("PAUSE_REQUESTED").contains("is back"), watch.all.toString());
            watch.printer.say("'gcode_state':'PAUSE'");
            require(watch.until("PAUSED").contains("confirmed"), watch.all.toString());
            require(watch.printer.told.toString().equals("[print, pause]"), watch.printer.told.toString());
        }
    }

    static void aPrinterThatStaysAwayOrPrintsSomethingElseIsForTheUser() throws Exception {
        try (Watch watch = new Watch().printing()) {
            watch.transport.reconnectForMs = 1_200;
            watch.printer.leave();
            watch.until("CONNECTING");
            require(watch.until("RECOVERY_REQUIRED").contains("did not come back"), watch.all.toString());
        }
        for (String now : new String[]{"'gcode_state':'RUNNING','subtask_name':'another'", "'gcode_state':'IDLE'"}) try (Watch watch = new Watch().printing()) {
            watch.printer.report = now;
            watch.printer.line.close();
            require(watch.until("RECOVERY_REQUIRED").contains("no longer on it"), watch.all.toString());
            require(watch.printer.told.toString().equals("[print]"), watch.printer.told.toString());
        }
    }

    // ---- sending the file

    /** Takes one file, as an FTP server does, and says what came. */
    private static final class Shelf implements java.io.Closeable {
        final java.net.ServerSocket door = new java.net.ServerSocket(0, 5, java.net.InetAddress.getLoopbackAddress());
        final java.net.ServerSocket files = new java.net.ServerSocket(0, 5, java.net.InetAddress.getLoopbackAddress());
        final java.util.List<String> order = java.util.Collections.synchronizedList(new java.util.ArrayList<>());
        volatile long got = -1;

        /** @param tls encrypts when given, and {@code early} shakes hands on the file's connection before STOR is read */
        Shelf(javax.net.ssl.SSLContext tls, boolean early, String answer) throws Exception {
            Thread thread = new Thread(() -> {
                while (!door.isClosed()) try (java.net.Socket line = secure(tls, door.accept())) {
                    java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(line.getInputStream(), "UTF-8"));
                    java.io.PrintStream out = new java.io.PrintStream(line.getOutputStream(), true, "UTF-8");
                    out.print("220 ready\r\n");
                    java.net.Socket file = null;
                    String command;
                    while ((command = in.readLine()) != null) {
                        if (command.equals("PASV")) {
                            out.print("227 Passive (127,0,0,1," + files.getLocalPort() / 256 + "," + files.getLocalPort() % 256 + ")\r\n");
                            if (early) { file = secure(tls, files.accept()); order.add("handshake"); }
                        } else if (command.startsWith("STOR ")) {
                            order.add("STOR");
                            if (!answer.startsWith("1")) { out.print(answer + "\r\n"); continue; }
                            java.net.Socket raw = file == null ? files.accept() : null;
                            // In two pieces, as a slow network may bring it.
                            out.print(answer.substring(0, 5)); out.flush();
                            Thread.sleep(100);
                            out.print(answer.substring(5) + "\r\n");
                            if (raw != null) { file = secure(tls, raw); order.add("handshake"); }
                            got = file.getInputStream().readAllBytes().length;
                            file.close();
                            out.print("226 stored\r\n");
                        } else out.print(command.startsWith("SIZE ") ? "213 " + got + "\r\n" : "200 fine\r\n");
                    }
                } catch (Exception gone) { if (!door.isClosed()) order.add(String.valueOf(gone)); }
            });
            thread.setDaemon(true);
            thread.start();
        }

        private static java.net.Socket secure(javax.net.ssl.SSLContext tls, java.net.Socket raw) throws java.io.IOException {
            if (tls == null) return raw;
            javax.net.ssl.SSLSocket safe = (javax.net.ssl.SSLSocket) tls.getSocketFactory().createSocket(raw, "127.0.0.1", 1, true);
            safe.setUseClientMode(false);
            safe.startHandshake();
            return safe;
        }

        @Override public void close() throws java.io.IOException { door.close(); files.close(); }
    }

    /** Sends 50,000 bytes there. Empty when that worked, and else what went wrong. */
    private static String sent(javax.net.ssl.SSLSocketFactory way, Shelf shelf, boolean sameSession) throws Exception {
        File file = new File(AppFilesCheck.folder, "payload.bin");
        java.nio.file.Files.write(file.toPath(), new byte[50_000]);
        Class<?> client = Class.forName("com.mbaliga.alloy.BambuLanTransport$ImplicitFtpsClient");
        java.lang.reflect.Constructor<?> open = client.getDeclaredConstructors()[0];
        open.setAccessible(true);
        Method upload = client.getDeclaredMethod("upload", String.class, File.class, long.class, PrinterTransport.ProgressListener.class);
        upload.setAccessible(true);
        try (java.io.Closeable line = (java.io.Closeable) open.newInstance(way, "127.0.0.1", "12345678", shelf.door.getLocalPort(), sameSession)) {
            upload.invoke(line, JOB, file, 50_000L, null);
            return "";
        } catch (java.lang.reflect.InvocationTargetException error) { return String.valueOf(error.getCause()); }
    }

    /** A server's keys, made here and thrown away, and a client that takes any. */
    private static javax.net.ssl.SSLContext[] keys() throws Exception {
        File store = new File(AppFilesCheck.folder, "keys.p12");
        Process made = new ProcessBuilder(System.getProperty("java.home") + "/bin/keytool", "-genkeypair", "-alias", "test", "-keyalg", "RSA", "-dname", "CN=test",
                "-keystore", store.getPath(), "-storetype", "PKCS12", "-storepass", "password").redirectErrorStream(true).start();
        String said = new String(made.getInputStream().readAllBytes(), "UTF-8");
        require(made.waitFor() == 0, said);
        java.security.KeyStore keys = java.security.KeyStore.getInstance("PKCS12");
        try (java.io.InputStream in = new java.io.FileInputStream(store)) { keys.load(in, "password".toCharArray()); }
        javax.net.ssl.KeyManagerFactory own = javax.net.ssl.KeyManagerFactory.getInstance("SunX509");
        own.init(keys, "password".toCharArray());
        javax.net.ssl.SSLContext server = javax.net.ssl.SSLContext.getInstance("TLS"), client = javax.net.ssl.SSLContext.getInstance("TLS");
        server.init(own.getKeyManagers(), null, null);
        client.init(null, new javax.net.ssl.TrustManager[]{new javax.net.ssl.X509TrustManager() {
            @Override public void checkClientTrusted(java.security.cert.X509Certificate[] chain, String type) { }
            @Override public void checkServerTrusted(java.security.cert.X509Certificate[] chain, String type) { }
            @Override public java.security.cert.X509Certificate[] getAcceptedIssuers() { return new java.security.cert.X509Certificate[0]; }
        }}, null);
        return new javax.net.ssl.SSLContext[]{server, client};
    }

    static void aFileIsSentInTheOrderServersKeep() throws Exception {
        javax.net.ssl.SSLContext[] keys = keys();
        for (boolean early : new boolean[]{false, true}) try (Shelf shelf = new Shelf(keys[0], early, "150 go on")) {
            String wrong = sent(keys[1].getSocketFactory(), shelf, false);
            require(wrong.isEmpty() && shelf.got == 50_000, (early ? "handshake first: " : "answer first: ") + wrong + " " + shelf.order);
            require(shelf.order.toString().equals(early ? "[handshake, STOR]" : "[STOR, handshake]"), shelf.order.toString());
        }
        // A refusal is told as one, at once.
        try (Shelf shelf = new Shelf(keys[0], false, "553 no room")) {
            long begun = System.nanoTime();
            String wrong = sent(keys[1].getSocketFactory(), shelf, false);
            require(wrong.contains("FTP upload start failed (FTP 553)") && System.nanoTime() - begun < 5_000_000_000L, wrong);
        }
    }

    /** The identity of a secure connection, and nothing else. */
    private static final class Session extends org.bouncycastle.jsse.BCExtendedSSLSession {
        final byte id;
        Session(int id) { this.id = (byte) id; }
        @Override public byte[] getId() { return new byte[]{id}; }
        @Override public javax.net.ssl.SSLSessionContext getSessionContext() { return null; }
        @Override public long getCreationTime() { return 0; }
        @Override public long getLastAccessedTime() { return 0; }
        @Override public void invalidate() { }
        @Override public boolean isValid() { return true; }
        @Override public void putValue(String name, Object value) { }
        @Override public Object getValue(String name) { return null; }
        @Override public void removeValue(String name) { }
        @Override public String[] getValueNames() { return new String[0]; }
        @Override public java.security.cert.Certificate[] getPeerCertificates() { return null; }
        @Override public java.security.cert.Certificate[] getLocalCertificates() { return null; }
        @Override public java.security.Principal getPeerPrincipal() { return null; }
        @Override public java.security.Principal getLocalPrincipal() { return null; }
        @Override public String getCipherSuite() { return ""; }
        @Override public String getProtocol() { return "TLSv1.2"; }
        @Override public String getPeerHost() { return ""; }
        @Override public int getPeerPort() { return 0; }
        @Override public int getPacketBufferSize() { return 0; }
        @Override public int getApplicationBufferSize() { return 0; }
    }

    private static final class Resuming extends Open implements org.bouncycastle.jsse.BCSSLSocket {
        final Session own;
        boolean asked, shaken;
        Resuming(int id) { own = new Session(id); }
        @Override public void startHandshake() { shaken = true; }
        @Override public void setBCSessionToResume(org.bouncycastle.jsse.BCExtendedSSLSession session) { asked = !shaken && session.getId()[0] == 1; }
        @Override public org.bouncycastle.jsse.BCExtendedSSLSession getBCSession() { return shaken ? own : null; }
    }

    static void noByteGoesOverAConnectionThatIsNotTheSameSession() throws Exception {
        for (int second : new int[]{1, 2}) try (Shelf shelf = new Shelf(null, false, "150 go on")) {
            java.util.ArrayList<Resuming> opened = new java.util.ArrayList<>();
            String wrong = sent(new Plain() {
                @Override public java.net.Socket createSocket() {
                    opened.add(new Resuming(opened.isEmpty() ? 1 : second));
                    return opened.get(opened.size() - 1);
                }
            }, shelf, true);
            require(opened.size() == 2 && opened.get(1).asked, "the first session is offered before the handshake");
            for (int i = 0; i < 50 && shelf.got < 0; i++) Thread.sleep(20);
            if (second == 1) require(wrong.isEmpty() && shelf.got == 50_000, "the same session: " + wrong);
            else require(wrong.contains("was not resumed") && shelf.got == 0, "another session: " + shelf.got + " bytes, " + wrong);
        }
        String without;
        try (Shelf shelf = new Shelf(null, false, "150 go on")) { without = sent(new Plain(), shelf, true); }
        require(without.contains("session reuse"), without);
    }

    // ---- which files may be sent

    /** A package of the bundled box: one that says a checked engine made it, or one that the pilot is for. */
    private static PrinterTransport.Artifact packed(boolean verified, java.util.function.Consumer<Slicer.Config> change) throws Exception {
        ProfileCatalog.Profile profile;
        try (java.io.InputStream in = new java.io.FileInputStream(System.getProperty("profile"))) { profile = ProfileCatalog.load(in); }
        Slicer.Config config = new Slicer.Config();
        profile.applyTo(config);
        config.supports = false;
        change.accept(config);
        MeshModel box;
        try (java.io.InputStream in = new java.io.FileInputStream("app/src/main/assets/models/box-20mm.stl")) { box = MeshModel.read("box-20mm.stl", in); }
        Slicer.Result result = new Slicer().slice(box, config, null);
        java.util.HashMap<String, Object> marker = new java.util.HashMap<>();
        for (String name : new String[]{"START_MARKER", "END_MARKER", "POLICY_MARKER"}) {
            java.lang.reflect.Field field = A1MiniTemplatePolicy.class.getDeclaredField(name);
            field.setAccessible(true);
            marker.put(name, field.get(null));
        }
        String gcode = marker.get("POLICY_MARKER") + "\n" + marker.get("START_MARKER") + "A1 mini\n" + result.gcode;
        int end = gcode.lastIndexOf("G1 E-1.0");
        gcode = gcode.substring(0, end) + marker.get("END_MARKER") + "\n" + gcode.substring(end).replace("G0 X0 Y0", "G1 X0 Y0");
        Slicer.Result made = new Slicer.Result(gcode, result.layers, result.filamentMm, 0, NativeSlicerEngine.ORCA_NATIVE_ENGINE_ID, verified, result.printTimeSeconds, result.travelMm);
        File folder = new File(AppFilesCheck.folder, "store" + System.nanoTime());
        require(folder.mkdirs(), "a folder");
        return ArtifactStore.stage(folder, box, made, config, "box-20mm.stl", null);
    }

    private static String uploaded(PrinterTransport.Artifact artifact) throws Exception {
        java.util.concurrent.LinkedBlockingQueue<String> heard = new java.util.concurrent.LinkedBlockingQueue<>();
        PrinterCredentialStore.Credentials pairing = new PrinterCredentialStore.Credentials("A1 mini", "127.0.0.1", "01S00TEST", "12345678");
        try (Shelf shelf = new Shelf(null, false, "150 go on"); BambuLanTransport transport = new BambuLanTransport(pairing, new Plain(), shelf.door.getLocalPort(), 1, false)) {
            transport.upload(new PrinterTransport.PrinterTarget(pairing.name, pairing.host, pairing.serial), artifact, null, (state, detail) -> heard.add(state + " " + detail));
            String next;
            while ((next = heard.poll(20, java.util.concurrent.TimeUnit.SECONDS)) != null) {
                if (next.startsWith("FAILED") && shelf.order.contains("STOR")) return "sent, then " + next;
                if (next.startsWith("FAILED")) return next;
                if (next.startsWith("UPLOADED")) return shelf.got == artifact.sizeBytes ? "UPLOADED" : next;
            }
            return "no answer";
        }
    }

    static void anOrdinaryBuildSendsOnlyWhatACheckedEngineMade() throws Exception {
        require(!A1MiniNoSupportPilot.enabled(), "this is a pilot build");
        String unchecked = uploaded(packed(false, config -> { }));
        require(unchecked.startsWith("FAILED") && unchecked.contains("verified slicer engine"), unchecked);
        require(uploaded(packed(true, config -> { })).equals("UPLOADED"), uploaded(packed(true, config -> { })));
    }

    /** Run with the pilot's build flag on. */
    static void thePilotBuildSendsItsOwnPackageAndNoOther() throws Exception {
        require(A1MiniNoSupportPilot.enabled(), "this is not a pilot build");
        Slicer.Config start = new Slicer.Config();
        ProfileCatalog.Profile pla = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        pla.startIn(start);
        require(start.nativeSettings.equals(pla.nativeSettings) && start.bedTemperature == pla.bedTemperature, "a pilot prints its recipe to the letter");
        String own = uploaded(packed(false, config -> { }));
        require(own.equals("UPLOADED"), "the pilot's own package: " + own);
        java.util.LinkedHashMap<String, PrinterTransport.Artifact> others = new java.util.LinkedHashMap<>();
        others.put("remain explicitly unverified", packed(true, config -> { }));
        others.put("supports disabled", packed(false, config -> config.supports = true));
        others.put("must use PLA", packed(false, config -> config.filament = "PETG"));
        others.put("A1 Mini PLA Basic recipe", packed(false, config -> config.printer = "Bambu Lab P1S"));
        for (java.util.Map.Entry<String, PrinterTransport.Artifact> other : others.entrySet()) {
            String answer = uploaded(other.getValue());
            require(answer.startsWith("FAILED") && answer.contains(other.getKey()), other.getKey() + ": " + answer);
        }
    }

    // ---- finding a printer

    private static BambuPrinterDiscovery.Printer heard(String... lines) throws Exception {
        byte[] packet = (String.join("\r\n", lines) + "\r\n\r\n").getBytes("UTF-8");
        return BambuPrinterDiscovery.heard(packet, packet.length, "192.168.1.77");
    }

    /** A connection that hands over a few bytes and then goes quiet for a moment, over and over. */
    private static java.io.InputStream halting(byte[] data, boolean quietFirst) {
        return new java.io.InputStream() {
            int at;
            boolean quiet = quietFirst;
            @Override public int read() throws java.io.IOException {
                quiet = !quiet;
                if (!quiet) throw new java.net.SocketTimeoutException("nothing yet");
                return at < data.length ? data[at++] & 0xff : -1;
            }
            @Override public int read(byte[] target, int offset, int length) throws java.io.IOException {
                int next = read();
                if (next < 0) return -1;
                target[offset] = (byte) next;
                return 1;
            }
        };
    }

    static void aMessageThatArrivesInPiecesIsReadWhole() throws Exception {
        byte[] message = new byte[303];
        message[0] = 0x30;
        message[1] = (byte) (300 % 128 | 0x80);
        message[2] = 300 / 128;
        for (int i = 3; i < message.length; i++) message[i] = (byte) i;
        BambuLanTransport.MqttPacket read = BambuLanTransport.readMqttPacket(halting(message, false));
        require(read.type == 3 && read.body.length == 300, "read " + read.type + " with " + read.body.length + " bytes");
        for (int i = 3; i < message.length; i++) require(read.body[i - 3] == message[i], "byte " + i);
        // Between two messages the wait still ends, so that the connection can be kept alive.
        try {
            BambuLanTransport.readMqttPacket(halting(message, true));
            require(false, "a quiet connection reads something");
        } catch (java.net.SocketTimeoutException expected) { }
    }

    static void aPrintThatMayBeRunningNeverJustFailed() throws Exception {
        java.util.List<String> maybe = java.util.Arrays.asList("START_REQUESTED", "RUNNING", "PAUSE_REQUESTED", "PAUSED", "RESUME_REQUESTED", "CANCEL_REQUESTED",
                "RECOVERY_REQUIRED");
        for (PrinterTransport.State state : PrinterTransport.State.values()) {
            PrinterJobStore.Job job = new PrinterJobStore.Job("job", state, "Printer", "192.168.1.2", "serial", JOB, 1, "", "", "", 1, 1, "", 0f, 1.75f);
            require(job.mayBePrinting() == maybe.contains(state.name()), state + " may be printing: " + job.mayBePrinting());
        }
    }

    static void aPrinterThatAnnouncesItselfIsFound() throws Exception {
        String type = "urn:bambulab-com:device:3dprinter:1";
        for (String host : new String[]{"HOST: 239.255.255.250:1900", "Host: 239.255.255.250:1990"}) for (String still : new String[]{"NTS: ssdp:alive", "Server: UPnP/1.0"}) {
            BambuPrinterDiscovery.Printer printer = heard("NOTIFY * HTTP/1.1", host, "Server: UPnP/1.0", "Location: 192.168.1.20", "NT: " + type, still, "USN: 000000000000001",
                    "Cache-Control: max-age=1800", "DevModel.bambu.com: N1", "DevName.bambu.com: B\u00fcro", "DevSignal.bambu.com: -40", "DevConnect.bambu.com: lan", "DevBind.bambu.com: free");
            require(printer != null, "an announcement is passed over");
            require(printer.host.equals("192.168.1.20") && printer.serial.equals("000000000000001") && printer.isA1Mini() && printer.isLanMode(), printer.summary());
            require(printer.name.equals("B\u00fcro"), printer.name);
        }
        require(heard("HTTP/1.1 200 OK", "Location: 192.168.1.20", "ST: " + type, "USN: 000000000000001", "DevModel.bambu.com: N1") != null, "an answer to the search");
        require(heard("NOTIFY * HTTP/1.1", "Location: 192.168.1.20", "NT: " + type, "NTS: ssdp:byebye", "USN: 000000000000001", "DevModel.bambu.com: N1") == null, "a printer that says goodbye");
        require(heard("NOTIFY * HTTP/1.1", "Location: 192.168.1.20", "NT: upnp:rootdevice", "NTS: ssdp:alive", "USN: 000000000000001", "DevModel.bambu.com: N1") == null, "another device");
        require(heard("M-SEARCH * HTTP/1.1", "ST: " + type, "USN: 000000000000001", "DevModel.bambu.com: N1") == null, "the search of this phone itself");
        require(BambuPrinterDiscovery.heard(new byte[0], 0, "192.168.1.77") == null, "an empty packet does not end the search");
    }

    // ---- what is kept secret

    static void aKeyGoesOnlyToTheServerItWasEnteredFor() throws Exception {
        VisualizationCredentialStore.Credentials saved = new VisualizationCredentialStore.Credentials("https://images.example.com/v1/images/edits", "model", "key");
        for (String same : new String[]{"https://images.example.com/v2/edits", " https://IMAGES.example.com:443/v1/images/edits ", "HTTPS://images.example.com"})
            require(saved.isFor(same), same);
        for (String other : new String[]{"https://example.com/v1/images/edits", "https://images.example.com:8443/v1/images/edits", "https://images.example.com.evil.test/v1",
                "https://images.example.com@evil.test/v1", "https://evil.test/images.example.com"}) require(!saved.isFor(other), other);
        VisualizationCredentialStore.Credentials port = new VisualizationCredentialStore.Credentials("https://images.example.com:8443/v1", "model", "key");
        require(port.isFor("https://images.example.com:8443/other") && !port.isFor("https://images.example.com/v1"), "a port of its own");
    }

    static void whatIsForgottenIsGone() throws Exception {
        MemoryPreferences printer = new MemoryPreferences(), service = new MemoryPreferences();
        PrinterCredentialStore printers = new PrinterCredentialStore(printer);
        VisualizationCredentialStore keys = new VisualizationCredentialStore(service);
        require(!printers.isSaved() && !keys.isSaved(), "nothing at first");
        for (MemoryPreferences kept : new MemoryPreferences[]{printer, service}) kept.edit().putString("iv", "AAAA").putString("encrypted", "AAAA").commit();
        require(printers.isSaved() && keys.isSaved(), "also what this phone cannot read any more");
        printers.clear();
        keys.clear();
        require(!printers.isSaved() && !keys.isSaved() && printer.values.isEmpty() && service.values.isEmpty(), "all of it");
        require(printers.load() == null && keys.load() == null, "nothing to load");
    }

    // ---- the picture from a service

    private static final byte[] PNG = java.util.Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

    /** Answers what the app sends to a server, and keeps it. */
    private static final class Service extends java.net.HttpURLConnection {
        static String answer;
        static int code = 200;
        static final java.util.ArrayList<Service> asked = new java.util.ArrayList<>();
        final java.io.ByteArrayOutputStream sent = new java.io.ByteArrayOutputStream();
        Service(java.net.URL url) { super(url); asked.add(this); }
        @Override public void connect() { }
        @Override public void disconnect() { }
        @Override public boolean usingProxy() { return false; }
        @Override public java.io.OutputStream getOutputStream() { return sent; }
        @Override public int getResponseCode() { return url.getPath().endsWith(".png") ? 200 : code; }
        @Override public java.io.InputStream getInputStream() throws java.io.IOException {
            return new java.io.ByteArrayInputStream(url.getPath().endsWith(".png") ? PNG : answer.getBytes("UTF-8"));
        }
        @Override public java.io.InputStream getErrorStream() { try { return getInputStream(); } catch (java.io.IOException never) { return null; } }
    }

    static void aPictureIsAskedForAsEveryModelUnderstandsIt() throws Exception {
        java.net.URL.setURLStreamHandlerFactory(protocol -> !protocol.equals("https") ? null : new java.net.URLStreamHandler() {
            @Override protected java.net.URLConnection openConnection(java.net.URL url) { return new Service(url); }
        });
        ByokVisualizationProvider provider = new ByokVisualizationProvider(new VisualizationCredentialStore.Credentials("https://images.example.com/v1/images/edits", "a-model", "secret"));
        VisualizationProvider.Request request = new VisualizationProvider.Request(PNG, "In a workshop");
        for (String answer : new String[]{"{\"data\":[{\"b64_json\":\"" + java.util.Base64.getEncoder().encodeToString(PNG) + "\"}]}", "{\"data\":[{\"url\":\"https://files.example.com/made.png\"}]}"}) {
            Service.answer = answer;
            Service.asked.clear();
            require(java.util.Arrays.equals(PNG, provider.generate(request).imagePng), "the picture");
            Service first = Service.asked.get(0);
            String sent = first.sent.toString("ISO-8859-1");
            require(sent.contains("name=\"image\"") && sent.contains("a-model") && sent.contains("In a workshop"), sent);
            // Image models of today answer an unknown field with an error.
            require(!sent.contains("response_format"), "a field that current models refuse");
            require(!first.getInstanceFollowRedirects() && first.getReadTimeout() >= 120_000, "how it waits");
            for (Service later : Service.asked.subList(1, Service.asked.size())) require(later.getRequestProperty("Authorization") == null, "the key is for the service alone");
        }
        Service.code = 400;
        Service.answer = "{\"error\":{\"message\":\"Your billing limit was reached.\",\"type\":\"x\"}}";
        try { provider.generate(request); throw new AssertionError("an error is no picture"); }
        catch (java.io.IOException error) { require(error.getMessage().contains("Your billing limit was reached.") && !error.getMessage().contains("{"), error.getMessage()); }
    }
}
