package com.mbaliga.alloy;

import java.util.List;

/** What there is to say about a file that was just opened, beyond its shape. */
final class ImportReview {
    /** The printer and recipe the file was saved with, or null. */
    final ProfileCatalog.Profile profile;
    private final String recipeProblem;
    private final List<String> leftOut;

    ImportReview(ProfileCatalog.Profile profile, String recipeProblem, List<String> leftOut) {
        this.profile = profile;
        this.recipeProblem = recipeProblem;
        this.leftOut = leftOut;
    }

    ImportReview withoutProfile() { return new ImportReview(null, recipeProblem, leftOut); }

    boolean isEmpty() { return profile == null && recipeProblem == null && leftOut.isEmpty(); }

    String title() {
        if (profile != null) return "Whose recipe?";
        return leftOut.isEmpty() ? "Your recipe stays" : "Not everything was opened";
    }

    String message(String current) {
        StringBuilder text = new StringBuilder();
        if (!leftOut.isEmpty())
            text.append("Left out of this file: ").append(MeshModel.leftOutText(leftOut)).append(". Alloy opens only what is printed as a solid.\n\n");
        if (recipeProblem != null)
            text.append("The printer settings in this file could not be read, so yours stay. ").append(recipeProblem).append("\n\n");
        if (profile != null)
            text.append("This file was saved with its own printer and recipe:\n").append(profile.name)
                    .append("\n\nYou are using:\n").append(current)
                    .append("\n\nUsing the file's replaces your printer and recipe. You can change the recipe afterwards.");
        return text.toString().trim();
    }
}
