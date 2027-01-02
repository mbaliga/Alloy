package com.mbaliga.alloy;

import java.io.IOException;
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
        return validate(mesh, config, profile, java.util.Collections.emptyList());
    }

    /** @param printers those somebody could choose instead, for a model that is too large for this one */
    static Report validate(MeshModel mesh, Slicer.Config config, ProfileCatalog.Profile profile, List<ProfileCatalog.Profile> printers) {
        ArrayList<String> errors = new ArrayList<>();
        ArrayList<String> warnings = new ArrayList<>(), notes = new ArrayList<>();
        Better better = Better.NONE;
        List<List<Integer>> spread = null;
        String alone = null;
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
            boolean tooLarge = width > config.bedX || depth > config.bedY || height > config.bedZ;
            if (height <= config.bedZ && severalBodies(mesh) && (tooLarge || reachesTheCorner(mesh, config))) try {
                spread = PartPlacement.plates(mesh, config.bedX, config.bedY, arrangeMargin(config), Slicer.noPrintArea(config));
                better = spread.size() == 1 ? Better.ARRANGE : Better.SPREAD;
            } catch (IOException oneIsTooWide) {
                alone = JobFailure.sentence(oneIsTooWide) + " ";
            }
            if (tooLarge) {
                ArrayList<String> others = new ArrayList<>();
                for (ProfileCatalog.Profile printer : printers)
                    if (width <= printer.bedX && depth <= printer.bedY && height <= printer.buildZ) others.add("the " + MaterialWords.printer(printer.name));
                if (spread == null) better = others.isEmpty() ? Better.MEASURE : Better.PRINTER;
                errors.add(String.format(Locale.US, spread != null || alone != null
                        ? "Side by side the parts take %.1f × %.1f × %.1f mm, and the printer has room for %.1f × %.1f × %.1f mm. "
                        : "The model is %.1f × %.1f × %.1f mm, and the printer has room for %.1f × %.1f × %.1f mm. ",
                        width, depth, height, config.bedX, config.bedY, config.bedZ)
                        + (spread != null ? spread.size() == 1 ? "Arranged, they fit." : spreadWords(spread)
                        : (alone == null ? "" : alone) + (!others.isEmpty() ? "It fits " + MeshModel.leftOutText(others) + "."
                        : longest > 4f * Math.max(config.bedX, Math.max(config.bedY, config.bedZ))
                        ? "Its file may be in another unit, such as microns. “Size by a measure” gives it the right size." : "Make it smaller, or split it in your CAD program.")));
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
            if (message != null && spread != null && spread.size() > 1) message = message.replace(Slicer.ARRANGE, ". " + spreadWords(spread));
            if (message != null && !errors.contains(message)) errors.add(message);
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

    /** Whether there are parts to lay beside each other, and not one solid in several colours. */
    private static boolean severalBodies(MeshModel mesh) {
        return mesh.parts != null && mesh.parts.length > 1 && PartBodies.pieces(PartBodies.of(mesh), 0) < mesh.parts.length;
    }

    private static boolean reachesTheCorner(MeshModel mesh, Slicer.Config config) {
        float[] shift = Slicer.shift(mesh, config);
        return Slicer.noPrintArea(config).reachedBy(mesh.vertices, mesh.triangles, shift[0], shift[1]) != null;
    }

    /** What arranging leaves free around the parts and between them. */
    static float arrangeMargin(Slicer.Config config) { return Math.max(2f, config.nozzle * 2f); }

    /** How many parts go on this plate, and how many more plates the others need. */
    static String spreadWords(List<List<Integer>> plates) {
        int all = 0, here = plates.get(0).size(), more = plates.size() - 1;
        for (List<Integer> plate : plates) all += plate.size();
        return here + " of the " + all + " parts fit" + (here == 1 ? "s" : "") + " on this plate. The " + (all - here == 1 ? "other one needs" : "others need") + (more == 1 ? " another plate." : " " + more + " more plates.");
    }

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

    /** Arrange parts that go past the plate only the way they stand now, put some on other plates, size a model whose file is in another unit, or take a printer it fits. */
    enum Better { NONE, ARRANGE, SPREAD, MEASURE, PRINTER }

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
