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
    private static final float COLLISION_CLEARANCE_MM = 0.05f;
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
        return validate(mesh, config, profile, java.util.Collections.emptyList());
    }

    /** @param printers those somebody could choose instead, for a model that is too large for this one */
    static Report validate(MeshModel mesh, Slicer.Config config, ProfileCatalog.Profile profile, List<ProfileCatalog.Profile> printers) {
        ArrayList<String> errors = new ArrayList<>();
        ArrayList<String> warnings = new ArrayList<>(), notes = new ArrayList<>();
        Better better = Better.NONE;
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
            if (width > config.bedX || depth > config.bedY || height > config.bedZ) {
                boolean together = mesh.parts != null && mesh.parts.length > 1 && height <= config.bedZ;
                ArrayList<String> others = new ArrayList<>();
                for (ProfileCatalog.Profile printer : printers)
                    if (width <= printer.bedX && depth <= printer.bedY && height <= printer.buildZ) others.add("the " + MaterialWords.printer(printer.name));
                better = together ? Better.ARRANGE : others.isEmpty() ? Better.MEASURE : Better.PRINTER;
                errors.add(String.format(Locale.US, together
                        ? "Side by side the parts take %.1f × %.1f × %.1f mm, and the printer has room for %.1f × %.1f × %.1f mm. Arranged, they may fit"
                        : "The model is %.1f × %.1f × %.1f mm, and the printer has room for %.1f × %.1f × %.1f mm",
                        width, depth, height, config.bedX, config.bedY, config.bedZ)
                        + (together ? "" : !others.isEmpty() ? ". It fits " + MeshModel.leftOutText(others)
                        : longest > 4f * Math.max(config.bedX, Math.max(config.bedY, config.bedZ))
                        ? ". Its file may be in another unit, such as microns. “Size by a measure” gives it the right size" : ". Make it smaller, or split it in your CAD program")
                        + ".");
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
            if (error.getMessage() != null && !errors.contains(error.getMessage())) errors.add(error.getMessage());
        }

        if (errors.isEmpty() && !BuildConfig.NATIVE_ENGINE_ENABLED) {
            String refusal = Slicer.refusal(mesh, config);
            if (refusal != null) errors.add(tiny && Slicer.NOTHING_ON_THE_PLATE.equals(refusal) ? tooSmall(mesh) : refusal);
        }
        if (tiny && errors.isEmpty()) warnings.add(tooSmall(mesh));
        else if (longest <= SMALL_MM && errors.isEmpty()) notes.add("The model is " + FieldValues.sizes(mesh.maxX - mesh.minX, mesh.maxY - mesh.minY, mesh.maxZ - mesh.minZ)
                + " mm. If its file is in inches, “Size by a measure” gives it the right size.");
        if (tiny || longest <= SMALL_MM && errors.isEmpty()) better = Better.MEASURE;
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
        return new Report(errors, warnings, notes, better);
    }

    /**
     * Broad-phase review for assemblies. Parts are frequently imported in
     * their assembled CAD positions, so this remains a warning rather than a
     * hard block; Auto-arrange or manual placement can resolve it before a
     * user acknowledges the setup review.
     */
    private static void addPartCollisionWarnings(MeshModel mesh, ArrayList<String> warnings) {
        if (mesh.parts == null || mesh.parts.length < 2) return;
        MeshModel.PartBounds[] bounds = new MeshModel.PartBounds[mesh.parts.length];
        for (int part = 0; part < bounds.length; part++) bounds[part] = mesh.partBounds(part);
        ShellNesting nesting = null;
        int[] bodies = PartBodies.of(mesh);
        int added = 0;
        for (int left = 0; left < mesh.parts.length; left++) {
            for (int right = left + 1; right < mesh.parts.length; right++) {
                if (bodies[left] == bodies[right] || !bounds[left].intersects(bounds[right], COLLISION_CLEARANCE_MM)) continue;
                if (nesting == null) nesting = nesting(mesh);
                // The hollow in a part is not another part that is in its way.
                if (nesting.isVoid(left) && nesting.around(left) == right || nesting.isVoid(right) && nesting.around(right) == left) continue;
                warnings.add(mesh.parts[left].name + " and "
                        + mesh.parts[right].name + " may run into each other. Move one of them, or arrange the parts.");
                if (++added >= MAX_COLLISION_WARNINGS) {
                    if (left + 1 < mesh.parts.length || right + 1 < mesh.parts.length)
                        warnings.add("More parts may run into each other.");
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

    private static ShellNesting nesting(MeshModel mesh) {
        int[][] shells = new int[mesh.parts.length][];
        for (int part = 0; part < shells.length; part++) {
            shells[part] = new int[mesh.parts[part].triangleCount];
            for (int index = 0; index < shells[part].length; index++) shells[part][index] = mesh.parts[part].triangleStart + index;
        }
        return new ShellNesting(mesh.vertices, mesh.triangles, shells);
    }

    private static boolean finite(float value) {
        return !Float.isNaN(value) && !Float.isInfinite(value);
    }

    /** Arrange parts that go past the plate only the way they stand now, size a model whose file is in another unit, or take a printer it fits. */
    enum Better { NONE, ARRANGE, MEASURE, PRINTER }

    public static final class Report {
        public final ArrayList<String> errors;
        public final ArrayList<String> warnings;

        /** Good to know, and nothing to decide. */
        public final ArrayList<String> notes;
        /** What may put it right. */
        final Better better;

        Report(ArrayList<String> errors, ArrayList<String> warnings) { this(errors, warnings, new ArrayList<>()); }

        Report(ArrayList<String> errors, ArrayList<String> warnings, ArrayList<String> notes) { this(errors, warnings, notes, Better.NONE); }

        private Report(ArrayList<String> errors, ArrayList<String> warnings, ArrayList<String> notes, Better better) {
            this.better = better;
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
