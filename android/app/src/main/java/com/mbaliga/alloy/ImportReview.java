package com.mbaliga.alloy;

import java.util.List;

/** What there is to say about a file that was just opened, beyond its shape. */
final class ImportReview {
    /** The printer and recipe the file was saved with, or null. */
    final ProfileCatalog.Profile profile;
    private final String recipeProblem;
    private final List<String> leftOut;

    /** Which of several filaments the recipe is for, or null. */
    private final String filaments;
    /** What of the recipe is not from the file. */
    private final List<String> notes;

    ImportReview(ProfileCatalog.Profile profile, String recipeProblem, List<String> leftOut) { this(profile, recipeProblem, leftOut, null); }

    ImportReview(ProfileCatalog.Profile profile, String recipeProblem, List<String> leftOut, String filaments) {
        this(profile, recipeProblem, leftOut, filaments, new java.util.ArrayList<>());
    }

    ImportReview(ProfileCatalog.Profile profile, String recipeProblem, List<String> leftOut, String filaments, List<String> notes) {
        this.notes = notes;
        this.filaments = filaments;
        this.profile = profile;
        this.recipeProblem = recipeProblem;
        this.leftOut = leftOut;
    }

    ImportReview withoutProfile() { return new ImportReview(null, recipeProblem, leftOut, filaments); }

    boolean isEmpty() { return profile == null && recipeProblem == null && filaments == null && leftOut.isEmpty(); }

    String title() {
        if (profile != null) return "Whose recipe?";
        if (filaments != null && leftOut.isEmpty() && recipeProblem == null) return "One filament";
        return leftOut.isEmpty() ? "Your recipe stays" : "Not everything was opened";
    }

    String message(String current) {
        StringBuilder text = new StringBuilder();
        if (!leftOut.isEmpty())
            text.append("Left out of this file: ").append(MeshModel.leftOutText(leftOut)).append(". Alloy opens only what is printed as a solid.\n\n");
        if (filaments != null) text.append(filaments).append("\n\n");
        if (recipeProblem != null)
            text.append("The printer settings in this file could not be read, so yours stay. ").append(recipeProblem).append("\n\n");
        if (profile != null) {
            text.append("This file was saved with its own printer and recipe:\n").append(profile.name);
            for (String note : notes) text.append("\n\n").append(note);
            text
                    .append("\n\nYou are using:\n").append(current)
                    .append("\n\nUsing the file's replaces your printer and recipe. You can change the recipe afterwards.");
        }
        return text.toString().trim();
    }
}
