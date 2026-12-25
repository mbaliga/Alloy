package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

/**
 * Conservative, offline mesh slicer used by Alloy v1. It produces ordinary
 * G-code and is intentionally independent of the rejected Orca-Mobile fork.
 * The UI labels the result as a v1 slice so it cannot be mistaken for a
 * proven Bambu Studio/Orca parity result.
 */
public final class Slicer {
    public static final class Config {
        public float layerHeight = 0.20f;
        public float firstLayerHeight = 0.20f;
        public float nozzle = 0.40f;
        public float filamentDiameter = 1.75f;
        public float infill = 0.15f;
        public float bedX = 180f, bedY = 180f, bedZ = 180f;
        public String printer = "Bambu Lab A1 Mini";
        public String filament = "PLA";
        // These values are part of the selected material/process preset. They
        // are kept in the typed recipe so the native adapter cannot silently
        // fall back to zero-temperature or generic-motion defaults.
        public float nozzleTemperature = 220f;
        public float firstLayerNozzleTemperature = 220f;
        public float bedTemperature = 60f;
        public float firstLayerBedTemperature = 60f;
        public float extrusionMultiplier = 0.98f;
        public float maxVolumetricSpeed = 21f;
        public float travelSpeed = 700f;
        public float outerWallSpeed = 200f;
        public float innerWallSpeed = 300f;
        public float infillSpeed = 270f;
        public float initialLayerSpeed = 50f;
        public float fanMinPercent = 60f;
        public float fanMaxPercent = 80f;
        public boolean supports;
        public float supportThresholdDegrees = 30f;
        public int perimeters = 2;
        public int topLayers = 5;
        public int bottomLayers = 3;
        /** Additional safe scalar settings projected from the selected profile. */
        public final LinkedHashMap<String, String> nativeSettings = new LinkedHashMap<>();

        public Config copy() {
            Config copy = new Config();
            copy.layerHeight = layerHeight;
            copy.firstLayerHeight = firstLayerHeight;
            copy.nozzle = nozzle;
            copy.filamentDiameter = filamentDiameter;
            copy.infill = infill;
            copy.bedX = bedX;
            copy.bedY = bedY;
            copy.bedZ = bedZ;
            copy.printer = printer;
            copy.filament = filament;
            copy.nozzleTemperature = nozzleTemperature;
            copy.firstLayerNozzleTemperature = firstLayerNozzleTemperature;
            copy.bedTemperature = bedTemperature;
            copy.firstLayerBedTemperature = firstLayerBedTemperature;
            copy.extrusionMultiplier = extrusionMultiplier;
            copy.maxVolumetricSpeed = maxVolumetricSpeed;
            copy.travelSpeed = travelSpeed;
            copy.outerWallSpeed = outerWallSpeed;
            copy.innerWallSpeed = innerWallSpeed;
            copy.infillSpeed = infillSpeed;
            copy.initialLayerSpeed = initialLayerSpeed;
            copy.fanMinPercent = fanMinPercent;
            copy.fanMaxPercent = fanMaxPercent;
            copy.supports = supports;
            copy.supportThresholdDegrees = supportThresholdDegrees;
            copy.perimeters = perimeters;
            copy.topLayers = topLayers;
            copy.bottomLayers = bottomLayers;
            copy.nativeSettings.putAll(nativeSettings);
            return copy;
        }
    }

    public interface ProgressListener { void onProgress(int percent, String phase); }

    public static final class Point {
        public final float x, y;
        public Point(float x, float y) { this.x = x; this.y = y; }
    }

    public static final class Segment {
        public final Point a, b;
        public Segment(Point a, Point b) { this.a = a; this.b = b; }
    }

    public static final class Layer {
        public final int index;
        /** Height of its paths above the plate, in millimetres. */
        public float z;
        public final ArrayList<Segment> segments = new ArrayList<>();
        public final ArrayList<Segment> perimeterSegments = new ArrayList<>();
        public final ArrayList<Segment> supportSegments = new ArrayList<>();
        public Layer(int index, float z) { this.index = index; this.z = z; }
    }

    public static final class Result {
        public static final String PRINT_TIME_SOURCE_UNREPORTED = "unreported";
        public static final String PRINT_TIME_SOURCE_UNKNOWN = "engine_reported_unspecified";
        public static final String PRINT_TIME_SOURCE_ESTIMATED = "estimated_printing_time";
        public static final String PRINT_TIME_SOURCE_MODEL = "model_printing_time";
        public final String gcode;
        public final ArrayList<Layer> layers;
        public final float filamentMm;
        public final int warnings;
        public Result(String gcode, ArrayList<Layer> layers, float filamentMm, int warnings) {
            this(gcode, layers, filamentMm, warnings, ENGINE_ID, false, -1f, -1f);
        }
        public final String engineId;
        public final boolean engineVerified;
        public final float printTimeSeconds;
        /** Exact G-code header metric selected for {@link #printTimeSeconds}. */
        public final String printTimeSource;
        public final float travelMm;
        /** Positive E length tagged as support in the exported G-code, or -1 when unavailable. */
        public final float supportFilamentMm;
        /** Positive E length before the first model-layer marker, or -1 when unavailable. */
        public final float startupFilamentMm;
        public static String normalizePrintTimeSource(String value, float seconds) {
            if (seconds < 0f || Float.isNaN(seconds) || Float.isInfinite(seconds))
                return PRINT_TIME_SOURCE_UNREPORTED;
            if (PRINT_TIME_SOURCE_ESTIMATED.equals(value) || PRINT_TIME_SOURCE_MODEL.equals(value)
                    || PRINT_TIME_SOURCE_UNKNOWN.equals(value)) return value;
            return PRINT_TIME_SOURCE_UNKNOWN;
        }
        public Result(String gcode, ArrayList<Layer> layers, float filamentMm, int warnings,
                      String engineId, boolean engineVerified) {
            this(gcode, layers, filamentMm, warnings, engineId, engineVerified, -1f, -1f);
        }
        public Result(String gcode, ArrayList<Layer> layers, float filamentMm, int warnings,
                      String engineId, boolean engineVerified, float printTimeSeconds, float travelMm) {
            this(gcode, layers, filamentMm, warnings, engineId, engineVerified,
                    printTimeSeconds, printTimeSeconds >= 0f ? PRINT_TIME_SOURCE_UNKNOWN : PRINT_TIME_SOURCE_UNREPORTED,
                    travelMm);
        }
        public Result(String gcode, ArrayList<Layer> layers, float filamentMm, int warnings,
                      String engineId, boolean engineVerified, float printTimeSeconds,
                      String printTimeSource, float travelMm) {
            this(gcode, layers, filamentMm, warnings, engineId, engineVerified, printTimeSeconds,
                    printTimeSource, travelMm, -1f, -1f);
        }
        public Result(String gcode, ArrayList<Layer> layers, float filamentMm, int warnings,
                      String engineId, boolean engineVerified, float printTimeSeconds,
                      String printTimeSource, float travelMm, float supportFilamentMm,
                      float startupFilamentMm) {
            this(gcode, layers, filamentMm, warnings, engineId, engineVerified, printTimeSeconds, printTimeSource,
                    travelMm, supportFilamentMm, startupFilamentMm, -1);
        }
        /** How many layers from the bottom can be looked at in full when the file holds more paths than fit in memory; -1 when all can. */
        public final int previewLayers;
        private float[] pathBounds;
        private boolean pathBoundsKnown;
        public Result(String gcode, ArrayList<Layer> layers, float filamentMm, int warnings,
                      String engineId, boolean engineVerified, float printTimeSeconds,
                      String printTimeSource, float travelMm, float supportFilamentMm,
                      float startupFilamentMm, int previewLayers) {
            this.previewLayers = previewLayers;
            this.gcode = gcode; this.layers = layers; this.filamentMm = filamentMm; this.warnings = warnings;
            this.engineId = engineId; this.engineVerified = engineVerified;
            this.printTimeSeconds = printTimeSeconds;
            this.printTimeSource = normalizePrintTimeSource(printTimeSource, printTimeSeconds);
            this.travelMm = travelMm;
            this.supportFilamentMm = validOptionalLength(supportFilamentMm);
            this.startupFilamentMm = validOptionalLength(startupFilamentMm);
        }
        /** Left, front, right and back of the paths in the file; null when there are none. Worked out once. */
        synchronized float[] pathBounds() {
            if (!pathBoundsKnown) pathBounds = ViewCamera.bounds(layers);
            pathBoundsKnown = true;
            return pathBounds;
        }
        private static float validOptionalLength(float value) {
            return Float.isFinite(value) && value >= 0f ? value : -1f;
        }
    }

    private static final float EPS = 0.0001f;
    static final String ENGINE_ID = "alloy-legacy-offline";
    private static final String NOTE = "; note = ";
    /** Room between a support line and the model, so the two do not fuse. */
    private static final float SUPPORT_GAP_MM = 0.35f;
    private static final int MAX_SUPPORT_PROJECTIONS = 100_000;
    private static final int MAX_SUPPORT_SEGMENTS_PER_LAYER = 20_000;
    private static final long MAX_SUPPORT_WORK = 10_000_000L;
    /** The least lift between the finished top and the move to the corner; the G-code check allows none at the same height. */
    private static final float PARK_ROOM_MM = 0.2f;
    private static final int MAX_LAYERS = 5_000;
    /** A little under what the safety check reads, for the lines around the layers. */
    private static final long MAX_FILE_BYTES = 127L * 1024L * 1024L;
    private static final String FILE_TOO_LONG = "The file for this model would be over 128 MB. Use thicker layers or less infill, or make the model smaller.";
    private static final String TOO_MUCH_SUPPORT = "This model has more overhangs than supports can be made for in this version. Turn supports off, turn the model over, or use a model with fewer triangles.";

    private static int layerCount(float height, Config config) {
        return height <= config.firstLayerHeight ? 1 : 1 + (int) Math.ceil((height - config.firstLayerHeight) / config.layerHeight - 0.001f);
    }

    /** The nozzle has to lift clear of the finished top before it moves aside, or it drags across it. */
    private static boolean canPark(int layers, Config config) {
        return config.firstLayerHeight + (layers - 1) * config.layerHeight <= config.bedZ - PARK_ROOM_MM + EPS;
    }

    private static String tooTallToPark(MeshModel mesh, Config config) {
        double most = config.firstLayerHeight + Math.floor((config.bedZ - PARK_ROOM_MM - config.firstLayerHeight) / config.layerHeight + 1e-3) * config.layerHeight;
        return String.format(Locale.US, "The model is %.1f mm tall. Above it the nozzle needs room to lift off the finished top, so the most for this printer and recipe is %.1f mm.",
                mesh.maxZ - mesh.minZ, Math.floor(most * 10d + 1e-3) / 10d);
    }

    private static String tooManyLayers(int layers) {
        return String.format(Locale.US, "This model would need %,d layers. The limit is %,d, so use thicker layers or make the model smaller.", layers, MAX_LAYERS);
    }

    /** Why this engine will not slice the model, or null when it will. The review before slicing asks, so nobody waits for a refusal. */
    static String refusal(MeshModel mesh, Config config) {
        int layers = layerCount(mesh.maxZ - mesh.minZ, config);
        if (layers > MAX_LAYERS) return tooManyLayers(layers);
        if (!canPark(layers, config)) return tooTallToPark(mesh, config);
        if (!config.supports) return null;
        try {
            return (long) collectSupportProjections(FaceDirections.outwards(mesh), config).size() * layers > MAX_SUPPORT_WORK ? TOO_MUCH_SUPPORT : null;
        } catch (IllegalArgumentException error) {
            return error.getMessage();
        }
    }

    public Result slice(MeshModel mesh, Config config, ProgressListener listener) {
        validate(mesh, config);
        if (mesh.vertices.length == 0 || mesh.triangles.length == 0) throw new IllegalArgumentException("Empty mesh");
        float height = mesh.maxZ - mesh.minZ;
        if (height <= EPS) throw new IllegalArgumentException("Model has no height");
        // A body that was saved inside out has its undersides facing up, and beside others it can pass for a hollow.
        mesh = FaceDirections.outwards(mesh);
        int layerCount = layerCount(height, config);
        if (layerCount > MAX_LAYERS) throw new IllegalArgumentException(tooManyLayers(layerCount));
        if (height <= config.bedZ && !canPark(layerCount, config)) throw new IllegalArgumentException(tooTallToPark(mesh, config));
        ArrayList<SupportProjection> supportProjections = config.supports
                ? collectSupportProjections(mesh, config) : new ArrayList<>();
        if (config.supports && (long) supportProjections.size() * layerCount > MAX_SUPPORT_WORK)
            throw new IllegalArgumentException(TOO_MUCH_SUPPORT);
        float width = mesh.maxX - mesh.minX, depth = mesh.maxY - mesh.minY;
        if (width > config.bedX || depth > config.bedY || height > config.bedZ)
            throw new IllegalArgumentException(String.format(Locale.US,
                    "Model is %.1f × %.1f × %.1f mm; %s volume is %.0f × %.0f × %.0f mm",
                    width, depth, height, config.printer, config.bedX, config.bedY, config.bedZ));
        float shiftX = config.bedX / 2f - (mesh.minX + mesh.maxX) / 2f;
        float shiftY = config.bedY / 2f - (mesh.minY + mesh.maxY) / 2f;
        ArrayList<Layer> layers = new ArrayList<>();
        LongText text = new LongText();
        StringBuilder out = text.now;
        out.append("; Alloy v1 offline slice\n");
        out.append("; printer = ").append(plain(config.printer)).append("\n");
        out.append("; filament = ").append(plain(config.filament)).append("\n");
        out.append("; layer_height = ").append(String.format(Locale.US, "%.2f", config.layerHeight)).append("\n");
        out.append("; first_layer_height = ").append(String.format(Locale.US, "%.2f", config.firstLayerHeight)).append("\n");
        out.append("; WARNING: validate this artifact before physical printing\n");
        if (config.supports) {
            out.append("; support_mode = conservative_grid\n");
            out.append("; support_projections = ").append(supportProjections.size()).append("\n");
            out.append("; WARNING: fallback supports are conservative and not production-equivalent\n");
        }
        out.append(String.format(Locale.US, "M140 S%.0f\nM104 S%.0f\nM190 S%.0f\nM109 S%.0f\n", config.firstLayerBedTemperature,
                config.firstLayerNozzleTemperature, config.firstLayerBedTemperature, config.firstLayerNozzleTemperature));
        out.append("G28\nG90\nM83\nG92 E0\nM107\n");
        Path path = new Path(text, config);
        int thinLayers = 0, openLayers = 0;
        float[] planes = new float[layerCount];
        for (int layerIndex = 0; layerIndex < layerCount; layerIndex++)
            planes[layerIndex] = mesh.minZ + Math.min(height - EPS, layerIndex == 0 ? config.firstLayerHeight * 0.5f
                    : config.firstLayerHeight + (layerIndex - 0.5f) * config.layerHeight);
        Cuts cuts = new Cuts(mesh, planes);
        for (int layerIndex = 0; layerIndex < layerCount; layerIndex++) {
            if (layerIndex == 1) {
                out.append(String.format(Locale.US, "M104 S%.0f\nM140 S%.0f\nM106 S%.0f\n",
                        config.nozzleTemperature, config.bedTemperature, config.fanMaxPercent * 2.55f));
            }
            Layer layer = new Layer(layerIndex, layerIndex == 0
                    ? config.firstLayerHeight
                    : config.firstLayerHeight + layerIndex * config.layerHeight);
            LayerOutline outline = cuts.outline(layerIndex, shiftX, shiftY);
            float layerHeight = layerIndex == 0 ? config.firstLayerHeight : config.layerHeight;
            if (config.supports) addSupportSegments(layer, supportProjections, mesh.minZ, shiftX, shiftY, config, outline);
            // Each line is as wide as the nozzle, so the first one runs half a width inside for the part to come out at its own size.
            ArrayList<ArrayList<Segment>> walls = new ArrayList<>();
            if (outline.closed) {
                for (int wall = 0; wall < config.perimeters; wall++) {
                    ArrayList<Segment> line = outline.wall((wall + 0.5) * config.nozzle);
                    if (wall == 0 && outline.lastWallWasThin()) thinLayers++;
                    if (line.isEmpty()) break;
                    walls.add(line);
                }
            } else if (!outline.isEmpty()) {
                openLayers++;
                walls.add(outline.segments());
            }
            out.append(";LAYER:").append(layerIndex).append("\n");
            out.append(String.format(Locale.US, "G1 Z%.3f F720\n", layer.z));
            boolean firstLayer = layerIndex == 0;
            if (!layer.supportSegments.isEmpty()) {
                out.append(";TYPE:Support material\n");
                path.print(layer.supportSegments, layerHeight, 0.75f, firstLayer ? config.initialLayerSpeed : config.infillSpeed);
            }
            for (int wall = 0; wall < walls.size(); wall++) {
                out.append(wall == 0 ? ";TYPE:Outer wall\n" : ";TYPE:Inner wall\n");
                path.print(walls.get(wall), layerHeight, 1f, firstLayer ? config.initialLayerSpeed
                        : wall == 0 ? config.outerWallSpeed : config.innerWallSpeed);
                layer.perimeterSegments.addAll(walls.get(wall));
                layer.segments.addAll(walls.get(wall));
            }
            boolean solidLayer = layerIndex < config.bottomLayers
                    || layerIndex >= Math.max(0, layerCount - config.topLayers);
            float effectiveInfill = solidLayer ? 1f : config.infill;
            if (effectiveInfill > 0.001f && !walls.isEmpty()) {
                float spacing = config.nozzle / effectiveInfill;
                // The lines end a quarter of a width into the innermost wall, so the two hold together.
                double inset = outline.closed ? (config.perimeters - 0.25) * config.nozzle : 0.5 * config.nozzle;
                ArrayList<Segment> infill = new ArrayList<>();
                // Every other layer runs crosswise: lines that all lie the same way only hold in one direction.
                boolean along = layerIndex % 2 == 0;
                double last = (along ? outline.maxY() : outline.maxX()) - inset;
                for (double at = (along ? outline.minY() : outline.minX()) + inset + 0.25 * config.nozzle; at <= last; at += spacing) {
                    checkCancelled();
                    for (double[] piece : along ? outline.clear(outline.minX() - 1, at, outline.maxX() + 1, at, inset)
                            : outline.clear(at, outline.minY() - 1, at, outline.maxY() + 1, inset)) {
                        if (piece[2] - piece[0] + piece[3] - piece[1] < 0.3 || !outline.inside((piece[0] + piece[2]) / 2, (piece[1] + piece[3]) / 2)) continue;
                        infill.add(new Segment(new Point((float) piece[0], (float) piece[1]), new Point((float) piece[2], (float) piece[3])));
                    }
                }
                if (!infill.isEmpty()) {
                    out.append(solidLayer ? ";TYPE:Solid infill\n" : ";TYPE:Sparse infill\n");
                    path.print(infill, layerHeight, 1f, firstLayer ? config.initialLayerSpeed : config.infillSpeed);
                    // Keep the preview model honest: infill is part of the inspected toolpath.
                    layer.segments.addAll(infill);
                }
            }
            layers.add(layer);
            if (text.length() > MAX_FILE_BYTES) throw new IllegalArgumentException(FILE_TOO_LONG);
            if (listener != null) listener.onProgress((layerIndex + 1) * 100 / layerCount, "Slicing layer " + (layerIndex + 1) + " / " + layerCount);
        }
        float timeSeconds = path.seconds + layerCount * 2.5f;
        StringBuilder head = new StringBuilder(String.format(Locale.US,
                "; estimated printing time (normal mode) = %dm %02ds\n; filament used [mm] = %.2f\n",
                (int) (timeSeconds / 60f), (int) timeSeconds % 60, path.filament));
        if (thinLayers > 0) head.append(NOTE).append("Some places are thinner than one line and are left out (").append(count(thinLayers)).append(").\n");
        if (openLayers > 0) head.append(NOTE).append("The model has gaps, so walls there are one line wide and slightly too big (").append(count(openLayers)).append(").\n");
        // Lift before the park move: at the last layer's height it would drag the hot nozzle across the finished top.
        float parkZ = Math.min(config.bedZ, layers.get(layers.size() - 1).z + 10f);
        out.append(String.format(Locale.US, "G1 E-1.0 F1800\nG1 Z%.3f F600\nG0 X0 Y0 F9000\nM104 S0\nM140 S0\nM107\nM84\n", parkZ));
        int warnings = layerCount == 1 || layers.get(0).segments.isEmpty() ? 1 : 0;
        if (config.supports) warnings++;
        if (thinLayers > 0) warnings++;
        if (openLayers > 0) warnings++;
        return new Result(text.finish(head.toString()), layers, path.filament, warnings,
                ENGINE_ID, false, timeSeconds,
                Result.PRINT_TIME_SOURCE_ESTIMATED, path.travel);
    }

    /** ASCII only: with a single other letter in it a phone keeps the whole file at two bytes for each character. */
    private static String plain(String name) { return name.replaceAll("\\s*[^\\x20-\\x7e]+\\s*", " - ").trim(); }

    private static String count(int layers) { return layers + (layers == 1 ? " layer" : " layers"); }

    /** What the engine had to leave out of this model, as written at the top of its file. */
    static ArrayList<String> notes(Result result) {
        ArrayList<String> notes = new ArrayList<>();
        if (result == null || result.gcode == null) return notes;
        String head = result.gcode.substring(0, Math.min(result.gcode.length(), 2_000));
        for (String line : head.split("\n")) if (line.startsWith(NOTE)) notes.add(line.substring(NOTE.length()).trim());
        return notes;
    }

    /**
     * What the recipe asks for that this engine does not do, in the recipe screen's words. Empty for any other engine.
     * Keep it in step with {@link #slice}: a setting leaves this list only when the paths follow it.
     */
    static ArrayList<String> unusedSettings(Config config, Result result) {
        ArrayList<String> unused = new ArrayList<>();
        if (config == null || result == null || !ENGINE_ID.equals(result.engineId)) return unused;
        if (config.topLayers > 0 || config.bottomLayers > 0) unused.add("Solid layers on ledges and under roofs (only the very top and bottom are solid)");
        unused.add("Top and bottom surface pattern");
        unused.add("Seam position");
        unused.add("Bridge speed");
        unused.add("Default acceleration");
        unused.add("Minimum fan (the fan runs at the maximum after the first layer)");
        String ironing = config.nativeSettings.get("ironing");
        if (ironing != null && !"0".equals(ironing.trim()) && !"false".equalsIgnoreCase(ironing.trim())) unused.add("Ironing");
        if (config.supports) {
            unused.add("Support style, spacing, speeds and interface layers");
            unused.add("Support contact gaps");
            unused.add("Tree support geometry");
        }
        return unused;
    }

    /** Writes moves and keeps count of what they take. */
    private static final class Path {
        final LongText text;
        final StringBuilder out;
        final Config config;
        float x, y, filament, travel, seconds;

        Path(LongText text, Config config) { this.text = text; out = text.now; this.config = config; }

        void print(ArrayList<Segment> segments, float layerHeight, float flow, float requestedSpeed) {
            float speed = printSpeed(requestedSpeed, layerHeight, config);
            for (Segment s : segments) {
                float length = distance(s.a, s.b);
                float gap = distance(new Point(x, y), s.a);
                if (gap > 0.0005f) travel(out, s.a, gap, filament > 0f, config);
                float e = extrusion(length, layerHeight, config) * flow;
                DecimalText.append(out.append("G1 X"), s.b.x, 3);
                DecimalText.append(out.append(" Y"), s.b.y, 3);
                DecimalText.append(out.append(" E"), e, 5);
                DecimalText.append(out.append(" F"), speed * 60f, 0).append('\n');
                text.tidy();
                filament += e;
                travel += gap;
                seconds += gap / config.travelSpeed + length / speed;
                x = s.b.x; y = s.b.y;
            }
        }
    }

    /**
     * The model cut by level planes, from the bottom up. Each layer looks only at the triangles that reach it, so the work follows the
     * size of the outlines and not the number of triangles times the number of layers.
     */
    private static final class Cuts {
        private final MeshModel mesh;
        private final float[] planes;
        /** The last layer each triangle reaches. */
        private final int[] last;
        /** Triangles by the first layer they reach: those of layer n are order[starts[n]] up to order[starts[n + 1]], in model order. */
        private final int[] starts, order;
        private int[] active = new int[256], merged = new int[256];
        private int activeCount;

        Cuts(MeshModel mesh, float[] planes) {
            this.mesh = mesh;
            this.planes = planes;
            int count = mesh.triangles.length / 3;
            int[] first = new int[count];
            last = new int[count];
            starts = new int[planes.length + 1];
            for (int triangle = 0; triangle < count; triangle++) {
                if ((triangle & 0x3fff) == 0) checkCancelled();
                float a = z(triangle * 3), b = z(triangle * 3 + 1), c = z(triangle * 3 + 2);
                // A corner on the plane counts as above it, so the planes that cut are those above the lowest corner, up to the highest.
                first[triangle] = planesUpTo(Math.min(a, Math.min(b, c)));
                last[triangle] = planesUpTo(Math.max(a, Math.max(b, c))) - 1;
                if (first[triangle] <= last[triangle]) starts[first[triangle]]++;
            }
            for (int layer = 1; layer < starts.length; layer++) starts[layer] += starts[layer - 1];
            order = new int[starts[planes.length]];
            for (int triangle = count - 1; triangle >= 0; triangle--)
                if (first[triangle] <= last[triangle]) order[--starts[first[triangle]]] = triangle;
        }

        private float z(int corner) { return mesh.vertices[mesh.triangles[corner] * 3 + 2]; }

        private int planesUpTo(float height) {
            int low = 0, high = planes.length;
            while (low < high) {
                int middle = (low + high) >>> 1;
                if (planes[middle] <= height) low = middle + 1; else high = middle;
            }
            return low;
        }

        /**
         * A corner exactly on the plane counts as above it, so every triangle gives one line or none and the lines meet: a flat ledge at
         * that height adds nothing of its own. Ask for the layers in order.
         */
        LayerOutline outline(int layer, float shiftX, float shiftY) {
            checkCancelled();
            advance(layer);
            float plane = planes[layer];
            float[] v = mesh.vertices;
            ArrayList<Segment> raw = new ArrayList<>(activeCount);
            for (int index = 0; index < activeCount; index++) {
                int t = active[index] * 3;
                int a = mesh.triangles[t] * 3, b = mesh.triangles[t + 1] * 3, c = mesh.triangles[t + 2] * 3;
                boolean aboveA = v[a + 2] >= plane, aboveB = v[b + 2] >= plane, aboveC = v[c + 2] >= plane;
                if (aboveA == aboveB && aboveB == aboveC) continue;
                // Turn the triangle until its first corner is the one alone on its side.
                if (aboveB != aboveA && aboveB != aboveC) { int first = a; a = b; b = c; c = first; }
                else if (aboveC != aboveA && aboveC != aboveB) { int first = c; c = b; b = a; a = first; }
                Point one = crossing(v, a, b, plane, shiftX, shiftY), two = crossing(v, a, c, plane, shiftX, shiftY);
                boolean above = v[a + 2] >= plane;
                raw.add(above ? new Segment(one, two) : new Segment(two, one));
            }
            return new LayerOutline(raw);
        }

        /** Drops the triangles that end below this layer and takes in the ones that start here, all still in model order. */
        private void advance(int layer) {
            int from = starts[layer], to = starts[layer + 1], count = 0;
            if (merged.length < activeCount + to - from) merged = new int[(activeCount + to - from) * 2];
            for (int index = 0; index < activeCount || from < to; ) {
                if (index < activeCount && last[active[index]] < layer) index++;
                else if (from == to || index < activeCount && active[index] < order[from]) merged[count++] = active[index++];
                else merged[count++] = order[from++];
            }
            int[] spare = active;
            active = merged; merged = spare;
            activeCount = count;
        }
    }

    private static void checkCancelled() {
        if (Thread.currentThread().isInterrupted()) throw new java.util.concurrent.CancellationException("Slice cancelled");
    }

    /** Worked out from the lower corner, so both triangles on an edge give the same point. */
    private static Point crossing(float[] v, int first, int second, float plane, float shiftX, float shiftY) {
        int low = v[first + 2] < plane ? first : second, high = low == first ? second : first;
        double part = ((double) plane - v[low + 2]) / ((double) v[high + 2] - v[low + 2]);
        return new Point((float) (v[low] + part * ((double) v[high] - v[low]) + shiftX),
                (float) (v[low + 1] + part * ((double) v[high + 1] - v[low + 1]) + shiftY));
    }

    static void validate(MeshModel mesh, Config config) {
        if (mesh == null) throw new IllegalArgumentException("No model selected");
        if (config == null) throw new IllegalArgumentException("No print recipe selected");
        if (!finite(config.layerHeight) || config.layerHeight < 0.01f || config.layerHeight > 2f
                || !finite(config.firstLayerHeight) || config.firstLayerHeight < 0.01f || config.firstLayerHeight > 2f)
            throw new IllegalArgumentException("Layer height must be between 0.01 and 2.00 mm");
        if (!finite(config.nozzle) || config.nozzle <= 0f || config.nozzle > 2f)
            throw new IllegalArgumentException("Nozzle diameter is invalid");
        if (!finite(config.filamentDiameter) || config.filamentDiameter < 1f || config.filamentDiameter > 4f)
            throw new IllegalArgumentException("Filament diameter is invalid");
        if (!finite(config.infill) || config.infill < 0f || config.infill > 1f)
            throw new IllegalArgumentException("Infill must be between 0 and 100 percent");
        if (!finite(config.nozzleTemperature) || config.nozzleTemperature < 0f || config.nozzleTemperature > 400f
                || !finite(config.firstLayerNozzleTemperature) || config.firstLayerNozzleTemperature < 0f || config.firstLayerNozzleTemperature > 400f
                || !finite(config.bedTemperature) || config.bedTemperature < 0f || config.bedTemperature > 150f
                || !finite(config.firstLayerBedTemperature) || config.firstLayerBedTemperature < 0f || config.firstLayerBedTemperature > 150f)
            throw new IllegalArgumentException("Temperature values are invalid");
        if (!finite(config.extrusionMultiplier) || config.extrusionMultiplier <= 0f || config.extrusionMultiplier > 2f
                || !finite(config.maxVolumetricSpeed) || config.maxVolumetricSpeed <= 0f || config.maxVolumetricSpeed > 200f
                || !finite(config.travelSpeed) || config.travelSpeed <= 0f || config.travelSpeed > 2_000f
                || !finite(config.outerWallSpeed) || config.outerWallSpeed <= 0f || config.outerWallSpeed > 1_000f
                || !finite(config.innerWallSpeed) || config.innerWallSpeed <= 0f || config.innerWallSpeed > 1_000f
                || !finite(config.infillSpeed) || config.infillSpeed <= 0f || config.infillSpeed > 1_000f
                || !finite(config.initialLayerSpeed) || config.initialLayerSpeed <= 0f || config.initialLayerSpeed > 1_000f
                || !finite(config.fanMinPercent) || config.fanMinPercent < 0f || config.fanMinPercent > 100f
                || !finite(config.fanMaxPercent) || config.fanMaxPercent < 0f || config.fanMaxPercent > 100f
                || config.fanMinPercent > config.fanMaxPercent)
            throw new IllegalArgumentException("Motion, extrusion or cooling values are invalid");
        if (!finite(config.supportThresholdDegrees) || config.supportThresholdDegrees < 0f || config.supportThresholdDegrees > 90f)
            throw new IllegalArgumentException("Support threshold must be between 0 and 90 degrees");
        if (config.perimeters < 1 || config.perimeters > 20 || config.topLayers < 0 || config.topLayers > 100
                || config.bottomLayers < 0 || config.bottomLayers > 100)
            throw new IllegalArgumentException("Wall or solid-layer count is invalid");
        if (!finite(config.bedX) || !finite(config.bedY) || !finite(config.bedZ)
                || config.bedX <= 0f || config.bedY <= 0f || config.bedZ <= 0f)
            throw new IllegalArgumentException("Build volume is invalid");
        if (config.printer == null || config.printer.trim().length() == 0
                || config.filament == null || config.filament.trim().length() == 0)
            throw new IllegalArgumentException("Printer and filament names are required");
        for (int index : mesh.triangles) {
            if (index < 0 || index * 3 + 2 >= mesh.vertices.length)
                throw new IllegalArgumentException("Mesh contains an invalid triangle index");
        }
    }

    private static boolean finite(float value) {
        return !Float.isNaN(value) && !Float.isInfinite(value);
    }

    private static ArrayList<SupportProjection> collectSupportProjections(MeshModel mesh, Config config) {
        ArrayList<SupportProjection> result = new ArrayList<>();
        for (int t = 0; t < mesh.triangles.length; t += 3) {
            int ia = mesh.triangles[t] * 3, ib = mesh.triangles[t + 1] * 3, ic = mesh.triangles[t + 2] * 3;
            float abx = mesh.vertices[ib] - mesh.vertices[ia];
            float aby = mesh.vertices[ib + 1] - mesh.vertices[ia + 1];
            float abz = mesh.vertices[ib + 2] - mesh.vertices[ia + 2];
            float acx = mesh.vertices[ic] - mesh.vertices[ia];
            float acy = mesh.vertices[ic + 1] - mesh.vertices[ia + 1];
            float acz = mesh.vertices[ic + 2] - mesh.vertices[ia + 2];
            float nx = aby * acz - abz * acy;
            float ny = abz * acx - abx * acz;
            float nz = abx * acy - aby * acx;
            float normalLength = (float) Math.sqrt(nx * nx + ny * ny + nz * nz);
            if (normalLength <= EPS || nz >= -EPS) continue;
            float downward = -nz / normalLength;
            float angle = (float) Math.toDegrees(Math.acos(Math.max(0f, Math.min(1f, downward))));
            if (angle > config.supportThresholdDegrees) continue;
            float maxZ = Math.max(mesh.vertices[ia + 2], Math.max(mesh.vertices[ib + 2], mesh.vertices[ic + 2]));
            if (maxZ <= mesh.minZ + config.firstLayerHeight + EPS) continue;
            result.add(new SupportProjection(
                    mesh.vertices[ia], mesh.vertices[ia + 1], mesh.vertices[ia + 2],
                    mesh.vertices[ib], mesh.vertices[ib + 1], mesh.vertices[ib + 2],
                    mesh.vertices[ic], mesh.vertices[ic + 1], mesh.vertices[ic + 2]));
            if (result.size() > MAX_SUPPORT_PROJECTIONS)
                throw new IllegalArgumentException(TOO_MUCH_SUPPORT);
        }
        return result;
    }

    private static void addSupportSegments(Layer layer, ArrayList<SupportProjection> projections,
                                           float modelMinZ, float shiftX, float shiftY, Config config,
                                           LayerOutline outline) {
        if (projections.isEmpty()) return;
        float spacing = Math.max(2.5f, config.nozzle * 5f);
        float supportZ = modelMinZ + layer.z;
        TreeMap<Integer, ArrayList<float[]>> lines = new TreeMap<>();
        for (SupportProjection projection : projections) {
            // A sloped overhang is held along its slope: under each spot support goes up to the height of the face there.
            float lowest = supportZ + config.layerHeight * 0.75f;
            if (lowest >= projection.maxZ()) continue;
            float minY = Math.max(0f, projection.minY() + shiftY);
            float maxY = Math.min(config.bedY, projection.maxY() + shiftY);
            for (int line = (int) Math.floor(minY / spacing); (line + 0.5f) * spacing <= maxY + EPS; line++) {
                float[] xs = supportIntersections(projection, (line + 0.5f) * spacing - shiftY, lowest);
                if (xs == null) continue;
                float left = Math.max(0f, Math.min(config.bedX, xs[0] + shiftX));
                float right = Math.max(0f, Math.min(config.bedX, xs[1] + shiftX));
                if (right > left) lines.computeIfAbsent(line, ignored -> new ArrayList<>()).add(new float[]{left, right});
            }
        }
        float shortest = Math.max(0.3f, config.nozzle * 0.5f);
        for (Map.Entry<Integer, ArrayList<float[]>> line : lines.entrySet()) {
            float y = (line.getKey() + 0.5f) * spacing;
            for (float[] stretch : joined(line.getValue())) {
                // Support goes round the model, never through it.
                for (double[] piece : outline.clear(stretch[0], y, stretch[1], y, config.nozzle * 0.5 + SUPPORT_GAP_MM)) {
                    if (piece[2] - piece[0] < shortest) continue;
                    if (outline.closed && outline.inside((piece[0] + piece[2]) / 2, y)) continue;
                    Segment support = new Segment(new Point((float) piece[0], y), new Point((float) piece[2], y));
                    layer.supportSegments.add(support);
                    layer.segments.add(support);
                    if (layer.supportSegments.size() > MAX_SUPPORT_SEGMENTS_PER_LAYER)
                        throw new IllegalArgumentException(TOO_MUCH_SUPPORT);
                }
            }
        }
    }

    /** Stretches of one line that touch or overlap, as one. */
    private static ArrayList<float[]> joined(ArrayList<float[]> stretches) {
        stretches.sort((first, second) -> Float.compare(first[0], second[0]));
        ArrayList<float[]> result = new ArrayList<>();
        for (float[] stretch : stretches) {
            float[] last = result.isEmpty() ? null : result.get(result.size() - 1);
            if (last != null && stretch[0] <= last[1] + 0.01f) last[1] = Math.max(last[1], stretch[1]);
            else result.add(stretch);
        }
        return result;
    }

    /** Where a line along X runs under the part of the triangle that is higher than a height: from and to, or null. */
    private static float[] supportIntersections(SupportProjection triangle, float y, float above) {
        float[] crossings = new float[6];
        int count = 0;
        count = addSupportEdge(crossings, count, triangle.ax, triangle.ay, triangle.az, triangle.bx, triangle.by, triangle.bz, y);
        count = addSupportEdge(crossings, count, triangle.bx, triangle.by, triangle.bz, triangle.cx, triangle.cy, triangle.cz, y);
        count = addSupportEdge(crossings, count, triangle.cx, triangle.cy, triangle.cz, triangle.ax, triangle.ay, triangle.az, y);
        if (count < 4) return null;
        boolean ordered = crossings[0] <= crossings[2];
        float left = crossings[ordered ? 0 : 2], leftZ = crossings[ordered ? 1 : 3];
        float right = crossings[ordered ? 2 : 0], rightZ = crossings[ordered ? 3 : 1];
        if (leftZ <= above && rightZ <= above) return null;
        if (leftZ < above) left += (right - left) * (above - leftZ) / (rightZ - leftZ);
        else if (rightZ < above) right -= (right - left) * (above - rightZ) / (leftZ - rightZ);
        return new float[]{left, right};
    }

    private static int addSupportEdge(float[] crossings, int count, float ax, float ay, float az,
                                      float bx, float by, float bz, float y) {
        if ((ay <= y && by > y) || (by <= y && ay > y)) {
            float share = (y - ay) / (by - ay);
            crossings[count++] = ax + share * (bx - ax);
            crossings[count++] = az + share * (bz - az);
        }
        return count;
    }

    private static final class SupportProjection {
        final float ax, ay, az, bx, by, bz, cx, cy, cz;

        SupportProjection(float ax, float ay, float az, float bx, float by, float bz, float cx, float cy, float cz) {
            this.ax = ax; this.ay = ay; this.az = az;
            this.bx = bx; this.by = by; this.bz = bz;
            this.cx = cx; this.cy = cy; this.cz = cz;
        }

        float maxZ() { return Math.max(az, Math.max(bz, cz)); }

        float minY() { return Math.min(ay, Math.min(by, cy)); }
        float maxY() { return Math.max(ay, Math.max(by, cy)); }
    }

    private static final float RETRACT_MM = 0.8f;
    /** A travel move. Beyond a few nozzle widths the filament is pulled back first and pushed on after, so nothing oozes across the gap. */
    private static void travel(StringBuilder out, Point to, float distance, boolean printing, Config c) {
        boolean retract = printing && distance > Math.max(1.5f, c.nozzle * 4f);
        if (retract) out.append(String.format(Locale.US, "G1 E-%.5f F1800\n", RETRACT_MM));
        DecimalText.append(out.append("G0 X"), to.x, 3);
        DecimalText.append(out.append(" Y"), to.y, 3);
        DecimalText.append(out.append(" F"), c.travelSpeed * 60f, 0).append('\n');
        if (retract) out.append(String.format(Locale.US, "G1 E%.5f F1800\n", RETRACT_MM));
    }

    private static float extrusion(float length, float height, Config c) {
        float beadArea = height * c.nozzle;
        float filamentArea = (float) (Math.PI * Math.pow(c.filamentDiameter / 2.0, 2));
        return length * beadArea / filamentArea * c.extrusionMultiplier;
    }

    private static float printSpeed(float requested, float layerHeight, Config c) {
        float volumetricLimit = c.maxVolumetricSpeed / Math.max(0.0001f, layerHeight * c.nozzle);
        return Math.min(requested, volumetricLimit);
    }

    private static float distance(Point a, Point b) {
        return (float) Math.hypot(a.x - b.x, a.y - b.y);
    }
}
