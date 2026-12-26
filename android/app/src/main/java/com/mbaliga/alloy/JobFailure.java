package com.mbaliga.alloy;

/** Why a job stopped, in words that say what to do next. */
final class JobFailure {
    static final String NO_MEMORY = "This phone does not have enough free memory for it. Use thicker layers or a model with fewer triangles, or close other apps and try again.";

    private JobFailure() { }

    static String reason(Throwable error) {
        if (error instanceof OutOfMemoryError) return NO_MEMORY;
        String message = error == null ? null : error.getMessage();
        if (message != null && message.trim().length() > 0) return message;
        return error == null ? "Unknown error" : error.getClass().getSimpleName();
    }

    /** For callbacks that take an exception: the memory error as one that carries its reason. */
    static Exception asException(Throwable error) {
        return error instanceof Exception ? (Exception) error : new java.io.IOException(reason(error), error);
    }
}
