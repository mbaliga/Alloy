package com.mbaliga.alloy;

/** Why a job stopped, in words that say what to do next. */
final class JobFailure {
    static final String NO_MEMORY = "This phone does not have enough free memory for it. Use thicker layers or a model with fewer triangles, or close other apps and try again.";

    private JobFailure() { }

    static String reason(Throwable error) {
        if (error instanceof OutOfMemoryError) return NO_MEMORY;
        for (Throwable cause = error; cause != null; cause = cause.getCause() == cause ? null : cause.getCause()) {
            String known = platform(cause);
            if (known != null) return known;
        }
        String message = error == null ? null : error.getMessage();
        if (message == null || message.trim().isEmpty()) return UNKNOWN;
        return plain(message);
    }

    /** The reason as a sentence of its own. */
    static String sentence(Throwable error) {
        String reason = error instanceof OutOfMemoryError ? MeshModel.tooLarge(0) : reason(error);
        return Character.toUpperCase(reason.charAt(0)) + reason.substring(1) + (reason.matches("(?s).*[.!?]") ? "" : ".");
    }

    static final String UNKNOWN = "Something went wrong that Alloy did not expect. Try again.";
    static final String GONE = "The file is no longer there. It may have been moved, renamed or deleted.";
    static final String DAMAGED = "The file is damaged or not whole. Save or download it again.";
    static final String LOCKED = "This ZIP has a password. Unpack it first, and open the files in it.";
    static final String LARGE = "This is too large for this phone. Use a model with fewer triangles, or split it.";

    /** What the phone itself says when a file cannot be used, which is a path and a code. */
    private static String platform(Throwable error) {
        String message = String.valueOf(error.getMessage());
        if (message.contains("ENOSPC") || message.contains("No space left")) return "There is no room left on this phone. Free some space and try again.";
        if (error instanceof SecurityException || message.contains("EACCES") || message.contains("Permission denied")) return "Alloy may no longer read this file. Choose it again.";
        if (error instanceof java.nio.file.NoSuchFileException || message.contains("ENOENT") || message.contains("No such file")) return GONE;
        if (error instanceof java.util.zip.ZipException && message.contains("encrypted")) return LOCKED;
        if (error instanceof java.io.EOFException || error instanceof java.util.zip.ZipException || message.contains("zip END header")) return DAMAGED;
        return null;
    }

    private static final java.util.regex.Pattern WORKSHOP = java.util.regex.Pattern.compile(
            "(?s)(?i:(OBJ|STL|3MF|Mesh|Combined|Model (bundle|cache|source|storage|file|entry)|Project (archive|manifest|model|thumbnail|history|storage|plate|directory|contains)|Generated model"
            + "|Could not read (OBJ|3MF|the))\\b.*|.*(symbolic link|content-addressed|URI scheme|cache inputs|SHA-256).*)");

    /** What a reader found wrong in a file is for whoever wrote the file. A person hears what it means for them. */
    private static String plain(String message) {
        if (!WORKSHOP.matcher(message).matches()) return message;
        if (message.matches("(?s).*(exceed|too many|too large).*")) return LARGE;
        return message.matches("(?s)(OBJ|STL|3MF|Could not read (OBJ|3MF)).*")
                ? "Something in this file cannot be read. Save or download it again, or export it as STL." : DAMAGED;
    }

    /** For callbacks that take an exception: the memory error as one that carries its reason. */
    static Exception asException(Throwable error) {
        return error instanceof Exception ? (Exception) error : new java.io.IOException(reason(error), error);
    }
}
