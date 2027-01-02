package com.mbaliga.alloy;

import java.util.List;

/** What there is to say about a file that was just opened, beyond its shape. */
final class ImportReview {
    /** The printer and recipe the file was saved with, or null. */
    final ProfileCatalog.Profile profile;
    /** That profile with what the file leaves as it was set in the recipe in use. */
    ProfileCatalog.Profile set;
    private final String recipeProblem;
    private final List<String> leftOut;

    /** Which of several filaments the recipe is for, or null. */
    private final String filaments;
    /** What of the recipe is not from the file. */
    private final List<String> notes;
    /** What the file asks for that no recipe here can hold: other settings for one object or height, and paint. */
    final List<String> notUsed = new java.util.ArrayList<>();

    /** Models that came along and are of a kind that is not opened. */
    final List<String> unopened = new java.util.ArrayList<>();
    /** Files that could not be read, each as its name and the reason. */
    final List<String> unread = new java.util.ArrayList<>();

    private static final int MOST = 8;

    ImportReview(ProfileCatalog.Profile profile, String recipeProblem, List<String> leftOut) { this(profile, recipeProblem, leftOut, null); }

    ImportReview(ProfileCatalog.Profile profile, String recipeProblem, List<String> leftOut, String filaments) {
        this(profile, recipeProblem, leftOut, filaments, new java.util.ArrayList<>());
    }

    ImportReview(ProfileCatalog.Profile profile, String recipeProblem, List<String> leftOut, String filaments, List<String> notes) {
        this.notes = notes;
        this.filaments = filaments;
        this.profile = set = profile;
        this.recipeProblem = recipeProblem;
        this.leftOut = leftOut;
    }

    ImportReview with(ProfileCatalog.Profile set) {
        this.set = set;
        return this;
    }

    ImportReview withoutProfile() {
        ImportReview rest = new ImportReview(null, recipeProblem, leftOut, filaments);
        rest.notUsed.addAll(notUsed);
        rest.unopened.addAll(unopened);
        rest.unread.addAll(unread);
        return rest;
    }

    boolean isEmpty() { return unopened.isEmpty() && unread.isEmpty() && notUsed.isEmpty() && profile == null && recipeProblem == null && filaments == null && leftOut.isEmpty(); }

    String title() {
        if (profile != null) return "Whose recipe?";
        if (!unopened.isEmpty() || !unread.isEmpty()) return "Not everything was opened";
        if (filaments != null && leftOut.isEmpty() && notUsed.isEmpty() && recipeProblem == null) return "One filament";
        if (leftOut.isEmpty() && !notUsed.isEmpty()) return "Not everything is used";
        return leftOut.isEmpty() ? "Your recipe stays" : "Not everything was opened";
    }

    String message(String current) { return message(current, 0); }

    /** @param plate the number of the plate the file was opened on: another one can be open by the time of the answer */
    String message(String current, int plate) { return message(current, plate, java.util.Collections.emptyList(), java.util.Collections.emptyList()); }

    /** @param differs how the recipe of the file differs from the one in use, line by line
     *  @param gone what somebody set in the one in use that the file's would replace */
    String message(String current, int plate, List<String> differs, List<String> gone) {
        String on = plate > 0 ? "plate " + plate : "this plate";
        StringBuilder text = new StringBuilder();
        if (!unread.isEmpty()) {
            text.append("Could not be read:");
            list(text, unread);
            text.append("\n\n");
        }
        if (!unopened.isEmpty())
            text.append("Not opened: ").append(MeshModel.leftOutText(unopened)).append(". Alloy opens ").append(ModelFormats.list(BuildConfig.NATIVE_ENGINE_ENABLED))
                    .append(" files. Save ").append(unopened.size() == 1 ? "it" : "them").append(" as one of these from your CAD program.\n\n");
        if (!leftOut.isEmpty())
            text.append("Left out of this file: ").append(MeshModel.leftOutText(leftOut)).append(". Alloy opens only what is printed as a solid.\n\n");
        if (!notUsed.isEmpty()) {
            text.append("This file also asks for");
            list(text, notUsed);
            text.append("\nAlloy prints a whole plate with one recipe and cannot read paint, so the print will be without ").append(notUsed.size() == 1 ? "this" : "these").append(".\n\n");
        }
        if (filaments != null) text.append(filaments).append("\n\n");
        if (recipeProblem != null)
            text.append("The printer settings in this file could not be read, so yours stay. ").append(recipeProblem).append("\n\n");
        if (profile != null) {
            // Two lines that read the same would be nothing to choose between.
            boolean same = profile.name.equals(current) && !differs.isEmpty();
            if (same) text.append("This file is for the printer and material of ").append(on).append(", with another recipe:");
            else text.append("This file was saved with its own printer and recipe:\n").append(profile.name)
                    .append(plate > 0 ? "\n\nPlate " + plate + " uses:\n" : "\n\nYou are using:\n").append(current);
            if (!same && !differs.isEmpty()) text.append("\n\nIn the file's recipe:");
            for (String line : differs) text.append("\n• ").append(line);
            for (String note : notes) text.append("\n\n").append(note);
            if (!gone.isEmpty()) text.append("\n\nIt replaces what you set yourself: ").append(MeshModel.leftOutText(gone)).append(".");
            text.append(same ? "\n\nUsing the file's replaces the recipe of " : "\n\nUsing the file's replaces the printer and recipe of ").append(on).append(". You can change the recipe afterwards.");
        }
        return text.toString().trim();
    }

    private static void list(StringBuilder text, List<String> items) {
        int shown = items.size() > MOST + 1 ? MOST : items.size();
        for (String item : items.subList(0, shown)) text.append("\n• ").append(item);
        if (shown < items.size()) text.append("\n• ").append(items.size() - shown).append(" more");
    }
}
