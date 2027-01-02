package com.mbaliga.alloy;

import java.util.Locale;

/**
 * Whether a sliced file may be printed, said where a person sees it: on the result, on the export button, in the question before the export
 * and in the file name. The mark inside the package alone is not enough, because nobody opens the package to read it.
 */
final class PrintMark {
    static final String RESULT = "Not for printing";
    static final String TITLE = "This file is not for printing";
    static final String MESSAGE = "Alloy's slicing engine is not approved for printing yet. A file like this can fail or damage a printer, so save it only to look at it.";
    static final String SAVED = "Saved to look at. Not for printing.";
    private static final String NAME_MARK = " NOT FOR PRINTING";

    private PrintMark() { }

    /** True only when the engine, its supports and the recipe have all passed. */
    static boolean printable(Slicer.Config config, Slicer.Result result, boolean profileVerified) {
        return result != null && result.engineVerified && profileVerified
                && SupportEngineStatus.physicalPrintReady(config, result);
    }

    static String fileName(String base, String suffix, boolean printable) {
        return printable ? base + suffix : base + NAME_MARK + suffix;
    }

    /** The plate a recipe is for, in the words a Bambu package uses. Without a choice it is the hot plate, as in the recipe screen. */
    static String packagePlate(Slicer.Config config) {
        String chosen = config == null ? null : config.nativeSettings.get("curr_bed_type");
        String plate = chosen == null ? "" : chosen.toLowerCase(Locale.US);
        if (plate.contains("supertack") || plate.contains("super tack")) return "supertack_plate";
        if (plate.contains("cool")) return plate.contains("textured") ? "textured_cool_plate" : "cool_plate";
        if (plate.contains("engineering") || plate.startsWith("eng")) return "eng_plate";
        if (plate.contains("textured")) return "textured_plate";
        return "hot_plate";
    }
}
