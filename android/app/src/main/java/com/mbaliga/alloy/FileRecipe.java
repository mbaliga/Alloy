package com.mbaliga.alloy;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** The recipe that the files being opened were saved with. A recipe that cannot be used never keeps a model from opening; it is only mentioned. */
final class FileRecipe {
    static final String DIFFERENT = "The files were saved with different recipes.";
    private BambuFilamentSlots found;
    private String problem;
    private final java.util.List<OwnSettings> own = new java.util.ArrayList<>();

    /** Looks into one 3MF; several of the same project agree with each other. */
    void add(File packageFile) {
        try { own.add(OwnSettings.read(packageFile)); }
        catch (IOException | RuntimeException unreadable) { problem = JobFailure.reason(unreadable); }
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
    ImportReview review(ProfileCatalog.Profile current, java.util.List<String> leftOut) { return review(current, leftOut, new java.util.ArrayList<>()); }

    /** @param painted what is painted on the models, which only another program could use. */
    ImportReview review(ProfileCatalog.Profile current, java.util.List<String> leftOut, java.util.List<String> painted) {
        Slicer.Config recipe = new Slicer.Config();
        current.applyTo(recipe);
        return review(current, recipe, leftOut, painted);
    }

    /** @param inUse the profile in use, and the recipe somebody made of it */
    ImportReview review(ProfileCatalog.Profile inUse, Slicer.Config made, java.util.List<String> leftOut, java.util.List<String> painted) {
        java.util.ArrayList<String> notUsed = new java.util.ArrayList<>(painted);
        JSONObject project = null;
        try { if (problem == null && found != null) project = new JSONObject(new String(found.settings, StandardCharsets.UTF_8)); }
        catch (JSONException reportedBelow) { }
        OwnSettings.Fit fit = OwnSettings.fit(own, project);
        notUsed.addAll(fit.notTaken);
        ImportReview review = recipe(inUse, made, leftOut, project, fit);
        review.notUsed.addAll(notUsed);
        return review;
    }

    private ImportReview recipe(ProfileCatalog.Profile inUse, Slicer.Config made, java.util.List<String> leftOut, JSONObject project, OwnSettings.Fit fit) {
        if (problem != null) return new ImportReview(null, problem, leftOut);
        if (found == null) return new ImportReview(null, null, leftOut);
        try {
            byte[] settings = fit.taken.isEmpty() ? found.settings : OwnSettings.with(project, fit);
            ProfileCatalog.Imported recipe = ProfileCatalog.importPresets(inUse, made, new byte[][]{settings}, BundledPresets.NONE, "The recipe in it");
            if (same(recipe.set, inUse.with(made))) return new ImportReview(null, null, leftOut, found.note);
            java.util.ArrayList<String> notes = new java.util.ArrayList<>(recipe.notes);
            if (fit.note != null) notes.add(0, fit.note);
            return new ImportReview(recipe.profile, null, leftOut, found.note, notes).with(recipe.set);
        } catch (IOException | JSONException | RuntimeException error) {
            return new ImportReview(null, JobFailure.reason(error), leftOut, found.note);
        }
    }

    /** A file made with the recipe in use gives nothing to choose between. */
    private static boolean same(ProfileCatalog.Profile one, ProfileCatalog.Profile other) {
        Slicer.Config first = new Slicer.Config(), second = new Slicer.Config();
        one.applyTo(first);
        other.applyTo(second);
        try {
            return first.nativeSettings.equals(second.nativeSettings)
                    && BatchSliceRequestStore.encodeConfig(first).put("native_settings", 0).toString().equals(BatchSliceRequestStore.encodeConfig(second).put("native_settings", 0).toString());
        } catch (Exception unusual) {
            return false;
        }
    }
}
