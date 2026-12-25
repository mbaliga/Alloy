package com.mbaliga.alloy;

import java.io.File;
import java.io.IOException;
import java.util.Arrays;

/** The recipe that the files being opened were saved with. A recipe that cannot be used never keeps a model from opening; it is only mentioned. */
final class FileRecipe {
    static final String DIFFERENT = "The files were saved with different recipes.";
    private BambuFilamentSlots found;
    private String problem;

    /** Looks into one 3MF; several of the same project agree with each other. */
    void add(File packageFile) {
        try {
            BambuFilamentSlots next = BambuFilamentSlots.read(packageFile);
            if (next == null) return;
            if (found == null) found = next;
            else if (!Arrays.equals(found.settings, next.settings)) problem = DIFFERENT;
        } catch (IOException | RuntimeException error) {
            problem = JobFailure.reason(error);
        }
    }

    /** What to say about these files, with the recipe itself where there is one for all of them. */
    ImportReview review(ProfileCatalog.Profile current, java.util.List<String> leftOut) {
        if (problem != null) return new ImportReview(null, problem, leftOut);
        if (found == null) return new ImportReview(null, null, leftOut);
        try {
            ProfileCatalog.Imported recipe = ProfileCatalog.importPresets(current, new byte[][]{found.settings}, BundledPresets.NONE);
            return new ImportReview(recipe.profile, null, leftOut, found.note, recipe.notes);
        } catch (IOException | RuntimeException error) {
            return new ImportReview(null, JobFailure.reason(error), leftOut, found.note);
        }
    }
}
