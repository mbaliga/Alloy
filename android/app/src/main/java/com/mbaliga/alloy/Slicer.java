package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Locale;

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
        /** What presets start from, and what their 0, "automatic", stands for here. */
        static final float AUTOMATIC_SUPPORT_ANGLE = 30f;

        /** The angle supports are planned with. */
        float supportAngle() { return supportThresholdDegrees > 0f ? supportThresholdDegrees : AUTOMATIC_SUPPORT_ANGLE; }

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
        /** How wide the line is, as a share of the nozzle: walls that fill a thin place from side to side are a little wider or narrower. */
        final float width;
        public Segment(Point a, Point b) { this(a, b, 1f); }
        Segment(Point a, Point b, float width) { this.a = a; this.b = b; this.width = width; }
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
    /** The least lift between the finished top and the move to the corner; the G-code check allows none at the same height. */
    private static final float PARK_ROOM_MM = 0.2f;
    private static final int MAX_LAYERS = 5_000;
    /** A little under what the safety check reads, for the lines around the layers. */
    private static final long MAX_FILE_BYTES = 127L * 1024L * 1024L;
    private static final String FILE_TOO_LONG = "The file for this model would be over 128 MB. Use thicker layers or less infill, or make the model smaller.";
    static final String NOTHING_ON_THE_PLATE = "This model touches the plate only at a point or an edge, so nothing would hold its first layer. Lay it on a flat side, or turn supports on.";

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
        return !config.supports && layers > 0 && !touchesThePlate(FaceDirections.outwards(mesh), config) ? NOTHING_ON_THE_PLATE : null;
    }

    /** What of the shape will not come out as it is, for the review before slicing: what would be printed over nothing without supports, and
     *  flat places that stay open. {@code named} places that start in the air have been told already. */
    static ArrayList<String> review(MeshModel mesh, Config config, int named) {
        ArrayList<String> notes = new ArrayList<>();
        mesh = FaceDirections.outwards(mesh);
        float[] planes = new float[layerCount(mesh.maxZ - mesh.minZ, config)];
        for (int layer = 0; layer < planes.length; layer++) planes[layer] = plane(mesh, layer, config);
        Cuts cuts = new Cuts(mesh, planes);
        AirStarts air = new AirStarts(config.nozzle, false);
        OpenLedges ledges = new OpenLedges(config, planes.length);
        for (int layer = 0; layer < planes.length; layer++) {
            LayerOutline outline = cuts.outline(layer, 0f, 0f);
            float bottom = top(layer, config) - (layer == 0 ? config.firstLayerHeight : config.layerHeight);
            ledges.next(bottom, outline);
            if (!config.supports) air.next(bottom, outline, outline.closed ? outline.edge(config.perimeters, config.nozzle) : outline.segments(), new ArrayList<>());
        }
        if (air.count > named) notes.add(startNote(air, false));
        notes.addAll(air.reachNotes(false));
        if (ledges.note() != null) notes.add(ledges.note());
        if (ledges.roofNote() != null) notes.add(ledges.roofNote());
        return notes;
    }

    private static String startNote(AirStarts air, boolean supports) {
        return String.format(Locale.US, supports
                ? "%s in the air because no support could reach under it, the lowest at %.1f mm. Turn the model over."
                : "%s in the air, the lowest at %.1f mm. Turn supports on or turn the model over.",
                air.count == 1 ? "One place starts" : air.count + " places start", air.lowest);
    }

    private static boolean touchesThePlate(MeshModel mesh, Config config) {
        float[] shift = shift(mesh, config);
        LayerOutline outline = new Cuts(mesh, new float[]{plane(mesh, 0, config)}).outline(0, shift[0], shift[1]);
        return outline.closed ? !outline.walls(config.perimeters, config.nozzle).lines.isEmpty() : !outline.isEmpty();
    }

    /** Where a layer is cut: halfway up, but never above the model. */
    private static float plane(MeshModel mesh, int layer, Config config) {
        return mesh.minZ + Math.min(mesh.maxZ - mesh.minZ - EPS, layer == 0 ? config.firstLayerHeight * 0.5f
                : config.firstLayerHeight + (layer - 0.5f) * config.layerHeight);
    }

    private static float top(int layer, Config config) { return config.firstLayerHeight + layer * config.layerHeight; }

    /** Goes through the layers once before any is written, because support has to start on the plate, far below what it is for. */
    private static void holdWhatHangs(MeshModel mesh, float[] planes, float shiftX, float shiftY, SupportPlan support, Config config, ProgressListener listener) {
        // A line that is left out for what is above it may have been what something below stood on, so then look once more.
        if (hold(mesh, planes, shiftX, shiftY, support, config, listener)) hold(mesh, planes, shiftX, shiftY, support, config, listener);
    }

    private static boolean hold(MeshModel mesh, float[] planes, float shiftX, float shiftY, SupportPlan support, Config config, ProgressListener listener) {
        Cuts cuts = new Cuts(mesh, planes);
        AirStarts air = new AirStarts(config.nozzle, true);
        boolean changed = false;
        for (int layer = 0; layer < planes.length; layer++) {
            LayerOutline outline = cuts.outline(layer, shiftX, shiftY);
            float z = top(layer, config);
            ArrayList<Segment> outer = outline.closed ? outline.edge(config.perimeters, config.nozzle) : outline.segments();
            // Support ends a layer below what it holds. Under the second layer there is only one, so there it comes right up.
            float height = layer == 1 ? z : planes[layer] - mesh.minZ;
            for (ArrayList<Segment> wall : air.next(z, outline, outer, support.segments(z, outline, outer)))
                support.hold(wall, height);
            support.holdTails(air.tails, height);
            changed |= support.settle(z, outline);
            if (listener != null) listener.onProgress(0, "Finding what needs support \u00b7 layer " + (layer + 1) + " / " + planes.length);
        }
        return changed;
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
        float width = mesh.maxX - mesh.minX, depth = mesh.maxY - mesh.minY;
        if (width > config.bedX || depth > config.bedY || height > config.bedZ)
            throw new IllegalArgumentException(String.format(Locale.US,
                    "Model is %.1f × %.1f × %.1f mm; %s volume is %.0f × %.0f × %.0f mm",
                    width, depth, height, config.printer, config.bedX, config.bedY, config.bedZ));
        float[] shift = shift(mesh, config);
        float shiftX = shift[0], shiftY = shift[1];
        SupportPlan support = new SupportPlan(mesh, config, shiftX, shiftY, layerCount);
        float[] planes = new float[layerCount];
        for (int layerIndex = 0; layerIndex < layerCount; layerIndex++) planes[layerIndex] = plane(mesh, layerIndex, config);
        if (config.supports) holdWhatHangs(mesh, planes, shiftX, shiftY, support, config, listener);
        AirStarts air = new AirStarts(config.nozzle, false);
        OpenLedges ledges = new OpenLedges(config, layerCount);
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
            out.append("; support_projections = ").append(support.size()).append("\n");
            out.append("; WARNING: fallback supports are conservative and not production-equivalent\n");
        }
        out.append(String.format(Locale.US, "M140 S%.0f\nM104 S%.0f\nM190 S%.0f\nM109 S%.0f\n", config.firstLayerBedTemperature,
                config.firstLayerNozzleTemperature, config.firstLayerBedTemperature, config.firstLayerNozzleTemperature));
        out.append("G28\nG90\nM83\nG92 E0\nM107\n");
        Path path = new Path(text, config);
        int thinLayers = 0, openLayers = 0, unevenLayers = 0;
        Cuts cuts = new Cuts(mesh, planes);
        for (int layerIndex = 0; layerIndex < layerCount; layerIndex++) {
            if (layerIndex == 1) {
                out.append(String.format(Locale.US, "M104 S%.0f\nM140 S%.0f\nM106 S%.0f\n",
                        config.nozzleTemperature, config.bedTemperature, config.fanMaxPercent * 2.55f));
            }
            Layer layer = new Layer(layerIndex, top(layerIndex, config));
            LayerOutline outline = cuts.outline(layerIndex, shiftX, shiftY);
            float layerHeight = layerIndex == 0 ? config.firstLayerHeight : config.layerHeight;
            // Each line is as wide as the nozzle, so the first one runs half a width inside for the part to come out at its own size.
            LayerOutline.Walls made = outline.closed ? outline.walls(config.perimeters, config.nozzle) : null;
            ArrayList<ArrayList<Segment>> walls = made != null ? made.lines : new ArrayList<>();
            ArrayList<Segment> edge = made != null ? outline.edge(config.perimeters, config.nozzle) : outline.segments();
            if (made != null) {
                if (made.leftOut) thinLayers++;
            } else if (!outline.isEmpty()) {
                openLayers++;
                walls.add(outline.segments());
            }
            if (config.supports) layer.supportSegments.addAll(support.segments(layer.z, outline, edge));
            layer.segments.addAll(layer.supportSegments);
            air.next(layer.z - layerHeight, outline, edge, layer.supportSegments);
            ledges.next(layer.z - layerHeight, outline);
            if (layerIndex == 0 && walls.isEmpty() && layer.supportSegments.isEmpty()) throw new IllegalArgumentException(NOTHING_ON_THE_PLATE);
            out.append(";LAYER:").append(layerIndex).append("\n");
            out.append(String.format(Locale.US, "G1 Z%.3f F%.0f\n", layer.z, LIFT_SPEED * 60f));
            path.clock.stopFor(layerHeight, LIFT_SPEED);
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
                    for (double[] whole : along ? outline.clear(outline.minX() - 1, at, outline.maxX() + 1, at, inset)
                            : outline.clear(at, outline.minY() - 1, at, outline.maxY() + 1, inset)) for (double[] piece : made == null ? java.util.Collections.singletonList(whole) : made.between(whole)) {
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
            if (made != null && !fits(layer, outline.area(), config.nozzle, effectiveInfill > 0.99f)) unevenLayers++;
            layers.add(layer);
            if (text.length() > MAX_FILE_BYTES) throw new IllegalArgumentException(FILE_TOO_LONG);
            if (listener != null) listener.onProgress((layerIndex + 1) * 100 / layerCount, "Slicing layer " + (layerIndex + 1) + " / " + layerCount);
        }
        float timeSeconds = (float) path.clock.seconds();
        StringBuilder head = new StringBuilder(String.format(Locale.US,
                "; estimated printing time (normal mode) = %dm %02ds\n; filament used [mm] = %.2f\n",
                (int) (timeSeconds / 60f), (int) timeSeconds % 60, path.filament));
        ArrayList<String> notes = new ArrayList<>();
        if (thinLayers > 0) notes.add("Some places are thinner than one line and are left out (" + count(thinLayers) + ").");
        if (unevenLayers > 0) notes.add("The lines of some layers do not add up to the shape there, so these come out too full or too thin (" + count(unevenLayers) + ").");
        if (openLayers > 0) notes.add("The model has gaps, so walls there are one line wide and slightly too big (" + count(openLayers) + ").");
        if (air.count > 0) notes.add(startNote(air, config.supports));
        notes.addAll(air.reachNotes(config.supports));
        if (ledges.note() != null) notes.add(ledges.note());
        if (ledges.roofNote() != null) notes.add(ledges.roofNote());
        for (String note : notes) head.append(NOTE).append(note).append("\n");
        // Lift before the park move: at the last layer's height it would drag the hot nozzle across the finished top.
        float parkZ = Math.min(config.bedZ, layers.get(layers.size() - 1).z + 10f);
        out.append(String.format(Locale.US, "G1 E-1.0 F1800\nG1 Z%.3f F600\nG0 X0 Y0 F9000\nM104 S0\nM140 S0\nM107\nM84\n", parkZ));
        return new Result(text.finish(head.toString()), layers, path.filament, notes.size(),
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
        String head = result.gcode.substring(0, Math.min(result.gcode.length(), 3_000));
        for (String line : head.split("\n")) {
            if (line.startsWith(NOTE)) notes.add(line.substring(NOTE.length()).trim());
            // The other engine writes its warnings as plain comments.
            else if (!ENGINE_ID.equals(result.engineId) && line.matches("(?i);.*\\bwarning\\b.*")) notes.add(line.replaceFirst("(?i)^;\\s*(warning\\s*:)?\\s*", ""));
        }
        return notes;
    }

    /**
     * What the recipe asks for that this engine does not do, in the recipe screen's words. Empty for any other engine.
     */
    static ArrayList<String> unusedSettings(Config config, Result result) {
        return config == null || result == null || !ENGINE_ID.equals(result.engineId) ? new ArrayList<>() : OfflineLimits.unused(config);
    }

    /** Whether the plastic of a layer is about what its shape holds: never much more, and where it is to be solid not much less. */
    private static boolean fits(Layer layer, double area, double nozzle, boolean solid) {
        double laid = 0;
        for (int index = layer.supportSegments.size(); index < layer.segments.size(); index++) {
            Segment line = layer.segments.get(index);
            laid += Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y) * line.width * nozzle;
        }
        // A speck, or a shape that one short line fills, says nothing.
        return area < 40 * nozzle * nozzle || laid <= area * 1.25 && (!solid || laid >= area * 0.75);
    }

    /** Writes moves and keeps count of what they take. */
    private static final class Path {
        final LongText text;
        final StringBuilder out;
        final Config config;
        final PrintClock clock;
        float x, y, filament, travel;

        Path(LongText text, Config config) {
            this.text = text;
            out = text.now;
            this.config = config;
            // Zero leaves the choice to the printer.
            float asked = FieldValues.first(config.nativeSettings.get(RecipeNumber.DEFAULT_ACCELERATION.key), 0f);
            clock = new PrintClock(asked > 0f ? asked : RecipeNumber.DEFAULT_ACCELERATION.usual);
        }

        void print(ArrayList<Segment> segments, float layerHeight, float flow, float requestedSpeed) {
            for (Segment s : segments) {
                float speed = printSpeed(requestedSpeed, layerHeight * Math.max(1f, s.width), config);
                float length = distance(s.a, s.b);
                float gap = distance(new Point(x, y), s.a);
                // Lines that meet in a corner may miss each other by a few thousandths; the next one then starts where this one ended.
                if (gap > 0.005f) travel(s.a, gap);
                float e = extrusion(length, layerHeight, config) * flow * s.width;
                DecimalText.append(out.append("G1 X"), s.b.x, 3);
                DecimalText.append(out.append(" Y"), s.b.y, 3);
                DecimalText.append(out.append(" E"), e, 5);
                DecimalText.append(out.append(" F"), speed * 60f, 0).append('\n');
                text.tidy();
                filament += e;
                travel += gap;
                clock.move(s.b.x - s.a.x, s.b.y - s.a.y, speed);
                x = s.b.x; y = s.b.y;
            }
        }

        /** Beyond a few nozzle widths the filament is pulled back first and pushed on after, so nothing oozes across the gap. */
        private void travel(Point to, float gap) {
            boolean retract = filament > 0f && gap > Math.max(1.5f, config.nozzle * 4f);
            if (retract) feed(-RETRACT_MM);
            DecimalText.append(out.append("G0 X"), to.x, 3);
            DecimalText.append(out.append(" Y"), to.y, 3);
            DecimalText.append(out.append(" F"), config.travelSpeed * 60f, 0).append('\n');
            clock.move(to.x - x, to.y - y, config.travelSpeed);
            if (retract) feed(RETRACT_MM);
        }

        private void feed(float length) {
            out.append(String.format(Locale.US, "G1 E%.5f F%.0f\n", length, RETRACT_SPEED * 60f));
            clock.stopFor(Math.abs(length), RETRACT_SPEED);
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

    /** How the advice ends for a model of several parts. */
    static final String ARRANGE = ", or arrange its parts.", KEPT_FREE = "Part of the model lies in ";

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
        float[] shift = shift(mesh, config);
        double[] reached = noPrintArea(config).reachedBy(mesh.vertices, mesh.triangles, shift[0], shift[1]);
        if (reached != null) throw new IllegalArgumentException(KEPT_FREE + NoPrintArea.place(reached, config.bedX, config.bedY)
                + ", which the printer keeps free. Turn the model or make it smaller" + (mesh.parts != null && mesh.parts.length > 1 ? ARRANGE : "."));
    }

    /** How far the model is moved for the print, by both engines and in the 3D view: its middle onto the middle of the plate, and from there
     *  no further than it takes to clear the part that the printer keeps free. */
    static float[] shift(MeshModel mesh, Config config) { return shift(mesh, config.bedX, config.bedY, noPrintArea(config)); }

    static float[] shift(MeshModel mesh, float bedX, float bedY, NoPrintArea noPrint) {
        float x = bedX / 2f - (mesh.minX + mesh.maxX) / 2f, y = bedY / 2f - (mesh.minY + mesh.maxY) / 2f;
        if (!noPrint.under(mesh.minX + x, mesh.minY + y, mesh.maxX + x, mesh.maxY + y) || noPrint.reachedBy(mesh.vertices, mesh.triangles, x, y) == null) return new float[]{x, y};
        float[] best = null;
        for (double[] box : noPrint.rectangles) {
            double[][] ways = {{box[2] - (mesh.minX + x), 0d}, {box[0] - (mesh.maxX + x), 0d}, {0d, box[3] - (mesh.minY + y)}, {0d, box[1] - (mesh.maxY + y)}};
            for (double[] way : ways) {
                float[] moved = {(float) (x + way[0]), (float) (y + way[1])};
                if (mesh.minX + moved[0] < -EPS || mesh.maxX + moved[0] > bedX + EPS || mesh.minY + moved[1] < -EPS || mesh.maxY + moved[1] > bedY + EPS
                        || best != null && Math.hypot(moved[0] - x, moved[1] - y) >= Math.hypot(best[0] - x, best[1] - y)
                        || noPrint.reachedBy(mesh.vertices, mesh.triangles, moved[0], moved[1]) != null) continue;
                best = moved;
            }
        }
        return best == null ? new float[]{x, y} : best;
    }

    static NoPrintArea noPrintArea(Config config) {
        return NoPrintArea.of(config.nativeSettings, GcodeSafetyValidator.printer(config.nativeSettings, config.printer), config.bedX, config.bedY);
    }

    private static boolean finite(float value) {
        return !Float.isNaN(value) && !Float.isInfinite(value);
    }

    /** How far the filament is pulled back before a longer travel move, and how fast; and how fast the head goes up to the next layer. */
    static final float RETRACT_MM = 0.8f, RETRACT_SPEED = 30f;
    private static final float LIFT_SPEED = 12f;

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
