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
