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
        return rest;
    }

    boolean isEmpty() { return notUsed.isEmpty() && profile == null && recipeProblem == null && filaments == null && leftOut.isEmpty(); }

    String title() {
        if (profile != null) return "Whose recipe?";
        if (filaments != null && leftOut.isEmpty() && notUsed.isEmpty() && recipeProblem == null) return "One filament";
        if (leftOut.isEmpty() && !notUsed.isEmpty()) return "Not everything is used";
        return leftOut.isEmpty() ? "Your recipe stays" : "Not everything was opened";
    }

    String message(String current) { return message(current, 0); }

    /** @param plate the number of the plate the file was opened on: another one can be open by the time of the answer */
    String message(String current, int plate) {
        String on = plate > 0 ? "plate " + plate : "this plate";
        StringBuilder text = new StringBuilder();
        if (!leftOut.isEmpty())
            text.append("Left out of this file: ").append(MeshModel.leftOutText(leftOut)).append(". Alloy opens only what is printed as a solid.\n\n");
        if (!notUsed.isEmpty()) {
            text.append("This file also asks for");
            int shown = notUsed.size() > MOST + 1 ? MOST : notUsed.size();
            for (String item : notUsed.subList(0, shown)) text.append("\n• ").append(item);
            if (shown < notUsed.size()) text.append("\n• ").append(notUsed.size() - shown).append(" more");
            text.append("\nAlloy prints a whole plate with one recipe and cannot read paint, so the print will be without ").append(notUsed.size() == 1 ? "this" : "these").append(".\n\n");
        }
        if (filaments != null) text.append(filaments).append("\n\n");
        if (recipeProblem != null)
            text.append("The printer settings in this file could not be read, so yours stay. ").append(recipeProblem).append("\n\n");
        if (profile != null) {
            text.append("This file was saved with its own printer and recipe:\n").append(profile.name);
            for (String note : notes) text.append("\n\n").append(note);
            text
                    .append(plate > 0 ? "\n\nPlate " + plate + " uses:\n" : "\n\nYou are using:\n").append(current)
                    .append("\n\nUsing the file's replaces the printer and recipe of ").append(on).append(". You can change the recipe afterwards.");
        }
        return text.toString().trim();
    }
}
