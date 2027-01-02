package com.mbaliga.alloy;

/** The model files this build can open. STEP needs the native engine, so an ordinary build neither offers nor promises it. */
final class ModelFormats {
    static final String NO_STEP = "This version of Alloy cannot open STEP files. Export the model as STL or 3MF from your CAD program and open that.";

    static final String SLICED = "This file is already sliced and holds no model. Open the model or the project it was made from.";

    private ModelFormats() { }

    static String list(boolean step) { return step ? "STL, OBJ, 3MF and STEP" : "STL, OBJ and 3MF"; }

    /** What a file is that holds no model, by its name; null when the name does not tell. */
    static String other(String name) {
        String lower = name == null ? "" : name.trim().toLowerCase(java.util.Locale.US), ending = lower.substring(lower.lastIndexOf('.') + 1);
        String opens = " Alloy opens " + list(BuildConfig.NATIVE_ENGINE_ENABLED) + " files.";
        if (ending.equals("mtl")) return "This file only holds the colours of an OBJ. Open the OBJ itself.";
        if (ending.matches("txt|md|pdf|html?")) return "This is a text and holds no model." + opens;
        if (ModelBundleExtractor.isCompanion(lower)) return "This is a picture and holds no model." + opens;
        if (ModelBundleExtractor.isOtherModel(lower) && !ending.equals("zip"))
            return "Alloy cannot open " + ending.toUpperCase(java.util.Locale.US) + " files. Save it as STL or 3MF in the program it was made with, and open that.";
        return null;
    }

    static boolean isStep(String name) {
        String lower = name == null ? "" : name.trim().toLowerCase(java.util.Locale.US);
        return lower.endsWith(".step") || lower.endsWith(".stp");
    }
}
