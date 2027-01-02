package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Fast setup validation shown before a slice job starts. This is intentionally
 * separate from ArtifactValidator: it checks the current model and recipe
 * before an engine is invoked, while ArtifactValidator checks the generated
 * result before it can be exported or staged for transport.
 */
public final class PreparationValidator {
    private static final int MAX_COLLISION_WARNINGS = 12;

    /** A part of this size in inches or metres is an ordinary one, and in millimetres there is next to nothing to print. */
    private static final float TINY_MM = 2f;
    /** A part up to this size is an ordinary one in inches too, and a small one in millimetres. */
    private static final float SMALL_MM = 10f;

    private PreparationValidator() { }

    private static String tooSmall(MeshModel mesh) {
        return "The model is only " + FieldValues.sizes(mesh.maxX - mesh.minX, mesh.maxY - mesh.minY, mesh.maxZ - mesh.minZ)
                + " mm. Its file may be in metres or inches. “Size by a measure” gives it the right size.";
    }

    public static Report validate(MeshModel mesh, Slicer.Config config, ProfileCatalog.Profile profile) {
        return validate(mesh, config, profile, java.util.Collections.emptyList(), PlateStore.MAX_PLATES - 1);
    }

    /**
     * @param printers those somebody could choose instead, for a model that is too large for this one
     * @param free how many plates the project can have beside those it has
     */
    static Report validate(MeshModel mesh, Slicer.Config config, ProfileCatalog.Profile profile, List<ProfileCatalog.Profile> printers, int free) {
        ArrayList<String> errors = new ArrayList<>();
        ArrayList<String> warnings = new ArrayList<>(), notes = new ArrayList<>();
        PlateRoom room = null;
        float longest = mesh == null ? Float.NaN : Math.max(mesh.maxX - mesh.minX, Math.max(mesh.maxY - mesh.minY, mesh.maxZ - mesh.minZ));
        boolean tiny = longest < TINY_MM;
        if (mesh == null) {
            errors.add("Add a model first");
            return new Report(errors, warnings);
        }
        if (config == null) {
            errors.add("Choose a recipe first");
            return new Report(errors, warnings);
        }
        if (mesh.vertices.length == 0 || mesh.triangles.length == 0) errors.add("The model is empty");
        if (!finite(mesh.minX) || !finite(mesh.maxX) || !finite(mesh.minY) || !finite(mesh.maxY)
                || !finite(mesh.minZ) || !finite(mesh.maxZ)) errors.add("The model has no readable size. Save it again and open it once more");
        if (!finite(config.bedX) || !finite(config.bedY) || !finite(config.bedZ)
                || config.bedX <= 0f || config.bedY <= 0f || config.bedZ <= 0f) {
            errors.add("The size of the printer is not known. Choose a printer profile");
        } else if (finite(mesh.minX) && finite(mesh.maxX) && finite(mesh.minY) && finite(mesh.maxY)
                && finite(mesh.minZ) && finite(mesh.maxZ)) {
            float width = mesh.maxX - mesh.minX;
            float depth = mesh.maxY - mesh.minY;
            float height = mesh.maxZ - mesh.minZ;
            if (width <= 0f || depth <= 0f || height <= 0f) errors.add("The model must have width, depth and height");
            if (width > config.bedX || depth > config.bedY || height > config.bedZ || mesh.parts.length > 1 && reachesTheCorner(mesh, config)) {
                room = PlateRoom.of(mesh, config, profile == null ? null : MaterialWords.printer(profile.name), printers, free);
                if (room.words != null) errors.add(room.words);
            }
        }
        if (!finite(config.layerHeight) || config.layerHeight < 0.01f || config.layerHeight > 2f
                || !finite(config.firstLayerHeight) || config.firstLayerHeight < 0.01f || config.firstLayerHeight > 2f)
            errors.add("Layer heights must be between 0.01 and 2.00 mm");
        if (!finite(config.infill) || config.infill < 0f || config.infill > 1f)
            errors.add("Infill must be between 0 and 100 percent");
        if (config.printer == null || config.printer.trim().length() == 0
                || config.filament == null || config.filament.trim().length() == 0)
            errors.add("The recipe has no printer or no material. Choose a printer profile");
        HeatReview.add(config, profile, errors, warnings);
        try {
            Slicer.validate(mesh, config);
        } catch (IllegalArgumentException error) {
            String message = error.getMessage();
            if (message != null && message.startsWith(Slicer.KEPT_FREE) && room != null) {
                // Where it goes past the plate anyway, the way out of that is the way out of this.
                if (room.words != null) message = null;
                else if (room.plates != null && room.plates.size() > 1) message = message.replace(Slicer.ARRANGE, ". " + PlateRoom.spreadWords(room.plates, free));
            }
            if (message != null && !errors.contains(message)) errors.add(message);
        }

        if (errors.isEmpty() && !BuildConfig.NATIVE_ENGINE_ENABLED) {
            String refusal = Slicer.refusal(mesh, config);
            if (refusal != null) errors.add(tiny && Slicer.NOTHING_ON_THE_PLATE.equals(refusal) ? tooSmall(mesh) : refusal);
        }
        if (tiny && errors.isEmpty()) warnings.add(tooSmall(mesh));
        else if (longest <= SMALL_MM && errors.isEmpty()) notes.add("The model is " + FieldValues.sizes(mesh.maxX - mesh.minX, mesh.maxY - mesh.minY, mesh.maxZ - mesh.minZ)
                + " mm. If its file is in inches, “Size by a measure” gives it the right size.");
        PlateRoom.Way way = tiny || longest <= SMALL_MM && errors.isEmpty() ? PlateRoom.Way.MEASURE : room == null ? PlateRoom.Way.NONE : room.way;
        if (mesh.vertices.length > 0 && mesh.triangles.length > 0) {
            MeshModel.GeometryReport geometry = mesh.geometryReport();
            if (geometry.hasFaults()) warnings.add("The surface of the model has " + geometry.summary() + ".");
            if (!geometry.topologyChecked) notes.add(MeshModel.GeometryReport.NOT_CHECKED);
            addPartCollisionWarnings(mesh, warnings);
            int floating = addFloatingPartWarnings(mesh, config.supports, warnings);
            if (errors.isEmpty() && !BuildConfig.NATIVE_ENGINE_ENABLED) warnings.addAll(Slicer.review(mesh, config, floating));
        }
        if (profile == null) notes.add("No printer profile is open, so careful built-in values are used.");
        else if (!profile.verified) notes.add("This printer profile is not approved for printing. The file is for looking and planning.");
        if (!BuildConfig.NATIVE_ENGINE_ENABLED) {
            String missing = OfflineLimits.warning(config);
            if (missing != null) notes.add(missing);
        } else warnings.addAll(EngineChoices.unknown(config));
        if (config.supports) {
            String supportWarning = SupportEngineStatus.preparationWarning(config);
            if (supportWarning.length() > 0) notes.add(supportWarning);
        }
        if (config.layerHeight > config.nozzle) warnings.add("The layers are higher than the nozzle is wide, so they will not hold together.");
        return new Report(errors, warnings, notes, way, room);
    }

    private static boolean reachesTheCorner(MeshModel mesh, Slicer.Config config) {
        float[] shift = Slicer.shift(mesh, config);
        return Slicer.noPrintArea(config).reachedBy(mesh.vertices, mesh.triangles, shift[0], shift[1]) != null;
    }

    /** What arranging leaves free around the parts and between them. */
    static float arrangeMargin(Slicer.Config config) { return Math.max(2f, config.nozzle * 2f); }

    /**
     * Parts of different files or objects that share a place. Solids of one
     * file that do are one part already, because that is how they print.
     */
    private static void addPartCollisionWarnings(MeshModel mesh, ArrayList<String> warnings) {
        if (mesh.parts == null || mesh.parts.length < 2) return;
        MeshModel.PartBounds[] bounds = new MeshModel.PartBounds[mesh.parts.length];
        for (int part = 0; part < bounds.length; part++) bounds[part] = mesh.partBounds(part);
        int[] bodies = PartBodies.of(mesh);
        int added = 0;
        for (int left = 0; left < mesh.parts.length; left++) {
            for (int right = left + 1; right < mesh.parts.length; right++) {
                if (bodies[left] == bodies[right] || !Overlap.of(mesh, left, right, bounds)) continue;
                warnings.add(mesh.parts[left].name + " and "
                        + mesh.parts[right].name + " run into each other. Move one of them, or arrange the parts.");
                if (++added >= MAX_COLLISION_WARNINGS) {
                    if (left + 1 < mesh.parts.length || right + 1 < mesh.parts.length)
                        warnings.add("More parts run into each other.");
                    return;
                }
            }
        }
    }

    private static int addFloatingPartWarnings(MeshModel mesh, boolean supports, ArrayList<String> warnings) {
        if (mesh.parts == null || mesh.parts.length < 2) return 0;
        float[] heights = PartPlacement.heightsInTheAir(mesh);
        int floating = 0;
        for (int part = 0; part < heights.length; part++) {
            if (heights[part] == 0f || ++floating > MAX_COLLISION_WARNINGS) continue;
            warnings.add(String.format(Locale.US, supports ? "%s starts %.1f mm above the bed, on support alone. If it should stand on the bed, arrange the parts."
                            : "%s starts %.1f mm above the bed with nothing under it, so it would be printed in the air. Arrange the parts, or turn supports on.",
                    mesh.parts[part].name, heights[part]));
        }
        if (floating > MAX_COLLISION_WARNINGS) warnings.add((floating - MAX_COLLISION_WARNINGS) + " more parts have nothing under them");
        return floating;
    }

    private static boolean finite(float value) {
        return !Float.isNaN(value) && !Float.isInfinite(value);
    }

    public static final class Report {
        public final ArrayList<String> errors;
        public final ArrayList<String> warnings;

        /** Good to know, and nothing to decide. */
        public final ArrayList<String> notes;
        /** What may put it right, and what is known of the room on the plate where that is the matter. */
        final PlateRoom.Way way;
        final PlateRoom room;

        Report(ArrayList<String> errors, ArrayList<String> warnings) { this(errors, warnings, new ArrayList<>()); }

        Report(ArrayList<String> errors, ArrayList<String> warnings, ArrayList<String> notes) { this(errors, warnings, notes, PlateRoom.Way.NONE, null); }

        private Report(ArrayList<String> errors, ArrayList<String> warnings, ArrayList<String> notes, PlateRoom.Way way, PlateRoom room) {
            this.way = way;
            this.room = room;
            this.errors = errors;
            this.warnings = warnings;
            this.notes = notes;
        }

        public boolean isReady() { return errors.isEmpty(); }

        public String message() {
            StringBuilder output = new StringBuilder();
            add(output, null, errors);
            add(output, errors.isEmpty() ? null : "ALSO", warnings);
            add(output, output.length() == 0 ? null : "GOOD TO KNOW", notes);
            return output.length() == 0 ? "Everything is ready." : output.toString().trim();
        }

        private static void add(StringBuilder output, String heading, ArrayList<String> lines) {
            if (lines.isEmpty()) return;
            if (output.length() > 0) output.append('\n');
            if (heading != null) output.append(heading).append('\n');
            for (String line : lines) output.append("• ").append(line).append('\n');
        }
    }
}
