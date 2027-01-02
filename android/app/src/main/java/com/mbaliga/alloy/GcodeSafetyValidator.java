package com.mbaliga.alloy;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Bounded, comment-aware checks for the small set of G-code invariants Alloy
 * needs before an artifact can leave the phone. This is deliberately not a
 * printer simulator: native/profile/hardware acceptance remains a separate
 * gate. It does ensure that required commands are real commands rather than
 * words hidden in comments or arbitrary metadata.
 */
public final class GcodeSafetyValidator {
    private static final int MAX_GCODE_CHARS = 128 * 1024 * 1024;
    /** A wipe at the end of the last line is normal; anything longer at that height is the park move. */
    private static final double MAX_END_WIPE_MM = 12d;
    /** No plastic for a printer flows below this, so a recipe with a lower temperature is a slip of the finger. */
    static final double COLDEST_PRINT_C = 150d;
    static final String NAME_SEPARATOR = " · ";
    private static final Pattern NOZZLE_TO_350 = Pattern.compile("\\bh2[a-z]?\\b");
    private static final Pattern BED_TO_80 = Pattern.compile("\\ba1(?:[ _-]?mini|m)\\b");
    private static final Pattern BED_TO_100 = Pattern.compile("\\b(?:a1|p1s|p1p)\\b");
    /** Plastic for each millimetre of path, in squares of the nozzle: a normal line is about half of one, a purge line many. */
    private static final double MOST_IN_ALL = 5d;
    private static final double MOST_IN_ONE_MOVE = 20d;
    /** Filament that may come out while the nozzle stands still over a print, beyond what was pulled back before: a drop, and no more. */
    private static final double MOST_IN_ONE_SPOT_MM = 10d;
    /** The same while it is held well clear of the print, where some files prime again after a pause. */
    private static final double MOST_IN_THE_AIR_MM = 100d;
    private static final double CLEAR_OF_THE_PRINT_MM = 2d;
    /** How much higher than the first layer the first line may lie: no more than what rounding makes of it. */
    private static final double FIRST_LINE_SLACK_MM = 0.05d;
    private static final int MAX_LINE_CHARS = 1 * 1024 * 1024;
    /** The turn with which Bambu Studio and OrcaSlicer lift the nozzle is this wide at most, from its middle, and may pass the edge of the plate. */
    private static final double MAX_LIFT_TURN_MM = 3d;
    /** No first layer is this thin: a line at this height or below it is one with the nozzle in the plate. */
    private static final double LOWEST_LINE_MM = 0.01d;
    /** Printers read G01 and G1.0 as G1. */
    private static final Pattern COMMAND = Pattern.compile(
            "^\\s*(?:N\\s*\\d+\\s+)?([GMT])\\s*0*(\\d+)(?:\\.0*)?(?=\\s|$)", Pattern.CASE_INSENSITIVE);
    /**
     * What starts like a command or a coordinate and is neither a command, a variant of one such as G29.1 nor the name of a macro. A
     * printer may still act on it, so a file with such a line is not known to be safe.
     */
    private static final Pattern UNREADABLE = Pattern.compile("^\\s*(?:N\\s*\\d+\\s+)?(?:G\\s*0*[0-3]\\.\\d"
            + "|(?![GMT]\\s*\\d+\\.\\d+(?:\\s|$)|[GMTXYZ]\\s*\\d+_)[GMTXYZ]\\s*[-+.]?\\d)", Pattern.CASE_INSENSITIVE);
    private static final Pattern S_PARAMETER = Pattern.compile(
            "(?:^|\\s)S\\s*([-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?)\\b",
            Pattern.CASE_INSENSITIVE);
    /** Waiting commands name the temperature with S, or with R when they also wait for cooling. */
    private static final Pattern WAIT_PARAMETER = Pattern.compile(
            "(?:^|\\s)[SR]\\s*([-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?)\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern E_PARAMETER = Pattern.compile(
            "(?:^|\\s)E\\s*([-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?)\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern XY_PARAMETER = Pattern.compile(
            "(?:^|\\s)[XY]\\s*[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern AXIS_PARAMETER = Pattern.compile(
            "([XYZEF])\\s*([-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?)\\b",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern ARC_OFFSET_PARAMETER = Pattern.compile(
            "([IJR])\\s*([-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?)\\b",
            Pattern.CASE_INSENSITIVE);

    private GcodeSafetyValidator() { }

    /**
     * The printer a recipe is for. Its name on screen also holds the process and the filament, whose names may mention any printer;
     * a recipe from before the model was kept has only that name, which starts with the printer.
     */
    static String printer(Map<String, String> settings, String name) {
        String model = settings == null ? null : settings.get("printer_model");
        return model != null && model.trim().length() > 0 ? model.trim() : printerPart(name);
    }

    /** A profile is called after its printer, its process and its filament, in that order. */
    static String printerPart(String profileName) {
        int end = profileName == null ? -1 : profileName.indexOf(NAME_SEPARATOR);
        return end <= 0 ? profileName == null ? "" : profileName : profileName.substring(0, end);
    }

    static double nozzleLimit(Slicer.Config config) { return config == null ? nozzleLimit("") : nozzleLimit(printer(config.nativeSettings, config.printer)); }

    static double bedLimit(Slicer.Config config) { return config == null ? bedLimit("") : bedLimit(printer(config.nativeSettings, config.printer)); }

    /** The hottest a printer model goes, in °C. The bundled printer records say the same, and a test holds the two together. */
    static double nozzleLimit(String printer) {
        String name = printer == null ? "" : printer.toLowerCase(Locale.US);
        return NOZZLE_TO_350.matcher(name).find() ? 350d : name.contains("x1e") ? 320d : 300d;
    }

    static double bedLimit(String printer) {
        String name = printer == null ? "" : printer.toLowerCase(Locale.US);
        return BED_TO_80.matcher(name).find() ? 80d : BED_TO_100.matcher(name).find() ? 100d : 120d;
    }

    /**
     * How far the head goes past the plate while it does not print: to purge, to wipe and to park. The numbers are the furthest moves in the
     * start, layer and end G-code of Bambu Studio's own export for the A1 mini. No other printer's export is at hand, so the others keep to their plate.
     */
    static final class Reach {
        static final Reach A1_MINI = new Reach(-13.5d, 187d, -4d, 186d, -1.01d);
        /** What is left over when moves that are given as differences are added up. */
        private static final double ROUNDING_MM = 0.05d;
        final double left, right, front, back, low;

        private Reach(double left, double right, double front, double back, double low) {
            this.left = left;
            this.right = right;
            this.front = front;
            this.back = back;
            this.low = low;
        }

        static Reach of(Slicer.Config config) {
            return config != null && config.bedX == 180f && config.bedY == 180f
                    && BED_TO_80.matcher(printer(config.nativeSettings, config.printer).toLowerCase(Locale.US)).find() ? A1_MINI : null;
        }

        boolean holds(double x, double y) {
            return x >= left - ROUNDING_MM && x <= right + ROUNDING_MM && y >= front - ROUNDING_MM && y <= back + ROUNDING_MM;
        }

        boolean goesDownTo(double z) { return z >= low - ROUNDING_MM; }
    }

    /** Inspect an in-memory G-code string without copying it into line arrays. */
    public static Report inspect(String gcode) {
        if (gcode == null || gcode.trim().length() == 0) return Report.error("G-code output is empty");
        if (gcode.length() > MAX_GCODE_CHARS)
            return Report.error("G-code exceeds the 128 MB safety limit");
        Scanner scanner = new Scanner();
        scanner.accept(gcode);
        return scanner.finish();
    }

    /**
     * Strict artifact preflight. In addition to the format-level checks, a
     * printable result must home the machine before it prints, keep the nozzle above the plate, lay its first
     * line on the plate and not in the air above it, keep both heaters within the printer's limits, hot through the last extrusion and
     * off after it, lay no more plastic than its lines can hold, and keep
     * every line on the plate, outside the part of it that the printer keeps free, and every other move where the head of the printer can go.
     * The preview model is not enough evidence: travel moves and end-gcode are
     * checked here before an artifact can be staged or sent to a printer.
     */
    public static Report inspect(String gcode, Slicer.Config config) {
        if (config == null) return inspect(gcode);
        if (!finite(config.bedX) || !finite(config.bedY) || !finite(config.bedZ)
                || config.bedX <= 0f || config.bedY <= 0f || config.bedZ <= 0f)
            return Report.error("G-code safety build volume is invalid");
        if (gcode == null || gcode.trim().length() == 0) return Report.error("G-code output is empty");
        if (gcode.length() > MAX_GCODE_CHARS)
            return Report.error("G-code exceeds the 128 MB safety limit");
        Scanner scanner = new Scanner(config);
        scanner.accept(gcode);
        return scanner.finish();
    }

    /** Fail closed for native output before it is wrapped as a printable artifact. */
    public static void requireSafe(String gcode) throws IOException {
        Report report = inspect(gcode);
        if (!report.isValid()) throw new IOException("G-code safety preflight failed: " + report.summary());
    }

    /** Fail closed against the configured build volume before artifact staging. */
    public static void requireSafe(String gcode, Slicer.Config config) throws IOException {
        Report report = inspect(gcode, config);
        if (!report.isValid()) throw new IOException("G-code safety preflight failed: " + report.summary());
    }

    /** Incremental scanner used by ZIP validation so large G-code is not reassembled. */
    public static final class Stream {
        private final Scanner scanner;
        private long totalBytes;

        public Stream() { this(null); }

        /**
         * Use the strict scanner for a package that is about to be recovered
         * or sent. The scanner keeps the build-volume and shutdown checks
         * incremental, so a large G-code entry is never copied in full.
         */
        public Stream(Slicer.Config config) { scanner = new Scanner(config); }

        public void accept(byte[] bytes, int offset, int length) throws IOException {
            if (bytes == null || offset < 0 || length < 0 || offset > bytes.length - length)
                throw new IOException("Invalid G-code chunk");
            if (length > MAX_GCODE_CHARS - totalBytes)
                throw new IOException("G-code exceeds the 128 MB safety limit");
            totalBytes += length;
            scanner.accept(new String(bytes, offset, length, StandardCharsets.UTF_8));
        }

        public Report finish() { return scanner.finish(); }
    }

    public static final class Report {
        public final ArrayList<String> errors;
        public final boolean hasAbsolutePositioning;
        public final boolean hasExtrusionMode;
        public final boolean hasStopTemperature;
        public final boolean hasStopBed;
        public final boolean hasHoming;
        public final boolean hasMotion;
        public final boolean hasPrintableMotion;

        private Report(ArrayList<String> errors, boolean hasAbsolutePositioning,
                       boolean hasExtrusionMode, boolean hasStopTemperature, boolean hasStopBed,
                       boolean hasHoming,
                       boolean hasMotion, boolean hasPrintableMotion) {
            this.errors = errors;
            this.hasAbsolutePositioning = hasAbsolutePositioning;
            this.hasExtrusionMode = hasExtrusionMode;
            this.hasStopTemperature = hasStopTemperature;
            this.hasStopBed = hasStopBed;
            this.hasHoming = hasHoming;
            this.hasMotion = hasMotion;
            this.hasPrintableMotion = hasPrintableMotion;
        }

        private static Report error(String error) {
            ArrayList<String> errors = new ArrayList<>();
            errors.add(error);
            return new Report(errors, false, false, false, false, false, false, false);
        }

        public boolean isValid() { return errors.isEmpty(); }

        public String summary() {
            return errors.isEmpty() ? "G-code passed safety preflight" : errors.get(0);
        }
    }

    private static final class Scanner {
        private final ArrayList<String> errors = new ArrayList<>();
        private final StringBuilder pending = new StringBuilder();
        private final Slicer.Config strictConfig;
        private boolean hasAbsolutePositioning;
        private boolean hasExtrusionMode;
        private boolean hasStopTemperature;
        private boolean hasStopBed;
        private boolean hasHoming;
        private boolean hasMotion;
        private boolean hasPrintableMotion;
        // What a person would see go wrong at the printer: a first layer on a cold bed, a cold nozzle, a finished top scraped by the park move.
        /** What each heater was last told; NaN until the file says anything about it. */
        private double bedTarget = Double.NaN;
        private double nozzleTarget = Double.NaN;
        private boolean bedReached;
        private boolean nozzleReached;
        private boolean printsCold;
        private boolean printsOff;
        private boolean tooHot;
        private boolean unreadable;
        private int unhomedLine;
        private double moved;
        private double printedLength;
        private double printedFilament;
        private boolean floods;
        /** Filament that was pulled back and is still to be pushed forward again, and what came out in one spot beyond that. */
        private double pulled, blob;
        private final double nozzleLimit;
        private final double bedLimit;
        /** Filament for one millimetre of a line one nozzle wide and one nozzle high. */
        private final double fullLine;
        private final Reach reach;
        private final NoPrintArea noPrint;
        private boolean printsWhereItCannot;
        /** The height of the last line on the plate; NaN until there is one. What is laid down beside the plate before that is purged. */
        private double lastPrintZ = Double.NaN;
        private int airLine;
        private double dragged;
        private boolean absoluteXYZ = true;
        private boolean absoluteE = true;
        /** Where the head is on the machine, which G92 does not change; what the file calls that place is less by the offset. */
        private double x;
        private double y;
        private double z;
        private double e;
        private double offsetX, offsetY, offsetZ;
        /** Whether the printer has found this end of the axis, and has held its motor since. */
        private boolean homedX, homedY, homedZ;
        private boolean inThePlate;
        /** What M221 makes of every length of filament. */
        private double flow = 1d;
        private int lineNumber;
        private boolean finished;
        private boolean afterReturn;

        Scanner() { this(null); }

        Scanner(Slicer.Config strictConfig) {
            this.strictConfig = strictConfig;
            nozzleLimit = nozzleLimit(strictConfig);
            bedLimit = bedLimit(strictConfig);
            reach = Reach.of(strictConfig);
            noPrint = strictConfig == null ? NoPrintArea.NONE
                    : NoPrintArea.of(strictConfig.nativeSettings, printer(strictConfig.nativeSettings, strictConfig.printer), strictConfig.bedX, strictConfig.bedY);
            fullLine = strictConfig == null ? 0d : strictConfig.nozzle * (double) strictConfig.nozzle
                    / (Math.PI / 4d * strictConfig.filamentDiameter * strictConfig.filamentDiameter);
        }

        void accept(CharSequence text) {
            if (finished || text == null) return;
            for (int i = 0; i < text.length(); i++) {
                char value = text.charAt(i);
                // A line ends with \n, \r\n or, as a printer takes it too, \r alone.
                boolean sameEnd = value == '\n' && afterReturn;
                afterReturn = value == '\r';
                if (sameEnd) continue;
                if (value == '\n' || value == '\r') {
                    scanLine(pending.toString());
                    pending.setLength(0);
                } else {
                    if (pending.length() < MAX_LINE_CHARS) pending.append(value);
                    if (pending.length() >= MAX_LINE_CHARS && errors.isEmpty())
                        errors.add("G-code line " + (lineNumber + 1) + " exceeds the 1 MB limit");
                }
            }
        }

        Report finish() {
            if (!finished) {
                if (pending.length() > 0) scanLine(pending.toString());
                finished = true;
                if (!hasAbsolutePositioning) errors.add("G-code is missing a G90 command");
                if (!hasExtrusionMode) errors.add("G-code is missing an M82 or M83 command");
                if (!hasStopTemperature) errors.add("G-code is missing an M104 S0 command");
                if (!hasMotion) errors.add("G-code contains no movement command");
                if (!hasPrintableMotion) errors.add("G-code contains no printable extrusion move");
                if (strictConfig != null) {
                    if (!hasHoming) errors.add("G-code is missing a G28 homing command");
                    else if (unhomedLine > 0) errors.add("G-code prints before the G28 homing command at line " + unhomedLine);
                    if (airLine > 0) errors.add("G-code starts printing in the air, higher than the first layer, at line " + airLine);
                    if (!hasStopBed) errors.add("G-code is missing an M140 S0 bed shutdown command");
                    if (hasStopTemperature && nozzleTarget > 0d) errors.add("G-code leaves the nozzle heater on at the end");
                    if (hasStopBed && bedTarget > 0d) errors.add("G-code leaves the bed heater on at the end");
                    if (!floods && printedFilament > 10d && printedFilament > printedLength * fullLine * MOST_IN_ALL)
                        errors.add("G-code extrudes far more plastic than its lines can hold");
                    if (dragged > MAX_END_WIPE_MM)
                        errors.add("G-code drags the nozzle across the finished print before it lifts");
                }
            }
            return new Report(new ArrayList<>(errors), hasAbsolutePositioning, hasExtrusionMode,
                    hasStopTemperature, hasStopBed, hasHoming, hasMotion, hasPrintableMotion);
        }

        private void scanLine(String raw) {
            lineNumber++;
            String commandLine = words(raw);
            Matcher commandMatcher = COMMAND.matcher(commandLine);
            if (!commandMatcher.find()) {
                if (UNREADABLE.matcher(commandLine).find()) cannotRead();
                return;
            }
            String code = commandMatcher.group(1).toUpperCase(Locale.US) + commandMatcher.group(2);
            // S1e2 is 1 to one printer and 100 to another.
            boolean moves = "G0".equals(code) || "G1".equals(code) || "G2".equals(code) || "G3".equals(code);
            boolean heats = "M104".equals(code) || "M109".equals(code) || "M140".equals(code) || "M190".equals(code);
            if ((moves || heats) && filamentWords(commandLine) > (moves ? 1 : 0)) cannotRead();
            if ("G20".equals(code)) {
                addError("G-code measures in inches, which cannot be checked, at line " + lineNumber);
            } else if ("G90".equals(code)) {
                hasAbsolutePositioning = true;
                absoluteXYZ = true;
            } else if ("G91".equals(code)) {
                absoluteXYZ = false;
            } else if ("M82".equals(code) || "M83".equals(code)) {
                hasExtrusionMode = true;
                absoluteE = "M82".equals(code);
            } else if ("M104".equals(code)) {
                Matcher temperature = S_PARAMETER.matcher(commandLine);
                if (temperature.find()) {
                    try {
                        double value = Double.parseDouble(temperature.group(1));
                        if (Double.isFinite(value) && Math.abs(value) <= 0.0001d) hasStopTemperature = true;
                        heatNozzle(value);
                    } catch (NumberFormatException ignored) { }
                }
            } else if ("M140".equals(code)) {
                Matcher temperature = S_PARAMETER.matcher(commandLine);
                if (temperature.find()) {
                    try {
                        double value = Double.parseDouble(temperature.group(1));
                        if (Double.isFinite(value) && Math.abs(value) <= 0.0001d) hasStopBed = true;
                        heatBed(value);
                    } catch (NumberFormatException ignored) { }
                }
            } else if ("M190".equals(code) || "M109".equals(code)) {
                Matcher temperature = WAIT_PARAMETER.matcher(commandLine);
                if (temperature.find()) {
                    try {
                        double value = Double.parseDouble(temperature.group(1));
                        if ("M190".equals(code)) heatBed(value);
                        else heatNozzle(value);
                    } catch (NumberFormatException ignored) { }
                }
                // Waiting for a cold heater waits for nothing.
                if ("M190".equals(code)) bedReached = !(bedTarget <= 0d);
                else nozzleReached = !(nozzleTarget < COLDEST_PRINT_C);
            } else if ("G28".equals(code)) {
                hasHoming = true;
                boolean xAxis = hasWord(commandLine, 'X'), yAxis = hasWord(commandLine, 'Y'), zAxis = hasWord(commandLine, 'Z');
                boolean all = !xAxis && !yAxis && !zAxis;
                if (all || xAxis) { x = offsetX = 0d; homedX = true; }
                if (all || yAxis) { y = offsetY = 0d; homedY = true; }
                if (all || zAxis) { z = offsetZ = 0d; homedZ = true; }
            } else if ("M18".equals(code) || "M84".equals(code)) {
                // With S this sets how long the motors wait before they let go, and with E alone only the filament goes loose.
                boolean axis = hasWord(commandLine, 'X') || hasWord(commandLine, 'Y') || hasWord(commandLine, 'Z');
                if (axis || !hasWord(commandLine, 'S') && !hasWord(commandLine, 'E')) homedX = homedY = homedZ = false;
            } else if ("M221".equals(code)) {
                Matcher share = S_PARAMETER.matcher(commandLine);
                if (share.find()) {
                    try {
                        flow = Math.max(0d, Double.parseDouble(share.group(1)) / 100d);
                    } catch (NumberFormatException ignored) { }
                }
            } else if ("G92".equals(code)) {
                if (strictConfig != null) updatePosition(commandLine, true);
            } else if (moves) {
                hasMotion = true;
                Matcher xy = XY_PARAMETER.matcher(commandLine);
                Matcher extrusion = E_PARAMETER.matcher(commandLine);
                boolean prints = false;
                double filament = 0d;
                // An arc without X and Y is a whole turn.
                boolean travels = xy.find() || ("G2".equals(code) || "G3".equals(code)) && ARC_OFFSET_PARAMETER.matcher(commandLine).find();
                if (extrusion.find()) {
                    try {
                        double amount = Double.parseDouble(extrusion.group(1));
                        filament = absoluteE ? amount - e : amount;
                        prints = travels && (absoluteE ? amount > e : amount > 0d);
                        if (travels && amount > 0d) hasPrintableMotion = true;
                    } catch (NumberFormatException ignored) { }
                }
                double fromX = x, fromY = y;
                if (strictConfig != null) {
                    updatePosition(commandLine, false,
                            "G2".equals(code) || "G3".equals(code), "G3".equals(code), prints);
                    checkSpot(filament);
                    if (prints) {
                        if (!homedZ && unhomedLine == 0) unhomedLine = lineNumber;
                        checkHeat();
                        checkFlow(filament);
                    }
                    if (prints && !purges(fromX, fromY)) {
                        if (!inThePlate && z <= LOWEST_LINE_MM) {
                            inThePlate = true;
                            addError("G-code prints with the nozzle in the build plate at line " + lineNumber);
                        }
                        if (Double.isNaN(lastPrintZ) && z > strictConfig.firstLayerHeight + FIRST_LINE_SLACK_MM) airLine = lineNumber;
                        lastPrintZ = z;
                        dragged = 0d;
                    } else if (!prints && !Double.isNaN(lastPrintZ) && z <= lastPrintZ + 0.05d) {
                        dragged += moved;
                    }
                }
            }
        }

        private void cannotRead() {
            if (!unreadable) addError("G-code contains a command that cannot be read at line " + lineNumber);
            unreadable = true;
        }

        private static int filamentWords(String commandLine) {
            int count = 0;
            for (int at = 0; at < commandLine.length(); at++) if (commandLine.charAt(at) == 'E' || commandLine.charAt(at) == 'e') count++;
            return count;
        }

        private void heatNozzle(double value) {
            nozzleTarget = value;
            if (value < COLDEST_PRINT_C) nozzleReached = false;
            if (value > nozzleLimit) tooHot("nozzle", nozzleLimit);
        }

        private void heatBed(double value) {
            bedTarget = value;
            if (value <= 0d) bedReached = false;
            if (value > bedLimit) tooHot("bed", bedLimit);
        }

        private void tooHot(String heater, double limit) {
            if (strictConfig == null || tooHot) return;
            tooHot = true;
            addError("G-code heats the " + heater + " above the printer's limit of " + format((float) limit) + " °C at line " + lineNumber);
        }

        /** A line needs both heaters on and waited for. A bed that is never spoken of, or that the recipe keeps cold, is left alone. */
        private void checkHeat() {
            boolean bedOff = bedTarget <= 0d && strictConfig.bedTemperature > 0f && strictConfig.firstLayerBedTemperature > 0f;
            boolean nozzleOff = nozzleTarget < COLDEST_PRINT_C;
            if (!printsOff && (bedOff || nozzleOff)) {
                printsOff = true;
                addError("G-code prints while the " + (nozzleOff ? "nozzle" : "bed") + " heater is off at line " + lineNumber);
            }
            boolean coldBed = bedTarget > 0d && !bedReached, coldNozzle = nozzleTarget >= COLDEST_PRINT_C && !nozzleReached;
            if (!printsCold && (coldBed || coldNozzle)) {
                printsCold = true;
                addError("G-code prints before the " + (coldBed ? "bed" : "nozzle") + " is hot at line " + lineNumber);
            }
        }

        private void checkFlow(double filament) {
            filament *= flow;
            printedLength += moved;
            printedFilament += filament;
            if (floods || filament <= 5d || filament <= moved * fullLine * MOST_IN_ONE_MOVE) return;
            floods = true;
            addError("G-code extrudes far more plastic than its line can hold at line " + lineNumber);
        }

        /** What comes out while the head stands still. Before the first line and beside the plate it is purged. */
        private void checkSpot(double filament) {
            filament *= flow;
            if (moved > 1d) blob = 0d;
            if (filament < 0d) {
                pulled -= filament;
                return;
            }
            double extra = Math.max(0d, filament - pulled);
            pulled = Math.max(0d, pulled - filament);
            if (moved > 0.001d || Double.isNaN(lastPrintZ) || outsideBed(x, y, 0.5d)) return;
            blob += extra;
            if (floods || blob <= (z > lastPrintZ + CLEAR_OF_THE_PRINT_MM ? MOST_IN_THE_AIR_MM : MOST_IN_ONE_SPOT_MM)) return;
            floods = true;
            addError("G-code lays a blob of plastic in one spot at line " + lineNumber);
        }

        private void updatePosition(String commandLine, boolean reset) {
            updatePosition(commandLine, reset, false, false, false);
        }

        private void updatePosition(String commandLine, boolean reset, boolean arc, boolean counterClockwise, boolean prints) {
            double startX = x;
            double startY = y;
            double i = Double.NaN;
            double j = Double.NaN;
            boolean radiusArc = false;
            if (arc) {
                Matcher offsets = ARC_OFFSET_PARAMETER.matcher(commandLine);
                while (offsets.find()) {
                    char axis = Character.toUpperCase(offsets.group(1).charAt(0));
                    try {
                        double value = Double.parseDouble(offsets.group(2));
                        if (!Double.isFinite(value) || Math.abs(value) > 1_000_000d)
                            addError("G-code contains an unsafe arc parameter at line " + lineNumber);
                        else if (axis == 'I') i = value;
                        else if (axis == 'J') j = value;
                        else if (axis == 'R') radiusArc = true;
                    } catch (NumberFormatException error) {
                        addError("G-code contains an invalid arc parameter at line " + lineNumber);
                    }
                }
                if (radiusArc) addError("G-code radius arcs cannot be bounded safely at line " + lineNumber);
                // A printer takes the one that is left out as 0.
                if (Double.isNaN(i)) i = 0d;
                if (Double.isNaN(j)) j = 0d;
            }
            boolean centred = arc && !radiusArc;
            double startZ = z;
            boolean named = false;
            Matcher matcher = AXIS_PARAMETER.matcher(commandLine);
            while (matcher.find()) {
                char axis = Character.toUpperCase(matcher.group(1).charAt(0));
                double value;
                try {
                    value = Double.parseDouble(matcher.group(2));
                } catch (NumberFormatException error) {
                    addError("G-code contains an invalid " + axis + " coordinate at line " + lineNumber);
                    continue;
                }
                if (!Double.isFinite(value) || Math.abs(value) > 1_000_000d) {
                    addError("G-code contains an unsafe " + axis + " coordinate at line " + lineNumber);
                    continue;
                }
                named |= axis != 'F';
                if (reset) rename(axis, value);
                else if (axis == 'X') x = absoluteXYZ ? value + offsetX : x + value;
                else if (axis == 'Y') y = absoluteXYZ ? value + offsetY : y + value;
                else if (axis == 'Z') z = absoluteXYZ ? value + offsetZ : z + value;
                else if (axis == 'E') e = absoluteE ? value : e + value;
            }
            if (reset) {
                // Alone it calls every axis 0.
                if (!named) for (char axis : new char[]{'X', 'Y', 'Z', 'E'}) rename(axis, 0d);
                return;
            }
            moved = Math.hypot(x - startX, y - startY);
            // From a spot back to the same spot is a whole turn.
            boolean wholeTurn = centred && moved < 0.001d;
            if (centred) {
                double from = Math.atan2(-j, -i), to = Math.atan2(y - startY - j, x - startX - i);
                double sweep = normalizeAngle(counterClockwise ? to - from : from - to);
                moved = Math.hypot(i, j) * (wholeTurn ? Math.PI * 2d : sweep);
            }
            double tolerance = 0.5d;
            // Only a move that lays nothing on the plate may leave it.
            boolean free = reach != null && (!prints || purges(startX, startY));
            if (!allowed(x, y, tolerance, free) || reach != null && prints && !free && outsideBed(startX, startY, tolerance))
                addError("G-code moves outside the " + format(strictConfig.bedX) + " × "
                        + format(strictConfig.bedY) + " mm build plate at line " + lineNumber);
            boolean lifts = wholeTurn && !prints && z > startZ && Math.hypot(i, j) <= MAX_LIFT_TURN_MM;
            if (centred && !lifts) checkArcEnvelope(startX, startY, x, y, i, j, counterClockwise, wholeTurn, tolerance, free);
            if (prints && !free && !printsWhereItCannot && !noPrint.isEmpty()
                    && crossesNoPrint(startX, startY, centred ? i : Double.NaN, centred ? j : Double.NaN, counterClockwise, tolerance)) {
                printsWhereItCannot = true;
                addError("G-code prints in the part of the plate that the printer keeps free at line " + lineNumber);
            }
            // A small positive Z park after the final layer is normal; permit
            // only that bounded clearance and reject genuine over-travel.
            boolean low = z < -tolerance && !(reach != null && reach.goesDownTo(z) && beside(startX, startY, x, y));
            if (low || z > strictConfig.bedZ + 5d)
                addError("G-code moves outside the configured Z range at line " + lineNumber);
        }

        /** G92 gives the place where the head is another number. Before the printer knows that place, the number is all there is to go by. */
        private void rename(char axis, double value) {
            if (axis == 'X') {
                offsetX = homedX ? x - value : 0d;
                x = value + offsetX;
            } else if (axis == 'Y') {
                offsetY = homedY ? y - value : 0d;
                y = value + offsetY;
            } else if (axis == 'Z') {
                offsetZ = homedZ ? z - value : 0d;
                z = value + offsetZ;
            } else if (axis == 'E') e = value;
        }

        /** An arc is followed in steps of a millimetre. */
        private boolean crossesNoPrint(double startX, double startY, double i, double j, boolean counterClockwise, double tolerance) {
            if (Double.isNaN(i) || Double.isNaN(j)) return noPrint.crossedBy(startX, startY, x, y, tolerance);
            int steps = (int) Math.max(1d, Math.min(4_096d, Math.ceil(moved)));
            double radius = Math.hypot(i, j), sweep = radius > 0d ? moved / radius : 0d, first = Math.atan2(-j, -i);
            double fromX = startX, fromY = startY;
            for (int step = 1; step <= steps; step++) {
                double angle = first + (counterClockwise ? sweep : -sweep) * step / steps;
                double toX = step == steps ? x : startX + i + radius * Math.cos(angle), toY = step == steps ? y : startY + j + radius * Math.sin(angle);
                if (noPrint.crossedBy(fromX, fromY, toX, toY, tolerance)) return true;
                fromX = toX;
                fromY = toY;
            }
            return false;
        }

        private boolean outsideBed(double pointX, double pointY, double tolerance) {
            return pointX < -tolerance || pointX > strictConfig.bedX + tolerance
                    || pointY < -tolerance || pointY > strictConfig.bedY + tolerance;
        }

        private boolean allowed(double pointX, double pointY, double tolerance, boolean free) {
            return !outsideBed(pointX, pointY, tolerance) || free && reach.holds(pointX, pointY);
        }

        /** Both ends lie beyond the same edge of the plate, so the way between them does not cross it. */
        private boolean beside(double fromX, double fromY, double toX, double toY) {
            double tolerance = 0.5d;
            return Math.max(fromX, toX) < -tolerance || Math.min(fromX, toX) > strictConfig.bedX + tolerance
                    || Math.max(fromY, toY) < -tolerance || Math.min(fromY, toY) > strictConfig.bedY + tolerance;
        }

        /** Whether the move from there to here lays its plastic beside the plate, before anything lies on it. */
        private boolean purges(double fromX, double fromY) {
            return reach != null && Double.isNaN(lastPrintZ) && beside(fromX, fromY, x, y);
        }

        /** Check arc extrema, not only the endpoint, against the build plate. */
        private void checkArcEnvelope(double startX, double startY, double endX, double endY,
                                      double i, double j, boolean counterClockwise, boolean wholeTurn, double tolerance, boolean free) {
            double centerX = startX + i;
            double centerY = startY + j;
            double radius = Math.hypot(i, j);
            if (!Double.isFinite(radius) || radius <= 1e-9) {
                addError("G-code contains an invalid arc radius at line " + lineNumber);
                return;
            }
            if (!allowed(startX, startY, tolerance, free)) return;
            for (int quadrant = 0; quadrant < 4; quadrant++) {
                double angle = quadrant * Math.PI / 2d;
                double pointX = centerX + radius * Math.cos(angle);
                double pointY = centerY + radius * Math.sin(angle);
                if ((wholeTurn || onArcSweep(startX, startY, endX, endY, centerX, centerY,
                        angle, counterClockwise))
                        && !allowed(pointX, pointY, tolerance, free)) {
                    addError("G-code arc leaves the " + format(strictConfig.bedX) + " × "
                            + format(strictConfig.bedY) + " mm build plate at line " + lineNumber);
                    return;
                }
            }
        }

        private static boolean onArcSweep(double startX, double startY, double endX, double endY,
                                          double centerX, double centerY, double candidateAngle,
                                          boolean counterClockwise) {
            double start = Math.atan2(startY - centerY, startX - centerX);
            double end = Math.atan2(endY - centerY, endX - centerX);
            double candidate = normalizeAngle(candidateAngle);
            start = normalizeAngle(start);
            end = normalizeAngle(end);
            if (counterClockwise) {
                double sweep = normalizeAngle(end - start);
                double distance = normalizeAngle(candidate - start);
                return distance <= sweep + 1e-9;
            }
            double sweep = normalizeAngle(start - end);
            double distance = normalizeAngle(start - candidate);
            return distance <= sweep + 1e-9;
        }

        private static double normalizeAngle(double angle) {
            double normalized = angle % (Math.PI * 2d);
            return normalized < 0d ? normalized + Math.PI * 2d : normalized;
        }

        /** Whether a word starts with this letter, with or without a number behind it: G28 X homes one axis. */
        private static boolean hasWord(String commandLine, char wanted) {
            for (int at = 0; at < commandLine.length(); at++) {
                char letter = commandLine.charAt(at);
                if (letter == wanted || letter == wanted + ('a' - 'A')) return true;
            }
            return false;
        }

        private void addError(String error) {
            if (errors.size() < 64) errors.add(error);
        }

        private static String format(float value) {
            return String.format(Locale.US, "%.0f", value);
        }

        /** The words of a line, without comments and checksum. A letter starts a word wherever it stands, as it does for a printer: G1X5E2 is G1 X5 E2. */
        private static String words(String raw) {
            StringBuilder result = new StringBuilder(raw.length() + 8);
            boolean parentheticalComment = false;
            for (int i = 0; i < raw.length(); i++) {
                char value = raw.charAt(i);
                if (value == ';') break;
                if (value == '*') break;
                if (value == '(') { parentheticalComment = true; continue; }
                if (value == ')') { parentheticalComment = false; continue; }
                if (parentheticalComment) continue;
                if ((value >= 'A' && value <= 'Z' || value >= 'a' && value <= 'z') && result.length() > 0 && result.charAt(result.length() - 1) != ' ') result.append(' ');
                result.append(value);
            }
            return result.toString();
        }
    }

    private static boolean finite(float value) {
        return !Float.isNaN(value) && !Float.isInfinite(value);
    }
}
