package com.mbaliga.alloy;

import java.util.Locale;

/** A material as a person knows it: what it is called without the codes of a preset, and how it gets to the nozzle. */
final class MaterialWords {
    private MaterialWords() { }

    /** "Bambu PETG HF @BBL A1M 0.4 nozzle" is the name of a preset; on screen it is "PETG HF". */
    static String name(String filament) {
        if (filament == null || filament.trim().isEmpty()) return "Unknown material";
        String shown = filament.replaceFirst("\\s*@.*$", "").replaceFirst("^Bambu (?:Lab )?", "").trim();
        return shown.isEmpty() ? filament.trim() : shown;
    }

    /** The printer of a profile, without its maker and what follows. */
    static String printer(String profile) {
        if (profile == null || profile.trim().isEmpty()) return "A1 mini";
        String shown = profile.trim();
        int end = shown.indexOf(" · ");
        if (end > 0) shown = shown.substring(0, end);
        if (shown.toLowerCase(Locale.US).contains("a1 mini")) return "A1 mini";
        shown = shown.replaceFirst("^Bambu Lab ", "");
        return shown.length() > 24 ? shown.substring(0, 24).trim() + "…" : shown;
    }

    /** What to know before it is loaded, in one line. */
    static String feeding(String printerId, String material, String filament) {
        boolean mini = "bambu.a1-mini".equals(printerId);
        if ("TPU".equalsIgnoreCase(material)) return "From the holder only" + (wantsDrying(material, filament) ? "  ·  dry it first" : "");
        if ("PVA".equalsIgnoreCase(material)) return "Keep it dry";
        return mini ? "From the holder or the AMS lite" : "From the holder or an AMS";
    }

    /** What stands behind the i of the list of materials. */
    static String guidance(String printerId) {
        boolean mini = "bambu.a1-mini".equals(printerId);
        String text = mini
                ? "Bambu Lab calls PLA, PETG, TPU and PVA ideal for the A1 mini. It does not recommend ABS, ASA, PC, PA, PET or anything with fibres in it.\n\n"
                + "The AMS lite takes PLA and PETG, and PVA only while it is dry. TPU never goes through it. Check that the spool fits."
                : "Check that your spool and your feeder take the material. Flexible TPU goes from the spool holder, not through an AMS.";
        if (!"bambu.a1".equals(printerId)) text += "\n\nBambu Lab asks to dry TPU 95A HF for 8 hours at 70 °C before use.";
        return text + "\n\nAnother material brings its own temperatures, speeds and cooling. Layers, infill, walls, supports and the build plate stay as you set them.\n\nThese recipes are for planning and not approved for printing.";
    }

    private static boolean wantsDrying(String material, String filament) {
        return "TPU".equalsIgnoreCase(material) && filament != null && filament.toUpperCase(Locale.ROOT).contains("95A HF");
    }
}
