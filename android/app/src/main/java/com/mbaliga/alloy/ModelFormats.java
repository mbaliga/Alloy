package com.mbaliga.alloy;

/** The model files this build can open. STEP needs the native engine, so an ordinary build neither offers nor promises it. */
final class ModelFormats {
    static final String NO_STEP = "This version of Alloy cannot open STEP files. Export the model as STL or 3MF from your CAD program and open that.";

    static final String SLICED = "This file is already sliced and holds no model. Open the model or the project it was made from.";

    private ModelFormats() { }

    static String list(boolean step) { return step ? "STL, OBJ, 3MF and STEP" : "STL, OBJ and 3MF"; }

    static boolean isStep(String name) {
        String lower = name == null ? "" : name.trim().toLowerCase(java.util.Locale.US);
        return lower.endsWith(".step") || lower.endsWith(".stp");
    }
}
